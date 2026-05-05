# ccms

Lightweight whitelabel CMS — packageable Astro elements with inline editing.

## Quickstart

```bash
pnpm install
pnpm demo                  # Astro demo site
pnpm demo:overlay          # demo with inline editor
```

## Layout

- `apps/playground` — canonical source for elements during dev (HMR).
- `apps/demo` — dogfood site that consumes elements via the local CLI.
- `packages/core` — `ContentSource` interface, `useContent` hook, content adapters.
- `packages/tokens` — `tokens.json` → CSS custom properties + Astro integration.
- `packages/cli` — `ccms init|add|list|diff` registry CLI.
- `packages/overlay` — Astro integration + Solid island for inline editing.
- `registry/` — built copy of canonical element files (consumed by the CLI).

## Principles

1. Lightness. Every dependency must justify its bytes.
2. Speed. Sub-second LCP, perfect Core Web Vitals.
3. Easy authoring. Edit on the rendered page; no decoupled admin.
4. Award-grade polish. The showcase element sets the bar.
