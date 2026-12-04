// 클사무관의 국회터미널 — 국민이 찾는 순서(의원 → 위원회 → 법안 → 표결 → 회의)로 엮은 드릴다운 화면.
// 키는 브라우저에 없다. 실시간 자료는 Worker(assembly-terminal)가 열린국회정보에 대신 묻고 6시간 캐시한다.
const W = 'https://assembly-terminal.lloydnam.workers.dev';
const AI_API = 'https://aibudget-ai.lloydnam.workers.dev/ask';
const app = document.getElementById('app');
const E = encodeURIComponent;
const ERA = '제22대';
const REDUCE = matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ---------- 작은 도구 ---------- */
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nz = v => (v == null || v === 'null' || v === 'NULL') ? '' : String(v).trim();
const fmt = n => Number(n || 0).toLocaleString('ko-KR');
const todayKST = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' }).format(new Date());
const addDays = (d, k) => { const t = new Date(d + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + k); return t.toISOString().slice(0, 10); };
const pct = (a, b) => b ? Math.round(a / b * 100) : 0;
const skel = (n = 3) => Array.from({ length: n }, () => '<div class="skel"></div>').join('');
const fail = msg => `<div class="box">${esc(msg)}</div>`;
const pick = (row, ...ends) => { for (const e of ends) for (const k in row) if (k.endsWith(e) && nz(row[k])) return nz(row[k]); return ''; };

/* ---------- 실시간 조회 (같은 요청은 한 번만) ---------- */
const CACHE = new Map();
function api(code, params = {}) {
  const q = new URLSearchParams(params);
  const key = code + '?' + q;
  if (CACHE.has(key)) return CACHE.get(key);
  const p = (async () => {
    const r = await fetch(`${W}/raw/${code}?${q}`);
    const b = await r.json();
    const blk = b[code];
    if (!blk) {
      const c = b.RESULT?.CODE || b.error || String(r.status);
      if (c === 'INFO-200') return { total: 0, rows: [] };
      throw new Error(c);
    }
    const head = blk[0].head || [];
    return { total: Number(head.find(h => 'list_total_count' in h)?.list_total_count || 0), rows: blk[1]?.row || [] };
  })();
  CACHE.set(key, p);
  p.catch(() => CACHE.delete(key));
  return p;
}
async function apiAll(code, params = {}, maxPages = 4) {
  const first = await api(code, { ...params, pSize: 100, pIndex: 1 });
  const pages = Math.min(maxPages, Math.ceil(first.total / 100));
  const rest = await Promise.all(Array.from({ length: Math.max(0, pages - 1) }, (_, i) => api(code, { ...params, pSize: 100, pIndex: i + 2 })));
  return { total: first.total, rows: first.rows.concat(...rest.map(x => x.rows)) };
}

/* ---------- 저장된 의원 자료 ---------- */
let MEMBERS = null;
async function members() {
  if (MEMBERS) return MEMBERS;
  const r = await fetch('data/nwvrqwxyaytdsfvhu.json.gz');
  const txt = await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).text();
  MEMBERS = JSON.parse(txt).rows.map(m => {
    const list = nz(m.CMIT_NM).split(',').map(s => s.trim()).filter(Boolean);
    // 대표 위원회: 상임위원회를 먼저 (특별위원회·국정조사는 뒤로)
    const main = list.find(c => !/특별|국정조사|조사특위/.test(c)) || list[0] || '';
    return { ...m, CMIT_LIST: [main, ...list.filter(c => c !== main)].filter(Boolean) };
  });
  return MEMBERS;
}
const memberByName = async name => (await members()).find(m => m.HG_NM === name);

/* ---------- 정당 색·순서 ---------- */
const PARTY = {
  '더불어민주당': '#3b82f6', '국민의힘': '#ef4444', '조국혁신당': '#22b8d8', '개혁신당': '#ff8a3d',
  '진보당': '#e0457b', '기본소득당': '#2dd4bf', '사회민주당': '#f5b400', '무소속': '#8a909c',
};
const pc = p => PARTY[p] || '#a78bfa';
const PARTY_ORDER = ['진보당', '기본소득당', '사회민주당', '조국혁신당', '더불어민주당', '무소속', '개혁신당', '국민의힘'];
const pord = p => { const i = PARTY_ORDER.indexOf(p); return i < 0 ? 5.5 : i; };
const VOTE = { 찬성: 'var(--yes)', 반대: 'var(--no)', 기권: 'var(--abs)', 불참: 'var(--miss)' };

/* ---------- 공통 조각 ---------- */
function crumb(levels) {
  return `<div class="crumb"><span class="lv">${esc(levels.length)}단계</span><ol>${levels.map((x, i) => `<li>${i < levels.length - 1 && x.h
    ? `<a href="${x.h}"><span class="cl">${esc(x.l)}</span><span class="cn">${esc(x.n)}</span></a>`
    : `<span class="cur"><span class="cl">${esc(x.l)}</span><span class="cn">${esc(x.n)}</span></span>`}</li>`).join('')}</ol></div>`;
}
function statusTag(b) {
  const s = nz(b.PROC_RESULT_CD) || nz(b.PROC_RESULT) || nz(b.RGS_CONF_RSLT) || nz(b.CMT_PROC_RESULT_CD);
  if (!s) return `<span class="tag">계류</span>`;
  const cls = /가결|공포|원안|수정/.test(s) ? 'g' : /부결|폐기|철회/.test(s) ? 'r' : 'y';
  return `<span class="tag ${cls}">${esc(s)}</span>`;
}
function billItem(b) {
  const id = nz(b.BILL_ID);
  const cm = nz(b.CURR_COMMITTEE) || nz(b.COMMITTEE);
  return `<a class="item" href="#/bill/${E(id)}"><span class="r">${statusTag(b)}</span>
    <div class="t">${esc(nz(b.BILL_NAME) || nz(b.BILL_NM))}</div>
    <div class="m"><span>${esc(nz(b.PROPOSE_DT))}</span><span>${esc(nz(b.PROPOSER) || nz(b.RST_PROPOSER))}</span>${cm ? `<span>${esc(cm)}</span>` : ''}</div></a>`;
}
function voteStack(y, n, a, m = 0) {
  const t = Math.max(1, (+y || 0) + (+n || 0) + (+a || 0) + (+m || 0));
  return `<div class="stack">${[[y, 'yes'], [n, 'no'], [a, 'abs'], [m, 'miss']].map(([v, c]) => +v ? `<i data-w="${(+v / t * 100).toFixed(1)}" style="background:var(--${c})"></i>` : '').join('')}</div>`;
}
const voteLegend = (y, n, a, m) => `<div class="legend"><span><i style="background:var(--yes)"></i>찬성 ${fmt(y)}</span><span><i style="background:var(--no)"></i>반대 ${fmt(n)}</span><span><i style="background:var(--abs)"></i>기권 ${fmt(a)}</span>${m != null ? `<span><i style="background:var(--miss)"></i>불참 ${fmt(m)}</span>` : ''}</div>`;

