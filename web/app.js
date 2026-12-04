// 클사무관의 국회터미널 — 해시 라우터 + 메뉴·API 화면 (빌드 없이 동작)
// 키는 브라우저에 없다. 실시간 조회는 Worker(준비 중), 미리 받은 데이터는 data/ JSON.
const app = document.getElementById('app');
let CATALOG = null;

const DATA_NOTE = '이 화면의 데이터는 아직 수집 전입니다. 수집 워크플로가 돌면 data/{API코드}.json에서 자동으로 채워집니다.';

async function catalog() {
  if (!CATALOG) CATALOG = await (await fetch('catalog/apis.json')).json();
  return CATALOG;
}

// Worker 주소. 배포 후 여기에 넣는다. 비어 있으면 실시간 조회를 끈다.
const WORKER_URL = 'https://assembly-terminal.lloydnam.workers.dev';

async function loadStatic(code) {
  // 레포의 작은 기준 자료(gzip JSON). 브라우저의 DecompressionStream으로 푼다.
  const r = await fetch(`data/${code}.json.gz`);
  if (!r.ok) return null;
  const stream = r.body.pipeThrough(new DecompressionStream('gzip'));
  return JSON.parse(await new Response(stream).text());
}

async function loadLive(code) {
  if (!WORKER_URL) return null;
  const r = await fetch(`${WORKER_URL}/raw/${code}?pSize=5`);
  if (!r.ok) return null;
  return r.json();
}


