/** @jsxImportSource solid-js */
/**
 * ccms · nav · mobile menu controller
 *
 * The visual mobile sheet is rendered statically by Nav.astro for instant LCP
 * (no client-side rendering of links). This island only owns the OPEN/CLOSED
 * STATE — it toggles `data-ccms-mobile-open="1"` on <html>, which CSS uses to
 * fade the sheet in. Total bundle: ~3kb gzip incl. Solid runtime.
 */
import { createSignal, onCleanup, onMount } from 'solid-js';

interface Props {
  /** Optional extra class for the toggle button. */
  class?: string;
}

export default function MobileMenu(props: Props) {
  const [open, setOpen] = createSignal(false);

  const setOpenState = (next: boolean): void => {
    setOpen(next);
    document.documentElement.toggleAttribute('data-ccms-mobile-open', next);
    if (next) {
      document.documentElement.style.setProperty('overflow', 'hidden');
    } else {
      document.documentElement.style.removeProperty('overflow');
    }
  };

  onMount(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape' && open()) setOpenState(false);
    };
    const onResize = (): void => {
      if (window.innerWidth >= 720 && open()) setOpenState(false);
    };
    // Auto-close on hash navigation within the sheet.
    const onHash = (): void => {
      if (open()) setOpenState(false);
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', onResize, { passive: true });
    window.addEventListener('hashchange', onHash);
    onCleanup(() => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('hashchange', onHash);
      document.documentElement.removeAttribute('data-ccms-mobile-open');
      document.documentElement.style.removeProperty('overflow');
    });
  });

  onMount(() => {
    const sheet = document.querySelector('.ccms-nav__sheet');
    if (!sheet) return;
    const onSheetClick: EventListener = (e) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('a')) setOpenState(false);
    };
    sheet.addEventListener('click', onSheetClick);
    onCleanup(() => sheet.removeEventListener('click', onSheetClick));
  });

  return (
    <button
      type="button"
      class={`ccms-nav__toggle ${props.class ?? ''}`}
      aria-expanded={open()}
      aria-label={open() ? 'Close menu' : 'Open menu'}
      onClick={() => setOpenState(!open())}
    >
      <span class="ccms-nav__toggle-icon" aria-hidden="true" />
    </button>
  );
}
