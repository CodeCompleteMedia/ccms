/**
 * ccms · overlay client
 *
 * Dev-only inline content editor. Activated when injected by ccmsOverlay().
 * Walks the DOM finding [data-ccms-id] nodes, attaches inline editing, and
 * POSTs changes to /_ccms/api/update.
 *
 * Framework-free. Target: <3kb gzip.
 */

interface ParsedRef {
  collection: string;
  id: string;
  field: string;
}

const STATUS_COLORS = {
  idle: 'rgba(245, 245, 247, 0.62)',
  saving: '#a78bfa',
  saved: '#10b981',
  error: '#ef4444',
} as const;

type Status = keyof typeof STATUS_COLORS;

let statusEl: HTMLElement | null = null;
let statusTimer: ReturnType<typeof setTimeout> | null = null;

function parseRef(value: string): ParsedRef | null {
  const parts = value.split(':');
  if (parts.length !== 3) return null;
  const [collection, id, field] = parts;
  if (!collection || !id || !field) return null;
  return { collection, id, field };
}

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
  try {
    const res = await fetch('/_ccms/api/update', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...ref, value }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({ error: 'unknown' }));
      setStatus('error', `Save failed: ${(err as { error?: string }).error ?? res.status}`);
      return false;
    }
    setStatus('saved', `Saved ${ref.field}`);
    return true;
  } catch (err) {
    setStatus('error', `Save failed: ${(err as Error).message}`);
    return false;
  }
}

function attachEditing(node: HTMLElement): void {
  const idValue = node.getAttribute('data-ccms-id');
  if (!idValue) return;
  const ref = parseRef(idValue);
  if (!ref) return;
  if (node.dataset.ccmsAttached === '1') return;
  node.dataset.ccmsAttached = '1';

  // For now, only treat text-like nodes (not the CTA <a>, which uses a side panel).
  const isLink = node.tagName === 'A';
  if (isLink) return; // v1: skip; later add link picker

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

  // Place caret at end.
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
    } else if ((e.key === 'Enter' && !e.shiftKey) || (e.key === 's' && (e.metaKey || e.ctrlKey))) {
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
  style.textContent = `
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
  document.head.appendChild(style);
}

function init(): void {
  injectStyles();
  mountStatusBar();
  document.querySelectorAll<HTMLElement>('[data-ccms-id]').forEach(attachEditing);

  // Watch for new nodes (HMR-rendered or dynamically inserted).
  const obs = new MutationObserver((muts) => {
    for (const m of muts) {
      m.addedNodes.forEach((n) => {
        if (n instanceof HTMLElement) {
          if (n.hasAttribute('data-ccms-id')) attachEditing(n);
          n.querySelectorAll<HTMLElement>('[data-ccms-id]').forEach(attachEditing);
        }
      });
    }
  });
  obs.observe(document.body, { childList: true, subtree: true });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
