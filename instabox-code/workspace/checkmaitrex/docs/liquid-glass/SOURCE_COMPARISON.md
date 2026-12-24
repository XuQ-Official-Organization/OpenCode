# Liquid Glass Source Comparison & Selection

Scoring: ● strong · ◐ partial · ○ weak, based on source inspection
(2026-12-23), not README claims.

| Criterion | glassy-liquid (A) | simple-liquid-glass (B) | liquidGL (C) | gentpan/liquidglass (D) | Our independent engine |
|---|---|---|---|---|---|
| Refraction quality | ● SVG+WebGL scene, optics module | ● displacement maps + lens profiles, RGB-split optics | ● stacked WebGPU/WebGL lenses | ◐ WebGL refraction | ◐ SVG edge displacement (Chromium) + blur fallback |
| Transparency / adaptive tint | ● appearance module observes theme | ● adaptive text color, presets | ● dynamic tint from scene | ◐ | ◐ theme/token adaptive tint + level system |
| Reflection / edge light | ● bezel profiles | ● gradient borders, specular | ● fresnel-style stacks | ◐ | ◐ CSS specular gradients + edge displacement |
| Touch behavior | ● press controller, thumb lens, morph placement | ◐ press states via component API | ◐ pointer-driven lenses | ○ minimal | ● pointer-tracked illumination + press deformation (new) |
| Animation | ● spring physics module, shared ticker | ◐ CSS/component transitions | ◐ rAF scene | ○ | ◐ spring-bezier CSS motion (interruptable) |
| React integration | ● framework components + web components | ● React component, refs/imperative handle | ○ vanilla script, no types | ○ vanilla JS | ● native to our React codebase |
| Android behavior | ◐ WebGL scene cost unmeasured here | ● designed tiers + shared scene/context pool | ◐ WebGPU Android support varies by device | ○ per-surface WebGL | ● zero-GPU CSS/SVG path, quality tiers, no GL context for glass |
| Desktop consistency | ● | ● SVG renderer path | ● | ◐ | ◐ displacement Chromium-only; graceful blur elsewhere |
| Performance risk | ◐ persistent GL scene + ticker | ◐ shared scene mitigates | ○ full-screen canvas cost | ◐ | ● lowest: static gradients, selective blur |
| Accessibility | ◐ web-component semantics vary | ◐ component-level | ○ canvas-first | ○ | ● real buttons/inputs, focus, reduced-motion, forced-colors |
| Maintainability | ◐ v0.1.0, fast-moving | ● v6, test suites (unit/browser/webgl) | ◐ monolith, no types | ○ site-oriented | ● owned code, existing test harness |
| License | MIT ● | MIT ● | MIT text, API `NOASSERTION` ◐ | MIT ● | n/a (original) |

## Selection

- **Primary component architecture:** our existing `Glass*` components
  (`frontend/shared/components/glass/`), extended in this phase with
  touch-illumination, spring motion, and a real modal — informed by
  glassy-liquid's taxonomy (press/spring/morph concepts reimplemented
  independently), not by importing it.
- **Primary optical approach:** SVG `feDisplacementMap` backdrop
  refraction generated from a canvas-drawn rounded-rect displacement
  map (Chromium/Android Chrome), layered over the existing
  `backdrop-filter` blur materials, with quality tiers
  (low/medium/high) deciding blur radius and whether displacement is
  enabled at all. This is the simple-liquid-glass dual-renderer lesson
  (SVG where supported, cheaper path on mobile) without its scene
  runtime.
- **Rejected:** liquidGL (global canvas cost + monolith/no-types +
  license-tooling ambiguity), gentpan (site-oriented, per-surface WebGL),
  wholesale adoption of A or B (would replace our component layer —
  forbidden by project rules — and needs full Android re-validation).

## What was reused

`simple-liquid-glass@6.0.0` is used as a library dependency (not copied
source) for lab/demo surfaces via `LiquidGlassSurface`
(`frontend/shared/components/glass/LiquidGlassSurface.tsx`), gated by
the same quality tiers (low tier falls back to our CSS glass). Its
inner content-wrapper layout is unsuitable for the app's complex
layouts (welcome flex row, sidebar scroll area, modal focus trap), so
production chrome keeps the independent CSS/SVG-displacement engine —
the same displacement technique, implemented in our own code.
Techniques reimplemented independently: displacement-map edge
refraction, device quality tiers, pointer-origin illumination,
spring-eased morphing, scroll-aware elevation.

## Attribution

Upstream projects remain credited as research references in
`OPEN_SOURCE_RESEARCH.md`. If any candidate is adopted in future, its
`LICENSE`/`NOTICE` must be vendored and recorded here before merge
(see `LICENSE_AUDIT.md`).
