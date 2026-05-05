# Brief: Featured Work

> Status: shape draft. Awaiting confirmation.

## 1. Feature Summary

A "featured work" section below the Hero showing 3 selected projects in an asymmetric editorial grid: one large feature on the left (Project A) and two smaller siblings stacked on the right (Project B above Project C). Each card carries a cover, title, year, role tags, and a brief description; clicking a card navigates to its case study. Below the grid, a single right-aligned "View all work →" anchor points to `/work`.

The section's job is to compress the agency's portfolio into one screen — the moment a prospective client sees the quality bar of work the agency has actually shipped.

## 2. Primary User Action

Browse the three featured projects, recognize the quality, click into one (or "View all work →") to dig deeper.

## 3. Design Direction

- **Color strategy**: Restrained, matching DESIGN.md default. Studio Lavender stays ≤10% — appears only as: focus rings on cards, the hover "View case →" affordance, the underline-draw on the View-all link.
- **Theme scene sentence**: *On the same dark Atelier surface as the Hero. The covers are the loudest things in the section — they're the agency's actual work, treated like book covers in a curated shelf.*
- **Anchor references**: Pentagram client work pages (compositional discipline), Linear's customer-stories page (asymmetric grid + restraint), MSCHF / Are.na object grids (typography-as-cover treatment).

## 4. Scope

- Fidelity: production-ready (this is the catalog's portfolio element; it has to land for clients).
- Breadth: one section, three projects, one anchor link.
- Interactivity: intersection-observer entrance animations, hover/focus treatments, keyboard navigation.
- Time intent: ship as a registry element (`@ccms/featured-work`-style addition).

## 5. Layout Strategy

**Desktop (≥720px)** — 12-col grid:
- Project A (large feature): cols 1–7, ~3:4 aspect ratio cover, generous padding.
- Projects B and C: cols 8–12, stacked vertically with `gap: var(--space-6)`, each ~4:3 aspect ratio.

**Mobile (<720px)** — single column stack: A → B → C. Aspect ratios reflow toward 16:9.

**Section anatomy**:
1. Section eyebrow (label-sized, tracked, "SELECTED WORK")
2. Section title (headline-sized, ~22ch max — e.g., "Sites we shipped this year.")
3. Grid of 3 project cards
4. Right-aligned "View all work →" link with right-to-left underline draw (matching Nav link)

**Per-card composition**:
- Cover (image or typographic treatment, see §8)
- Below cover: meta row (Year · Role · Role) in label-tracked uppercase, Half-Tone color
- Title (title-sized, weight 500, tight tracking)
- Optional 1-line summary in body-muted color
- Hover affordance: small "View case →" accent pill that fades in top-right of the cover

The section uses the same `space-12` vertical padding as the Hero. No container box — just the dark surface continuing.

## 6. Key States

| State | Treatment |
|---|---|
| Default | Cards visible, covers loaded, meta typeset |
| Cover loading | Aspect-ratio reserved, surface-2 placeholder. Zero CLS. |
| Cover error | Graceful: surface-2 fallback with project title centered in display type |
| Hover (pointer device) | Cover fades to 0.92 opacity, "View case →" pill fades in top-right. Title underline draws in (same right-to-left choreography as Nav link). |
| Focus-visible (keyboard) | 2px Studio Lavender outline on entire card, 4px offset, radius matches card |
| Long title | Wraps to 2 lines max; line-clamp beyond. |
| Long summary | Single line, ellipsis past 80ch effective. |
| Reduced motion | No entrance animation, no hover scale or fade. Underline draw still fires. |

## 7. Interaction Model

```
Scroll into view (IntersectionObserver)
  │  threshold: 0.15
  └─ Each card opacity: 0 → 1, transform: translateY(8px → 0)
     Staggered 80ms per card (A first, then B, then C)
     320ms duration, ease-out-expo
     Honors prefers-reduced-motion: instant visibility

Hover a card
  │
  ├─ Cover opacity: 1 → 0.92 (180ms)
  ├─ "View case →" pill fades in top-right (180ms)
  └─ Title underline transform: scaleX(0→1), origin right→left (320ms ease-out-expo)

Click a card or its title
  └─ Navigate to project.href (/work/<slug>)

Tab through
  └─ Each card is the focusable element (anchor wraps the whole card)
     Focus-visible state matches hover

Click "View all work →"
  └─ Navigate to /work
```

The whole card is wrapped in a single `<a>` so the tap/click target equals the card's bounding box. No nested links; the "View case →" pill is decorative (text within the card link).

## 8. Content Requirements

**Schema** (`featured-work.schema.ts`):
```ts
const projectSchema = z.object({
  title: z.string(),
  year: z.number().int().min(2000).max(2100),
  roles: z.array(z.string()),         // e.g. ["Brand", "Site"]
  summary: z.string().optional(),
  cover: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('image'), src: z.string(), alt: z.string() }),
    z.object({ kind: z.literal('typographic'), treatment: z.enum(['grid', 'monogram', 'bleed']) }),
  ]),
  href: z.string(),
});

export const featuredWorkSchema = z.object({
  eyebrow: z.string().default('Selected work'),
  title: z.string(),
  projects: z.array(projectSchema).min(2).max(4),
  viewAll: z.object({ label: z.string(), href: z.string() }).optional(),
});
```

**Demo content for v1** — 3 placeholder projects using typographic covers (no fake photos; covers are SVG-rendered with project metadata, treated like book covers):
- **Project A (large)**: "Brontë Field Co." · 2025 · Brand · Site — treatment: `grid`. Summary: "A quiet identity for a small-batch supply company."
- **Project B**: "Halliwell Books" · 2025 · Identity — treatment: `monogram`. Summary: "Imprint mark and editorial system."
- **Project C**: "Atelier Pact" · 2024 · Site · Brand — treatment: `bleed`. Summary: "Studio site for a London product agency."

Section copy:
- Eyebrow: "Selected work" (uppercase via CSS, not in source)
- Title: "Sites we shipped this year." (or similar — 18-22 chars typical)
- View-all label: "View all work" with a `→` glyph in the source markup

**Why typographic covers, not photos**: per PRODUCT.md "tokens-only theming" plus the architectural rule that elements must work in any whitelabel deployment, photos baked into the registry would be wrong — they'd look like the agency's work even when shipped on a different agency's site. Typographic covers double as a tasteful default when a consuming agency hasn't supplied real photography yet, and consumers can swap to `kind: 'image'` per project as they upload real cover art. The covers themselves use only tokens, so brand-swapping carries them along.

## 9. Recommended References

- `apps/playground/src/elements/nav/nav.css` — the right-to-left underline-draw pattern (reuse the keyframe).
- DESIGN.md — section header typography (label + headline pairing), CTA pill silhouette for the "View case →" affordance.
- `packages/core/src/sources/collections.ts` — multi-entry collection support; `useContentList` or `getCollection` for plural reads.
- `apps/playground/src/elements/hero/hero-motion.ts` — magnetic-cursor pattern, if we want the "View case →" pill to follow the cursor inside the card.

## 10. Open Questions

- **Image source for v1 demo**: typographic covers (recommended above). Confirm.
- **`/work` index page**: not in scope of this craft; placeholder route OK. Confirm.
- **Editing scope in editor-as-demo**: text fields (title, year, roles, summary) editable; cover treatment switch deferred (needs a discriminated-union editor we don't have yet). Confirm.
- **Magnetic-cursor on the "View case →" pill**: optional. Adds a touch of distinctive interaction; risks competing with the Hero CTA's magnetic moment. Default: no magnetic; just opacity fade.
