---
name: ccms
description: Whitelabel CMS where the design IS the product — packageable, kinetic, brand-specific elements.
colors:
  surface: "#0a0a0c"
  text: "#f5f5f7"
  text-muted: "#f5f5f79e"
  accent: "#a78bfa"
  accent-glow: "#a78bfa73"
  border: "#f5f5f714"
  border-strong: "#f5f5f729"
typography:
  display:
    fontFamily: "Geist, system-ui, -apple-system, sans-serif"
    fontSize: "clamp(3.81rem, 2.55rem + 6.32vw, 6.31rem)"
    fontWeight: 600
    lineHeight: 1.02
    letterSpacing: "-0.035em"
  headline:
    fontFamily: "Geist, system-ui, -apple-system, sans-serif"
    fontSize: "clamp(1.56rem, 1.44rem + 0.59vw, 2.00rem)"
    fontWeight: 600
    lineHeight: 1.1
    letterSpacing: "-0.02em"
  title:
    fontFamily: "Geist, system-ui, -apple-system, sans-serif"
    fontSize: "clamp(1.25rem, 1.18rem + 0.32vw, 1.50rem)"
    fontWeight: 500
    lineHeight: 1.3
    letterSpacing: "-0.01em"
  body:
    fontFamily: "Geist, system-ui, -apple-system, sans-serif"
    fontSize: "clamp(1rem, 0.95rem + 0.20vw, 1.13rem)"
    fontWeight: 400
    lineHeight: 1.5
    letterSpacing: "normal"
  label:
    fontFamily: "Geist, system-ui, -apple-system, sans-serif"
    fontSize: "clamp(0.79rem, 0.77rem + 0.10vw, 0.85rem)"
    fontWeight: 500
    lineHeight: 1.4
    letterSpacing: "0.08em"
rounded:
  sm: "6px"
  md: "10px"
  lg: "16px"
  pill: "999px"
spacing:
  "1": "0.25rem"
  "2": "0.5rem"
  "3": "0.75rem"
  "4": "1rem"
  "5": "1.5rem"
  "6": "2rem"
  "8": "3rem"
  "10": "4rem"
  "12": "6rem"
  "16": "8rem"
components:
  cta-pill:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.text}"
    rounded: "{rounded.pill}"
    padding: "0.95rem 1.6rem"
    typography: "{typography.body}"
  cta-pill-hover:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.text}"
  eyebrow-chip:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.text-muted}"
    rounded: "{rounded.pill}"
    padding: "0.5rem 1rem"
    typography: "{typography.label}"
  nav-link:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.text-muted}"
    typography: "{typography.label}"
    padding: "0.5rem 0"
  nav-link-active:
    textColor: "{colors.text}"
  status-pill:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.text}"
    rounded: "{rounded.pill}"
    padding: "0.5rem 0.875rem"
    typography: "{typography.label}"
---

# Design System: ccms

## 1. Overview

**Creative North Star: "The Quiet Atelier"**

ccms is the dark backdrop of a designer's worktable at night. One light is on, illuminating only what matters. The surfaces are quiet, the type is precise, the motion is deliberate. Every element produced from this atelier carries that signature: restrained at rest, kinetic in moments that earn it. The system rejects the modern SaaS reflex of competing for attention through gradients, decorative cards, and ambient animation. Instead, it commits to one accent, one font, and a single rhythm of motion — and lets each client's tokens flex within that frame.

The visual language is deliberately monochromatic at the structural level. Color enters as a single named accent (Studio Lavender by default; any brand color in deployment) used sparingly — under 10% of any surface — and amplified by glow rather than flooded into backgrounds. Typography is one variable family (Geist) carrying every role from 0.79rem labels to 6.31rem display. There are no decorative borders, no shadow-laden cards, no gradient backgrounds. Depth comes from tonal layering and motion choreography, not elevation.

The system explicitly rejects: hero-with-3-stats SaaS templates, identical icon+heading+text card grids, "trusted by" logo walls, gradient pill buttons, and template-recognizable layouts. If a visitor has seen Tailwind UI or any major theme catalog, ccms must feel categorically different.