// 반원 의사당: seats=[{c:색, h:링크, t:제목}] 왼쪽→오른쪽 순서
function hemicycle(seats) {
  const N = seats.length;
  if (!N) return '';
  const R = N > 200 ? 9 : N > 100 ? 7 : N > 40 ? 5 : N > 12 ? 3 : 2;
  const Wd = 560, H = 290, r1 = 270, r0 = r1 * (R > 3 ? 0.4 : 0.55);
  const radii = Array.from({ length: R }, (_, i) => R === 1 ? r1 : r0 + (r1 - r0) * i / (R - 1));
  const sum = radii.reduce((a, b) => a + b, 0);
  const counts = radii.map(r => Math.max(1, Math.round(N * r / sum)));
  counts[R - 1] += N - counts.reduce((a, b) => a + b, 0);
  const pts = [];
  radii.forEach((r, i) => { const k = counts[i]; for (let j = 0; j < k; j++) { const a = Math.PI * (1 - (k === 1 ? .5 : j / (k - 1))); pts.push({ x: Wd / 2 + r * Math.cos(a), y: H - 8 - r * Math.sin(a), a }); } });
  pts.sort((p, q) => q.a - p.a || p.y - q.y);
  const gap = R > 1 ? (r1 - r0) / (R - 1) : 20;
  const dot = Math.min(gap, Math.PI * r1 / counts[R - 1]) * 0.42;
  return `<svg class="hemi" viewBox="0 0 ${Wd} ${H}" role="img" aria-label="의석 ${N}석">${pts.slice(0, N).map((p, i) => {
    const s = seats[i];
    const c = `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${dot.toFixed(1)}" fill="${s.c}" style="animation:fin .5s ${(i * 2)}ms backwards"><title>${esc(s.t)}</title></circle>`;
    return s.h ? `<a href="${s.h}">${c}</a>` : c;
  }).join('')}</svg>`;
}

/* ---------- 움직임: 막대 늘이기, 숫자 세기 ---------- */
function animateIn(root) {
  root.querySelectorAll('[data-w]:not([data-done])').forEach(el => {
    el.dataset.done = '1';
    const w = el.dataset.w + '%';
    if (REDUCE) { el.style.width = w; return; }
    el.style.width = '0%';
    requestAnimationFrame(() => requestAnimationFrame(() => { el.style.transition = 'width .9s cubic-bezier(.2,.8,.2,1)'; el.style.width = w; }));
  });
  root.querySelectorAll('[data-count]:not([data-done])').forEach(el => {
    el.dataset.done = '1';
    const to = Number(el.dataset.count) || 0;
    if (REDUCE) { el.textContent = fmt(to); return; }
    const t0 = performance.now();
    const tick = t => { const p = Math.min(1, (t - t0) / 900); el.textContent = fmt(Math.round(to * (1 - Math.pow(1 - p, 3)))); if (p < 1) requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  });
}
new MutationObserver(() => animateIn(app)).observe(app, { childList: true, subtree: true });
const fill = (id, html) => { const el = document.getElementById(id); if (el) el.innerHTML = html; };

/* ================= 1. 오늘 ================= */
async function billStats() {
  const { rows } = await api('BILLCNTMAIN', { ERACO: ERA, pSize: 20 });
  const t = rows.find(b => b.BIL_DIV_NM2 === '총계');
  if (!t) throw new Error('총계 없음');
  return { rcp: +t.RCP_CNT, proc: +t.PROC_CNT, rsvt: +t.RSVT_CNT };
}
async function viewHome() {
  const d = todayKST();
  app.innerHTML = `<div class="fade-in">
    <h2 class="page-h">오늘의 국회 <span class="live"><i></i>LIVE</span></h2>
    <p class="page-sub">${esc(d)} 기준 · 22대 국회 · 숫자를 누르면 자세히 볼 수 있습니다</p>
    <div class="kpis" id="kpis">${skel(2)}</div>
    <div class="grid2" style="margin-top:14px">
      <section class="card"><h2>의석 분포<a class="more sub" href="#/prism">국회지도 ›</a></h2><div id="seats">${skel(4)}</div></section>
      <section class="card"><h2>다음 본회의</h2><div id="sched">${skel(4)}</div></section>
    </div>
    <section class="card" style="margin-top:14px"><h2 class="sec-h">최근 본회의 표결<a class="more" href="#/votes">전체 표결 ›</a></h2><div id="hvotes">${skel(4)}</div></section>
    <div class="grid2">
      <section class="card"><h2 class="sec-h">새로 발의된 법안<a class="more" href="#/bills">법안 찾기 ›</a></h2><div id="hbills">${skel(5)}</div></section>
      <section class="card"><h2 class="sec-h">계류 법안이 많은 위원회<a class="more" href="#/cmits">위원회 ›</a></h2><div id="hcmit">${skel(5)}</div></section>
    </div></div>`;

  members().then(ms => {
    const by = {};
    ms.forEach(m => (by[m.POLY_NM] = by[m.POLY_NM] || []).push(m));
    const order = Object.keys(by).sort((a, b) => pord(a) - pord(b));
    const seats = order.flatMap(p => by[p].map(m => ({ c: pc(p), h: `#/member/${E(m.MONA_CD)}`, t: `${m.HG_NM} · ${p} · ${m.ORIG_NM}` })));
    fill('seats', hemicycle(seats) + `<div class="legend" style="justify-content:center">${Object.keys(by).sort((a, b) => by[b].length - by[a].length)
      .map(p => `<a href="#/members?p=${E(p)}" style="text-decoration:none"><i style="background:${pc(p)}"></i>${esc(p)} ${by[p].length}</a>`).join('')}</div>`);
    const kp = document.getElementById('kpis');
    if (kp && !kp.dataset.m) { kp.dataset.m = ms.length; }
    billStats().then(st => fill('kpis', `
      <a class="kpi" href="#/members"><b data-count="${ms.length}">${ms.length}</b><span>재적 의원</span></a>
      <a class="kpi g" href="#/bills"><b data-count="${st.rcp}">${fmt(st.rcp)}</b><span>접수된 의안</span></a>
      <a class="kpi" href="#/bills?s=done"><b data-count="${st.proc}">${fmt(st.proc)}</b><span>처리된 의안 (${pct(st.proc, st.rcp)}%)</span></a>
      <a class="kpi w" href="#/cmits"><b data-count="${st.rsvt}">${fmt(st.rsvt)}</b><span>계류 중인 의안</span></a>`))
      .catch(() => fill('kpis', `<a class="kpi" href="#/members"><b>${ms.length}</b><span>재적 의원</span></a>`));
  }).catch(() => fill('seats', fail('의원 자료를 불러오지 못했습니다.')));

  api('nekcaiymatialqlxr', { UNIT_CD: '100022', pSize: 30 }).then(({ rows }) => {
    const up = rows.filter(x => x.MEETTING_DATE >= d).sort((a, b) => (a.MEETTING_DATE + a.MEETTING_TIME).localeCompare(b.MEETTING_DATE + b.MEETTING_TIME));
    const last = rows.filter(x => x.MEETTING_DATE < d).sort((a, b) => b.MEETTING_DATE.localeCompare(a.MEETTING_DATE))[0];
    const n = up[0];
    const agenda = html => String(html || '').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '').split('\n').map(t => t.trim()).filter(t => /^\d+\./.test(t));
    if (!n) {
      fill('sched', `<p class="sub">예정된 본회의가 아직 공지되지 않았습니다.</p>${last ? `<a class="item" href="#/meetings/d/${E(last.MEETTING_DATE)}"><div class="t">지난 본회의 · ${esc(last.MEETTING_DATE)}</div><div class="m">${esc(last.TITLE)}</div></a>` : ''}`);
      return;
    }
    const items = agenda(n.CONTS);
    const dd = Math.round((new Date(n.MEETTING_DATE) - new Date(d)) / 864e5);
    fill('sched', `<div class="kpi g" style="margin-bottom:8px"><b>${dd === 0 ? '오늘' : 'D-' + dd}</b><span>${esc(n.MEETTING_DATE)} ${esc(n.MEETTING_TIME)} · ${esc(n.MEETINGSESSION)}</span></div>
      <div class="t" style="font-weight:700">${esc(n.TITLE)}</div>
      ${items.slice(0, 5).map(t => `<div class="m sub">· ${esc(t.replace(/^\d+\.\s*/, '').slice(0, 70))}</div>`).join('')}
      <p class="sub">안건 ${items.length ? items.length + '건' : '공지 전'} · <a href="${esc(n.LINK_URL)}" target="_blank" rel="noopener" style="color:var(--accent)">국회 공지 원문</a></p>`);
  }).catch(() => fill('sched', fail('일정을 불러오지 못했습니다.')));

  api('ncocpgfiaoituanbr', { AGE: 22, pSize: 5, pIndex: 1 }).then(({ rows }) => fill('hvotes', rows.map(voteItem).join('') || '<p class="sub">표결 자료가 없습니다.</p>'))
    .catch(() => fill('hvotes', fail('표결 자료를 불러오지 못했습니다.')));
  api('TVBPMBILL11', { AGE: 22, pSize: 6, pIndex: 1 }).then(({ rows }) => fill('hbills', rows.map(billItem).join('')))
    .catch(() => fill('hbills', fail('법안 자료를 불러오지 못했습니다.')));
  cmitStats().then(cs => {
    const top = cs.sort((a, b) => b.rsvt - a.rsvt).slice(0, 7);
    const mx = top[0]?.rsvt || 1;
    fill('hcmit', top.map(c => `<a class="brow" href="#/cmit/${E(c.name)}"><span class="l">${esc(c.short)}</span><div class="bar"><i data-w="${pct(c.rsvt, mx)}" style="background:var(--warn)"></i></div><b>${fmt(c.rsvt)}</b></a>`).join('') + '<p class="sub">계류 의안 수 · 출처: 처리 의안통계(위원회별)</p>');
  }).catch(() => fill('hcmit', fail('위원회 통계를 불러오지 못했습니다.')));
}
function voteItem(v) {
  const id = nz(v.BILL_ID);
  const split = (+v.NO_TCNT || 0) + (+v.BLANK_TCNT || 0) >= 30;
  return `<a class="item" href="#/bill/${E(id)}"><span class="r">${split ? '<span class="tag w">이견</span> ' : ''}${statusTag(v)}</span>
    <div class="t">${esc(v.BILL_NAME)}</div>
    ${voteStack(v.YES_TCNT, v.NO_TCNT, v.BLANK_TCNT, Math.max(0, (+v.MEMBER_TCNT || 0) - (+v.VOTE_TCNT || 0)))}
    <div class="m"><span>${esc(nz(v.PROC_DT))}</span><span>찬성 ${fmt(v.YES_TCNT)} · 반대 ${fmt(v.NO_TCNT)} · 기권 ${fmt(v.BLANK_TCNT)}</span><span>${esc(nz(v.CURR_COMMITTEE))}</span></div></a>`;
}

/* ---------- 위원회 통계 ---------- */
const shortCmit = n => n.replace('위원회', '위').replace('특별위', '특위');
async function cmitStats() {
  const { rows } = await api('BILLCNTCMIT', { ERACO: ERA, pSize: 100 });
  return rows.filter(r => nz(r.CMIT_NM) && !['총계', '미확정', '특위', '본회의'].includes(r.CMIT_NM)).map(r => ({ name: r.CMIT_NM, short: shortCmit(r.CMIT_NM), rcp: +r.RCP_CNT || 0, proc: +r.PROC_CNT || 0, rsvt: +r.RSVT_CNT || 0 }));
}

