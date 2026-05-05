/**
 * ccms · demo · editor-as-demo
 *
 * Demo's "click to edit" experience. Edits persist in localStorage (their
 * browser only, no backend). Page-aware:
 *   - "/"           → applies text overrides to home cards only (read-only)
 *   - "/work*"      → full editing: text, pin toggles, treatment chips, +Add
 *
 * Design contract (briefs/editor-as-demo.md):
 *   - Active hint after 1500ms idle, fades after 3000ms or on cursor-near-target
 *   - First save of session reveals the floating chip (always-fresh, not once-ever)
 *   - Reset clears localStorage and reloads
 *   - prefers-reduced-motion respected
 *   - Mobile keyboard handled via scroll-margin-block: 25vh on editable nodes
 */

const STORAGE_PREFIX = 'ccms-demo:';
const HINT_IDLE_MS = 1500;
const HINT_VISIBLE_MS = 3000;
const SAVED_PULSE_MS = 600;

/** Static text fields that are always editable (Hero, Nav). */
const EDITABLE_FIELDS = new Set([
  'hero:home:headline',
  'hero:home:subhead',
  'hero:home:cta.label',
]);

/** data-ccms-link-href fields with link-picker editing enabled. */
const EDITABLE_LINK_FIELDS = new Set(['hero:home:cta.href']);

/** Page mode determines which dynamic fields get attached. */
type PageMode = 'home' | 'work-list' | 'work-detail' | 'work-draft' | 'other';

function detectPageMode(): PageMode {
  const path = window.location.pathname;
  if (path === '/' || path === '') return 'home';
  if (path === '/work' || path === '/work/') return 'work-list';
  if (path === '/work/draft' || path === '/work/draft/') return 'work-draft';
  if (path.startsWith('/work/')) return 'work-detail';
  return 'other';
}

const pageMode = detectPageMode();

interface Refs {
  hintEl: HTMLElement | null;
  chipEl: HTMLElement | null;
}

const refs: Refs = { hintEl: null, chipEl: null };
let hintTimer: ReturnType<typeof setTimeout> | null = null;
let hintHideTimer: ReturnType<typeof setTimeout> | null = null;
let firstSaveSeen = false;
let chipDismissed = false;

const reducedMotion = (): boolean =>
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function storageKey(field: string): string {
  return `${STORAGE_PREFIX}${field}`;
}

