# Brief: Editor-as-Demo

> Status: shape complete, confirmed. Ready for `$impeccable craft editor-as-demo`.

## 1. Feature Summary

The demo's page becomes the live product. The visitor lands on what looks like a fixed marketing site, hovers, and discovers the page itself is editable — the headline they're reading is a `contenteditable` element, their changes save to their own localStorage, and a small chip appears after first edit asking if they want this for their client. The page IS the pitch; the pitch is "your client gets to do this."

Audience: prospective agency clients (the agency operator's lead) plus designers/founders evaluating the agency. The page must feel like a finished site at first glance and a working CMS within 5 seconds.

## 2. Primary User Action

**Edit the headline within 10 seconds of arrival, see it save, realize the page itself is the demo.** Everything else (subhead edit, Nav edit, CTA edit, reset, conversion chip) is downstream of that first moment landing.

## 3. Design Direction

- **Color strategy**: Restrained (DESIGN.md default, no override). The accent stays ≤10% of viewport. Active hint, editing outline, and conversion chip share Studio Lavender.
- **Theme scene sentence**: *An agency partner sits with a prospective client at a kitchen table on a Saturday morning, laptop open, scrolling. The room is warm, the mood is "convince me," and the demo page is the moment that closes the deal.*
- **Anchor references**: Linear (first-paint quietness), Framer's edit-this-page preview surfaces (post-edit feedback rhythm), Stripe's "Try it" inline-code blocks (this-is-the-product affordance).

## 4. Scope

- Fidelity: Mid-fidelity slice. Brief covers full Nav+Hero editing model; implementation wires up the **headline only** first to validate the discovery → edit → persist → conversion loop.
- Breadth: One screen (the existing demo home).
- Interactivity: Real interaction, real localStorage, real animated hint, real conversion chip.
- Time intent: Validate the concept end-to-end, then iterate. Once the loop is proven, broaden to subhead/CTA/Nav and harden.

## 5. Layout Strategy

The composition stays as-is post-Quieter-pass. Three new ephemeral elements layered over the existing surface:

- **Active hint** (~1.5s after page load if no interaction): subtle 1px Studio Lavender outline + 4px offset draws around the headline (reusing the existing `[data-ccms-edit]` outline pattern), with a small "Click to edit." tooltip floating above. Both fade after ~3s, or immediately if the cursor enters the headline's bounds.
- **Inline edit affordance**: hover an editable node → cursor → text-cursor, dashed Studio Lavender outline. Click → `contenteditable="plaintext-only"` with solid 2px Studio Lavender outline. Same pattern as the dev overlay editor, mounted in a constrained "demo mode."
- **Floating chip** (bottom-right): visible only after the first edit. Two parts joined by a hairline divider: dimmer "Reset" link + primary "Want this for your client? Talk to us →" line. Same silhouette and backdrop-blur as the dev-overlay status pill, on-brand for the public page.

The Hero composition itself doesn't change. The demo doesn't add boxes; it adds behavior.

## 6. Key States

| State | What to show, what to feel |
|---|---|
| First paint | Identical to today's static demo. No overlay UI. |
| Idle (1.5s, no interaction) | Active hint appears: outline + "Click to edit." tooltip. |
| Hover editable node | Cursor → text. Dashed outline. Hint cancels if showing. |
| Editing | Solid 2px Studio Lavender outline. Native caret. |
| Save (Enter / blur) | Outline fades. Brief saved-pulse on the node (1px outline expands, fades — 200ms). Floating chip slides in from bottom-right (if first edit this session). localStorage is written. |
| Subsequent reload | Edits restored from localStorage. Active hint does NOT re-appear (visitor has discovered already). Conversion chip appears again on next first-edit-of-session (always-fresh per Q10). |
| Reset | Click Reset in chip → localStorage cleared → page reloads → chip hides → hint becomes eligible again on next idle. |
| Long content | Headline grows past 18ch wrap. Layout reflows. No truncation. |
| Empty / cleared field | Ghost-style placeholder of original (50% Studio Lavender opacity). Saving empty reverts to original. |
| Error (localStorage quota / disabled) | Silent fallback to in-memory only. No error chip; the demo doesn't apologize. |
| Reduced motion | Active hint shows outline statically (no animation), no tooltip slide-in. Conversion chip appears without animation. |
| Mobile (tap-to-edit) | Tap an editable node → contenteditable + iOS keyboard. The node has `scroll-margin-block: 25vh` so the keyboard doesn't occlude it. (Per Q10.) |

## 7. Interaction Model

```
Land on page
  │
  ├─ idle 1500ms ──▶ Active hint shows ──▶ idle 3000ms ──▶ Hint fades
  │                                          │
  │                                          └─ Cursor enters headline ──▶ Hint cancels
  │
Hover editable node (headline / subhead / nav link / brand)
  │  cursor→text, dashed outline
  ├─ Click ──▶ contenteditable, solid outline, caret at click point
  │            │
  │            ├─ Type ──▶ Local state updates
  │            ├─ Enter / Blur ──▶ Save: outline fades, "saved" pulse, write localStorage
  │            ├─ Escape ──▶ Revert to value before edit, outline fades, no save
  │            └─ Click outside ──▶ Same as Blur
  │
First save of this session ──▶ Conversion chip slides in (bottom-right)
  │
Subsequent saves ──▶ Just the "saved" pulse; chip is already present
  │
Click "Reset" in chip ──▶ Clear localStorage, reload, hide chip, hint eligible again
  │
Click "Talk to us" link ──▶ Navigate to /contact (route to be defined)
  │
Click chip dismiss (×) ──▶ Hide for this tab; returns on next reload (per Q10)
```

The interaction reuses the mechanics of the existing dev overlay (`packages/overlay/src/client.ts`) — `parseRef`, `enterEdit`, blur/escape/enter handling — mounted in a different gating context (public page + localStorage source instead of dev-only + filesystem source).

## 8. Content Requirements

- **Active hint tooltip**: "Click to edit." (lowercase, period, body-sized in label tracking, ~3s on-screen)
- **Conversion chip primary line**: "Want this for your client? Talk to us →" (link target: `/contact` per Q10)
- **Conversion chip secondary line**: "Reset" (single word, dimmer, hairline divider separating it from primary)
- **Empty-field placeholder**: ghost render of original at 50% Studio Lavender opacity. No "Click to add" microcopy.
- **No success copy ("Saved!" toast).** The saved-pulse is the success signal; the chip's appearance is the conversion signal.

Realistic content ranges:
- Headline: 12–80 chars typical, hard cap ~140 (graceful wrapping past 18ch).
- Subhead: 40–200 chars typical.
- Nav link label: 3–18 chars.
- Brand label: 2–12 chars.
- CTA label: 8–24 chars.

## 9. Recommended References

- `packages/overlay/src/client.ts` — canonical `enterEdit`/blur-save mechanics; reuse near-verbatim with a different ContentSource.
- `packages/core/src/content-source.ts` — `ContentSource` interface; new `localStorageSource` adapter sits alongside the existing `collections` adapter (`capabilities: { write: true, realtime: true }`).
- `apps/demo/src/components/ccms/hero/Hero.astro` — existing `data-ccms-id` scheme targets editable nodes as-is.
- DESIGN.md "Editor Status Pill" component — silhouette, backdrop-filter, and z-index reference for the new conversion chip.
- `$impeccable animate` — right next-step command for shaping the active-hint motion specifically.

## 10. Resolved Questions (per Q10 confirmation)

- **"Talk to us" link target**: `/contact` (route to be defined per agency deployment).
- **Conversion chip frequency**: **Always-fresh** — chip appears after the first edit of *this session*. No localStorage flag suppressing across sessions. Visitor returning next day sees it again on first edit.
- **Mobile keyboard occlusion**: Yes, address it. Use `scroll-margin-block: 25vh` on editable nodes so iOS keyboard reveal scrolls the node into view. Verify on device.
- **Chip dismissal persistence**: **Returns on reload.** Dismissed chip stays dismissed for the current tab only. Reload → chip is eligible again.
