# CheckmaîtréX — Liquid Glass Design System (v3)

An original translucent design system inspired by modern iOS Liquid Glass
principles. It is an independent web implementation: no Apple branding,
logos, icons, or proprietary assets are used. The CheckmaîtréX gold/dark
brand identity (`--cx-*` tokens in `global.css`) is preserved and remains
the source of truth; brand gold appears in accents, selection states, and
primary controls, while glass surfaces themselves stay neutral.

Implementation: `frontend/shared/styles/liquid-glass.css` (tokens +
materials, imported after `global.css` in `frontend/app/main.tsx`) and
reusable components in `frontend/shared/components/glass/`.

## Design principles

1. **Depth through light, not decoration** — top-edge specular highlights,
   soft directional sheen, and layered shadows instead of heavy blur everywhere.
2. **Controlled material per elevation** — each level has its own
   transparency/blur/saturation/border/shadow budget (below).
3. **The board stays solid** — glass frames the chessboard; squares, pieces,
   legal-move indicators, and clocks keep maximum contrast.
4. **Progressive enhancement** — opaque fallbacks first; `backdrop-filter`
   only enhances where supported. Forced-colors mode removes glass entirely.
5. **Motion is restrained** — short hover/press transitions only, no
   continuous animation; honors `prefers-reduced-motion` and the in-app
   Reduce Motion setting.
6. **Brand first** — neutral glass + gold accents keeps CheckmaîtréX
   recognizable without copying any other platform's interface.

## Semantic color tokens

Defined in `liquid-glass.css` `:root`, deriving from the `--cx-*` palette:

| Token | Source | Purpose |
|---|---|---|
| `--color-bg-primary` | `--cx-bg` | Page background |
| `--color-bg-secondary` | `--cx-surface` | Raised surfaces |
| `--color-bg-elevated` | `--cx-surface-2` | Cards |
| `--color-text-primary` | `--cx-text` | Main text |
| `--color-text-secondary` | `#c9c7c2` (dark) / `#34343c` (light) | Secondary text |
| `--color-text-muted` | `--cx-muted` | Captions, hints |
| `--color-accent` | `--cx-gold` | Brand accent |
| `--color-accent-hover` | `--cx-gold-light` | Accent hover |
| `--color-accent-active` | gold tint | Selected/active fill |
| `--color-success` / `--color-warning` / `--color-error` | `--cx-green` / amber / `--cx-red` | Semantic states |
| `--board-light`, `--board-dark` | board themes | Square colors |
| `--board-selected`, `--board-last-move`, `--board-legal-dot`, `--board-check` | board UI | Indicators |

Light theme (`:root[data-theme='light']`, set from stored preference or
system in `main.tsx`) redefines the `--cx-*` and `--glass-*` values; legacy
pages with hard-coded dark surfaces (Home topbar/welcome, Play/Computer/
Puzzles headers, Settings palette) received targeted overrides so text
stays readable in both themes — verified by light-theme screenshots.

## Glass material levels

| Level | Use | Background | Blur (where supported) | Shadow |
|---|---|---|---|---|
| 0 | Ambient atmosphere | Static layered radial gradients on `.app-shell` (gold top-left, deep-red bottom-right echoes) | none | none |
| 1 | Standard panels (`.glass-panel`) | `var(--glass-bg)` over opaque fallback | 14–18px, saturate 1.3 | soft |
| 2 | Elevated cards (`GlassCard`, player bars) | `var(--glass-bg-elevated)` | 20px, saturate 1.45 | standard |
| 3 | Floating nav/controls (sidebar, mobile tab bar, `.glass-floating`) | translucent dark/light | 24px, saturate 1.55 | floating |
| 4 | Modals (`.glass-modal`, promotion dialog) | near-opaque | 10px over dimmed, blurred backdrop | floating |