function escapeAttr(value: string): string {
  return value.replace(/"/g, '&quot;');
}

/* -------------------------------------------------------------------------- */
/*  Override application (applies localStorage values to rendered DOM)        */
/* -------------------------------------------------------------------------- */

function applyStoredOverrides(): void {
  // Static text fields (Hero/Nav).
  for (const field of EDITABLE_FIELDS) {
    const node = document.querySelector<HTMLElement>(`[data-ccms-id="${field}"]`);
    if (!node) continue;
    const stored = localStorage.getItem(storageKey(field));
    if (stored !== null) node.textContent = stored;
  }

  // Static link fields.
  for (const field of EDITABLE_LINK_FIELDS) {
    const node = document.querySelector<HTMLAnchorElement>(`[data-ccms-link-href="${field}"]`);
    if (!node) continue;
    const stored = localStorage.getItem(storageKey(field));
    if (stored !== null) node.href = stored;
  }

  // Dynamic project-scoped text fields (any data-ccms-id starting with "projects:").
  document.querySelectorAll<HTMLElement>('[data-ccms-id^="projects:"]').forEach((node) => {
    const field = node.getAttribute('data-ccms-id');
    if (!field) return;
    const stored = localStorage.getItem(storageKey(field));
    if (stored !== null) node.textContent = stored;
  });

  // Boolean overrides (pin toggles).
  document.querySelectorAll<HTMLElement>('[data-ccms-bool]').forEach((node) => {
    const field = node.getAttribute('data-ccms-bool');
    if (!field) return;
    const stored = localStorage.getItem(storageKey(field));
    if (stored !== null) {
      const next = stored === 'true';
      applyBoolNode(node, next);
    }
  });

  // Enum overrides (treatment chips) — find the chip group, set the active one.
  const seenEnumFields = new Set<string>();
  document.querySelectorAll<HTMLElement>('[data-ccms-enum]').forEach((node) => {
    const field = node.getAttribute('data-ccms-enum');
    if (!field || seenEnumFields.has(field)) return;
    seenEnumFields.add(field);
    const stored = localStorage.getItem(storageKey(field));
    if (stored === null) return;
    applyEnumGroup(field, stored);
  });
}

function applyBoolNode(node: HTMLElement, value: boolean): void {
  node.dataset.value = String(value);
  node.setAttribute('aria-pressed', String(value));
  const star = node.querySelector<HTMLElement>('.work__pin-star');
  const label = node.querySelector<HTMLElement>('.work__pin-label');
  if (star) star.textContent = value ? '★' : '☆';
  if (label) label.textContent = value ? 'Featured' : 'Pin';
}

function applyEnumGroup(field: string, value: string): void {
  document
    .querySelectorAll<HTMLElement>(`[data-ccms-enum="${field}"]`)
    .forEach((chip) => {
      chip.setAttribute('aria-pressed', String(chip.dataset.value === value));
    });
  // If this is a cover.treatment field on /work/[slug], swap the cover render.
  if (/^projects:.+:cover\.treatment$/.test(field)) {
    const slug = field.split(':')[1] ?? '';
    rerenderCoverForSlug(slug);
  }
}

/* -------------------------------------------------------------------------- */
/*  Cover rendering (client-side, mirrors Cover.astro)                        */
/* -------------------------------------------------------------------------- */

interface ClientProject {
  slug: string;
  title: string;
  year: number;
  roles: string[];
  summary?: string;
  cover:
    | { kind: 'image'; src: string; alt: string }
    | { kind: 'typographic'; treatment: 'grid' | 'monogram' | 'bleed' };
  alwaysFeature: boolean;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderCover(project: ClientProject, size: 'feature' | 'sibling'): string {
  const sizeClass = `ccms-cover--${size}`;
  if (project.cover.kind === 'image') {
    return `<div class="ccms-cover ccms-cover--image ${sizeClass}">
      <img src="${escapeAttr(project.cover.src)}" alt="${escapeAttr(project.cover.alt)}" loading="lazy" decoding="async" />
    </div>`;
  }
  const t = project.cover.treatment;
  const initial = (project.title.charAt(0) || '').toUpperCase();
  const yy = String(project.year).slice(-2);
  const title = escapeHtml(project.title);
  const role0 = escapeHtml(project.roles[0] ?? '');
  const role1 = project.roles.length > 1 ? escapeHtml(project.roles[1]!) : '';
  const metaJoined = escapeHtml([project.year, ...project.roles].join(' · '));

  if (t === 'grid') {
    return `<div class="ccms-cover ccms-cover--grid ${sizeClass}" aria-hidden="true">
      <span class="ccms-cover__corner ccms-cover__corner--tl">${yy}</span>
      <span class="ccms-cover__corner ccms-cover__corner--tr">${role0}</span>
      <span class="ccms-cover__center">${title}</span>
      <span class="ccms-cover__corner ccms-cover__corner--bl">
        <span class="ccms-cover__rule" aria-hidden="true"></span>
        ${project.year}
      </span>
      <span class="ccms-cover__corner ccms-cover__corner--br">${role1}</span>
    </div>`;
  }
  if (t === 'monogram') {
    return `<div class="ccms-cover ccms-cover--monogram ${sizeClass}" aria-hidden="true">
      <span class="ccms-cover__monogram">${escapeHtml(initial)}</span>
      <span class="ccms-cover__wordmark">${title}</span>
    </div>`;
  }
  // bleed
  return `<div class="ccms-cover ccms-cover--bleed ${sizeClass}" aria-hidden="true">
    <span class="ccms-cover__bleed-title">${title}</span>
    <span class="ccms-cover__bleed-meta">${metaJoined}</span>
  </div>`;
}

function rerenderCoverForSlug(slug: string): void {
  const project = readClientProject(slug);
  if (!project) return;
  document
    .querySelectorAll<HTMLElement>(`[data-project-slug="${slug}"]`)
    .forEach((row) => {
      const wrap = row.querySelector<HTMLElement>('.work__row-cover-frame');
      if (!wrap) return;
      wrap.innerHTML = renderCover(project, 'sibling');
    });
  // Detail page cover wrapper.
  const detail = document.querySelector<HTMLElement>('.project__cover-wrap');
  if (detail && pageMode === 'work-detail' && detail.dataset.projectSlug === slug) {
    // Best-effort: replace the contained cover element.
    const existing = detail.querySelector<HTMLElement>('.ccms-cover');
    if (existing) existing.outerHTML = renderCover(project, 'feature');
  }
}

/**
 * Reconstructs a project's current state by reading the SSR'd DOM + localStorage.
 * Used by rerenderCoverForSlug. Best-effort; falls back to DOM scrape.
 */
function readClientProject(slug: string): ClientProject | null {
  const titleNode = document.querySelector<HTMLElement>(
    `[data-ccms-id="projects:${slug}:title"]`,
  );
  if (!titleNode) return null;
  const title = titleNode.textContent?.trim() ?? '';

  const yearNode = document.querySelector<HTMLElement>(
    `[data-ccms-id="projects:${slug}:year"]`,
  );
  const yearText = yearNode?.textContent?.trim() ?? '';
  const year = parseInt(yearText, 10) || new Date().getFullYear();

  const roles: string[] = [];
  let i = 0;
  while (true) {
    const roleNode = document.querySelector<HTMLElement>(
      `[data-ccms-id="projects:${slug}:roles.${i}"]`,
    );
    if (!roleNode) break;
    const text = roleNode.textContent?.trim();
    if (text) roles.push(text);
    i += 1;
  }

  const summaryNode = document.querySelector<HTMLElement>(
    `[data-ccms-id="projects:${slug}:summary"]`,
  );
  const summary = summaryNode?.textContent?.trim();

  const treatmentField = `projects:${slug}:cover.treatment`;
  const treatmentOverride = localStorage.getItem(storageKey(treatmentField)) as
    | 'grid'
    | 'monogram'
    | 'bleed'
    | null;
  // Default treatment from the existing cover markup in the DOM.
  const existingCover = document.querySelector<HTMLElement>(
    `[data-project-slug="${slug}"] .ccms-cover, .project__cover-wrap[data-project-slug="${slug}"] .ccms-cover`,
  );
  let treatment: 'grid' | 'monogram' | 'bleed' = 'grid';
  if (treatmentOverride) {
    treatment = treatmentOverride;
  } else if (existingCover) {
    if (existingCover.classList.contains('ccms-cover--monogram')) treatment = 'monogram';
    else if (existingCover.classList.contains('ccms-cover--bleed')) treatment = 'bleed';
  }

  const alwaysFeatureNode = document.querySelector<HTMLElement>(
    `[data-ccms-bool="projects:${slug}:alwaysFeature"]`,
  );
  const alwaysFeature = alwaysFeatureNode?.dataset.value === 'true';

  return {
    slug,
    title,
    year,
    roles,
    summary: summary || undefined,
    cover: { kind: 'typographic', treatment },
    alwaysFeature,
  };
}

/* -------------------------------------------------------------------------- */
/*  Editing attach (text, link, bool, enum)                                   */
/* -------------------------------------------------------------------------- */

function attachEditing(): void {
  document.documentElement.dataset.ccmsEdit = '';

  // Static text fields (Hero/Nav) — always editable.
  for (const field of EDITABLE_FIELDS) {
    const node = document.querySelector<HTMLElement>(`[data-ccms-id="${field}"]`);
    if (!node) continue;
    attachTextEditor(node, field);
  }

  // Project text fields are only editable on the per-project detail page or
  // the draft detail page. The /work list shows projects but routes editing
  // through the title link → /work/<slug> or /work/draft#<slug>.
  if (pageMode === 'work-detail' || pageMode === 'work-draft') {
    document
      .querySelectorAll<HTMLElement>('[data-ccms-id^="projects:"]')
      .forEach((node) => {
        const field = node.getAttribute('data-ccms-id');
        if (!field) return;
        attachTextEditor(node, field);
      });
  }
}

function attachTextEditor(node: HTMLElement, field: string): void {
  if (node.dataset.ccmsTextAttached === '1') return;
  node.dataset.ccmsTextAttached = '1';
  node.style.scrollMarginBlock = '25vh';
  node.addEventListener('click', (e) => {
    if (node.isContentEditable) return;
    e.preventDefault();
    e.stopPropagation();
    enterEdit(node, field);
  });
}

/** Matches `projects:<slug>:alwaysFeature` — the single-selection family. */
const PROJECT_FEATURE_FIELD = /^projects:.+:alwaysFeature$/;

function attachBooleanToggles(): void {
  document.querySelectorAll<HTMLElement>('[data-ccms-bool]').forEach((node) => {
    if (node.dataset.ccmsBoolAttached === '1') return;
    node.dataset.ccmsBoolAttached = '1';
    node.addEventListener('click', (e) => {
      e.preventDefault();
      const field = node.getAttribute('data-ccms-bool');
      if (!field) return;
      const current = node.dataset.value === 'true';
      const next = !current;

      // Single-selection: when pinning a project as Featured, unpin any others.
      if (next && PROJECT_FEATURE_FIELD.test(field)) {
        document
          .querySelectorAll<HTMLElement>('[data-ccms-bool]')
          .forEach((other) => {
            const otherField = other.getAttribute('data-ccms-bool');
            if (!otherField || otherField === field) return;
            if (!PROJECT_FEATURE_FIELD.test(otherField)) return;
            if (other.dataset.value !== 'true') return;
            applyBoolNode(other, false);
            localStorage.setItem(storageKey(otherField), 'false');
          });
      }

      applyBoolNode(node, next);
      // Sync any other instance of the same field (list + detail).
      document
        .querySelectorAll<HTMLElement>(`[data-ccms-bool="${field}"]`)
        .forEach((other) => {
          if (other !== node) applyBoolNode(other, next);
        });
      localStorage.setItem(storageKey(field), String(next));
      pulse(node);
      onFirstSave();
    });
  });
}

/* -------------------------------------------------------------------------- */
/*  Delete (project removal)                                                  */
/* -------------------------------------------------------------------------- */

const DELETE_CONFIRM_MS = 3000;

function deletedKey(slug: string): string {
  return storageKey(`projects:${slug}:deleted`);
}

function isDeleted(slug: string): boolean {
  return localStorage.getItem(deletedKey(slug)) === 'true';
}

function attachDeleteButtons(): void {
  document.querySelectorAll<HTMLButtonElement>('[data-ccms-delete]').forEach((btn) => {
    if (btn.dataset.ccmsDeleteAttached === '1') return;
    btn.dataset.ccmsDeleteAttached = '1';

    const slug = btn.getAttribute('data-ccms-delete');
    if (!slug) return;

    const labelEl = btn.querySelector<HTMLElement>('.work__delete-label');
    let confirmTimer: ReturnType<typeof setTimeout> | null = null;
    const labelDefault = 'Delete';
    const labelConfirm = 'Sure?';

    const exitConfirming = (): void => {
      btn.dataset.confirming = '';
      if (labelEl) labelEl.textContent = labelDefault;
      if (confirmTimer) {
        clearTimeout(confirmTimer);
        confirmTimer = null;
      }
    };

    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (btn.dataset.confirming !== '1') {
        btn.dataset.confirming = '1';
        if (labelEl) labelEl.textContent = labelConfirm;
        if (confirmTimer) clearTimeout(confirmTimer);
        confirmTimer = setTimeout(exitConfirming, DELETE_CONFIRM_MS);
        return;
      }
      // Second click within window → confirm
      exitConfirming();
      deleteProject(slug);
    });

    // Click anywhere outside while confirming → cancel
    document.addEventListener('pointerdown', (e) => {
      if (btn.dataset.confirming !== '1') return;
      if (btn.contains(e.target as Node)) return;
      exitConfirming();
    });
  });
}

