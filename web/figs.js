// 국회프리즘 차트·기능 일련번호. 메뉴와 상관없이 사이트 전체에서 한 번씩만 매긴다.
// 순서는 메뉴 순서(오늘 → 의원 → 법안 → 표결 → 정책 → 위원회 → 분석·개발자)이며, 이 목록의 위치가 곧 번호다.
// 새 차트를 추가하면 같은 제목을 여기에 넣는다. 목록에 없는 카드에는 번호가 붙지 않는다.
export const FIG_ORDER = [
  // 오늘
  '국회 활동 펄스', '국회 일정 캘린더', '다음 본회의', '최근 본회의 표결', '의석 분포', '계류 법안이 많은 위원회', '새로 발의된 법안', '발의·소관위·처리결과 흐름', '의원별 활동분포', '대표발의 레이스',
  // 의원
  '국회 관계 그래프', '정당별 출석률 분포', '정당별 의원 구성', '의원별 활동 분포', '정당 · 의원 · 위원회 관계망', '제22대 국회의원 지역구 지도',
  // 법안
  '법안 흐름', '법안 흐름 Sankey', '처리기간 차트', '법안 흐름 차트', '정책 키워드', '정책 키워드 월별 추이', '법안명 키워드 언급량', '월별 법안 발의 흐름', '법안이 모이는 위원회', '발의 주체별 구성', '처리결과 구성', '발의일부터 처리일까지',
  // 표결
  '본회의 표결', '본회의 표결 성향',
  // 정책
  '정책 활동', '관심 의제 · 국회 분석보고서', '어떤 자료가 어느 분야에 많나',
  // 위원회
  '처리율 비교', '언제 어느 위원회에 법안이 몰렸나', '처리까지 걸린 날', '심사를 기다리는 법안', '위원회별 처리기간 중앙값',
  // 분석·개발자
  '22대 법안은 어떻게 되었나', '데이터 품질 센터', '법안 시간축', '월별 발의 변화 감지', '공개 의안자료 자유 분석', '브라우저 안에서 SQL 실행', '국회자료 AI 연구 보조',
];

const titleOf = card => {
  const h = card.querySelector(':scope > h2.sec-h, :scope > .sec-h, .vl-cardhead h3');
  if (!h) return '';
  const first = [...h.childNodes].find(n => n.nodeType === 3 && n.textContent.trim());
  return (first ? first.textContent : h.textContent).replace(/\s+/g, ' ').trim();
};

export function numberFigures(root = document) {
  root.querySelectorAll('section.card, .vl-card').forEach(card => {
    if (card.querySelector(':scope > .fig-no')) return;
    const t = titleOf(card);
    const idx = FIG_ORDER.indexOf(t);
    if (idx < 0) return;
    const b = document.createElement('span');
    b.className = 'fig-no';
    b.setAttribute('aria-hidden', 'true');
    b.textContent = String(idx + 1);
    card.prepend(b);
  });
}

export function watchFigures(app = document.getElementById('app') || document.body) {
  let timer = 0;
  const run = () => { clearTimeout(timer); timer = setTimeout(() => numberFigures(app), 120); };
  new MutationObserver(run).observe(app, { childList: true, subtree: true });
  run();
}
