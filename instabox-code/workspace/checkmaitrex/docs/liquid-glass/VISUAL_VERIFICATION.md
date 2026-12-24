# Visual Verification — Liquid Glass v3

Method: production build (`bun run build`) served locally, driven by
headless Chromium via the Chrome DevTools Protocol. Screenshots are JPEG
captures from the actual rendered application (not mockups).

## Screenshot sets

| Set | Path | Captured |
|---|---|---|
| Before (pre-v2 baseline) | `docs/visual-verification/before/` (20 images) | Previous phase, commit `a436e2f` |
| After v2 | `docs/visual-verification/after/` (20 images) | Previous phase |
| Lab prototype | `docs/liquid-glass/visual/lab-*.jpg` | Commit `47dd4fc` |
| After v3 (this phase) | `docs/liquid-glass/visual/after/` (28 images + `metrics.json`) | Commits `47dd4fc` + `4464ddc` |

Routes covered in the v3 set (desktop 1280×900 + mobile 390×844):
Home, Play, Computer setup, Computer game, Puzzles, Learn, Analysis,
Openings, Game History, Leaderboard, Profile, Watch, Settings,
Liquid Glass Lab.

## Automated metrics (v3 set)

From `docs/liquid-glass/visual/after/metrics.json` (28 captures):

- Horizontal overflow: **0 / 28** (`scrollWidth ≤ innerWidth` everywhere)
- Console errors: **0 / 28**
- Loading screen exited on every route: **yes**
- Detected glass quality in headless Chromium: `medium` (expected —
  headless signals lack 8+ cores / memory ≥4 GiB, so the tier detector
  correctly avoids the high tier)

## Material changes observed in after-images

- Ambient radial atmosphere behind all content (Level 0); floating glass
  sidebar (desktop) and bottom tab bar (mobile) with edge highlights.
- Home: glass topbar with readable player name in both themes; welcome
  greeting now light-on-dark readable in light theme; translucent feature
  cards; edge-faded news/feature tracks.
- Game screens: Level-2 player cards, danger-tinted Resign, pill
  Coordinates toggle, glass modal for promotion, board frame refracts at
  the frame only — squares/pieces stay solid and readable.
- Lab: one refracting puck reacting differently over light, dark,
  colourful, chess-check, and animated backgrounds; chromatic-aberration
  sample; solid mini chessboard tile proving board protection.
- Settings: glass Appearance panel with working theme/board selectors and
  the detected quality tier displayed; labels readable in light theme.

## Defects found and fixed during visual verification

1. Light theme: Play/Computer/Puzzles header titles invisible
   (hard-coded near-black headers + dark `--cx-text`). Fixed with
   theme-aware glass headers + parent-scoped selectors (build CSS
   reordering made specificity necessary).
2. Light theme: Settings labels washed out (hard-coded dark settings
   palette vs light glass panels). Fixed by mapping settings vars onto
   semantic tokens in light theme.
3. Light theme: Home welcome greeting invisible. Fixed by pinning
   welcome-card text light (card keeps its dark brand gradient).
4. Learn/Watch headings invisible after their cards became theme-aware
   glass. Fixed by pinning theme-aware text colors in the override blocks.

All four were re-screenshotted after the fix and are readable in the
committed after-images.

## Limitations

- Screenshots were captured in headless Chromium with software WebGL;
  the SVG-displacement refraction tier (`high`) was not the active tier
  in headless (detected `medium`), so refraction is demonstrated at
  medium (blur) in these captures and at high in the Lab's tier switcher
  logic. Physical-device screenshots were not taken (no device available).
- Light-theme captures reflect the headless colour-scheme default;
  dark-theme appearance uses the same tokens with dark values and was
  spot-checked in earlier captures (Settings/Watch dark surfaces).



## Post-v3 contrast and deployment status

The Liquid Glass Lab tile-label contrast correction is committed as
`56a83d3`. It gives labels a more opaque light surface on light samples
and a dark high-contrast surface on dark, saturated, and textured samples.

The corrected source is included in the latest Preview deployment
`dpl_GQRbuvQYKaidnEXgjgLHqGCwikMY`, READY from commit `dd14b97`.
No new screenshot set was captured for this follow-up because the
protected Preview could not be inspected in the browser environment.
The earlier 28-route screenshot set remains historical v3 evidence and
must not be represented as a fresh capture of commit `dd14b97`.

Owner visual review on the Preview and physical Android screenshots are
still required before this follow-up can be marked visually VERIFIED.