function deleteProject(slug: string): void {
  // Remove from added array if present, OR mark file-based as deleted.
  const added = readAdded();
  if (added.some((p) => p.slug === slug)) {
    writeAdded(added.filter((p) => p.slug !== slug));
  } else {
    localStorage.setItem(deletedKey(slug), 'true');
  }
  onFirstSave();

  // If we're on a detail/draft page, navigate back to /work.
  if (pageMode === 'work-detail' || pageMode === 'work-draft') {
    window.location.href = '/work';
    return;
  }

  // On /work list: fade out the row, then remove from DOM.
  const row = document.querySelector<HTMLElement>(`[data-project-slug="${slug}"]`);
  if (!row) return;
  if (reducedMotion()) {
    row.remove();
    return;
  }
  row.style.transition = 'opacity 200ms var(--motion-ease-out-quart)';
  row.style.opacity = '0';
  setTimeout(() => row.remove(), 220);
}

/**
 * Filter out projects marked as deleted in localStorage. On /work list, hide
 * the row entirely. On detail pages, redirect back to /work.
 */
function applyDeletions(): void {
  if (pageMode === 'work-detail') {
    // Detail page reads slug from URL.
    const slug = window.location.pathname.split('/').pop() ?? '';
    if (slug && isDeleted(slug)) {
      window.location.href = '/work';
      return;
    }
  }
  if (pageMode === 'work-draft') {
    const slug = window.location.hash.replace(/^#/, '');
    if (slug && isDeleted(slug)) {
      window.location.href = '/work';
      return;
    }
  }
  if (pageMode === 'work-list') {
    document.querySelectorAll<HTMLElement>('[data-project-slug]').forEach((row) => {
      const slug = row.dataset.projectSlug;
      if (slug && isDeleted(slug)) row.remove();
    });
  }
}

/**
 * Enforce single-selection at init time. If multiple projects are marked
 * featured (e.g. from stale localStorage or from file content), keep only
 * the first one and unpin the rest.
 */
function enforceSingleFeatured(): void {
  const featuredNodes: HTMLElement[] = [];
  document.querySelectorAll<HTMLElement>('[data-ccms-bool]').forEach((node) => {
    const field = node.getAttribute('data-ccms-bool');
    if (!field || !PROJECT_FEATURE_FIELD.test(field)) return;
    if (node.dataset.value === 'true') featuredNodes.push(node);
  });
  if (featuredNodes.length <= 1) return;
  // Keep the first; unpin the rest.
  for (let i = 1; i < featuredNodes.length; i++) {
    const node = featuredNodes[i]!;
    const field = node.getAttribute('data-ccms-bool');
    if (!field) continue;
    applyBoolNode(node, false);
    localStorage.setItem(storageKey(field), 'false');
  }
}

function attachEnumChips(): void {
  document.querySelectorAll<HTMLElement>('[data-ccms-enum]').forEach((chip) => {
    if (chip.dataset.ccmsEnumAttached === '1') return;
    chip.dataset.ccmsEnumAttached = '1';
    chip.addEventListener('click', (e) => {
      e.preventDefault();
      const field = chip.getAttribute('data-ccms-enum');
      const value = chip.dataset.value;
      if (!field || !value) return;
      localStorage.setItem(storageKey(field), value);
      applyEnumGroup(field, value);
      pulse(chip);
      onFirstSave();
    });
  });
}

function onFirstSave(): void {
  if (firstSaveSeen) return;
  firstSaveSeen = true;
  showChip();
}

/* -------------------------------------------------------------------------- */
/*  Add project (work-list only)                                              */
/* -------------------------------------------------------------------------- */

interface AddedProject {
  slug: string;
  title: string;
  year: number;
  roles: string[];
  summary?: string;
  cover: { kind: 'typographic'; treatment: 'grid' };
  alwaysFeature: boolean;
}

function readAdded(): AddedProject[] {
  try {
    const raw = localStorage.getItem(storageKey('projects:added'));
    return raw ? (JSON.parse(raw) as AddedProject[]) : [];
  } catch {
    return [];
  }
}

function writeAdded(projects: AddedProject[]): void {
  localStorage.setItem(storageKey('projects:added'), JSON.stringify(projects));
}

function uniqueSlug(base: string, existing: Set<string>): string {
  let slug = base || `project`;
  let i = 2;
  while (existing.has(slug)) {
    slug = `${base}-${i}`;
    i += 1;
  }
  return slug;
}

function attachAddProject(): void {
  const button = document.querySelector<HTMLButtonElement>('[data-action="add-project"]');
  if (!button || button.dataset.ccmsAddAttached === '1') return;
  button.dataset.ccmsAddAttached = '1';
  button.addEventListener('click', (e) => {
    e.preventDefault();
    addProject();
  });
}

function addProject(): void {
  const list = document.querySelector<HTMLOListElement>('[data-projects-list]');
  const template = document.querySelector<HTMLTemplateElement>('#work-row-template');
  if (!list || !template) return;

  const existingSlugs = new Set<string>();
  list
    .querySelectorAll<HTMLElement>('[data-project-slug]')
    .forEach((row) => existingSlugs.add(row.dataset.projectSlug ?? ''));
  readAdded().forEach((p) => existingSlugs.add(p.slug));

  const baseSlug = uniqueSlug('new-project', existingSlugs);
  const project: AddedProject = {
    slug: baseSlug,
    title: 'New project',
    year: new Date().getFullYear(),
    roles: ['Brand'],
    summary: 'A short description.',
    cover: { kind: 'typographic', treatment: 'grid' },
    alwaysFeature: false,
  };

  // Persist
  const added = readAdded();
  added.unshift(project);
  writeAdded(added);

  // Render row
  const fragment = template.content.cloneNode(true) as DocumentFragment;
  const row = fragment.querySelector<HTMLElement>('[data-project-slug]');
  if (!row) return;
  row.dataset.projectSlug = project.slug;

  // Cover
  const frame = row.querySelector<HTMLElement>('.work__row-cover-frame');
  if (frame) frame.innerHTML = renderCover(project, 'sibling');

  // Bind text fields
  const yearNode = row.querySelector<HTMLElement>('[data-bind="year"]');
  if (yearNode) {
    yearNode.textContent = String(project.year);
    yearNode.setAttribute('data-ccms-id', `projects:${project.slug}:year`);
    yearNode.removeAttribute('data-bind');
  }
  // Year inside cover (data-bind="year" on the cover got replaced by renderCover, so
  // only the meta-row year span remains to bind).
  const titleNode = row.querySelector<HTMLElement>('[data-bind="title"]');
  if (titleNode) {
    titleNode.textContent = project.title;
    titleNode.setAttribute('data-ccms-id', `projects:${project.slug}:title`);
    titleNode.removeAttribute('data-bind');
  }
  const summaryNode = row.querySelector<HTMLElement>('[data-bind="summary"]');
  if (summaryNode) {
    summaryNode.textContent = project.summary ?? '';
    summaryNode.setAttribute('data-ccms-id', `projects:${project.slug}:summary`);
    summaryNode.removeAttribute('data-bind');
  }
  const rolesNode = row.querySelector<HTMLElement>('[data-bind="roles"]');
  if (rolesNode) {
    rolesNode.innerHTML = project.roles
      .map(
        (r, i) =>
          `${i > 0 ? '<span class="work__row-roles-sep" aria-hidden="true">·</span>' : ''}<span data-ccms-id="projects:${project.slug}:roles.${i}">${escapeHtml(r)}</span>`,
      )
      .join('');
    rolesNode.removeAttribute('data-bind');
  }

  // Pin button
  const pinBtn = row.querySelector<HTMLButtonElement>('.work__pin');
  if (pinBtn) {
    pinBtn.setAttribute('data-ccms-bool', `projects:${project.slug}:alwaysFeature`);
    pinBtn.setAttribute('aria-label', `Pin ${project.title}`);
  }

  // Delete button — bind slug
  const deleteBtn = row.querySelector<HTMLButtonElement>('.work__delete');
  if (deleteBtn) {
    deleteBtn.setAttribute('data-ccms-delete', project.slug);
    deleteBtn.setAttribute('aria-label', `Delete ${project.title}`);
  }

  // Detail links — added projects use the dedicated draft route (v1), where
  // demo-editor renders the project from localStorage by hash slug.
  const draftHref = `/work/draft#${project.slug}`;
  const coverLink = row.querySelector<HTMLAnchorElement>('.work__row-cover');
  const titleLink = row.querySelector<HTMLAnchorElement>('.work__row-title a');
  if (coverLink) coverLink.href = draftHref;
  if (titleLink) titleLink.href = draftHref;

  // Insert at top
  list.prepend(fragment);

  // Attach editors to the new row
  attachEditing();
  attachBooleanToggles();
  attachDeleteButtons();

  pulse(pinBtn ?? row);
  onFirstSave();
}

/* -------------------------------------------------------------------------- */
/*  Text edit (existing flow)                                                 */
/* -------------------------------------------------------------------------- */

function enterEdit(node: HTMLElement, field: string): void {
  cancelHint();
  const original = node.textContent ?? '';
  node.contentEditable = 'plaintext-only';
  node.spellcheck = true;
  node.focus();

  const range = document.createRange();
  range.selectNodeContents(node);
  range.collapse(false);
  const sel = window.getSelection();
  sel?.removeAllRanges();
  sel?.addRange(range);

  const commit = (save: boolean): void => {
    node.contentEditable = 'false';
    const next = (node.textContent ?? '').trim();
    if (!save) {
      node.textContent = original;
      return;
    }
    if (next === original.trim() || next === '') {
      node.textContent = original;
      return;
    }
    localStorage.setItem(storageKey(field), next);
    // If this is a project field, sync to other instances (list + detail + home).
    if (field.startsWith('projects:')) {
      document
        .querySelectorAll<HTMLElement>(`[data-ccms-id="${field}"]`)
        .forEach((other) => {
          if (other !== node) other.textContent = next;
        });
    }
    pulse(node);
    onFirstSave();
  };

  const onKey = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') {
      e.preventDefault();
      teardown();
      commit(false);
    } else if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      teardown();
      commit(true);
    }
  };
  const onBlur = (): void => {
    teardown();
    commit(true);
  };
  const teardown = (): void => {
    node.removeEventListener('keydown', onKey);
    node.removeEventListener('blur', onBlur);
  };
  node.addEventListener('keydown', onKey);
  node.addEventListener('blur', onBlur);
}