/* ================= 2. 의원 ================= */
const SIDO = ['서울', '경기', '인천', '강원', '대전', '세종', '충북', '충남', '광주', '전북', '전남', '대구', '경북', '부산', '울산', '경남', '제주', '비례대표'];
const sidoOf = o => { const t = nz(o).split(/\s/)[0]; if (t === '비례대표') return t; for (const s of SIDO) if (t.startsWith(s)) return s; if (t.startsWith('전남광주') || t.startsWith('광주전남')) return '전남'; return t.slice(0, 2); };
function ava(m, size = 64) {
  return `<span class="ava" style="width:${size}px;height:${size}px;font-size:${size * .4}px;background:${pc(m.POLY_NM)}">${esc(nz(m.HG_NM).slice(0, 1))}</span>`;
}
async function viewMembers(sub = 'list', qp) {
  const ms = await members();
  const tab = (k, n) => `<button data-t="${k}" class="${sub === k ? 'on' : ''}">${n}</button>`;
  app.innerHTML = `<div class="fade-in">${crumb([{ l: '국회', n: '22대', h: '#/' }, { l: '의원', n: `${ms.length}명` }])}
    <h2 class="page-h">국회의원</h2>
    <div class="seg" id="mseg">${tab('list', '목록')}${tab('region', '지역별')}${tab('mix', '구성 분석')}</div>
    <div id="mbody"></div></div>`;
  document.querySelectorAll('#mseg button').forEach(b => b.onclick = () => { location.hash = `#/members/${b.dataset.t}`; });
  if (sub === 'region') return membersRegion(ms, qp.get('r') || '');
  if (sub === 'mix') return membersMix(ms);
  const by = {};
  ms.forEach(m => by[m.POLY_NM] = (by[m.POLY_NM] || 0) + 1);
  let party = qp.get('p') || '', q = qp.get('q') || '';
  fill('mbody', `<input class="f" id="mq" placeholder="이름·지역구·위원회로 찾기" value="${esc(q)}">
    <div class="chips" id="pch"><button data-p="" class="${party ? '' : 'on'}">전체<small>${ms.length}</small></button>${Object.keys(by).sort((a, b) => by[b] - by[a])
      .map(p => `<button data-p="${esc(p)}" class="${party === p ? 'on' : ''}"><i style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${pc(p)};margin-right:5px"></i>${esc(p)}<small>${by[p]}</small></button>`).join('')}</div>
    <div class="card" id="mlist" style="padding-top:6px;padding-bottom:6px"></div>`);
  const draw = () => {
    const hits = ms.filter(m => (!party || m.POLY_NM === party) && (!q || [m.HG_NM, m.ORIG_NM, m.CMIT_NM, m.POLY_NM].join(' ').includes(q)))
      .sort((a, b) => a.HG_NM.localeCompare(b.HG_NM, 'ko'));
    fill('mlist', hits.length ? hits.map(m => `<a class="item" href="#/member/${E(m.MONA_CD)}" style="display:flex;gap:12px;align-items:center">${ava(m, 38)}
      <div style="min-width:0;flex:1"><div class="t">${esc(m.HG_NM)} <span class="sub">${esc(m.REELE_GBN_NM)}</span></div>
      <div class="m"><span style="color:${pc(m.POLY_NM)}">${esc(m.POLY_NM)}</span><span>${esc(m.ORIG_NM)}</span><span>${esc(m.CMIT_LIST[0] || '')}</span></div></div></a>`).join('')
      : '<p class="sub">조건에 맞는 의원이 없습니다.</p>');
  };
  document.getElementById('mq').oninput = e => { q = e.target.value.trim(); draw(); };
  document.querySelectorAll('#pch button').forEach(b => b.onclick = () => { party = b.dataset.p; document.querySelectorAll('#pch button').forEach(x => x.classList.toggle('on', x === b)); draw(); });
  draw();
}
function membersRegion(ms, pickR) {
  const by = {};
  ms.forEach(m => (by[sidoOf(m.ORIG_NM)] = by[sidoOf(m.ORIG_NM)] || []).push(m));
  const keys = SIDO.filter(s => by[s]).concat(Object.keys(by).filter(k => !SIDO.includes(k)));
  const mx = Math.max(...keys.map(k => by[k].length));
  fill('mbody', `<div class="tiles">${keys.map(k => {
    const list = by[k];
    const lead = Object.entries(list.reduce((a, m) => (a[m.POLY_NM] = (a[m.POLY_NM] || 0) + 1, a), {})).sort((a, b) => b[1] - a[1])[0][0];
    return `<a class="rtile${pickR === k ? ' on' : ''}" href="#/members/region?r=${E(k)}" style="background:linear-gradient(160deg,${pc(lead)}${Math.round(30 + 50 * list.length / mx).toString(16)},var(--card) 80%)"><b>${esc(k)}</b><span>${list.length}</span></a>`;
  }).join('')}</div><p class="sub">타일 색은 그 지역 의석이 가장 많은 정당입니다.</p><div id="rlist"></div>`);
  if (!pickR || !by[pickR]) return;
  const list = by[pickR].sort((a, b) => a.ORIG_NM.localeCompare(b.ORIG_NM, 'ko'));
  fill('rlist', `<section class="card"><h2>${esc(pickR)} <small>${list.length}명</small></h2>${voteStackParty(list)}
    ${list.map(m => `<a class="item" href="#/member/${E(m.MONA_CD)}"><div class="t">${esc(m.ORIG_NM)} · ${esc(m.HG_NM)}</div><div class="m"><span style="color:${pc(m.POLY_NM)}">${esc(m.POLY_NM)}</span><span>${esc(m.REELE_GBN_NM)}</span><span>${esc(m.CMIT_LIST[0] || '')}</span></div></a>`).join('')}</section>`);
}
function voteStackParty(list) {
  const by = {};
  list.forEach(m => by[m.POLY_NM] = (by[m.POLY_NM] || 0) + 1);
  const ks = Object.keys(by).sort((a, b) => pord(a) - pord(b));
  return `<div class="stack" style="height:12px">${ks.map(k => `<i data-w="${(by[k] / list.length * 100).toFixed(1)}" style="background:${pc(k)}" title="${esc(k)} ${by[k]}"></i>`).join('')}</div>
    <div class="legend" style="margin-bottom:8px">${ks.map(k => `<span><i style="background:${pc(k)}"></i>${esc(k)} ${by[k]}</span>`).join('')}</div>`;
}
// 구성 분석: 두 기준을 골라 교차 집계 (실험실)
const age = m => { const b = nz(m.BTH_DATE); if (!b) return '미상'; const y = +todayKST().slice(0, 4) - +b.slice(0, 4); return y < 40 ? '30대 이하' : y < 50 ? '40대' : y < 60 ? '50대' : y < 70 ? '60대' : '70대 이상'; };
const DIMS = {
  정당: m => m.POLY_NM, 선수: m => m.REELE_GBN_NM, 성별: m => m.SEX_GBN_NM === '여' ? '여성' : '남성', 연령대: age,
  선출: m => m.ELECT_GBN_NM, 지역: m => sidoOf(m.ORIG_NM), 위원회: m => shortCmit(m.CMIT_LIST[0] || '미배정'),
};
function membersMix(ms) {
  let rowD = '위원회', colD = '정당';
  const sel = (id, v) => `<select class="f" id="${id}" style="max-width:160px;display:inline-block">${Object.keys(DIMS).map(k => `<option${k === v ? ' selected' : ''}>${k}</option>`).join('')}</select>`;
  fill('mbody', `<section class="card"><h2>구성 분석 <small>두 기준으로 299명을 나눠 봅니다</small></h2>
    <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">${sel('rd', rowD)}<span class="sub">별로</span>${sel('cd', colD)}<span class="sub">비율</span></div>
    <div id="mix" style="margin-top:12px"></div></section>`);
  const palette = ['#28cc95', '#4c8dff', '#f0527f', '#facc15', '#b56cf0', '#ff8a3d', '#2dd4bf', '#8a909c', '#e0457b', '#a3e635'];
  const draw = () => {
    const rf = DIMS[rowD], cf = DIMS[colD];
    const cols = [...new Set(ms.map(cf))].sort((a, b) => colD === '정당' ? pord(a) - pord(b) : String(a).localeCompare(String(b), 'ko'));
    const color = (c, i) => colD === '정당' ? pc(c) : palette[i % palette.length];
    const rows = {};
    ms.forEach(m => { const r = rf(m); (rows[r] = rows[r] || []).push(m); });
    const rk = Object.keys(rows).sort((a, b) => rows[b].length - rows[a].length);
    fill('mix', `<div class="legend" style="margin-bottom:8px">${cols.map((c, i) => `<span><i style="background:${color(c, i)}"></i>${esc(c)}</span>`).join('')}</div>` +
      rk.map(r => {
        const list = rows[r];
        return `<div class="brow" style="align-items:center"><span class="l" title="${esc(r)}">${esc(r)}</span><div class="stack" style="flex:1;margin:0;height:14px">${cols.map((c, i) => {
          const n = list.filter(m => cf(m) === c).length;
          return n ? `<i data-w="${(n / list.length * 100).toFixed(1)}" style="background:${color(c, i)}" title="${esc(c)} ${n}명"></i>` : '';
        }).join('')}</div><b>${list.length}</b></div>`;
      }).join(''));
  };
  document.getElementById('rd').onchange = e => { rowD = e.target.value; draw(); };
  document.getElementById('cd').onchange = e => { colD = e.target.value; draw(); };
  draw();
}

async function viewMember(mona) {
  const ms = await members();
  const m = ms.find(x => x.MONA_CD === mona);
  if (!m) return notFound();
  const c0 = m.CMIT_LIST[0];
  app.innerHTML = `<div class="fade-in">${crumb([{ l: '국회', n: '22대', h: '#/' }, { l: '정당', n: m.POLY_NM, h: `#/members?p=${E(m.POLY_NM)}` }, ...(c0 ? [{ l: '위원회', n: shortCmit(c0), h: `#/cmit/${E(c0)}` }] : []), { l: '의원', n: m.HG_NM }])}
    <section class="card"><div class="prof">${ava(m)}<div><h2 class="page-h" style="margin:0">${esc(m.HG_NM)} <small class="sub">${esc(m.HJ_NM)}</small></h2>
      <div class="m sub"><span style="color:${pc(m.POLY_NM)};font-weight:700">${esc(m.POLY_NM)}</span> · ${esc(m.ORIG_NM)} · ${esc(m.REELE_GBN_NM)}</div></div></div>
      <div class="chips">${m.CMIT_LIST.map(c => `<a href="#/cmit/${E(c)}">${esc(c)}</a>`).join('')}</div>
      <dl class="dl"><dt>당선 대수</dt><dd>${esc(m.UNITS)}</dd><dt>선거구 구분</dt><dd>${esc(m.ELECT_GBN_NM)}</dd><dt>성별·출생</dt><dd>${esc(m.SEX_GBN_NM)} · ${esc(m.BTH_DATE)}</dd>${nz(m.JOB_RES_NM) ? `<dt>직책</dt><dd>${esc(m.JOB_RES_NM)}</dd>` : ''}</dl></section>
    <div class="kpis" id="mk">${skel(1)}</div>
    <div class="grid2" style="margin-top:14px">
      <section class="card"><h2 class="sec-h">최근 본회의 표결 <small>최근 10건</small></h2><div id="mvote">${skel(5)}</div></section>
      <section class="card"><h2 class="sec-h">대표발의 법안 <small id="mbn"></small></h2><div id="mbill">${skel(5)}</div></section>
    </div>
    <section class="card"><h2>같은 위원회 의원 <small>${esc(c0 || '')}</small></h2><div class="chips">${c0 ? ms.filter(x => x !== m && x.CMIT_LIST.includes(c0)).sort((a, b) => pord(a.POLY_NM) - pord(b.POLY_NM))
      .map(x => `<a href="#/member/${E(x.MONA_CD)}" style="border-color:${pc(x.POLY_NM)}">${esc(x.HG_NM)}</a>`).join('') : ''}</div></section>
    <p class="notice">출처: 열린국회정보 국회의원 인적사항·발의법률안·본회의 표결정보</p></div>`;

  const billP = api('nzmimeepazxkubdpn', { AGE: 22, PROPOSER: m.HG_NM, pSize: 50, pIndex: 1 }).then(({ total, rows }) => {
    const mine = rows.filter(b => !nz(b.RST_MONA_CD) || b.RST_MONA_CD === mona);
    fill('mbn', `발의 참여 ${fmt(total)}건`);
    fill('mbill', mine.slice(0, 12).map(b => billItem({ ...b, CURR_COMMITTEE: b.COMMITTEE })).join('') || '<p class="sub">대표발의 법안이 없습니다.</p>');
    return { total, lead: mine.length };
  }).catch(() => { fill('mbill', fail('발의 자료를 불러오지 못했습니다.')); return null; });

  const voteP = api('ncocpgfiaoituanbr', { AGE: 22, pSize: 10, pIndex: 1 }).then(async ({ rows }) => {
    const res = await Promise.all(rows.map(v => api('nojepdqqaweusdfbi', { AGE: 22, BILL_ID: v.BILL_ID, MONA_CD: mona, pSize: 1 }).then(r => ({ v, mod: nz(r.rows[0]?.RESULT_VOTE_MOD) || '불참' })).catch(() => ({ v, mod: '' }))));
    fill('mvote', res.map(({ v, mod }) => `<a class="item" href="#/bill/${E(v.BILL_ID)}"><span class="r"><span class="tag" style="border-color:${VOTE[mod] || 'var(--line2)'};color:${VOTE[mod] || 'var(--sub)'}">${esc(mod || '?')}</span></span>
      <div class="t">${esc(v.BILL_NAME)}</div><div class="m"><span>${esc(v.PROC_DT)}</span><span>${esc(v.PROC_RESULT_CD)}</span></div></a>`).join('') || '<p class="sub">표결 자료가 없습니다.</p>');
    return res;
  }).catch(() => { fill('mvote', fail('표결 자료를 불러오지 못했습니다.')); return null; });

  const [b, v] = await Promise.all([billP, voteP]);
  const cnt = k => (v || []).filter(x => x.mod === k).length;
  fill('mk', `<div class="kpi g"><b data-count="${b?.total || 0}">${fmt(b?.total)}</b><span>발의 참여 법안</span></div>
    <div class="kpi"><b>${v ? `${cnt('찬성')}·${cnt('반대')}·${cnt('기권')}` : '-'}</b><span>최근 10건 찬성·반대·기권</span></div>
    <div class="kpi ${cnt('불참') > 3 ? 'w' : ''}"><b>${v ? cnt('불참') : '-'}</b><span>최근 10건 중 불참</span></div>
    <div class="kpi y"><b>${esc(m.REELE_GBN_NM)}</b><span>선수</span></div>`);
}

/* ================= 3. 법안 ================= */
async function viewBills(qp) {
  const page = Math.max(1, +(qp.get('page') || 1));
  const q = qp.get('q') || '', cm = qp.get('c') || '';
  app.innerHTML = `<div class="fade-in">${crumb([{ l: '국회', n: '22대', h: '#/' }, { l: '법안', n: '찾기', h: cm || q ? '#/bills' : '' }, ...(cm ? [{ l: '위원회', n: shortCmit(cm) }] : []), ...(q ? [{ l: '검색', n: q }] : [])])}
    <h2 class="page-h">법안 찾기</h2>
    <form id="bf"><input class="f" id="bq" placeholder="법안 이름으로 찾기 (예: 연금, 기후, 저출생)" value="${esc(q)}" enterkeyhint="search"></form>
    <div class="chips" id="bc">${skel(1)}</div>
    <section class="card" style="padding-top:6px"><h2 class="sec-h" style="margin-top:10px"><span id="bn">불러오는 중…</span><small>최근 발의순 · 누르면 진행 단계·표결까지</small></h2><div id="blist">${skel(8)}</div><div class="pager" id="bpg"></div></section></div>`;
  const go = o => { const p = new URLSearchParams({ ...(q && { q }), ...(cm && { c: cm }), ...o }); [...p].forEach(([k, v]) => !v && p.delete(k)); location.hash = '#/bills' + (p.toString() ? '?' + p : ''); };
  document.getElementById('bf').onsubmit = e => { e.preventDefault(); go({ q: document.getElementById('bq').value.trim(), page: '' }); };
  cmitStats().then(cs => fill('bc', `<a href="#/bills${q ? '?q=' + E(q) : ''}" class="${cm ? '' : 'on'}">전체</a>` + cs.filter(c => c.rsvt > 0).sort((a, b) => b.rcp - a.rcp)
    .map(c => `<a href="#/bills?${new URLSearchParams({ ...(q && { q }), c: c.name })}" class="${cm === c.name ? 'on' : ''}">${esc(c.short)}<small>${fmt(c.rcp)}</small></a>`).join(''))).catch(() => fill('bc', ''));
  try {
    const p = { AGE: 22, pSize: 20, pIndex: page };
    if (q) p.BILL_NAME = q;
    if (cm) p.CURR_COMMITTEE = cm;
    const { total, rows } = await api('TVBPMBILL11', p);
    fill('bn', `${fmt(total)}건`);
    fill('blist', rows.map(billItem).join('') || '<p class="sub">조건에 맞는 법안이 없습니다.</p>');
    const pages = Math.max(1, Math.ceil(total / 20));
    fill('bpg', `<button class="btn" id="pp" ${page <= 1 ? 'disabled' : ''}>‹ 이전</button><span class="sub num">${page} / ${fmt(pages)}</span><button class="btn" id="pn" ${page >= pages ? 'disabled' : ''}>다음 ›</button>`);
    document.getElementById('pp').onclick = () => go({ page: page - 1 });
    document.getElementById('pn').onclick = () => go({ page: page + 1 });
  } catch (e) { fill('blist', fail('법안 자료를 불러오지 못했습니다.')); }
}

const STEPS = [
  ['발의', d => d.PPSL_DT], ['소관위 심사', d => d.JRCMIT_PROC_DT || d.JRCMIT_PRSNT_DT, d => d.JRCMIT_PROC_RSLT],
  ['법사위', d => d.LAW_PROC_DT || d.LAW_PRSNT_DT, d => d.LAW_PROC_RSLT], ['본회의', d => d.RGS_RSLN_DT, d => d.RGS_CONF_RSLT],
  ['정부 이송', d => d.GVRN_TRSF_DT], ['공포', d => d.PROM_DT, d => d.PROM_NO ? '제' + d.PROM_NO + '호' : ''],
];
async function viewBill(id) {
  app.innerHTML = `<div class="fade-in" id="bwrap">${skel(6)}</div>`;
  let d;
  try { d = (await api('BILLINFODETAIL', { BILL_ID: id })).rows[0]; } catch (e) { }
  if (!d) { fill('bwrap', fail('법안 정보를 찾지 못했습니다.')); return; }
  for (const k in d) d[k] = nz(d[k]);
  const done = STEPS.map(s => !!s[1](d));
  const lastDone = done.lastIndexOf(true);
  const ended = /폐기|부결|철회/.test(d.JRCMIT_PROC_RSLT + d.RGS_CONF_RSLT + d.LAW_PROC_RSLT);
  const cm = d.JRCMIT_NM;
  fill('bwrap', `${crumb([{ l: '국회', n: '22대', h: '#/' }, { l: '법안', n: '찾기', h: '#/bills' }, ...(cm ? [{ l: '소관위', n: shortCmit(cm), h: `#/cmit/${E(cm)}` }] : []), { l: '법안', n: d.BILL_NO }])}
    <section class="card"><div class="m sub"><span class="tag">${esc(d.PPSR_KIND || '발의')}</span> 의안번호 ${esc(d.BILL_NO)} · ${esc(d.PPSL_SESS)}회 ${ended ? '<span class="tag r">' + esc(d.JRCMIT_PROC_RSLT || d.RGS_CONF_RSLT) + '</span>' : ''}</div>
      <h2 class="page-h">${esc(d.BILL_NM)}</h2>
      <div class="m sub">제안 ${esc(d.PPSR)} · ${esc(d.PPSL_DT)}</div>
      <div class="steps" style="margin-top:14px">${STEPS.map((s, i) => `<div class="step ${done[i] ? 'done' : ''} ${!ended && i === lastDone + 1 ? 'now' : ''}"><b>${s[0]}</b>${esc(s[1](d) || (i === lastDone + 1 && !ended ? '진행 중' : ''))}${s[2] && s[2](d) ? `<br>${esc(s[2](d))}` : ''}</div>`).join('')}</div>
      ${d.RGS_CONF_NM ? `<p class="sub">본회의: ${esc(d.RGS_CONF_NM)}</p>` : ''}${d.PROM_LAW_NM ? `<p class="sub">공포 법률: ${esc(d.PROM_LAW_NM)}</p>` : ''}
      <p><a class="btn" href="https://likms.assembly.go.kr/bill/billDetail.do?billId=${E(id)}" target="_blank" rel="noopener">의안정보시스템 원문 ›</a></p></section>
    <section class="card" id="bvote"><h2>본회의 표결</h2>${skel(4)}</section>
    <div class="grid2"><section class="card"><h2>제안자</h2><div id="bppsr">${skel(3)}</div></section>
      <section class="card"><h2>위원회 심사 이력</h2><div id="bjudge">${skel(3)}</div></section></div>
    <section class="card"><h2>관련 회의록</h2><div id="bconf">${skel(3)}</div></section>
    <p class="notice">출처: 열린국회정보 의안 상세정보·제안자정보·위원회 심사 회의정보·의안별 회의록·국회의원 본회의 표결정보</p>`);

  apiAll('nojepdqqaweusdfbi', { AGE: 22, BILL_ID: id }).then(({ rows }) => {
    if (!rows.length) { fill('bvote', '<h2>본회의 표결</h2><p class="sub">아직 본회의 표결 기록이 없습니다.</p>'); return; }
    rows.sort((a, b) => pord(a.POLY_NM) - pord(b.POLY_NM) || a.HG_NM.localeCompare(b.HG_NM, 'ko'));
    const c = k => rows.filter(r => r.RESULT_VOTE_MOD === k).length;
    const by = {};
    rows.forEach(r => { const p = by[r.POLY_NM] = by[r.POLY_NM] || { 찬성: 0, 반대: 0, 기권: 0, 불참: 0, n: 0 }; p[r.RESULT_VOTE_MOD in p ? r.RESULT_VOTE_MOD : '불참']++; p.n++; });
    const odd = rows.filter(r => r.RESULT_VOTE_MOD === '반대' || r.RESULT_VOTE_MOD === '기권');
    fill('bvote', `<h2>본회의 표결 <small>${esc(rows[0].VOTE_DATE?.slice(0, 8) || '')} · ${rows.length}명</small></h2>
      ${hemicycle(rows.map(r => ({ c: VOTE[r.RESULT_VOTE_MOD] || VOTE.불참, h: `#/member/${E(r.MONA_CD)}`, t: `${r.HG_NM} · ${r.POLY_NM} · ${r.RESULT_VOTE_MOD}` })))}
      <div style="display:flex;justify-content:center">${voteLegend(c('찬성'), c('반대'), c('기권'), c('불참'))}</div>
      <div class="tbl" style="margin-top:12px"><table><tr><th>정당</th><th style="width:45%">찬반</th><th class="n">찬성</th><th class="n">반대</th><th class="n">기권</th><th class="n">불참</th></tr>
      ${Object.entries(by).sort((a, b) => b[1].n - a[1].n).map(([p, x]) => `<tr><td><a href="#/members?p=${E(p)}" style="color:${pc(p)};text-decoration:none;font-weight:700">${esc(p)}</a></td><td>${voteStack(x.찬성, x.반대, x.기권, x.불참)}</td><td class="n">${x.찬성}</td><td class="n">${x.반대}</td><td class="n">${x.기권}</td><td class="n">${x.불참}</td></tr>`).join('')}</table></div>
      ${odd.length ? `<h2 style="font-size:15px;margin-top:14px">반대·기권한 의원</h2><div class="chips">${odd.map(r => `<a href="#/member/${E(r.MONA_CD)}" style="border-color:${VOTE[r.RESULT_VOTE_MOD]}">${esc(r.HG_NM)} <small>${esc(r.POLY_NM)} · ${esc(r.RESULT_VOTE_MOD)}</small></a>`).join('')}</div>` : ''}`);
  }).catch(() => fill('bvote', '<h2>본회의 표결</h2>' + fail('표결 자료를 불러오지 못했습니다.')));

  apiAll('BILLINFOPPSR', { BILL_ID: id }, 3).then(async ({ rows }) => {
    if (!rows.length) { fill('bppsr', `<p>${esc(d.PPSR)}</p>`); return; }
    const ms = await members();
    const ppl = rows.map(r => ({ n: nz(r.PPSR_NM), p: nz(r.PPSR_POLY_NM), rep: nz(r.REP_DIV) === '대표발의', role: nz(r.PPSR_ROLE), cd: nz(r.NASS_CD) || ms.find(m => m.HG_NM === nz(r.PPSR_NM))?.MONA_CD }))
      .sort((x, y) => (y.rep - x.rep) || pord(x.p) - pord(y.p));
    const fake = ppl.filter(x => x.p).map(x => ({ POLY_NM: x.p }));
    fill('bppsr', `<p class="sub">${ppl.length}명 · ${esc(nz(rows[0].PPSR_CN))}</p>${fake.length ? voteStackParty(fake) : ''}
      <div class="chips">${ppl.map(x => x.cd ? `<a href="#/member/${E(x.cd)}" style="border-color:${pc(x.p)}">${esc(x.n)}${x.rep ? ' <small>대표</small>' : x.role && x.role !== '발의자' ? ` <small>${esc(x.role)}</small>` : ''}</a>` : `<span class="tag">${esc(x.n)}</span>`).join('')}</div>`);
  }).catch(() => fill('bppsr', `<p>${esc(d.PPSR)}</p>`));

  Promise.all([api('BILLJUDGECONF', { BILL_ID: id, pSize: 50 }).catch(() => ({ rows: [] })), api('BILLLWJUDGECONF', { BILL_ID: id, pSize: 50 }).catch(() => ({ rows: [] }))]).then(([a, b]) => {
    const rows = [...a.rows.map(r => ({ w: shortCmit(cm || '소관위'), n: pick(r, 'CONF_NM'), dt: pick(r, 'CONF_DT'), r: pick(r, 'CONF_RSLT') })),
      ...b.rows.map(r => ({ w: '법사위', n: pick(r, 'CONF_NM'), dt: pick(r, 'CONF_DT'), r: pick(r, 'CONF_RSLT') }))].sort((x, y) => x.dt.localeCompare(y.dt));
    fill('bjudge', rows.length ? rows.map(x => `<div class="item"><span class="r"><span class="tag">${esc(x.r || '-')}</span></span><div class="t" style="font-size:14px">${esc(x.n)}</div><div class="m"><span>${esc(x.dt)}</span><span>${esc(x.w)}</span></div></div>`).join('') : '<p class="sub">위원회 심사 회의 기록이 아직 없습니다.</p>');
  });

  api('VCONFBILLCONFLIST', { BILL_ID: id, pSize: 50 }).then(({ rows }) => {
    fill('bconf', rows.length ? rows.map(r => {
      const cid = nz(r.CONF_ID);
      const t = [pick(r, 'CMIT_NM') || pick(r, 'CONF_KND').replace(/\s*회의록$/, ''), pick(r, 'SB_CMIT_NM'), pick(r, 'SESS'), pick(r, 'DGR')].filter(Boolean).join(' ') || pick(r, 'CONF_NM', 'TITLE');
      return `<a class="item" href="${cid ? '#/conf/' + E(cid) : esc(pick(r, 'DOWN_URL', 'URL'))}"><div class="t" style="font-size:14px">${esc(t)}</div><div class="m"><span>${esc(pick(r, 'CONF_DT', 'CONF_DATE').replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3'))}</span></div></a>`;
    }).join('') : '<p class="sub">이 법안을 다룬 회의록이 아직 없습니다.</p>');
  }).catch(() => fill('bconf', fail('회의록 자료를 불러오지 못했습니다.')));
}