**Key Characteristics:**
- Dark surface as a doctrine, not a mode toggle. Atelier Black (#0a0a0c) is the canvas.
- Single accent ≤10% of any surface. The Studio Lavender orb is the page's heartbeat.
- One variable typeface (Geist) doing every job. Hierarchy through size + weight, never decorative type.
- Hairline borders (8% / 16% white over surface). No 1px+ colored stripes, ever.
- Motion lives on cursor, scroll, and entrance — never as ambient texture.
- Tokens-only theming. No element hardcodes a color. Whitelabel happens at `ccms.tokens.json`, not in component CSS.

## 2. Colors: The Atelier Palette

A monochromatic-with-one-spotlight palette. Tinted-cool neutrals against a single warm-leaning purple accent. Every neutral is tinted toward the accent hue at vanishing chroma — there is no `#000` and no `#fff` anywhere in the system.

### Primary
- **Studio Lavender** (#a78bfa): The single accent. Used as a 6–10% surface coverage maximum: the dot in the eyebrow chip, the brand mark in the Nav, the inside of the CTA pill, the cursor-tracked orb on Hero. Its rarity is what makes it read as the spotlight.
- **Lavender Halo** (#a78bfa73, alpha 45%): The glow companion to Studio Lavender. Used in `box-shadow` rings, the pulsating orb's radial fade, and CTA hover halos. Never used as a fill — only as a soft amplifier of the primary.

### Neutral
- **Atelier Black** (#0a0a0c): The default page surface. A near-black tinted minutely toward cool-blue (chroma 0.005). Pure `#000` is forbidden — it reads cheap and crushes shadow detail.
- **Bond White** (#f5f5f7): The text color and any high-contrast surface flip. A cool off-white at ~96% lightness. Pure `#fff` is forbidden.
- **Half-Tone Bond** (#f5f5f79e, alpha 62%): Body text muted role. Used for subheads, paragraph copy under a display headline, secondary nav links. Never use plain `text` color for body copy under a `display` headline — the contrast is too aggressive.
- **Hairline** (#f5f5f714, alpha 8%): Subtle dividers, internal panel borders, the ghost grid behind Hero. Visible only at the threshold of perception.
- **Hairline Heavy** (#f5f5f729, alpha 16%): Borders on interactive surfaces (eyebrow chip, mobile menu toggle button). The maximum border weight ever applied to a surface. Never thicker.

### Named Rules

**The One Spotlight Rule.** Studio Lavender appears on no more than 10% of any rendered viewport. If you have to count and you're over, remove instances. The accent is rare on purpose.

**The No Hard Black Rule.** `#000` and `#fff` are forbidden. Every neutral is tinted toward the accent hue at vanishing chroma. The eye reads tinted near-black as warmth and intent; pure black reads as default-template.

**The No Gradient Fills Rule.** Gradients exist only as radial halos around the accent (`radial-gradient(circle at var(--mx) var(--my), var(--color-accent-glow), transparent)`). They do not appear as backgrounds, button fills, or text clips. `background-clip: text` with a gradient is forbidden everywhere.

## 3. Typography

**Display Font:** Geist Variable (with system-ui, -apple-system, sans-serif fallback)
**Body Font:** Geist Variable
**Label Font:** Geist Variable (uppercased, tracked +0.08em)

**Character:** A single variable family carries the entire system. Geist is technical without being clinical — geometric construction with subtle humanist details. Italics, alternate display fonts, and serif accents are all forbidden. Hierarchy comes exclusively from size, weight, and tracking.

### Hierarchy

- **Display** (weight 600, `clamp(3.81rem, 2.55rem + 6.32vw, 6.31rem)`, line-height 1.02, tracking -0.035em): Hero headlines exclusively. One per page maximum. Always paired with the character-stagger entrance animation.
- **Headline** (weight 600, `clamp(1.56rem, 1.44rem + 0.59vw, 2.00rem)`, line-height 1.1, tracking -0.02em): Section openers below the Hero. Use sparingly — most surfaces don't need a second display moment.
- **Title** (weight 500, `clamp(1.25rem, 1.18rem + 0.32vw, 1.50rem)`, line-height 1.3, tracking -0.01em): Sub-headings within sections, card titles, mobile menu link size.
- **Body** (weight 400, `clamp(1rem, 0.95rem + 0.20vw, 1.13rem)`, line-height 1.5, max line length 65ch): Paragraph copy, subheads under display, prose. `text-muted` color (62% alpha) when paired with a display headline; `text` color when standalone.
- **Label** (weight 500, `clamp(0.79rem, 0.77rem + 0.10vw, 0.85rem)`, tracking +0.08em, UPPERCASE): Eyebrows, status pill text, micro-labels, button labels. The only case where uppercase appears.

### Named Rules

**The One Family Rule.** Geist does every job. No Inter as a "fallback for body," no serif for prose, no monospace for code-adjacent UI. The variable weight axis covers all hierarchy needs.

**The No Italic Rule.** Italics are not part of the system. For emphasis, use weight (≥600) or the accent color. Italic Geist exists as a font file but is never invoked.

**The 18ch Headline Rule.** Display-sized text caps at `max-width: 18ch`. Beyond that, lines look like billboards — too wide for the eye to track. Wrap or shorten the copy.

## 4. Elevation

Flat by default. There are no decorative box-shadows in the system. Depth is communicated through three mechanisms instead:

1. **Tonal layering** — `surface` for the page, `surface-2` (declared but unused in v1; reserved for nested surfaces only when truly needed).
2. **Hairline borders** — 1px Hairline or Hairline Heavy on interactive elements that need a containing edge (the eyebrow chip, the mobile menu toggle button).
3. **Motion glow** — the radial Lavender Halo behind interactive elements (CTA hover, Hero orb) reads as soft elevation without committing to a shadow.

The only place a shadow-like value appears: the editor status pill in `@ccms/overlay/client.ts` uses `box-shadow: 0 8px 32px rgba(0,0,0,0.4)` because it floats over rendered content as a system overlay. This is a one-off exception; it never appears on Hero, Nav, or any rendered element.

### Named Rules

**The Flat-By-Default Rule.** `box-shadow` is forbidden on rendered elements (Hero, Nav, Gallery, etc.). Depth comes from tone and motion. The single exception is the dev-only overlay status pill.

**The Glow-Not-Shadow Rule.** When an interactive element needs to feel "lifted" on hover, use `box-shadow: 0 0 N var(--color-accent-glow)` — a colored halo of the accent — not a darkening shadow. Lift comes from light, not weight.

## 5. Components

### CTA Pill (Buttons)

The signature interactive element. Used as the Hero CTA and Nav CTA — two visual variants of the same shape.

- **Shape:** Pill (radius 999px). Never square, never rounded-rectangle.
- **Hero Primary** (large): 0.95rem 1.6rem padding, body type weight 500, border 1px in `color-mix(accent 40%, transparent)`, fill `color-mix(accent 18%, transparent)`. Background reads as a soft tint of the accent rather than an opaque fill. The arrow glyph (→) inside the label translates +4px on hover.
- **Nav Compact:** 0.5rem 1rem padding, label-sized text. Same color treatment as Hero CTA but smaller.
- **Hover:** Fill shifts to `color-mix(accent 28%, transparent)`, border to `color-mix(accent 60%)`. A radial Lavender Halo at the cursor position fades in via `::before` pseudo-element with `radial-gradient(160px circle at var(--cta-mx) var(--cta-my), accent-glow, transparent 70%)`. The button itself shifts up to 0.25 × cursor-distance toward the cursor (magnetic effect, capped at 30px proximity radius).
- **Focus-visible:** 2px solid `accent` outline, 4px offset.
- **Forbidden:** Solid accent fill at full opacity; gradient backgrounds; drop shadows; square or rounded-rectangle variants.

### Eyebrow Chip

A small label chip used above the Hero headline. Optional content; when present, it sets the page mood.

- **Shape:** Pill (radius 999px), 1px Hairline Heavy border.
- **Background:** Mixed: `color-mix(in oklab, surface 80%, text 4%)` — a barely-lifted cool gray on the surface. Backdrop-filter `blur(8px)` for ambient depth.
- **Type:** Label (uppercase, tracked, weight 500), Half-Tone Bond color.
- **Decoration:** A 6px Studio Lavender dot inside, with a 8px Lavender Halo `box-shadow`, animating on a 2.4s breathing pulse (scale 1 → 0.7, opacity 1 → 0.5, then return). The pulse is the only continuous animation in the entire system.
- **Forbidden:** Background tints in any non-neutral color; static (non-pulsing) dots; bordered solid backgrounds.

### Nav Link

Desktop horizontal link in the Nav bar.

- **Type:** Body size, Half-Tone Bond color at rest, `text` color on hover and `aria-current="page"`.
- **Underline:** 1px Bond White line at the bottom edge. Animates from `transform: scaleX(0)` (right-anchored) to `scaleX(1)` (left-anchored) on hover via 320ms `ease-out-expo` — the line draws in from right to left, never both-sides simultaneously. The directional choreography is what distinguishes it from a CSS-default underline.
- **Padding:** 0.5rem 0 (vertical only; horizontal spacing comes from gap on the parent flex).
- **Focus-visible:** 2px solid accent outline, 4px offset, 4px radius. Visible against any surface.

### Mobile Menu Sheet

Full-viewport overlay sheet, opened via the toggle button on narrow widths.

- **Container:** Position fixed, full inset, `surface` background (no transparency — it's a hard surface flip when open).
- **Trigger:** Hamburger toggle button with a 36×36px pill, Hairline Heavy border, animated icon (two lines that crossfade into an X on open).
- **Entrance:** `opacity 0 → 1` and `translateY(-8px → 0)` over 320ms `ease-out-expo`. Each link in the sheet has a +40ms stagger delay (cascading from top to bottom).
- **Link size:** Title (`step-2`), weight 500, divider Hairline below each item.
- **CTA at bottom of sheet:** Solid accent fill with `surface` text — the only place the accent appears as an opaque fill, justified because it's a focused commitment moment ("press to start").
- **Closure:** Tap outside, press Escape, tap a link, or resize past the breakpoint (720px). Body scroll is locked while open via `overflow: hidden` on `<html>`.

### Editor Status Pill (overlay)

The bottom-right indicator that's only visible in dev when `CCMS_OVERLAY=1`. The only "system overlay" component in the catalog.

- **Position:** Fixed bottom-right, 16px from edges, z-index 2147483647.
- **Background:** `rgba(20, 20, 26, 0.92)` with `backdrop-filter: blur(12px) saturate(180%)`, Hairline Heavy border.
- **Shadow:** `0 8px 32px rgba(0,0,0,0.4)` — the system's only standing shadow, justified by floating-over-rendered-content semantics.
- **States:** A 8px round status dot that color-shifts: text-muted (idle) → accent (saving) → green #10b981 (saved) → red #ef4444 (error). Status text reverts to "Edit mode" 2 seconds after a save.

## 6. Do's and Don'ts

### Do:
- **Do** use Atelier Black (#0a0a0c) as the page surface and Bond White (#f5f5f7) as text. Both have minute chroma toward the accent hue.
- **Do** keep Studio Lavender (#a78bfa) under 10% of any surface. Count instances if unsure.
- **Do** use `var(--color-*)` exclusively. No hardcoded colors anywhere, ever, in any element. Whitelabel theming depends on this.
- **Do** keep one font family (Geist Variable) doing every job. Hierarchy via size + weight + tracking only.
- **Do** use 1px Hairline borders (8% white) for dividers and 1px Hairline Heavy (16%) for interactive containers. Maximum border weight is 1px.
- **Do** use `ease-out-expo` (`cubic-bezier(0.16, 1, 0.3, 1)`) as the default easing for entrance animations. Use `ease-out-quart` for state changes (hover, focus).
- **Do** honor `prefers-reduced-motion: reduce` — disable all entrance animations, the eyebrow pulse, and the cursor-tracked orb. State-change easing can stay.
- **Do** cap display headlines at `max-width: 18ch`. Beyond that, type reads as a billboard.
- **Do** use the magnetic CTA effect (translate toward cursor within 120px radius, 0.25× strength). It is the single most distinctive interaction in the system.
- **Do** stagger entrance animations: characters at 18ms intervals, links at 40ms. Stagger is a deliberate choreography, not motion-for-motion.
- **Do** use `color-mix(in oklab, accent X%, transparent)` for tinted accent backgrounds rather than rgba, to keep mixing perceptually correct across token swaps.

### Don't:
- **Don't** use `#000` or `#fff` anywhere. Tinted neutrals only.
- **Don't** use `background-clip: text` with a gradient. Pure solid color, period. (We learned this the hard way — `display: inline-block` on character spans breaks gradient text-clip across BFCs.)
- **Don't** use `border-left` or `border-right` greater than 1px as a colored side stripe on cards, callouts, or list items. Forbidden across the system.
- **Don't** decorate with `box-shadow` on rendered elements. Glow halos via accent-glow only, on hover only. The editor status pill is the sole exception.
- **Don't** introduce a second font family — no serif for "premium" feel, no monospace for "technical" labels. Geist's variable axis covers it.
- **Don't** italicize. Use weight or accent color for emphasis.
- **Don't** use the accent as a background fill at full opacity, except the mobile menu CTA at the bottom of an open sheet.
- **Don't** ship the **hero-with-3-stats** SaaS template. Big number + small label + supporting metric + gradient accent is forbidden across all client deployments.
- **Don't** ship **identical card grids** with icon + heading + 2-line description repeated three or six times across a page.
- **Don't** ship **trusted-by logo walls** (grayscale-then-color-on-hover). Recognizable as 2018-2022 SaaS template.
- **Don't** ship **gradient pill buttons** floating on white space. The CTA pill is a tinted-fill on dark, not a gradient on light.
- **Don't** write hero copy in the form "The [adjective] [noun] for [audience]." It is the most recognizable AI-generated SaaS opener.
- **Don't** add **decorative motion** — parallax for parallax's sake, scroll-jacking, micro-interactions on every element. Motion that doesn't carry information or rhythm is removed.
- **Don't** use modals as a first-thought UI pattern. Inline editing, side-by-side reveals, and progressive disclosure are preferred.
- **Don't** use em dashes (`—`) in UI copy. Use commas, colons, semicolons, or periods. Long-form documentation may use them; UI labels and microcopy may not.
- **Don't** use emoji as bullets, status indicators, or marketing decoration. Status uses colored dots; bullets use Hairline rules.