function pulse(node: HTMLElement): void {
  if (reducedMotion()) return;
  node.dataset.ccmsSaved = '1';
  setTimeout(() => {
    delete node.dataset.ccmsSaved;
  }, SAVED_PULSE_MS);
}

/* -------------------------------------------------------------------------- */
/*  Link picker (Hero CTA href)                                               */
/* -------------------------------------------------------------------------- */

function attachLinkEditing(): void {
  for (const field of EDITABLE_LINK_FIELDS) {
    const anchor = document.querySelector<HTMLAnchorElement>(`[data-ccms-link-href="${field}"]`);
    if (!anchor) continue;
    if (anchor.dataset.ccmsLinkAttached === '1') continue;
    anchor.dataset.ccmsLinkAttached = '1';

    const pencil = document.createElement('button');
    pencil.type = 'button';
    pencil.className = 'ccms-demo-link-edit';
    pencil.setAttribute('aria-label', 'Edit link');
    pencil.innerHTML = '<span aria-hidden="true">✎</span>';
    pencil.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      openLinkEditor(anchor, field);
    });
    anchor.appendChild(pencil);
  }
}

function openLinkEditor(anchor: HTMLAnchorElement, field: string): void {
  cancelHint();
  document.querySelectorAll('.ccms-demo-link-popover').forEach((el) => el.remove());

  const popover = document.createElement('div');
  popover.className = 'ccms-demo-link-popover';
  popover.setAttribute('role', 'dialog');
  popover.setAttribute('aria-label', 'Edit link');

  const inputId = `ccms-link-input-${Date.now().toString(36)}`;
  const labelEl = document.createElement('label');
  labelEl.className = 'ccms-demo-link-popover__label';
  labelEl.htmlFor = inputId;
  labelEl.textContent = 'Link';

  const input = document.createElement('input');
  input.id = inputId;
  input.className = 'ccms-demo-link-popover__input';
  input.type = 'url';
  input.placeholder = 'https:// or /path';
  input.value = anchor.href;

  const hint = document.createElement('span');
  hint.className = 'ccms-demo-link-popover__hint';
  hint.textContent = 'Enter to save · Esc to cancel';

  popover.append(labelEl, input, hint);
  document.body.appendChild(popover);

  const rect = anchor.getBoundingClientRect();
  popover.style.setProperty('--link-x', `${rect.left + rect.width / 2}px`);
  popover.style.setProperty('--link-y', `${rect.top}px`);
  requestAnimationFrame(() => {
    popover.dataset.visible = '1';
  });

  input.focus();
  input.select();

  let committed = false;
  const cleanup = (): void => {
    window.removeEventListener('keydown', onKey);
    document.removeEventListener('pointerdown', onOutside, true);
    popover.remove();
  };

  const save = (): void => {
    if (committed) return;
    committed = true;
    const value = input.value.trim();
    if (value && value !== anchor.href) {
      localStorage.setItem(storageKey(field), value);
      anchor.href = value;
      pulse(anchor);
      onFirstSave();
    }
    cleanup();
  };
  const cancel = (): void => {
    if (committed) return;
    committed = true;
    cleanup();
  };
  const onKey = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') {
      e.preventDefault();
      cancel();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      save();
    }
  };
  const onOutside = (e: PointerEvent): void => {
    if (popover.contains(e.target as Node)) return;
    save();
  };

  window.addEventListener('keydown', onKey);
  setTimeout(() => document.addEventListener('pointerdown', onOutside, true), 0);
}

