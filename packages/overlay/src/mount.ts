/**
 * Shared mount logic for the CCMS overlay editor.
 *
 * Handles all DOM concerns — status bar, styles, click→edit binding,
 * mutation observer, edit mode lifecycle. The actual save mechanism is
 * pluggable via the `saver` callback so the same UI works against the
 * dev /_ccms/api/update route AND the production editor API (via
 * apiSource).
 *
 * Framework-free. Target: <3 KB gzip.
 */

export interface ParsedRef {
  collection: string;
  id: string;
  field: string;
}

export type Saver = (ref: ParsedRef, value: string) => Promise<{ ok: boolean; error?: string }>;

export interface MountOverlayOptions {
  saver: Saver;
}

const STATUS_COLORS = {
  idle: 'rgba(245, 245, 247, 0.62)',
  saving: '#a78bfa',
  saved: '#10b981',
  error: '#ef4444',
} as const;

type Status = keyof typeof STATUS_COLORS;

export function mountOverlay({ saver }: MountOverlayOptions): void {
  let statusEl: HTMLElement | null = null;
  let statusTimer: ReturnType<typeof setTimeout> | null = null;

  function setStatus(status: Status, message: string): void {
    if (!statusEl) return;
    const dot = statusEl.querySelector<HTMLElement>('.ccms-overlay__dot');
    const text = statusEl.querySelector<HTMLElement>('.ccms-overlay__text');
    if (dot) dot.style.background = STATUS_COLORS[status];
    if (text) text.textContent = message;
    if (statusTimer) clearTimeout(statusTimer);
    if (status === 'saved' || status === 'error') {
      statusTimer = setTimeout(() => setStatus('idle', 'Edit mode'), 2000);
    }
  }

  async function saveField(ref: ParsedRef, value: string): Promise<boolean> {
    setStatus('saving', `Saving ${ref.field}…`);
    const result = await saver(ref, value).catch((err: Error) => ({
      ok: false,
      error: err.message,
    }));
    if (!result.ok) {
      setStatus('error', `Save failed: ${result.error ?? 'unknown'}`);
      return false;
    }
    setStatus('saved', `Saved ${ref.field}`);
    return true;
  }

  function attachEditing(node: HTMLElement): void {
    const idValue = node.getAttribute('data-ccms-id');
    if (!idValue) return;
    const ref = parseRef(idValue);
    if (!ref) return;
    if (node.dataset.ccmsAttached === '1') return;
    node.dataset.ccmsAttached = '1';

    // For now, only treat text-like nodes (not the CTA <a>, which uses a side panel).
    if (node.tagName === 'A') return;

    node.addEventListener('click', (e) => {
      if (node.isContentEditable) return;
      e.preventDefault();
      e.stopPropagation();
      enterEdit(node, ref);
    });
  }

  function enterEdit(node: HTMLElement, ref: ParsedRef): void {
    const original = node.textContent ?? '';
    node.contentEditable = 'plaintext-only';
    node.spellcheck = true;
    node.style.outlineColor = 'var(--color-accent, #a78bfa)';
    node.style.outlineStyle = 'solid';
    node.focus();

    const range = document.createRange();
    range.selectNodeContents(node);
    range.collapse(false);
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(range);

    const commit = async (save: boolean): Promise<void> => {
      node.contentEditable = 'false';
      node.style.outlineStyle = '';
      const next = (node.textContent ?? '').trim();
      if (!save || next === original.trim()) {
        node.textContent = original;
        return;
      }
      const ok = await saveField(ref, next);
      if (!ok) node.textContent = original;
    };

    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.preventDefault();
        node.removeEventListener('keydown', onKey);
        node.removeEventListener('blur', onBlur);
        void commit(false);
      } else if (
        (e.key === 'Enter' && !e.shiftKey) ||
        (e.key === 's' && (e.metaKey || e.ctrlKey))
      ) {
        e.preventDefault();
        node.removeEventListener('keydown', onKey);
        node.removeEventListener('blur', onBlur);
        void commit(true);
      }
    };
    const onBlur = (): void => {
      node.removeEventListener('keydown', onKey);
      node.removeEventListener('blur', onBlur);
      void commit(true);
    };

    node.addEventListener('keydown', onKey);
    node.addEventListener('blur', onBlur);
  }

  function mountStatusBar(): void {
    if (statusEl) return;
    statusEl = document.createElement('div');
    statusEl.className = 'ccms-overlay';
    statusEl.innerHTML = `
      <span class="ccms-overlay__dot" aria-hidden="true"></span>
      <span class="ccms-overlay__text">Edit mode</span>
    `;
    document.body.appendChild(statusEl);
    document.body.setAttribute('data-ccms-edit', '');
  }

  function injectStyles(): void {
    if (document.getElementById('ccms-overlay-styles')) return;
    const style = document.createElement('style');
    style.id = 'ccms-overlay-styles';
    style.textContent = STYLES;
    document.head.appendChild(style);
  }

  function init(): void {
    injectStyles();
    mountStatusBar();
    for (const node of Array.from(document.querySelectorAll<HTMLElement>('[data-ccms-id]'))) {
      attachEditing(node);
    }

    const obs = new MutationObserver((muts) => {
      for (const m of muts) {
        for (const n of Array.from(m.addedNodes)) {
          if (n instanceof HTMLElement) {
            if (n.hasAttribute('data-ccms-id')) attachEditing(n);
            for (const child of Array.from(n.querySelectorAll<HTMLElement>('[data-ccms-id]'))) {
              attachEditing(child);
            }
          }
        }
      }
    });
    obs.observe(document.body, { childList: true, subtree: true });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
}

export function parseRef(value: string): ParsedRef | null {
  const parts = value.split(':');
  if (parts.length !== 3) return null;
  const [collection, id, field] = parts;
  if (!collection || !id || !field) return null;
  return { collection, id, field };
}

const STYLES = `
.ccms-overlay {
  position: fixed;
  bottom: 16px;
  right: 16px;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 8px 14px;
  border-radius: 999px;
  background: rgba(20, 20, 26, 0.92);
  border: 1px solid rgba(245, 245, 247, 0.16);
  backdrop-filter: blur(12px);
  color: rgba(245, 245, 247, 0.86);
  font-family: var(--font-body, 'Geist', system-ui, -apple-system, sans-serif);
  font-size: 12px;
  font-weight: 500;
  line-height: 1.4;
  letter-spacing: 0.02em;
  z-index: 2147483647;
  box-shadow: 0 8px 32px rgba(0, 0, 0, 0.4);
  transition: opacity 200ms ease;
}
.ccms-overlay__dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: rgba(245, 245, 247, 0.62);
  box-shadow: 0 0 8px currentColor;
  transition: background 200ms ease;
}
[data-ccms-edit] [data-ccms-id]:not(a) {
  cursor: text;
  outline: 1px dashed transparent;
  outline-offset: 4px;
  transition: outline-color 120ms ease;
}
[data-ccms-edit] [data-ccms-id]:not(a):hover {
  outline-color: var(--color-accent, #a78bfa);
}
[data-ccms-edit] [data-ccms-id][contenteditable='plaintext-only'] {
  outline-width: 2px;
  outline-style: solid;
  outline-color: var(--color-accent, #a78bfa);
}
`;
