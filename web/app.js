// 클사무관의 국회프리즘 — 국민이 찾는 순서(의원 → 위원회 → 법안 → 표결 → 회의)로 엮은 드릴다운 화면.
// 키는 브라우저에 없다. 실시간 자료는 Worker(assembly-terminal)가 열린국회정보에 대신 묻고 6시간 캐시한다.
const W = 'https://assembly-terminal.lloydnam.workers.dev';
const AI_API = 'https://aibudget-ai.lloydnam.workers.dev/ask';
const app = document.getElementById('app');
// 위원회 명칭은 화면에 보이는 모든 글자에서 약자로 바꾼다 (긴 이름부터 치환)
const CMIT_BASE = {'재정경제기획위원회':'재경위','재정경제위원회':'재경위','국회운영위원회':'운영위','법제사법위원회':'법사위','정무위원회':'정무위','교육위원회':'교육위','과학기술정보방송통신위원회':'과방위','외교통일위원회':'외통위','국방위원회':'국방위','행정안전위원회':'행안위','문화체육관광위원회':'문체위','농림축산식품해양수산위원회':'농해수위','산업통상자원중소벤처기업위원회':'산자위','보건복지위원회':'복지위','기후에너지환경노동위원회':'기후노동위','환경노동위원회':'환노위','국토교통위원회':'국토위','정보위원회':'정보위','여성가족위원회':'여가위','예산결산특별위원회':'예결위','윤리특별위원회':'윤리위'};
// '…위원회' 정식명 + 데이터에 실제로 들어오는 '…위' 축약형까지 모두 약칭으로 바꾼다
const CMIT_ABBR_FULL = Object.fromEntries(Object.entries(CMIT_BASE).flatMap(([k, v]) => k.endsWith('위원회') ? [[k, v], [k.slice(0, -3) + '위', v]] : [[k, v]]));
const CMIT_KEYS = Object.keys(CMIT_ABBR_FULL).sort((a, b) => b.length - a.length);
function abbrCmitText(v) {
  let out = v.split('상임위원회').join('상임위');
  for (const k of CMIT_KEYS) if (out.includes(k)) out = out.split(k).join(CMIT_ABBR_FULL[k]);
  return out;
}
function sweepCmitNames(root) {
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode: n => /위(원회)?/.test(n.nodeValue) && !/^(SCRIPT|STYLE|TEXTAREA)$/.test(n.parentNode?.nodeName) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT });
  const hits = []; while (w.nextNode()) hits.push(w.currentNode);
  for (const n of hits) { const v = abbrCmitText(n.nodeValue); if (v !== n.nodeValue) n.nodeValue = v; }
}
let cmitSweepQueued = false;
new MutationObserver(() => { if (!cmitSweepQueued) { cmitSweepQueued = true; requestAnimationFrame(() => { cmitSweepQueued = false; sweepCmitNames(document.body); }); } })
  .observe(document.body, { childList: true, subtree: true, characterData: true });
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
// 최근 날짜는 '오늘·어제·3일 전'으로, 오래된 날짜는 그대로
const rel = d => { if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return d; const n = Math.round((Date.parse(todayKST()) - Date.parse(d)) / 864e5); return n === 0 ? '오늘' : n === 1 ? '어제' : n > 1 && n < 7 ? `${n}일 전` : d; };
const skel = (n = 3) => '<div role="status" class="skw"><span class="sr">불러오는 중</span>' + Array.from({ length: n }, () => '<div class="skel" aria-hidden="true"></div>').join('') + '</div>';
const fail = (msg, retry = true) => `<div class="box" role="alert"><span>${esc(msg)}</span>${retry ? '<button class="btn" type="button" data-retry>다시 시도</button>' : ''}</div>`;
document.addEventListener('click', e => { if (e.target.closest('[data-retry]')) { CACHE.forEach((v, k) => v.then(null, () => CACHE.delete(k))); route(); } });
const pick = (row, ...ends) => { for (const e of ends) for (const k in row) if (k.endsWith(e) && nz(row[k])) return nz(row[k]); return ''; };

/* ---------- 용어 풀이 ---------- */
const GLOSS = {
  대안반영폐기: '비슷한 법안 여러 개를 위원회가 하나의 대안으로 합치면서, 원래 법안은 대안에 내용이 담긴 채 정리된 것입니다. 실패가 아니라 다른 안으로 합쳐졌다는 뜻입니다.',
  수정안반영폐기: '본회의 수정안에 내용이 담기면서 원래 안은 정리된 것입니다.',
  원안가결: '처음 낸 내용 그대로 통과했습니다.',
  수정가결: '내용을 일부 고쳐서 통과했습니다.',
  부결: '표결에서 찬성이 모자라 통과하지 못했습니다.',
  철회: '낸 사람이 스스로 거둬들였습니다.',
  임기만료폐기: '국회의원 임기가 끝날 때까지 처리되지 않아 자동으로 없어졌습니다.',
  폐기: '처리되지 않고 없어졌습니다.',
  계류: '아직 위원회나 본회의에서 결론이 나지 않고 심사를 기다리는 상태입니다.',
  '위원장 발의': '여러 법안을 합친 대안처럼, 위원회가 위원장 이름으로 내는 법안입니다.',
  '당 다수 의견': '그 표결에서 같은 정당 의원들이 가장 많이 고른 선택입니다. 공식 당론과 다를 수 있습니다.',
  출석률: '의원 재임 중 열린 본회의 표결 가운데 찬성·반대·기권으로 참여한 비율입니다. 국무위원을 겸한 의원은 낮게 나옵니다.',
  이견: '반대와 기권을 합쳐 30표 이상 나온 표결입니다.',
  법사위: '법제사법위원회. 다른 위원회를 통과한 법안이 다른 법과 부딪히지 않는지, 문구가 맞는지 다시 봅니다(체계·자구 심사).',
  부의: '본회의 안건으로 올리는 것입니다.',
  소관위: '그 법안의 분야를 맡은 상임위원회입니다. 법안은 여기서 먼저 심사합니다.',
};
const g = (term, label = term) => `<button type="button" class="g" data-g="${esc(term)}" aria-label="${esc(label)}: 용어 풀이 보기">${esc(label)}</button>`;
let gpop = null;
const closeGloss = () => { if (gpop) { gpop.remove(); gpop = null; } };
document.addEventListener('click', e => {
  const t = e.target.closest('[data-g]');
  if (!t) { if (!e.target.closest('.gpop')) closeGloss(); return; }
  e.preventDefault(); e.stopPropagation();
  const key = t.dataset.g; if (!GLOSS[key]) return;
  closeGloss();
  gpop = document.createElement('div'); gpop.className = 'gpop'; gpop.setAttribute('role', 'tooltip');
  gpop.innerHTML = `<b>${esc(key)}</b>${esc(GLOSS[key])}`;
  document.body.appendChild(gpop);
  const r = t.getBoundingClientRect(), w = gpop.offsetWidth, h = gpop.offsetHeight;
  gpop.style.left = Math.max(12, Math.min(innerWidth - w - 12, r.left)) + 'px';
  gpop.style.top = (r.bottom + h + 8 < innerHeight ? r.bottom + 6 : r.top - h - 6) + 'px';
}, true);
addEventListener('keydown', e => { if (e.key === 'Escape') closeGloss(); });
addEventListener('scroll', closeGloss, { passive: true });

/* ---------- 실시간 조회 (같은 요청은 한 번만) ---------- */
const CACHE = new Map();
function api(code, params = {}) {
  const q = new URLSearchParams(params);
  const key = code + '?' + q;
  if (CACHE.has(key)) return CACHE.get(key);
  const p = (async () => {
    let r, b;
    for (let t = 0; t < 3; t++) {
      const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort(), 15000);
      try { r = await fetch(`${W}/raw/${code}?${q}`, { signal: ctl.signal }); } catch (e) { r = null; } finally { clearTimeout(timer); }
      if (r && r.status !== 429 && r.status < 500) break;
      if (t < 2) await new Promise(z => setTimeout(z, 800 * (t + 1) * (t + 1)));
    }
    if (!r) throw new Error(navigator.onLine === false ? 'offline' : 'timeout');
    b = await r.json();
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
  if (!s) return `<span class="tag" data-g="계류" title="${esc(GLOSS.계류)}">계류</span>`;
  const cls = /대안반영|수정안반영/.test(s) ? 'alt' : /가결|공포|원안|수정/.test(s) ? 'g' : /부결|폐기|철회/.test(s) ? 'r' : 'y';
  const key = Object.keys(GLOSS).find(k => s.includes(k));
  return `<span class="tag ${cls}"${key ? ` data-g="${esc(key)}" title="${esc(GLOSS[key])}"` : ''}>${esc(s)}</span>`;
}
function billItem(b) {
  const id = nz(b.BILL_ID);
  const cm = nz(b.CURR_COMMITTEE) || nz(b.COMMITTEE);
  return `<a class="item" href="#/bill/${E(id)}"><span class="r">${statusTag(b)}</span>
    <div class="t clamp" title="${esc(nz(b.BILL_NAME) || nz(b.BILL_NM))}">${esc(nz(b.BILL_NAME) || nz(b.BILL_NM))}</div>
    <div class="m"><span>${esc(rel(nz(b.PROPOSE_DT)))}</span><span>${esc(nz(b.PROPOSER) || nz(b.RST_PROPOSER))}</span>${cm ? `<span>${esc(cm)}</span>` : ''}</div></a>`;
}
function voteStack(y, n, a, m = 0) {
  const t = Math.max(1, (+y || 0) + (+n || 0) + (+a || 0) + (+m || 0));
  return `<div class="stack">${[[y, 'yes'], [n, 'no'], [a, 'abs'], [m, 'miss']].map(([v, c]) => +v ? `<i data-w="${(+v / t * 100).toFixed(1)}" style="background:var(--${c})"></i>` : '').join('')}</div>`;
}
const voteLegend = (y, n, a, m) => `<div class="legend"><span><i style="background:var(--yes)"></i>찬성 ${fmt(y)}</span><span><i style="background:var(--no)"></i>반대 ${fmt(n)}</span><span><i style="background:var(--abs)"></i>기권 ${fmt(a)}</span>${m != null ? `<span><i style="background:var(--miss)"></i>불참 ${fmt(m)}</span>` : ''}</div>`;

// 반원 의사당: seats=[{c:색, h:링크, t:제목}] 왼쪽→오른쪽 순서
function hemicycle(seats, opt = {}) {
  const N = seats.length;
  if (!N) return '';
  const R = N > 200 ? 9 : N > 100 ? 7 : N > 40 ? 5 : N > 12 ? 3 : 2;
  const Wd = 560, H = 290, r1 = 270, r0 = r1 * (R > 3 ? 0.4 : 0.55);
  const radii = Array.from({ length: R }, (_, i) => R === 1 ? r1 : r0 + (r1 - r0) * i / (R - 1));
  const sum = radii.reduce((a, b) => a + b, 0);
  const counts = radii.map(r => Math.max(1, Math.round(N * r / sum)));
  counts[R - 1] += N - counts.reduce((a, b) => a + b, 0);
  const gap = R > 1 ? (r1 - r0) / (R - 1) : 20;
  const dot = Math.min(gap, Math.PI * r1 / counts[R - 1], 44) * 0.42;
  // 맨 아래 줄 점이 잘리지 않도록 점 반지름만큼 띄우고, 바깥 줄 점이 양옆·위로 넘치지 않게 반지름을 줄인다
  const base = H - dot - 2, fit = Math.min(1, (Wd / 2 - dot - 2) / r1, (base - dot - 2) / r1);
  const pts = [];
  radii.forEach((r, i) => { const k = counts[i]; for (let j = 0; j < k; j++) { const a = Math.PI * (1 - (k === 1 ? .5 : j / (k - 1))); pts.push({ x: Wd / 2 + r * fit * Math.cos(a), y: base - r * fit * Math.sin(a), a }); } });
  pts.sort((p, q) => q.a - p.a || p.y - q.y);
  // opt.photo: 의원 사진이 있는 자리는 원 안에 사진을 넣는다 (사진이 없거나 못 불러오면 정당색 원이 그대로 남는다)
  const uid = 'hc' + Math.random().toString(36).slice(2, 8);
  return `<svg class="hemi" viewBox="0 0 ${Wd} ${H}" role="img" aria-label="${esc(opt.label || `의석 ${N}석`)}">${pts.slice(0, N).map((p, i) => {
    const s = seats[i];
    const x = p.x.toFixed(1), y = p.y.toFixed(1), d = dot.toFixed(1), delay = Math.round(i * 1100 / N);
    let c;
    if (opt.photo && s.img) {
      // 원 모양 경로는 .hemi circle 애니메이션 규칙을 받지 않도록 path로 그린다
      const disc = `M${(p.x - dot).toFixed(1)} ${y}a${d} ${d} 0 1 0 ${(2 * dot).toFixed(1)} 0a${d} ${d} 0 1 0 ${(-2 * dot).toFixed(1)} 0z`;
      c = `<g style="animation:seat .5s cubic-bezier(0.16,1,0.3,1) backwards;animation-delay:${delay}ms"><title>${esc(s.t)}</title><clipPath id="${uid}-${i}"><path d="${disc}"/></clipPath><path d="${disc}" fill="${s.c}"/><image href="${esc(s.img)}" x="${(p.x - dot).toFixed(1)}" y="${(p.y - dot).toFixed(1)}" width="${(2 * dot).toFixed(1)}" height="${(2 * dot).toFixed(1)}" preserveAspectRatio="xMidYMin slice" clip-path="url(#${uid}-${i})" loading="lazy" onerror="this.remove()"/><path d="${disc}" fill="none" stroke="${s.c}" stroke-width="${(dot * .32).toFixed(1)}"/></g>`;
    } else {
      c = `<circle cx="${x}" cy="${y}" r="${d}" fill="${s.c}" style="animation-delay:${delay}ms"><title>${esc(s.t)}</title></circle>`;
    }
    return s.h ? `<a href="${s.h}" tabindex="-1" aria-hidden="true">${c}</a>` : c;
  }).join('')}</svg>`;
}

/* 화면에 들어올 때 한 번 (차트는 보일 때 그린다) */
const seenIO = 'IntersectionObserver' in window ? new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { seenIO.unobserve(e.target); e.target.__seen?.(e.target); } }), { rootMargin: '0px 0px -10% 0px' }) : null;
function onSeen(el, fn) { if (!el) return; if (!seenIO || REDUCE) return fn(el); el.__seen = fn; seenIO.observe(el); }

/* ---------- 집계 자료 (매일 GitHub Actions가 갱신) ---------- */
const GZ = {};
function loadGz(name) {
  return GZ[name] || (GZ[name] = (async () => {
    const r = await fetch(`data/${name}.json.gz`, { cache: 'no-cache' });
    if (!r.ok) throw new Error('no ' + name);
    return JSON.parse(await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).text());
  })());
}
let BILLS = null;
async function billsLite() {
  if (BILLS) return BILLS;
  const d = await loadGz('bills_lite');
  BILLS = { updated: d.updated, rows: d.rows.map(r => ({ dt: r[0], cm: d.dicts.c[r[1]], res: d.dicts.r[r[2]], mona: r[3], kind: d.dicts.k[r[4]], pdt: r[5] })) };
  return BILLS;
}
let VOTES = null;
async function votesData() {
  if (VOTES) return VOTES;
  const d = await loadGz('votes');
  const mem = d.members.map(([c, n, p], i) => ({ c, n, p, i }));
  const bills = d.bills.filter(b => b.v);
  // 정당별 다수 의견(당론 추정): Y/N/A 가운데 가장 많은 것
  for (const b of bills) {
    const tally = {};
    for (const m of mem) { const x = b.v[m.i]; if (x === 'Y' || x === 'N' || x === 'A') { const t = tally[m.p] = tally[m.p] || { Y: 0, N: 0, A: 0 }; t[x]++; } }
    b.line = {};
    for (const p in tally) { const t = tally[p]; b.line[p] = Object.keys(t).sort((x, y) => t[y] - t[x])[0]; }
  }
  const stat = {};
  for (const m of mem) {
    const s = stat[m.c] = { Y: 0, N: 0, A: 0, '-': 0, on: 0, agree: 0, line: 0, dissent: [] };
    for (const b of bills) {
      const x = b.v[m.i];
      if (!x || x === ' ') continue;
      s.on++; s[x]++;
      if (x !== '-' && b.line[m.p]) { s.line++; if (b.line[m.p] === x) s.agree++; else if (s.dissent.length < 30) s.dissent.push(b); }
    }
    s.attend = s.on ? (s.on - s['-']) / s.on : 0;
    s.loyal = s.line ? s.agree / s.line : 0;
  }
  VOTES = { updated: d.updated, mem, bills, all: d.bills, stat, byCode: Object.fromEntries(mem.map(m => [m.c, m])) };
  return VOTES;
}
const ym = d => String(d || '').slice(0, 7);
function months(from, to) { const out = []; let [y, m] = from.split('-').map(Number); const [ty, tm] = to.split('-').map(Number); while (y < ty || (y === ty && m <= tm)) { out.push(`${y}-${String(m).padStart(2, '0')}`); m++; if (m > 12) { m = 1; y++; } } return out; }

/* ---------- 내려받기 (CSV, 엑셀에서 한글이 깨지지 않게 BOM) ---------- */
function downloadCSV(name, header, rows) {
  const cell = v => { const s = String(v ?? ''); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const txt = '﻿' + [header, ...rows].map(r => r.map(cell).join(',')).join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([txt], { type: 'text/csv;charset=utf-8' }));
  a.download = name.replace(/[^\w가-힣.\- ]/g, '_') + '.csv';
  document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
}
const DL = {};
const dlBtn = (key, label = 'CSV 내려받기') => `<button class="btn dlb" data-dl="${key}" type="button">${ICON.down}${esc(label)}</button>`;
document.addEventListener('click', e => { const b = e.target.closest('[data-dl]'); if (b && DL[b.dataset.dl]) { e.preventDefault(); DL[b.dataset.dl](); } });

