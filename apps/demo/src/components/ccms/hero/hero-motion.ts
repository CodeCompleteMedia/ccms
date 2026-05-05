/**
 * ccms · hero · motion
 *
 * Framework-free choreography: cursor-tracked orb on the hero, magnetic CTA hover.
 * Entrance animations are handled by CSS keyframes (no JS cost).
 * Total bundle target: ~1.5kb gzip.
 */

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

interface Vec2 {
  x: number;
  y: number;
}

interface MotionState {
  cursor: Vec2;
  cursorTarget: Vec2;
  rafId: number;
}

function init(root: HTMLElement): void {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  const state: MotionState = {
    cursor: { x: 0.5, y: 0.3 },
    cursorTarget: { x: 0.5, y: 0.3 },
    rafId: 0,
  };

  let rect = root.getBoundingClientRect();
  const updateRect = (): void => {
    rect = root.getBoundingClientRect();
  };

  const onMove = (e: PointerEvent): void => {
    const x = (e.clientX - rect.left) / rect.width;
    const y = (e.clientY - rect.top) / rect.height;
    state.cursorTarget.x = Math.max(0, Math.min(1, x));
    state.cursorTarget.y = Math.max(0, Math.min(1, y));
  };

  const cta = root.querySelector<HTMLElement>('.ccms-hero__cta');
  let ctaRect: DOMRect | null = cta?.getBoundingClientRect() ?? null;
  const ctaState = { tx: 0, ty: 0, target: { x: 0, y: 0 }, hover: false };
  const MAGNET_RADIUS = 120;
  const MAGNET_STRENGTH = 0.25;

  const onCtaMove = (e: PointerEvent): void => {
    if (!cta || !ctaRect) return;
    const cx = ctaRect.left + ctaRect.width / 2;
    const cy = ctaRect.top + ctaRect.height / 2;
    const dx = e.clientX - cx;
    const dy = e.clientY - cy;
    const dist = Math.hypot(dx, dy);
    if (dist < MAGNET_RADIUS) {
      ctaState.target.x = dx * MAGNET_STRENGTH;
      ctaState.target.y = dy * MAGNET_STRENGTH;
      ctaState.hover = true;
      // Highlight glow position (relative to CTA box).
      const lx = ((e.clientX - ctaRect.left) / ctaRect.width) * 100;
      const ly = ((e.clientY - ctaRect.top) / ctaRect.height) * 100;
      cta.style.setProperty('--cta-mx', `${lx}%`);
      cta.style.setProperty('--cta-my', `${ly}%`);
    } else {
      ctaState.target.x = 0;
      ctaState.target.y = 0;
      ctaState.hover = false;
    }
  };

  const onCtaLeave = (): void => {
    ctaState.target.x = 0;
    ctaState.target.y = 0;
    ctaState.hover = false;
  };

  const tick = (): void => {
    state.cursor.x = lerp(state.cursor.x, state.cursorTarget.x, 0.08);
    state.cursor.y = lerp(state.cursor.y, state.cursorTarget.y, 0.08);
    root.style.setProperty('--mx', `${(state.cursor.x * 100).toFixed(2)}%`);
    root.style.setProperty('--my', `${(state.cursor.y * 100).toFixed(2)}%`);

    if (cta) {
      ctaState.tx = lerp(ctaState.tx, ctaState.target.x, 0.18);
      ctaState.ty = lerp(ctaState.ty, ctaState.target.y, 0.18);
      cta.style.setProperty('--cta-shift-x', `${ctaState.tx.toFixed(2)}px`);
      cta.style.setProperty('--cta-shift-y', `${ctaState.ty.toFixed(2)}px`);
    }
    state.rafId = requestAnimationFrame(tick);
  };

  root.addEventListener('pointermove', onMove, { passive: true });
  window.addEventListener('pointermove', onCtaMove, { passive: true });
  window.addEventListener('resize', () => {
    updateRect();
    ctaRect = cta?.getBoundingClientRect() ?? null;
  });
  if (cta) cta.addEventListener('pointerleave', onCtaLeave);

  state.rafId = requestAnimationFrame(tick);
}

document.querySelectorAll<HTMLElement>('.ccms-hero').forEach(init);