const REDUCE = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
function animateIn(root) {
  root.querySelectorAll('[data-w]:not([data-done])').forEach(el => {
    el.dataset.done = '1';
    const w = el.dataset.w;
    if (REDUCE) { el.style.width = w + '%'; return; }
    el.style.width = '0%';
    requestAnimationFrame(() => requestAnimationFrame(() => {
      el.style.transition = 'width .9s cubic-bezier(.2,.8,.2,1)';
      el.style.width = w + '%';
    }));
  });
  root.querySelectorAll('[data-count]:not([data-done])').forEach(el => {
    el.dataset.done = '1';
    const to = Number(el.dataset.count) || 0;
    if (REDUCE) { el.textContent = to.toLocaleString(); return; }
    const t0 = performance.now();
    const tick = t => {
      const p = Math.min(1, (t - t0) / 900);
      el.textContent = Math.round(to * (1 - Math.pow(1 - p, 3))).toLocaleString();
      if (p < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
}
new MutationObserver(() => animateIn(app)).observe(app, { childList: true, subtree: true });

function esc(s) { return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

async function billStats() {
  const r = await fetch(`${WORKER_URL}/raw/BILLCNTMAIN?ERACO=${encodeURIComponent('제22대')}&pSize=20`);
  const body = await r.json();
  const rows = body.BILLCNTMAIN?.[1]?.row || [];
  const total = rows.find(b => b.BIL_DIV_NM2 === '총계');
  const members = rows.find(b => b.BIL_DIV_NM2 === '의원발의');
  if (!total) throw new Error('총계 행 없음');
  return { rcp: total.RCP_CNT, proc: total.PROC_CNT, rsvt: total.RSVT_CNT, members: members?.RCP_CNT || 0 };
}

async function loadSchedule() {
  const r = await fetch(`${WORKER_URL}/raw/nekcaiymatialqlxr?UNIT_CD=100022&pSize=20`);
  const body = await r.json();
  const rows = body.nekcaiymatialqlxr?.[1]?.row || [];
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' }).format(new Date());
  const upcoming = rows.filter(x => x.MEETTING_DATE >= today).sort((a, b) => (a.MEETTING_DATE + a.MEETTING_TIME).localeCompare(b.MEETTING_DATE + b.MEETTING_TIME));
  return { next: upcoming[0] || null, today };
}

function agendaItems(html) {
  return String(html || '').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '')
    .split('\n').map(t => t.trim()).filter(t => /^\d+\./.test(t));
}

async function renderSchedule() {
  const el = document.getElementById('sched');
  if (!el) return;
  try {
    const { next } = await loadSchedule();
    if (!next) { el.innerHTML = '<div class="card"><span class="muted">예정된 본회의 일정이 없습니다.</span></div>'; return; }
    const items = agendaItems(next.CONTS);
    el.innerHTML = `
      <a class="card" href="${esc(next.LINK_URL)}" target="_blank" rel="noopener">
        <div class="row"><strong>${esc(next.TITLE)}</strong><span class="mono num-sm">${esc(next.MEETTING_DATE)} ${esc(next.MEETTING_TIME)}</span></div>
        <small>${esc(next.MEETINGSESSION)} · 안건 ${items.length ? items.length + '건' : '공지 전'}</small>
        ${items.slice(0, 4).map(t => `<small>· ${esc(t.replace(/^\d+\.\s*/, '').slice(0, 60))}</small>`).join('')}
      </a>`;
  } catch (e) {
    el.innerHTML = '<div class="card"><span class="muted">일정을 불러오지 못했습니다.</span></div>';
  }
}

async function renderHomeVotes() {
  const el = document.getElementById('homevotes');
  if (!el) return;
  try {
    const r = await fetch(`${WORKER_URL}/raw/ncocpgfiaoituanbr?AGE=22&pIndex=1&pSize=3`);
    const body = await r.json();
    const rows = body.ncocpgfiaoituanbr?.[1]?.row || [];
    el.innerHTML = rows.length ? rows.map(v => {
      const voted = Math.max(1, Number(v.VOTE_TCNT) || 0);
      const seg = (n, c) => `<i style="width:${Math.round((Number(n) || 0) / voted * 100)}%;background:${c}"></i>`;
      return `<a class="card" href="${esc(v.LINK_URL || '#')}" target="_blank" rel="noopener">
        <strong>${esc(v.BILL_NAME)}</strong>
        <small>${esc(v.PROC_DT || '')} · ${esc(v.PROC_RESULT_CD || '')}</small>
        <div class="stack">${seg(v.YES_TCNT, '#C6F135')}${seg(v.NO_TCNT, '#FF7A1A')}${seg(v.BLANK_TCNT, '#8A93A3')}</div>
        <small>찬성 ${esc(v.YES_TCNT ?? '-')} · 반대 ${esc(v.NO_TCNT ?? '-')} · 기권 ${esc(v.BLANK_TCNT ?? '-')}</small></a>`;
    }).join('') : '<span class="muted">표결 자료가 없습니다.</span>';
  } catch (e) {
    el.innerHTML = '<span class="muted">표결 자료를 불러오지 못했습니다.</span>';
  }
}

async function viewHome() {
  app.innerHTML = `
    <section class="sec"><div class="row"><h2>의원 현황 · 22대</h2><a class="more" href="#/members">목록 보기</a></div>
      <div class="card" id="party"><span class="muted">불러오는 중…</span></div></section>
    <section class="sec"><div class="row"><h2>입법 깔때기 · 22대</h2></div>
      <div class="card" id="funnel"><span class="muted">불러오는 중…</span></div></section>
    <section class="sec"><div class="row"><h2>최근 발의 의안</h2><a class="more" href="#/menu/2">더 보기</a></div>
      <div id="recent"><span class="muted">불러오는 중…</span></div></section>
    <section class="sec"><div class="row"><h2>다음 본회의 일정 · 22대</h2><a class="more" href="#/minutes">회의 목록</a></div>
      <div id="sched"><span class="muted">불러오는 중…</span></div></section>
    <section class="sec"><div class="row"><h2>최근 본회의 표결</h2><a class="more" href="#/votes">전체 표결</a></div>
      <div id="homevotes"><span class="muted">불러오는 중…</span></div></section>
    <footer class="credit"><span class="brand-mark">LLOYD'S BALCONY LAB<span class="star">*</span></span>
      <span>with claude · GitHub(@lloydknam)</span><span>출처: 국회사무처 열린국회정보(공공누리 1유형)</span></footer>`;

  // 1) 의원 현황: 저장된 인적사항에서 정당별 집계
  try {
    const rows = await members();
    const cnt = {};
    rows.forEach(r => { const k = r.POLY_NM || '기타'; cnt[k] = (cnt[k] || 0) + 1; });
    const top = Object.entries(cnt).sort((a, b) => b[1] - a[1]);
    const main = top.slice(0, 4), etc = top.slice(4).reduce((a, b) => a + b[1], 0);
    if (etc) main.push(['기타', etc]);
    const total = rows.length;
    document.getElementById('party').innerHTML = `
      <div class="big"><span class="num" data-count="${total}">${total}</span> 재적 의원</div>
      ${main.map(([k, v], i) => `<div class="bar-row"><span class="lbl">${esc(k)}</span>
        <div class="bar"><i data-w="${Math.round(v / total * 100)}" style="background:${['#C6F135','#3D7BFF','#FF7A1A','#E8336E','#8B7BFF'][i]};color:${['#C6F135','#3D7BFF','#FF7A1A','#E8336E','#8B7BFF'][i]}"></i></div>
        <b class="mono">${v}</b></div>`).join('')}
      <small class="muted">정당을 누르면 의원 목록으로 이동 · 출처: 열린국회정보 국회의원 인적사항</small>`;
  } catch (e) {
    document.getElementById('party').innerHTML = '<span class="muted">의원 데이터를 불러오지 못했습니다.</span>';
  }

  // 2) 입법 깔때기: 의안 통계 (Worker 경유, 22대 처리 의안통계)
  try {
    const st = await billStats();
    const bar = (label, n, color) => `<div class="bar-row"><span class="lbl">${label}</span>
      <div class="bar"><i data-w="${Math.round(n / st.rcp * 100)}" style="background:${color};color:${color}"></i></div>
      <b class="mono" data-count="${n}">${Number(n).toLocaleString()}</b></div>`;
    document.getElementById('funnel').innerHTML = bar('접수·발의', st.rcp, '#C6F135') + bar('계류', st.rsvt, '#3D7BFF') + bar('처리', st.proc, '#FF7A1A') +
      `<small class="muted">의원발의 ${Number(st.members).toLocaleString()}건 · 출처: 열린국회정보 처리 의안통계(총괄)</small>`;
  } catch (e) {
    document.getElementById('funnel').innerHTML = '<span class="muted">의안 통계를 불러오지 못했습니다.</span>';
  }

  // 3) 최근 발의 의안 (Worker 경유)
  try {
    const r = await fetch(`${WORKER_URL}/raw/TVBPMBILL11?AGE=22&pIndex=1&pSize=5`);
    const body = await r.json();
    const rows = body.TVBPMBILL11?.[1]?.row || [];
    document.getElementById('recent').innerHTML = rows.length ? rows.map(b => `
      <div class="card"><strong>${esc(b.BILL_NAME)}</strong>
        <small>${esc(b.PROPOSE_DT || '')} · 발의 ${esc(b.PROPOSER || '-')}</small></div>`).join('')
      : '<span class="muted">의안 자료가 없습니다.</span>';
  } catch (e) {
    document.getElementById('recent').innerHTML = '';
  }
  renderSchedule();
  renderHomeVotes();
}

async function viewBills(page = 1) {
  app.innerHTML = `
    <section class="sec"><div class="row"><h2>의안 · 22대</h2><span class="muted" id="bn">불러오는 중…</span></div>
      <div class="chips" id="bchips">
        <button class="chip on" data-f="">전체</button>
      </div>
      <div class="searchbox"><input id="bq" aria-label="의안 검색" placeholder="의안명 검색 (예: 기후, 연금)"></div>
    </section>
    <div id="blist"><span class="muted">불러오는 중…</span></div>
    <div class="row" id="bpager"></div>
    <p class="muted">출처: 열린국회정보 의안 검색 (TVBPMBILL11) · 최근 발의순</p>`;
  let filter = '';
  let q = '';
  const load = async () => {
    const qs = new URLSearchParams({ AGE: '22', pIndex: String(page), pSize: '30' });
    if (q) qs.set('BILL_NAME', q);
    document.getElementById('blist').innerHTML = '<span class="muted">불러오는 중…</span>';
    try {
      const r = await fetch(`${WORKER_URL}/raw/TVBPMBILL11?${qs}`);
      const body = await r.json();
      const parts = body.TVBPMBILL11 || [];
      const total = parts[0]?.head?.[0]?.list_total_count || 0;
      let rows = parts[1]?.row || [];
      if (filter === 'pending') rows = rows.filter(b => !b.PROC_RESULT);
      if (filter === 'done') rows = rows.filter(b => !!b.PROC_RESULT);
      document.getElementById('bn').textContent = `총 ${Number(total).toLocaleString()}건`;
      document.getElementById('blist').innerHTML = rows.length ? rows.map(b => `
        <a class="card" href="${esc(b.DETAIL_LINK || '#')}" target="_blank" rel="noopener">
          <strong>${esc(b.BILL_NAME)}</strong>
          <small>${esc(b.PROPOSE_DT || '')} · 발의 ${esc((b.PROPOSER || '-').slice(0, 40))}</small>
          <small>${esc(b.COMMITTEE || '소관위 미정')}${b.PROC_RESULT ? ' · ' + esc(b.PROC_RESULT) : ''}</small>
        </a>`).join('') : '<p class="muted">표시할 의안이 없습니다.</p>';
      const pages = Math.ceil(total / 30);
      document.getElementById('bpager').innerHTML = `
        <button class="ghost" id="bprev" ${page <= 1 ? 'disabled' : ''}>이전</button>
        <span class="muted">${page} / ${pages || 1}</span>
        <button class="ghost" id="bnext" ${page >= pages ? 'disabled' : ''}>다음</button>`;
      document.getElementById('bprev')?.addEventListener('click', () => { location.hash = `#/menu/2/${page - 1}`; });
      document.getElementById('bnext')?.addEventListener('click', () => { location.hash = `#/menu/2/${page + 1}`; });
    } catch (e) {
      document.getElementById('blist').innerHTML = '<div class="notice">의안 자료를 불러오지 못했습니다.</div>';
    }
  };
  document.querySelectorAll('#bchips .chip').forEach(btn => btn.addEventListener('click', () => {
    filter = btn.dataset.f;
    document.querySelectorAll('#bchips .chip').forEach(x => x.classList.toggle('on', x === btn));
    load();
  }));
  let timer;
  document.getElementById('bq').addEventListener('input', e => {
    clearTimeout(timer);
    timer = setTimeout(() => { q = e.target.value.trim(); load(); }, 400);
  });
  load();
}

async function viewVotes(page = 1) {
  app.innerHTML = `
    <section class="sec"><div class="row"><h2>본회의·의안 표결 · 22대</h2><span class="muted" id="vn">불러오는 중…</span></div>
      <p class="muted">찬성·반대·기권 비율 막대. 의안별 표결 현황 (열린국회정보)</p></section>
    <div id="vlist"><span class="muted">불러오는 중…</span></div>
    <div class="row" id="vpager"></div>
    <p class="muted">출처: 열린국회정보 의안별 표결현황 (ncocpgfiaoituanbr)</p>`;
  try {
    const r = await fetch(`${WORKER_URL}/raw/ncocpgfiaoituanbr?AGE=22&pIndex=${page}&pSize=20`);
    const body = await r.json();
    const parts = body.ncocpgfiaoituanbr || [];
    const total = parts[0]?.head?.[0]?.list_total_count || 0;
    const rows = parts[1]?.row || [];
    document.getElementById('vn').textContent = `총 ${Number(total).toLocaleString()}건`;
    document.getElementById('vlist').innerHTML = rows.length ? rows.map(v => {
      const voted = Math.max(1, Number(v.VOTE_TCNT) || 0);
      const seg = (n, color) => `<i style="width:${Math.round((Number(n) || 0) / voted * 100)}%;background:${color}"></i>`;
      return `
      <a class="card" href="${esc(v.LINK_URL || '#')}" target="_blank" rel="noopener">
        <strong>${esc(v.BILL_NAME)}</strong>
        <small>${esc(v.PROC_DT || '')} · ${esc(v.CURR_COMMITTEE || '')} · ${esc(v.PROC_RESULT_CD || '')}</small>
        <div class="stack">${seg(v.YES_TCNT, '#1E40AF')}${seg(v.NO_TCNT, '#C2410C')}${seg(v.BLANK_TCNT, '#94A3B8')}</div>
        <small>찬성 ${esc(v.YES_TCNT ?? '-')} · 반대 ${esc(v.NO_TCNT ?? '-')} · 기권 ${esc(v.BLANK_TCNT ?? '-')} · 투표 ${esc(v.VOTE_TCNT ?? '-')}/${esc(v.MEMBER_TCNT ?? '-')}</small>
      </a>`;
    }).join('') : '<p class="muted">표결 자료가 없습니다.</p>';
    const pages = Math.ceil(total / 20);
    document.getElementById('vpager').innerHTML = `
      <button class="ghost" id="vprev" ${page <= 1 ? 'disabled' : ''}>이전</button>
      <span class="muted">${page} / ${pages || 1}</span>
      <button class="ghost" id="vnext" ${page >= pages ? 'disabled' : ''}>다음</button>`;
    document.getElementById('vprev')?.addEventListener('click', () => { location.hash = `#/votes/${page - 1}`; });
    document.getElementById('vnext')?.addEventListener('click', () => { location.hash = `#/votes/${page + 1}`; });
  } catch (e) {
    document.getElementById('vlist').innerHTML = '<div class="notice">표결 자료를 불러오지 못했습니다.</div>';
  }
}

async function viewMinutes(page = 1) {
  app.innerHTML = `
    <section class="sec"><div class="row"><h2>회의 영상·회의록 · 22대</h2><span class="muted" id="mn">불러오는 중…</span></div>
      <p class="muted">위원회·본회의 회의 목록. 누르면 국회 영상회의록 페이지가 열립니다.</p></section>
    <div id="mlist2"><span class="muted">불러오는 중…</span></div>
    <div class="row" id="mpager"></div>
    <p class="muted">출처: 열린국회정보 영상회의록 목록 (WEBCASTVCONF)</p>`;
  try {
    const r = await fetch(`${WORKER_URL}/raw/WEBCASTVCONF?pIndex=${page}&pSize=20`);
    const body = await r.json();
    const parts = body.WEBCASTVCONF || [];
    const total = parts[0]?.head?.[0]?.list_total_count || 0;
    const rows = parts[1]?.row || [];
    document.getElementById('mn').textContent = `총 ${Number(total).toLocaleString()}건`;
    document.getElementById('mlist2').innerHTML = rows.length ? rows.map(v => `
      <a class="card" href="${esc(v.LINK_URL || '#')}" target="_blank" rel="noopener">
        <strong>${esc(v.CONF_NM)}</strong>
        <small>${esc(v.CONF_DT || '')} ${esc(v.CONF_PTM || '')} · ${esc(v.ERACO || '')}</small>
      </a>`).join('') : '<p class="muted">회의 자료가 없습니다.</p>';
    const pages = Math.ceil(total / 20);
    document.getElementById('mpager').innerHTML = `
      <button class="ghost" id="mprev" ${page <= 1 ? 'disabled' : ''}>이전</button>
      <span class="muted">${page} / ${pages || 1}</span>
      <button class="ghost" id="mnext" ${page >= pages ? 'disabled' : ''}>다음</button>`;
    document.getElementById('mprev')?.addEventListener('click', () => { location.hash = `#/minutes/${page - 1}`; });
    document.getElementById('mnext')?.addEventListener('click', () => { location.hash = `#/minutes/${page + 1}`; });
  } catch (e) {
    document.getElementById('mlist2').innerHTML = '<div class="notice">회의 자료를 불러오지 못했습니다.</div>';
  }
}

async function viewBudget() {
  const c = await catalog();
  const apis = c.apis.filter(a => a.menu === '나라살림·예결산');
  app.innerHTML = `
    <section class="sec"><div class="row"><h2>나라살림 · 예결산</h2><span class="muted">${apis.length}종</span></div>
      <a class="card" href="https://github.com/lloydknam/AIBudget" target="_blank" rel="noopener">
        <strong>예산 프리즘(AIBudget)에서 보기</strong>
        <small>국가 예산 자료 분석은 AIBudget에서 합니다. 이 사이트는 링크만 둡니다.</small></a></section>
    <section class="sec"><h2>열린국회정보 예결산 API</h2>
      ${apis.map(a => `<a class="card" href="#/api/${esc(a.code)}"><strong>${esc(a.name)}</strong><small>${esc(a.org)} · ${esc(a.code)}</small></a>`).join('')}
    </section>`;
}

const SIDO_TILES = [
  ['서울', '서울'], ['인천', '인천'], ['경기', '경기'], ['강원', '강원'],
  ['세종', '세종'], ['대전', '대전'], ['충북', '충북'], ['충남', '충남'],
  ['광주·전남', '광주·전남'], ['전북', '전북'], ['경북', '경북'], ['대구', '대구'],
  ['울산', '울산'], ['경남', '경남'], ['부산', '부산'], ['제주', '제주'],
  ['비례대표', '비례대표'],
];
function sidoOf(orig) {
  const t = (orig || '').split(' ')[0];
  if (t.startsWith('세종')) return '세종';
  if (t.startsWith('전남광주')) return '광주·전남';
  if (t === '비례대표') return '비례대표';
  return t;
}
async function viewMap(pick = '') {
  const rows = await members();
  const byS = {};
  rows.forEach(r => { const k = sidoOf(r.ORIG_NM); (byS[k] = byS[k] || []).push(r); });
  const max = Math.max(...SIDO_TILES.map(([k]) => (byS[k] || []).length), 1);
  const shade = n => { const a = 0.12 + 0.88 * (n / max); return `rgba(30,64,175,${a.toFixed(2)})`; };
  app.innerHTML = `
    <section class="sec"><div class="row"><h2>지역구 · 22대</h2><span class="muted">타일을 누르면 의원 목록</span></div>
      <div class="tiles">${SIDO_TILES.map(([k, label]) => {
        const n = (byS[k] || []).length;
        const dark = n / max > 0.5;
        return `<button class="tile${pick === k ? ' on' : ''}" data-s="${esc(k)}" style="background:${shade(n)};color:${dark ? '#fff' : '#0F172A'}">
          <strong>${esc(label)}</strong><span class="mono">${n}</span></button>`;
      }).join('')}</div>
    </section>
    <div id="tlist"></div>
    <p class="muted">출처: 열린국회정보 국회의원 인적사항 (지역구·비례대표 소재지 기준, 2026-12-04 저장분)</p>`;
  const show = k => {
    const list = byS[k] || [];
    document.getElementById('tlist').innerHTML = `<h2>${esc(k)} · ${list.length}명</h2>` + (list.length
      ? list.map(r => `<a class="card" href="#/member/${esc(r.MONA_CD)}"><div class="row"><strong>${esc(r.HG_NM)}</strong><span class="muted">${esc(r.POLY_NM || '')}</span></div><small>${esc(r.ORIG_NM || '')}</small></a>`).join('')
      : '<p class="muted">의원이 없습니다.</p>');
  };
  document.querySelectorAll('.tile').forEach(b => b.addEventListener('click', () => {
    location.hash = `#/map/${encodeURIComponent(b.dataset.s)}`;
  }));
  if (pick) show(pick);
}

async function viewMenu(id) {
  const c = await catalog();
  const menu = c.menus[Number(id)];
  if (!menu) return notFound();
  const items = c.apis.filter(a => a.menu === menu.name);
  app.innerHTML = `
    <h1>${esc(menu.name)}</h1>
    <p class="muted">API ${items.length}종</p>
    ${items.map(a => `
      <a class="card" href="#/api/${esc(a.code)}">${esc(a.name)}<small>${esc(a.org)} · ${esc(a.code)}</small></a>`).join('')}`;
}

async function viewApi(code) {
  const c = await catalog();
  const a = c.apis.find(x => x.code === code);
  if (!a) return notFound();
  const stat = await loadStatic(code).catch(() => null);
  const example = `https://open.assembly.go.kr/portal/openapi/${a.code}?KEY=발급받은키&Type=json&pIndex=1&pSize=5`;
  app.innerHTML = `
    <h1>${esc(a.name)}</h1>
    <p class="muted">${esc(a.org)} · 메뉴: <a href="#/menu/${c.menus.findIndex(m => m.name === a.menu)}">${esc(a.menu)}</a></p>
    ${stat ? `<h2>저장된 자료</h2><p class="muted">${stat.count}건 · 갱신 ${esc(stat.fetched_at)}</p>${rowsTable(stat.rows.slice(0, 20))}` : ''}
    <h2>실시간 조회</h2>
    ${WORKER_URL ? `
      ${a.required && a.required.length
        ? `<div class="notice">필수 인자: ${a.required.map(esc).join(', ')} (한 줄에 하나씩 <code>이름=값</code>)</div>`
        : `<p class="muted">필수 인자가 없습니다. 기본 조회가 바로 표시됩니다.</p>`}
      <textarea id="params" rows="3" style="width:100%;font-size:14px" placeholder="${a.required && a.required.length ? a.required.map(r => r + '=').join('\n') : ''}"></textarea>
      <p><button class="ghost" id="go" type="button">조회</button> <span id="state" class="muted"></span></p>
      <div id="live"></div>` : `<div class="notice">실시간 조회 주소가 아직 연결되지 않았습니다.</div>`}
    <h2>호출 주소 (키는 서버에서만 붙음)</h2>
    <pre>${esc(example)}</pre>
    <p class="muted">API 코드: <code>${esc(a.code)}</code></p>`;
  if (!WORKER_URL) return;
  if (a.required && a.required.length) { document.getElementById('state').textContent = '필수 인자를 채운 뒤 조회하세요'; }
  const run = async () => {
    const state = document.getElementById('state');
    const live = document.getElementById('live');
    const q = new URLSearchParams({ pSize: '20' });
    for (const line of document.getElementById('params').value.split('\n')) {
      const i = line.indexOf('=');
      if (i > 0) q.set(line.slice(0, i).trim(), line.slice(i + 1).trim());
    }
    state.textContent = '조회 중…';
    try {
      const r = await fetch(`${WORKER_URL}/raw/${encodeURIComponent(code)}?${q}`);
      const body = await r.json();
      const block = body[code];
      if (!block) {
        const res = body.RESULT || body.error || {};
        live.innerHTML = `<div class="notice">${esc(res.CODE || res.error || r.status)} ${esc(res.MESSAGE || '')}</div>`;
      } else {
        const head = block[0].head;
        const total = head.find(h => 'list_total_count' in h)?.list_total_count ?? 0;
        const rows = block[1]?.row || [];
        state.textContent = `전체 ${total}건 중 ${rows.length}건`;
        live.innerHTML = rowsTable(rows);
      }
    } catch (e) {
      live.innerHTML = `<div class="notice">조회에 실패했습니다. 잠시 뒤 다시 시도해 주세요.</div>`;
    }
    state.textContent ||= '';
  };
  document.getElementById('go').addEventListener('click', run);
  if (!(a.required && a.required.length)) run();
}

function rowsTable(rows) {
  if (!rows.length) return '<p class="muted">표시할 항목이 없습니다.</p>';
  const cols = Object.keys(rows[0]).slice(0, 6);
  return `<div style="overflow-x:auto"><table><tr>${cols.map(c => `<th>${esc(c)}</th>`).join('')}</tr>` +
    rows.map(r => `<tr>${cols.map(c => `<td>${esc(r[c])}</td>`).join('')}</tr>`).join('') + '</table></div>';
}

async function viewSearch(q = '') {
  const c = await catalog();
  app.innerHTML = `
    <h1>검색</h1>
    <input type="search" id="q" placeholder="API 이름, 기관, 메뉴 (예: 표결, 예산, 회의록)" value="${esc(q)}">
    <div id="results"></div>`;
  const input = document.getElementById('q');
  const draw = () => {
    const word = input.value.trim();
    const hits = word ? c.apis.filter(a => (a.name + ' ' + a.org + ' ' + a.menu).includes(word)).slice(0, 50) : [];
    document.getElementById('results').innerHTML = hits.length
      ? hits.map(a => `<a class="card" href="#/api/${esc(a.code)}">${esc(a.name)}<small>${esc(a.menu)} · ${esc(a.org)}</small></a>`).join('')
      : (word ? '<p class="muted">일치하는 API가 없습니다.</p>' : '');
  };
  input.addEventListener('input', draw);
  draw();
}

async function viewAll() {
  const c = await catalog();
  app.innerHTML = `
    <h1>전체 API</h1>
    <p class="muted">${c.apis.length}종을 메뉴 순서대로 나열합니다.</p>
    ${c.menus.map(m => `<h2>${esc(m.name)} <span class="muted">${m.count}</span></h2>` +
      c.apis.filter(a => a.menu === m.name).map(a => `<a class="card" href="#/api/${esc(a.code)}">${esc(a.name)}<small>${esc(a.code)}</small></a>`).join('')).join('')}`;
}

// AI 검색: 예산 프리즘의 AI 중계 Worker(/ask)를 쓴다. 키는 그쪽 Worker에만 있고, 이 사이트는 키를 다루지 않는다.
const AI_API = 'https://aibudget-ai.lloydnam.workers.dev/ask';

function keywordsOf(q) {
  return q.split(/\s+/).map(t => t.trim()).filter(t => t.length >= 2).slice(0, 6);
}

async function aiSources(q) {
  const kws = keywordsOf(q);
  const sources = [];
  // 1) 저장된 의원 인적사항에서 이름·정당·위원회가 맞는 의원
  const rows = await members();
  for (const r of rows.filter(r => kws.some(k => [r.HG_NM, r.POLY_NM, r.CMIT_NM].join(' ').includes(k))).slice(0, 5)) {
    sources.push({ kind: '사업', title: `${r.HG_NM} 의원 인적사항`, source: '열린국회정보 · 국회의원 인적사항',
      facts: `정당 ${r.POLY_NM || '-'}, 지역구 ${r.ORIG_NM || '-'}, 선수 ${r.REELE_GBN_NM || '-'}, 위원회 ${r.CMIT_NM || '-'}` });
  }
  // 2) 실시간: 의안 검색 결과 중 키워드가 제목에 들어간 것 (Worker 경유)
  if (WORKER_URL && kws.length) {
    try {
      const r = await fetch(`${WORKER_URL}/raw/TVBPMBILL11?pSize=100&AGE=22&BILL_NAME=${encodeURIComponent(kws[0])}`);
      const body = await r.json();
      const rows2 = (body.TVBPMBILL11?.[1]?.row || []).filter(b => kws.some(k => (b.BILL_NAME || '').includes(k))).slice(0, 6);
      for (const b of rows2) {
        sources.push({ kind: '사업', title: b.BILL_NAME, source: '열린국회정보 · 의안 검색',
          facts: `발의일 ${b.PROPOSE_DT || '-'}, 발의자 ${b.PROPOSER || '-'}, 처리 상태 ${b.PASS_GUBUN || b.PROC_RESULT_CD || '-'}, 위원회 ${b.CURR_COMMITTEE || '-'}` });
      }
    } catch (e) { /* 실시간 자료가 없어도 AI 검색은 계속 */ }
  }
  // 3) 법제처: 법령명 검색 결과 (소관부처 포함)
  if (WORKER_URL && kws.length) {
    try {
      const r = await fetch(`${WORKER_URL}/law?q=${encodeURIComponent(kws[0])}`);
      const j = await r.json();
      for (const l of (j.laws || []).slice(0, 5)) {
        sources.push({ kind: '사업', title: l.법령명, source: '법제처 국가법령정보 · 법령 검색',
          facts: `소관부처 ${l.소관부처 || '-'}, 법령구분 ${l.법령구분 || '-'}, 공포일 ${l.공포일자 || '-'}, 시행일 ${l.시행일자 || '-'}` });
      }
    } catch (e) { /* 법령 검색 실패해도 계속 */ }
  }
  return sources;
}

function viewAiPlaceholder() {
  app.innerHTML = `
    <h1>AI 검색</h1>
    <p class="muted">찾아온 국회 자료 안에서만 답합니다. 답에는 출처 번호를 붙입니다.</p>
    <textarea id="aiq" rows="3" style="width:100%;font-size:15px" placeholder="예: 기후에너지환경 관련 발의법률안이 있나요?"></textarea>
    <p><button class="ghost" id="aigo" type="button">질문하기</button> <span id="aistate" class="muted"></span></p>
    <div id="aiout"></div>`;
  document.getElementById('aigo').addEventListener('click', async () => {
    const q = document.getElementById('aiq').value.trim();
    const out = document.getElementById('aiout');
    const st = document.getElementById('aistate');
    if (!q) { st.textContent = '질문을 입력해 주세요'; return; }
    st.textContent = '자료를 찾는 중…';
    out.innerHTML = '';
    const sources = await aiSources(q);
    st.textContent = `찾은 자료 ${sources.length}건 · 답을 만드는 중…`;
    if (!sources.length) {
      out.innerHTML = '<div class="notice">질문과 맞는 자료를 찾지 못했습니다. 키워드를 바꿔 보세요.</div>';
      st.textContent = '';
      return;
    }
    try {
      const r = await fetch(AI_API, { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ q, sources, llm: 'gemini' }) });
      const j = await r.json();
      if (!r.ok || !j.answer) {
        out.innerHTML = `<div class="notice">${esc(j.error || 'AI 답을 받지 못했습니다.')}</div>`;
      } else {
        const fb = (j.fallback || []).map(f => `${esc(f.name)} 실패(${esc(f.error)})`).join(' · ');
        out.innerHTML = (fb ? `<div class="notice">⚠ ${fb} → ${esc(j.name)}로 자동 전환</div>` : '') +
          `<div class="card" style="white-space:pre-wrap">${esc(j.answer)}</div>` +
          `<h2>찾은 자료</h2>` + sources.map((x, i) => `<div class="card">[${i + 1}] ${esc(x.title)}<small>${esc(x.source)} · ${esc(x.facts)}</small></div>`).join('');
      }
    } catch (e) {
      out.innerHTML = '<div class="notice">AI 검색 서버에 연결하지 못했습니다.</div>';
    }
    st.textContent = '';
  });
}

function viewComingSoon(name) {
  app.innerHTML = `<h1>${esc(name)}</h1><div class="notice">이 화면은 목업대로 만드는 중입니다. 실데이터 연결 전이라 준비 중으로 표시합니다.</div>`;
}

function notFound() { app.innerHTML = `<h1>페이지를 찾을 수 없습니다</h1><p><a href="#/">처음으로</a></p>`; }

// 의원 화면: 레포의 인적사항 자료(gzip)를 쓴다
let MEMBERS = null;
async function members() {
  if (!MEMBERS) {
    const d = await loadStatic('nwvrqwxyaytdsfvhu');
    MEMBERS = d ? d.rows : [];
  }
  return MEMBERS;
}

async function viewMembers() {
  const rows = await members();
  const cnt = {};
  rows.forEach(r => { const k = r.POLY_NM || '기타'; cnt[k] = (cnt[k] || 0) + 1; });
  const parties = Object.entries(cnt).sort((x, y) => y[1] - x[1]);
  app.innerHTML = `
    <section class="sec"><div class="row"><h2>국회의원 · 22대</h2><span class="muted">${rows.length}명</span></div>
      <div class="chips" id="pchips">
        <button class="chip on" data-p="">전체 ${rows.length}</button>
        ${parties.map(([k, v]) => `<button class="chip" data-p="${esc(k)}">${esc(k)} ${v}</button>`).join('')}
      </div>
      <div class="searchbox"><input id="mq" aria-label="의원 검색" placeholder="이름, 정당, 위원회"></div>
    </section>
    <div id="mlist"></div>
    <p class="muted">출처: 열린국회정보 국회의원 인적사항 · 저장된 자료 기준</p>`;
  let party = '';
  const draw = () => {
    const q = document.getElementById('mq').value.trim();
    const hits = rows.filter(r =>
      (!party || (r.POLY_NM || '기타') === party) &&
      (!q || [r.HG_NM, r.POLY_NM, r.CMIT_NM].join(' ').includes(q))).slice(0, 80);
    document.getElementById('mlist').innerHTML = hits.map(r => `
      <a class="card" href="#/member/${esc(r.MONA_CD)}">
        <div class="row"><strong>${esc(r.HG_NM)}</strong><span class="muted">${esc(r.POLY_NM || '')}</span></div>
        <small>${esc(r.ORIG_NM || '')} · ${esc(r.REELE_GBN_NM || '')}</small>
        <small>${esc((r.CMIT_NM || '').split(',')[0])}</small></a>`).join('') || '<p class="muted">일치하는 의원이 없습니다.</p>';
  };
  document.querySelectorAll('#pchips .chip').forEach(btn => btn.addEventListener('click', () => {
    party = btn.dataset.p;
    document.querySelectorAll('#pchips .chip').forEach(x => x.classList.toggle('on', x === btn));
    draw();
  }));
  document.getElementById('mq').addEventListener('input', draw);
  draw();
}
async function viewMember(mona) {
  const rows = await members();
  const m = rows.find(r => r.MONA_CD === mona);
  if (!m) return notFound();
  const fields = [['정당', m.POLY_NM], ['지역구', m.ORIG_NM], ['선수', m.REELE_GBN_NM], ['당선 대수', m.UNITS],
    ['소속 위원회', m.CMIT_NM], ['위원회 이력', m.CMITS], ['성별', m.SEX_GBN_NM], ['생년월일', m.BTH_DATE],
    ['직업', m.JOB_RES_NM], ['선거구 구분', m.ELECT_GBN_NM], ['한자명', m.HJ_NM], ['영문명', m.ENG_NM]];
  app.innerHTML = `
    <h1>${esc(m.HG_NM)}</h1>
    <p class="muted">${esc(m.POLY_NM || '')} · ${esc(m.ORIG_NM || '')}</p>
    <table>${fields.filter(f => f[1]).map(f => `<tr><th>${f[0]}</th><td>${esc(f[1])}</td></tr>`).join('')}</table>
    <section class="sec"><div class="row"><h2>발의 법률안</h2><span class="muted" id="bcount">불러오는 중…</span></div>
      <div id="bills"></div></section>
    <p class="muted">출처: 열린국회정보 「국회의원 인적사항」·「국회의원 발의법률안」</p>`;
  try {
    const r = await fetch(`${WORKER_URL}/raw/nzmimeepazxkubdpn?AGE=22&pIndex=1&pSize=100&PROPOSER=${encodeURIComponent(m.HG_NM)}`);
    const body = await r.json();
    const rowsB = (body.nzmimeepazxkubdpn?.[1]?.row || []);
    const totalB = body.nzmimeepazxkubdpn?.[0]?.head?.[0]?.list_total_count ?? rowsB.length;
document.getElementById('bcount').textContent = `발의 ${totalB}건`;
    document.getElementById('bills').innerHTML = rowsB.length ? rowsB.slice(0, 30).map(b => `
      <div class="card"><strong>${esc(b.BILL_NAME || b.BILL_NM || '')}</strong>
        <small>${esc(b.PROPOSE_DT || b.PROPOSE_DATE || '')}</small></div>`).join('')
      : '<p class="muted">표시할 발의 법률안이 없습니다.</p>';
  } catch (e) {
    document.getElementById('bcount').textContent = '';
    document.getElementById('bills').innerHTML = '<p class="muted">발의 자료를 불러오지 못했습니다.</p>';
  }
}

function route() {
  const h = location.hash.replace(/^#\/?/, '');
  const [a, b, c] = h.split('/');
  document.body.classList.toggle('wide', localStorage.getItem('wide') === '1');
  if (!a) return viewHome();
  if (a === 'menu' && b === '2') return viewBills(Math.max(1, Number(c || 1)));
  if (a === 'menu') return viewMenu(b);
  if (a === 'api') return viewApi(decodeURIComponent(b));
  if (a === 'search') return viewSearch(decodeURIComponent(b || ''));
  if (a === 'all') return viewAll();
  if (a === 'budget') return viewBudget();
  if (a === 'map') return viewMap(decodeURIComponent(b || ''));
  if (a === 'votes') return viewVotes(Math.max(1, Number(c || 1)));
  if (a === 'minutes') return viewMinutes(Math.max(1, Number(c || 1)));
  if (a === 'ai') return viewAiPlaceholder();
  if (a === 'members') return viewMembers();
  if (a === 'member') return viewMember(decodeURIComponent(b));
  return notFound();
}

const wideBtn = document.getElementById('wide');
function syncWide() {
  const on = document.body.classList.contains('wide');
  wideBtn.setAttribute('aria-pressed', String(on));
  wideBtn.textContent = on ? '모바일로 보기' : '넓게 보기';
}
wideBtn.addEventListener('click', () => {
  const on = !document.body.classList.contains('wide');
  localStorage.setItem('wide', on ? '1' : '0');
  document.body.classList.toggle('wide', on);
  syncWide();
});
window.addEventListener('hashchange', route);
route();
syncWide();

document.getElementById('gsearch').addEventListener('submit', e => {
  e.preventDefault();
  const q = document.getElementById('gq').value.trim();
  if (!q) return;
  location.hash = '#/search/' + encodeURIComponent(q);
});
