// 국회프리즘 차트·기능 일련번호.
// 현재 화면에 보이는 카드(최상위 section.card · .vl-card)를 화면 순서대로 1번부터 매긴다.
// 메뉴를 바꾸면 그 메뉴의 첫 카드가 다시 1번이 된다. 번호 목록을 따로 두지 않으므로 어긋나지 않는다.

const topCards = root => [...root.querySelectorAll('section.card, .vl-card')]
  .filter(c => c.offsetParent !== null && !c.parentElement?.closest('section.card, .vl-card'));

export function numberFigures(root = document) {
  const cards = topCards(root);
  cards.forEach((card, i) => {
    let b = card.querySelector(':scope > .fig-no');
    if (!b) {
      b = document.createElement('span');
      b.className = 'fig-no';
      b.setAttribute('aria-hidden', 'true');
      card.prepend(b);
    }
    const s = String(i + 1);
    // 값이 같으면 쓰지 않는다. 그래야 관찰자가 자기 변경을 다시 불러 무한 반복하지 않는다.
    if (b.textContent !== s) b.textContent = s;
  });
  // 현재 화면 카드가 아닌 곳에 남은 번호는 지운다.
  root.querySelectorAll('.fig-no').forEach(b => {
    if (!cards.includes(b.parentElement)) b.remove();
  });
}

export function watchFigures(app = document.getElementById('app') || document.body) {
  let timer = 0;
  const run = () => { clearTimeout(timer); timer = setTimeout(() => numberFigures(app), 120); };
  new MutationObserver(run).observe(app, { childList: true, subtree: true });
  run();
}
