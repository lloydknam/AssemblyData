// 클사무관의 국회터미널 — 기존 공개 집계자료를 활용한 인터랙티브 시각분석실
const DATA = {};
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt = n => Number(n || 0).toLocaleString('ko-KR');
const pct = (a,b) => b ? Math.round(a/b*1000)/10 : 0;
const palette = ['#39d6a0','#55a8ff','#ffb454','#b38cff','#ff7188','#58d5d1','#a5d66f','#f28cda','#8ca6ff'];
const PARTY = {'더불어민주당':'#3b82f6','국민의힘':'#ef4444','조국혁신당':'#22b8d8','개혁신당':'#ff8a3d','진보당':'#e0457b','기본소득당':'#2dd4bf','사회민주당':'#f5b400','무소속':'#8a909c'};
const PASTEL_PARTY = {'더불어민주당':'#8ebcff','국민의힘':'#ff9ca5','조국혁신당':'#8de0e8','개혁신당':'#ffc18f','진보당':'#f4a2c0','기본소득당':'#91e6d5','사회민주당':'#f6d987','무소속':'#c4cad4'};
// 22대 국회 현직 명단(299명)에 없는 전직 의원의 소속 정당 (국회 공개 기록 확인: 의원직 상실 또는 사직)
const FORMER_PARTY={'3OQ8273H':'더불어민주당','0698755I':'조국혁신당','5TQ6306B':'더불어민주당','VRY5522V':'더불어민주당'};
const hexA=(hex,a)=>{const n=parseInt(hex.slice(1),16);return `rgba(${n>>16&255},${n>>8&255},${n&255},${a})`;};
// 상임위 약칭 (그래프 라벨용). 목록에 없는 이름은 '위원회'→'위', '특별위'→'특위'로 줄인다
const CMIT_BASE={'재정경제기획위원회':'재경위','재정경제위원회':'재경위','국회운영위원회':'운영위','법제사법위원회':'법사위','정무위원회':'정무위','교육위원회':'교육위','과학기술정보방송통신위원회':'과방위','외교통일위원회':'외통위','국방위원회':'국방위','행정안전위원회':'행안위','문화체육관광위원회':'문체위','농림축산식품해양수산위원회':'농해수위','산업통상자원중소벤처기업위원회':'산자위','보건복지위원회':'복지위','기후에너지환경노동위원회':'기후노동위','환경노동위원회':'환노위','국토교통위원회':'국토위','정보위원회':'정보위','여성가족위원회':'여가위','예산결산특별위원회':'예결위','윤리특별위원회':'윤리위'};
const CMIT_ABBR=Object.fromEntries(Object.entries(CMIT_BASE).flatMap(([k,v])=>k.endsWith('위원회')?[[k,v],[k.slice(0,-3)+'위',v]]:[[k,v]]));
const shortCmit=n=>CMIT_ABBR[n]||String(n||'').replace('특별위원회','특위').replace('위원회','위');
const sphereFill = (party, fallback='#a9c8df', alpha=1) => {
  const base=PASTEL_PARTY[party]||fallback;
  if(alpha>=1)return new window.echarts.graphic.RadialGradient(0.28,0.22,0.92,[
    {offset:0,color:'#ffffff'},
    {offset:0.2,color:base},
    {offset:0.72,color:base},
    {offset:1,color:'#526579'}
  ]);
  // 투명한 구: 색을 반투명하게 (가장자리는 더 투명)
  return new window.echarts.graphic.RadialGradient(0.28,0.22,0.92,[
    {offset:0,color:`rgba(255,255,255,${(alpha*.75).toFixed(2)})`},
    {offset:0.2,color:hexA(base,alpha)},
    {offset:0.72,color:hexA(base,alpha*.8)},
    {offset:1,color:hexA('#526579',alpha*.5)}
  ]);
};
let charts = [], active = 'overview', loaded = null, resizeObserver = null;
const $ = (s, root=document) => root.querySelector(s);
function shell() {
  return '<div class="fade-in vl-root"><div class="crumb"><span class="lv">시각분석</span><ol><li><span class="cur"><span class="cn">국회 데이터 비주얼랩</span></span></li></ol></div><div class="vl-head"><div><div class="vl-eyebrow">ASSEMBLY DATA / VISUAL INTELLIGENCE</div><h2 class="page-h">국회 비주얼랩</h2><p class="page-sub">공개된 국회 데이터를 흐름·관계·시간·지역의 관점에서 탐색합니다.</p></div><div class="vl-live"><i></i> DATA-DRIVEN</div></div><div id="vl-stage"><div class="vl-loading"><span></span> 국회 데이터를 분석하고 있습니다…</div></div><p class="vl-footnote">자료: 국회사무처 열린국회정보 Open API · 사이트에 저장된 22대 국회 집계자료 · 지표는 수집 범위 내 단순 집계이며 의정활동의 질적 평가나 인과관계를 뜻하지 않습니다.</p></div>';
}
async function gz(name) {
  const r = await fetch('data/' + name + '.json.gz', {cache:'no-cache'});
  if (!r.ok) throw new Error(name + ' 자료를 불러오지 못했습니다.');
  return JSON.parse(await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).text());
}
async function load() {
  if (loaded) return loaded;
  const [b,v,m] = await Promise.all([gz('bills_lite'),gz('votes'),gz('nwvrqwxyaytdsfvhu')]);
  const members = (m.rows || []).map(x => {
    const committees = String(x.CMIT_NM || '').split(',').map(s=>s.trim()).filter(Boolean);
    return {...x, committees};
  });
  const bills = (b.rows || []).map(r => ({date:String(r[0]||''),committee:b.dicts.c?.[r[1]]||'위원회 미정',result:b.dicts.r?.[r[2]]||'계류 (결과 없음)',proposer:r[3]||'',kind:b.dicts.k?.[r[4]]||'기타',processed:String(r[5]||''),id:r[6]||'',title:r[7]||''}));
  const voteMembers = v.members || [], voteBills = (v.bills || []).filter(x=>x.v);
  const billCount = {};
  bills.forEach(x=>{if(x.proposer)billCount[x.proposer]=(billCount[x.proposer]||0)+1;});
  const stats = voteMembers.map(([code,name,party],i)=>{
    let eligible=0,cast=0,yes=0,no=0,abstain=0,absent=0;
    voteBills.forEach(b=>{const x=b.v[i];if(!x||x===' ')return;eligible++;if(x==='-')absent++;else{cast++;if(x==='Y')yes++;if(x==='N')no++;if(x==='A')abstain++;}});
    const m=members.find(z=>z.MONA_CD===code)||{};
    return {code,name:name||m.HG_NM||code,party:party||m.POLY_NM||'정당 미상',eligible,cast,yes,no,abstain,absent,attendance:eligible?cast/eligible:0,bills:billCount[code]||0,region:m.ORIG_NM||'지역 미상',committees:m.committees||[]};
  }).filter(x=>x.eligible||x.bills);
  loaded={b,v,members,bills,stats,voteBills};
  return loaded;
}
function dispose() {
  charts.forEach(c=>{try{c.dispose();}catch(e){}});
  charts=[];
  if(resizeObserver){resizeObserver.disconnect();resizeObserver=null;}
}
function disposeIn(host) {
  charts=charts.filter(c=>{const dom=c.getDom();if(dom&&host.contains(dom)){try{c.dispose();}catch(e){}return false;}return true;});
}
function card(id,title,sub,wide=false) {
  return '<section class="vl-card'+(wide?' wide':'')+'" data-chart-card="'+id+'"><div class="vl-cardhead"><div><h3>'+title+'</h3>'+(sub?'<p>'+sub+'</p>':'')+'</div><div class="vl-cardtools"><span class="vl-cardmark">PUBLIC DATA</span><button type="button" class="vl-tool" data-vl-expand="'+id+'" aria-label="차트 크게 보기">확대</button><button type="button" class="vl-tool" data-vl-csv="'+id+'">CSV</button></div></div><div class="vl-chart" id="'+id+'"></div></section>';
}
function kpis(d) {
  const done=d.bills.filter(x=>x.processed).length, voted=d.voteBills.length;
  return '<div class="vl-kpis"><div><span>수집 의안</span><b>'+fmt(d.bills.length)+'</b><small>22대 국회</small></div><div><span>처리일 기재</span><b>'+fmt(done)+'</b><small>'+pct(done,d.bills.length)+'%</small></div><div><span>표결 자료 안건</span><b>'+fmt(voted)+'</b><small>본회의</small></div><div><span>활동지표 산출 의원</span><b>'+fmt(d.stats.length)+'</b><small>공개 표결 기준</small></div></div>';
}
// 차트 안의 위원회 전체 이름(항목명·라벨·축)을 모두 약칭으로 바꾼 뒤 그린다
function abbrDeepCmit(o) {
  if (typeof o === 'string') { let t = o; for (const k of Object.keys(CMIT_ABBR).sort((a, b) => b.length - a.length)) if (t.includes(k)) t = t.split(k).join(CMIT_ABBR[k]); return t; }
  if (Array.isArray(o)) return o.map(abbrDeepCmit);
  if (o && typeof o === 'object' && Object.getPrototypeOf(o) === Object.prototype) {
    const out = {};
    for (const k of Object.keys(o)) out[k] = typeof o[k] === 'function' ? o[k] : abbrDeepCmit(o[k]);
    return out;
  }
  return o;
}
function mountChart(id, option) {
  const el=document.getElementById(id);
  if(!el||!window.echarts)return;
  const c=window.echarts.init(el,null,{renderer:'canvas'});
  c.setOption(abbrDeepCmit(option),true);
  charts.push(c);
  c.on('click',p=>{
    const d=p.data||{},name=String(p.name||d.name||d.source||'선택 항목');
    const raw=p.value??d.value??'';
    const value=Array.isArray(raw)?raw.join(' · '):typeof raw==='object'?JSON.stringify(raw):String(raw);
    let panel=el.parentElement.querySelector('.vl-clickdetail');
    if(!panel){panel=document.createElement('div');panel.className='vl-clickdetail';panel.setAttribute('role','status');el.insertAdjacentElement('afterend',panel);}
    const memberId=String(d.id||'').startsWith('m:')?String(d.id).slice(2):'';
    panel.innerHTML='<b>'+esc(name)+'</b>'+(value?'<span> · '+esc(value)+'</span>':'')+(d.source&&d.target?'<span> · '+esc(d.source)+' → '+esc(d.target)+'</span>':'')+(memberId?' · <a href="#/member/'+encodeURIComponent(memberId)+'">의원 상세 보기</a>':'');
  });
  if(!resizeObserver){resizeObserver=new ResizeObserver(()=>charts.forEach(x=>x.resize()));}
  resizeObserver.observe(el);
  return c;
}
function base(extra={}) {
  return Object.assign({backgroundColor:'transparent',animationDuration:850,textStyle:{fontFamily:'Pretendard, sans-serif',color:'#aeb8c6'},tooltip:{trigger:'axis',backgroundColor:'#121923',borderColor:'#344152',textStyle:{color:'#f4f7fb'},confine:true},grid:{left:48,right:24,top:38,bottom:48,containLabel:false},dataZoom:[{type:'inside',filterMode:'none'}],toolbox:{show:true,right:8,feature:{dataView:{show:true,readOnly:true,title:'원자료 보기',lang:['원자료','닫기','새로고침']},magicType:{show:true,type:['line','bar','stack'],title:{line:'선 그래프',bar:'막대 그래프',stack:'누적'}},dataZoom:{show:true,title:{zoom:'영역 확대',back:'확대 해제'}},saveAsImage:{title:'이미지 저장'},restore:{title:'초기화'}}}},extra);
}
function monthKey(date) {
  const v=String(date||'').replaceAll('-','');
  return /^\d{6}/.test(v)?v.slice(0,4)+'-'+v.slice(4,6):'';
}
function monthCounts(rows) {
  const o={};
  rows.forEach(x=>{const k=monthKey(x.date);if(k)o[k]=(o[k]||0)+1;});
  return Object.entries(o).sort((a,b)=>a[0].localeCompare(b[0]));
}
function renderOverview(el,d) {
  el.innerHTML=kpis(d);
}
function renderBillTrend(el,d) {
  const months=monthCounts(d.bills), top=Object.entries(d.bills.reduce((o,x)=>{o[x.committee]=(o[x.committee]||0)+1;return o;},{})).sort((a,b)=>b[1]-a[1]).slice(0,10).map(([k,v])=>[shortCmit(k),v]);
  el.innerHTML='<div class="vl-grid">'+card('vl-month','월별 법안 발의 흐름','월별 발의 건수 · 확대·축소 및 데이터 포인트 확인')+card('vl-committee','법안이 모이는 위원회','현재 수집된 의안의 소관위원회 기준')+card('vl-sankey','법안 흐름: 발의 주체 → 위원회 → 처리결과','공개 집계 필드로 연결한 흐름이며 실제 심사 단계 는 아닙니다.',true)+'</div>';
  mountChart('vl-month',base({tooltip:{trigger:'axis'},xAxis:{type:'category',data:months.map(x=>x[0]),axisLabel:{rotate:35}},yAxis:{type:'value',splitLine:{lineStyle:{color:'#252e3a'}}},series:[{name:'발의 건수',type:'line',smooth:true,data:months.map(x=>x[1]),symbolSize:7,lineStyle:{width:3,color:palette[0]},itemStyle:{color:palette[0]},areaStyle:{opacity:.12,color:palette[0]}}]}));
  mountChart('vl-committee',base({grid:{left:120,right:30,top:18,bottom:20},xAxis:{type:'value',splitLine:{lineStyle:{color:'#252e3a'}}},yAxis:{type:'category',inverse:true,data:top.map(x=>x[0]),axisLabel:{width:110,overflow:'truncate'}},series:[{type:'bar',data:top.map((x,i)=>({value:x[1],itemStyle:{color:palette[i%palette.length],borderRadius:[0,6,6,0]}})),barMaxWidth:18,label:{show:true,position:'right',color:'#dce3ed',formatter:p=>fmt(p.value)}}]}));
  sankey('vl-sankey',d);
}
function sankey(id,d) {
  const edges=new Map(),add=(a,b,n)=>{const k=a+'→'+b;edges.set(k,(edges.get(k)||0)+n);};
  d.bills.forEach(x=>{const cm=shortCmit(x.committee);add(x.kind,cm,1);add(cm,x.result,1);});
  const links=[...edges.entries()].map(([k,value])=>{const [source,target]=k.split('→');return {source,target,value};});
  const names=[...new Set(links.flatMap(x=>[x.source,x.target]))];
  mountChart(id,base({tooltip:{trigger:'item',formatter:p=>p.dataType==='edge'?esc(p.data.source)+' → '+esc(p.data.target)+'<br><b>'+fmt(p.data.value)+'건</b>':esc(p.name)},series:[{type:'sankey',data:names.map((name,i)=>({name,itemStyle:{color:palette[i%palette.length]}})),links:links,orient:'horizontal',nodeAlign:'justify',nodeWidth:15,nodeGap:window.innerWidth<720?4:12,layoutIterations:24,emphasis:{focus:'adjacency'},lineStyle:{color:'gradient',curveness:.5,opacity:.32},label:{color:'#d9e1eb',fontSize:window.innerWidth<720?9:11}}]}));
}
function renderFlow(el,d) {
  const kinds={},committees={},results={};
  d.bills.forEach(x=>{kinds[x.kind]=(kinds[x.kind]||0)+1;committees[x.committee]=(committees[x.committee]||0)+1;results[x.result]=(results[x.result]||0)+1;});
  el.innerHTML='<div class="vl-grid">'+card('vl-flow-sankey','법안 흐름 Sankey','발의 주체·소관위원회·처리결과의 연결 규모',true)+card('vl-kind','발의 주체별 구성','')+card('vl-result','처리결과 구성','')+'</div><div class="vl-note">이 시각화는 수집된 의안 목록의 발의 주체·소관위원회·처리결과 필드를 연결한 것입니다. 각 법안의 소위원회·법사위·본회의 등 실제 심사 단계별 이동 이력은 개별 법안 상세에서 확인해야 합니다.</div>';
  sankey('vl-flow-sankey',d);
  const pie=(id,obj)=>mountChart(id,base({tooltip:{trigger:'item',formatter:p=>esc(p.name)+'<br><b>'+fmt(p.value)+'건 ('+p.percent+'%)</b>'},legend:{bottom:0,textStyle:{color:'#aeb8c6'}},series:[{type:'pie',radius:['38%','68%'],center:['50%','44%'],avoidLabelOverlap:true,itemStyle:{borderColor:'#0d1118',borderWidth:2,borderRadius:5},label:{color:'#dce3ed',formatter:'{b}\n{d}%'},data:Object.entries(obj).sort((a,b)=>b[1]-a[1]).slice(0,12).map((x,i)=>({name:x[0],value:x[1],itemStyle:{color:palette[i%palette.length]}}))}]}));
  pie('vl-kind',kinds);pie('vl-result',results);
}
function renderKeywords(el,d) {
  const terms=['AI','인공지능','저출생','기후','반도체','주거','의료','노동','교육','연금','지역균형'];
  const months=monthCounts(d.bills).map(x=>x[0]);
  const series=terms.map((term,i)=>({name:term,type:'line',smooth:true,symbol:'none',lineStyle:{width:2},data:months.map(m=>d.bills.filter(x=>monthKey(x.date)===m&&String(x.title).includes(term)).length),itemStyle:{color:palette[i%palette.length]}}));
  const totals=terms.map(t=>({name:t,value:d.bills.filter(x=>String(x.title).includes(t)).length})).sort((a,b)=>b.value-a.value);
  el.innerHTML='<div class="vl-grid">'+card('vl-keytrend','정책 키워드 월별 추이','법안명에 키워드가 포함된 건수 · 여러 키워드 중복 집계',true)+card('vl-keyrank','법안명 키워드 언급량','검색 대상은 현재 수집된 법안명입니다.',true)+'</div><div class="vl-note">키워드 포함 여부를 기준으로 한 단순 문자열 집계입니다. 법안 본문 전체의 의미 분석이나 정책 중요도·예산 규모를 뜻하지 않습니다. 표기 방식이 다른 유사어는 별도로 집계됩니다.</div>';
  mountChart('vl-keytrend',base({legend:{type:'scroll',bottom:0,textStyle:{color:'#aeb8c6'}},grid:{left:48,right:20,top:30,bottom:68},xAxis:{type:'category',data:months,axisLabel:{rotate:35}},yAxis:{type:'value',minInterval:1,splitLine:{lineStyle:{color:'#252e3a'}}},series}));
  mountChart('vl-keyrank',base({grid:{left:95,right:35,top:15,bottom:20},xAxis:{type:'value',splitLine:{lineStyle:{color:'#252e3a'}}},yAxis:{type:'category',inverse:true,data:totals.map(x=>x.name)},series:[{type:'bar',data:totals.map((x,i)=>({value:x.value,itemStyle:{color:palette[i%palette.length],borderRadius:[0,5,5,0]}})),label:{show:true,position:'right',color:'#dce3ed'}}]}));
}
function renderNetwork(el,d) {
  const partyNodes=new Map(),committeeNodes=new Map(),memberNodes=[],links=[];
  const countByCode={};d.bills.forEach(x=>{if(x.proposer)countByCode[x.proposer]=(countByCode[x.proposer]||0)+1;});
  const people=d.members.filter(m=>m.MONA_CD).slice().sort((a,b)=>(countByCode[b.MONA_CD]||0)-(countByCode[a.MONA_CD]||0)).slice(0,110);
  people.forEach((m,i)=>{
    const party=m.POLY_NM||'정당 미상',com=(m.committees||[]).find(x=>!/특별|국정조사/.test(x))||(m.committees||[])[0]||'위원회 미상';
    if(!partyNodes.has(party))partyNodes.set(party,{id:'p:'+party,name:party,category:0,symbolSize:30,itemStyle:{color:PARTY[party]||palette[3]}});
    if(!committeeNodes.has(com))committeeNodes.set(com,{id:'c:'+com,name:com,category:1,symbolSize:22,itemStyle:{color:palette[1]}});
    memberNodes.push({id:'m:'+m.MONA_CD,name:m.HG_NM||m.MONA_CD,category:2,symbolSize:Math.max(7,Math.min(18,8+Math.sqrt(countByCode[m.MONA_CD]||0))),itemStyle:{color:PARTY[party]||palette[3]},party,committee:com});
    links.push({source:'p:'+party,target:'m:'+m.MONA_CD,value:1},{source:'m:'+m.MONA_CD,target:'c:'+com,value:1});
  });
  const nodes=[...partyNodes.values(),...committeeNodes.values(),...memberNodes];
  el.innerHTML='<div class="vl-grid">'+card('vl-network','정당 · 의원 · 위원회 관계망','노드를 드래그하고 확대·축소해 연결 구조를 살펴보세요.',true)+card('vl-network-party','정당별 의원 구성','관계망에 포함된 의원 기준')+'</div><div class="vl-note">관계망은 저장된 의원 인적사항의 정당·소속위원회 필드를 연결한 탐색용 그림입니다. 다중 위원회 소속은 대표 상임위원회 하나로 단순화했으며, 정당 간 협력·정책적 친밀도 등을 의미하지 않습니다. 복잡도를 낮추기 위해 대표발의 건수가 많은 의원 최대 110명을 표시합니다.</div>';
  mountChart('vl-network',base({tooltip:{trigger:'item',formatter:p=>p.dataType==='node'?'<b>'+esc(p.data.name)+'</b>'+(p.data.party?'<br>'+esc(p.data.party)+' · '+esc(p.data.committee):''):'연결'},legend:[{data:['정당','위원회','의원'],textStyle:{color:'#aeb8c6'},top:4}],series:[{type:'graph',layout:'force',data:nodes.map(n=>({...n,category:n.category})),links,categories:[{name:'정당'},{name:'위원회'},{name:'의원'}],roam:true,draggable:true,focusNodeAdjacency:true,force:{repulsion:260,gravity:.08,edgeLength:[35,105],layoutAnimation:true},edgeSymbol:['none','none'],lineStyle:{color:'source',curveness:.08,opacity:.28},label:{show:true,position:'right',color:'#dce3ed',fontSize:10},emphasis:{focus:'adjacency',lineStyle:{width:2,opacity:.8}}}]}));
  const parties={};people.forEach(m=>{const p=m.POLY_NM||'정당 미상';parties[p]=(parties[p]||0)+1;});
}
function renderObsidianGraph(el,d) {
  const counts={};
  d.bills.forEach(b=>{if(b.proposer)counts[b.proposer]=(counts[b.proposer]||0)+1;});
  const people=d.members.filter(m=>m.MONA_CD).slice().sort((a,b)=>(counts[b.MONA_CD]||0)-(counts[a.MONA_CD]||0)).slice(0,90);
  const members=people.map(m=>({code:m.MONA_CD,name:m.HG_NM||m.MONA_CD,party:m.POLY_NM||'정당 미상',committee:(m.committees||[]).find(x=>!/특별|국정조사/.test(x))||(m.committees||[])[0]||'위원회 미상',bills:counts[m.MONA_CD]||0}));
  const billByMember=new Map();
  d.bills.filter(b=>b.proposer&&b.title).forEach(b=>{if(!billByMember.has(b.proposer))billByMember.set(b.proposer,[]);billByMember.get(b.proposer).push(b);});
  const roots=members.slice().sort((a,b)=>a.name.localeCompare(b.name,'ko')).map(m=>'<option value="'+esc(m.code)+'">'+esc(m.name)+' · '+esc(m.party)+'</option>').join('');
  el.innerHTML='<section class="vl-card wide ob-graph-card"><div class="vl-cardhead"><div><h3>국회 관계 그래프</h3><p>의원 사이의 관계를 공동발의와 공동 정책세미나 건수로 연결해 탐색합니다. 법안 노드는 필요할 때만 켭니다.</p></div><div class="ob-headtools"><span class="vl-cardmark">EXPLORER</span><button type="button" class="vl-tool ob-fullscreen-btn" id="ob-fullscreen" aria-pressed="false">전체 화면</button></div></div><div class="ob-controls"><label>탐색 방식 <select id="ob-mode"><option value="global" selected>전체 그래프</option><option value="local">선택 의원 중심</option></select></label><label>중심 의원 <select id="ob-root"><option value="">의원 선택</option>'+roots+'</select></label><label>연결 범위 <select id="ob-depth"><option value="1">직접 연결만</option><option value="2" selected>간접 연결까지</option><option value="1b">직접 연결 + 법안</option><option value="2b">간접 연결까지 + 법안</option></select></label><input id="ob-search" type="search" placeholder="의원·정당·위원회·법안 검색" aria-label="관계 그래프 검색"><button class="btn" id="ob-reset" type="button">초기화</button></div><div class="ob-legend"><span><i class="ob-dot member"></i>의원</span><span><i class="ob-dot party"></i>정당</span><span><i class="ob-dot committee"></i>위원회</span><span><i class="ob-dot bill"></i>법안</span><span id="ob-count"></span><span class="ob-hint" style="font-size:12px;color:var(--sub)">점선 · 굵기: 공동발의 건수 · 하늘색에서 살구색으로 갈수록: 공동 정책세미나 건수</span></div><div id="vl-obsidian" class="vl-chart ob-canvas" role="img" aria-label="의원, 정당, 위원회, 법안 및 공동발의 협력관계 그래프"></div><div class="ob-billshelf" style="margin:14px 0;padding:14px;border:1px solid var(--line,#354052);border-radius:12px"><div style="display:flex;justify-content:space-between;gap:12px;margin-bottom:10px"><b>선택 의원의 대표발의 법안</b><span id="ob-bill-count">의원을 선택하면 표시됩니다</span></div><div id="ob-bill-list" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:8px"></div></div><div id="ob-detail" class="ob-detail" aria-live="polite"><b>노드를 선택해 보세요.</b><span>법안 노드를 선택하면 국회 공개 API에서 공동발의자 전체를 불러옵니다.</span></div><div id="ob-co" style="margin-top:10px;font-size:13px"></div><div class="vl-note">의원·정당·위원회·대표발의 법안은 사이트 수집자료 기준입니다. 법안 노드를 선택하면 해당 의안의 대표·공동발의자 전체를 실시간 조회해 추가합니다. 의원 간 협력선은 같은 법안을 함께 발의한 기록을 뜻하며, 공동발의 법안이 여러 건일수록 연결 강도가 커집니다. 이는 확인 가능한 입법 협업 지표이지 정책적 입장 일치·친분·정치적 연대를 단정하지 않습니다.</div></section>';
  const chartEl=$('#vl-obsidian'), detail=$('#ob-detail'), mode=$('#ob-mode'), root=$('#ob-root'), depth=$('#ob-depth'), search=$('#ob-search'), billList=$('#ob-bill-list'), billCount=$('#ob-bill-count');
  const graphCard=el.querySelector('.ob-graph-card'),fullBtn=$('#ob-fullscreen');
  const resizeObsidian=()=>{const ch=window.echarts?.getInstanceByDom(chartEl);if(ch)requestAnimationFrame(()=>ch.resize());};
  const setFullLabel=on=>{fullBtn.textContent=on?'전체 화면 닫기':'전체 화면';fullBtn.setAttribute('aria-pressed',String(on));};
  const closeFallback=()=>{graphCard.classList.remove('ob-fallback-fullscreen');document.body.classList.remove('ob-no-scroll');setFullLabel(false);resizeObsidian();};
  fullBtn.addEventListener('click',async()=>{
    if(document.fullscreenElement===graphCard){await document.exitFullscreen();return;}
    if(graphCard.classList.contains('ob-fallback-fullscreen')){closeFallback();return;}
    if(graphCard.requestFullscreen){try{await graphCard.requestFullscreen();return;}catch(e){}}
    graphCard.classList.add('ob-fallback-fullscreen');document.body.classList.add('ob-no-scroll');setFullLabel(true);resizeObsidian();
  });
  document.addEventListener('fullscreenchange',()=>{const on=document.fullscreenElement===graphCard;setFullLabel(on);resizeObsidian();});
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&graphCard.classList.contains('ob-fallback-fullscreen'))closeFallback();});

  const allNodes=[],allLinks=[],memberMap=new Map(),expandedBills=new Set(),proposerCache=new Map();
  const addNode=n=>{if(!allNodes.some(x=>x.id===n.id))allNodes.push(n);};
  const addMember=(person)=>{
    const code=person.code||'',name=person.name||code||'이름 미상';
    const known=members.find(m=>m.code===code)||members.find(m=>m.name===name);
    const resolvedCode=code||known?.code||'';
    const id=resolvedCode?'m:'+resolvedCode:'mn:'+name;
    const party=person.party||known?.party||FORMER_PARTY[resolvedCode]||'정당 미상';
    const committee=known?.committee||'위원회 미상';
    const former=!known;const memLabel={show:true,formatter:p=>p.data.name+(former?' (전직)':''),backgroundColor:'rgba(0,0,0,.88)',padding:[3,7],borderRadius:6,color:'#ffffff',fontSize:12,fontWeight:700,borderColor:'rgba(255,255,255,.18)',borderWidth:1};addNode({id,name,kind:former?'전직 의원':'의원',former,category:0,symbolSize:known?Math.max(12,Math.min(26,12+Math.sqrt(known.bills))):14,itemStyle:{color:sphereFill(party),borderColor:'rgba(255,255,255,.58)',borderWidth:0.8,shadowBlur:9,shadowColor:'rgba(130,170,210,.24)',opacity:former?.7:1},party,committee,code:code||undefined,label:memLabel});
    if(!allLinks.some(l=>l.source===id&&l.target==='p:'+party))allLinks.push({source:id,target:'p:'+party,kind:'소속 정당'});
    addNode({id:'p:'+party,name:party,kind:'정당',category:1,symbolSize:42,label:{show:true,fontSize:17,fontWeight:700,color:'#f2f5fa'},itemStyle:{color:sphereFill(party,'#c5b5ec'),borderColor:'rgba(255,255,255,.72)',borderWidth:1.1,shadowBlur:16,shadowColor:'rgba(180,190,235,.34)'}});
    if(known){
      addNode({id:'c:'+committee,name:committee,kind:'위원회',category:2,symbolSize:32,label:{show:true,fontSize:14,fontWeight:600,color:'#e4f7f6',formatter:p=>shortCmit(p.data.name)},itemStyle:{color:sphereFill('','#9be0df',.45),borderColor:'rgba(255,255,255,.35)',borderWidth:0.8,shadowBlur:10,shadowColor:'rgba(110,210,210,.18)'}});
      if(!allLinks.some(l=>l.source===id&&l.target==='c:'+committee))allLinks.push({source:id,target:'c:'+committee,kind:'소속 위원회'});
    }
    memberMap.set(id,{...person,code:resolvedCode,name,party,committee});
    return id;
  };
  members.forEach(m=>addMember(m));
  members.forEach(m=>{
    const mid='m:'+m.code;
    (billByMember.get(m.code)||[]).slice(0,2).forEach((b,i)=>{
      const bid='b:'+m.code+':'+i;
      addNode({id:bid,name:b.title,kind:'대표발의 법안',category:3,symbolSize:20,itemStyle:{color:sphereFill('','#f4d39a'),borderColor:'rgba(255,255,255,.7)',borderWidth:1,shadowBlur:10,shadowColor:'rgba(245,205,140,.28)'},billId:b.id,proposer:m.name,result:b.result,committee:b.committee,date:b.date});
      allLinks.push({source:mid,target:bid,kind:'대표발의'});
    });
  });
  const fetchProposers=async billId=>{
    if(proposerCache.has(billId))return proposerCache.get(billId);
    const p=(async()=>{
      const url='https://assembly-terminal.loydnam.workers.dev/raw/BILLINFOPPSR?age=22&BILL_ID='+encodeURIComponent(billId)+'&pSize=100&pIndex=1';
      const readPage=async page=>{
        const pageUrl='https://assembly-terminal.loydnam.workers.dev/raw/BILLINFOPPSR?age=22&BILL_ID='+encodeURIComponent(billId)+'&pSize=100&pIndex='+page;
        const response=await fetch(pageUrl,{cache:'no-store'});
        if(!response.ok)throw new Error('공동발의자 조회 실패 ('+response.status+')');
        const json=await response.json(),block=json.BILLINFOPPSR;
        if(!block)throw new Error(json.RESULT?.MESSAGE||json.error||'공동발의자 자료가 없습니다.');
        const total=Number(block[0]?.head?.find(h=>'list_total_count'in h)?.list_total_count||0);
        return {total,rows:block[1]?.row||[]};
      };
      const first=await readPage(1),pages=Math.ceil(first.total/100);
      const rest=await Promise.all(Array.from({length:Math.max(0,pages-1)},(_,i)=>readPage(i+2)));
      return first.rows.concat(...rest.map(x=>x.rows));
    })();
    proposerCache.set(billId,p);
    p.catch(()=>proposerCache.delete(billId));
    return p;
  };
  const expandBill=async node=>{
    if(!node.billId||expandedBills.has(node.billId))return;
    expandedBills.add(node.billId);
    detail.innerHTML='<b>'+esc(node.name)+'</b><span>공동발의자 전체를 국회 공개 API에서 조회하고 있습니다…</span>';
    try{
      const rows=await fetchProposers(node.billId);
      const roster=rows.map(r=>({name:String(r.PPSR_NM||'').trim(),party:String(r.PPSR_POLY_NM||'').trim(),code:String(r.NASS_CD||'').trim(),role:String(r.REP_DIV||r.PPSR_ROLE||'공동발의').trim()})).filter(x=>x.name);
      if(!roster.length){detail.innerHTML='<b>'+esc(node.name)+'</b><span>공동발의자 상세자료가 공개 API에서 확인되지 않았습니다.</span>';return;}
      const ids=roster.map(addMember);
      ids.forEach((id,i)=>allLinks.push({source:node.id,target:id,kind:roster[i].role==='대표발의'?'대표발의':'공동발의 참여'}));
      for(let i=0;i<ids.length;i++)for(let j=i+1;j<ids.length;j++){
        const a=ids[i],b=ids[j];
        const existing=allLinks.find(l=>l.kind==='공동발의 협력'&&((l.source===a&&l.target===b)||(l.source===b&&l.target===a)));
        if(existing){existing.value=(Number(existing.value)||1)+1;existing.lineStyle={...(existing.lineStyle||{}),width:Math.min(1.2+existing.value*.65,4),color:'#d5a85d',opacity:.78};}
        else allLinks.push({source:a,target:b,kind:'공동발의 협력',value:1,lineStyle:{width:1.85,color:'#d5a85d',opacity:.78}});
      }
      detail.innerHTML='<div><b>'+esc(node.name)+'</b><span>'+fmt(roster.length)+'명 확인 · 대표발의 '+fmt(roster.filter(x=>x.role==='대표발의').length)+'명 · 공동발의 '+fmt(roster.filter(x=>x.role!=='대표발의').length)+'명</span></div><span>함께 발의한 의원을 그래프에 추가했습니다. 다른 법안도 확장하면 반복 공동발의 횟수가 연결 강도에 반영됩니다.</span><a class="ob-open" href="https://likms.assembly.go.kr/bill/billDetail.do?billId='+encodeURIComponent(node.billId)+'" target="_blank" rel="noopener">의안정보시스템 원문 ↗</a>';
      draw();
    }catch(error){
      detail.innerHTML='<b>'+esc(node.name)+'</b><span>'+esc(error.message||'공동발의자 자료를 불러오지 못했습니다.')+'</span>';
    }
  };
  const expandMemberBills=code=>{
    const own=d.bills.filter(b=>b.proposer===code&&b.title);
    own.forEach(b=>{
      const bid='b:'+code+':'+b.id;
      addNode({id:bid,name:b.title,kind:'대표발의 법안',category:3,symbolSize:10,itemStyle:{color:'#d5a85d'},billId:b.id,proposer:members.find(m=>m.code===code)?.name||code,result:b.result,committee:b.committee,date:b.date});
      if(!allLinks.some(l=>l.source==='m:'+code&&l.target===bid))allLinks.push({source:'m:'+code,target:bid,kind:'대표발의'});
    });
  };
  // 연결 범위 선택지: 1·2는 연결 단계, 뒤에 b가 붙으면 법안 노드를 함께 보인다
  const scopeLevel=()=>depth.value.startsWith('1')?'1':'2';
  const billsOn=()=>depth.value.endsWith('b');
  const setBills=on=>{depth.value=scopeLevel()+(on?'b':'');draw();};
  // 선택한 의원을 가운데에 고정하고, 그 노드를 반짝이게 한다 (데이터만 바꿔 레이아웃 위치는 유지)
  const makeOption=(focus='',local=false)=>{
    let nodes=allNodes,links=allLinks;
    if(local&&focus){
      const one=new Set([focus]),two=new Set([focus]);
      allLinks.forEach(l=>{if(l.source===focus)one.add(l.target);if(l.target===focus)one.add(l.source);});
      one.forEach(id=>{allLinks.forEach(l=>{if(l.source===id)two.add(l.target);if(l.target===id)two.add(l.source);});});
      const allowed=scopeLevel()==='1'?one:two;
      nodes=allNodes.filter(n=>allowed.has(n.id));links=allLinks.filter(l=>allowed.has(l.source)&&allowed.has(l.target));
    }
    if(!billsOn()){const hide=new Set(nodes.filter(n=>n.kind==='대표발의 법안').map(n=>n.id));nodes=nodes.filter(n=>!hide.has(n.id));links=links.filter(l=>!hide.has(l.source)&&!hide.has(l.target));}
    const q=search.value.trim().toLocaleLowerCase();
    if(q){const found=nodes.filter(n=>n.name.toLocaleLowerCase().includes(q));const ids=new Set(found.map(n=>n.id));found.forEach(n=>{allLinks.forEach(l=>{if(l.source===n.id)ids.add(l.target);if(l.target===n.id)ids.add(l.source);});});nodes=nodes.filter(n=>ids.has(n.id));links=links.filter(l=>ids.has(l.source)&&ids.has(l.target));}
    $('#ob-count').textContent='노드 '+fmt(nodes.length)+'개 · 연결 '+fmt(links.length)+'개';
    const hub=focus?nodes.find(n=>n.id===focus):null;
    const CW=chartEl.clientWidth||800,CH=chartEl.clientHeight||520;
    if(hub)nodes=nodes.map(n=>n===hub?{...n,x:CW/2,y:CH/2,fixed:true}:n);
    // 좁은 화면(모바일)에서는 의원 이름이 서로 겹치므로 기본은 숨기고, 누르거나 가리킨 의원만 이름을 보인다
    if(CW<600)nodes=nodes.map(n=>n.kind==='의원'&&n.id!==focus?{...n,label:{show:false},emphasis:{label:{show:true}}}:n);
    const chart=window.echarts.getInstanceByDom(chartEl)||window.echarts.init(chartEl);
    chart.setOption(base({tooltip:{formatter:p=>p.dataType==='node'?'<b>'+esc(p.data.name)+'</b><br>'+esc(p.data.kind)+(p.data.party?'<br>'+esc(p.data.party):'')+(p.data.committee&&p.data.committee!=='위원회 미상'?'<br>'+esc(p.data.committee):'')+(p.data.billId?'<br>의안번호 '+esc(p.data.billId):''):'관계: '+esc(p.data.kind||'연결')+(p.data.cos!=null?' · 공동발의 '+fmt(p.data.cos)+'건 · 공동 정책세미나 '+fmt(p.data.sem)+'건':(p.data.value?' · 공동발의 '+fmt(p.data.value)+'건':''))},animationDuration:650,series:[{type:'graph',layout:'force',roam:true,draggable:true,scaleLimit:{min:.25,max:4},data:nodes,links,categories:[{name:'의원'},{name:'정당'},{name:'위원회'},{name:'법안'}],force:{repulsion:260,gravity:.06,edgeLength:[40,150],layoutAnimation:true},edgeSymbol:['none','none'],lineStyle:{color:'source',opacity:.35,curveness:.12,type:'solid'},label:{show:true,position:'right',color:'#dce3ed',fontSize:11,formatter:p=>p.data.kind==='대표발의 법안'?(p.data.name.length>28?p.data.name.slice(0,28)+'…':p.data.name):p.data.name},emphasis:{focus:'adjacency',lineStyle:{width:2,opacity:.85},label:{show:true,fontSize:13}}}]}),true);
    
    chart.off('click');
    chart.on('click',p=>{
      if(p.dataType!=='node')return;
      const n=p.data;
      detail.innerHTML='<div><b>'+esc(n.name)+'</b><span>'+esc(n.kind||'')+(n.party?' · '+esc(n.party):'')+(n.committee&&n.committee!=='위원회 미상'?' · '+esc(n.committee):'')+(n.bills!=null?' · 대표발의 '+fmt(n.bills)+'건':'')+(n.billId?' · 의안번호 '+esc(n.billId):'')+(n.date?' · 발의 '+esc(n.date):'')+'</span></div>'+(n.kind==='의원'&&n.code?'<a class="ob-open" href="#/member/'+encodeURIComponent(n.code)+'">의원 상세 보기 ↗</a>':n.kind==='대표발의 법안'&&n.billId?'<span>공동발의자 정보를 불러옵니다…</span>':'');
      if(n.kind==='대표발의 법안'&&n.billId){if(mode.value==='local')depth.value='2'+(billsOn()?'b':'');expandBill(n);}
      if(n.kind==='의원'&&mode.value==='local'&&n.code){root.value=n.code;draw();}
      if(n.kind==='의원'&&mode.value==='global'&&n.code)root.value=n.code;
    });
  };
  const LIM=2;let billOpen=false,lastRoot=null;
  const paintBills=()=>{
    const selected=mode.value==='local'?(billByMember.get(root.value)||[]):[];
    if(root.value!==lastRoot){billOpen=false;lastRoot=root.value;}
    billCount.textContent=mode.value==='local'&&root.value?fmt(selected.length)+'건':'의원 중심 모드에서 표시';
    if(!selected.length){billList.innerHTML='<span>선택한 의원의 대표발의 법안이 없습니다. 다른 의원을 선택하거나 기간 필터를 확인해 주세요.</span>';return;}
    let h=selected.map((b,i)=>'<button type="button" data-ob-bill-index="'+i+'"'+(i>=LIM&&!billOpen?' hidden':'')+' style="text-align:left;padding:10px 12px;border:1px solid #9b783d;border-radius:9px;background:rgba(213,168,93,.09);color:inherit;cursor:pointer"><span style="display:block;font-weight:650">'+esc(b.title||'제목 미상')+'</span><small style="display:block;margin-top:5px;opacity:.72">'+esc(b.date||'')+' · '+esc(b.committee||'위원회 미정')+'</small></button>').join('');
    if(selected.length>LIM)h+='<button type="button" data-ob-bill-more aria-expanded="'+billOpen+'" style="justify-self:start;padding:6px 12px;border:1px solid #9b783d;border-radius:999px;background:none;color:inherit;cursor:pointer">'+(billOpen?'접기':'나머지 '+fmt(selected.length-LIM)+'건 펼쳐보기')+'</button>';
    billList.innerHTML=h;
  };
  let coPairs=null,coAddedGlobal=false;
  const loadCo=async()=>{try{const r=await fetch('data/cosponsor_pairs.json.gz',{cache:'no-cache'});if(!r.ok)throw 0;coPairs=JSON.parse(await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).text());}catch(e){coPairs=false;}return coPairs;};
  // 선 굵기 = 공동발의 건수(제곱근으로 완만하게), 친밀도 = 공동 정책세미나 건수(진할수록 주황, 불투명). 선은 점선.
  // 색은 예산 프리즘 트리의 파스텔 팔레트(#7cc4ff·#c9a7ff·#ffc27a)를 쓴다: 공동 정책세미나가 적으면 하늘색, 많으면 살구색
  const PASTEL=[[124,196,255],[201,167,255],[255,194,122]];
  const pastelAt=t=>{const seg=t<.5?[0,1,(t)*2]:[1,2,(t-.5)*2];const a=PASTEL[seg[0]],b=PASTEL[seg[1]],u=seg[2];return 'rgb('+a.map((v,i)=>Math.round(v+(b[i]-v)*u)).join(',')+')';};
  // 강도 = 공동발의 + 공동 정책세미나 건수 합. 강도 구간별로 굵기를 나눈다 (강 5px · 중 3.5px · 약 2.2px · 미약 1.2px)
  const coWidth=s=>s>=40?5:s>=15?3.5:s>=5?2.2:1.2;
  const coStyle=(cos,sem)=>{const t=Math.min(1,Math.log2(1+sem)/6);return {width:coWidth(cos+sem),color:pastelAt(t),opacity:+(0.6+0.3*t).toFixed(2),type:'solid'};};
  const addCoLink=(a,b,cos0,sem0)=>{if(a===b)return;const cos=Number(cos0)||0,sem=Number(sem0)||0;if(!allLinks.some(l=>l.kind==='공동 관계'&&((l.source===a&&l.target===b)||(l.source===b&&l.target===a))))allLinks.push({source:a,target:b,kind:'공동 관계',value:Math.log1p(cos+sem),cos,sem,lineStyle:coStyle(cos,sem)});};
  const coMember=code=>{const pm=coPairs.members[code]||{};return addMember({code,name:pm.name||code,party:pm.party||''});};
  const expandCo=code=>{if(!coPairs||!coPairs.members[code])return;const rid=coMember(code);coPairs.members[code].partners.slice(0,10).forEach(([pc,c,sm])=>addCoLink(rid,coMember(pc),c,sm));};
  // 전체 보기: 의원 한 명당 최대 10개 관계, 전체 최대 60개 선
  const expandCoGlobal=()=>{if(!coPairs||coAddedGlobal)return;coAddedGlobal=true;const deg={};let n=0;for(const [a,b,c,sm] of coPairs.pairs_top){if(n>=60)break;if((deg[a]||0)>=10||(deg[b]||0)>=10)continue;deg[a]=(deg[a]||0)+1;deg[b]=(deg[b]||0)+1;n++;addCoLink(coMember(a),coMember(b),c,sm);}};
  const renderCo=code=>{
    const el=$('#ob-co');if(!el||coPairs===null)return;
    if(!coPairs){el.innerHTML='<span class="ad-muted">관계 통계 파일이 아직 없습니다. 주간 집계 후 표시됩니다.</span>';return;}
    const head='<div><b>의원 관계 통계</b> <span class="ad-muted">집계 '+esc(coPairs.updated)+' · 공동발의 의안 '+fmt(coPairs.bills)+'/'+fmt(coPairs.bills_total)+'건 · 공동 정책세미나 '+fmt(coPairs.seminars)+'건</span></div>';
    const m=code&&coPairs.members[code];
    if(!m){el.innerHTML=head+'<span>의원을 선택하면 공동발의·공동 정책세미나로 가장 가까운 의원을 보여줍니다.</span>';return;}
    el.innerHTML=head+'<div style="margin-top:4px">'+esc(m.name)+' · 공동발의 집계 의안 '+fmt(m.bills)+'건</div><ol style="margin:8px 0 0;padding-left:18px;display:grid;gap:4px">'+m.partners.slice(0,10).map(([pc,c,sm])=>{const p=coPairs.members[pc]||{};return '<li style="display:flex;justify-content:space-between;gap:8px"><span>'+esc(p.name||pc)+' <small class="ad-muted">'+esc(p.party||'')+'</small></span><b>공동발의 '+fmt(c)+' · 세미나 '+fmt(sm)+'</b></li>';}).join('')+'</ol>';
  };
  const draw=()=>{
    if(mode.value==='local'&&root.value)expandMemberBills(root.value);
    if(coPairs){if(mode.value==='local'&&root.value)expandCo(root.value);else if(mode.value==='global')expandCoGlobal();}
    renderCo(mode.value==='local'?root.value:'');
    paintBills();
    makeOption(root.value?'m:'+root.value:'',mode.value==='local');
  };
  const selectedBill=i=>(billByMember.get(root.value)||[])[Number(i)];
  billList.addEventListener('click',e=>{
    if(e.target.closest('[data-ob-bill-more]')){billOpen=!billOpen;paintBills();return;}
    const button=e.target.closest('[data-ob-bill-index]');if(!button)return;
    const b=selectedBill(button.dataset.obBillIndex);if(!b)return;
    const node=allNodes.find(n=>n.id==='b:'+root.value+':'+b.id);
    if(node){setBills(true);depth.value='2b';detail.innerHTML='<b>'+esc(node.name)+'</b><span>공동발의자 정보를 불러옵니다…</span>';expandBill(node);}
  });
  mode.addEventListener('change',draw);root.addEventListener('change',draw);depth.addEventListener('change',draw);
  search.addEventListener('input',draw);
  $('#ob-reset').addEventListener('click',()=>{mode.value='global';root.value='';depth.value='2';search.value='';detail.innerHTML='<b>노드를 선택해 보세요.</b><span>법안 노드를 선택하면 국회 공개 API에서 공동발의자 전체를 불러옵니다.</span>';draw();});
  if(members.length)root.value=members[0].code;
  draw();
  loadCo().then(()=>draw());
}
function renderActivity(el,d) {
  const top=d.stats.slice().sort((a,b)=>b.bills-a.bills).slice(0,18);
  const avg=d.stats.reduce((a,x)=>a+x.attendance,0)/Math.max(1,d.stats.length);
  el.innerHTML='<div class="vl-kpis compact"><div><span>평균 표결 참여율</span><b>'+pct(d.stats.reduce((a,x)=>a+x.attendance,0),d.stats.length)+'%</b><small>의원별 단순 평균</small></div><div><span>대표발의 의원</span><b>'+fmt(d.stats.filter(x=>x.bills>0).length)+'</b><small>저장 의안 기준</small></div><div><span>최다 대표발의</span><b>'+fmt(Math.max(0,...d.stats.map(x=>x.bills)))+'</b><small>건</small></div></div><div class="vl-grid">'+card('vl-scatter','의원별 활동 분포','가로축: 대표발의 건수 · 세로축: 본회의 표결 참여율 · 점 크기: 표결 참여 건수',true)+'</div><div class="vl-note">표결 참여율은 수집된 본회의 표결에서 찬성·반대·기권한 비율이며 회의 전체 출석률이 아닙니다. 대표발의 건수와 표결 참여율은 활동의 양적 지표로, 의정활동의 질이나 성과 순위가 아닙니다.</div>';
  mountChart('vl-scatter',base({tooltip:{trigger:'item',formatter:p=>'<b>'+esc(p.data.name)+'</b><br>정당: '+esc(p.data.party)+'<br>대표발의: '+fmt(p.data.value[0])+'건<br>표결 참여율: '+pct(p.data.value[1],100)+'%<br>표결 참여: '+fmt(p.data.value[2])+'건'},grid:{left:window.innerWidth<720?30:58,right:28,top:30,bottom:52},xAxis:{name:'대표발의 건수',nameLocation:'middle',nameGap:32,type:'value',splitLine:{lineStyle:{color:'#252e3a'}}},yAxis:{name:'참여율 (%)',type:'value',min:0,max:100,splitLine:{lineStyle:{color:'#252e3a'}}},series:[{type:'scatter',symbolSize:v=>Math.max(4,Math.min(13,(7+Math.sqrt(v[2]))/2)),data:d.stats.map(x=>({name:x.name,party:x.party,value:[x.bills,Math.round(x.attendance*100),x.cast],itemStyle:{color:PARTY[x.party]||palette[3],opacity:.78}})),emphasis:{focus:'self',label:{show:true,formatter:p=>p.data.name,position:'top',color:'#fff'}}}]}));
}
function regionKey(value) {
  let s=String(value||'').replace(/\s+/g,'');
  // 2026 행정통합(전남광주통합특별시) 표기를 기존 선거구 이름(광주·전남)으로 되돌림
  if(/^전남광주통합특별시/.test(s)){const rest=s.replace(/^전남광주통합특별시/,'');s=(/^(광산구|동구남구|북구|서구)/.test(rest)?'광주':'전남')+rest;}
  s=s.replace(/^세종세종/,'세종');
  const aliases=[[/^서울특별시/,'서울'],[/^부산광역시/,'부산'],[/^대구광역시/,'대구'],[/^인천광역시/,'인천'],[/^광주광역시/,'광주'],[/^대전광역시/,'대전'],[/^울산광역시/,'울산'],[/^세종특별자치시/,'세종'],[/^경기도/,'경기'],[/^강원특별자치도|^강원도/,'강원'],[/^충청북도/,'충북'],[/^충청남도/,'충남'],[/^전북특별자치도|^전라북도/,'전북'],[/^전라남도/,'전남'],[/^경상북도/,'경북'],[/^경상남도/,'경남'],[/^제주특별자치도/,'제주']];
  for(const [re,to] of aliases){if(re.test(s)){s=s.replace(re,to);break;}}
  return s.replace(/[시군구]/g,'');
}
function renderRegion(el,d) {
  const regions={};d.members.forEach(m=>{const r=m.ORIG_NM||'지역 미상';regions[r]=(regions[r]||0)+1;});
  const arr=Object.entries(regions).sort((a,b)=>b[1]-a[1]);
  const byKey={};d.members.forEach(m=>{const k=regionKey(m.ORIG_NM);(byKey[k]||(byKey[k]=[])).push(m);});
  el.innerHTML='<div class="vl-grid">'+card('vl-region-map','제22대 국회의원 지역구 지도','254개 선거구 경계 · 현역 의원 정당별 색상',true)+'</div><div class="vl-note">지도 경계: 오마이뉴스 「2024년 제22대 총선 254개 지역구 GeoJSON」(MIT 라이선스). 의원 정보는 국회 공개자료의 지역구 표기를 정규화해 연결했습니다. 경계는 2024년 총선 기준이며, 지역구 통합·분할 등 이후 변경을 자동 반영하지 않습니다. 비례대표와 지역구 명칭이 일치하지 않는 경우는 미연결로 표시될 수 있습니다.</div>';
  const loadMap=async()=>{
    try{
      const response=await fetch('data/2024_22_Elec_simplify.json',{cache:'force-cache'});
      if(!response.ok)throw new Error('선거구 경계 자료를 불러오지 못했습니다.');
      const geo=await response.json();
      if(!document.getElementById('vl-region-map'))return;
      window.echarts.registerMap('assembly-districts-22',geo);
      const mapData=(geo.features||[]).map(f=>{
        const p=f.properties||{},list=byKey[regionKey(p.SIDO_SGG)]||[],m=list[0]||{};
        return {name:p.SIDO_SGG||p.SGG,value:list.length,party:m.POLY_NM||'',memberName:m.HG_NM||'',id:m.MONA_CD?'m:'+m.MONA_CD:'',count:list.length,itemStyle:{areaColor:PARTY[m.POLY_NM]||'#394454'}};
      });
      mountChart('vl-region-map',base({tooltip:{trigger:'item',formatter:p=>{
        const x=p.data||{};
        return '<b>'+esc(p.name)+'</b><br>현역 의원 '+fmt(x.count||0)+'명'+(x.party?'<br>정당: '+esc(x.party):'')+(x.memberName?'<br>의원: '+esc(x.memberName):'');
      }},series:[{type:'map',map:'assembly-districts-22',nameProperty:'SIDO_SGG',roam:true,selectedMode:'single',zoom:1.05,layoutCenter:['50%','52%'],layoutSize:'94%',label:{show:false},itemStyle:{areaColor:'#303b49',borderColor:'#8b98a9',borderWidth:.65},emphasis:{label:{show:true,color:'#fff',fontSize:11},itemStyle:{areaColor:'#28cc95',borderColor:'#fff',borderWidth:1.2}},select:{label:{show:true,color:'#fff'},itemStyle:{areaColor:'#28cc95'}},data:mapData}]}));
    }catch(e){
      const node=document.getElementById('vl-region-map');
      if(node)node.innerHTML='<div class="vl-note">지역구 지도를 표시하지 못했습니다. 잠시 후 다시 시도해 주세요.</div>';
    }
  };
  loadMap();
}
function renderDuration(el,d) {
  const days=d.bills.filter(x=>/^\d{8}$/.test(x.date.replaceAll('-',''))&&/^\d{8}$/.test(x.processed.replaceAll('-',''))).map(x=>{
    const parse=s=>Date.UTC(+s.slice(0,4),+s.slice(4,6)-1,+s.slice(6,8));
    return Math.round((parse(x.processed.replaceAll('-',''))-parse(x.date.replaceAll('-','')))/86400000);
  }).filter(x=>x>=0&&x<=3650);
  const bins=[0,30,60,90,180,365,730,1095,1825,3650],labels=['0–30일','31–60일','61–90일','91–180일','181–365일','1–2년','2–3년','3–5년','5년 초과'],counts=labels.map(()=>0);
  days.forEach(x=>{const i=bins.findIndex((b,j)=>j<bins.length-1&&x>=b&&x<bins[j+1]);if(i>=0)counts[i]++;});
  const avg=days.length?Math.round(days.reduce((a,b)=>a+b,0)/days.length):0;
  el.innerHTML='<div class="vl-kpis compact"><div><span>기간 계산 가능</span><b>'+fmt(days.length)+'</b><small>발의일·처리일 모두 존재</small></div><div><span>평균 처리기간</span><b>'+fmt(avg)+'</b><small>일</small></div><div><span>중앙값</span><b>'+fmt(days.slice().sort((a,b)=>a-b)[Math.floor(days.length/2)]||0)+'</b><small>일</small></div></div><div class="vl-grid">'+card('vl-duration','발의일부터 처리일까지','처리일이 기록된 의안만 계산 · 구간별 분포',true)+'</div><div class="vl-note">기간은 발의일과 처리일이 모두 확인되는 의안에 한해 두 날짜의 차이로 계산했습니다. 처리일이 없는 계류 의안은 제외되며, 위원회 단계별 체류기간이 아닙니다. 데이터의 날짜 형식이나 기록 누락에 따라 실제 전체 의안과 표본이 다를 수 있습니다.</div>';
  mountChart('vl-duration',base({tooltip:{trigger:'axis'},xAxis:{type:'category',data:labels,axisLabel:{rotate:20}},yAxis:{type:'value',minInterval:1,splitLine:{lineStyle:{color:'#252e3a'}}},series:[{type:'bar',data:counts.map((x,i)=>({value:x,itemStyle:{color:palette[i%palette.length],borderRadius:[5,5,0,0]}})),label:{show:true,position:'top',color:'#dce3ed'}}]}));

}
async function ensureEchartsGL() {
  if(window.echartsGL)return;
  if(window.__assemblyEchartsGLPromise)return window.__assemblyEchartsGLPromise;
  window.__assemblyEchartsGLPromise=new Promise((resolve,reject)=>{const s=document.createElement('script');s.src='https://cdn.jsdelivr.net/npm/echarts-gl@2.0.9/dist/echarts-gl.min.js';s.async=true;s.onload=()=>{window.echartsGL=true;resolve();};s.onerror=()=>reject(new Error('3D 모듈을 불러오지 못했습니다.'));document.head.appendChild(s);});
  return window.__assemblyEchartsGLPromise;
}
async function ensureEcharts() {
  if(window.echarts)return;
  if(window.__assemblyEchartsPromise)return window.__assemblyEchartsPromise;
  window.__assemblyEchartsPromise=new Promise((resolve,reject)=>{
    const s=document.createElement('script');s.src='https://cdn.jsdelivr.net/npm/echarts@5.6.0/dist/echarts.min.js';s.async=true;
    s.onload=()=>window.echarts?resolve():reject(new Error('차트 엔진을 초기화하지 못했습니다.'));
    s.onerror=()=>reject(new Error('차트 라이브러리를 불러오지 못했습니다. 네트워크 연결을 확인해 주세요.'));
    document.head.appendChild(s);
  });
  return window.__assemblyEchartsPromise;
}
const RENDER={billtrend:renderBillTrend,billflow:renderFlow,overview:renderOverview,flow:renderFlow,keywords:renderKeywords,network:renderNetwork,obsidian:renderObsidianGraph,activity:renderActivity,region:renderRegion,duration:renderDuration};
const SECTIONS=[['overview','종합'],['obsidian','옵시디언 그래프'],];
const FST={};
const renderTok={};
async function show(tab,d) {
  const host=document.getElementById('vs-'+tab);if(!host)return;
  const tok=(renderTok[tab]=(renderTok[tab]||0)+1);
  disposeIn(host);
  host.innerHTML='<div class="vl-loading"><span></span> 차트를 구성하고 있습니다…</div>';
  try{await ensureEcharts();if(renderTok[tab]!==tok)return;RENDER[tab](host,tab==='obsidian'?{...filteredData(d,FST[tab]),bills:d.bills}:filteredData(d,FST[tab]));updateFilterCount(tab,d);}
  catch(e){host.innerHTML='<div class="vl-error"><b>시각화 화면을 열지 못했습니다.</b><p>잠시 후 다시 시도해 주세요.</p><button class="btn" data-vl-retry="'+tab+'">다시 시도</button></div>';}
}
function fbarHTML(tab,d) {
  const f=FST[tab]||{period:'6',committee:'',party:''};
  const com=[...new Set(d.bills.map(x=>x.committee).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'ko'));
  const par=[...new Set(d.members.map(x=>x.POLY_NM).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'ko'));
  const opt=(v,t,cur)=>'<option value="'+esc(v)+'"'+(String(cur)===String(v)?' selected':'')+'>'+esc(t)+'</option>';
  return '<div class="vl-filterbar" data-fb="'+tab+'" aria-label="이 차트만의 필터">'
    +'<label>기간 <select data-f="period">'+[['all','전체 기간'],['3','최근 3개월'],['6','최근 6개월'],['12','최근 1년'],['24','최근 2년']].map(([v,t])=>opt(v,t,f.period)).join('')+'</select></label>'
    +'<label>위원회 <select data-f="committee">'+opt('','전체 위원회',f.committee)+com.map(x=>opt(x,x,f.committee)).join('')+'</select></label>'
    +'<label>정당 <select data-f="party">'+opt('','전체 정당',f.party)+par.map(x=>opt(x,x,f.party)).join('')+'</select></label>'
    +'<button type="button" class="vl-tool" data-f="reset">초기화</button><span class="vl-fcount" aria-live="polite"></span></div>';
}
const fresh=()=>({period:'6',committee:'',party:''});
function filteredData(d,filterState=fresh()) {
  const now=new Date(), cutoff=new Date(now.getFullYear(),now.getMonth()-Number(filterState.period||0)+1,1);
  const bills=d.bills.filter(x=>{
    const raw=String(x.date||'').replace(/[^0-9]/g,'');
    const dt=/^\d{8}/.test(raw)?new Date(+raw.slice(0,4),+raw.slice(4,6)-1,+raw.slice(6,8)):null;
    return (!filterState.period||!dt||dt>=cutoff)&&(!filterState.committee||x.committee===filterState.committee);
  });
  const members=d.members.filter(m=>(!filterState.party||m.POLY_NM===filterState.party)&&(!filterState.committee||(m.committees||[]).includes(filterState.committee)));
  const codes=new Set(members.map(m=>m.MONA_CD));
  const scopedBills=bills.filter(x=>!filterState.party||codes.has(x.proposer));
  const stats=d.stats.filter(x=>(!filterState.party||x.party===filterState.party)&&(!filterState.committee||x.committees.includes(filterState.committee)));
  const billIds=new Set(bills.map(x=>String(x.id)));
  const voteBills=d.voteBills;
  return {...d,bills:scopedBills,members,stats,voteBills};
}
function updateFilterCount(tab,d) {
  const el=document.querySelector('[data-fb="'+tab+'"] .vl-fcount');if(!el)return;
  const f=filteredData(d,FST[tab]);el.textContent='분석 대상 '+fmt(f.bills.length)+'건 · 의원 '+fmt(f.stats.length)+'명';
}
function setupFilters(app,d) {
  app.addEventListener('change',e=>{const fb=e.target.closest('[data-fb]');if(!fb||!e.target.dataset.f)return;const tab=fb.dataset.fb;FST[tab]=FST[tab]||fresh();FST[tab][e.target.dataset.f]=e.target.value;show(tab,d);});
  app.addEventListener('click',e=>{
    const rs=e.target.closest('[data-fb] [data-f="reset"]');
    if(rs){const tab=rs.closest('[data-fb]').dataset.fb;FST[tab]=fresh();rs.closest('[data-fb]').outerHTML=fbarHTML(tab,d);show(tab,d);return;}
    const rt=e.target.closest('[data-vl-retry]');
    if(rt){show(rt.dataset.vlRetry,d);return;}
    const exp=e.target.closest('[data-vl-expand]');
    if(exp){const section=app.querySelector('[data-chart-card="'+exp.dataset.vlExpand+'"]');if(section){section.classList.toggle('vl-expanded');exp.textContent=section.classList.contains('vl-expanded')?'축소':'확대';setTimeout(()=>charts.forEach(c=>c.resize()),80);}return;}
    const csv=e.target.closest('[data-vl-csv]');
    if(csv){const chart=charts.find(c=>c.getDom()?.id===csv.dataset.vlCsv);if(!chart)return;const opt=chart.getOption(),series=opt.series||[],labels=(opt.xAxis||[])[0]?.data||[];const rows=[];series.forEach((s,i)=>{(s.data||[]).forEach((item,j)=>{const val=typeof item==='object'?(item.value??item.name??''):item;rows.push([s.name||'계열 '+(i+1),labels[j]??j,val]);});});const escCell=x=>{const t=String(x??'');return /[",\\n]/.test(t)?'"'+t.replace(/"/g,'""')+'"':t;};const blob=new Blob(['\\uFEFF'+[['계열','항목','값'],...rows].map(r=>r.map(escCell).join(',')).join('\\r\\n')],{type:'text/csv;charset=utf-8'});const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=csv.dataset.vlCsv+'.csv';a.click();URL.revokeObjectURL(url);}
  });
  app.addEventListener('keydown',e=>{if(e.key==='Escape'){app.querySelectorAll('.vl-expanded').forEach(x=>x.classList.remove('vl-expanded'));app.querySelectorAll('[data-vl-expand]').forEach(x=>x.textContent='확대');charts.forEach(c=>c.resize());}});
}
// 법안 메뉴에 들어가는 차트 상자 (법안 흐름 세 개, 정책 키워드). 상자마다 필터가 따로 달린다.
export async function renderBillBox(host,tab) {
  disposeIn(host);
  host.innerHTML='<div class="vl-blockbody" id="vs-'+tab+'"></div>';
  try{
    const d=await load();
    FST[tab]=fresh();
    const bar=document.createElement('div');bar.innerHTML=fbarHTML(tab,d);
    host.insertBefore(bar.firstElementChild,host.firstChild);
    setupFilters(host,d);
    await show(tab,d);
  }catch(e){host.innerHTML='<div class="vl-error"><b>차트를 불러오지 못했습니다.</b><p>잠시 후 다시 시도해 주세요.</p></div>';}
}
export const renderBillFlowBox=h=>renderBillBox(h,'billflow');
export const renderBillTrendBox=h=>renderBillBox(h,'billtrend');
export const renderBillKeywordBox=h=>renderBillBox(h,'keywords');
export const renderMemberNetworkBox=h=>renderBillBox(h,'network');
export const renderActivityBox=h=>renderBillBox(h,'activity');
export const renderRegionBox=h=>renderBillBox(h,'region');
export const renderDurationBox=h=>renderBillBox(h,'duration');
export async function renderObsidianBox(host) {
  host.innerHTML='<div class="ad-panel">관계 그래프를 불러오는 중입니다…</div>';
  try{
    await ensureEcharts();
    const d=await load();
    renderObsidianGraph(host,{...d,bills:d.bills});
  }catch(e){
    host.innerHTML='<div class="vl-error"><b>관계 그래프를 불러오지 못했습니다.</b><p>잠시 후 다시 시도해 주세요.</p></div>';
  }
}
export async function renderVisualLab(app) {
  dispose();app.innerHTML=shell();
  const host=$('#vl-stage',app);
  try{
    const d=await load();
    SECTIONS.forEach(([k])=>{FST[k]=fresh();});
    host.innerHTML=SECTIONS.map(([k,t])=>'<section class="vl-block" data-vb="'+k+'" id="vb-'+k+'"><h3 class="vl-blockh">'+t+'</h3>'+fbarHTML(k,d)+'<div class="vl-blockbody" id="vs-'+k+'"></div></section>').join('');
    setupFilters(app,d);
    for(const [k] of SECTIONS){ await show(k,d); }
  }catch(e){host.innerHTML='<div class="vl-error"><b>분석자료를 불러오지 못했습니다.</b><p>잠시 후 다시 시도해 주세요.</p><button class="btn" id="vl-retry">다시 시도</button></div>';$('#vl-retry',host)?.addEventListener('click',()=>renderVisualLab(app));}
}

export async function renderCommitteeDurationBox(host) {
  disposeIn(host);
  host.innerHTML='<section class="vl-card wide"><div class="vl-cardhead"><div><h3>위원회별 처리기간 중앙값</h3><p>위원회별 표본 5건 이상 · 처리일 기준</p></div><span class="vl-cardmark">PUBLIC DATA</span></div><div id="vl-duration-committee" class="vl-chart"></div></section>';
  try {
    const d=await load(),by={};
    d.bills.forEach(x=>{const a=x.date.replaceAll('-',''),b=x.processed.replaceAll('-','');if(!/^\d{8}$/.test(a)||!/^\d{8}$/.test(b))return;const parse=s=>Date.UTC(+s.slice(0,4),+s.slice(4,6)-1,+s.slice(6,8));const n=Math.round((parse(b)-parse(a))/86400000);if(n<0||n>3650)return;(by[x.committee]||(by[x.committee]=[])).push(n);});
    const cm=Object.entries(by).filter(x=>x[1].length>=5).map(([name,a])=>{a.sort((x,y)=>x-y);return {name,n:a.length,median:a[Math.floor(a.length/2)]};}).sort((a,b)=>a.median-b.median).slice(0,16);
    mountChart('vl-duration-committee',base({grid:{left:120,right:40,top:16,bottom:20},xAxis:{type:'value',name:'일',splitLine:{lineStyle:{color:'#252e3a'}}},yAxis:{type:'category',inverse:true,data:cm.map(x=>x.name),axisLabel:{width:110,overflow:'truncate'}},series:[{type:'bar',data:cm.map((x,i)=>({value:x.median,itemStyle:{color:palette[i%palette.length],borderRadius:[0,5,5,0]},n:x.n})),label:{show:true,position:'right',color:'#dce3ed',formatter:p=>fmt(p.value)+'일'},tooltip:{formatter:p=>esc(p.name)+'<br>중앙값 '+fmt(p.value)+'일<br>표본 '+fmt(p.data.n)+'건'}}]}));
  } catch(e) { host.innerHTML='<div class="vl-error">위원회별 처리기간 차트를 불러오지 못했습니다.</div>'; }
}