/* ---------- 동적 차트 ---------- */
// 선 그래프: 그려지듯 나타나고, 손가락·마우스를 올리면 세로선과 값이 따라온다
function lineChart(id, labels, series, opt = {}) {
  const el = document.getElementById(id);
  if (!el) return;
  const Wd = Math.max(300, Math.min(900, el.clientWidth || 640)), H = opt.h || 220, L = 40, R = 12, T = 14, B = 26;
  // opt.min: 세로축 바닥 (값이 한쪽에 몰린 비율 그래프), opt.max: 세로축 천장 (예: 100%)
  const lo = opt.min || 0, top = opt.max != null ? opt.max : Math.max(lo + 1, ...series.flatMap(s => s.values));
  const max = top + (top - lo) * .08;
  const x = i => L + (labels.length < 2 ? 0 : i * (Wd - L - R) / (labels.length - 1));
  const y = v => T + (H - T - B) * (1 - (Math.max(lo, v) - lo) / (max - lo));
  const path = vs => vs.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join('');
  const ticks = [0, .25, .5, .75, 1].map(f => Math.round(lo + (top - lo) * f));
  const step = Math.max(1, Math.ceil(labels.length / Math.max(3, Math.floor(Wd / 80))));
  const gid = 'g' + Math.random().toString(36).slice(2, 7);
  const peak = series.map(s => { const m = Math.max(...s.values); return `${s.name} 가장 많은 달 ${opt.fmtX ? opt.fmtX(labels[s.values.indexOf(m)], true) : labels[s.values.indexOf(m)]} ${fmt(m)}`; }).join(', ');
  el.innerHTML = `<div class="chart wait"><svg viewBox="0 0 ${Wd} ${H}" class="lc" tabindex="0" role="img" aria-label="${esc((opt.label || '선 그래프') + '. ' + peak + '. 좌우 화살표로 달마다 값을 들을 수 있습니다.')}">
    <defs>${series.map((s, k) => `<linearGradient id="${gid}${k}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${s.color}" stop-opacity=".35"/><stop offset="1" stop-color="${s.color}" stop-opacity="0"/></linearGradient>`).join('')}</defs>
    ${ticks.map(t => `<line x1="${L}" x2="${Wd - R}" y1="${y(t)}" y2="${y(t)}" class="grid"/><text x="${L - 6}" y="${y(t) + 4}" text-anchor="end">${fmt(t)}</text>`).join('')}
    ${labels.map((l, i) => (i % step === 0 && labels.length - 1 - i >= step / 2) || i === labels.length - 1 ? `<text x="${x(i)}" y="${H - 6}" text-anchor="middle">${esc(opt.fmtX ? opt.fmtX(l) : l)}</text>` : '').join('')}
    ${series.map((s, k) => `${s.area !== false ? `<path class="area" d="${path(s.values)}L${x(s.values.length - 1)},${y(lo)}L${x(0)},${y(lo)}Z" fill="url(#${gid}${k})"/>` : ''}
      <path class="ln" d="${path(s.values)}" stroke="${s.color}" pathLength="1" style="animation-delay:${k * 150}ms"/>`).join('')}
    <line class="cross" y1="${T}" y2="${H - B}" x1="0" x2="0" style="opacity:0"/>
    ${series.map((s, k) => `<circle class="dot" r="4" fill="${s.color}" cx="0" cy="0" data-k="${k}" style="opacity:0"/>`).join('')}
    <rect x="${L}" y="0" width="${Wd - L - R}" height="${H}" fill="transparent" class="hit"/></svg>
    <div class="tip"></div></div>
    <div class="legend">${series.map(s => `<span><i style="background:${s.color}"></i>${esc(s.name)}</span>`).join('')}</div>`;
  const svg = el.querySelector('svg'), tip = el.querySelector('.tip'), cross = el.querySelector('.cross'), dots = el.querySelectorAll('.dot');
  const move = ev => {
    const r = svg.getBoundingClientRect();
    const px = (ev.clientX - r.left) / r.width * Wd;
    const i = Math.max(0, Math.min(labels.length - 1, Math.round((px - L) / ((Wd - L - R) / Math.max(1, labels.length - 1)))));
    cross.setAttribute('x1', x(i)); cross.setAttribute('x2', x(i)); cross.style.opacity = 1;
    dots.forEach(d => { const s = series[d.dataset.k]; d.setAttribute('cx', x(i)); d.setAttribute('cy', y(s.values[i])); d.style.opacity = 1; });
    tip.innerHTML = `<b>${esc(opt.fmtX ? opt.fmtX(labels[i], true) : labels[i])}</b>` + series.map(s => `<span><i style="background:${s.color}"></i>${esc(s.name)} ${fmt(s.values[i])}</span>`).join('');
    tip.style.opacity = 1;
    tip.style.left = Math.min(r.width - 150, Math.max(0, x(i) / Wd * r.width + 10)) + 'px';
  };
  let ki = labels.length - 1;
  const at = i => { const r = svg.getBoundingClientRect(); move({ clientX: r.left + x(i) / Wd * r.width }); tip.setAttribute('aria-live', 'polite'); };
  svg.addEventListener('keydown', e => { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); ki = Math.max(0, Math.min(labels.length - 1, ki + (e.key === 'ArrowLeft' ? -1 : 1))); at(ki); } });
  svg.addEventListener('focus', () => at(ki));
  svg.addEventListener('blur', () => svg.dispatchEvent(new Event('pointerleave')));
  onSeen(el.querySelector('.chart'), c => c.classList.remove('wait'));
  svg.addEventListener('pointermove', move);
  svg.addEventListener('pointerdown', move);
  svg.addEventListener('pointerleave', () => { tip.style.opacity = 0; cross.style.opacity = 0; dots.forEach(d => { d.style.opacity = 0; }); });
  if (opt.onPick) svg.addEventListener('click', ev => { const r = svg.getBoundingClientRect(); const i = Math.round(((ev.clientX - r.left) / r.width * Wd - L) / ((Wd - L - R) / Math.max(1, labels.length - 1))); opt.onPick(labels[Math.max(0, Math.min(labels.length - 1, i))]); });
  // 화면 폭·회전이 바뀌면 차트의 viewBox와 눈금 밀도를 다시 계산한다.
  el.__lineChartSpec = { labels, series, opt };
  if ('ResizeObserver' in window && !el.__lineChartRO) {
    el.__lineChartWidth = Wd;
    el.__lineChartRO = new ResizeObserver(entries => {
      if (!el.isConnected) return;
      const width = Math.max(300, Math.min(900, Math.round(entries[0].contentRect.width || 640)));
      if (Math.abs(width - (el.__lineChartWidth || 0)) < 28) return;
      el.__lineChartWidth = width;
      const spec = el.__lineChartSpec;
      if (spec) requestAnimationFrame(() => lineChart(id, spec.labels, spec.series, spec.opt));
    });
    el.__lineChartRO.observe(el);
  } else if (el.__lineChartRO) {
    el.__lineChartWidth = Wd;
  }
}
// 점 그래프: 표결 하나가 점 하나. 누르면 법안으로
function scatter(id, pts, opt = {}) {
  const el = document.getElementById(id);
  if (!el || !pts.length) return;
  const Wd = Math.max(300, Math.min(900, el.clientWidth || 640)), H = opt.h || 260, L = 40, R = 10, T = 10, B = 24;
  const xs = pts.map(p => p.x), x0 = Math.min(...xs), x1 = Math.max(...xs) || 1;
  const x = v => L + (Wd - L - R) * (v - x0) / Math.max(1, x1 - x0);
  // 점 대부분이 위쪽에 몰리므로 바닥을 자료의 최솟값 가까이로 올린다 (안내 문구는 부르는 쪽에서)
  const lo = opt.min != null ? opt.min : Math.max(0, Math.floor((Math.min(...pts.map(p => p.y)) - .05) * 10) / 10);
  const y = v => T + (H - T - B) * (1 - (Math.max(lo, v) - lo) / (1 - lo));
  const mlabels = months(new Date(x0).toISOString().slice(0, 7), new Date(x1).toISOString().slice(0, 7));
  const st = Math.max(1, Math.ceil(mlabels.length / Math.max(3, Math.floor(Wd / 90))));
  el.innerHTML = `<div class="chart"><svg viewBox="0 0 ${Wd} ${H}" class="sc" role="img" aria-label="${esc(opt.label || `점 ${pts.length}개`)} (각 점은 마우스로 누를 수 있고, 같은 내용은 아래 목록에도 있습니다)">
    ${[...new Set([lo, .5, .67, 1])].filter(f => f >= lo).map(f => `<line x1="${L}" x2="${Wd - R}" y1="${y(f)}" y2="${y(f)}" class="grid${f === .5 ? ' mid' : ''}"/><text x="${L - 6}" y="${y(f) + 4}" text-anchor="end">${Math.round(f * 100)}%</text>`).join('')}
    ${mlabels.map((m, i) => i % st ? '' : `<text x="${x(Date.parse(m + '-01'))}" y="${H - 6}" text-anchor="middle">${m.slice(2).replace('-', '.')}</text>`).join('')}
    ${pts.map((p, i) => `<a href="${p.h}" tabindex="-1" aria-hidden="true"><circle cx="${x(p.x).toFixed(1)}" cy="${y(p.y).toFixed(1)}" r="${p.r || 3.2}" fill="${p.c}" style="animation-delay:${Math.min(1200, i * 1.2)}ms"><title>${esc(p.t)}</title></circle></a>`).join('')}
  </svg></div>`;
}
// 막대 경주: 달이 바뀔 때마다 순위가 미끄러지듯 바뀐다
function barRace(id, frames, opt = {}) {
  const el = document.getElementById(id);
  if (!el || !frames.length) return;
  const N = opt.top || 10, rowH = matchMedia('(pointer: coarse)').matches ? 38 : 30;
  el.innerHTML = `<div class="race-head"><button class="btn go" type="button" data-a="play">${ICON.play}재생</button><input type="range" min="0" max="${frames.length - 1}" value="${frames.length - 1}" class="race-rng" aria-label="기간 선택"><b class="race-lbl num" aria-live="polite"></b></div>
    <div class="race" style="height:${N * rowH}px"></div>`;
  const box = el.querySelector('.race'), rng = el.querySelector('.race-rng'), lbl = el.querySelector('.race-lbl'), btn = el.querySelector('[data-a]');
  const rows = new Map();
  const show = fi => {
    const f = frames[fi];
    lbl.textContent = f.label;
    const top = f.items.slice().sort((a, b) => b.v - a.v).slice(0, N);
    const mx = Math.max(1, top[0]?.v || 1);
    const keep = new Set(top.map(t => t.k));
    rows.forEach((r, k) => { if (!keep.has(k)) { r.style.opacity = 0; r.style.transform = `translateY(${N * rowH}px)`; } });
    top.forEach((t, i) => {
      let r = rows.get(t.k);
      if (!r) {
        r = document.createElement('a');
        r.className = 'race-row'; r.href = t.h || '#';
        r.innerHTML = `<span class="rn"></span><span class="rb"><i style="background:${t.c}"></i></span><b class="rv num"></b>`;
        r.style.transform = `translateY(${N * rowH}px)`;
        box.appendChild(r); rows.set(t.k, r);
        r.getBoundingClientRect();
      }
      r.style.opacity = 1;
      r.style.transform = `translateY(${i * rowH}px)`;
      r.querySelector('.rn').textContent = t.name;
      r.querySelector('i').style.transform = `scaleX(${(t.v / mx).toFixed(4)})`;
      r.querySelector('.rv').textContent = fmt(t.v);
    });
  };
  let timer = null;
  const stop = () => { clearInterval(timer); timer = null; btn.innerHTML = ICON.play + '재생'; btn.setAttribute('aria-pressed', 'false'); };
  btn.onclick = () => {
    if (timer) return stop();
    let i = +rng.value >= frames.length - 1 ? 0 : +rng.value;
    btn.innerHTML = ICON.pause + '멈춤'; btn.setAttribute('aria-pressed', 'true');
    timer = setInterval(() => { rng.value = i; show(i); if (++i >= frames.length) stop(); }, opt.ms || 450);
  };
  rng.oninput = () => { stop(); show(+rng.value); };
  show(frames.length - 1);
  if (opt.autoplay && !REDUCE) setTimeout(() => btn.click(), 600);
}
// 순위 띠: 299명 모두를 점으로 깔고, 이 의원이 어디쯤인지 보여 준다
function rankStrip(values, me, opt = {}) {
  const Wd = Math.round(Math.min(560, Math.max(300, innerWidth - 64))), H = 58, L = 8, R = 8;
  const lo = opt.min ?? Math.min(...values), hi = opt.max ?? Math.max(...values);
  const x = v => L + (Wd - L - R) * ((v - lo) / Math.max(1e-9, hi - lo));
  const sorted = values.slice().sort((a, b) => a - b);
  const med = sorted[Math.floor(sorted.length / 2)];
  const rank = values.filter(v => opt.desc === false ? v < me : v > me).length + 1;
  const f = opt.fmt || (v => (v * 100).toFixed(1) + '%');
  const dots = values.map((v, i) => `<circle cx="${x(v).toFixed(1)}" cy="${(22 + ((i * 37) % 17) - 8).toFixed(1)}" r="2.2"/>`).join('');
  const mx = x(me);
  return `<div class="strip"><div class="strip-h"><span>${opt.gl ? g(opt.gl, opt.label) : esc(opt.label || '')}</span><b class="num" style="color:${opt.color || 'var(--accent)'}">${f(me)}</b><small class="sub">${fmt(values.length)}명 중 ${fmt(rank)}위, 중앙값 ${f(med)}</small></div>
    <svg viewBox="0 0 ${Wd} ${H}"><line x1="${L}" x2="${Wd - R}" y1="22" y2="22" class="axis"/><g class="crowd">${dots}</g>
      <line x1="${x(med)}" x2="${x(med)}" y1="8" y2="36" class="med"/>
      <g data-x="${Math.round(mx)}"><line x1="${mx}" x2="${mx}" y1="4" y2="40" stroke="${opt.color || 'var(--accent)'}" stroke-width="2"/><circle cx="${mx}" cy="22" r="7" fill="${opt.color || 'var(--accent)'}" stroke="var(--bg)" stroke-width="2.5"/></g>
      <text x="${L}" y="${H - 4}">${esc(f(lo))}</text><text x="${Wd - R}" y="${H - 4}" text-anchor="end">${esc(f(hi))}</text></svg></div>`;
}
const ICON = {
  play: '<svg class="ic" width="15" height="15" viewBox="0 0 24 24"><path d="M7 5v14l12-7z" fill="currentColor"/></svg>',
  pause: '<svg class="ic" width="15" height="15" viewBox="0 0 24 24"><path d="M7 5h4v14H7zM13 5h4v14h-4z" fill="currentColor"/></svg>',
  down: '<svg class="ic" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v11M7 10l5 5 5-5M5 20h14"/></svg>',
};
/* ---------- 움직임: 막대 늘이기, 숫자 세기 ---------- */
function animateIn(root) {
  root.querySelectorAll('.seg button, .chips button:not([data-g])').forEach(b => b.setAttribute('aria-pressed', String(b.classList.contains('on'))));
  root.querySelectorAll('.chips a').forEach(a => a.classList.contains('on') ? a.setAttribute('aria-current', 'true') : a.removeAttribute('aria-current'));
  root.querySelectorAll('.tbl').forEach(t => t.classList.toggle('scroll', t.scrollWidth > t.clientWidth + 4));
  // 막대는 처음부터 제 길이로 두고, 왼쪽에서부터 드러나게만 한다 (레이아웃 속성은 움직이지 않음)
  root.querySelectorAll('[data-w]:not([data-done])').forEach(el => {
    el.dataset.done = '1';
    el.style.width = el.dataset.w + '%';
    if (!REDUCE && el.animate) el.animate([{ clipPath: 'inset(0 100% 0 0)' }, { clipPath: 'inset(0 0 0 0)' }], { duration: 520, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' });
  });
  root.querySelectorAll('[data-x]:not([data-done])').forEach(el => {
    el.dataset.done = '1';
    if (!REDUCE && el.animate) el.animate([{ transform: `translateX(${-el.dataset.x}px)`, opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 700, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' });
  });
  root.querySelectorAll('[data-count]:not([data-done])').forEach(el => {
    el.dataset.done = '1';
    const to = Number(el.dataset.count) || 0;
    if (REDUCE) { el.textContent = fmt(to); return; }
    const t0 = performance.now();
    const tick = t => { const p = Math.min(1, (t - t0) / 700); el.textContent = fmt(Math.round(to * (1 - Math.pow(1 - p, 3)))); if (p < 1) requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  });
}
new MutationObserver(() => animateIn(app)).observe(app, { childList: true, subtree: true });
const fill = (id, html) => { const el = document.getElementById(id); if (el) el.innerHTML = html; };
let RID = 0;
const store = { get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { } } };
const remember = (h, n) => { const r = store.get('recent', []).filter(x => x.h !== h); r.unshift({ h, n }); store.set('recent', r.slice(0, 6)); };
// 화면마다 하나씩: 사용자가 다른 화면으로 옮기면 이 화면의 늦은 응답은 그리지 않는다
const guardFill = () => { const r = RID; return (id, html) => { if (r === RID) fill(id, html); }; };

/* ---------- 투표 지도: 표결 행렬을 두 축으로 줄인다 (주성분 분석, 거듭제곱법) ---------- */
let VMAP = null;

/* ================= G2 (AntV) 인터랙티브 차트 =================
   필요한 화면에서만 vendor/g2.min.js(약 330KB gzip)를 불러온다. 화면을 옮기면 차트를 정리한다.
   색은 뜻을 따른다: 정당=정당색, 결과=가결 초록·반영 보라·폐기 빨강·계류 회색, 크기=한 가지 색의 진하기. */
let G2P = null;
const G2LIVE = new Set();
function loadG2() {
  if (window.G2) return Promise.resolve(window.G2);
  return G2P || (G2P = new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = 'vendor/g2.min.js?v=5.4.9'; s.async = true;
    s.onload = () => res(window.G2);
    s.onerror = () => { G2P = null; rej(new Error('G2 load failed')); };
    document.head.appendChild(s);
  }));
}
function g2Clear() { G2LIVE.forEach(c => { try { c.destroy(); } catch (e) { } }); G2LIVE.clear(); }
const G2FONT = '"Pretendard Variable", Pretendard, system-ui, sans-serif';
// 테마 객체의 일부를 덮어쓰면 그 갈래 전체가 바뀌므로(축 글자 방향·범례 간격이 사라짐) 이름만 쓴다
const G2THEME = 'classicDark';
const RES_GROUPS = ['가결', '대안·수정 반영', '폐기·철회·부결', '계류'];
const RES_COLORS = ['#28cc95', '#b56cf0', '#ff6b5b', '#5a6880'];
const resGroup = r => !r ? '계류' : /가결/.test(r) ? '가결' : /대안반영|수정안반영/.test(r) ? '대안·수정 반영' : '폐기·철회·부결';
const ymLabel = m => `${m.slice(2, 4)}.${m.slice(5)}`;
async function g2(id, spec, h = 300) {
  const el = typeof id === 'string' ? document.getElementById(id) : id;
  if (!el) return null;
  let G2;
  try { G2 = await loadG2(); } catch (e) { el.innerHTML = '<p class="sub">차트 도구를 불러오지 못했습니다. 새로고침해 주세요.</p>'; return null; }
  if (!el.isConnected) return null;
  el.innerHTML = ''; el.classList.add('g2');
  const chart = new G2.Chart({ container: el, autoFit: true, height: h });
  chart.options({ theme: G2THEME, ...spec });
  G2LIVE.add(chart);
  try { await chart.render(); } catch (e) { console.error(e); el.innerHTML = '<p class="sub">차트를 그리지 못했습니다.</p>'; return null; }
  return chart;
}
const g2go = (chart, toHash) => chart && chart.on('element:click', e => { const d = e?.data?.data; const h = d && toHash(d); if (h) location.hash = h; });

/* ① 법안 흐름 산키: 발의 주체 → 소관 위원회 → 결과 */
function g2BillSankey(id, B) {
  const cnt = {}; B.rows.forEach(r => { if (r.cm) cnt[r.cm] = (cnt[r.cm] || 0) + 1; });
  const top = new Set(Object.entries(cnt).sort((a, b) => b[1] - a[1]).slice(0, 8).map(x => x[0]));
  const cmOf = r => !r.cm ? '위원회 미정' : top.has(r.cm) ? shortCmit(r.cm) : '그 밖 위원회';
  const L = new Map(), add = (s, t) => { const k = s + '\u0001' + t; L.set(k, (L.get(k) || 0) + 1); };
  B.rows.forEach(r => { const c = cmOf(r); add(r.kind + ' 발의', c); add(c, resGroup(r.res)); });
  const links = [...L].map(([k, value]) => { const [source, target] = k.split('\u0001'); return { source, target, value }; });
  const color = n => { const i = RES_GROUPS.indexOf(n); if (i >= 0) return RES_COLORS[i]; if (/발의$/.test(n)) return { '의원 발의': '#28cc95', '정부 발의': '#4c8dff', '위원장 발의': '#d8c28e' }[n] || '#8a909c'; return '#8a909c'; };
  return g2(id, {
    type: 'sankey', data: links,
    layout: { nodeAlign: 'justify', nodePadding: .025, nodeWidth: .018 },
    style: { nodeFill: d => color(d.key), nodeStroke: 'transparent', linkFill: d => color(d.target.key), linkFillOpacity: .32, labelFill: '#e8ecf2', labelFontSize: 11, labelFontFamily: G2FONT },
    tooltip: { nodeItems: [d => ({ name: '법안', value: fmt(d.value) + '건' })], linkItems: [d => ({ name: `${d.source.key} → ${d.target.key}`, value: fmt(d.value) + '건' })] },
    state: { active: { linkFillOpacity: .75 }, inactive: { linkFillOpacity: .12 } },
    interaction: { elementHighlight: true },
  }, innerWidth < 720 ? 420 : 380);
}

/* ② 처리까지 걸린 날 (위원회별 박스플롯) */
function g2ProcBox(id, B) {
  const d0 = s => Date.parse(s);
  const rows = B.rows.filter(r => r.pdt && r.cm).map(r => ({ cm: shortCmit(r.cm), days: Math.max(0, Math.round((d0(r.pdt) - d0(r.dt)) / 864e5)) }));
  const by = {}; rows.forEach(r => (by[r.cm] = by[r.cm] || []).push(r.days));
  const med = a => { const s = a.slice().sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
  const keep = Object.entries(by).filter(([, a]) => a.length >= 30).sort((a, b) => med(a[1]) - med(b[1])).map(x => x[0]).slice(0, 12);
  const data = rows.filter(r => keep.includes(r.cm));
  return g2(id, {
    type: 'boxplot', data,
    encode: { x: 'cm', y: 'days' },
    scale: { x: { domain: keep, paddingInner: .45 } },
    coordinate: { transform: [{ type: 'transpose' }] },
    axis: { x: { title: false }, y: { title: '발의에서 처리까지 걸린 날', labelFormatter: v => v + '일' } },
    style: { boxFill: '#28cc95', boxFillOpacity: .28, boxStroke: '#28cc95', pointFill: '#28cc95', pointFillOpacity: .35, pointR: 1.6, pointStroke: 'transparent' },
    tooltip: { items: [{ channel: 'y', name: '아래 사분위', valueFormatter: v => v + '일' }] },
  }, Math.max(300, keep.length * 34 + 60));
}

/* ③ 위원회 × 달 히트맵: 법안이 언제 어느 위원회에 몰렸나 */
function g2CmitHeat(id, B) {
  const labels = months('2024-06', ym(todayKST()));
  const cnt = {}; B.rows.forEach(r => { if (r.cm) cnt[r.cm] = (cnt[r.cm] || 0) + 1; });
  const top = Object.entries(cnt).sort((a, b) => b[1] - a[1]).slice(0, 12).map(x => x[0]);
  const m = {}; B.rows.forEach(r => { if (!top.includes(r.cm)) return; const k = r.cm + '|' + ym(r.dt); m[k] = (m[k] || 0) + 1; });
  const data = []; top.forEach(c => labels.forEach(l => data.push({ cm: shortCmit(c), m: l, n: m[c + '|' + l] || 0, full: c })));
  const mx = Math.max(1, ...data.map(d => d.n));
  // 0건은 바탕에 가까운 색, 많을수록 민트 → 밝은 민트 (제곱근으로 펼침)
  const heatC = n => { if (!n) return '#141b23'; const t = Math.sqrt(n / mx); const a = [20, 60, 48], b = [40, 204, 149], c = [214, 255, 240]; const mix = (p, q, u) => p.map((v, i) => Math.round(v + (q[i] - v) * u)); const k = t < .7 ? mix(a, b, t / .7) : mix(b, c, (t - .7) / .3); return `rgb(${k.join(',')})`; };
  const el = document.getElementById(id); if (el) el.insertAdjacentHTML('afterend', `<div class="heat-key"><span>적음</span><i style="background:linear-gradient(90deg,#141b23,rgb(20,60,48),#28cc95,#d6fff0)"></i><span>많음 (한 달 최대 ${fmt(mx)}건)</span></div>`);
  const ch = g2(id, {
    type: 'cell', data,
    encode: { x: 'm', y: 'cm', color: 'n' },
    scale: { y: { domain: top.map(shortCmit) } },
    legend: false,
    style: { inset: .6, radius: 2, fill: d => heatC(d.n) },
    axis: { x: { title: false, labelFormatter: ymLabel, labelAutoHide: true, labelAutoRotate: false }, y: { title: false } },
    tooltip: { title: d => `${d.full} · ${d.m.slice(0, 4)}년 ${+d.m.slice(5)}월`, items: [{ channel: 'color', name: '발의', valueFormatter: v => fmt(v) + '건' }] },
    interaction: { elementHighlight: { background: true } },
  }, top.length * 26 + 90);
  ch.then(c => g2go(c, d => `#/bills?c=${E(d.full)}`));
  return ch;
}

/* ④ 의안 흐름: 발의 주체별 누적 영역 + 처리 선, 아래 막대로 기간을 끌어 확대 */
function g2BillTrend(id, B) {
  const labels = months('2024-05', ym(todayKST()));
  const K = ['의원', '정부', '위원장'];
  const c = {}, p = {};
  B.rows.forEach(r => { const k = ym(r.dt); if (k) { const o = c[k] = c[k] || {}; o[r.kind] = (o[r.kind] || 0) + 1; } const q = ym(r.pdt); if (q) p[q] = (p[q] || 0) + 1; });
  const area = []; labels.forEach(l => K.forEach(k => area.push({ m: l, s: k + ' 발의', n: (c[l] || {})[k] || 0 })));
  const line = labels.map(l => ({ m: l, s: '처리', n: p[l] || 0 }));
  return g2(id, {
    type: 'view',
    scale: { color: { domain: ['의원 발의', '정부 발의', '위원장 발의', '처리'], range: ['#28cc95', '#4c8dff', '#d8c28e', '#ff8a3d'] } },
    axis: { x: { title: false, labelFormatter: ymLabel, labelAutoHide: true, labelAutoRotate: false }, y: { title: false } },
    slider: { x: { labelFormatter: ymLabel, values: [Math.max(0, 1 - 12 / labels.length), 1] } },
    interaction: { tooltip: { shared: true } },
    children: [
      { type: 'area', data: area, encode: { x: 'm', y: 'n', color: 's' }, transform: [{ type: 'stackY' }], style: { fillOpacity: .5 }, tooltip: { title: d => `${d.m.slice(0, 4)}년 ${+d.m.slice(5)}월`, items: [{ channel: 'y', valueFormatter: v => fmt(v) + '건' }] } },
      { type: 'line', data: line, encode: { x: 'm', y: 'n', color: 's' }, style: { lineWidth: 2 }, tooltip: { items: [{ channel: 'y', valueFormatter: v => fmt(v) + '건' }] } },
    ],
  }, 300);
}

/* ⑤ 표결 점 그래프: 범례로 결과를 켜고 끄고, 아래 막대로 기간 확대, 누르면 법안으로 */
function g2VoteScatter(id, all, resColor) {
  const grp = r => /가결/.test(r) ? '가결' : /부결|폐기/.test(r) ? '부결·폐기' : '그 밖';
  const data = all.map(b => { const t = Math.max(1, b.y + b.n + b.a); return { d: new Date(b.dt), r: b.y / t, g: grp(b.res), nm: b.nm, id: b.id, y: b.y, n: b.n, a: b.a, split: b.n + b.a >= 30 ? '이견 있음' : '거의 만장일치' }; });
  const lo = Math.max(0, Math.floor((Math.min(...data.map(x => x.r)) - .05) * 10) / 10);
  const ch = g2(id, {
    type: 'point', data,
    encode: { x: 'd', y: 'r', color: 'g', size: 'split', shape: 'point' },
    scale: { y: { domain: [lo, 1], nice: false }, x: { type: 'time' }, color: { domain: ['가결', '부결·폐기', '그 밖'], range: ['#28cc95', '#ff6b5b', '#facc15'] }, size: { domain: ['거의 만장일치', '이견 있음'], range: [2.6, 5] } },
    axis: { x: { title: false, labelAutoHide: true, labelAutoRotate: false, labelFormatter: v => { const d = new Date(v); return `${String(d.getFullYear()).slice(2)}.${String(d.getMonth() + 1).padStart(2, '0')}`; } }, y: { title: false, labelFormatter: v => Math.round(v * 100) + '%' } },
    legend: { size: false, color: { position: 'top' } },
    slider: { x: { labelFormatter: v => new Date(v).toISOString().slice(0, 10) } },
    style: { fillOpacity: .8, lineWidth: 0 },
    tooltip: { title: 'nm', items: [{ name: '찬성', field: 'y', valueFormatter: v => fmt(v) + '명' }, { name: '반대', field: 'n', valueFormatter: v => fmt(v) + '명' }, { name: '기권', field: 'a', valueFormatter: v => fmt(v) + '명' }, { name: '처리일', field: 'd', valueFormatter: v => new Date(v).toISOString().slice(0, 10) }] },
    state: { active: { lineWidth: 2, stroke: '#fff' } },
    interaction: { elementHighlight: true },
  }, innerWidth < 720 ? 320 : 360);
  ch.then(c => g2go(c, d => `#/bill/${E(d.id)}`));
  return ch;
}

/* ⑥ 갈린 표결에서 정당끼리 같은 편이 된 횟수 (코드 다이어그램) */
function g2PartyChord(id, V) {
  const P = {}; V.mem.forEach(m => P[m.p] = (P[m.p] || 0) + 1);
  const parties = Object.keys(P).filter(p => P[p] >= 3 && p !== '무소속').sort((a, b) => P[b] - P[a]).slice(0, 6);
  const L = {}; let contested = 0;
  for (const b of V.bills) {
    const ln = parties.map(p => b.line[p]).filter(Boolean);
    if (new Set(ln).size < 2) continue; // 모두 같은 선택이면 갈린 표결이 아니다
    contested++;
    for (let i = 0; i < parties.length; i++) for (let j = i + 1; j < parties.length; j++) {
      const a = b.line[parties[i]], c = b.line[parties[j]];
      if (a && a === c) { const k = parties[i] + '|' + parties[j]; L[k] = (L[k] || 0) + 1; }
    }
  }
  const keyOf = p => `${p} ${P[p]}명`;
  const links = Object.entries(L).map(([k, value]) => { const [a, b] = k.split('|'); return { source: keyOf(a), target: keyOf(b), value }; });
  if (!links.length) return Promise.resolve(null);
  const ch = g2(id, {
    type: 'chord', data: links, padding: innerWidth < 720 ? 44 : 56,
    layout: { nodeWidthRatio: .05, nodePaddingRatio: .04 },
    style: { nodeFill: d => pc(d.key.replace(/ \d+명$/, '')), nodeStroke: 'transparent', linkFill: d => pc(d.source.key.replace(/ \d+명$/, '')), linkFillOpacity: .45, labelFill: '#e8ecf2', labelFontSize: 12, labelFontFamily: G2FONT },
    tooltip: { nodeItems: [d => ({ name: '같은 편이 된 횟수(합)', value: fmt(d.value) })], linkItems: [d => ({ name: `${d.source.key} · ${d.target.key}`, value: `${fmt(d.value)}번 같은 선택 (${Math.round(d.value / contested * 100)}%)` })] },
    state: { active: { linkFillOpacity: .85 }, inactive: { linkFillOpacity: .08 } },
    interaction: { elementHighlight: true },
  }, innerWidth < 720 ? 360 : 420);
  return ch.then(c => (c && (c.__contested = contested), c));
}

/* ⑦ 의원 레이더: 299명 가운데 위치(백분위) — 이 의원 vs 같은 정당 평균 */
function g2MemberRadar(id, m, rows) {
  // rows: [{item, me, party}] 0~100
  const data = rows.flatMap(r => [{ item: r.item, who: m.HG_NM, v: r.me, raw: r.raw }, { item: r.item, who: m.POLY_NM + ' 평균', v: r.party, raw: r.praw }]);
  return g2(id, {
    type: 'view', data,
    coordinate: { type: 'polar' },
    scale: { x: { padding: .5, align: 0 }, y: { domain: [0, 100], tickCount: 4 }, color: { domain: [m.HG_NM, m.POLY_NM + ' 평균'], range: [pc(m.POLY_NM), '#8a909c'] } },
    axis: { x: { title: false, grid: true, gridLineDash: [0, 0], gridStrokeOpacity: .18, labelFontSize: 12, labelOpacity: .85 }, y: { title: false, zIndex: 1, gridLineDash: [0, 0], gridStrokeOpacity: .12, label: false } },
    legend: { color: { position: 'top' } },
    interaction: { tooltip: { crosshairsLineDash: [4, 4] } },
    children: [
      { type: 'area', encode: { x: 'item', y: 'v', color: 'who' }, style: { fillOpacity: .22 } },
      { type: 'line', encode: { x: 'item', y: 'v', color: 'who' }, style: { lineWidth: 2 }, tooltip: { items: [{ channel: 'y', valueFormatter: v => `상위 ${Math.max(1, 100 - Math.round(v))}%` }] } },
      { type: 'point', encode: { x: 'item', y: 'v', color: 'who', shape: 'point' }, style: { r: 3 }, tooltip: false },
    ],
  }, innerWidth < 720 ? 300 : 320);
}

/* ⑧ 투표 지도: 범례로 정당 켜고 끄기, 끌어서 확대(두 번 누르면 원래대로), 이름 찾기 */
function g2VoteMap(id, vm, ms, q = '') {
  const by = Object.fromEntries(ms.map(m => [m.MONA_CD, m]));
  const data = vm.pts.map(p => { const mm = by[p.m.c]; const party = mm?.POLY_NM || p.m.p; return { x: p.x, y: p.y, n: p.m.n, p: party, c: p.m.c, at: p.s ? Math.round(p.s.attend * 100) : null }; });
  const parties = [...new Set(data.map(d => d.p))].sort((a, b) => data.filter(d => d.p === b).length - data.filter(d => d.p === a).length);
  const hit = d => !q || d.n.includes(q);
  const ch = g2(id, {
    type: 'point', data,
    encode: { x: 'x', y: 'y', color: 'p', shape: 'point' },
    scale: { color: { domain: parties, range: parties.map(pc) }, x: { nice: true }, y: { nice: true } },
    axis: { x: { title: '← 한쪽으로 투표 · 다른 쪽으로 투표 →', label: false, tick: false }, y: { title: false, label: false, tick: false } },
    legend: { color: { position: 'top' } },
    style: { r: d => q && hit(d) ? 8 : 4.6, fillOpacity: d => hit(d) ? .9 : .12, lineWidth: d => q && hit(d) ? 2 : 0, stroke: '#fff' },
    tooltip: { title: 'n', items: [{ name: '정당', field: 'p' }, { name: '출석률', field: 'at', valueFormatter: v => v == null ? '-' : v + '%' }] },
    interaction: matchMedia('(pointer: fine)').matches ? { brushFilter: true } : {},
  }, innerWidth < 720 ? 360 : 460);
  ch.then(c => g2go(c, d => `#/member/${E(d.c)}`));
  return ch;
}

/* ⑨ 정책자료: 자료 종류 → 분야, 누르면 그 안으로 */
function g2PolicyPartition(id, D) {
  const tree = {};
  D.rows.forEach(r => { const k = r.kind, c = r.cat || '기타'; (tree[k] = tree[k] || {})[c] = (tree[k][c] || 0) + 1; });
  // 종류는 많아도 색은 4개까지만 고정한다. 나머지는 '기타 자료' 한 덩이로 묶어 색이 반복되지 않게 한다.
  const KIND_COLORS = ['#28cc95', '#4c8dff', '#b56cf0', '#e0a84e'], OTHER = '기타 자료', OTHER_COLOR = '#7d8796';
  const all = Object.entries(tree).map(([k, cs]) => ({ name: k, value: Object.values(cs).reduce((a, b) => a + b, 0), cs })).sort((a, b) => b.value - a.value);
  const top = all.slice(0, KIND_COLORS.length), rest = all.slice(KIND_COLORS.length);
  const toKid = (name, cs) => ({ name, value: Object.values(cs).reduce((a, b) => a + b, 0), children: Object.entries(cs).sort((a, b) => b[1] - a[1]).map(([c, v]) => ({ name: c, value: v })) });
  const kids = top.map(t => toKid(t.name, t.cs));
  if (rest.length) {
    const merged = {}; rest.forEach(t => Object.entries(t.cs).forEach(([c, v]) => { merged[c] = (merged[c] || 0) + v; }));
    kids.push(toKid(OTHER, merged));
  }
  const root = [{ name: '정책자료 전체', value: kids.reduce((a, b) => a + b.value, 0), children: kids }];
  const domain = [...top.map(t => t.name), ...(rest.length ? [OTHER] : [])];
  const range = [...KIND_COLORS.slice(0, top.length), ...(rest.length ? [OTHER_COLOR] : [])];
  return g2(id, {
    type: 'partition', data: root,
    legend: false,
    // 색은 자료 종류(첫 단계)로 정하고, 그 아래 분야 칸은 같은 색을 이어 받는다
    encode: { value: 'value', name: 'name', color: d => (d.depth === 0 ? '#22303f' : d.depth >= 2 && d.path ? d.path[1] : d.name) },
    scale: { color: { domain, range } },
    axis: { x: false, y: false },
    labels: [{ text: d => `${d.name} ${fmt(d.value)}`, position: 'inside', fill: '#06121f', fontSize: 11, fontWeight: 600, fontFamily: G2FONT, transform: [{ type: 'overflowHide' }] }],
    style: { inset: .8, radius: 3, fillOpacity: .92 },
    tooltip: { title: 'name', items: [d => ({ name: '자료', value: fmt(d.value) + '건' })] },
    interaction: { drillDown: false },
  }, innerWidth < 720 ? 300 : 340).then(c => (g2go(c, d => {
    // 칸을 누르면 아래 목록을 그 종류·분야로 거른다
    const path = d.path || [], dep = d.depth;
    if (dep === 1) return `#/policy?k=${E(d.name)}`;
    if (dep === 2 && path[1]) return `#/policy?k=${E(path[1])}&cat=${E(d.name)}`;
    return '';
  }), c));
}

/* ⑩ 대표발의 경주 (G2): 달마다 막대가 자리를 바꾸며 이어진다 */
async function g2Race(id, frames, top = 10) {
  const el = document.getElementById(id); if (!el) return;
  el.innerHTML = `<div class="race-head"><button class="btn go" type="button" data-a="play">${ICON.play}재생</button><input type="range" min="0" max="${frames.length - 1}" value="${frames.length - 1}" class="race-rng" aria-label="기간 선택"><b class="race-lbl num"></b></div><div class="race-g2"></div>`;
  const box = el.querySelector('.race-g2'), rng = el.querySelector('.race-rng'), lbl = el.querySelector('.race-lbl'), btn = el.querySelector('[data-a]');
  const dataOf = i => frames[i].items.slice().sort((a, b) => b.v - a.v).slice(0, top).map(t => ({ ...t }));
  const chart = await g2(box, {
    type: 'interval', data: dataOf(frames.length - 1),
    encode: { x: 'name', y: 'v', color: 'name', key: 'k' },
    transform: [{ type: 'sortX', by: 'y', reverse: true }],
    coordinate: { transform: [{ type: 'transpose' }] },
    scale: { color: { type: 'identity' }, y: { nice: true } },
    axis: { x: { title: false, labelFontSize: 12, labelOpacity: .9 }, y: { title: false, labelFormatter: v => v + '건', labelAutoRotate: false, labelAutoHide: true } },
    legend: false,
    labels: [{ text: 'v', position: 'right', dx: 4, fill: '#e8ecf2', fontSize: 11, fontFamily: G2FONT }],
    style: { radiusTopRight: 4, radiusBottomRight: 4, fill: d => d.c },
    animate: { update: { duration: 360, type: 'morphing' }, enter: { type: 'fadeIn', duration: 300 }, exit: { type: 'fadeOut', duration: 200 } },
    tooltip: { title: 'name', items: [{ channel: 'y', name: '대표발의', valueFormatter: v => v + '건' }] },
  }, top * 30 + 40);
  if (!chart) return;
  g2go(chart, d => d.h);
  let fi = frames.length - 1, timer = null;
  const show = i => { fi = i; lbl.textContent = frames[i].label; rng.value = i; chart.changeData(dataOf(i)); };
  lbl.textContent = frames[fi].label;
  const stop = () => { clearInterval(timer); timer = null; btn.innerHTML = `${ICON.play}재생`; };
  btn.onclick = () => {
    if (timer) return stop();
    if (fi >= frames.length - 1) show(0);
    btn.innerHTML = `${ICON.pause}멈춤`;
    timer = setInterval(() => { if (!el.isConnected || fi >= frames.length - 1) return stop(); show(fi + 1); }, REDUCE ? 900 : 420);
  };
  rng.oninput = () => { stop(); show(+rng.value); };
}

async function voteMap() {
  if (VMAP) return VMAP;
  const V = await votesData();
  const ms = await members();
  const now = new Set(ms.map(m => m.MONA_CD));
  const mem = V.mem.filter(m => now.has(m.c) && V.stat[m.c]?.on - V.stat[m.c]?.['-'] >= 100);
  const B = V.bills.length, M = mem.length;
  // 찬성 +1, 반대 -1, 기권 -0.5, 불참·해당 없음 0 → 표결마다 평균을 빼서 가운데로
  const X = new Float32Array(M * B);
  V.bills.forEach((b, j) => {
    let sum = 0, n = 0;
    mem.forEach((m, i) => { const c = b.v[m.i]; const v = c === 'Y' ? 1 : c === 'N' ? -1 : c === 'A' ? -.5 : 0; X[i * B + j] = v; if (c === 'Y' || c === 'N' || c === 'A') { sum += v; n++; } });
    const mu = n ? sum / n : 0;
    mem.forEach((m, i) => { const c = b.v[m.i]; if (c === 'Y' || c === 'N' || c === 'A') X[i * B + j] -= mu; });
  });
  const comp = prev => {
    let u = new Float32Array(M).map((_, i) => Math.sin(i * 7.3 + prev.length) + 1.1);
    for (let it = 0; it < 60; it++) {
      const w = new Float32Array(B);
      for (let i = 0; i < M; i++) { const ui = u[i]; if (!ui) continue; const o = i * B; for (let j = 0; j < B; j++) w[j] += X[o + j] * ui; }
      const nu = new Float32Array(M);
      for (let i = 0; i < M; i++) { let t = 0; const o = i * B; for (let j = 0; j < B; j++) t += X[o + j] * w[j]; nu[i] = t; }
      for (const p of prev) { let d = 0; for (let i = 0; i < M; i++) d += nu[i] * p[i]; for (let i = 0; i < M; i++) nu[i] -= d * p[i]; }
      let nrm = 0; for (let i = 0; i < M; i++) nrm += nu[i] * nu[i]; nrm = Math.sqrt(nrm) || 1;
      for (let i = 0; i < M; i++) nu[i] /= nrm;
      u = nu;
    }
    return u;
  };
  const c1 = comp([]), c2 = comp([c1]);
  // 가로축 방향을 고정: 국민의힘 평균이 오른쪽
  const side = mem.reduce((a, m, i) => a + (m.p === '국민의힘' ? c1[i] : 0), 0);
  const f = side < 0 ? -1 : 1;
  VMAP = { pts: mem.map((m, i) => ({ m, x: c1[i] * f, y: c2[i], s: V.stat[m.c] })), updated: V.updated, bills: B };
  return VMAP;
}
function drawVoteMap(id, vm, ms) {
  const el = document.getElementById(id); if (!el) return;
  const Wd = Math.max(300, Math.min(900, el.clientWidth || 640)), H = Math.round(Wd * .62), P = 16;
  const xs = vm.pts.map(p => p.x), ys = vm.pts.map(p => p.y);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const X = v => P + (Wd - 2 * P) * (v - x0) / (x1 - x0 || 1), Y = v => P + (H - 2 * P) * (1 - (v - y0) / (y1 - y0 || 1));
  const by = Object.fromEntries(ms.map(m => [m.MONA_CD, m]));
  el.innerHTML = `<div class="chart"><svg viewBox="0 0 ${Wd} ${H}" class="vmap" role="img" aria-label="의원 ${vm.pts.length}명을 본회의 표결이 비슷할수록 가깝게 놓은 지도. 같은 내용은 의원 상세의 '투표가 비슷한 의원'에서도 볼 수 있습니다.">
    <line x1="${Wd / 2}" x2="${Wd / 2}" y1="${P}" y2="${H - P}" class="grid mid"/><line x1="${P}" x2="${Wd - P}" y1="${H / 2}" y2="${H / 2}" class="grid mid"/>
    ${vm.pts.map((p, i) => `<a href="#/member/${E(p.m.c)}" tabindex="-1" aria-hidden="true"><circle cx="${X(p.x).toFixed(1)}" cy="${Y(p.y).toFixed(1)}" r="5" fill="${pc(by[p.m.c]?.POLY_NM || p.m.p)}" style="animation-delay:${Math.min(900, i * 3)}ms"><title>${esc(p.m.n)} · ${esc(by[p.m.c]?.POLY_NM || p.m.p)} · 출석률 ${(p.s.attend * 100).toFixed(0)}% · 당 다수 의견 일치 ${(p.s.loyal * 100).toFixed(0)}%</title></circle></a>`).join('')}
  </svg></div>`;
}

/* ---------- 정당 결속도: 달마다 당 다수 의견과 같은 선택을 한 비율 ---------- */
function cohesion(V) {
  if (V.__coh) return V.__coh;
  return V.__coh = cohesion0(V);
}
function cohesion0(V) {
  const parties = ['더불어민주당', '국민의힘', '조국혁신당'];
  const acc = {};
  for (const b of V.bills) {
    const k = ym(b.dt);
    for (const m of V.mem) {
      if (!parties.includes(m.p)) continue;
      const c = b.v[m.i]; if (c !== 'Y' && c !== 'N' && c !== 'A') continue;
      const a = (acc[k] = acc[k] || {})[m.p] = acc[k][m.p] || [0, 0];
      a[1]++; if (b.line[m.p] === c) a[0]++;
    }
  }
  const labels = Object.keys(acc).sort();
  return { labels, series: parties.map(p => ({ name: p, color: pc(p), area: false, values: labels.map(l => acc[l][p] ? Math.round(acc[l][p][0] / acc[l][p][1] * 1000) / 10 : 0) })) };
}

/* ================= 1. 오늘 ================= */
async function billStats() {
  const { rows } = await api('BILLCNTMAIN', { ERACO: ERA, pSize: 20 });
  const t = rows.find(b => b.BIL_DIV_NM2 === '총계');
  if (!t) throw new Error('총계 없음');
  return { rcp: +t.RCP_CNT, proc: +t.PROC_CNT, rsvt: +t.RSVT_CNT };
}
/* 국회 활동 펄스: 월별 처리 법안 누적막대(처리결과별) + 월말 미처리 잔고 선 (한 차트) */
function renderHomePulse(B, official) {
  const OFF = official && Number.isFinite(official.rcp) && Number.isFinite(official.proc) ? official : null;
  const host = document.getElementById('hpulse-chart'), detail = document.getElementById('hpulse-detail');
  if (!host) return;
  const labels = months('2024-05', ym(todayKST()));
  const G = RES_GROUPS.slice(0, 3), C = RES_COLORS.slice(0, 3);
  const inc = {}, out = {}, proc = {};
  B.rows.forEach(r => {
    if (r.dt) { const m = ym(r.dt); inc[m] = (inc[m] || 0) + 1; }
    if (r.pdt) {
      const m = ym(r.pdt); out[m] = (out[m] || 0) + 1;
      if (r.res && labels.includes(m)) { const g = resGroup(r.res), o = proc[m] = proc[m] || {}; o[g] = (o[g] || 0) + 1; }
    }
  });
  let bal = 0;
  const rows = labels.map(m => {
    bal += (inc[m] || 0) - (out[m] || 0);
    const pg = G.map(g => (proc[m] || {})[g] || 0);
    return { m, added: inc[m] || 0, pg, procAll: pg.reduce((a, b) => a + b, 0), removed: out[m] || 0, balance: bal };
  });
  if (!rows.length) { host.innerHTML = '<p class="sub">집계할 법안 자료가 없습니다.</p>'; return; }
  // 국회 실시간 통계(접수·처리 총계)에 맞춘다: 월별 값은 목록 비율대로 배분하고, 합계가 공식 총계와 정확히 같아지도록 마지막 달에서 반올림 차이를 맞춘다
  const dist = (vals, target) => { const sum = vals.reduce((a, b) => a + b, 0); if (!sum || !Number.isFinite(target)) return vals; const k = target / sum; const out = vals.map(v => Math.round(v * k)); out[out.length - 1] += target - out.reduce((a, b) => a + b, 0); return out.map(v => Math.max(0, v)); };
  if (OFF && rows.length) {
    const incs = dist(rows.map(r => r.added), OFF.rcp), outs = dist(rows.map(r => r.removed), OFF.proc);
    const pgAll = rows.map(r => r.procAll), pgFit = dist(pgAll, OFF.proc);
    rows.forEach((r, i) => { r.added = incs[i]; r.removed = outs[i]; r.procAll = pgFit[i]; const sumPg = r.pg.reduce((a, b) => a + b, 0); r.pg = sumPg ? dist(r.pg, pgFit[i]) : r.pg; });
    let b2 = 0; rows.forEach(r => { b2 += r.added - r.removed; r.balance = b2; });
  }
  // 끝점을 국회 공식 계류 수(RSVT_CNT)에 맞춘다. 위 배분으로 이미 맞으면 차이는 0
  if (OFF && rows.length) { const off = OFF.rsvt - rows[rows.length - 1].balance; if (off) rows.forEach(r => { r.balance += off; }); }
  const cw = host.clientWidth || 900, W = Math.max(300, cw), narrow = W < 600;
  const H = narrow ? 190 : 220, L = 40, R = 44, T = 12, BOT = 28;
  const n = rows.length, bw = (W - L - R) / n;
  const maxBar = Math.max(1, ...rows.map(r => r.procAll)), maxBal = Math.max(1, ...rows.map(r => r.balance));
  const yb = v => T + (H - T - BOT) * (1 - v / (maxBar * 1.1));
  const yl = v => T + (H - T - BOT) * (1 - v / (maxBal * 1.1));
  const xc = i => L + bw * i + bw / 2;
  const niceTop = v => { const st = Math.pow(10, Math.floor(Math.log10(Math.max(1, v)))); return Math.ceil(v / st) * st; };
  const bTop = niceTop(maxBar), lTop = niceTop(maxBal);
  const axis = `<text x="${L - 6}" y="${T + 4}" fill="var(--sub)" font-size="10" text-anchor="end">${fmt(bTop)}</text>`
    + `<text x="${L - 6}" y="${H - BOT}" fill="var(--sub)" font-size="10" text-anchor="end">0</text>`
    + `<text x="${W - R + 6}" y="${T + 4}" fill="#39d6a0" font-size="10">${fmt(lTop)}</text>`
    + `<text x="${W - R + 6}" y="${H - BOT}" fill="#39d6a0" font-size="10">0</text>`;
  const step = narrow ? 6 : 3;
  const xl = rows.map((r, i) => (i % step === 0 || i === n - 1) ? `<text x="${xc(i)}" y="${H - 8}" fill="var(--sub)" font-size="10" text-anchor="middle">${ymLabel(r.m)}</text>` : '').join('');
  const bars = rows.map((r, i) => {
    let acc = 0, out = '';
    G.forEach((g, k) => {
      const v = r.pg[k]; if (!v) return;
      const yt = yb(acc + v), y0 = yb(acc);
      out += `<rect x="${(xc(i) - bw * .3).toFixed(1)}" y="${yt.toFixed(1)}" width="${(bw * .6).toFixed(1)}" height="${Math.max(0, y0 - yt).toFixed(1)}" fill="${C[k]}" rx="2"/>`;
      acc += v;
    });
    return out;
  }).join('');
  const line = rows.map((r, i) => (i ? 'L' : 'M') + xc(i).toFixed(1) + ' ' + yl(r.balance).toFixed(1)).join(' ');
  const hits = rows.map((r, i) => `<rect data-i="${i}" x="${(xc(i) - bw / 2).toFixed(1)}" y="${T}" width="${bw.toFixed(1)}" height="${H - T - BOT}" fill="transparent" pointer-events="all"/>`).join('');
  const legend = `<div class="legend pulse-legend">${OFF ? '<span class="sub">국회 실시간 통계(접수 '+fmt(OFF.rcp)+', 처리 '+fmt(OFF.proc)+', 계류 '+fmt(OFF.rsvt)+')에 맞춰 월별 값을 비율로 배분한 추정치</span>' : ''}${G.map((g, k) => `<span><i style="background:${C[k]}"></i>${esc(g)}</span>`).join('')}<span><i style="background:#39d6a0"></i>월말 계류 잔고(우측 눈금)</span></div>`;
  let sel = rows.length - 1;
  const show = () => {
    const cur = rows[sel], mm = ymLabel(cur.m).replace('.', '년 ') + '월';
    const sum = G.map((g, k) => `${esc(g)} <strong>${fmt(cur.pg[k])}</strong>`).join(' · ');
    detail.innerHTML = `<b>${mm}</b> · 신규 발의 <strong>+${fmt(cur.added)}</strong>건 · 처리 <strong>${fmt(cur.procAll)}</strong>건 (${sum}) · 월말 미처리 <strong>${fmt(cur.balance)}</strong>건`;
    const cx = xc(sel);
    const cur_ln = host.querySelector('.pulse-cursor'); if (cur_ln) { cur_ln.setAttribute('x1', cx); cur_ln.setAttribute('x2', cx); }
    const dot = host.querySelector('.pulse-dot'); if (dot) { dot.setAttribute('cx', cx); dot.setAttribute('cy', yl(cur.balance)); }
  };
  host.innerHTML = `<div class="hp-balance"><span>현재 미처리 법안</span><strong>${fmt(rows[n - 1].balance)}<small>건</small></strong></div>`
    + `<svg class="hp-ecg hp-stock" viewBox="0 0 ${W} ${H}" role="img" aria-label="월별 처리 법안과 미처리 잔고">${axis}${xl}${bars}`
    + `<path d="${line}" fill="none" stroke="#39d6a0" stroke-width="2" stroke-linejoin="round"/>`
    + `<line class="pulse-cursor" x1="0" x2="0" y1="${T}" y2="${H - BOT}" stroke="var(--accent)" stroke-dasharray="3 3"/>`
    + `<circle class="pulse-dot" r="4" fill="#39d6a0" stroke="var(--card)" stroke-width="2"/>${hits}</svg>${legend}`;
  host.onclick = e => { const h = e.target.closest('rect[data-i]'); if (!h) return; sel = +h.dataset.i; show(); };
  DL.homepulse = () => downloadCSV('22대_월별_처리법안_미처리잔고', ['월', '신규발의', '처리합계', ...G, '월말미처리잔고'], rows.map(r => [r.m, r.added, r.procAll, ...r.pg, r.balance]));
  show();
}
/* ---------- 안건 공지 팝업 (원문 사이트로 넘어가지 않는다) ---------- */
const NOTICE = new Map();
const SCH_COLOR = { 본회의: '#28cc95', 전체회의: '#55a8ff', 소위원회: '#ff8a3d', 공청회: '#c084fc', 세미나: '#e0457b' };
function ensureNoticeDialog() {
  let dlg = document.getElementById('nodlg');
  if (!dlg) {
    dlg = document.createElement('dialog');
    dlg.id = 'nodlg';
    dlg.className = 'nodlg';
    dlg.setAttribute('aria-labelledby', 'nodlg-t');
    dlg.innerHTML = '<div class="nodlg-in"><div class="nodlg-h"><h3 id="nodlg-t"></h3><button type="button" class="btn nodlg-x">닫기</button></div><div id="nodlg-b"></div></div>';
    document.body.appendChild(dlg);
    dlg.querySelector('.nodlg-x').onclick = () => dlg.close();
    dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); });
  }
  return dlg;
}
function openNotice(key) {
  const n = NOTICE.get(key);
  if (!n) return;
  const dlg = ensureNoticeDialog();
  dlg.querySelector('#nodlg-t').textContent = n.title || (n.src + ' 일정');
  const meta = [n.date + (n.time ? ' ' + n.time : ''), n.src, n.cmit, n.place].filter(Boolean).map(esc).join(' · ');
  const body = n.agenda && n.agenda.length
    ? '<ol class="nodlg-ag">' + n.agenda.map(t => '<li>' + esc(t) + '</li>').join('') + '</ol>'
    : '<p class="sub">안건 목록은 아직 공지되지 않았습니다.</p>';
  dlg.querySelector('#nodlg-b').innerHTML = '<p class="sub">' + meta + '</p>' + body;
  if (!dlg.open) dlg.showModal();
}
document.addEventListener('click', e => {
  const b = e.target.closest('[data-notice]');
  if (b) openNotice(b.dataset.notice);
});

/* ---------- 국회 일정 캘린더 (달력 중심 + 날짜별 차트 팝업) ---------- */
let CAL_YM = null;
// 본회의 / 상임위(전체회의·소위원회·공청회) / 기타(세미나 등). 세미나는 달력의 본회의·상임위 표시에서 제외한다
function scheduleKind(it) {
  const s = it.src || '';
  if (/본회의/.test(s)) return '본회의';
  if (/전체회의|소위원회|상임위|공청회/.test(s)) return '상임위';
  return '기타';
}
function openCalendarDay(date, list) {
  list = list.filter(x => scheduleKind(x.it) !== '기타');
  let dlg = document.getElementById('caldlg');
  if (!dlg) {
    dlg = document.createElement('dialog');
    dlg.id = 'caldlg'; dlg.className = 'nodlg caldlg';
    dlg.setAttribute('aria-labelledby', 'caldlg-t');
    dlg.innerHTML = '<div class="nodlg-in"><div class="nodlg-h"><h3 id="caldlg-t"></h3><button type="button" class="btn nodlg-x">닫기</button></div><div id="caldlg-b"></div></div>';
    document.body.appendChild(dlg);
    dlg.querySelector('.nodlg-x').onclick = () => dlg.close();
    dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); });
  }
  const plenary = list.filter(x => scheduleKind(x.it) === '본회의').length;
  const committee = list.length - plenary;
  const max = Math.max(1, plenary, committee);
  const bar = (label, count, color) => `<div class="cal-chart-row"><b>${label}</b><div class="cal-chart-track"><i style="width:${count / max * 100}%;background:${color}"></i></div><strong>${count}건</strong></div>`;
  const rows = list.length ? list.slice().sort((a,b)=>(a.it.time||'').localeCompare(b.it.time||'')).map(x => {
    const it=x.it, key='s'+x.i;
    return `<button type="button" class="cal-pop-item" data-notice="${key}"><span class="cal-pop-time">${esc(it.time || '시간 미정')}</span><i style="background:${SCH_COLOR[it.src] || '#8a909c'}"></i><span><b>${esc(it.src || '국회 일정')}</b><small>${esc(it.title || it.cmit || '')}${it.cmit && it.title ? ' · '+esc(it.cmit) : ''}</small></span><span class="cal-pop-arrow">›</span></button>`;
  }).join('') : '<p class="sub">이 날짜에 공개된 본회의·상임위원회 일정이 없습니다.</p>';
  dlg.querySelector('#caldlg-t').textContent = date + ' 국회 일정';
  dlg.querySelector('#caldlg-b').innerHTML = `
    <div class="cal-chart-total"><b>${list.length}</b><span>건의 회의 일정</span></div>
    <div class="cal-chart" role="img" aria-label="본회의 ${plenary}건, 상임위원회 ${committee}건">${bar('본회의',plenary,'#28cc95')}${bar('상임위원회',committee,'#55a8ff')}</div>
    <div class="cal-pop-legend"><span><i style="background:#28cc95"></i>본회의</span><span><i style="background:#55a8ff"></i>상임위원회</span></div>
    <h4 class="cal-pop-subhead">당일 회의 일정 <small>${list.length}건</small></h4>
    ${rows}`;
  if (!dlg.open) dlg.showModal();
}
async function homeCalendar(fill) {
  let S;
  try { S = await loadGz('schedule'); }
  catch (e) { fill('hcal', fail('일정 자료를 불러오지 못했습니다. 매일 새벽 갱신됩니다.')); return; }
  const today = todayKST();
  const items = S.items || [];
  const byDay = {};
  items.forEach((it, i) => {
    NOTICE.set('s' + i, it);
    (byDay[it.date] = byDay[it.date] || []).push({ it, i });
  });
  if (!CAL_YM) CAL_YM = today.slice(0, 7);
  const [Y, M] = CAL_YM.split('-').map(Number);
  const lead = new Date(Date.UTC(Y, M - 1, 1)).getUTCDay();
  const last = new Date(Date.UTC(Y, M, 0)).getUTCDate();
  const cells = [];
  for (let k = 0; k < lead; k++) cells.push('<span class="cal-blank" aria-hidden="true"></span>');
  for (let d = 1; d <= last; d++) {
    const ds = `${CAL_YM}-${String(d).padStart(2, '0')}`;
    const list = (byDay[ds] || []).filter(x => scheduleKind(x.it) !== '기타');
    const plenary = list.filter(x => scheduleKind(x.it) === '본회의').length;
    const committee = list.length - plenary;
    const eventLines = list.slice().sort((a, b) => (a.it.time || '99:99').localeCompare(b.it.time || '99:99')).slice(0, 3).map(x => {
      const it = x.it, isPlenary = scheduleKind(it) === '본회의';
      const label = isPlenary ? '본회의' : (it.cmit || '상임위');
      const line = (it.time ? it.time + ' ' : '') + label;
      return `<em class="${isPlenary ? 'plenary' : 'committee'}" title="${esc(line)}">${esc(line)}</em>`;
    }).join('');
    const more = list.length > 3 ? `<small class="cal-more">+${list.length - 3}건 더보기</small>` : '';
    const ariaEvents = list.map(x => {
      const it = x.it, label = scheduleKind(it) === '본회의' ? '본회의' : (it.cmit || '상임위');
      return (it.time ? it.time + ' ' : '') + label;
    }).join(', ');
    cells.push(`<button type="button" class="cal-day cal-day-rich${ds === today ? ' today' : ''}${list.length ? ' has-event' : ''}${plenary ? ' has-plenary' : ''}" data-day="${ds}" aria-label="${ds} ${ariaEvents || '일정 없음'}">
      <span class="cal-date${committee ? ' ring-c' : ''}">${d}</span>
      <span class="cal-labels">${eventLines}${more}</span>
    </button>`);
  }
  const meta = S.updated ? `<p class="sub">${esc(S.updated)} 갱신, 열린국회정보 공개 일정</p>` : '';
  const errs = S.errors && Object.keys(S.errors).length ? `<p class="sub">일부 일정 자료를 받지 못했습니다(${Object.keys(S.errors).length}종).</p>` : '';
  const empty = !items.length ? '<p class="sub">아직 수집된 일정이 없습니다. 매일 새벽 갱신됩니다.</p>' : '';
  fill('hcal', `${meta}${errs}${empty}
    <div class="cal-legend"><span><i class="plenary"></i>본회의</span><span><i class="committee"></i>상임위원회</span><small>날짜를 누르면 일정 차트와 회의 세부정보가 열립니다</small></div>
    <div class="cal-head"><button type="button" class="btn" data-cal="-1" aria-label="이전 달">‹</button><b>${Y}년 ${M}월</b><button type="button" class="btn" data-cal="1" aria-label="다음 달">›</button></div>
    <div class="cal-grid" role="group" aria-label="${Y}년 ${M}월 일정">${['일', '월', '화', '수', '목', '금', '토'].map(w => `<span class="cal-wd">${w}</span>`).join('')}${cells.join('')}</div>`);
  const host = document.getElementById('hcal');
  host.onclick = e => {
    const c = e.target.closest('[data-cal]');
    if (c) { const [yy, mm] = CAL_YM.split('-').map(Number); const t = new Date(Date.UTC(yy, mm - 1 + Number(c.dataset.cal), 1)); CAL_YM = t.toISOString().slice(0, 7); homeCalendar(fill); return; }
    const dd = e.target.closest('[data-day]');
    if (dd) { openCalendarDay(dd.dataset.day, (byDay[dd.dataset.day] || [])); }
  };
}
async function homePolicyFlow(fill) {
  try {
    const [D, PM] = await Promise.all([loadGz('policy'), loadGz('poster_map').then(x => x.map || {}, () => ({}))]);
    const seen = new Set();
    const rows = D.rows.filter(r => r.date && r.url && !seen.has(r.title) && seen.add(r.title))
      .sort((a, b) => b.date.replace(/\./g, '-').localeCompare(a.date.replace(/\./g, '-'))).slice(0, 14);
    if (!rows.length) return fill('pflow', '<p class="sub">아직 가져온 정책 자료가 없습니다.</p>');
    const item = r => { const pz = posterUrl(r, PM); const who = pubName(r.pub) || nz(r.pub); return `<a class="pf" href="${esc(r.url)}" target="_blank" rel="noopener">${pz ? `<span class="pf-img"><img src="${esc(pz)}" alt="" loading="lazy" decoding="async" onerror="this.parentNode.classList.add('none');this.remove()"></span>` : '<span class="pf-img none"></span>'}<span class="pf-k">${esc(r.kind)}</span><b>${esc(r.title)}</b><small>${esc(who)} · ${esc(r.date)}</small></a>`; };
    const html = rows.map(item).join('');
    fill('pflow', `<div class="pf-run"><div class="pf-track">${html}</div><div class="pf-track" aria-hidden="true">${html.replace(/<a /g, '<a tabindex="-1" ')}</div></div>`);
  } catch (e) { fill('pflow', '<p class="sub">정책 자료를 불러오지 못했습니다.</p>'); }
}
async function viewHome() {
  const fill = guardFill();
  const d = todayKST();
  const rec = store.get('recent', []);
  app.innerHTML = `<div class="fade-in"><div class="ticker" id="tick" aria-label="최근 소식"></div>
    <h2 class="page-h">오늘의 국회 <span class="live" title="열린국회정보에서 6시간마다 새로 받아 옵니다"><i></i>LIVE</span></h2>
    <p class="page-sub">${esc(d)} 기준, 22대 국회, 숫자와 줄을 누르면 자세히 볼 수 있습니다</p>
    <div class="kpis" id="kpis">${skel(1)}</div>
    <section class="card seat-wide" style="margin-top:14px"><h2 class="sec-h">의석 분포<a class="more" href="#/members/seat">의석 ›</a></h2><div id="seats">${skel(4)}</div></section>
<section class="card" style="margin-top:14px"><h2 class="sec-h">국회 일정 캘린더<small>본회의·상임위원회 일정 · 날짜를 누르면 팝업 차트</small></h2><div class="next-plen"><h3 class="np-h">다음 본회의</h3><div id="sched">${skel(3)}</div></div><div id="hcal">${skel(4)}</div></section>
    <section class="card hpulse" id="home-pulse" style="margin-top:14px"><div class="hp-head"><div><h2 class="sec-h">국회 활동 펄스 <small>22대 국회 미처리 법안 누적</small></h2><p class="sub">발의 시 잔고에 더하고 처리 시 차감, 제22대 국회 출범 이후 누적</p></div><div class="hp-actions">${dlBtn('homepulse', 'CSV')}</div></div><div id="hpulse-chart"><div class="skel"></div></div><div id="hpulse-detail" class="hp-detail" aria-live="polite">날짜를 누르면 당일 발의·처리와 누적 미처리 법안 수를 확인할 수 있습니다.</div></section>
    <section class="pflow" aria-labelledby="pfh"><div class="pflow-h"><h2 class="sec-h" id="pfh">최신 정책 자료 <small>의정보고서·정책세미나가 흐릅니다</small></h2><a class="more" href="#/policy">전체 ›</a></div><div class="pflow-vp" id="pflow">${skel(2)}</div></section>
    ${rec.length ? `<div class="recent"><span>최근 본 것</span>${rec.map(r => `<a class="tag" href="${esc(r.h)}" style="text-decoration:none">${esc(r.n)}</a>`).join('')}</div>` : ''}
    <div class="grid2 lead2">
      <section class="card lead"><h2 class="sec-h">최근 본회의 표결</h2><div id="hvotes">${skel(4)}</div></section>
      <section class="card" style="margin-top:14px"><h2 class="sec-h">본회의 표결 <small>22대 전체 표결 분포 · 점을 누르면 법안</small></h2><p class="how">가로는 날짜, 세로는 찬성 비율입니다. 아래로 갈수록 반대·기권이 많았던 표결입니다. 큰 점은 이견이 큰 표결입니다.</p><div id="today-vsc">${skel(5)}</div><div class="legend" id="today-vleg"></div></section>
      <section class="card" style="margin-top:14px"><h2 class="sec-h">계류 법안이 많은 위원회<a class="more" href="#/cmits">위원회 ›</a></h2><div id="hcmit">${skel(5)}</div></section>
    </div>
    <section class="card" style="margin-top:14px"><h2 class="sec-h">의안 흐름 <small>달마다 발의된 의안(누가 냈나)과 처리된 의안</small><span class="more" id="tupd"></span></h2>
      <p class="how">점에 손가락을 대면 그달 숫자가 나옵니다. 아래 막대 양끝을 끌면 기간을 넓히거나 좁힐 수 있습니다.</p><div id="trend">${skel(4)}</div></section>
    <section class="card" style="margin-top:14px"><h2 class="sec-h">발의·소관위·처리결과 흐름<small>차트마다 기간·위원회·정당 필터가 따로 있습니다</small></h2><div id="hflowvl">${skel(3)}</div></section>
    <section class="card" style="margin-top:14px"><h2 class="sec-h">의원별 활동분포<a class="more" href="#/members">의원 ›</a></h2><div id="hact">${skel(4)}</div></section>
    <section class="card"><h2 class="sec-h">새로 발의된 법안<a class="more" href="#/bills">법안 찾기 ›</a></h2><div id="hbills">${skel(5)}</div></section></div>`;
  homePolicyFlow(fill);
  homeCalendar(fill);
  votesData().then(V => { g2VoteScatter('today-vsc', V.all, r => /부결|폐기/.test(r) ? 'var(--no)' : /가결/.test(r) ? 'var(--yes)' : 'var(--abs)'); fill('today-vleg', `범례를 눌러 결과를 켜고 끌 수 있습니다, 아래 막대로 기간 확대, 갱신 ${esc(V.updated)}`); }).catch(() => fill('today-vsc','<p class="sub">표결 분포 집계를 준비하고 있습니다.</p>'));
  import('./visual-lab.js?v=20261208-ab3').then(async m => { await m.renderBillFlowBox(document.getElementById('hflowvl')); await m.renderActivityBox(document.getElementById('hact')); }).catch(() => {});

  members().then(ms => {
    const by = {};
    ms.forEach(m => (by[m.POLY_NM] = by[m.POLY_NM] || []).push(m));
    const order = Object.keys(by).sort((a, b) => pord(a) - pord(b));
    const seats = order.flatMap(p => by[p].map(m => ({ c: pc(p), h: `#/member/${E(m.MONA_CD)}`, t: `${m.HG_NM} · ${p} · ${m.ORIG_NM}`, img: nz(m.MONA_CD) ? `assets/members/${nz(m.MONA_CD)}.webp` : '' })));
    fill('seats', hemicycle(seats, { photo: true }) + `<div class="legend" style="justify-content:center">${Object.keys(by).sort((a, b) => by[b].length - by[a].length)
      .map(p => `<a href="#/members?p=${E(p)}" style="text-decoration:none"><i style="background:${pc(p)}"></i>${esc(p)} ${by[p].length}</a>`).join('')}</div>`);
    const kp = document.getElementById('kpis');
    if (kp && !kp.dataset.m) { kp.dataset.m = ms.length; }
    billStats().then(st => fill('kpis', `
      <a class="kpi" href="#/members"><b data-count="${ms.length}">${ms.length}</b><span>재적 의원</span></a>
      <a class="kpi g" href="#/bills"><b data-count="${st.rcp}">${fmt(st.rcp)}</b><span>접수 의안</span></a>
      <a class="kpi" href="#/bills?s=done"><b data-count="${st.proc}">${fmt(st.proc)}</b><span>처리 (${pct(st.proc, st.rcp)}%)</span></a>
      <a class="kpi w" href="#/cmits"><b data-count="${st.rsvt}">${fmt(st.rsvt)}</b><span>계류 중</span></a>`))
      .catch(() => fill('kpis', `<a class="kpi" href="#/members"><b>${ms.length}</b><span>재적 의원</span></a>`));
  }).catch(() => fill('seats', fail('의원 자료를 불러오지 못했습니다.')));

  api('nekcaiymatialqlxr', { UNIT_CD: '100022', pSize: 30 }).then(({ rows }) => {
    const up = rows.filter(x => x.MEETTING_DATE >= d).sort((a, b) => (a.MEETTING_DATE + a.MEETTING_TIME).localeCompare(b.MEETTING_DATE + b.MEETTING_TIME));
    const last = rows.filter(x => x.MEETTING_DATE < d).sort((a, b) => b.MEETTING_DATE.localeCompare(a.MEETTING_DATE))[0];
    const n = up[0];
    const agenda = html => String(html || '').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '').split('\n').map(t => t.trim()).filter(t => /^\d+\./.test(t));
    if (!n) {
      fill('sched', `<p class="sub">예정된 본회의가 아직 공지되지 않았습니다.</p>${last ? `<a class="item" href="#/meetings/d/${E(last.MEETTING_DATE)}"><div class="t">지난 본회의, ${esc(last.MEETTING_DATE)}</div><div class="m">${esc(last.TITLE)}</div></a>` : ''}`);
      return;
    }
    const items = agenda(n.CONTS);
    const dd = Math.round((new Date(n.MEETTING_DATE) - new Date(d)) / 864e5);
    fill('sched', `<div class="dday"><b>${dd === 0 ? '오늘' : 'D-' + dd}</b><span>${esc(n.MEETTING_DATE)} ${esc(n.MEETTING_TIME)} · ${esc(n.MEETINGSESSION)}</span></div>
      <div class="t" style="font-weight:700">${esc(n.TITLE)}</div>
      ${items.slice(0, 5).map(t => `<div class="m sub">· ${esc(t.replace(/^\d+\.\s*/, '').slice(0, 70))}</div>`).join('')}
      <p class="sub">안건 ${items.length ? items.length + '건' : '공지 전'}, <button type="button" class="linkbtn" data-notice="next">안건 전체 보기</button></p>`);
    NOTICE.set('next', { title: n.TITLE, date: n.MEETTING_DATE, time: n.MEETTING_TIME, src: '본회의', agenda: items });
  }).catch(() => fill('sched', fail('일정을 불러오지 못했습니다.')));

  api('ncocpgfiaoituanbr', { AGE: 22, pSize: 3, pIndex: 1 }).then(({ rows }) => fill('hvotes', rows.map(voteItem).join('') || '<p class="sub">표결 자료가 없습니다.</p>'))
    .catch(() => fill('hvotes', fail('표결 자료를 불러오지 못했습니다.')));
  api('TVBPMBILL11', { AGE: 22, pSize: 6, pIndex: 1 }).then(({ rows }) => fill('hbills', `<div class="bgrid2">${rows.map(billItem).join('')}</div>`))
    .catch(() => fill('hbills', fail('법안 자료를 불러오지 못했습니다.')));
  billsLite().then(B => {
    fill('tupd', `갱신 ${esc(B.updated)}`);
    billStats().catch(() => null).then(off => { try { renderHomePulse(B, off); } catch (e) { fill('hpulse-chart', '<p class="sub">활동 펄스를 그리지 못했습니다. 잠시 후 다시 시도해 주세요.</p>'); } });
    g2BillTrend('trend', B);
  }).catch(e => {fill('trend', '<p class="sub">의안 흐름 집계를 준비하고 있습니다.</p>');fill('hpulse-chart','<p class="sub">월별 집계를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.</p>');});

  loadGz('schedule').catch(() => ({ items: [] })).then(S => {
    const today = todayKST();
    const up = (S.items || []).filter(x => x.date >= today && scheduleKind(x) !== '기타').sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || ''))).slice(0, 15);
    const items = up.map(x => { const label = scheduleKind(x) === '본회의' ? '본회의' : (x.cmit || '상임위'); return `<a href="#/meetings"><b>${esc(x.date.slice(5).replace('-', '/'))}${x.time ? ' ' + esc(x.time) : ''}</b>${esc(label)}</a>`; }).join('');
    if (items) { fill('tick', `<button type="button" class="tkp" aria-pressed="false" aria-label="흐르는 소식 멈추기">${ICON.pause}</button><div class="tk">${items}<span aria-hidden="true">${items.replace(/<a /g, '<a tabindex="-1" ')}</span></div>`); const b = document.querySelector('.tkp'); if (b) b.onclick = () => { const on = b.getAttribute('aria-pressed') !== 'true'; b.setAttribute('aria-pressed', String(on)); b.innerHTML = on ? ICON.play : ICON.pause; b.setAttribute('aria-label', on ? '흐르는 소식 다시 흐르게' : '흐르는 소식 멈추기'); document.getElementById('tick').classList.toggle('paused', on); }; }
  });

  cmitStats().then(cs => {
    const top = cs.sort((a, b) => b.rsvt - a.rsvt).slice(0, 7);
    const mx = top[0]?.rsvt || 1;
    fill('hcmit', top.map(c => `<a class="brow" href="#/cmit/${E(c.name)}"><span class="l">${esc(c.short)}</span><div class="bar"><i data-w="${pct(c.rsvt, mx)}" style="background:var(--warn)"></i></div><b>${fmt(c.rsvt)}</b></a>`).join('') + '<p class="sub">계류 의안 수, 출처: 처리 의안통계(위원회별)</p>');
  }).catch(() => fill('hcmit', fail('위원회 통계를 불러오지 못했습니다.')));
}
function voteItem(v) {
  const id = nz(v.BILL_ID);
  const split = (+v.NO_TCNT || 0) + (+v.BLANK_TCNT || 0) >= 30;
  return `<a class="item" href="#/bill/${E(id)}"><span class="r">${split ? `<span class="tag w" data-g="이견" title="${esc(GLOSS.이견)}">이견</span> ` : ''}${statusTag(v)}</span>
    <div class="t">${esc(v.BILL_NAME)}</div>
    ${voteStack(v.YES_TCNT, v.NO_TCNT, v.BLANK_TCNT, Math.max(0, (+v.MEMBER_TCNT || 0) - (+v.VOTE_TCNT || 0)))}
    <div class="m"><span>${esc(nz(v.PROC_DT))}</span><span>찬성 ${fmt(v.YES_TCNT)} · 반대 ${fmt(v.NO_TCNT)} · 기권 ${fmt(v.BLANK_TCNT)}</span><span>${esc(nz(v.CURR_COMMITTEE))}</span></div></a>`;
}