/* ================= 4. 표결 ================= */
async function viewVotes(qp) {
  const page = Math.max(1, +(qp.get('page') || 1));
  app.innerHTML = `<div class="fade-in">${crumb([{ l: '국회', n: '22대', h: '#/' }, { l: '표결', n: '본회의' }])}
    <h2 class="page-h">본회의 표결</h2><p class="page-sub">누르면 의원 한 명 한 명이 어떻게 투표했는지 볼 수 있습니다. <span class="tag w">이견</span>은 반대·기권이 30표 이상인 표결입니다.</p>
    <section class="card" style="padding-top:6px"><h2 class="sec-h" style="margin-top:10px"><span id="vn">불러오는 중…</span></h2><div id="vlist">${skel(8)}</div><div class="pager" id="vpg"></div></section></div>`;
  try {
    const { total, rows } = await api('ncocpgfiaoituanbr', { AGE: 22, pSize: 20, pIndex: page });
    fill('vn', `${fmt(total)}건`);
    fill('vlist', rows.map(voteItem).join(''));
    const pages = Math.max(1, Math.ceil(total / 20));
    fill('vpg', `<a class="btn" href="#/votes?page=${page - 1}" ${page <= 1 ? 'style="visibility:hidden"' : ''}>‹ 이전</a><span class="sub num">${page} / ${fmt(pages)}</span><a class="btn" href="#/votes?page=${page + 1}" ${page >= pages ? 'style="visibility:hidden"' : ''}>다음 ›</a>`);
  } catch (e) { fill('vlist', fail('표결 자료를 불러오지 못했습니다.')); }
}