Each level also sets `--lg-border`, `--lg-radius`, and an inset top-edge
highlight (`--glass-edge-light`). A `.glass-surface::before` layer adds a
soft top-down specular gradient (pointer-events disabled).

## Component architecture

Reusable components in `frontend/shared/components/glass/` (all keyboard
accessible, real buttons/inputs, visible focus):

- `GlassSurface` — base surface with `level` (0–4) and `interactive` props
- `GlassPanel` — Level 1 panel (legacy `.glass-panel` compatible)
- `GlassCard` — Level 2 elevated interactive card
- `GlassButton` — variants `default | primary | danger | ghost`
- `GlassIconButton` — circular icon button (theme toggle)
- `GlassBadge` — tones `neutral | gold | success | error`
- `GlassDivider` — gradient hairline
- `GlassToggle` — switch on a real checkbox (Settings, Coordinates)
- `GlassModal` — Level-4 dialog, Escape/backdrop close, `role="dialog"`
- `GlassPlayerCard` — board player bar (avatar, captures, material, clock)

Actually adopted in: `ChessGame` (player bars, all game controls, promotion
modal, coordinates toggle, header buttons), `SettingsPage` (reduce-motion
toggle, clear-data danger button), `ErrorBoundary` (reload button).
Older pages keep working through the shared CSS classes (`.glass-panel`,
`.glass-button`, `.glass-input`, `.glass-nav`) plus per-module override
blocks appended to their existing stylesheets (Home, Play, Computer setup,
Playable Puzzles, Puzzles dashboard, Learn, Watch, Profile, Settings).

Learn's not-yet-implemented panels use `PlaceholderPanel`, which now also
carries an explicit `PREVIEW — NOT YET IMPLEMENTED` badge so placeholders
are never mistaken for finished features.

## Responsive behavior

- Desktop: sidebar becomes a Level-3 floating glass rail; content sits on
  the Level-0 ambient background.
- Tablet (≤1050px / ≤760px): existing compact sidebar behavior preserved.
- Mobile (≤600px): bottom tab bar is Level-3 glass with safe-area padding;
  game layout stacks (board first, controls below); touch targets ≥42px.
- Verified at 1280×900 and 390×844 for 10 routes: no horizontal overflow
  (`scrollWidth ≤ innerWidth`), no console errors — see
  `docs/visual-verification/{before,after}/metrics.json`.

## Accessibility

- Text always sits on `--glass-bg-strong` (near-opaque) or solid surfaces;
  translucent-only text over imagery is avoided.
- All interactive squares/controls are real `<button>`/`<input>` elements
  with `aria-label`s; focus is visible (gold outline, `:focus-visible`).
- `prefers-reduced-motion` and the manual Reduce Motion setting
  (`data-motion='reduced'`) disable transitions/animations.
- `@media (forced-colors: active)` replaces glass with Canvas/CanvasText.
- Contrast defects found during the overhaul (invisible Play/Puzzles
  header titles and washed-out Settings labels in light theme) were fixed
  and re-screenshot verified.

## Performance considerations

- Backdrop blur is applied selectively: navigation, panels, cards,
  modals — not on every element. Legacy card grids use translucent
  gradients without per-card blur.
- Atmosphere is static gradients (no animated layers, no continuous
  repaint), friendly to mobile GPUs/battery.
- No new dependencies were added for visuals; no WebGL/canvas decoration.
- Measured production build (Vite): JS 4.6 MB raw / **618 KB gzip**,
  CSS 456 KB raw / **70 KB gzip** (single chunk — code-splitting routes
  and lazy-loading Three.js remains future work; size grew <2% vs the
  pre-overhaul build, 613 KB gzip).

## Browser compatibility

- `backdrop-filter` progressive enhancement with opaque fallbacks;
  `-webkit-` prefixed properties included for Safari.
- Rust/WASM chess core continues to load from `/wasm/chess-core/` with a
  chess.js fallback if unavailable; the game screen reports the verified
  engine status (see checklist).