/* ---------- 위원회 통계 ---------- */
const shortCmit = n => abbrCmitText(String(n || '')).replace('특별위원회', '특위').replace('위원회', '위');
async function cmitStats() {
  const { rows } = await api('BILLCNTCMIT', { ERACO: ERA, pSize: 100 });
  return rows.filter(r => nz(r.CMIT_NM) && !['총계', '미확정', '특위', '본회의'].includes(r.CMIT_NM)).map(r => ({ name: r.CMIT_NM, short: shortCmit(r.CMIT_NM), rcp: +r.RCP_CNT || 0, proc: +r.PROC_CNT || 0, rsvt: +r.RSVT_CNT || 0 }));
}

/* ================= 2. 의원 ================= */
const SIDO = ['서울', '경기', '인천', '강원', '대전', '세종', '충북', '충남', '광주', '전북', '전남', '대구', '경북', '부산', '울산', '경남', '제주', '비례대표'];
const sidoOf = o => { const t = nz(o).split(/\s/)[0]; if (t === '비례대표') return t; for (const s of SIDO) if (t.startsWith(s)) return s; if (t.startsWith('전남광주') || t.startsWith('광주전남')) return '전남'; return t.slice(0, 2); };
// 의원 사진: assets/members/<MONA_CD>.webp (collector/photos.py가 국회 원본을 줄여 만듦)가 있으면 그 사진을, 없으면 정당색 원 + 이름 첫 글자를 보인다.
// inl: 글자 앞에 붙이는 작은 아바타(줄 안에서 이름과 나란히)
function ava(m, size = 64, inl = false) {
  const tag = size >= 48 && size < 90 ? `<sup>${esc(nz(m.REELE_GBN_NM))}</sup>` : '';
  const cd = nz(m.MONA_CD);
  const img = cd ? `<img src="assets/members/${E(cd)}.webp" alt="" loading="lazy" decoding="async" onerror="this.remove()">` : '';
  return `<span class="ava${inl ? ' inl' : ''}" style="--pc:${pc(m.POLY_NM)};width:${size}px;height:${size}px;font-size:${Math.round(size * .42)}px" aria-hidden="true"><em>${esc(nz(m.HG_NM).slice(0, 1))}</em>${img}${tag}</span>`;
}
// 의원 약력(MEM_TITLE): "■ 학력", "■ 주요경력"처럼 머리글로 나뉜 글. 사무실 주소 등 연락처에 가까운 블록은 뺀다.
function memSections(t) {
  const out = []; let cur = null;
  for (const raw of nz(t).split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const h = line.match(/^■\s*([^:：]+?)\s*[:：]?\s*$/);
    if (h) { cur = { h: h[1].replace(/\s+/g, ' '), items: [] }; out.push(cur); }
    else { if (!cur) { cur = { h: '약력', items: [] }; out.push(cur); } cur.items.push(line); }
  }
  return out.filter(s => s.items.length && !/사무실|연락|주소|전화|이메일/.test(s.h));
}
async function viewMembers(sub = 'list', qp) {
  const ms = await members();
  const SEC = [['list', '목록'], ['rank', '랭킹'], ['region', '지역별'], ['regionvl', '지역 분포 차트'], ['mix', '구성 분석'], ['seat', '의석'], ['network', '관계망'], ['activity', '의원 활동지표'], ['cohesion', '정당결속도'], ['vmap', '투표지도'], ['split', '갈린 표결'], ['obs', '국회 관계 그래프']];
  app.innerHTML = `<div class="fade-in">${crumb([{ l: '국회', n: '22대', h: '#/' }, { l: '의원', n: `${ms.length}명` }])}
    <h2 class="page-h">국회의원</h2>
    ${SEC.map(([k, n]) => `<section class="mpage-sec" id="msec-${k}" aria-labelledby="mh-${k}" style="margin-top:22px"><h2 class="sec-h" id="mh-${k}" style="font-size:var(--fs-lg)">${n}</h2><div id="mb-${k}"></div>${k === 'split' ? '<p class="how" id="mb-split-note"></p>' : ''} </section>`).join('')}</div>`;
  import('./visual-lab.js?v=20261208-ab3').then(m => m.renderObsidianBox(document.getElementById('mb-obs'))).catch(() => {});
  membersRank(ms, 'mb-rank');
  membersRegion(ms, qp.get('r') || '', 'mb-region');
  import('./visual-lab.js?v=20261208-ab3').then(m => m.renderRegionBox(document.getElementById('mb-regionvl'))).catch(() => {});
  membersMix(ms, 'mb-mix');
  membersSeat(ms, 'mb-seat');
  fill('mb-network', '<div id="mnetvl"></div>');
  import('./visual-lab.js?v=20261208-ab3').then(m => m.renderMemberNetworkBox(document.getElementById('mnetvl'))).catch(() => {});
  import('./deep-insights.js?v=20261207-act2').then(m => m.renderMemberActivity(document.getElementById('mb-activity'))).catch(() => fill('mb-activity', '<p class="sub">의원 활동지표를 불러오지 못했습니다.</p>'));
  votesData().then(V => {
    const ch=cohesion(V), cmin=Math.max(0,Math.floor((Math.min(...ch.series.flatMap(x=>x.values))-5)/10)*10);
    if(cmin)document.getElementById('mb-cohesion')?.insertAdjacentHTML('beforebegin',`<p class="sub axis-note">세로축은 ${cmin}%부터 그렸습니다 (차이를 잘 보이게).</p>`);
    lineChart('mb-cohesion',ch.labels,ch.series,{h:190,min:cmin,max:100,label:'정당결속도',fmtX:(l,full)=>full?`${l.slice(0,4)}년 ${+l.slice(5)}월`:`${l.slice(2,4)}.${l.slice(5)}`});
    g2PartyChord('mb-split',V).then(c=>{const el=document.getElementById('mb-split-note');if(el)el.textContent=c?`서로 다른 선택을 한 표결 ${fmt(c.__contested)}건을 대상으로 집계했습니다. 두 정당을 잇는 띠가 굵을수록 찬반이 엇갈린 표결에서 같은 편에 선 횟수가 많다는 뜻입니다. 호의 길이는 정당마다 연결된 횟수의 합이며, 괄호 안 숫자는 의원 수입니다.`:'갈린 표결이 아직 없습니다.';});
  }).catch(()=>{['mb-cohesion','mb-split'].forEach(id=>fill(id,'<p class="sub">표결 집계를 불러오지 못했습니다.</p>'));});
  voteMapBox('mb-vmap');

  const scrollTo = () => { if (sub !== 'list') document.getElementById('msec-' + sub)?.scrollIntoView({ block: 'start' }); };
  const by = {};
  ms.forEach(m => by[m.POLY_NM] = (by[m.POLY_NM] || 0) + 1);
  let party = qp.get('p') || '', q = qp.get('q') || '';
  fill('mb-list', `${dmapHTML(ms, await hexLayout())}<input class="f" id="mq" placeholder="이름·지역구·위원회로 찾기" value="${esc(q)}">
    <div class="chips scrollx" id="pch"><button data-p="" class="${party ? '' : 'on'}">전체<small>${ms.length}</small></button>${Object.keys(by).sort((a, b) => by[b] - by[a])
      .map(p => `<button data-p="${esc(p)}" class="${party === p ? 'on' : ''}"><i style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${pc(p)};margin-right:5px"></i>${esc(p)}<small>${by[p]}</small></button>`).join('')}</div>
    <nav class="ixbar" id="mix" aria-label="이름 첫 글자로 건너뛰기"></nav>
    <div class="card" id="mlist" style="padding-top:6px;padding-bottom:6px"></div>
    <div class="toolbar tb-end">${dlBtn('members', '의원 목록 CSV')}</div>`);
  DL.members = () => downloadCSV('22대_국회의원', ['이름', '한자', '정당', '지역구', '선수', '선거구 구분', '위원회', '성별', '생년월일', 'MONA_CD'],
    ms.filter(m => (!party || m.POLY_NM === party) && (!q || [m.HG_NM, m.ORIG_NM, m.CMIT_NM, m.POLY_NM].join(' ').includes(q))).map(m => [m.HG_NM, m.HJ_NM, m.POLY_NM, m.ORIG_NM, m.REELE_GBN_NM, m.ELECT_GBN_NM, m.CMIT_LIST.join(' / '), m.SEX_GBN_NM, m.BTH_DATE, m.MONA_CD]));
  let showAll = false;
  const draw = () => {
    const hits = ms.filter(m => (!party || m.POLY_NM === party) && (!q || [m.HG_NM, m.ORIG_NM, m.CMIT_NM, m.POLY_NM].join(' ').includes(q)))
      .sort((a, b) => a.HG_NM.localeCompare(b.HG_NM, 'ko'));
    // 이름 첫 글자(초성)로 묶고, 위의 색인 줄에서 바로 건너뛴다
    const CHO = 'ㄱㄱㄴㄷㄷㄹㅁㅂㅂㅅㅅㅇㅈㅈㅊㅋㅌㅍㅎ';
    const cho = n => { const c = n.charCodeAt(0) - 0xAC00; return c >= 0 && c < 11172 ? CHO[Math.floor(c / 588)] : '#'; };
    const seen = new Set(hits.map(m => cho(m.HG_NM)));
    fill('mix', hits.length > 30 ? [...seen].map(k => `<a href="#ix-${k}" data-ix="${k}">${k}</a>`).join('') : '');
    const cols = matchMedia('(min-width: 720px)').matches ? 6 : 4, LIM = cols * 4;
    const shown = showAll ? hits : hits.slice(0, LIM);
    let prev = '';
    const body = shown.map(m => { const k = cho(m.HG_NM), h = k !== prev && hits.length > 30 ? `<h3 class="ixh" id="ix-${k}">${k}</h3>` : ''; prev = k; return h + `<a class="item" href="#/member/${E(m.MONA_CD)}">${ava(m, 44)}<span class="mn"><b>${esc(m.HG_NM)}</b><small style="color:${pc(m.POLY_NM)}">${esc(m.POLY_NM)}</small></span></a>`; }).join('');
    const more = hits.length > LIM ? `<button type="button" class="mmore" id="mmore" aria-expanded="${showAll}">${showAll ? '접기' : '더 펼쳐보기 (' + fmt(hits.length - LIM) + '명)'}</button>` : '';
    fill('mlist', hits.length ? `<div class="mgrid">${body}${more}</div>` : '<p class="sub">조건에 맞는 의원이 없습니다.</p>');
    const mb = document.getElementById('mmore'); if (mb) mb.onclick = () => { showAll = !showAll; draw(); };
    document.querySelectorAll('#mix a').forEach(a => a.onclick = e => { e.preventDefault(); const id = 'ix-' + a.dataset.ix; if (!document.getElementById(id) && !showAll) { showAll = true; draw(); } document.getElementById(id)?.scrollIntoView({ behavior: REDUCE ? 'auto' : 'smooth', block: 'start' }); });
  };
  document.getElementById('mq').oninput = e => { q = e.target.value.trim(); draw(); };
  document.querySelectorAll('#pch button').forEach(b => b.onclick = () => { party = b.dataset.p; document.querySelectorAll('#pch button').forEach(x => x.classList.toggle('on', x === b)); draw(); });
  draw();
  scrollTo();
}
// 의석 트리 (국회지도 '의석'에서 옮김): 22대 국회 → 정당 → 대표 위원회 → 의원. 접었다 펼치는 가지형 트리
function membersSeat(ms, hid = 'mb-seat') {
  const g = {};
  ms.forEach(m => { const p = m.POLY_NM, c = m.CMIT_LIST[0] || '미배정'; g[p] = g[p] || {}; (g[p][c] = g[p][c] || []).push(m); });
  const cnt = o => Object.values(o).reduce((s, l) => s + l.length, 0);
  const parties = Object.keys(g).sort((a, b) => cnt(g[b]) - cnt(g[a]));
  const sw = c => `<i class="sw" style="background:${c}" aria-hidden="true"></i>`;
  const body = parties.map(p => {
    const cs = Object.keys(g[p]).sort((a, b) => g[p][b].length - g[p][a].length);
    return `<li><details><summary>${sw(pc(p))}${esc(p)} <small>${cnt(g[p])}석</small></summary><ul>${cs.map(c => {
      const list = g[p][c].slice().sort((a, b) => a.HG_NM.localeCompare(b.HG_NM, 'ko'));
      return `<li><details><summary>${esc(shortCmit(c))} <small>${list.length}명</small></summary><div class="mem">${list.map(m => `<a class="chip" href="#/member/${E(m.MONA_CD)}" style="border-color:${pc(p)}">${ava(m, 22, true)}${esc(m.HG_NM)}<small>${esc(m.ORIG_NM)}</small></a>`).join('')}</div></details></li>`;
    }).join('')}</ul></details></li>`;
  }).join('');
  fill(hid, `<p class="how">정당을 펼치면 위원회가, 위원회를 펼치면 의원이 나옵니다. 위원회는 의원의 첫 번째 상임위 기준입니다.</p>
    <section class="card ttree" aria-label="22대 국회 의석 트리"><details open><summary>${sw('var(--accent)')}<b>22대 국회</b> <small>${ms.length}석</small></summary><ul>${body}</ul></details></section>
    <p class="notice">출처: 열린국회정보 국회의원 인적사항(소속 정당·상임위)</p>`);
}
async function membersRank(ms, hid = 'mb-rank') {
  fill(hid, `<section class="card"><h2 class="sec-h">대표발의 레이스 <small>달이 지날수록 누가 법안을 많이 냈는지</small></h2><div id="race">${skel(6)}</div></section>
    <div class="grid2"><section class="card"><h2>본회의 출석률 <small>낮은 순</small></h2><div id="rk-att">${skel(6)}</div></section>
      <section class="card"><h2>당 다수 의견과 다르게 투표 <small>많은 순</small></h2><div id="rk-dis">${skel(6)}</div></section></div>
    <div class="toolbar">${dlBtn('mstat', '의원별 표결·발의 통계 CSV')}</div>
    <p class="notice" id="rk-note">출석률은 의원 재임 중 열린 본회의 표결 가운데 찬성·반대·기권으로 참여한 비율입니다. 국무총리·장관 등을 겸한 의원은 본회의 표결에 거의 참여하지 않아 낮게 나옵니다. '당 다수 의견'은 같은 정당 의원들이 가장 많이 고른 선택으로, 공식 당론과 다를 수 있습니다.</p>`);
  const byCode = Object.fromEntries(ms.map(m => [m.MONA_CD, m]));
  billsLite().then(B => {
    const labels = months('2024-05', ym(todayKST()));
    const lead = B.rows.filter(r => r.mona && byCode[r.mona]).sort((a, b) => a.dt.localeCompare(b.dt));
    const acc = {}; let j = 0;
    const frames = labels.map(l => {
      while (j < lead.length && ym(lead[j].dt) <= l) { acc[lead[j].mona] = (acc[lead[j].mona] || 0) + 1; j++; }
      return { label: `${l.slice(2, 4)}.${l.slice(5)}`, items: Object.entries(acc).map(([k, v]) => ({ k, v, name: byCode[k].HG_NM, c: pc(byCode[k].POLY_NM), h: `#/member/${E(k)}` })) };
    });
    g2Race('race', frames, 10);
  }).catch(() => fill('race', '<p class="sub">발의 집계를 준비하고 있습니다.</p>'));
  try {
    const V = await votesData();
    const list = ms.map(m => ({ m, s: V.stat[m.MONA_CD] })).filter(x => x.s && x.s.on >= 20);
    const row = (x, val, txt) => `<a class="brow" href="#/member/${E(x.m.MONA_CD)}"><span class="l">${ava(x.m, 22, true)}${esc(x.m.HG_NM)} <small style="color:${pc(x.m.POLY_NM)}">●</small></span><div class="bar"><i data-w="${(val * 100).toFixed(1)}" style="background:${pc(x.m.POLY_NM)}"></i></div><b>${txt}</b></a>`;
    fill('rk-att', list.slice().sort((a, b) => a.s.attend - b.s.attend).slice(0, 10).map(x => row(x, x.s.attend, (x.s.attend * 100).toFixed(1) + '%')).join(''));
    const dmax = Math.max(1, ...list.map(x => x.s.line - x.s.agree));
    fill('rk-dis', list.slice().sort((a, b) => (b.s.line - b.s.agree) - (a.s.line - a.s.agree)).slice(0, 10).map(x => row(x, (x.s.line - x.s.agree) / dmax, fmt(x.s.line - x.s.agree) + '표')).join(''));
    const parties = [...new Set(list.map(x => x.m.POLY_NM))].sort((a, b) => list.filter(x => x.m.POLY_NM === b).length - list.filter(x => x.m.POLY_NM === a).length).slice(0, 4);
    document.getElementById('rk-att').closest('.grid2').insertAdjacentHTML('afterend', `<section class="card"><h2 class="sec-h">정당별 출석률 분포 <small>점 하나가 의원 한 명</small></h2>${parties.map(p => rankStrip(list.filter(x => x.m.POLY_NM === p).map(x => x.s.attend), list.filter(x => x.m.POLY_NM === p).map(x => x.s.attend).sort((a, b) => a - b)[Math.floor(list.filter(x => x.m.POLY_NM === p).length / 2)], { label: p + ' (중앙값 표시)', color: pc(p), min: 0, max: 1 })).join('')}</section>`);
    fill('rk-note', document.getElementById('rk-note').innerHTML + ` 표결 ${fmt(V.all.length)}건 가운데 의원별 기록 ${fmt(V.bills.length)}건 기준 · 갱신 ${esc(V.updated)}`);
    DL.mstat = async () => {
      let lead = {};
      try { (await billsLite()).rows.forEach(r => { if (r.mona) lead[r.mona] = (lead[r.mona] || 0) + 1; }); } catch (e) { }
      downloadCSV('22대_의원별_표결_발의_통계', ['이름', '정당', '지역구', '대표발의', '재임 중 표결', '찬성', '반대', '기권', '불참', '출석률(%)', '당 다수 의견 일치율(%)'],
        ms.map(m => { const t = V.stat[m.MONA_CD] || { on: 0, Y: 0, N: 0, A: 0, '-': 0, attend: 0, loyal: 0 }; return [m.HG_NM, m.POLY_NM, m.ORIG_NM, lead[m.MONA_CD] || 0, t.on, t.Y, t.N, t.A, t['-'], (t.attend * 100).toFixed(1), (t.loyal * 100).toFixed(1)]; }));
    };
  } catch (e) {
    fill('rk-att', '<p class="sub">표결 집계를 준비하고 있습니다.</p>'); fill('rk-dis', '');
  }
}