/* ================= 5. 회의 ================= */
const KINDS = [
  ['VCONFSUBCCONFLIST', '소위원회'], ['VCONFPHCONFLIST', '공청회'], ['VCONFCFRMCONFLIST', '인사청문회'], ['VCONFAPIGCONFLIST', '국정감사'],
  ['VCONFBUDGETCONFLIST', '예결특위'], ['VCONFSPCCONFLIST', '특별위원회'], ['VCONFPIPCONFLIST', '국정조사'], ['VCONFCHCONFLIST', '청문회'], ['VCONFJMCONFLIST', '연석회의'],
];
async function dayMinutes(day) {
  const [p, c] = await Promise.all([
    api('nzbyfwhwaoanttzje', { DAE_NUM: 22, CONF_DATE: day, pSize: 100 }).catch(() => ({ rows: [] })),
    apiAll('ncwgseseafwbuheph', { DAE_NUM: 22, CONF_DATE: day }, 3).catch(() => ({ rows: [] })),
  ]);
  const g = new Map();
  for (const r of [...p.rows, ...c.rows]) {
    const k = nz(r.CONF_ID) || nz(r.CONFER_NUM);
    if (!g.has(k)) g.set(k, { id: nz(r.CONF_ID), title: nz(r.TITLE), cls: nz(r.CLASS_NAME), comm: nz(r.COMM_NAME), pdf: nz(r.PDF_LINK_URL), link: nz(r.CONF_LINK_URL), vod: nz(r.VOD_LINK_URL), subs: [] });
    const s = nz(r.SUB_NAME);
    if (s) g.get(k).subs.push(s);
  }
  return [...g.values()].sort((a, b) => (a.cls === '국회본회의' ? -1 : 0) - (b.cls === '국회본회의' ? -1 : 0) || a.title.localeCompare(b.title, 'ko'));
}
async function viewMeetings(parts, qp) {
  const mode = parts[1] || 'd';
  const tab = (k, n, h) => `<a href="${h}" class="${mode === k ? 'on' : ''}">${n}</a>`;
  app.innerHTML = `<div class="fade-in">${crumb([{ l: '국회', n: '22대', h: '#/' }, { l: '회의', n: mode === 'k' ? (KINDS.find(k => k[0] === parts[2])?.[1] || '종류별') : mode === 'v' ? '영상' : '날짜별' }])}
    <h2 class="page-h">회의·회의록</h2>
    <div class="chips">${tab('d', '날짜별 회의록', '#/meetings')}${KINDS.map(([c, n]) => `<a href="#/meetings/k/${c}" class="${parts[2] === c ? 'on' : ''}">${n}</a>`).join('')}${tab('v', '영상 목록', '#/meetings/v')}</div>
    <div id="mtg">${skel(6)}</div></div>`;
  if (mode === 'k') return meetingsKind(parts[2], Math.max(1, +(qp.get('page') || 1)));
  if (mode === 'v') return meetingsVideo(Math.max(1, +(qp.get('page') || 1)));
  let day = parts[2];
  if (!day) {
    // 회의록이 올라온 가장 최근 날짜를 찾는다 (회의록은 며칠 늦게 올라온다)
    let start = todayKST();
    try { start = nz((await api('WEBCASTVCONF', { pSize: 1, pIndex: 1 })).rows[0]?.CONF_DT).slice(0, 10) || start; } catch (e) { }
    for (let i = 0; i < 14 && !day; i += 4) {
      const ds = [0, 1, 2, 3].map(k => addDays(start, -(i + k)));
      const res = await Promise.all(ds.map(x => dayMinutes(x)));
      const j = res.findIndex(r => r.length);
      if (j >= 0) day = ds[j];
    }
    day = day || start;
  }
  const list = await dayMinutes(day);
  fill('mtg', `<div style="display:flex;gap:8px;align-items:center;margin-bottom:12px"><a class="btn" href="#/meetings/d/${addDays(day, -1)}">‹ 전날</a>
      <input type="date" class="f" id="md" value="${esc(day)}" max="${todayKST()}" style="max-width:180px;text-align:center">
      <a class="btn" href="#/meetings/d/${addDays(day, 1)}">다음날 ›</a></div>
    <section class="card" style="padding-top:6px"><h2 class="sec-h" style="margin-top:10px">${esc(day)} <small>회의 ${list.length}건</small></h2>
    ${list.length ? list.map(x => `<a class="item" href="${x.id ? '#/conf/' + E(x.id) : esc(x.link)}"><span class="r"><span class="tag ${x.cls === '국회본회의' ? 'g' : ''}">${esc(x.cls === '국회본회의' ? '본회의' : x.cls)}</span></span>
      <div class="t">${esc(x.comm || x.title.replace(/\s*\(\d{4}년.*\)$/, ''))}</div><div class="m"><span>${esc(x.title.match(/제\d+회 제\d+차/)?.[0] || '')}</span><span>안건 ${x.subs.length}건</span></div>
      ${x.subs.slice(0, 3).map(s => `<div class="m">· ${esc(s.slice(0, 80))}</div>`).join('')}</a>`).join('') : '<p class="sub">이 날짜에 올라온 회의록이 없습니다. 회의록은 회의 뒤 며칠 늦게 올라옵니다.</p>'}</section>
    <p class="notice">출처: 열린국회정보 본회의 회의록·위원회 회의록</p>`);
  document.getElementById('md').onchange = e => { if (e.target.value) location.hash = '#/meetings/d/' + e.target.value; };
}
async function meetingsKind(code, page) {
  if (!KINDS.some(k => k[0] === code)) return fill('mtg', fail('알 수 없는 회의 종류입니다.'));
  try {
    const { total, rows } = await api(code, { ERACO: ERA, pSize: 20, pIndex: page });
    const pages = Math.max(1, Math.ceil(total / 20));
    fill('mtg', `<section class="card" style="padding-top:6px"><h2 class="sec-h" style="margin-top:10px">${fmt(total)}건</h2>
      ${rows.map(r => `<a class="item" href="#/conf/${E(r.CONF_ID)}"><span class="r sub">${esc(r.CONF_DT)}</span><div class="t">${esc([nz(r.CMIT_NM), nz(r.SB_CMIT_NM)].filter(Boolean).join(' · ') || nz(r.CONF_KND))}</div>
        <div class="m"><span>${esc(nz(r.SESS))} ${esc(nz(r.DGR))}</span><span>${esc(nz(r.CONF_KND))}</span></div></a>`).join('') || '<p class="sub">회의가 없습니다.</p>'}
      <div class="pager"><a class="btn" href="#/meetings/k/${code}?page=${page - 1}" ${page <= 1 ? 'style="visibility:hidden"' : ''}>‹ 이전</a><span class="sub">${page} / ${pages}</span><a class="btn" href="#/meetings/k/${code}?page=${page + 1}" ${page >= pages ? 'style="visibility:hidden"' : ''}>다음 ›</a></div></section>`);
  } catch (e) { fill('mtg', fail('회의 목록을 불러오지 못했습니다.')); }
}
async function meetingsVideo(page) {
  try {
    const { total, rows } = await api('WEBCASTVCONF', { pSize: 20, pIndex: page });
    const pages = Math.max(1, Math.ceil(total / 20));
    fill('mtg', `<section class="card" style="padding-top:6px"><h2 class="sec-h" style="margin-top:10px">${fmt(total)}건 <small>누르면 국회 영상회의록이 새 창으로 열립니다</small></h2>
      ${rows.map(v => `<a class="item" href="${esc(v.LINK_URL)}" target="_blank" rel="noopener"><span class="r sub">${esc(v.CONF_DT)} ${esc(nz(v.CONF_PTM))}</span><div class="t">${esc(v.CONF_NM)}</div></a>`).join('')}
      <div class="pager"><a class="btn" href="#/meetings/v?page=${page - 1}" ${page <= 1 ? 'style="visibility:hidden"' : ''}>‹ 이전</a><span class="sub">${page} / ${fmt(pages)}</span><a class="btn" href="#/meetings/v?page=${page + 1}" ${page >= pages ? 'style="visibility:hidden"' : ''}>다음 ›</a></div></section>`);
  } catch (e) { fill('mtg', fail('영상 목록을 불러오지 못했습니다.')); }
}
async function viewConf(id) {
  app.innerHTML = `<div class="fade-in" id="cwrap">${skel(6)}</div>`;
  let d;
  try { d = (await api('VCONFDETAIL', { CONF_ID: id })).rows[0]; } catch (e) { }
  if (!d) return fill('cwrap', fail('회의 정보를 찾지 못했습니다.'));
  const dt = nz(d.CONF_DT);
  const flags = [['PBHRG_YN', '공청회'], ['HRG_YN', '청문회'], ['HR_HRG_YN', '인사청문'], ['SITG_YN', '국정감사'], ['RMND_SPH_YN', '시정연설'], ['FRNGUS_SPH_YN', '외빈연설']].filter(([k]) => d[k] === 'Y').map(([, n]) => `<span class="tag g">${n}</span>`).join(' ');
  const cm = nz(d.CMIT_NM);
  fill('cwrap', `${crumb([{ l: '국회', n: '22대', h: '#/' }, { l: '회의', n: '날짜별', h: '#/meetings' }, { l: '날짜', n: dt, h: `#/meetings/d/${E(dt)}` }, { l: '회의', n: [cm, nz(d.DGR)].join(' ') }])}
    <section class="card"><div class="m sub">${esc(nz(d.CONF_KND))} ${flags}</div>
      <h2 class="page-h">${cm && cm !== '본회의' ? `<a href="#/cmit/${E(cm)}" style="text-decoration:none">${esc(cm)}</a>` : esc(cm || '본회의')} ${esc(nz(d.SB_CMIT_NM))}</h2>
      <dl class="dl"><dt>회기·차수</dt><dd>${esc(nz(d.SESS))} ${esc(nz(d.DGR))}</dd><dt>일시</dt><dd>${esc(dt)} ${esc(nz(d.BG_PTM))}${nz(d.ED_PTM) ? ' ~ ' + esc(nz(d.ED_PTM)) : ''}</dd>${nz(d.CONF_PLC) ? `<dt>장소</dt><dd>${esc(d.CONF_PLC)}</dd>` : ''}</dl>
      ${nz(d.DOWN_URL) ? `<p><a class="btn go" href="${esc(d.DOWN_URL)}" target="_blank" rel="noopener">회의록 PDF 내려받기</a></p>` : ''}</section>
    <section class="card"><h2>안건</h2><div id="cbll">${skel(4)}</div></section>
    <section class="card"><h2>부록</h2><div id="capp">${skel(2)}</div></section>
    <p class="notice">출처: 열린국회정보 회의록별 상세정보·회의별 안건목록·회의록별 부록 정보. 회의록 본문 전문 검색은 원자료가 PDF로만 제공되어 아직 지원하지 않습니다.</p>`);
  api('VCONFBLLLIST', { CONF_ID: id, pSize: 100 }).then(({ rows }) => fill('cbll', rows.length ? rows.sort((a, b) => (+a.BLL_NO) - (+b.BLL_NO)).map(r => `<div class="item" style="padding-left:${(Math.max(1, +r.BLL_LV || 1) - 1) * 18 + 4}px"><div class="t" style="font-size:14px;font-weight:${+r.BLL_LV > 1 ? 500 : 700}">${esc(r.BLL_NM)}</div></div>`).join('') : '<p class="sub">안건 목록이 없습니다.</p>'))
    .catch(() => fill('cbll', fail('안건을 불러오지 못했습니다.')));
  api('VCONFATTAPPENDIXLIST', { CONF_ID: id, pSize: 50 }).then(({ rows }) => fill('capp', rows.length ? rows.map(r => {
    const url = Object.values(r).find(v => typeof v === 'string' && v.startsWith('http'));
    const name = pick(r, 'APPENDIX_NM', '_NM', 'TITLE') || '부록';
    return url ? `<a class="item" href="${esc(url)}" target="_blank" rel="noopener"><div class="t" style="font-size:14px">${esc(name)}</div></a>` : `<div class="item"><div class="t" style="font-size:14px">${esc(name)}</div></div>`;
  }).join('') : '<p class="sub">부록이 없습니다.</p>')).catch(() => fill('capp', '<p class="sub">부록이 없습니다.</p>'));
}

/* ================= 6. 위원회 ================= */
async function viewCmits() {
  app.innerHTML = `<div class="fade-in">${crumb([{ l: '국회', n: '22대', h: '#/' }, { l: '위원회', n: '전체' }])}
    <h2 class="page-h">위원회</h2><p class="page-sub">법안은 위원회에서 먼저 심사합니다. 막대는 접수된 의안 가운데 처리된 비율입니다.</p><div id="cl">${skel(8)}</div></div>`;
  try {
    const [cs, ms] = await Promise.all([cmitStats(), members()]);
    const list = cs.filter(c => c.rsvt > 0 || ms.some(m => m.CMIT_LIST.includes(c.name))).sort((a, b) => b.rcp - a.rcp);
    fill('cl', `<div class="grid2">${list.map(c => {
      const mem = ms.filter(m => m.CMIT_LIST.includes(c.name));
      return `<a class="card" href="#/cmit/${E(c.name)}" style="text-decoration:none;display:block;margin:0"><h2 style="font-size:17px">${esc(c.name)}<small>${mem.length ? `위원 ${mem.length}명` : ''}</small></h2>
        <div class="brow"><span class="l sub">처리율 ${pct(c.proc, c.rcp)}%</span><div class="bar"><i data-w="${pct(c.proc, c.rcp)}"></i></div></div>
        <div class="m sub" style="display:flex;gap:12px"><span>접수 <b class="num" style="color:var(--ink)">${fmt(c.rcp)}</b></span><span>처리 ${fmt(c.proc)}</span><span style="color:var(--warn)">계류 ${fmt(c.rsvt)}</span></div>
        ${mem.length ? voteStackParty(mem) : ''}</a>`;
    }).join('')}</div><p class="notice">출처: 열린국회정보 처리 의안통계(위원회별) · 국회의원 인적사항(소속 위원회)</p>`);
  } catch (e) { fill('cl', fail('위원회 자료를 불러오지 못했습니다.')); }
}
async function viewCmit(name) {
  const ms = await members();
  const mem = ms.filter(m => m.CMIT_LIST.includes(name)).sort((a, b) => pord(a.POLY_NM) - pord(b.POLY_NM) || a.HG_NM.localeCompare(b.HG_NM, 'ko'));
  app.innerHTML = `<div class="fade-in">${crumb([{ l: '국회', n: '22대', h: '#/' }, { l: '위원회', n: '전체', h: '#/cmits' }, { l: '위원회', n: shortCmit(name) }])}
    <h2 class="page-h">${esc(name)}</h2>
    <div class="kpis" id="ck">${skel(1)}</div>
    <div class="grid2" style="margin-top:14px">
      <section class="card"><h2>위원 <small>${mem.length}명</small></h2>${mem.length ? hemicycle(mem.map(m => ({ c: pc(m.POLY_NM), h: `#/member/${E(m.MONA_CD)}`, t: `${m.HG_NM} · ${m.POLY_NM}` }))) + voteStackParty(mem) : '<p class="sub">저장된 위원 명단이 없습니다.</p>'}
        <div class="chips">${mem.map(m => `<a href="#/member/${E(m.MONA_CD)}" style="border-color:${pc(m.POLY_NM)}">${esc(m.HG_NM)}</a>`).join('')}</div></section>
      <section class="card"><h2 class="sec-h">심사를 기다리는 법안<a class="more" href="#/bills?c=${E(name)}">전체 ›</a></h2><div id="cpend">${skel(6)}</div></section>
    </div>
    <p class="notice">출처: 열린국회정보 처리 의안통계(위원회별)·위원회 계류법률안·국회의원 인적사항</p></div>`;
  cmitStats().then(cs => {
    const c = cs.find(x => x.name === name);
    if (!c) return fill('ck', '');
    fill('ck', `<div class="kpi g"><b data-count="${c.rcp}">${fmt(c.rcp)}</b><span>접수 의안</span></div><div class="kpi"><b data-count="${c.proc}">${fmt(c.proc)}</b><span>처리 (${pct(c.proc, c.rcp)}%)</span></div>
      <a class="kpi w" href="#/bills?c=${E(name)}"><b data-count="${c.rsvt}">${fmt(c.rsvt)}</b><span>계류 중</span></a>`);
  }).catch(() => fill('ck', ''));
  api('ndiwuqmpambgvnfsj', { CURR_COMMITTEE: name, pSize: 12, pIndex: 1 }).then(({ total, rows }) =>
    fill('cpend', `<p class="sub">계류 법률안 ${fmt(total)}건 · 최근 발의순</p>` + (rows.map(b => billItem({ ...b, CURR_COMMITTEE: '' })).join('') || '<p class="sub">계류 법률안이 없습니다.</p>')))
    .catch(() => fill('cpend', fail('계류 법안을 불러오지 못했습니다.')));
}

/* ================= 7. 국회지도 (트리맵 드릴다운) ================= */
function squarify(vals, Wd, H) {
  const tot = vals.reduce((a, b) => a + b, 0), area = vals.map(v => v / tot * Wd * H), out = [];
  let x = 0, y = 0, w = Wd, h = H, i = 0;
  const worst = (s, mn, mx, side) => Math.max(side * side * mx / (s * s), s * s / (side * side * mn));
  while (i < area.length) {
    const side = Math.min(w, h);
    let j = i, s = 0, mn = Infinity, mx = 0, best = Infinity;
    while (j < area.length) { const a = area[j], s2 = s + a, mn2 = Math.min(mn, a), mx2 = Math.max(mx, a), ws = worst(s2, mn2, mx2, side); if (ws > best) break; s = s2; mn = mn2; mx = mx2; best = ws; j++; }
    if (w >= h) { const cw = s / h; let cy = y; for (let k = i; k < j; k++) { const ch = area[k] / cw; out.push([x, cy, cw, ch]); cy += ch; } x += cw; w -= cw; }
    else { const rh = s / w; let cx = x; for (let k = i; k < j; k++) { const cw = area[k] / rh; out.push([cx, y, cw, rh]); cx += cw; } y += rh; h -= rh; }
    i = j;
  }
  return out;
}
const tint = (hex, k) => { const n = parseInt(hex.slice(1), 16); const r = n >> 16, g = n >> 8 & 255, b = n & 255; const m = v => Math.round(v + (255 - v) * k); return `rgb(${m(r)},${m(g)},${m(b)})`; };
async function viewPrism(parts) {
  const mode = parts[1] === 'bill' ? 'bill' : 'seat';
  const path = parts.slice(2).map(decodeURIComponent);
  const seg = `<div class="seg"><button class="${mode === 'seat' ? 'on' : ''}" onclick="location.hash='#/prism/seat'">의석: 정당 › 위원회 › 의원</button><button class="${mode === 'bill' ? 'on' : ''}" onclick="location.hash='#/prism/bill'">법안: 위원회별 계류</button></div>`;
  app.innerHTML = `<div class="fade-in"><div id="pc"></div>${seg}<div class="stage" id="stage"></div><p class="notice" id="pn"></p></div>`;
  const stage = document.getElementById('stage');
  const draw = (nodes, href, colorOf, label) => {
    const Wd = stage.clientWidth, H = stage.clientHeight;
    const rects = squarify(nodes.map(n => n.v), Wd, H);
    stage.innerHTML = nodes.map((n, i) => {
      const [x, y, w, h] = rects[i];
      const size = w * h > 40000 ? 'big' : w < 60 || h < 34 ? 'mini' : '';
      return `<a class="tile ${size}" href="${href(n)}" style="left:${x}px;top:${y}px;width:${w}px;height:${h}px;background:${colorOf(n, i)};animation-delay:${Math.min(i * 18, 500)}ms" title="${esc(n.name)} ${esc(label(n))}"><b>${esc(n.name)}</b><span>${esc(label(n))}</span></a>`;
    }).join('');
  };
  const base = `#/prism/${mode}`;
  if (mode === 'bill') {
    fill('pc', crumb([{ l: '국회', n: '22대', h: '#/' }, { l: '국회지도', n: '법안' }]));
    fill('pn', '타일 크기는 위원회에 계류 중인 의안 수, 색이 진할수록 처리율이 낮습니다. 누르면 위원회로 들어갑니다. 출처: 처리 의안통계(위원회별)');
    const cs = (await cmitStats()).filter(c => c.rsvt > 0).sort((a, b) => b.rsvt - a.rsvt).map(c => ({ ...c, v: c.rsvt }));
    draw(cs, n => `#/cmit/${E(n.name)}`, n => tint('#ff8a3d', Math.min(.85, pct(n.proc, n.rcp) / 100)), n => `계류 ${fmt(n.rsvt)} · 처리율 ${pct(n.proc, n.rcp)}%`);
    return;
  }
  const ms = await members();
  let pool = ms, levels = [{ l: '국회', n: `22대 ${ms.length}석`, h: base }];
  const [party, cmit] = path;
  if (party) { pool = pool.filter(m => m.POLY_NM === party); levels.push({ l: '정당', n: `${party} ${pool.length}`, h: `${base}/${E(party)}` }); }
  if (cmit) { pool = pool.filter(m => (m.CMIT_LIST[0] || '미배정') === cmit); levels.push({ l: '위원회', n: `${shortCmit(cmit)} ${pool.length}` }); }
  levels[levels.length - 1].h = '';
  fill('pc', crumb(levels));
  fill('pn', '타일 크기는 의석 수입니다. 정당 → 위원회(대표 상임위) → 의원 순서로 눌러 들어갑니다. 위의 경로를 눌러 되돌아갈 수 있습니다.');
  const group = f => { const g = {}; pool.forEach(m => (g[f(m)] = g[f(m)] || []).push(m)); return Object.entries(g).map(([name, l]) => ({ name, list: l, v: l.length })).sort((a, b) => b.v - a.v); };
  if (!party) draw(group(m => m.POLY_NM), n => `${base}/${E(n.name)}`, n => pc(n.name), n => `${n.v}석`);
  else if (!cmit) draw(group(m => m.CMIT_LIST[0] || '미배정'), n => `${base}/${E(party)}/${E(n.name)}`, (n, i) => tint(pc(party), .15 + (i % 4) * .12), n => `${n.v}명`);
  else draw(pool.map(m => ({ name: m.HG_NM, v: 1, m })), n => `#/member/${E(n.m.MONA_CD)}`, (n, i) => tint(pc(party), .2 + (i % 3) * .12), n => `${n.m.ORIG_NM} · ${n.m.REELE_GBN_NM}`);
}

/* ================= 8. AI ================= */
async function aiSources(q) {
  const kws = q.split(/\s+/).map(t => t.trim()).filter(t => t.length >= 2).slice(0, 6);
  const out = [];
  const ms = await members();
  ms.filter(m => kws.some(k => [m.HG_NM, m.POLY_NM, m.CMIT_NM, m.ORIG_NM].join(' ').includes(k))).slice(0, 5).forEach(m =>
    out.push({ kind: '사업', title: `${m.HG_NM} 의원`, source: '열린국회정보 · 국회의원 인적사항', facts: `정당 ${m.POLY_NM}, 지역구 ${m.ORIG_NM}, 선수 ${m.REELE_GBN_NM}, 위원회 ${m.CMIT_NM}` }));
  if (kws.length) {
    try {
      const { rows } = await api('TVBPMBILL11', { AGE: 22, pSize: 100, BILL_NAME: kws[0] });
      rows.filter(b => kws.some(k => b.BILL_NAME.includes(k))).slice(0, 6).forEach(b =>
        out.push({ kind: '사업', title: b.BILL_NAME, source: '열린국회정보 · 의안 검색', facts: `발의일 ${nz(b.PROPOSE_DT)}, 발의자 ${nz(b.PROPOSER)}, 상태 ${nz(b.PROC_RESULT_CD) || '계류'}, 위원회 ${nz(b.CURR_COMMITTEE) || '-'}` }));
    } catch (e) { }
    try {
      const j = await (await fetch(`${W}/law?q=${E(kws[0])}`)).json();
      (j.laws || []).slice(0, 5).forEach(l => out.push({ kind: '사업', title: l.법령명, source: '법제처 · 법령 검색', facts: `소관부처 ${l.소관부처 || '-'}, 구분 ${l.법령구분 || '-'}, 공포 ${l.공포일자 || '-'}, 시행 ${l.시행일자 || '-'}` }));
    } catch (e) { }
  }
  return out;
}
function viewAi() {
  app.innerHTML = `<div class="fade-in">${crumb([{ l: '국회', n: '22대', h: '#/' }, { l: 'AI', n: '자료 기반 답변' }])}
    <h2 class="page-h">AI에게 묻기</h2><p class="page-sub">국회 자료(의원·법안)와 법제처 법령을 먼저 찾은 뒤, 찾은 자료 안에서만 답합니다. 답에는 출처 번호가 붙습니다.</p>
    <section class="card"><textarea class="f" id="aiq" rows="3" style="border-radius:14px;resize:vertical" placeholder="예: 저출생 관련 법안은 어느 위원회에 많이 있나요?"></textarea>
      <div class="chips">${['기후 관련 법안 알려줘', '연금 개혁 법안 현황', '보건복지위원회 위원은?'].map(x => `<button class="ex">${x}</button>`).join('')}</div>
      <button class="btn go" id="aigo">질문하기</button> <span class="sub" id="ais"></span></section><div id="aio"></div></div>`;
  document.querySelectorAll('.ex').forEach(b => b.onclick = () => { document.getElementById('aiq').value = b.textContent; });
  document.getElementById('aigo').onclick = async () => {
    const q = document.getElementById('aiq').value.trim();
    if (!q) return fill('ais', '질문을 입력해 주세요');
    fill('ais', '자료를 찾는 중…'); fill('aio', '');
    const src = await aiSources(q);
    if (!src.length) { fill('ais', ''); return fill('aio', fail('질문과 맞는 자료를 찾지 못했습니다. 낱말을 바꿔 보세요.')); }
    fill('ais', `자료 ${src.length}건 · 답을 만드는 중…`);
    try {
      const r = await fetch(AI_API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ q, sources: src, llm: 'gemini' }) });
      const j = await r.json();
      fill('aio', !r.ok || !j.answer ? fail(j.error || 'AI 답을 받지 못했습니다.') : `<section class="card"><h2>답</h2><div style="white-space:pre-wrap">${esc(j.answer)}</div><p class="sub">${esc(j.name || '')}</p></section>
        <section class="card"><h2>찾은 자료</h2>${src.map((x, i) => `<div class="item"><div class="t" style="font-size:14px">[${i + 1}] ${esc(x.title)}</div><div class="m">${esc(x.source)} · ${esc(x.facts)}</div></div>`).join('')}</section>`);
    } catch (e) { fill('aio', fail('AI 서버에 연결하지 못했습니다.')); }
    fill('ais', '');
  };
}