- Tested in Chromium (headless, software WebGL) at desktop and mobile
  sizes via CDP screenshot/interaction probes.

## Visual verification

Before/after screenshots (10 routes × desktop/mobile) were captured with a
CDP probe against the production build and are committed under
`docs/visual-verification/before/` and `docs/visual-verification/after/`
with `metrics.json` (overflow + console-error results per route).

Material changes visible in the after set: ambient gradient atmosphere,
floating glass sidebar/tab-bar, glass topbars and headers (with readable
light-theme text), translucent elevated cards on Home/Play/Puzzles,
glass-framed board with solid squares, Level-2 player bars, danger-tinted
Resign, pill toggle switch, and a proper blurred modal for promotion.

## Advanced engine (v3) — research-informed interactive layer

Phase 3 research (`docs/liquid-glass/OPEN_SOURCE_RESEARCH.md`,
`SOURCE_COMPARISON.md`, `LICENSE_AUDIT.md`) evaluated glassy-liquid,
simple-liquid-glass, liquidGL, and gentpan/liquidglass from source.
All four are MIT, but none was adopted as a dependency: each would
replace our component layer or add a persistent GL/canvas cost that
conflicts with the Android-first performance rules. The techniques
below are independently implemented equivalents.

### Rendering architecture

- **Primary optical path:** CSS `backdrop-filter` materials (Levels 0–4)
  plus SVG `feDisplacementMap` backdrop refraction
  (`GlassRefractionFilter`, canvas-generated radial displacement map)
  applied only to `.glass-refract` surfaces (floating nav, modals,
  board frame, lab pucks) and only on the `high` quality tier in
  Chromium. Other browsers drop the `url()` declaration and keep blur.
- **No WebGL/WebGPU is used for glass.** This eliminates GL
  context-loss handling for UI surfaces and avoids a full-screen canvas
  (the main cost of liquidGL-style renderers on Android).
- **Quality tiers** (`glassQuality.ts`, applied to
  `<html data-glass-quality>` before first paint in `main.tsx`):
  `low` (Save-Data / reduced-motion / ≤2 cores / ≤1 GiB: opaque, no
  backdrop-filter), `medium` (default: blur only), `high`
  (≥8 cores + ≥4 GiB: blur + SVG refraction). The tier is shown in
  Settings → Appearance and can be forced in the Lab.

### Interaction physics

- **Touch illumination** (`useGlassInteraction`): pointer tracking writes
  `--glass-light-x/y` + `--glass-press`; buttons and interactive surfaces
  render a localized radial highlight at the touch point (rAF-throttled,
  pointer-capture based, cleaned up on release).
- **Press deformation:** subtle scale on press with spring-enter easing
  (`--spring-enter: cubic-bezier(0.34, 1.45, 0.64, 1)`), disabled under
  reduced motion.
- **Morphing:** modals, the Home command dock, and lab menus enter with
  scale/translate spring animations from their trigger origin
  (`cx-glass-morph-in` keyframes).
- **Scroll-aware navigation:** `AppLayout` toggles `.is-scrolled` on the
  shell after 24px of scroll; floating nav gains elevation/opacity.
  `.glass-edge-fade-x/y` utilities fade scroll edges (Home tracks, lab).
- **Drag spring-back** is demonstrated in the Lab (puck springs home on
  release); gameplay drag-and-drop for pieces is unchanged and never
  glass-deformed.

### Interactive prototype

`/liquid-glass-lab` (linked from Settings → Appearance) demonstrates all
of the above over light/dark/colour/textured/animated/board backgrounds,
with a forced-opaque fallback toggle and tier switcher. Behavioral
evidence: `docs/liquid-glass/INTERACTION_VERIFICATION.md`.
Screenshots: `docs/liquid-glass/visual/`.

### Attribution