// 의원 목록 맨 위: 지역구 의원을 육각 카토그램에서 먼저 고른다 (좌표: data/hex.json, 의원→지역구: data/hexmap.json)
let HEXL = null;
function hexLayout() {
  if (!HEXL) HEXL = Promise.all([fetch('data/hex.json').then(r => r.json()), fetch('data/hexmap.json').then(r => r.json())])
    .then(([pos, map]) => ({ pos, map }), () => null);
  return HEXL;
}
function dmapHTML(ms, L) {
  if (!L) return '';
  const by = Object.fromEntries(ms.map(m => [m.MONA_CD, m]));
  const pos = L.pos, keys = Object.keys(pos);
  // 육각형 한 칸 = 가로 1 단위 (뾰족한 위 모양). 짝수·홀수 줄은 반 칸 어긋난다.
  const X = k => pos[k][0] + (pos[k][1] & 1) * 0.5, Y = k => pos[k][1] * Math.sqrt(3) / 2;
  const xs = keys.map(X), ys = keys.map(Y);
  const x0 = Math.min(...xs), y0 = Math.min(...ys);
  const Wu = Math.max(...xs) - x0 + 1, Hu = Math.max(...ys) - y0 + 2 / Math.sqrt(3);
  const cell = k => `left:${((X(k) - x0) / Wu * 100).toFixed(3)}%;top:${((Y(k) - y0) / Hu * 100).toFixed(3)}%;width:${(100 / Wu).toFixed(3)}%`;
  const hexes = Object.entries(L.map.members).filter(([mona]) => by[mona]).map(([mona, k]) => {
    const m = by[mona];
    return `<a class="hx" href="#/member/${E(mona)}" aria-label="${esc(m.ORIG_NM)} ${esc(m.HG_NM)} (${esc(m.POLY_NM)})" title="${esc(m.ORIG_NM)} · ${esc(m.HG_NM)} (${esc(m.POLY_NM)})" style="${cell(k)};--pc:${pc(m.POLY_NM)}"><em aria-hidden="true">${esc(nz(m.HG_NM).slice(0, 1))}</em><img src="assets/members/${E(mona)}.webp" alt="" loading="lazy" decoding="async" onerror="this.remove()"></a>`;
  }).join('');
  const vac = L.map.vacant.map(k => `<span class="hx vac" style="${cell(k)}" title="${esc(k.split('-')[1])} 공석"><em>공석</em></span>`).join('');
  return `<section class="card dmap" aria-labelledby="dmh"><h2 class="sec-h" id="dmh">지역구 의원 먼저 고르기 <small>얼굴을 누르면 의원 카드</small></h2><div class="hmap" style="aspect-ratio:${Wu.toFixed(4)} / ${Hu.toFixed(4)}"><div class="hmap-in">${hexes}${vac}</div></div><p class="how">육각형 하나가 지역구 하나입니다. 위치는 지도를 육각형으로 옮긴 것이라 실제 경계와는 다릅니다. 테두리 색은 정당이고, 회색은 공석입니다. 비례대표와 정당별 목록은 아래에 그대로 있습니다.</p></section>`;
}
function membersRegion(ms, pickR, hid = 'mb-region') {
  const by = {};
  ms.forEach(m => (by[sidoOf(m.ORIG_NM)] = by[sidoOf(m.ORIG_NM)] || []).push(m));
  const keys = SIDO.filter(s => by[s]).concat(Object.keys(by).filter(k => !SIDO.includes(k)));
  const mx = Math.max(...keys.map(k => by[k].length));
  fill(hid, `<div class="tiles">${keys.map(k => {
    const list = by[k];
    const lead = Object.entries(list.reduce((a, m) => (a[m.POLY_NM] = (a[m.POLY_NM] || 0) + 1, a), {})).sort((a, b) => b[1] - a[1])[0][0];
    return `<a class="rtile${pickR === k ? ' on' : ''}" href="#/members/region?r=${E(k)}" style="background:linear-gradient(160deg,${pc(lead)}${Math.round(30 + 50 * list.length / mx).toString(16)},var(--card) 80%)"><b>${esc(k)}</b><span>${list.length}</span></a>`;
  }).join('')}</div><p class="sub">타일 색은 그 지역 의석이 가장 많은 정당입니다.</p><div id="rlist"></div>`);
  if (!pickR || !by[pickR]) return;
  const list = by[pickR].sort((a, b) => a.ORIG_NM.localeCompare(b.ORIG_NM, 'ko'));
  fill('rlist', `<section class="card"><h2>${esc(pickR)} <small>${list.length}명</small></h2>${voteStackParty(list)}
    ${list.map(m => `<a class="item" href="#/member/${E(m.MONA_CD)}" style="display:flex;gap:12px;align-items:center">${ava(m, 38)}<div style="min-width:0;flex:1"><div class="t">${esc(m.ORIG_NM)} · ${esc(m.HG_NM)}</div><div class="m"><span style="color:${pc(m.POLY_NM)}">${esc(m.POLY_NM)}</span><span>${esc(m.REELE_GBN_NM)}</span><span>${esc(m.CMIT_LIST[0] || '')}</span></div></div></a>`).join('')}</section>`);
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
function membersMix(ms, hid = 'mb-mix') {
  let rowD = '위원회', colD = '정당';
  const sel = (id, v) => `<select class="f" id="${id}" style="max-width:160px;display:inline-block">${Object.keys(DIMS).map(k => `<option${k === v ? ' selected' : ''}>${k}</option>`).join('')}</select>`;
  fill(hid, `<section class="card"><h2>구성 분석 <small>두 기준으로 299명을 나눠 봅니다</small></h2>
    <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">${sel('rd', rowD)}<span class="sub">별로</span>${sel('cd', colD)}<span class="sub">비율</span></div>
    <div id="mix" style="margin-top:12px"></div></section>`);
  // 파스텔 팔레트: 정당은 파스텔 정당색, 그 밖의 구분은 파스텔 순환색
  const PASTEL_P = {'더불어민주당':'#8ebcff','국민의힘':'#ff9ca5','조국혁신당':'#8de0e8','개혁신당':'#ffc18f','진보당':'#f4a2c0','기본소득당':'#91e6d5','사회민주당':'#f6d987','무소속':'#c4cad4'};
  const palette = ['#8ebcff', '#91e6d5', '#f6d987', '#f4a2c0', '#c9a7ff', '#ffc27a', '#8de0e8', '#c4cad4', '#ff9ca5', '#d4f1a0'];
  const draw = () => {
    const rf = DIMS[rowD], cf = DIMS[colD];
    const cols = [...new Set(ms.map(cf))].sort((a, b) => colD === '정당' ? pord(a) - pord(b) : String(a).localeCompare(String(b), 'ko'));
    const color = (c, i) => colD === '정당' ? (PASTEL_P[c] || '#c9a7ff') : palette[i % palette.length];
    const rows = {};
    ms.forEach(m => { const r = rf(m); (rows[r] = rows[r] || []).push(m); });
    const rk = Object.keys(rows).sort((a, b) => rows[b].length - rows[a].length);
    fill('mix', `<div class="legend" style="margin-bottom:8px">${cols.map((c, i) => `<span><i style="background:${color(c, i)}"></i>${esc(c)}</span>`).join('')}</div>` +
      rk.map(r => {
        const list = rows[r];
        return `<div class="brow mix-row" style="align-items:center"><span class="l" title="${esc(r)}">${esc(r)}</span><div class="stack" style="flex:1;margin:0;height:14px">${cols.map((c, i) => {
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
  const fill = guardFill();
  const ms = await members();
  const m = ms.find(x => x.MONA_CD === mona);
  if (!m) return notFound('의원');
  remember(`#/member/${E(mona)}`, `${m.HG_NM} 의원`);
  const c0 = m.CMIT_LIST[0];
  // 약력은 한 카드에 접어 둔다 (의정 활동을 먼저 보이도록). 첫 묶음만 펼친다.
  const secs = memSections(m.MEM_TITLE);
  const cv = secs.length ? `<div class="cvin">${secs.map((s, i) => `<details class="fold"${i === 0 ? ' open' : ''}><summary>${esc(s.h)} <small class="sub">${s.items.length}</small></summary><ul class="cv">${s.items.map(x => `<li>${esc(x)}</li>`).join('')}</ul></details>`).join('')}</div>` : '';
  app.innerHTML = `<div class="fade-in">${crumb([{ l: '국회', n: '22대', h: '#/' }, { l: '정당', n: m.POLY_NM, h: `#/members?p=${E(m.POLY_NM)}` }, ...(c0 ? [{ l: '위원회', n: shortCmit(c0), h: `#/cmit/${E(c0)}` }] : []), { l: '의원', n: m.HG_NM }])}
    <section class="card"><div class="prof">${ava(m, 128)}<div><h2 class="page-h" style="margin:0">${esc(m.HG_NM)} <small class="sub">${esc(m.HJ_NM)}</small></h2>
      <div class="m sub"><span style="color:${pc(m.POLY_NM)};font-weight:700">${esc(m.POLY_NM)}</span> · ${esc(m.ORIG_NM)} · ${esc(m.REELE_GBN_NM)}</div></div></div>
      <div class="chips">${m.CMIT_LIST.map(c => `<a href="#/cmit/${E(c)}">${esc(c)}</a>`).join('')}</div>
      <dl class="dl"><dt>당선 대수</dt><dd>${esc(m.UNITS)}</dd><dt>선거구 구분</dt><dd>${esc(m.ELECT_GBN_NM)}</dd><dt>영문 이름</dt><dd>${esc(nz(m.ENG_NM))}</dd><dt>지역구</dt><dd>${esc(m.ORIG_NM)}</dd><dt>성별·출생</dt><dd>${esc(m.SEX_GBN_NM)} · ${esc(m.BTH_DATE)}${nz(m.BTH_GBN_NM) ? ' (' + esc(m.BTH_GBN_NM) + ')' : ''}</dd>${nz(m.JOB_RES_NM) ? `<dt>직책</dt><dd>${esc(m.JOB_RES_NM)}</dd>` : ''}</dl>${cv ? `<div class="cvclip" id="cvclip">${cv}</div><button type="button" class="cvmore" id="cvmore" aria-expanded="false">약력 펼쳐 보기</button>` : ''}</section>
    <section class="card" id="mpol"><h2 class="sec-h">정책 활동 <small>22대 의정보고서·정책세미나·정책자료집</small><a class="more" href="#/policy?q=${E(m.HG_NM)}">정책 메뉴에서 보기 ›</a></h2><div id="mpolb">${skel(4)}</div></section>
    <div class="kpis" id="mk">${skel(1)}</div>
    <section class="card"><h2 class="sec-h">한눈에 보기 <small>국회의원 가운데 위치 · 바깥일수록 높음</small></h2><div id="mradar">${skel(4)}</div><p class="how">각 꼭짓점은 22대 현직 의원 가운데 이 의원이 어디쯤인지(백분위)입니다. 회색은 같은 정당 의원들의 평균입니다.</p></section>
    <section class="card" style="margin-top:14px"><h2 class="sec-h">본회의 표결 성향 <small>22대 전체 표결 기준</small></h2><div id="mstrip">${skel(3)}</div></section>
    <div class="grid2" style="margin-top:14px">
      <section class="card"><h2 class="sec-h">최근 본회의 표결 <small>최근 10건</small></h2><div id="mvote">${skel(5)}</div></section>
      <section class="card"><h2 class="sec-h">대표발의 법안 <small id="mbn"></small></h2><div id="mtrend"></div><div id="mbcm"></div><div id="mbill">${skel(5)}</div></section>
    </div>
    <section class="card"><h2>같은 위원회 의원 <small>${esc(c0 || '')}</small></h2><div class="chips">${c0 ? ms.filter(x => x !== m && x.CMIT_LIST.includes(c0)).sort((a, b) => pord(a.POLY_NM) - pord(b.POLY_NM))
      .map(x => `<a href="#/member/${E(x.MONA_CD)}" style="border-color:${pc(x.POLY_NM)}">${ava(x, 18, true)}${esc(x.HG_NM)}</a>`).join('') : ''}</div></section>
    <p class="notice">출처: 열린국회정보 국회의원 인적사항·발의법률안·본회의 표결정보</p></div>`;
  document.getElementById('cvmore')?.addEventListener('click', e => { const o = document.getElementById('cvclip').classList.toggle('open'); e.currentTarget.textContent = o ? '약력 접기' : '약력 펼쳐 보기'; e.currentTarget.setAttribute('aria-expanded', o); });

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

  // 22대 전체 표결·발의 집계 (매일 갱신되는 정적 자료)
  votesData().then(V => {
    const me = V.byCode[mona], st = V.stat[mona];
    if (!me || !st || !st.on) { fill('mstrip', '<p class="sub">표결 기록이 아직 없습니다.</p>'); return; }
    const peers = ms.map(x => V.stat[x.MONA_CD]).filter(t => t && t.on >= 20);
    fill('mstrip', `<div class="kpis" style="margin-bottom:10px"><div class="kpi"><b>${fmt(st.on)}</b><span>표결 수</span></div><div class="kpi"><b style="color:var(--yes)">${fmt(st.Y)}</b><span>찬성</span></div><div class="kpi"><b style="color:var(--no)">${fmt(st.N)}</b><span>반대</span></div><div class="kpi"><b style="color:var(--abs)">${fmt(st.A)}</b><span>기권</span></div><div class="kpi"><b style="color:var(--sub)">${fmt(st['-'])}</b><span>불참</span></div></div>`
      + rankStrip(peers.map(t => t.attend), st.attend, { label: '출석률', gl: '출석률', color: pc(m.POLY_NM) })
      + rankStrip(peers.map(t => t.loyal), st.loyal, { label: '당 다수 의견과 같은 선택', gl: '당 다수 의견', color: pc(m.POLY_NM) })
      + `<p class="notice">점 하나가 의원 한 명입니다. 세로선은 중앙값. '당 다수 의견'은 같은 정당 의원들이 가장 많이 고른 선택으로, 공식 당론과 다를 수 있습니다. 표결 ${fmt(V.all.length)}건 가운데 의원별 기록 ${fmt(V.bills.length)}건 반영 · 갱신 ${esc(V.updated)}</p>`);
    DL.mvotes = () => downloadCSV(`${m.HG_NM}_본회의_표결`, ['처리일', '의안명', '결과', '이 의원의 선택', '당 다수 의견'],
      V.bills.filter(b => b.v[me.i] && b.v[me.i] !== ' ').map(b => [b.dt, b.nm, b.res, V.stat && { Y: '찬성', N: '반대', A: '기권', '-': '불참' }[b.v[me.i]], { Y: '찬성', N: '반대', A: '기권' }[b.line[me.p]] || '']));
    const pm = {}; V.bills.forEach(b => { const c = b.v[me.i]; if (!c || c === ' ') return; const k = ym(b.dt); const a = pm[k] = pm[k] || [0, 0]; a[1]++; if (c !== '-') a[0]++; });
    const pl = Object.keys(pm).sort();
    document.getElementById('mstrip').insertAdjacentHTML('beforeend', `<h3 class="h3">달마다 본회의 표결 참여율</h3><div id="mpart"></div><div class="toolbar">${dlBtn('mvotes', '이 의원의 전체 표결 CSV')}</div>`);
    lineChart('mpart', pl, [{ name: '참여율(%)', color: pc(m.POLY_NM), values: pl.map(k => Math.round(pm[k][0] / pm[k][1] * 100)) }], { h: 140, max: 100, label: '달마다 표결 참여율', fmtX: (l, full) => full ? `${l.slice(0, 4)}년 ${+l.slice(5)}월` : `${l.slice(2, 4)}.${l.slice(5)}` });
  }).catch(() => fill('mstrip', '<p class="sub">표결 집계를 준비하고 있습니다.</p>'));
  memberPolicy(m, fill);
  memberRadar(m, ms, fill);
  billsLite().then(B => {
    const labels = months('2024-05', ym(todayKST()));
    const mm = {}; B.rows.forEach(r => { if (r.mona === mona) mm[ym(r.dt)] = (mm[ym(r.dt)] || 0) + 1; });
    const vals = labels.map(l => mm[l] || 0);
    if (vals.some(Boolean)) lineChart('mtrend', labels, [{ name: '달마다 대표발의', color: pc(m.POLY_NM), values: vals }], { h: 150, fmtX: (l, full) => full ? `${l.slice(0, 4)}년 ${+l.slice(5)}월` : `${l.slice(2, 4)}.${l.slice(5)}` });
    // 대표발의 법안이 어느 위원회로 갔나 (관심 분야) + 위원회별 가결 비율
    const cm = {}; B.rows.forEach(r => { if (r.mona === mona && r.cm) { const c = cm[r.cm] = cm[r.cm] || [0, 0]; c[0]++; if (/가결|대안반영|수정안반영/.test(r.res || '')) c[1]++; } });
    const top = Object.entries(cm).sort((a, b) => b[1][0] - a[1][0]).slice(0, 5), mx = top[0]?.[1][0] || 1;
    if (top.length) fill('mbcm', `<h3 class="h3">어느 위원회로 갔나 <small class="sub">대표발의 법안 소관 위원회, 진한 부분은 반영·가결</small></h3>${top.map(([c, [n, ok]]) => `<a class="brow" href="#/cmit/${E(c)}"><span class="l">${esc(shortCmit(c))}</span><div class="bar"><i data-w="${pct(n, mx)}" style="background:color-mix(in srgb,${pc(m.POLY_NM)} 35%,transparent)"></i><i class="ok" data-w="${pct(ok, mx)}" style="background:${pc(m.POLY_NM)}"></i></div><b>${fmt(n)}</b></a>`).join('')}`);
  }).catch(() => { });

  const [b] = await Promise.all([billP, voteP]);
  let lead = null;
  try { lead = (await billsLite()).rows.filter(r => r.mona === mona); } catch (e) { }
  const passed = lead ? lead.filter(r => /가결/.test(r.res)).length : null;
  fill('mk', `<div class="kpi g"><b data-count="${lead ? lead.length : b?.lead || 0}">${fmt(lead ? lead.length : b?.lead)}</b><span>대표발의 법안</span></div>
    <div class="kpi"><b>${passed == null ? '-' : fmt(passed)}</b><span>그 가운데 가결</span></div>
    <div class="kpi"><b data-count="${b?.total || 0}">${fmt(b?.total)}</b><span>공동발의 포함</span></div>`);
}

/* ================= 3. 법안 ================= */
// 법안 흐름 단계: 누르면 아래 목록이 그 단계의 법안으로 바뀐다 (단계별 목록 API, 전체 건수도 같은 API)
const BFLOW = [
  { k: 'all', label: '발의', code: 'TVBPMBILL11', sub: '접수된 의안' },
  { k: 'pend', label: '심사 중', code: 'nwbqublzajtcqpdae', sub: '계류 의안' },
  { k: 'done', label: '처리 완료', code: 'nzpltgfqabtcpsmai', sub: '심사 종결' },
  { k: 'ref', label: '본회의 부의', code: 'nayjnliqaexiioauy', sub: '상정 대기' },
  { k: 'plen', label: '본회의 처리', code: 'nxjuyqnxadtotdrbw', sub: '본회의 의결' },
];
const bstage = s => BFLOW.find(x => x.k === s) || BFLOW[0];
async function viewBills(qp) {
  const fill = guardFill();
  const page = Math.max(1, +(qp.get('page') || 1));
  const q = qp.get('q') || '', cm = qp.get('c') || '', mn = qp.get('m') || '', st = bstage(qp.get('s'));
  const keep = { ...(q && { q }), ...(cm && { c: cm }), ...(mn && { m: mn }), ...(st.k !== 'all' && { s: st.k }) };
  const hrefOf = o => { const p = new URLSearchParams({ ...keep, ...o }); [...p].forEach(([k, v]) => !v && p.delete(k)); return '#/bills' + (p.toString() ? '?' + p : ''); };
  app.innerHTML = `<div class="fade-in">${crumb([{ l: '국회', n: '22대', h: '#/' }, { l: '법안', n: '찾기', h: q || cm || mn || st.k !== 'all' ? '#/bills' : '' }, ...(st.k !== 'all' ? [{ l: '단계', n: st.label }] : []), ...(cm ? [{ l: '위원회', n: shortCmit(cm) }] : []), ...(mn ? [{ l: '소관부처', n: mn }] : []), ...(q ? [{ l: '검색', n: q }] : [])])}
    <h2 class="page-h">법안 찾기</h2>
    <form id="bf"><input class="f" id="bq" placeholder="법안 이름 (예: 연금, 기후)" value="${esc(q)}" enterkeyhint="search"></form>
    <div class="bfilt" id="bfilt"><div id="bc">${skel(1)}</div><div id="bm">${skel(1)}</div></div>
    <section class="card" style="padding-top:6px"><h2 class="sec-h" style="margin-top:10px"><span id="bn">불러오는 중…</span><small id="bns">${esc(st.label)}${mn ? ' · ' + esc(mn) : ''} · 최근 발의순 · 누르면 진행 단계·표결까지</small></h2><div id="blist">${skel(8)}</div><div class="pager" id="bpg"></div><div class="toolbar tb-end">${dlBtn('bills', '검색 결과 CSV (최대 500건)')}</div></section>
    <section class="card bill-totals" aria-label="22대 국회 법안 발의·처리·계류 현황">
      <div class="bill-total"><span>발의 총수</span><strong id="bt-total">—</strong><small>제22대 국회 접수 의안</small></div><div class="bill-op">−</div>
      <div class="bill-total done"><span>처리 총수</span><strong id="bt-done">—</strong><small>처리일 기재 의안</small></div><div class="bill-op">=</div>
      <div class="bill-total pending"><span>계류 중</span><strong id="bt-pending">—</strong><small>처리일 미기재 의안</small></div>
      <p class="bill-formula" id="bt-formula">발의 총수 − 처리 총수 = 계류 중 법안</p>
    </section>
    <section class="card bflow"><h2 class="sec-h">법안 흐름<small>단계를 누르면 아래 목록이 그 단계의 법안으로 바뀝니다</small></h2><div class="steps s5" id="bflow">${skel(1)}</div><p class="sub bflow-note" id="bflown"></p></section>
    <section class="card"><h2 class="sec-h">처리기간 차트<small>발의부터 처리까지 걸린 날짜</small></h2><div id="bdurvl">${skel(3)}</div></section>
    <section class="card"><h2 class="sec-h">법안 흐름 차트<small>월별 발의·소관위원회·발의주체→위원회→처리결과</small></h2><div id="btrendvl">${skel(3)}</div></section>
    <section class="card"><h2 class="sec-h">정책 키워드 <small>법안명에 키워드가 든 건수</small></h2><div id="bkeyvl">${skel(3)}</div></section>
    <section class="card"><h2 class="sec-h">22대 법안은 어떻게 되었나 <small>지금까지 들어온 의안 전체</small></h2><div id="bfate">${skel(3)}</div><h3 class="h3">누가 내서, 어느 위원회를 거쳐, 어떻게 끝났나</h3><p class="how">띠 굵기는 법안 수입니다. 띠나 막대에 손가락을 대면 숫자가 나옵니다.</p><div id="bsankey">${skel(4)}</div></section><section class="bill-extras" id="bill-extras"><h2 class="sec-h">관심 의제, 국회 분석보고서</h2><div id="bill-extras-body"><p class="sub">추가 분석 기능을 불러오는 중입니다…</p></div></section></div>`;
  billFlow(st.k, hrefOf);
  import('./visual-lab.js?v=20261208-ab3').then(async m => { await m.renderBillTrendBox(document.getElementById('btrendvl')); await m.renderDurationBox(document.getElementById('bdurvl')); await m.renderBillKeywordBox(document.getElementById('bkeyvl')); }).catch(() => {});
  import('./deep-insights.js?v=20261207-billx2').then(m => m.renderBillExtras(document.getElementById('bill-extras-body'))).catch(() => {});
  billsLite().then(B => {
    const total=B.rows.length, processed=B.rows.filter(r=>r.pdt).length, pending=total-processed;
    const put=(id,n)=>{const el=document.getElementById(id);if(el)el.textContent=fmt(n)+'건';};
    put('bt-total',total);put('bt-done',processed);put('bt-pending',pending);
    const formula=document.getElementById('bt-formula');
    if(formula)formula.textContent=fmt(total)+'건 − '+fmt(processed)+'건 = '+fmt(pending)+'건 · 처리일 미기재를 계류로 집계';
    const t = {}; B.rows.forEach(r => { const k = r.res || '계류'; t[k] = (t[k] || 0) + 1; });
    const order = Object.entries(t).sort((a, b) => b[1] - a[1]);
    const col = k => /대안반영|수정안반영/.test(k) ? 'var(--st-alt)' : /가결/.test(k) ? 'var(--st-pass)' : /부결|폐기|철회/.test(k) ? 'var(--st-fail)' : '#5a6880';
    fill('bfate', `<div class="stack" style="height:16px">${order.map(([k, v]) => `<i data-w="${(v / B.rows.length * 100).toFixed(2)}" style="background:${col(k)}" title="${esc(k)} ${fmt(v)}건"></i>`).join('')}</div>
      ${order.slice(0, 8).map(([k, v]) => `<div class="brow"><span class="l">${GLOSS[k] ? g(k) : esc(k)}</span><div class="bar"><i data-w="${(v / order[0][1] * 100).toFixed(1)}" style="background:${col(k)}"></i></div><b>${fmt(v)}</b><small class="sub num" style="flex:0 0 44px;text-align:right">${(v / B.rows.length * 100).toFixed(1)}%</small></div>`).join('')}
      <p class="how">'대안반영폐기'는 비슷한 법안 여러 개가 위원회 대안 하나로 합쳐진 것입니다. 갱신 ${esc(B.updated)}</p>`);
    g2BillSankey('bsankey', B);
  }).catch(() => fill('bfate', '<p class="sub">집계를 준비하고 있습니다.</p>'));
  document.getElementById('bf').onsubmit = e => { e.preventDefault(); location.hash = hrefOf({ q: document.getElementById('bq').value.trim(), page: '' }); };
  cmitStats().then(cs => {
    const copts = [{ v: '', t: '전체' }, ...cs.filter(c => c.rsvt > 0).sort((a, b) => b.rcp - a.rcp).map(c => ({ v: c.name, t: `${c.short} (${fmt(c.rcp)}건)` }))];
    const ccur = copts.find(o => o.v === (cm || '')) || copts[0];
    fill('bc', `<label class="sub" for="csel">상임위원회 (소관위)</label><select class="f cs-d" id="csel">${copts.map(o => `<option value="${esc(o.v)}" ${o.v === ccur.v ? 'selected' : ''}>${esc(o.t)}</option>`).join('')}</select><details class="cs-m" id="csm"><summary>${esc(ccur.t)}</summary><ul>${copts.map(o => `<li><button type="button" data-v="${esc(o.v)}" aria-pressed="${o.v === ccur.v}">${esc(o.t)}</button></li>`).join('')}</ul></details>`);
    document.getElementById('csel').onchange = e => { location.hash = hrefOf({ c: e.target.value, page: '' }); };
    document.querySelectorAll('#csm button').forEach(b => b.onclick = () => { location.hash = hrefOf({ c: b.dataset.v, page: '' }); });
  }).catch(() => fill('bc', ''));
  // 소관부처: 법안명 → 법령명 → 법제처 소관부처 (data/bill_ministry.json.gz, 매일 갱신)
  const MP = loadGz('bill_ministry');
  MP.then(D => {
    const cnt = {};
    D.rows.forEach(r => D.dicts.m[r[6]].split(',').map(s => s.trim()).filter(Boolean).forEach(s => cnt[s] = (cnt[s] || 0) + 1));
    const names = Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a]);
    const mopts = [{ v: '', t: '전체' }, ...names.map(n => ({ v: n, t: `${n} (${fmt(cnt[n])}건)` }))];
    const mcur = mopts.find(o => o.v === (mn || '')) || mopts[0];
    fill('bm', `<label class="sub" for="msel">소관부처 <small>${names.length}곳</small></label><select class="f cs-d" id="msel">${mopts.map(o => `<option value="${esc(o.v)}" ${o.v === mcur.v ? 'selected' : ''}>${esc(o.t)}</option>`).join('')}</select><details class="cs-m" id="msm"><summary>${esc(mcur.t)}</summary><ul>${mopts.map(o => `<li><button type="button" data-v="${esc(o.v)}" aria-pressed="${o.v === mcur.v}">${esc(o.t)}</button></li>`).join('')}</ul></details>`);
    document.getElementById('msel').onchange = e => { location.hash = hrefOf({ m: e.target.value, page: '' }); };
    document.querySelectorAll('#msm button').forEach(b => b.onclick = () => { location.hash = hrefOf({ m: b.dataset.v, page: '' }); });
  }).catch(() => fill('bm', `<label class="sub">소관부처</label><p class="sub" style="margin:4px 0 0">소관부처 자료를 준비하고 있습니다. 매일 아침 갱신됩니다.</p>`));
  try {
    let total, rows;
    if (mn) {
      // 저장된 매핑에서 거른다. 단계는 처리결과로 맞춘다 (계류=결과 없음, 처리 완료=결과 있음, 본회의 처리=가결·부결).
      const D = await MP, C = D.dicts.c, R = D.dicts.r;
      const mi = new Set(D.dicts.m.map((s, i) => s.split(',').map(x => x.trim()).includes(mn) ? i : -1).filter(i => i >= 0));
      const PLEN = new Set(['원안가결', '수정가결', '부결']);
      const okStage = r => st.k === 'pend' ? !R[r[5]] : st.k === 'done' ? !!R[r[5]] : st.k === 'plen' ? PLEN.has(R[r[5]]) : true;
      const hits = D.rows.filter(r => mi.has(r[6]) && (!q || r[1].includes(q)) && (!cm || C[r[4]] === cm) && okStage(r));
      const asBill = r => ({ BILL_ID: r[0], BILL_NAME: r[1], PROPOSE_DT: r[2], PROPOSER: r[3], CURR_COMMITTEE: C[r[4]], PROC_RESULT_CD: R[r[5]] });
      total = hits.length;
      rows = hits.slice((page - 1) * 20, page * 20).map(asBill);
      DL.bills = () => downloadCSV('22대_법안_' + mn + (st.k !== 'all' ? '_' + st.label : '') + (cm ? '_' + cm : '') + (q ? '_' + q : ''), ['발의일', '의안명', '제안자', '소관위', '처리결과', '소관부처', 'BILL_ID'],
        hits.slice(0, 5000).map(r => [r[2], r[1], r[3], C[r[4]], R[r[5]], D.dicts.m[r[6]], r[0]]));
      fill('bns', `${esc(st.k === 'ref' ? '전체 단계' : st.label)} · ${esc(mn)} · 최근 발의순 · 소관부처 자료 ${esc(D.updated || '')}`);
      if (st.k === 'ref') fill('bflown', '본회의 부의(상정 대기) 단계는 소관부처와 함께 거를 수 없어, 이 부처의 전체 법안을 보여 줍니다.');
    } else {
      const p = { AGE: 22, pSize: 20, pIndex: page };
      if (q) p.BILL_NAME = q;
      if (cm) p.CURR_COMMITTEE = cm;
      ({ total, rows } = await api(st.code, p));
      DL.bills = async () => { const { rows: all } = await apiAll(st.code, { AGE: 22, ...(q && { BILL_NAME: q }), ...(cm && { CURR_COMMITTEE: cm }) }, 5);
        downloadCSV('22대_법안' + (st.k !== 'all' ? '_' + st.label : '') + (cm ? '_' + cm : '') + (q ? '_' + q : ''), ['발의일', '의안명', '제안자', '발의주체', '소관위', '처리결과', '처리일', 'BILL_ID'], all.map(b => [nz(b.PROPOSE_DT), nz(b.BILL_NAME), nz(b.PROPOSER), nz(b.PROPOSER_KIND), nz(b.CURR_COMMITTEE), nz(b.PROC_RESULT_CD), nz(b.PROC_DT), nz(b.BILL_ID)])); };
    }
    fill('bn', `${fmt(total)}건`);
    // 2열로 4건만 보여 주고, 더 보기를 누르면 이 쪽 목록이 펼쳐진다
    const LIM = 4;
    fill('blist', rows.length ? `<div class="bl2" id="bl2">${rows.map(billItem).join('')}</div>${rows.length > LIM ? `<button type="button" class="btn bl2-more" id="blmore" aria-expanded="false">더 보기 (${rows.length - LIM}건)</button>` : ''}` : '<p class="sub">조건에 맞는 법안이 없습니다.</p>');
    if (rows.length > LIM) {
      const g = document.getElementById('bl2');
      [...g.children].slice(LIM).forEach(x => x.classList.add('hid'));
      document.getElementById('blmore').onclick = e => { const o = g.classList.toggle('open'); e.currentTarget.textContent = o ? '접기' : `더 보기 (${rows.length - LIM}건)`; e.currentTarget.setAttribute('aria-expanded', o); };
    }
    const pages = Math.max(1, Math.ceil(total / 20));
    fill('bpg', `<button class="btn" id="pp" ${page <= 1 ? 'disabled' : ''}>‹ 이전</button><span class="sub num">${page} / ${fmt(pages)}</span><button class="btn" id="pn" ${page >= pages ? 'disabled' : ''}>다음 ›</button>`);
    document.getElementById('pp').onclick = () => { location.hash = hrefOf({ page: page - 1 }); };
    document.getElementById('pn').onclick = () => { location.hash = hrefOf({ page: page + 1 }); };
  } catch (e) { fill('blist', fail(mn ? '소관부처 자료를 아직 불러올 수 없습니다. 매일 아침 갱신됩니다.' : '법안 자료를 불러오지 못했습니다.')); }
}

/* 법안 흐름: 단계별 목록 API의 전체 건수(list_total_count)를 그대로 씀 */
async function billFlow(cur, hrefOf) {
  const res = await Promise.allSettled(BFLOW.map(x => api(x.code, { AGE: 22, pSize: 1, pIndex: 1 })));
  fill('bflow', BFLOW.map((x, i) => {
    const n = res[i].status === 'fulfilled' ? res[i].value.total : null;
    return `<a class="step ${n ? 'done' : ''} ${x.k === cur ? 'on' : ''}" href="${hrefOf({ s: x.k === 'all' ? '' : x.k, page: '' })}"><b>${x.label}</b><span class="n"${n == null ? '' : ` data-count="${n}"`}>${n == null ? '-' : fmt(n)}</span><small>${x.sub}</small></a>`;
  }).join(''));
  fill('bflown', res.every(r => r.status === 'rejected')
    ? '흐름 건수를 불러오지 못했습니다.'
    : '법사위 심사·정부 이송·공포 단계는 국회가 단계별 숫자를 따로 공개하지 않아 이 흐름에서 뺐습니다. 숫자는 열린국회정보 전체 목록 기준입니다.');
}
const STEPS = [
  ['발의', d => d.PPSL_DT], ['소관위 심사', d => d.JRCMIT_PROC_DT || d.JRCMIT_PRSNT_DT, d => d.JRCMIT_PROC_RSLT],
  ['법사위', d => d.LAW_PROC_DT || d.LAW_PRSNT_DT, d => d.LAW_PROC_RSLT], ['본회의', d => d.RGS_RSLN_DT, d => d.RGS_CONF_RSLT],
  ['정부 이송', d => d.GVRN_TRSF_DT], ['공포', d => d.PROM_DT, d => d.PROM_NO ? '제' + d.PROM_NO + '호' : ''],
];
async function viewBill(id) {
  const fill = guardFill();
  app.innerHTML = `<div class="fade-in" id="bwrap">${skel(6)}</div>`;
  let d;
  try { d = (await api('BILLINFODETAIL', { BILL_ID: id })).rows[0]; } catch (e) { }
  if (!d) { fill('bwrap', fail('법안 정보를 찾지 못했습니다.')); return; }
  for (const k in d) d[k] = nz(d[k]);
  remember(`#/bill/${E(id)}`, d.BILL_NM.length > 26 ? d.BILL_NM.slice(0, 26) + '…' : d.BILL_NM);
  const done = STEPS.map(s => !!s[1](d));
  const lastDone = done.lastIndexOf(true);
  const allR = d.JRCMIT_PROC_RSLT + d.RGS_CONF_RSLT + d.LAW_PROC_RSLT;
  const ended = /폐기|부결|철회/.test(allR);
  const merged = /대안반영|수정안반영/.test(allR);
  // 지금 어디까지 왔는지 한 문장으로
  const now = d.PROM_DT ? `공포되어 법이 되었습니다 (${d.PROM_DT}).` : d.GVRN_TRSF_DT ? '본회의를 통과해 정부로 보내졌습니다. 공포를 기다립니다.'
    : /가결/.test(d.RGS_CONF_RSLT) ? '본회의를 통과했습니다.' : merged ? '비슷한 법안들과 합쳐진 위원회 대안에 내용이 담겼습니다. 대안의 진행은 위원회 대안 법안에서 볼 수 있습니다.'
    : ended ? `${allR.match(/부결|철회|폐기/)?.[0] || '종료'}로 끝났습니다.` : lastDone <= 0 ? '소관 위원회 심사를 기다리고 있습니다.' : `${STEPS[lastDone + 1]?.[0] || '다음'} 단계를 기다리고 있습니다.`;
  const cm = d.JRCMIT_NM;
  fill('bwrap', `${crumb([{ l: '국회', n: '22대', h: '#/' }, { l: '법안', n: '찾기', h: '#/bills' }, ...(cm ? [{ l: '소관위', n: shortCmit(cm), h: `#/cmit/${E(cm)}` }] : []), { l: '법안', n: d.BILL_NO }])}
    <section class="card"><div class="m sub"><span class="tag">${esc(d.PPSR_KIND || '발의')}</span> 의안번호 ${esc(d.BILL_NO)} · ${esc(d.PPSL_SESS)}회 ${ended ? statusTag({ PROC_RESULT_CD: d.JRCMIT_PROC_RSLT || d.RGS_CONF_RSLT }) : ''}</div>
      <div class="bhead"><div id="blead"></div><div class="bhead-t">
        <h2 class="page-h">${esc(d.BILL_NM)}</h2>
        <div class="m sub">제안 ${esc(d.PPSR)} · ${esc(d.PPSL_DT)}</div></div></div>
      <p class="nowline">${esc(now)}</p>
      <div class="steps" style="margin-top:14px">${STEPS.map((s, i) => `<div class="step ${done[i] ? 'done' : ''} ${!ended && i === lastDone + 1 ? 'now' : ''}"><b>${s[0] === '법사위' ? g('법사위') : s[0] === '소관위 심사' ? g('소관위', '소관위 심사') : s[0]}</b>${esc(s[1](d) || (i === lastDone + 1 && !ended ? '진행 중' : ''))}${s[2] && s[2](d) ? `<br>${esc(s[2](d))}` : ''}</div>`).join('')}</div>
      ${d.RGS_CONF_NM ? `<p class="sub">본회의: ${esc(d.RGS_CONF_NM)}</p>` : ''}${d.PROM_LAW_NM ? `<p class="sub">공포 법률: ${esc(d.PROM_LAW_NM)}</p>` : ''}
      <p><a class="btn" href="https://likms.assembly.go.kr/bill/billDetail.do?billId=${E(id)}" target="_blank" rel="noopener">의안정보시스템 원문 ›</a></p></section>
    <section class="card"><h2>제안이유 및 주요내용</h2>
      <div id="bsummary">${skel(3)}</div>
      <div id="billreceipt" class="bill-receipt"></div>
      <div id="billattachments"><p class="sub">국회 원문 첨부파일을 확인하고 있습니다…</p></div>
      <div id="billpdf" class="bill-pdf-viewer" hidden><iframe id="billpdf-frame" title="법률안 원문 PDF" loading="lazy"></iframe></div>
    </section>
    <section class="card" id="bvote"><h2>본회의 표결</h2>${skel(4)}</section>
    <div class="grid2"><section class="card"><h2>제안자</h2><div id="bppsr">${skel(3)}</div></section>
      <section class="card"><h2>위원회 심사 이력</h2><div id="bjudge">${skel(3)}</div></section></div>
    <section class="card"><h2>관련 회의록</h2><div id="bconf">${skel(3)}</div></section>
    <p class="notice">출처: 열린국회정보 의안 상세정보·제안자정보·위원회 심사 회의정보·의안별 회의록·국회의원 본회의 표결정보</p>`);

  // 국회 의안정보시스템 원문 상세에서 접수정보·제안이유·첨부파일을 함께 수집한다.
  fetch(`${W}/bill-detail?billId=${encodeURIComponent(d.BILL_ID)}`)
    .then(r => { if (!r.ok) throw new Error('bill detail unavailable'); return r.json(); })
    .then(info => {
      const root = document.getElementById('bsummary');
      const receipt = document.getElementById('billreceipt');
      const files = document.getElementById('billattachments');
      if (!root || !receipt || !files) return;
      const meta = [
        ['의안번호', info.billNo], ['제안일자', info.proposalDate],
        ['제안자', info.proposer], ['제안회기', info.session]
      ].filter(x => x[1]);
      receipt.innerHTML = meta.length
        ? '<div class="bill-receipt-grid">' + meta.map(x => '<div><small>' + esc(x[0]) + '</small><b>' + esc(x[1]) + '</b></div>').join('') + '</div>'
        : '';
      if (info.proposalReason) {
        const reason = String(info.proposalReason);
        const longReason = reason.length > 720;
        root.innerHTML = '<div class="bill-reason-text' + (longReason ? ' is-collapsed' : '') + '"></div>' +
          '<div class="bill-reason-actions"><button class="btn" id="bill-reason-toggle" type="button" aria-expanded="' + (!longReason) + '"' + (longReason ? '' : ' hidden') + '>전체 내용 펼치기</button>' +
          '<button class="btn" id="bill-reason-copy" type="button">내용 복사</button></div>';
        root.querySelector('.bill-reason-text').textContent = reason;
        const toggle = document.getElementById('bill-reason-toggle');
        if (toggle) toggle.addEventListener('click', () => {
          const body = root.querySelector('.bill-reason-text');
          const expanded = toggle.getAttribute('aria-expanded') === 'true';
          body.classList.toggle('is-collapsed', expanded);
          toggle.setAttribute('aria-expanded', String(!expanded));
          toggle.textContent = expanded ? '전체 내용 펼치기' : '접기';
        });
        document.getElementById('bill-reason-copy')?.addEventListener('click', async e => {
          const button = e.currentTarget;
          try {
            if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(reason);
            else {
              const area = document.createElement('textarea'); area.value = reason;
              area.style.position = 'fixed'; area.style.opacity = '0'; document.body.appendChild(area);
              area.select(); document.execCommand('copy'); area.remove();
            }
            button.textContent = '복사 완료'; setTimeout(() => { if (button.isConnected) button.textContent = '내용 복사'; }, 1600);
          } catch { button.textContent = '복사 실패'; }
        });
      } else {
        root.innerHTML = '<p class="sub">국회 원문에서 제안이유 및 주요내용을 확인하지 못했습니다. 원문 링크에서 확인해 주세요.</p>';
      }
      const attachments = Array.isArray(info.attachments) ? info.attachments : [];
      if (!attachments.length) {
        files.innerHTML = '<p class="sub">이 의안에는 현재 확인 가능한 첨부파일이 없습니다.</p>';
        return;
      }
      const pdf = attachments.find(x => x.type === 'pdf');
      files.innerHTML = '<h3 class="sub">의안 원문 및 첨부파일</h3><div class="bill-attachment-list">' +
        attachments.map(x => '<a class="btn" href="' + esc(x.url) + '" target="_blank" rel="noopener" download>' + esc(x.filename) + ' ↓</a>').join('') +
        (pdf ? '<button class="btn" id="billpdf-open" type="button">PDF 미리보기</button>' : '') + '</div>';
      const openPdf = document.getElementById('billpdf-open');
      if (openPdf && pdf) openPdf.addEventListener('click', () => {
        const panel = document.getElementById('billpdf');
        const frame = document.getElementById('billpdf-frame');
        panel.hidden = false;
        if (!frame.src) frame.src = pdf.url + (pdf.url.includes('?') ? '&' : '?') + 'download=0';
        panel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      });
    })
    .catch(() => {
      const root = document.getElementById('bsummary');
      const files = document.getElementById('billattachments');
      if (root) root.innerHTML = '<p class="sub">국회 원문 상세정보를 불러오지 못했습니다. 잠시 후 다시 시도하거나 원문 사이트를 확인해 주세요.</p>';
      if (files) files.innerHTML = '';
    });

  apiAll('nojepdqqaweusdfbi', { AGE: 22, BILL_ID: id }).then(({ rows }) => {
    if (!rows.length) { fill('bvote', '<h2>본회의 표결</h2><p class="sub">아직 본회의 표결 기록이 없습니다.</p>'); return; }
    rows.sort((a, b) => pord(a.POLY_NM) - pord(b.POLY_NM) || a.HG_NM.localeCompare(b.HG_NM, 'ko'));
    const c = k => rows.filter(r => r.RESULT_VOTE_MOD === k).length;
    const by = {};
    rows.forEach(r => { const p = by[r.POLY_NM] = by[r.POLY_NM] || { 찬성: 0, 반대: 0, 기권: 0, 불참: 0, n: 0 }; p[r.RESULT_VOTE_MOD in p ? r.RESULT_VOTE_MOD : '불참']++; p.n++; });
    const odd = rows.filter(r => r.RESULT_VOTE_MOD === '반대' || r.RESULT_VOTE_MOD === '기권');
    DL.billvote = () => downloadCSV(`표결_${d.BILL_NO}_${d.BILL_NM}`, ['이름', '정당', '지역구', '선택'], rows.map(r => [r.HG_NM, r.POLY_NM, r.ORIG_NM, r.RESULT_VOTE_MOD]));
    fill('bvote', `<h2 class="sec-h">본회의 표결 <small>${esc(rows[0].VOTE_DATE?.slice(0, 8) || '')} · ${rows.length}명</small><span class="more">${dlBtn('billvote', '의원별 CSV')}</span></h2>
      ${hemicycle(rows.map(r => ({ c: VOTE[r.RESULT_VOTE_MOD] || VOTE.불참, h: `#/member/${E(r.MONA_CD)}`, t: `${r.HG_NM} · ${r.POLY_NM} · ${r.RESULT_VOTE_MOD}` })))}
      <div style="display:flex;justify-content:center">${voteLegend(c('찬성'), c('반대'), c('기권'), c('불참'))}</div>
      <div class="tbl" style="margin-top:12px"><table><tr><th>정당</th><th style="width:45%">찬반</th><th class="n">찬성</th><th class="n">반대</th><th class="n">기권</th><th class="n">불참</th></tr>
      ${Object.entries(by).sort((a, b) => b[1].n - a[1].n).map(([p, x]) => `<tr><td><a href="#/members?p=${E(p)}" style="color:${pc(p)};text-decoration:none;font-weight:700">${esc(p)}</a></td><td>${voteStack(x.찬성, x.반대, x.기권, x.불참)}</td><td class="n">${x.찬성}</td><td class="n">${x.반대}</td><td class="n">${x.기권}</td><td class="n">${x.불참}</td></tr>`).join('')}</table></div>
      ${odd.length ? `<h2 style="font-size:15px;margin-top:14px">반대·기권한 의원</h2><div class="chips">${odd.map(r => `<a href="#/member/${E(r.MONA_CD)}" style="border-color:${VOTE[r.RESULT_VOTE_MOD]}">${ava(r, 18, true)}${esc(r.HG_NM)} <small>${esc(r.POLY_NM)} · ${esc(r.RESULT_VOTE_MOD)}</small></a>`).join('')}</div>` : ''}`);
  }).catch(() => fill('bvote', '<h2>본회의 표결</h2>' + fail('표결 자료를 불러오지 못했습니다.')));

  apiAll('BILLINFOPPSR', { BILL_ID: id }, 3).then(async ({ rows }) => {
    if (!rows.length) { fill('bppsr', `<p>${esc(d.PPSR)}</p>`); return; }
    const ms = await members();
    const lead = rows.find(r => nz(r.REP_DIV) === '대표발의');
    if (lead) {
      const name = nz(lead.PPSR_NM), party = nz(lead.PPSR_POLY_NM);
      const cd = nz(lead.NASS_CD) || ms.find(m => m.HG_NM === name)?.MONA_CD || '';
      const mem = ms.find(m => m.MONA_CD === cd) || {};
      fill('blead', `<a class="blead-a" href="${cd ? '#/member/' + E(cd) : '#/members'}">${ava({ ...mem, MONA_CD: cd, HG_NM: name, POLY_NM: party }, 150)}<small>대표발의 · ${esc(name)}</small></a>`);
    }
    const ppl = rows.map(r => ({ n: nz(r.PPSR_NM), p: nz(r.PPSR_POLY_NM), rep: nz(r.REP_DIV) === '대표발의', role: nz(r.PPSR_ROLE), cd: nz(r.NASS_CD) || ms.find(m => m.HG_NM === nz(r.PPSR_NM))?.MONA_CD }))
      .sort((x, y) => (y.rep - x.rep) || pord(x.p) - pord(y.p));
    const fake = ppl.filter(x => x.p).map(x => ({ POLY_NM: x.p }));
    fill('bppsr', `<p class="sub">${ppl.length}명, ${esc(nz(rows[0].PPSR_CN))}</p>${fake.length ? voteStackParty(fake) : ''}
      <div class="chips">${ppl.map(x => x.cd ? `<a href="#/member/${E(x.cd)}" style="border-color:${pc(x.p)}">${ava({ MONA_CD: x.cd, HG_NM: x.n, POLY_NM: x.p }, 18, true)}${esc(x.n)}${x.rep ? ' <small>대표</small>' : x.role && x.role !== '발의자' ? ` <small>${esc(x.role)}</small>` : ''}</a>` : `<span class="tag">${esc(x.n)}</span>`).join('')}</div>`);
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
// 투표 지도 (국회지도에서 옮김). 표결 화면의 정당 결속도 아래 상자.
async function voteMapBox(id) {
  const box = document.getElementById(id);
  if (!box) return;
  try {
    const [vm, ms] = await Promise.all([voteMap(), members()]);
    box.innerHTML = `<input class="f vmq" id="vmq" type="search" placeholder="의원 이름으로 찾기" aria-label="투표 지도에서 의원 찾기" enterkeyhint="search"><div id="vmapg"></div><p class="how vmhint">${matchMedia('(pointer: fine)').matches ? '끌어서 확대, 두 번 눌러 원래대로. ' : ''}위의 정당 이름을 누르면 켜고 끕니다. 점을 누르면 의원 화면으로 갑니다.</p><p class="how" id="vmn"></p>`;
    let vmc = await g2VoteMap('vmapg', vm, ms), vt;
    document.getElementById('vmq').oninput = e => { clearTimeout(vt); vt = setTimeout(async () => { const q = e.target.value.trim(); if (vmc) { G2LIVE.delete(vmc); vmc.destroy(); } vmc = await g2VoteMap('vmapg', vm, ms, q); }, 250); };
    const by = {}; vm.pts.forEach(p => { const k = ms.find(m => m.MONA_CD === p.m.c)?.POLY_NM || p.m.p; by[k] = (by[k] || 0) + 1; });
    document.getElementById('vmn').innerHTML = `<span class="legend" style="display:inline-flex">${Object.keys(by).sort((a, b) => by[b] - by[a]).map(k => `<span><i style="background:${pc(k)}"></i>${esc(k)} ${by[k]}</span>`).join('')}</span><br>점 하나가 의원 한 명이고, 본회의 표결 ${fmt(vm.bills)}건에서 선택이 비슷할수록 가까이 놓였습니다. 가로축은 표결이 가장 크게 갈리는 방향(대체로 여야)이고, 세로축은 그다음으로 갈리는 방향입니다. 축 자체에 정치적 의미를 붙이지는 않습니다. 표결에 100번 이상 참여한 현직 의원만 표시합니다. 갱신 ${esc(vm.updated)}`;
  } catch (e) { box.innerHTML = fail('표결 집계를 불러오지 못했습니다.'); }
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
  const fill = guardFill();
  const mode = parts[1] || 'd';
  const tab = (k, n, h) => `<a href="${h}" class="${mode === k ? 'on' : ''}">${n}</a>`;
  app.innerHTML = `<div class="fade-in">${crumb([{ l: '국회', n: '22대', h: '#/' }, { l: '회의', n: mode === 'k' ? (KINDS.find(k => k[0] === parts[2])?.[1] || '종류별') : mode === 'v' ? '영상' : '날짜별' }])}
    <h2 class="page-h">회의·회의록</h2>
    <div class="chips scrollx">${tab('d', '날짜별 회의록', '#/meetings')}${KINDS.map(([c, n]) => `<a href="#/meetings/k/${c}" class="${parts[2] === c ? 'on' : ''}">${n}</a>`).join('')}${tab('v', '영상 목록', '#/meetings/v')}</div>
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
        <div class="m"><span>${esc(nz(r.SESS))} ${esc(nz(r.DGR))}</span><span>${esc(nz(r.CONF_KND))}</span></div></a>`).join('') || `<div class="empty"><p>22대 국회에서 올라온 ${esc(KINDS.find(k => k[0] === code)[1])} 회의록이 아직 없습니다.</p><a class="btn" href="#/meetings">날짜별 회의록 보기</a></div>`}
      <div class="pager" ${pages <= 1 ? 'hidden' : ''}><a class="btn" href="#/meetings/k/${code}?page=${page - 1}" ${page <= 1 ? 'style="visibility:hidden"' : ''}>‹ 이전</a><span class="sub">${page} / ${pages}</span><a class="btn" href="#/meetings/k/${code}?page=${page + 1}" ${page >= pages ? 'style="visibility:hidden"' : ''}>다음 ›</a></div></section>`);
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
  const fill = guardFill();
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
  Promise.all([
    api('VCONFBLLLIST', { CONF_ID: id, pSize: 100 }),
    api('VCONFBILLLIST', { CONF_ID: id, pSize: 100 })
  ]).then(([agenda, bills]) => {
    const norm = v => nz(v).replace(/^\s*\d+[.)\s]+/, '').replace(/[\sㆍ·.,:;()［］【】「」『』]/g, '').toLowerCase();
    const billByName = new Map();
    bills.rows.forEach(b => {
      const name = norm(b.BILL_NM), url = nz(b.LINK_URL);
      if (name && /^https?:\/\//i.test(url) && !billByName.has(name)) billByName.set(name, url);
    });
    const rows = agenda.rows.sort((a, b) => (+a.BLL_NO) - (+b.BLL_NO));
    fill('cbll', rows.length ? rows.map(r => {
      const url = billByName.get(norm(r.BLL_NM));
      const indent = (Math.max(1, +r.BLL_LV || 1) - 1) * 18 + 4;
      const title = esc(r.BLL_NM);
      return `<div class="item agenda-row" style="padding-left:${indent}px"><div class="agenda-row-main"><div class="t" style="font-size:14px;font-weight:${+r.BLL_LV > 1 ? 500 : 700}">${title}</div>${url ? `<a class="btn agenda-source-link" href="${esc(url)}" target="_blank" rel="noopener" aria-label="${title} 원문 보기">원문 보기 ↗</a>` : ''}</div></div>`;
    }).join('') : '<p class="sub">안건 목록이 없습니다.</p>');
  }).catch(() => fill('cbll', fail('안건을 불러오지 못했습니다.')));
  api('VCONFATTAPPENDIXLIST', { CONF_ID: id, pSize: 50 }).then(({ rows }) => fill('capp', rows.length ? rows.map(r => {
    const url = Object.values(r).find(v => typeof v === 'string' && v.startsWith('http'));
    const name = pick(r, 'APPENDIX_NM', '_NM', 'TITLE') || '부록';
    return url ? `<a class="item" href="${esc(url)}" target="_blank" rel="noopener"><div class="t" style="font-size:14px">${esc(name)}</div></a>` : `<div class="item"><div class="t" style="font-size:14px">${esc(name)}</div></div>`;
  }).join('') : '<p class="sub">부록이 없습니다.</p>')).catch(() => fill('capp', '<p class="sub">부록이 없습니다.</p>'));
}

/* ================= 6. 위원회 ================= */
/* ================= 정책: 국회의원 정책자료 (분야별) ================= */
const POLICY_PER = 30;
const pubName = p => { const m = nz(p).match(/^[\[［\s]*(.+?)\s*(?:의원실|의원)/); return m ? m[1].trim() : ''; };
function posterUrl(r, PM = {}) {
  const m = /control_no=(PAMP\d{10,})/.exec(r.url || '');
  if (!m || !r.url.startsWith('https://ampos.nanet.go.kr')) return '';
  if (Object.prototype.hasOwnProperty.call(PM, m[1])) {
    const v = PM[m[1]] || '';
    if (v) return v; // 상세 페이지에서 읽어 둔 표지 원본 주소를 먼저 쓴다
    return `assets/posters/${m[1]}.webp`;
  }
  const d = m[1].slice(4);
  return `assets/posters/PAMP${d}.webp`;
}
// 의원 화면: 22대(2024-05-30~)에 의원실 이름으로 낸 정책자료. 동명이인을 피하려고 22대 기간만 센다.
// 의원 레이더: 출석률·당 다수 의견과 같은 선택·대표발의·반영·가결률·정책자료를 현직 의원 가운데 백분위로
async function memberRadar(m, ms, fill) {
  try {
    const [V, B, D] = await Promise.all([votesData(), billsLite(), loadGz('policy')]);
    const codes = ms.map(x => x.MONA_CD), byName = new Map(ms.map(x => [x.HG_NM, x.MONA_CD]));
    const lead = {}, ok = {}, pol = {};
    B.rows.forEach(r => { if (!r.mona) return; lead[r.mona] = (lead[r.mona] || 0) + 1; if (/가결|대안반영|수정안반영/.test(r.res || '')) ok[r.mona] = (ok[r.mona] || 0) + 1; });
    D.rows.forEach(r => { if (!r.pub || (r.date || '').replace(/\./g, '-') < '2024-05-30') return; const c = byName.get(pubName(r.pub)); if (c) pol[c] = (pol[c] || 0) + 1; });
    const metric = {
      '출석률': c => V.stat[c]?.on >= 20 ? V.stat[c].attend : null,
      '당과 같은 선택': c => V.stat[c]?.on >= 20 ? V.stat[c].loyal : null,
      '대표발의': c => lead[c] || 0,
      '반영·가결률': c => (lead[c] || 0) >= 5 ? (ok[c] || 0) / lead[c] : null,
      '정책자료': c => pol[c] || 0,
    };
    const fmtRaw = { '출석률': v => (v * 100).toFixed(1) + '%', '당과 같은 선택': v => (v * 100).toFixed(1) + '%', '대표발의': v => v + '건', '반영·가결률': v => (v * 100).toFixed(0) + '%', '정책자료': v => v + '건' };
    const party = ms.filter(x => x.POLY_NM === m.POLY_NM).map(x => x.MONA_CD);
    const rows = Object.entries(metric).map(([item, f]) => {
      const vals = codes.map(f).filter(v => v != null).sort((a, b) => a - b);
      const pctl = v => v == null || !vals.length ? null : Math.round(vals.filter(x => x < v).length / vals.length * 100 + vals.filter(x => x === v).length / vals.length * 50);
      const me = f(m.MONA_CD), ps = party.map(c => pctl(f(c))).filter(v => v != null);
      return { item, me: pctl(me) ?? 0, party: ps.length ? Math.round(ps.reduce((a, b) => a + b, 0) / ps.length) : 0, raw: me == null ? '-' : fmtRaw[item](me) };
    });
    fill('mradar', '<div id="mradarg"></div>' + `<div class="radar-raw">${rows.map(r => `<span><b>${esc(r.item)}</b> ${esc(r.raw)}</span>`).join('')}</div>`);
    g2MemberRadar('mradarg', m, rows);
  } catch (e) { fill('mradar', '<p class="sub">집계를 준비하고 있습니다.</p>'); }
}
function memberPolicy(m, fill) {
  Promise.all([loadGz('policy'), loadGz('poster_map').then(x => x.map || {}, () => ({}))]).then(([D, PM]) => {
    const mine = D.rows.filter(r => r.pub && pubName(r.pub) === m.HG_NM && (r.date || '').replace(/\./g, '-') >= '2024-05-30')
      .sort((a, b) => (b.date || '').localeCompare(a.date || ''));
    if (!mine.length) { fill('mpolb', `<p class="sub">22대 들어 ${esc(m.HG_NM)} 의원실 이름으로 올라온 정책자료가 아직 없습니다.</p>`); return; }
    const kc = {}, cc = {};
    mine.forEach(r => { kc[r.kind] = (kc[r.kind] || 0) + 1; if (r.cat && r.cat !== '기타') cc[r.cat] = (cc[r.cat] || 0) + 1; });
    const kinds = ['의정보고서', '정책세미나', '정책자료집'].filter(k => kc[k]);
    const cats = Object.entries(cc).sort((a, b) => b[1] - a[1]).slice(0, 5), cmax = cats[0]?.[1] || 1;
    // 같은 제목이 의정보고서·정책세미나로 두 번 올라오는 경우가 많아 제목으로 묶는다
    const seenT = new Map();
    mine.forEach(r => { const k = r.title.replace(/\s+/g, ''); const o = seenT.get(k); if (o) { if (!o.kinds.includes(r.kind)) o.kinds.push(r.kind); if (!posterUrl(o, PM) && posterUrl(r, PM)) Object.assign(o, { url: r.url }); } else seenT.set(k, { ...r, kinds: [r.kind] }); });
    const uniq = [...seenT.values()];
    const item = r => {
      const pz = posterUrl(r, PM);
      return `<a class="ppost" href="${esc(r.url)}" target="_blank" rel="noopener">${pz ? `<span class="pp-img"><img src="${esc(pz)}" alt="" loading="lazy" decoding="async" onerror="this.parentNode.classList.add('none');this.remove()"></span>` : '<span class="pp-img none"></span>'}
        <span class="pp-t">${esc(r.title)}</span><span class="pp-m">${r.kinds.map(k => `<span class="tag">${esc(k.replace('정책', ''))}</span>`).join('')}${esc(r.date || '')}</span></a>`;
    };
    fill('mpolb', `<div class="kpis"><div class="kpi"><b>${fmt(mine.length)}</b><span>22대 정책자료</span></div>${kinds.map(k => `<a class="kpi" href="#/policy?q=${E(m.HG_NM)}&k=${E(k)}"><b>${fmt(kc[k])}</b><span>${esc(k)}</span></a>`).join('')}</div>
      ${cats.length ? `<h3 class="h3">관심 분야 <small class="sub">자료 제목으로 나눈 분야</small></h3>${cats.map(([c, n]) => `<a class="brow" href="#/policy?q=${E(m.HG_NM)}&cat=${E(c)}"><span class="l">${esc(c)}</span><div class="bar"><i data-w="${pct(n, cmax)}" style="background:${pc(m.POLY_NM)}"></i></div><b>${fmt(n)}</b></a>`).join('')}` : ''}
      <h3 class="h3">최근 자료</h3><div class="ppgrid">${uniq.slice(0, 6).map(item).join('')}</div>`);
  }).catch(() => fill('mpolb', '<p class="sub">정책자료를 불러오지 못했습니다.</p>'));
}
async function viewPolicy(qp) {
  const q = qp.get('q') || '', cat = qp.get('cat') || '', k = qp.get('k') || '', page = Math.max(1, +(qp.get('page') || 1));
  const keep = { ...(q && { q }), ...(cat && { cat }), ...(k && { k }) };
  const hrefOf = o => { const p = new URLSearchParams({ ...keep, ...o }); [...p].forEach(([x, v]) => !v && p.delete(x)); return '#/policy' + (p.toString() ? '?' + p : ''); };
  app.innerHTML = `<div class="fade-in">${crumb([{ l: '국회', n: '22대', h: '#/' }, { l: '정책', n: '국회의원 정책자료', h: cat || q || k ? '#/policy' : '' }, ...(k ? [{ l: '자료', n: k }] : []), ...(cat ? [{ l: '분야', n: cat }] : []), ...(q ? [{ l: '검색', n: q }] : [])])}
    <h2 class="page-h">국회 정책자료</h2>
    <p class="sub">정책자료집·의정보고서·정책세미나·입법조사처 자료를 최신순으로 모았습니다. 분야는 제목 키워드로 나눈 것이라 정확하지 않을 수 있습니다.</p>
    <form id="pf"><input class="f" id="pq" placeholder="제목·의원실·기관으로 찾기 (예: 중소기업, 김용민)" value="${esc(q)}" enterkeyhint="search"></form>
    <div class="chips scrollx" id="pkind">${skel(1)}</div>
    <div class="chips scrollx" id="pcat">${skel(1)}</div>
    ${q || cat || k ? '' : `<section class="card"><h2 class="sec-h">어떤 자료가 어느 분야에 많나 <small>맨 아래 전체 → 자료 종류 → 분야 · 칸을 누르면 그 자료만 아래에 모아 봅니다</small></h2><div id="ppart">${skel(3)}</div></section>`}
    <section class="card" style="padding-top:6px"><h2 class="sec-h" style="margin-top:10px"><span id="pn">불러오는 중…</span><small id="pns"></small></h2><div id="plist">${skel(8)}</div><div class="pager" id="ppg"></div><div class="toolbar tb-end">${dlBtn('policy', '검색 결과 CSV')}</div></section>
    <p class="notice" id="pnote"></p></div>`;
  document.getElementById('pf').onsubmit = e => { e.preventDefault(); location.hash = hrefOf({ q: document.getElementById('pq').value.trim(), page: '' }); };
  let D, ms;
  let PM = {};
  try { [D, ms, PM] = await Promise.all([loadGz('policy'), members(), loadGz('poster_map').then(x => x.map || {}, () => ({}))]); }
  catch (e) { fill('plist', fail('정책자료를 불러오지 못했습니다.')); fill('pkind', ''); fill('pcat', ''); return; }
  if (!q && !cat && !k) g2PolicyPartition('ppart', D);
  const byName = new Map(ms.map(m => [m.HG_NM, m]));
  const kcount = {}, inKind = [];
  D.rows.forEach(r => { kcount[r.kind] = (kcount[r.kind] || 0) + 1; if (!k || r.kind === k) inKind.push(r); });
  const ccount = {};
  inKind.forEach(r => ccount[r.cat] = (ccount[r.cat] || 0) + 1);
  fill('pkind', `<a href="${hrefOf({ k: '', page: '' })}" class="${k ? '' : 'on'}">전체<small>${fmt(D.rows.length)}</small></a>` +
    (D.kinds || []).filter(x => kcount[x]).map(x => `<a href="${hrefOf({ k: x, page: '' })}" class="${k === x ? 'on' : ''}">${esc(x)}<small>${fmt(kcount[x])}</small></a>`).join(''));
  fill('pcat', `<a href="${hrefOf({ cat: '', page: '' })}" class="${cat ? '' : 'on'}">전체 분야<small>${fmt(inKind.length)}</small></a>` +
    (D.cats || []).filter(c => ccount[c]).map(c => `<a href="${hrefOf({ cat: c, page: '' })}" class="${cat === c ? 'on' : ''}">${esc(c)}<small>${fmt(ccount[c])}</small></a>`).join(''));
  const ql = q.toLowerCase();
  const hits = inKind.filter(r => (!cat || r.cat === cat) && (!q || (r.title + ' ' + r.pub).toLowerCase().includes(ql)))
    .sort((a, b) => (b.date || '').replace(/\./g, '-').localeCompare((a.date || '').replace(/\./g, '-')));
  const pages = Math.max(1, Math.ceil(hits.length / POLICY_PER));
  const cur = hits.slice((page - 1) * POLICY_PER, page * POLICY_PER);
  fill('pn', `${fmt(hits.length)}건`);
  fill('pns', `${esc(k || '전체 자료')} · ${esc(cat || '전체 분야')} · 최신순`);
  fill('pnote', `출처: 열린국회정보 (정책자료집·의정보고서·정책세미나·입법조사처 자료) · 갱신 ${esc(D.updated || '')}. 분야는 제목 키워드로 나눈 근사치입니다.`);
  const memberOf = r => (r.pub ? byName.get(pubName(r.pub)) : null) || null;
  const pubHtml = r => {
    const mm = memberOf(r);
    return mm ? `<a class="pub" href="#/member/${E(mm.MONA_CD)}">${esc(r.pub)}</a>` : esc(r.pub || '');
  };
  const link = r => r.url ? `<a href="${esc(r.url)}" target="_blank" rel="noopener">${esc(r.title)}</a>` : esc(r.title);
  // 포스터: 상세 페이지의 표지 주소를 control_no로 짐작해 브라우저가 직접 불러온다(저장·수집 없음). 없으면 칸을 지운다.
  // 표지 주소는 data/poster_map.json.gz(상세 페이지에서 읽어 둔 것)를 우선 쓴다. 아직 읽지 않은 자료만 자료 번호로 짐작한 주소를 쓴다.
  const posterOf = r => posterUrl(r, PM);
  const item = r => {
    const mm = memberOf(r);
    const av = mm ? `<a class="pava" href="#/member/${E(mm.MONA_CD)}" aria-label="${esc(mm.HG_NM)} 의원 상세">${ava(mm, 56)}</a>` : '';
    const pz = posterOf(r);
    const pster = pz ? `<a class="pposter" href="${esc(r.url)}" target="_blank" rel="noopener" tabindex="-1" aria-hidden="true"><img src="${esc(pz)}" alt="" loading="lazy" decoding="async" onerror="this.parentNode.remove()"></a>` : '';
    return `<div class="item pitem">${av}<div class="pbody"><div class="t">${link(r)}</div><div class="m"><span class="tag">${esc(r.kind)}</span><span>${pubHtml(r)}</span><span>${esc(r.date || '')}</span><span class="tag">${esc(r.cat)}</span></div></div>${pster}</div>`;
  };
  fill('plist', cur.map(item).join('')
    || '<p class="sub">조건에 맞는 자료가 없습니다.</p>');
  fill('ppg', `<button class="btn" id="pp" ${page <= 1 ? 'disabled' : ''}>‹ 이전</button><span class="sub num">${page} / ${fmt(pages)}</span><button class="btn" id="pn2" ${page >= pages ? 'disabled' : ''}>다음 ›</button>`);
  document.getElementById('pp').onclick = () => { location.hash = hrefOf({ page: page - 1 }); };
  document.getElementById('pn2').onclick = () => { location.hash = hrefOf({ page: page + 1 }); };
  DL.policy = () => downloadCSV('국회_정책자료' + (k ? '_' + k : '') + (cat ? '_' + cat : '') + (q ? '_' + q : ''), ['자료 종류', '분야', '제목', '의원실·기관', '날짜', '링크'],
    hits.map(r => [r.kind, r.cat, r.title, r.pub, r.date, r.url]));
}
// 위원회별 계류 법안 타일 (국회지도 '계류 법안'에서 옮김). 위원회 화면의 두 번째 상자.
async function pendTreemap(id) {
  const stage = document.getElementById(id);
  if (!stage) return;
  const cs = (await cmitStats()).filter(c => c.rsvt > 0).sort((a, b) => b.rsvt - a.rsvt).map(c => ({ ...c, v: c.rsvt }));
  const Wd = stage.clientWidth || 640, H = 300;
  const rects = squarify(cs.map(n => n.v), Wd, H);
  stage.style.height = H + 'px';
  stage.innerHTML = cs.map((n, i) => {
    const [x, y, w, h] = rects[i];
    const size = w * h > 40000 ? 'big' : w < 44 || h < 26 ? 'tiny' : w < 70 || h < 40 ? 'mini' : '';
    const label = `계류 ${fmt(n.rsvt)} · 처리율 ${pct(n.proc, n.rcp)}%`;
    return `<a class="tile ${size}" href="#/cmit/${E(n.name)}" style="left:${x}px;top:${y}px;width:${w}px;height:${h}px;background:${tint('#ff8a3d', Math.min(.85, pct(n.proc, n.rcp) / 100))};animation-delay:${Math.min(i * 18, 500)}ms" title="${esc(n.name)} ${esc(label)}" aria-label="${esc(n.name)} ${esc(label)}"><b>${esc(n.name)}</b><span>${esc(label)}</span></a>`;
  }).join('');
}
async function viewCmits() {
  const fill = guardFill();
  app.innerHTML = `<div class="fade-in">${crumb([{ l: '국회', n: '22대', h: '#/' }, { l: '위원회', n: '전체' }])}
    <h2 class="page-h">위원회</h2><p class="page-sub">법안은 위원회에서 먼저 심사합니다. 막대는 접수된 의안 가운데 처리된 비율입니다.</p><div id="cl">${skel(8)}</div></div>`;
  try {
    const [cs, ms] = await Promise.all([cmitStats(), members()]);
    const list = cs.filter(c => c.rsvt > 0 || ms.some(m => m.CMIT_LIST.includes(c.name))).sort((a, b) => b.rcp - a.rcp);
    const byRate = list.slice().sort((a, b) => pct(b.proc, b.rcp) - pct(a.proc, a.rcp));
    const cmp = `<section class="card"><h2 class="sec-h">처리율 비교 <small>접수된 의안 가운데 처리한 비율 · 오른쪽 숫자는 계류</small></h2>${byRate.map(c => `<a class="brow" href="#/cmit/${E(c.name)}"><span class="l">${esc(c.short)}</span><div class="bar"><i data-w="${pct(c.proc, c.rcp)}"></i></div><b>${pct(c.proc, c.rcp)}%</b><small class="sub num cmit-note">처리 ${fmt(c.proc)} / 접수 ${fmt(c.rcp)} · 계류 ${fmt(c.rsvt)}</small></a>`).join('')}</section>`;
    const viz = `<div class="grid2 cmit-viz-pair"><section class="card"><h2 class="sec-h">언제 어느 위원회에 법안이 몰렸나 <small>달마다 발의 건수 · 진할수록 많음 · 누르면 그 위원회 법안</small></h2><div id="cheat">${skel(4)}</div></section><section class="card"><h2 class="sec-h">처리까지 걸린 날 <small>처리된 법안 기준 · 상자는 가운데 절반, 가운데 선은 중앙값</small></h2><div id="cbox">${skel(4)}</div></section></div>
      <div id="cmit-duration-median"></div>`;
    const PASTEL = ['#f6b8a6', '#f9d3a4', '#f5c2cf', '#fbe2a6', '#f8c9b8', '#f4d1e0', '#fde6b8', '#f2b9b2'];
    fill('cl', cmp + viz + `<div class="cmit-grid4">${list.map((c, ci) => {
      const mem = ms.filter(m => m.CMIT_LIST.includes(c.name));
      return `<a class="card" href="#/cmit/${E(c.name)}" style="text-decoration:none;display:block;margin:0"><h2 style="font-size:17px">${esc(c.name)}<small>${mem.length ? `위원 ${mem.length}명` : ''}</small></h2>
        <div class="brow"><span class="l sub">처리율 ${pct(c.proc, c.rcp)}%</span><div class="bar"><i data-w="${pct(c.proc, c.rcp)}" style="background:${PASTEL[ci % PASTEL.length]}"></i></div></div>
        <div class="m sub" style="display:flex;gap:12px"><span>접수 <b class="num" style="color:var(--ink)">${fmt(c.rcp)}</b></span><span>처리 ${fmt(c.proc)}</span><span style="color:var(--warn)">계류 ${fmt(c.rsvt)}</span></div>
        ${mem.length ? voteStackParty(mem) : ''}</a>`;
    }).join('')}</div><p class="notice">출처: 열린국회정보 처리 의안통계(위원회별) · 국회의원 인적사항(소속 위원회) · 의안 목록(매일 갱신)</p>`);
    billsLite().then(B => { g2CmitHeat('cheat', B); g2ProcBox('cbox', B); }).catch(() => { fill('cheat', '<p class="sub">집계를 준비하고 있습니다.</p>'); fill('cbox', ''); });
    import('./visual-lab.js?v=20261208-ab3').then(m => m.renderCommitteeDurationBox(document.getElementById('cmit-duration-median'))).catch(() => fill('cmit-duration-median', '<p class="sub">위원회별 처리기간 차트를 불러오지 못했습니다.</p>'));
  } catch (e) { fill('cl', fail('위원회 자료를 불러오지 못했습니다.')); }
}
async function viewCmit(name) {
  const fill = guardFill();
  const ms = await members();
  const mem = ms.filter(m => m.CMIT_LIST.includes(name)).sort((a, b) => pord(a.POLY_NM) - pord(b.POLY_NM) || a.HG_NM.localeCompare(b.HG_NM, 'ko'));
  app.innerHTML = `<div class="fade-in">${crumb([{ l: '국회', n: '22대', h: '#/' }, { l: '위원회', n: '전체', h: '#/cmits' }, { l: '위원회', n: shortCmit(name) }])}
    <h2 class="page-h">${esc(name)}</h2>
    <div class="kpis" id="ck">${skel(1)}</div>
    <div class="grid2" style="margin-top:14px">
      <section class="card"><h2>위원 <small>${mem.length}명</small></h2>${mem.length ? hemicycle(mem.map(m => ({ c: pc(m.POLY_NM), h: `#/member/${E(m.MONA_CD)}`, t: `${m.HG_NM}, ${m.POLY_NM}` }))) + voteStackParty(mem) : '<p class="sub">저장된 위원 명단이 없습니다.</p>'}
        <div class="chips">${mem.map(m => `<a href="#/member/${E(m.MONA_CD)}" style="border-color:${pc(m.POLY_NM)}">${ava(m, 18, true)}${esc(m.HG_NM)}</a>`).join('')}</div></section>
      <section class="card"><h2 class="sec-h">심사를 기다리는 법안<a class="more" href="#/bills?c=${E(name)}">전체 ›</a></h2><div id="cpend">${skel(6)}</div><div class="toolbar" style="margin-top:8px">${dlBtn('cpend', '계류 법안 CSV (최대 500건)')}</div></section>
    </div>
    <section class="card"><h2>달마다 들어온 의안·처리한 의안</h2><div id="ctrend">${skel(4)}</div></section>
    <p class="notice">출처: 열린국회정보 처리 의안통계(위원회별)·위원회 계류법률안·국회의원 인적사항</p></div>`;
  cmitStats().then(cs => {
    const c = cs.find(x => x.name === name);
    if (!c) return fill('ck', '');
    fill('ck', `<div class="kpi g"><b data-count="${c.rcp}">${fmt(c.rcp)}</b><span>접수 의안</span></div><div class="kpi"><b data-count="${c.proc}">${fmt(c.proc)}</b><span>처리 (${pct(c.proc, c.rcp)}%)</span></div>
      <a class="kpi w" href="#/bills?c=${E(name)}"><b data-count="${c.rsvt}">${fmt(c.rsvt)}</b><span>계류 중</span></a>`);
  }).catch(() => fill('ck', ''));
  DL.cpend = async () => { const { rows } = await apiAll('ndiwuqmpambgvnfsj', { CURR_COMMITTEE: name }, 5); downloadCSV(`${name}_계류법률안`, ['발의일', '의안명', '제안자', 'BILL_ID'], rows.map(b => [nz(b.PROPOSE_DT), nz(b.BILL_NAME), nz(b.PROPOSER), nz(b.BILL_ID)])); };
  billsLite().then(B => {
    const labels = months('2024-05', ym(todayKST()));
    const rows = B.rows.filter(r => r.cm === name);
    const cnt = key => { const m = {}; rows.forEach(r => { const k = ym(r[key]); if (k) m[k] = (m[k] || 0) + 1; }); return labels.map(l => m[l] || 0); };
    lineChart('ctrend', labels, [{ name: '발의(현재 이 위원회 소관)', color: '#28cc95', values: cnt('dt') }, { name: '처리', color: '#4c8dff', values: cnt('pdt') }], { h: 180, fmtX: (l, full) => full ? `${l.slice(0, 4)}년 ${+l.slice(5)}월` : `${l.slice(2, 4)}.${l.slice(5)}` });
  }).catch(() => fill('ctrend', '<p class="sub">집계를 준비하고 있습니다.</p>'));
  api('ndiwuqmpambgvnfsj', { CURR_COMMITTEE: name, pSize: 12, pIndex: 1 }).then(({ total, rows }) =>
    fill('cpend', `<p class="sub">계류 법률안 ${fmt(total)}건, 최근 발의순</p>` + (rows.map(b => billItem({ ...b, CURR_COMMITTEE: '' })).join('') || '<p class="sub">계류 법률안이 없습니다.</p>')))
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
/* ================= 8. AI ================= */
const STOP = new Set(['관련', '법안', '법률안', '의안', '어느', '어떤', '무엇', '뭐', '누구', '누구야', '몇', '많이', '많아', '많은', '있나', '있나요', '있어', '있는', '알려줘', '알려', '주세요', '현황', '대한', '관한', '위원회', '위원', '국회', '얼마나', '최근', '요즘', '언제', '어디', '정리', '해줘', '보여줘', '의원', '어떻게', '했어', '했나', '지금']);
// 법안 이름에 실제로 쓰이는 말로 넓혀 찾는다
const SYN = { 저출생: ['저출산', '출생'], 저출산: ['저출생'], 출산: ['저출산', '출생'], AI: ['인공지능'], 인공지능: ['인공지능'], 전세: ['임대차', '전세사기'], 전세사기: ['임대차'], 부동산: ['주택', '임대차'], 집값: ['주택'],
  노인: ['고령'], 고령화: ['고령', '저출산'], 의대: ['의료', '의사'], 의료: ['의료법'], 기후: ['탄소중립', '기후위기'], 탄소: ['탄소중립'], 반도체: ['반도체'], 청년: ['청년'], 장애인: ['장애인'], 아동: ['아동', '아이'], 육아: ['육아', '영유아', '보육'] };
function keywords(q) {
  return [...new Set(q.replace(/[?？!.,"'“”‘’()]/g, ' ').split(/\s+/)
    .filter(t => !STOP.has(t))
    .map(t => t.replace(/(으로|에서|에게|까지|부터|이랑|하고|은|는|이|가|을|를|에|의|로|과|와|도|만|요|야)$/, ''))
    .filter(t => t.length >= 2 && !STOP.has(t)))].slice(0, 4);
}
async function aiSources(q) {
  const kws = keywords(q);
  const out = [];
  const ms = await members();
  ms.filter(m => kws.some(k => [m.HG_NM, m.POLY_NM, m.ORIG_NM, ...m.CMIT_LIST].join(' ').includes(k))).slice(0, 4).forEach(m =>
    out.push({ kind: '사업', title: `${m.HG_NM} 의원`, source: '열린국회정보 · 국회의원 인적사항', facts: `정당 ${m.POLY_NM}, 지역구 ${m.ORIG_NM}, 선수 ${m.REELE_GBN_NM}, 위원회 ${m.CMIT_LIST.join('·')}` }));
  try {
    const cs = await cmitStats();
    cs.filter(c => kws.some(k => c.name.includes(k))).slice(0, 2).forEach(c => {
      const mem = ms.filter(m => m.CMIT_LIST.includes(c.name));
      out.push({ kind: '재정통계', title: `${c.name} 현황`, source: '열린국회정보 · 처리 의안통계(위원회별)', facts: `접수 ${c.rcp}건, 처리 ${c.proc}건, 계류 ${c.rsvt}건, 처리율 ${pct(c.proc, c.rcp)}%. 위원 ${mem.length}명: ${mem.map(m => m.HG_NM + '(' + m.POLY_NM + ')').join(', ')}` });
    });
  } catch (e) { }
  // 낱말마다 법안을 찾아, 모아서 위원회·처리 상태 분포를 한 자료로 만든다
  const found = new Map();
  const terms = [...new Set(kws.slice(0, 3).flatMap(k => [k, ...(SYN[k] || [])]))].slice(0, 5);
  for (const k of terms) {
    try { (await apiAll('TVBPMBILL11', { AGE: 22, BILL_NAME: k }, 3)).rows.forEach(b => found.set(b.BILL_ID, b)); } catch (e) { }
  }
  const bills = [...found.values()].sort((a, b) => nz(b.PROPOSE_DT).localeCompare(nz(a.PROPOSE_DT)));
  if (bills.length) {
    const tally = f => Object.entries(bills.reduce((m, b) => { const k = f(b) || '미정'; m[k] = (m[k] || 0) + 1; return m; }, {})).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}건`).join(', ');
    out.push({ kind: '재정통계', title: `'${terms.join("', '")}'이(가) 이름에 들어간 22대 법안 ${bills.length}건 분포`, source: '열린국회정보 · 의안 검색 집계',
      facts: `소관위원회별: ${tally(b => nz(b.CURR_COMMITTEE))}. 처리 상태별: ${tally(b => nz(b.PROC_RESULT_CD) || '계류')}. 발의 주체별: ${tally(b => nz(b.PROPOSER_KIND))}. 가장 최근 발의 ${nz(bills[0].PROPOSE_DT)}, 가장 이른 발의 ${nz(bills[bills.length - 1].PROPOSE_DT)}.` });
    bills.slice(0, 6).forEach(b => out.push({ kind: '사업', title: b.BILL_NAME, source: '열린국회정보 · 의안 검색',
      facts: `발의일 ${nz(b.PROPOSE_DT)}, 제안 ${nz(b.PROPOSER)}, 상태 ${nz(b.PROC_RESULT_CD) || '계류'}, 소관위 ${nz(b.CURR_COMMITTEE) || '미정'}`, id: b.BILL_ID }));
  }
  if (kws.length) {
    try {
      const j = await (await fetch(`${W}/law?q=${E(kws[0])}`)).json();
      (j.laws || []).slice(0, 2).forEach(l => out.push({ kind: '사업', title: l.법령명, source: '법제처 · 법령 검색', facts: `소관부처 ${l.소관부처 || '-'}, 구분 ${l.법령구분 || '-'}, 공포 ${l.공포일자 || '-'}, 시행 ${l.시행일자 || '-'}` }));
    } catch (e) { }
  }
  return out.slice(0, 10);
}
function viewAi(qp) {
  const preset = (qp && qp.get('q')) || '';
  app.innerHTML = `<div class="fade-in">${crumb([{ l: '국회', n: '22대', h: '#/' }, { l: 'AI', n: '자료 기반 답변' }])}
    <h2 class="page-h">AI에게 묻기</h2><p class="page-sub">국회 자료(의원·법안)와 법제처 법령을 먼저 찾은 뒤, 찾은 자료 안에서만 답합니다. 답에는 출처 번호가 붙습니다.</p>
    <section class="card"><textarea class="f" id="aiq" rows="3" style="border-radius:14px;resize:vertical" placeholder="예: 저출생 관련 법안은 어느 위원회에 많이 있나요?">${esc(preset)}</textarea>
      <div class="chips">${['저출생 법안은 어느 위원회에 많아?', '연금 개혁 법안 현황', '보건복지위원회 위원은 누구야?'].map(x => `<button class="ex">${x}</button>`).join('')}</div>
      <button class="btn go" id="aigo">질문하기</button> <span class="sub" id="ais"></span></section><div id="aio"></div></div>`;
  document.querySelectorAll('.ex').forEach(b => b.onclick = () => { document.getElementById('aiq').value = b.textContent; });
  document.getElementById('aigo').onclick = async () => {
    const q = document.getElementById('aiq').value.trim();
    if (!q) return fill('ais', '질문을 입력해 주세요');
    fill('ais', '자료를 찾는 중…'); fill('aio', '');
    let src = [];
    try { src = await aiSources(q); } catch (e) { console.error(e); }
    if (!src.length) { fill('ais', ''); return fill('aio', fail('질문과 맞는 자료를 찾지 못했습니다. 낱말을 바꿔 보세요.')); }
    fill('ais', `자료 ${src.length}건 · 답을 만드는 중…`);
    try {
      const r = await fetch(AI_API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ q, sources: src, llm: 'gemini' }) });
      const j = await r.json();
      fill('aio', !r.ok || !j.answer ? fail(j.error || 'AI 답을 받지 못했습니다.') : `<section class="card"><h2>답</h2><div style="white-space:pre-wrap">${esc(j.answer.replace(/■[^\n]*\n+\s*자료에서 확인되지 않음\.?\s*(?=\n■|$)/g, '').trim()).replace(/■ 사업 자료/g, '■ 국회 자료').replace(/■ 재정통계/g, '■ 통계').replace(/\[(\d+)\]/g, '<b style="color:var(--accent)">[$1]</b>')}</div><p class="sub">${esc(j.name || '')}</p></section>
        <section class="card"><h2>찾은 자료</h2>${src.map((x, i) => `<${x.id ? `a href="#/bill/${E(x.id)}"` : 'div'} class="item"><div class="t" style="font-size:14px">[${i + 1}] ${esc(x.title)}</div><div class="m">${esc(x.source)} · ${esc(x.facts)}</div></${x.id ? 'a' : 'div'}>`).join('')}</section>`);
    } catch (e) { fill('aio', fail('AI 서버에 연결하지 못했습니다.')); }
    fill('ais', '');
  };
  if (preset) setTimeout(() => document.getElementById('aigo')?.click(), 0);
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
    <h2 class="page-h">개발자</h2>
    <section id="adv-in-data"></section>
    <h2 class="page-h" style="font-size:20px">원자료 API ${c.apis.length}종 <small class="sub">개발자용</small></h2><p class="page-sub">열린국회정보 Open API 전체 목록을 메뉴별로 나눴습니다. 메뉴를 누르면 그 안의 API가 펼쳐집니다.</p>
    <input class="f" id="dq" placeholder="API 이름·메뉴로 찾기" value="${esc(q)}"><div id="dl" style="margin-top:12px"></div>
    <section class="card"><h2>한 번에 내려받기 <small>엑셀에서 바로 열리는 CSV</small></h2>
      <div class="chips">${dlBtn('d-mem', '국회의원 299명')}${dlBtn('d-bill', '22대 의안 전체')}${dlBtn('d-vote', '본회의 표결 전체')}${dlBtn('d-mstat', '의원별 표결 통계')}${dlBtn('d-cmit', '위원회별 처리 통계')}</div>
      <p class="sub" style="margin-bottom:4px">원본 JSON (gzip)</p><div class="chips"><a href="data/nwvrqwxyaytdsfvhu.json.gz">의원</a><a href="data/bills_lite.json.gz">의안</a><a href="data/votes.json.gz">표결 행렬</a></div></section></div>`;
  import('./advanced-lab.js').then(m => m.renderAdvancedInto(document.getElementById('adv-in-data'))).catch(() => {});
  { const host = document.createElement('section'); host.id = 'civic-in-data'; app.querySelector('.fade-in').appendChild(host); import('./civic-intelligence.js').then(({ renderCivicIntel }) => renderCivicIntel(host)).catch(() => {}); }
  { const qh = document.createElement('section'); qh.id = 'qual-in-data'; qh.style.marginTop = '30px'; qh.innerHTML = '<h2 class="sec-h">데이터 품질 센터</h2><div id="qual-body"></div>'; app.querySelector('.fade-in').appendChild(qh); import('./analysis.js').then(m => m.renderQualityInto(document.getElementById('qual-body'))).catch(() => {}); }
  const draw = () => {
    const w = document.getElementById('dq').value.trim();
    fill('dl', `<div class="dgrid4">` + c.menus.map(m => {
      const items = c.apis.filter(a => a.menu === m.name && (!w || (a.name + a.menu + a.code).includes(w)));
      // 분류별로 접혀 있고, 누르면 그 분류의 API가 펼쳐진다. 검색어가 있으면 맞는 분류는 펼쳐 둔다.
      return items.length ? `<details class="card dfold" ${w ? 'open' : ''}><summary><b>${esc(m.name)}</b><small>${items.length}종</small></summary><div class="dfold-in">${items.map(a => `<a class="item" href="#/api/${E(a.code)}"><span class="r">${badge(pr[a.code])}</span><div class="t" style="font-size:14px">${esc(a.name)}</div><div class="m">${esc(a.code)}</div></a>`).join('')}</div></details>` : '';
    }).join('') + `</div>`);
  };
  document.getElementById('dq').oninput = draw;
  draw();
  DL['d-mem'] = async () => { const ms = await members(); downloadCSV('22대_국회의원', ['이름', '한자', '영문', '정당', '지역구', '선수', '당선 대수', '선거구 구분', '위원회', '성별', '생년월일', 'MONA_CD'], ms.map(m => [m.HG_NM, m.HJ_NM, m.ENG_NM, m.POLY_NM, m.ORIG_NM, m.REELE_GBN_NM, m.UNITS, m.ELECT_GBN_NM, m.CMIT_LIST.join(' / '), m.SEX_GBN_NM, m.BTH_DATE, m.MONA_CD])); };
  DL['d-bill'] = async () => { const B = await billsLite(); const ms = await members(); const nm = Object.fromEntries(ms.map(m => [m.MONA_CD, m.HG_NM]));
    downloadCSV('22대_의안_전체', ['발의일', '발의주체', '대표발의 의원', '소관위', '처리결과', '처리일'], B.rows.map(r => [r.dt, r.kind, nm[r.mona] || '', r.cm, r.res, r.pdt])); };
  DL['d-vote'] = async () => { const V = await votesData(); downloadCSV('22대_본회의_표결_전체', ['처리일', '의안명', '의안종류', '소관위', '결과', '찬성', '반대', '기권', '재적', 'BILL_ID'], V.all.map(b => [b.dt, b.nm, b.kind, b.cm, b.res, b.y, b.n, b.a, b.t, b.id])); };
  DL['d-mstat'] = async () => { const V = await votesData(); const ms = await members();
    downloadCSV('22대_의원별_표결_통계', ['이름', '정당', '재임 중 표결', '찬성', '반대', '기권', '불참', '출석률(%)', '당 다수 의견 일치율(%)'], ms.map(m => { const t = V.stat[m.MONA_CD] || { on: 0, Y: 0, N: 0, A: 0, '-': 0, attend: 0, loyal: 0 }; return [m.HG_NM, m.POLY_NM, t.on, t.Y, t.N, t.A, t['-'], (t.attend * 100).toFixed(1), (t.loyal * 100).toFixed(1)]; })); };
  DL['d-cmit'] = async () => { const cs = await cmitStats(); downloadCSV('22대_위원회별_처리통계', ['위원회', '접수', '처리', '계류', '처리율(%)'], cs.map(c => [c.name, c.rcp, c.proc, c.rsvt, pct(c.proc, c.rcp)])); };
}
async function viewApi(code) {
  const [c, pr] = await Promise.all([catalog(), probe()]);
  const a = c.apis.find(x => x.code === code);
  if (!a) return notFound();
  const pp = PPARAMS[code] || {};
  const pre = Object.entries(pp).filter(([, v]) => !String(v).startsWith('@')).map(([k, v]) => `${k}=${v}`);
  const need = (a.required || []).filter(r => !(r in pp) || String(pp[r]).startsWith('@'));
  app.innerHTML = `<div class="fade-in">${crumb([{ l: '국회', n: '22대', h: '#/' }, { l: '원자료', n: '목록', h: '#/data' }, { l: 'API', n: a.name }])}
    <h2 class="page-h">${esc(a.name)} ${badge(pr[code])}</h2><p class="page-sub">${esc(a.menu)}, <code>${esc(a.code)}</code></p>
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
const setOpen = () => {
  const open = !!gres.innerHTML.trim();
  gq.setAttribute('aria-expanded', String(open));
  if (open && !gres.querySelector('.gres-x')) gres.insertAdjacentHTML('afterbegin', '<button type="button" class="gres-x" aria-label="검색 목록 닫기">✕ 닫기</button>');
};
gres.addEventListener('click', e => { if (e.target.closest('.gres-x')) { e.preventDefault(); gres.innerHTML = ''; gq.blur(); } });
new MutationObserver(setOpen).observe(gres, { childList: true });
function gsuggest() {
  const rec = store.get('recent', []);
  gres.innerHTML = (rec.length ? `<div class="rq-h">최근 본 것</div>${rec.map(r => `<a class="rq" role="option" href="${esc(r.h)}">${esc(r.n)}</a>`).join('')}` : '') +
    `<div class="rq-h">이렇게 찾아보세요</div>${['연금', '전세사기', '저출산', '반도체', '마포', '보건복지위원회'].map(w => `<a class="rq" role="option" href="#" data-q="${w}">${w}</a>`).join('')}`;
}
gres.addEventListener('click', e => { const a = e.target.closest('[data-q]'); if (a) { e.preventDefault(); gq.value = a.dataset.q; gclr.hidden = false; gsearch(a.dataset.q); gq.focus(); } });
gq.addEventListener('focus', () => { if (!gq.value.trim()) gsuggest(); });
// 검색 드롭다운 맨 아래(문장형 질문이면 맨 위)에 'AI에게 묻기' 항목을 넣는다
const isQuestionLike = s => /[?？]$/.test(s) || s.length >= 12 || /(어느|어떤|얼마|누구|왜|언제|있나|있어|인가|나요|알려|정리|현황|많이)/.test(s);
function gAi(q) {
  const qq = (q || '').trim();
  gres.querySelectorAll('.rq-ai').forEach(x => x.remove());
  if (!qq) return;
  const h = `<a class="rq rq-ai" role="option" href="#/ai?q=${E(qq)}"><span class="rq-t">✦ ${esc(qq)} · AI에게 묻기 ›</span><small>국회 자료를 먼저 찾아 출처 번호와 함께 답합니다</small></a>`;
  gres.insertAdjacentHTML(isQuestionLike(qq) ? 'afterbegin' : 'beforeend', h);
}
async function gsearch(q) {
  if (!q) { gsuggest(); return; }
  const ms = await members();
  const mh = ms.filter(m => [m.HG_NM, m.ORIG_NM, m.POLY_NM].join(' ').includes(q)).slice(0, 5);
  let cs = [];
  try { cs = (await cmitStats()).filter(c => c.name.includes(q)).slice(0, 3); } catch (e) { }
  const head = (mh.length ? `<div class="rq-h">의원</div>${mh.map(m => `<a class="rq" role="option" href="#/member/${E(m.MONA_CD)}">${ava(m, 30, true)}<span class="rq-t">${esc(m.HG_NM)}<small>${esc(m.POLY_NM)} · ${esc(m.ORIG_NM)}</small></span></a>`).join('')}` : '') +
    (cs.length ? `<div class="rq-h">위원회</div>${cs.map(c => `<a class="rq" role="option" href="#/cmit/${E(c.name)}">${esc(c.name)}<small>계류 ${fmt(c.rsvt)}건</small></a>`).join('')}` : '');
  gres.innerHTML = head + `<div class="rq-h">법안</div><div class="sub" style="padding:6px 2px">찾는 중…</div>`;
  gAi(q);
  try {
    const { total, rows } = await api('TVBPMBILL11', { AGE: 22, pSize: 6, BILL_NAME: q });
    if (gq.value.trim() !== q) return;
    gres.innerHTML = head + `<div class="rq-h">법안 ${fmt(total)}건</div>` + (rows.map(b => `<a class="rq" role="option" href="#/bill/${E(b.BILL_ID)}">${esc(b.BILL_NAME)}<small>${esc(nz(b.PROPOSE_DT))}, ${esc(nz(b.RST_PROPOSER) || nz(b.PROPOSER))}</small></a>`).join('') || '<div class="sub" style="padding:6px 2px">일치하는 법안이 없습니다.</div>') +
      (total > 6 ? `<a class="rq" href="#/bills?q=${E(q)}" style="color:var(--accent)">법안 ${fmt(total)}건 모두 보기 ›</a>` : '');
    gAi(q);
  } catch (e) { gres.innerHTML = head; gAi(q); }
}
gq.addEventListener('input', () => { gclr.hidden = !gq.value; clearTimeout(gt); gt = setTimeout(() => gsearch(gq.value.trim()), 250); });
const opts = () => [...gres.querySelectorAll('.rq')];
const sel = i => { const o = opts(); o.forEach((x, k) => x.setAttribute('aria-selected', String(k === i))); if (o[i]) { o[i].id = 'gopt'; gq.setAttribute('aria-activedescendant', 'gopt'); o[i].scrollIntoView({ block: 'nearest' }); } };
gq.addEventListener('keydown', e => {
  const o = opts(), cur = o.findIndex(x => x.getAttribute('aria-selected') === 'true');
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (o.length) { o.forEach(x => x.removeAttribute('id')); sel(cur < 0 ? (e.key === 'ArrowDown' ? 0 : o.length - 1) : (cur + (e.key === 'ArrowDown' ? 1 : -1) + o.length) % o.length); } return; }
  if (e.key === 'Enter') { if (cur >= 0) { e.preventDefault(); o[cur].click(); if (!o[cur].dataset.q) { gres.innerHTML = ''; gq.blur(); } return; } if (gq.value.trim()) { location.hash = '#/bills?q=' + E(gq.value.trim()); gres.innerHTML = ''; gq.blur(); } }
  if (e.key === 'Escape') { gres.innerHTML = ''; gq.removeAttribute('aria-activedescendant'); }
});
gclr.onclick = () => { gq.value = ''; gclr.hidden = true; gres.innerHTML = ''; gq.focus(); };
document.addEventListener('pointerdown', e => { if (!e.target.closest('.hsearch')) gres.innerHTML = ''; }, true);
document.addEventListener('click', e => { if (!e.target.closest('.hsearch')) gres.innerHTML = ''; });
addEventListener('hashchange', () => { gres.innerHTML = ''; gq.removeAttribute('aria-activedescendant'); });
gres.addEventListener('click', e => { if (e.target.closest('a')) setTimeout(() => { gres.innerHTML = ''; }, 0); });

/* ---------- 라우터 ---------- */
function notFound(what = '페이지') { app.innerHTML = `<h2 class="page-h">${esc(what)}를 찾을 수 없습니다</h2><p class="page-sub">주소가 바뀌었거나 22대 국회 자료에 없는 항목일 수 있습니다. 위 검색창에서 이름이나 법안명으로 찾아보세요.</p><p><a class="btn go" href="#/">오늘의 국회로</a> <a class="btn" href="#/members">의원 목록</a> <a class="btn" href="#/bills">법안 찾기</a></p>`; }
const NAV = { civic: 'civic', visual: 'members', member: 'members', members: 'members', bill: 'bills', bills: 'bills', meetings: 'meetings', conf: 'meetings', cmits: 'cmits', cmit: 'cmits', policy: 'policy', prism: 'prism', ai: 'ai' };
function route() {
  const raw = location.hash.replace(/^#\/?/, '');
  const [path, qs] = raw.split('?');
  const parts = path.split('/').filter(Boolean);
  const qp = new URLSearchParams(qs || '');
  const a = parts[0] || '';
  const b = parts[1] ? decodeURIComponent(parts[1]) : '';
  const key = NAV[a] || (a === 'data' ? 'data' : a ? '-' : '');
  document.querySelectorAll('#tabs a').forEach(x => { const on = x.dataset.k === key; x.classList.toggle('here', on); on ? x.setAttribute('aria-current', 'page') : x.removeAttribute('aria-current'); });
  navReveal(!route.done);
  closeGloss(); g2Clear();
  RID++;
  const first = !route.done; route.done = true;
  window.scrollTo(0, 0);
  // 화면 제목을 창 제목에도, 키보드·화면낭독기 사용자는 새 화면의 처음으로
  setTimeout(() => {
    const h = app.querySelector('.page-h');
    document.title = (h ? h.textContent.replace(/\s*LIVE\s*$/, '').trim() + ' · ' : '') + '클사무관의 국회프리즘';
    if (!first) app.focus({ preventScroll: true });
  }, 60);
  try {
    if (!a) return viewHome();
    if (a === 'members') return viewMembers(b || 'list', qp);
    if (a === 'member') return viewMember(b);
    if (a === 'bills') return viewBills(qp);
    if (a === 'bill') return viewBill(b);
    if (a === 'votes') { location.replace('#/'); return; }
    if (a === 'vote') return viewBill(b);
    if (a === 'meetings') return viewMeetings(parts, qp);
    if (a === 'conf') return viewConf(b);
    if (a === 'cmits') return viewCmits();
    if (a === 'policy') return viewPolicy(qp);
    if (a === 'cmit') return viewCmit(b);
    if (a === 'prism') { location.replace('#/members/seat'); return; } // 국회지도는 의원 메뉴(의석)로 옮겼다
    if (a === 'ai') return viewAi(qp);
    if (a === 'analysis') { location.replace('#/bills'); return; }
    if (a === 'insights') { location.replace('#/analysis'); return; } // 심층분석은 분석 메뉴로 옮겼다
    if (a === 'visual') { location.replace('#/members'); return; } // 비주얼랩은 없애고 관계 그래프를 의원 메뉴 첫 항목으로 옮겼다
    if (a === 'advanced') { location.replace('#/data'); return; } // 인텔리전스는 개발자 메뉴 상단으로 옮겼다
    if (a === 'civic') { location.replace('#/data'); return; } // 의정추적은 자료(개발자) 메뉴로 옮겼다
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
/* 위쪽 메뉴: 좁은 화면에서는 옆으로 밀어 보는 한 줄. 지금 화면 메뉴가 보이도록 옮기고, 더 있는 쪽 끝을 흐리게 */
const navEl = document.getElementById('tabs');
function navEdges() { if (!navEl) return; const max = navEl.scrollWidth - navEl.clientWidth; navEl.classList.toggle('more-l', navEl.scrollLeft > 4); navEl.classList.toggle('more-r', navEl.scrollLeft < max - 4); }
function navReveal(instant) {
  const cur = navEl?.querySelector('a.here'); if (!cur || navEl.scrollWidth <= navEl.clientWidth) return navEdges();
  const left = cur.offsetLeft - (navEl.clientWidth - cur.offsetWidth) / 2;
  navEl.scrollTo({ left: Math.max(0, left), behavior: instant || REDUCE ? 'auto' : 'smooth' });
  setTimeout(navEdges, instant ? 0 : 350);
}
navEl?.addEventListener('scroll', navEdges, { passive: true });
addEventListener('resize', navEdges);
const net = document.getElementById('net');
addEventListener('offline', () => { if (net) net.hidden = false; });
addEventListener('online', () => { if (net) net.hidden = true; });
addEventListener('keydown', e => {
  if (e.key === '/' && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || '')) { e.preventDefault(); gq.focus(); }
});
// 머리글 높이를 변수로 (검색 결과·알림 위치)
// 좁은 휴대폰에서는 검색창 안내를 짧게 (16px 글자로 잘리지 않게)
{ const mq = matchMedia('(max-width: 480px)'), full = gq.placeholder; const ph = () => { gq.placeholder = mq.matches ? '의원·법안 검색' : full; }; ph(); mq.addEventListener?.('change', ph); }
const setHdr = () => document.documentElement.style.setProperty('--hdr-h', (document.getElementById('ghead')?.offsetHeight || 0) + 'px');
addEventListener('resize', setHdr); setHdr();
if (window.ResizeObserver && document.getElementById('ghead')) new ResizeObserver(setHdr).observe(document.getElementById('ghead')); // 로고·글꼴이 늦게 잡혀도 메뉴 고정 위치를 맞춤
if (!('DecompressionStream' in window)) document.body.insertAdjacentHTML('afterbegin', '<div class="net" role="status">이 브라우저는 일부 통계 자료를 열 수 없습니다. 최신 크롬·사파리·엣지에서 열어 주세요.</div>');
let rt;
addEventListener('resize', () => { if (location.hash.startsWith('#/prism')) { clearTimeout(rt); rt = setTimeout(route, 200); } });
addEventListener('hashchange', route);
document.addEventListener('visibilitychange', () => document.body.classList.toggle('hidden', document.hidden));
route();