/* ================= 9. 원자료 (개발자용) ================= */
let CATALOG = null, PROBE = null, PPARAMS = null;
const catalog = async () => CATALOG || (CATALOG = await (await fetch('catalog/apis.json')).json());
async function probe() {
  if (PROBE) return PROBE;
  PROBE = {};
  try {
    const t = await (await fetch('catalog/probe.txt')).text();
    for (const l of t.split('\n')) {
      const m = l.match(/^(OK|FAIL) ([^:]+): (.*)$/);
      if (m) PROBE[m[2]] = m[1] === 'OK' ? { ok: 1, n: (m[3].match(/\/(\d+)건/) || [])[1] } : { ok: 0, empty: /INFO-200/.test(m[3]) };
    }
  } catch (e) { }
  try { PPARAMS = await (await fetch('catalog/probe_params.json')).json(); } catch (e) { PPARAMS = {}; }
  return PROBE;
}
const badge = p => !p ? '' : p.ok ? `<span class="tag g">정상${p.n ? ' · ' + fmt(p.n) + '건' : ''}</span>` : p.empty ? '<span class="tag y">조건별</span>' : '<span class="tag r">인자 확인</span>';
async function viewData(q = '') {
  const [c, pr] = await Promise.all([catalog(), probe()]);
  app.innerHTML = `<div class="fade-in">${crumb([{ l: '국회', n: '22대', h: '#/' }, { l: '원자료', n: `${c.apis.length}종` }])}
    <h2 class="page-h">원자료 (개발자용)</h2><p class="page-sub">열린국회정보 Open API 전체 목록입니다. 일반 이용자는 위 메뉴의 화면을 쓰시면 됩니다.</p>
    <input class="f" id="dq" placeholder="API 이름·메뉴로 찾기" value="${esc(q)}"><div id="dl" style="margin-top:12px"></div></div>`;
  const draw = () => {
    const w = document.getElementById('dq').value.trim();
    fill('dl', c.menus.map(m => {
      const items = c.apis.filter(a => a.menu === m.name && (!w || (a.name + a.menu + a.code).includes(w)));
      return items.length ? `<section class="card" style="padding-top:8px"><h2 style="font-size:16px;margin-top:8px">${esc(m.name)} <small>${items.length}</small></h2>${items.map(a => `<a class="item" href="#/api/${E(a.code)}"><span class="r">${badge(pr[a.code])}</span><div class="t" style="font-size:14px">${esc(a.name)}</div><div class="m">${esc(a.code)}</div></a>`).join('')}</section>` : '';
    }).join(''));
  };
  document.getElementById('dq').oninput = draw;
  draw();
}
async function viewApi(code) {
  const [c, pr] = await Promise.all([catalog(), probe()]);
  const a = c.apis.find(x => x.code === code);
  if (!a) return notFound();
  const pp = PPARAMS[code] || {};
  const pre = Object.entries(pp).filter(([, v]) => !String(v).startsWith('@')).map(([k, v]) => `${k}=${v}`);
  const need = (a.required || []).filter(r => !(r in pp) || String(pp[r]).startsWith('@'));
  app.innerHTML = `<div class="fade-in">${crumb([{ l: '국회', n: '22대', h: '#/' }, { l: '원자료', n: '목록', h: '#/data' }, { l: 'API', n: a.name }])}
    <h2 class="page-h">${esc(a.name)} ${badge(pr[code])}</h2><p class="page-sub">${esc(a.menu)} · <code>${esc(a.code)}</code></p>
    <section class="card"><h2>조회 조건 <small>한 줄에 하나씩 이름=값</small></h2>
      <textarea class="f" id="ap" rows="3" style="border-radius:12px">${esc(pre.concat(need.map(r => r + '=')).join('\n'))}</textarea>
      ${need.length ? `<p class="sub">채워야 할 값: ${need.map(esc).join(', ')}</p>` : ''}
      <button class="btn go" id="ago">조회</button> <span class="sub" id="as"></span></section>
    <section class="card"><div id="ao" class="tbl"></div></section></div>`;
  const run = async () => {
    const p = { pSize: 20 };
    document.getElementById('ap').value.split('\n').forEach(l => { const i = l.indexOf('='); if (i > 0 && l.slice(i + 1).trim()) p[l.slice(0, i).trim()] = l.slice(i + 1).trim(); });
    fill('as', '조회 중…');
    try {
      const { total, rows } = await api(code, p);
      fill('as', `전체 ${fmt(total)}건 중 ${rows.length}건`);
      const cols = rows.length ? Object.keys(rows[0]).slice(0, 8) : [];
      fill('ao', rows.length ? `<table><tr>${cols.map(k => `<th>${esc(k)}</th>`).join('')}</tr>${rows.map(r => `<tr>${cols.map(k => `<td>${esc(nz(r[k]).slice(0, 60))}</td>`).join('')}</tr>`).join('')}</table>` : '<p class="sub">결과가 없습니다.</p>');
    } catch (e) { fill('as', ''); fill('ao', fail(`조회하지 못했습니다 (${e.message}). 조회 조건을 확인해 주세요.`)); }
  };
  document.getElementById('ago').onclick = run;
  if (!need.length) run();
}

