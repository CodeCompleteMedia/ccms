/**
 * Tiny standalone module (no framework): toggles data-scrolled="1" on the nav
 * once the user scrolls past the threshold. Adds the bar shadow + tighter padding.
 */
const THRESHOLD = 8;

function attach(nav: HTMLElement): void {
  let raf = 0;
  const update = (): void => {
    nav.dataset.scrolled = window.scrollY > THRESHOLD ? '1' : '0';
    raf = 0;
  };
  const onScroll = (): void => {
    if (raf) return;
    raf = requestAnimationFrame(update);
  };
  update();
  window.addEventListener('scroll', onScroll, { passive: true });
}

document.querySelectorAll<HTMLElement>('.ccms-nav').forEach(attach);
