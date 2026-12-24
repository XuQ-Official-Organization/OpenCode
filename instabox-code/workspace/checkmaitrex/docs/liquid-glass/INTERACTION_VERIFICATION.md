# Interaction Verification — Liquid Glass v3

All interaction checks were driven through the Chrome DevTools Protocol
against the production build (headless Chromium). A screenshot alone was
never treated as proof of interactive behavior.

## Lab prototype (`/liquid-glass-lab`)

Scripted pointer sequence results:

- Touch illumination: pointer press at 25%/30% of the touch surface →
  readout `x 25% · y 30% · press 1`; after moving the pointer the readout
  tracked to `x 46% · y 48% · press 1`; `--glass-press` CSS variable = `1`
  while pressed. **Verified.**
- Drag deformation: puck dragged from rest (24,24) to
  `translate(114px, 74px) scale(1.06)` while held; on release it returned
  to `translate(24px, 24px) scale(1)` after the spring transition. **Verified.**
- Morphing menu: button toggles a Level-3 panel that enters with the
  spring morph animation (scale/translate from origin); panel content
  confirmed in DOM after click. **Verified.**
- Quality tiers + forced-opaque fallback: switcher changes
  `<html data-glass-quality>`; low tier removes backdrop-filter work via
  CSS; forced-opaque toggle simulates no-backdrop browsers. **Verified (DOM/CSS).**
- Scroll-aware surfaces: lab scroll box toggles its mini-toolbar elevated
  state; app shell adds `.is-scrolled` to the floating navigation after
  24px of window scroll. **Verified (lab), implemented (shell).**

## Chess gameplay regression (post-redesign)

Scripted browser interaction on the production build:

- Local game (`/play/now`): selecting e2 shows 2 legal-move dots;
  tap/click e4 then e7/e5 → move list `["e4","e5"]`, status returns to
  White to move, pieces present on e4/e5. **Verified.**
- Computer game: after human e4, the local heuristic opponent replied
  (Nc6 in the recorded run) and status returned to the human. **Verified.**
- Puzzle (`/puzzles/play`): Ra1→a8 solves the back-rank mate; feedback
  "Correct — puzzle solved" and the solved counter increments. **Verified.**
- Promotion dialog now renders through `GlassModal` (role=dialog,
  Escape/backdrop dismissal covered by component tests). **Tested (unit).**
- Rust/WASM status line on game screens reports the cross-verified
  engine state in the live DOM. **Verified.**

## Android-emulated Chrome check

Emulated Pixel-class Android Chrome (UA `Android 14; Pixel 8`,
390×851-ish viewport, touch emulation) against `/play/now`:

- Raw CDP touch events: tap e2 → square became selected; tap e4 →
  move list `["e4"]`. (An earlier attempt with synthesized tap gestures
  did not produce clicks in headless; raw touch events with a
  loader-exit wait worked and are the recorded method.)
- FPS during programmatic scroll: **~42–52 fps** (headless software
  rendering; not a physical-device measurement).
- JS heap after load + play: **~13.5 MB**.
- Detected glass quality: `medium`; WebGL2 available in the emulator.

**Limitation, stated plainly:** no physical Android device was available.
All Android results are Chromium device-emulation results. GPU
delegation, real touch latency, thermals, and battery impact remain
unmeasured and must be checked on hardware before claiming device
verification.

## Reduced motion

`prefers-reduced-motion` disables press deformation and transitions in
CSS; the in-app Reduce Motion setting (`data-motion='reduced'`, Settings →
Accessibility) applies the same globally. Covered by static CSS tests in
`tests/design-system.test.ts` and manual settings-page screenshots.
**Tested, not device-verified.**



## Follow-up interaction hardening

Implemented after the original v3 interaction capture:

- `useGlassInteraction` cancels a queued animation frame and clears
  pending pointer state when the surface unmounts.
- `GlassModal` moves focus into the open dialog, contains Tab and
  Shift+Tab navigation, closes on Escape, and restores the previously
  focused element when dismissed.
- A design-system test asserts that the dialog has a programmatic focus
  target.
- Route chunks are lazy-loaded while the shared application shell keeps
  its navigation mounted; a polite loading status is exposed.

Automated CI on commit `dd14b97` passed 40 Bun tests and the TypeScript /
production build. These tests prove source/build invariants and rendered
dialog markup; they do **not** replace a browser-level keyboard focus
session or a screen-reader audit. Those remain unverified.