/* ---------- 통합 검색 (머리글) ---------- */
const gq = document.getElementById('gq'), gres = document.getElementById('gres'), gclr = document.getElementById('gclr');
let gt;
async function gsearch(q) {
  if (!q) { gres.innerHTML = ''; return; }
  const ms = await members();
  const mh = ms.filter(m => [m.HG_NM, m.ORIG_NM, m.POLY_NM].join(' ').includes(q)).slice(0, 5);
  let cs = [];
  try { cs = (await cmitStats()).filter(c => c.name.includes(q)).slice(0, 3); } catch (e) { }
  const head = (mh.length ? `<div class="rq-h">의원</div>${mh.map(m => `<a class="rq" href="#/member/${E(m.MONA_CD)}">${esc(m.HG_NM)}<small>${esc(m.POLY_NM)} · ${esc(m.ORIG_NM)}</small></a>`).join('')}` : '') +
    (cs.length ? `<div class="rq-h">위원회</div>${cs.map(c => `<a class="rq" href="#/cmit/${E(c.name)}">${esc(c.name)}<small>계류 ${fmt(c.rsvt)}건</small></a>`).join('')}` : '');
  gres.innerHTML = head + `<div class="rq-h">법안</div><div class="sub" style="padding:6px 2px">찾는 중…</div>`;
  try {
    const { total, rows } = await api('TVBPMBILL11', { AGE: 22, pSize: 6, BILL_NAME: q });
    if (gq.value.trim() !== q) return;
    gres.innerHTML = head + `<div class="rq-h">법안 ${fmt(total)}건</div>` + (rows.map(b => `<a class="rq" href="#/bill/${E(b.BILL_ID)}">${esc(b.BILL_NAME)}<small>${esc(nz(b.PROPOSE_DT))} · ${esc(nz(b.RST_PROPOSER) || nz(b.PROPOSER))}</small></a>`).join('') || '<div class="sub" style="padding:6px 2px">일치하는 법안이 없습니다.</div>') +
      (total > 6 ? `<a class="rq" href="#/bills?q=${E(q)}" style="color:var(--accent)">법안 ${fmt(total)}건 모두 보기 ›</a>` : '');
  } catch (e) { gres.innerHTML = head; }
}
gq.addEventListener('input', () => { gclr.hidden = !gq.value; clearTimeout(gt); gt = setTimeout(() => gsearch(gq.value.trim()), 250); });
gq.addEventListener('keydown', e => { if (e.key === 'Enter' && gq.value.trim()) { location.hash = '#/bills?q=' + E(gq.value.trim()); gres.innerHTML = ''; gq.blur(); } if (e.key === 'Escape') gres.innerHTML = ''; });
gclr.onclick = () => { gq.value = ''; gclr.hidden = true; gres.innerHTML = ''; gq.focus(); };
document.addEventListener('click', e => { if (!e.target.closest('.hsearch')) gres.innerHTML = ''; });
gres.addEventListener('click', e => { if (e.target.closest('a')) setTimeout(() => { gres.innerHTML = ''; }, 0); });

