# Open-Source Liquid Glass Research

Date of inspection: 2026-12-23. Method: shallow clones of each repository
were inspected locally (source tree, package metadata, entry points,
rendering modules, tests/scripts, license file) — not README-only.
No candidate source code was copied into CheckmaîtréX; see
`LICENSE_AUDIT.md` and `SOURCE_COMPARISON.md` for the decision record.

## Candidate A — 9und30/glassy-liquid

- URL: https://github.com/9und30/glassy-liquid
- License: MIT (`LICENSE`, Copyright (c) 2026 thirtynine). Also ships `NOTICE`.
- Stars / last push: 29 / 2026-12-22. Version `0.1.0` (pre-1.0).
- Package: `glassy-liquid`, zero runtime dependencies; React/Svelte/Vue are
  optional peers. Build: Vite; scripts include typecheck, unit + Playwright
  e2e tests, `size`, `publint`/`attw` package checks, benchmarks.
- Architecture (from `src/`): a full engine, not a component skin —
  `engine/surface.ts` (glass surfaces, scene host/binding), `engine/materials.ts`,
  `engine/svg-filter.ts`, `scene/gl.ts` + `scene/scene.ts` (WebGL scene),
  `scene/dom.ts`, `core/spring.ts` (springs, rubberBand), `core/optics.ts`,
  `core/maps.ts`, `core/ticker.ts` (shared rAF ticker), `core/env.ts`
  (`supportsBackdropSvg()`, `supportsWebGL()` capability detection).
- Interaction: `interaction/press.ts` (`attachPress`, tap slop), `interaction/thumb.ts`,
  `interaction/morph.ts` (`place`, `lerpRect` — morphing placement between rects).
- Components: `base.ts` (Web Component base), `button`, `menu`, `sheet`,
  `toolbar`, `selector`, `slider`, `switch`, `search`, `form`,
  `progressive-blur`, `surface`.
- Assessment: the most complete interaction/component architecture of the
  four. Costs: pre-1.0 API churn risk; adopting it means replacing our
  existing Glass* component layer and re-validating every surface;
  WebGL scene adds a persistent GL context whose Android cost must be
  re-measured in our app. Valuable as an architecture reference
  (spring/morph/press concepts), not adopted as a dependency now.

## Candidate B — lucaperullo/simple-liquid-glass

- URL: https://github.com/lucaperullo/simple-liquid-glass
- License: MIT (`LICENSE`, Copyright (c) 2025 lucaperullo).
- Stars / last push: 38 / 2026-12-06. Version `6.0.0`.
- Package: `simple-liquid-glass`, zero runtime dependencies;
  `react`/`react-dom` peers. Scripts: build, typecheck, jest unit tests,
  Playwright browser/compat/webgl/scene test suites, size checks.
- Architecture: single `LiquidGlass` React component (forwardRef) with
  pluggable renderers (`core/renderer.ts`: `'auto' | 'svg' | 'webgl'`,
  `resolveRenderer()` picks WebGL on mobile when SVG backdrop is
  available, SVG filter on desktop). Supporting modules:
  `core/displacementMap.ts`, `nativeOptics.ts` (lens profiles),
  `displacementField.ts`, `svgLiquidGL.ts`, `LiquidGLSvgFilter.tsx`,
  `webgl/` (shared scene, context pool, optics), `useQuality.ts` +
  `quality.ts` (device-tier classification: micro-benchmark + cores/memory/
  mobile → low/standard/high/extreme), `useTextColor.ts` (adaptive
  foreground), `materials.ts` presets, `diagnostics.ts`.
- Assessment: the strongest optical-rendering reference. Its quality-tier
  and adaptive-text ideas directly informed our independent quality
  detection. Costs: one-component API centered on its own scene/context
  management; adopting it alongside our existing Glass* layer creates two
  competing systems (explicitly against this project's rules), and its
  per-surface geometry/displacement caching would need full Android
  re-validation in our app shell.

## Candidate C — naughtyduk/liquidGL

- URL: https://github.com/naughtyduk/liquidGL
- License: MIT text in `LICENSE` file (GitHub API reports `NOASSERTION`,
  i.e. the SPDX matcher could not classify it automatically; the file
  itself is the standard MIT text, Copyright (c) NaughtyDuk).
- Stars / last push: 1,162 / 2026-10-01 — the most popular candidate.
- Form: framework-free vanilla JS, essentially a monolithic
  `package/liquidGL.js` (plus `liquidGL-helper.js`) with `demos/` and a
  landing `index.html`; no root `package.json`/npm entry, no TypeScript types.
- Rendering: WebGPU path with WebGL fallback (detected `navigator.gpu`,
  `webgl2` contexts), stacked-lens scene rendering, dynamic tint.
- Assessment: impressive optical quality and the clearest "real lens"
  behavior, but a global full-screen canvas scene has the highest
  GPU/memory cost of the four — the wrong default for an Android-first
  chess app that must never jank touch input. Monolith + no types/npm
  packaging also raise integration and maintenance risk. Not adopted;
  its stacked-lens/tint concepts are noted for the prototype only.

## Candidate D — gentpan/liquidglass

- URL: https://github.com/gentpan/liquidglass
- License: MIT (`LICENSE`, Copyright (c) 2026 gentpan).
- Stars / last push: 53 / 2026-11-11.
- Form: vanilla JS library files (`lib/liquid-glass.js`,
  `lib/glass-webgl.js`, `lib/components.js`) shipped with a marketing
  site (`index.html`, `assets/`, `deploy/`); no npm `package.json`.
- Rendering: WebGL-based refraction (`glass-webgl.js`) plus JS components.
- Assessment: usable techniques, but the smallest/most site-oriented of
  the four, per-surface WebGL cost, and no package/types story. Not
  adopted; no unique capability missing from A/B.

## Additional candidates found (GitHub search, 2026-12-23)

- `LeonardSEO/liquid-glass-react` — license `other` (not standard MIT/Apache):
  excluded without deeper review.
- `ultralabss/liquid-glass`, `arise130315/bkdesign`, `billymcdowell/liquid-glass-playground`
  — MIT but brand-new (pushed within days, 0 stars): insufficient track
  record and maintenance evidence; noted, not evaluated further.
- `griffinkrutherford/liquid-glass-react-native-android-open-source` —
  license `other`, React Native focused: out of scope for this web app.

## Cross-cutting observations

- Every serious implementation converges on: capability detection first
  (SVG backdrop support / WebGL / WebGPU), quality tiers tied to device
  hints, displacement-based edge refraction, and a CSS fallback.
- None is a drop-in for CheckmaîtréX's existing route/component
  architecture without replacing it — which the project rules forbid.
- The differentiator that matters for Android is not peak optical quality
  on desktop, but degradation behavior: tiers, shared/pooled contexts,
  and a zero-GPU fallback path.
