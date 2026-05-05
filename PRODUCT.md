# Product

## Register

brand

## Users

**Primary: agency clients receiving handed-off sites.** Non-technical content editors who need to update copy, links, images, and basic structure on the sites their agency built for them. They're working under deadline, often without dedicated training, sometimes from a tablet or phone. Editing should feel obvious — not "this is a CMS" obvious, but "I clicked the headline and now I'm editing it" obvious. They never see a content tree, schema, or admin URL.

**Secondary: the agency operator (you).** A designer/developer using ccms as production infrastructure to ship 5–10 client projects. Optimizes for: per-project velocity, brand variation through tokens, zero-config sane defaults, polish that justifies the price tag. Comfortable with code; does not want to maintain a forked CMS per client.

**Tertiary: end-site visitors.** They never know ccms exists. They experience speed (sub-second LCP), motion that feels intentional, and zero CLS. ccms is invisible to them by design.

## Product Purpose

ccms is a whitelabel CMS where the design IS the product. It exists to let an agency ship many client sites that look hand-crafted to each brand, without the maintenance cost of bespoke engineering per project. Each element (Hero, Nav, Gallery, etc.) is a copy-paste module with award-grade detail; each client project owns its own copy and its own tokens. Success is: clients edit confidently, end-visitors feel speed and care, and the agency hits the polish bar of a custom build at the cost of a template.

The demo site IS the sales pitch. A prospective client should land on it, scroll, and immediately understand the quality bar — without the words "CMS" or "platform" appearing once.

## Brand Personality

**Crafted. Kinetic. Considered.**

The voice is technical without being cold, expressive without being loud. It speaks the way a senior designer talks to peers: short sentences, no jargon, no marketing inflation. Motion appears with deliberate rhythm — never decoration. Every visible detail should answer the question "why is this here?" with a clear reason.

Anti-personality to avoid: cheerful SaaS optimism, "we'll empower your team" copy, exclamation marks, emoji-as-bullet, "loved by founders at" social proof.

## Anti-references

**Generic SaaS landing pages.** Specifically:
- The hero-3-stats template (big number, small label, supporting metric, gradient accent).
- Identical card grids of "features" with icon + heading + 2-line description.
- Trusted-by logo walls grayscale-then-color-on-hover.
- Gradient pill buttons floating on white space.
- Hero copy in the form "The [adjective] [noun] for [audience]."
- Three-column "How it works: 1, 2, 3" sections.

**Template-recognizable layouts.** If a visitor has seen Tailwind UI, shadcn templates, or any major ThemeForest grid, ccms should look unlike them. Bespoke layouts beat default grids. Hairline details, asymmetric type, motion choreography, and content-specific compositions are what put it in a different category.

**Decorative motion.** Animations that exist because "websites move now." Parallax for parallax's sake. Scroll-jacked hero reveals that block scrolling. Micro-interactions on every element that nobody asked for. Motion only earns its place when it carries information or rhythm.

## Design Principles

1. **Earn the motion.** Every animation answers "what does this communicate?" If the answer is "it looks cool," remove it. Reserve motion for entrances, focus, and moments of genuine delight — never as ambient texture.

2. **Restraint is the brand.** Start subdued; let one element carry the kinetic energy. The cursor-tracked orb on the Hero is the page's heartbeat — everything else around it stays quiet so it can breathe. Counter the temptation to over-decorate.

3. **Whitelabel through tokens, not theming.** The structural design (rhythm, type scale, motion curves, layout) is universal across client projects. Brand identity lives in `ccms.tokens.json` — colors, fonts, scale steps. A pink Acme site and a navy Brontë site share architectural craft but read as different brands. No element ever hardcodes a color.

4. **Both audiences move at speed.** Content editors should edit without friction (click a node, type, save — no panels, no save buttons where avoidable). End-visitors should feel sub-second loads with zero CLS. Optimizing for one must never penalize the other.

5. **The demo is the proof.** Every element shipped to the registry has to pass the question: "would I be comfortable showing this to a prospective client as the quality bar?" If not, it doesn't ship. The catalog is the portfolio.

## Accessibility & Inclusion

**Target: WCAG 2.1 AA as a hard floor; AAA where it doesn't compromise the design.** Every element ships with:
- Color contrast ratios audited against tokens (the editor must surface failures when accent fails AA against surface).
- Full keyboard navigation, including the inline editor (Tab to traverse editable nodes, Enter to commit, Escape to cancel).
- Visible focus styles using the brand accent at 2px outline + 4px offset.
- `prefers-reduced-motion` honored — entrance animations disabled, continuous animations (cursor orb pulses) disabled or stilled.
- Semantic HTML: `nav`, `main`, `h1`/`h2`, `button` vs `a`, ARIA only when semantics genuinely don't cover the case.
- Touch targets ≥44px on mobile.

Per-project flexibility: client sites may have additional requirements (legal, sector-specific). The token system and component code are designed to be modified without breaking accessibility primitives. Removing focus styles to "clean up" the look is never an acceptable customization.