/* ---------- 라우터 ---------- */
function notFound() { app.innerHTML = `<h2 class="page-h">페이지를 찾을 수 없습니다</h2><p><a class="btn" href="#/">처음으로</a></p>`; }
const NAV = { member: 'members', members: 'members', bill: 'bills', bills: 'bills', votes: 'votes', meetings: 'meetings', conf: 'meetings', cmits: 'cmits', cmit: 'cmits', prism: 'prism', ai: 'ai' };
function route() {
  const raw = location.hash.replace(/^#\/?/, '');
  const [path, qs] = raw.split('?');
  const parts = path.split('/').filter(Boolean);
  const qp = new URLSearchParams(qs || '');
  const a = parts[0] || '';
  const b = parts[1] ? decodeURIComponent(parts[1]) : '';
  document.querySelectorAll('#tabs a').forEach(x => x.classList.toggle('here', x.dataset.k === (NAV[a] || (a ? '-' : ''))));
  window.scrollTo(0, 0);
  try {
    if (!a) return viewHome();
    if (a === 'members') return viewMembers(b || 'list', qp);
    if (a === 'member') return viewMember(b);
    if (a === 'bills') return viewBills(qp);
    if (a === 'bill') return viewBill(b);
    if (a === 'votes') return viewVotes(qp);
    if (a === 'vote') return viewBill(b);
    if (a === 'meetings') return viewMeetings(parts, qp);
    if (a === 'conf') return viewConf(b);
    if (a === 'cmits') return viewCmits();
    if (a === 'cmit') return viewCmit(b);
    if (a === 'prism') return viewPrism(parts);
    if (a === 'ai') return viewAi();
    if (a === 'data' || a === 'all') return viewData();
    if (a === 'api') return viewApi(b);
    // 예전 주소
    if (a === 'menu' && b === '2') { location.replace('#/bills'); return; }
    if (a === 'minutes') { location.replace('#/meetings'); return; }
    if (a === 'map') { location.replace('#/members/region' + (b ? '?r=' + E(b) : '')); return; }
    if (a === 'lab') { location.replace('#/members/mix'); return; }
    if (a === 'search') { location.replace('#/bills?q=' + E(b)); return; }
    if (a === 'budget') { location.href = 'https://lloydknam.github.io/AIBudget/'; return; }
    notFound();
  } catch (e) { console.error(e); app.innerHTML = fail('화면을 그리지 못했습니다.'); }
}
let rt;
addEventListener('resize', () => { if (location.hash.startsWith('#/prism')) { clearTimeout(rt); rt = setTimeout(route, 200); } });
addEventListener('hashchange', route);
route();