/* -------------------------------------------------------------------------- */
/*  Active hint                                                               */
/* -------------------------------------------------------------------------- */

function buildHint(): HTMLElement {
  const el = document.createElement('div');
  el.className = 'ccms-demo-hint';
  el.setAttribute('aria-hidden', 'true');
  el.textContent = 'Click to edit.';
  document.body.appendChild(el);
  return el;
}

function positionHint(target: HTMLElement, hint: HTMLElement): void {
  const rect = target.getBoundingClientRect();
  hint.style.setProperty('--hint-x', `${rect.left + rect.width / 2}px`);
  hint.style.setProperty('--hint-y', `${rect.top - 8}px`);
}

function showHint(): void {
  const target = document.querySelector<HTMLElement>('[data-ccms-id="hero:home:headline"]');
  if (!target) return;
  if (!refs.hintEl) refs.hintEl = buildHint();
  positionHint(target, refs.hintEl);
  target.dataset.ccmsHinted = '1';
  refs.hintEl.dataset.visible = '1';
  if (hintHideTimer) clearTimeout(hintHideTimer);
  hintHideTimer = setTimeout(hideHint, HINT_VISIBLE_MS);
}

function hideHint(): void {
  if (refs.hintEl) delete refs.hintEl.dataset.visible;
  const target = document.querySelector<HTMLElement>('[data-ccms-id="hero:home:headline"]');
  if (target) delete target.dataset.ccmsHinted;
}