No third-party source code, shaders, or assets were copied. Upstream
projects are credited as research references in
`docs/liquid-glass/OPEN_SOURCE_RESEARCH.md`; adoption requirements are
recorded in `docs/liquid-glass/LICENSE_AUDIT.md`.

## Known limitations

- Light theme is token-driven; a few legacy pages still contain hard-coded
  dark accents (kept intentionally where they read as brand surfaces,
  e.g. the Home welcome card, whose text is pinned light).
- No route-level code splitting yet (single JS chunk).
- Stockfish is not bundled; the computer opponent is a labelled local
  heuristic (depth 1–3). Chess variants use standard rules with an
  explicit notice.
- Learn module still contains preview panels (badged as such).


## Advanced interactive layer (v3)

The v3 work adds a progressive-enhancement layer on top of the shared
material/component system. It does not replace the existing React
component architecture or chess UI.

### Shared optical and interaction primitives

- `glassQuality.ts` chooses `low`, `medium`, or `high` from available
  device hints, Save-Data, and reduced-motion preference. Unknown devices
  default to medium; strong device hints are required for high.
- `GlassRefractionFilter` creates a radial displacement-map image and
  registers an SVG filter. Only surfaces explicitly marked
  `.glass-refract` opt into the experimental high-tier path. The
  standard blur/opaque paths remain the compatibility fallback.
- `useGlassInteraction` tracks pointer position, throttles style updates
  through requestAnimationFrame, and resets press state on release or
  cancellation. Pending animation frames are cancelled on unmount.
- `GlassModal` provides Escape/backdrop dismissal, initial focus,
  Tab/Shift+Tab containment, and focus restoration on close.
- Shared spring tokens are used for short, interruptible enter/return
  transitions. Reduced-motion preferences suppress nonessential movement.

### Material and behavior boundaries

The implementation uses CSS/SVG and compositor effects rather than a
persistent WebGL/WebGPU glass canvas. This is deliberate for Android
resource predictability. The current implementation does **not** perform
per-pixel live background sampling or full physical Fresnel simulation;
adaptive tint is driven by theme/material tokens and controlled
surface-specific styling. The high-tier SVG displacement path is
browser-dependent and must not be described as universally supported.
Where it is unavailable, surfaces degrade to blur or opaque materials.

The chessboard squares and pieces remain solid. Refraction is limited to
surrounding frames and selected overlays so optical distortion cannot
compromise move input or board readability.

### Latest hardening changes

- Liquid Glass Lab tile labels use stronger foreground/background
  separation on light and saturated/dark samples
  (`56a83d3`).
- Pointer interaction cleanup cancels queued animation frames on
  component unmount (`93f19ed`).
- Glass dialogs manage keyboard focus and restore the invoking focus
  target (`2a6a39c`).
- The feature branch CI workflow now runs the Bun test suite, both Rust
  crate test suites, and the TypeScript/Vite build on pushes to
  `feat/next-generation-chess-frontend`.

These changes are implemented in source. Their latest automated and
browser verification status is tracked in
`docs/NEXT_GEN_FRONTEND_CHECKLIST.md`; no result is promoted to VERIFIED
until its run or interaction evidence exists.



### Route and content loading performance follow-up

All route page components are now loaded through React.lazy dynamic
imports. The shared AppLayout keeps global navigation mounted while
a page chunk loads and exposes a polite loading status.

The large Home Chess Corner fact, tip, and history libraries are also
loaded asynchronously after the Home page mounts. The user-facing
cards retain loading text until that data chunk resolves; the date-keyed
effect refreshes the selected daily content when the local date changes.

Verified build output on `dd14b97`:
- Shared entry: 219.58 KB gzip.
- Home page chunk: 136.00 KB gzip.
- Deferred Chess Corner content: 136.03 KB gzip.
- Initial Home route JS: approximately 355.58 KB gzip.
- Vite build completed in 5.42 seconds.

The large-chunk warning remains and the new bundle numbers are build
metrics only. Physical Android performance has not been re-measured.