function cancelHint(): void {
  if (hintTimer) clearTimeout(hintTimer);
  hintTimer = null;
  hideHint();
}

function scheduleHint(): void {
  if (firstSaveSeen) return;
  if (pageMode !== 'home') return; // hint targets the home headline only
  if (hintTimer) clearTimeout(hintTimer);
  hintTimer = setTimeout(showHint, HINT_IDLE_MS);
}

function watchIdle(): void {
  if (pageMode !== 'home') return;
  scheduleHint();
  const reset = (): void => {
    if (firstSaveSeen) return;
    cancelHint();
    scheduleHint();
  };
  let lastReset = 0;
  const throttledReset = (): void => {
    const now = Date.now();
    if (now - lastReset < 100) return;
    lastReset = now;
    reset();
  };
  window.addEventListener('pointermove', throttledReset, { passive: true });
  window.addEventListener('keydown', throttledReset);

  const target = document.querySelector<HTMLElement>('[data-ccms-id="hero:home:headline"]');
  target?.addEventListener('pointerenter', () => {
    cancelHint();
    if (hintTimer) clearTimeout(hintTimer);
    hintTimer = null;
  });
}

/* -------------------------------------------------------------------------- */
/*  Conversion chip                                                           */
/* -------------------------------------------------------------------------- */

function buildChip(): HTMLElement {
  const el = document.createElement('aside');
  el.className = 'ccms-demo-chip';
  el.setAttribute('role', 'complementary');
  el.setAttribute('aria-label', 'Demo controls');
  el.innerHTML = `
    <button type="button" class="ccms-demo-chip__reset" data-action="reset">Reset</button>
    <span class="ccms-demo-chip__divider" aria-hidden="true"></span>
    <a class="ccms-demo-chip__cta" href="/contact">
      Want this for your client?
      <span class="ccms-demo-chip__cta-strong">Talk to us</span>
      <span aria-hidden="true">→</span>
    </a>
    <button type="button" class="ccms-demo-chip__close" aria-label="Dismiss" data-action="dismiss">×</button>
  `;
  el.addEventListener('click', (e) => {
    const target = e.target as HTMLElement | null;
    const action = target?.closest<HTMLElement>('[data-action]')?.dataset.action;
    if (action === 'reset') {
      e.preventDefault();
      reset();
    } else if (action === 'dismiss') {
      e.preventDefault();
      hideChip();
    }
  });
  document.body.appendChild(el);
  return el;
}

function showChip(): void {
  if (chipDismissed) return;
  if (!refs.chipEl) refs.chipEl = buildChip();
  refs.chipEl.dataset.visible = '1';
}

function hideChip(): void {
  chipDismissed = true;
  if (refs.chipEl) delete refs.chipEl.dataset.visible;
}

function reset(): void {
  for (let i = localStorage.length - 1; i >= 0; i--) {
    const key = localStorage.key(i);
    if (key && key.startsWith(STORAGE_PREFIX)) {
      localStorage.removeItem(key);
    }
  }
  window.location.reload();
}

/* -------------------------------------------------------------------------- */
/*  Draft detail page (work-draft mode)                                       */
/* -------------------------------------------------------------------------- */

function populateDraft(): void {
  if (pageMode !== 'work-draft') return;
  const slug = window.location.hash.replace(/^#/, '');
  const detail = document.querySelector<HTMLElement>('[data-draft-detail]');
  const empty = document.querySelector<HTMLElement>('[data-draft-empty]');
  if (!detail || !empty) return;

  if (!slug) {
    empty.hidden = false;
    return;
  }

  const added = readAdded();
  const project = added.find((p) => p.slug === slug);
  if (!project) {
    empty.hidden = false;
    return;
  }

  detail.hidden = false;

  // Apply any text overrides BEFORE displaying.
  const titleOverride = localStorage.getItem(storageKey(`projects:${slug}:title`));
  const summaryOverride = localStorage.getItem(storageKey(`projects:${slug}:summary`));
  const yearOverride = localStorage.getItem(storageKey(`projects:${slug}:year`));
  const treatmentOverride = localStorage.getItem(
    storageKey(`projects:${slug}:cover.treatment`),
  ) as 'grid' | 'monogram' | 'bleed' | null;
  const featuredOverride = localStorage.getItem(storageKey(`projects:${slug}:alwaysFeature`));

  const title = titleOverride ?? project.title;
  const summary = summaryOverride ?? project.summary ?? '';
  const yearText = yearOverride ?? String(project.year);
  const treatment = treatmentOverride ?? project.cover.treatment;
  const isFeatured = featuredOverride === null
    ? project.alwaysFeature
    : featuredOverride === 'true';

  const renderProject: ClientProject = {
    ...project,
    title,
    summary: summary || undefined,
    year: parseInt(yearText, 10) || project.year,
    cover: { kind: 'typographic', treatment },
    alwaysFeature: isFeatured,
  };

  // Title
  const titleEl = detail.querySelector<HTMLElement>('[data-draft-bind="title"]');
  if (titleEl) {
    titleEl.textContent = title;
    titleEl.setAttribute('data-ccms-id', `projects:${slug}:title`);
    titleEl.removeAttribute('data-draft-bind');
  }
  // Year
  const yearEl = detail.querySelector<HTMLElement>('[data-draft-bind="year"]');
  if (yearEl) {
    yearEl.textContent = yearText;
    yearEl.setAttribute('data-ccms-id', `projects:${slug}:year`);
    yearEl.removeAttribute('data-draft-bind');
  }
  // Summary
  const summaryEl = detail.querySelector<HTMLElement>('[data-draft-bind="summary"]');
  if (summaryEl) {
    if (summary) {
      summaryEl.textContent = summary;
      summaryEl.setAttribute('data-ccms-id', `projects:${slug}:summary`);
    } else {
      summaryEl.remove();
    }
    summaryEl.removeAttribute('data-draft-bind');
  }
  // Roles (apply role overrides field-by-field)
  const rolesEl = detail.querySelector<HTMLElement>('[data-draft-bind="roles"]');
  if (rolesEl) {
    const renderedRoles = project.roles.map((r, i) => {
      const override = localStorage.getItem(storageKey(`projects:${slug}:roles.${i}`));
      return override ?? r;
    });
    rolesEl.innerHTML = renderedRoles
      .map(
        (r, i) =>
          `${i > 0 ? '<span class="project__roles-sep" aria-hidden="true">·</span>' : ''}<span data-ccms-id="projects:${slug}:roles.${i}">${escapeHtml(r)}</span>`,
      )
      .join('');
    rolesEl.removeAttribute('data-draft-bind');
  }
  // Cover
  const coverWrap = detail.querySelector<HTMLElement>('[data-draft-bind="cover-wrap"]');
  if (coverWrap) {
    coverWrap.innerHTML = renderCover(renderProject, 'feature');
    coverWrap.removeAttribute('data-draft-bind');
    coverWrap.dataset.projectSlug = slug;
  }
  // Treatment chips — wire data-ccms-enum and active state
  const treatmentChips = detail.querySelectorAll<HTMLElement>('[data-draft-bind-treatment]');
  treatmentChips.forEach((chip) => {
    const value = chip.getAttribute('data-draft-bind-treatment');
    if (!value) return;
    chip.setAttribute('data-ccms-enum', `projects:${slug}:cover.treatment`);
    chip.dataset.value = value;
    chip.setAttribute('aria-pressed', String(value === treatment));
    chip.removeAttribute('data-draft-bind-treatment');
  });
  // Pin button
  const pinBtn = detail.querySelector<HTMLElement>('[data-draft-bind="pin"]');
  if (pinBtn) {
    pinBtn.setAttribute('data-ccms-bool', `projects:${slug}:alwaysFeature`);
    pinBtn.dataset.value = String(isFeatured);
    pinBtn.setAttribute('aria-pressed', String(isFeatured));
    pinBtn.setAttribute('aria-label', isFeatured ? 'Unfeature this project' : 'Feature this project');
    applyBoolNode(pinBtn, isFeatured);
    pinBtn.removeAttribute('data-draft-bind');
  }
  // Delete button
  const deleteBtn = detail.querySelector<HTMLElement>('[data-draft-bind="delete"]');
  if (deleteBtn) {
    deleteBtn.setAttribute('data-ccms-delete', slug);
    deleteBtn.removeAttribute('data-draft-bind');
  }
}

/* -------------------------------------------------------------------------- */
/*  Init                                                                      */
/* -------------------------------------------------------------------------- */

function renderAddedProjects(): void {
  if (pageMode !== 'work-list') return;
  const list = document.querySelector<HTMLOListElement>('[data-projects-list]');
  const template = document.querySelector<HTMLTemplateElement>('#work-row-template');
  if (!list || !template) return;

  const added = readAdded();
  // Render in reverse so most-recently-added stays at top.
  for (const project of [...added].reverse()) {
    if (list.querySelector(`[data-project-slug="${project.slug}"]`)) continue;
    const fragment = template.content.cloneNode(true) as DocumentFragment;
    const row = fragment.querySelector<HTMLElement>('[data-project-slug]');
    if (!row) continue;
    row.dataset.projectSlug = project.slug;

    const frame = row.querySelector<HTMLElement>('.work__row-cover-frame');
    if (frame) frame.innerHTML = renderCover(project, 'sibling');

    const yearNode = row.querySelector<HTMLElement>('[data-bind="year"]');
    if (yearNode) {
      yearNode.textContent = String(project.year);
      yearNode.setAttribute('data-ccms-id', `projects:${project.slug}:year`);
      yearNode.removeAttribute('data-bind');
    }
    const titleNode = row.querySelector<HTMLElement>('[data-bind="title"]');
    if (titleNode) {
      titleNode.textContent = project.title;
      titleNode.setAttribute('data-ccms-id', `projects:${project.slug}:title`);
      titleNode.removeAttribute('data-bind');
    }
    const summaryNode = row.querySelector<HTMLElement>('[data-bind="summary"]');
    if (summaryNode) {
      summaryNode.textContent = project.summary ?? '';
      summaryNode.setAttribute('data-ccms-id', `projects:${project.slug}:summary`);
      summaryNode.removeAttribute('data-bind');
    }
    const rolesNode = row.querySelector<HTMLElement>('[data-bind="roles"]');
    if (rolesNode) {
      rolesNode.innerHTML = project.roles
        .map(
          (r, i) =>
            `${i > 0 ? '<span class="work__row-roles-sep" aria-hidden="true">·</span>' : ''}<span data-ccms-id="projects:${project.slug}:roles.${i}">${escapeHtml(r)}</span>`,
        )
        .join('');
      rolesNode.removeAttribute('data-bind');
    }
    const pinBtn = row.querySelector<HTMLButtonElement>('.work__pin');
    if (pinBtn) {
      pinBtn.setAttribute('data-ccms-bool', `projects:${project.slug}:alwaysFeature`);
      pinBtn.setAttribute('aria-label', `Pin ${project.title}`);
    }
    const deleteBtn = row.querySelector<HTMLButtonElement>('.work__delete');
    if (deleteBtn) {
      deleteBtn.setAttribute('data-ccms-delete', project.slug);
      deleteBtn.setAttribute('aria-label', `Delete ${project.title}`);
    }
    const draftHref = `/work/draft#${project.slug}`;
    const coverLink = row.querySelector<HTMLAnchorElement>('.work__row-cover');
    const titleLink = row.querySelector<HTMLAnchorElement>('.work__row-title a');
    if (coverLink) coverLink.href = draftHref;
    if (titleLink) titleLink.href = draftHref;

    list.prepend(fragment);
  }
}

function init(): void {
  // Render added projects (work-list only) BEFORE applying overrides, so they're attached.
  renderAddedProjects();

  // Populate the draft detail page from localStorage before applying overrides.
  populateDraft();

  applyStoredOverrides();
  applyDeletions();
  enforceSingleFeatured();
  attachEditing();
  attachLinkEditing();
  attachBooleanToggles();
  attachEnumChips();
  attachAddProject();
  attachDeleteButtons();
  watchIdle();

  // Has the visitor edited anything previously? Cancel hint if so.
  const hasPriorEdits =
    [...EDITABLE_FIELDS].some((f) => localStorage.getItem(storageKey(f)) !== null) ||
    [...EDITABLE_LINK_FIELDS].some((f) => localStorage.getItem(storageKey(f)) !== null);
  if (hasPriorEdits) {
    cancelHint();
  }

  // Dev/QA hooks for verification screenshots. Hash-only; no UI exposure.
  const hash = window.location.hash;
  if (hash === '#ccms-show-chip') {
    cancelHint();
    firstSaveSeen = true;
    showChip();
  } else if (hash === '#ccms-show-hint') {
    if (hintTimer) clearTimeout(hintTimer);
    showHint();
  } else if (hash === '#ccms-show-link') {
    cancelHint();
    const anchor = document.querySelector<HTMLAnchorElement>(
      '[data-ccms-link-href="hero:home:cta.href"]',
    );
    if (anchor) openLinkEditor(anchor, 'hero:home:cta.href');
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}

export {};
