# License & Security Audit — Liquid Glass Candidates

Inspected 2026-12-23 from cloned sources (not just GitHub metadata).

| Repository | License (file) | Copyright | NOTICE file | Runtime deps | Install scripts | Telemetry/network |
|---|---|---|---|---|---|---|
| 9und30/glassy-liquid | MIT | 2026 thirtynine | Yes (`NOTICE`) | none (react/svelte/vue optional peers) | `prepare` runs build hooks in-repo only | none found in source |
| lucaperullo/simple-liquid-glass | MIT | 2025 lucaperullo | n/a (MIT text in LICENSE) | none (react peers) | standard npm scripts, no postinstall | none found in source |
| naughtyduk/liquidGL | MIT text in `LICENSE` file | NaughtyDuk | n/a | none (plain script) | none (no package.json) | none found in source |
| gentpan/liquidglass | MIT | 2026 gentpan | n/a | none (plain script) | `install-skill.sh` at repo root (dev-machine skill installer, not a package install script) | none found in library source |

Notes:

- GitHub's API reports liquidGL's license as `NOASSERTION`. Manual
  inspection shows the `LICENSE` file contains the standard MIT text.
  The mismatch is treated as a minor provenance risk: the license is
  probably fine, but automated tooling (and this project's own policy)
  prefers unambiguous SPDX identification.
- No candidate contains analytics, tracking pixels, crypto miners, or
  unexpected network calls in its library code. Demo/example folders
  were excluded from that judgement (they are not shipped library code).
- No candidate runs install-time network fetches in its build scripts
  beyond normal `npm install` dependency resolution (all four have zero
  runtime dependencies, which keeps transitive risk minimal).
- Dependency vulnerability state could not be fully audited offline for
  devDependencies (lockfiles exist in A and B); any future adoption must
  re-run `npm audit` on the exact lockfile.

## Decision (updated: library adopted for demo surfaces)

**`simple-liquid-glass@6.0.0` is now a runtime dependency** (MIT,
Copyright (c) 2025 lucaperullo; licence text ships in
`node_modules/simple-liquid-glass/LICENSE` and is included in all copies
via the package). It powers `LiquidGlassSurface` demo/lab surfaces
(tiles, touch playground) where its centered-content model fits.
Complex app layouts (welcome card, sidebar, game panel, modal) keep the
independently implemented CSS/SVG-displacement engine because the
library's inner wrapper breaks their flex/grid layouts and its ref
handle cannot host the modal focus trap.

All other candidates remain not adopted for the engineering reasons in
`SOURCE_COMPARISON.md`. No other third-party code, shaders, or assets
were copied. Techniques in our own engine (SVG `feDisplacementMap`
backdrop refraction, spring-bezier motion, pointer-tracked illumination,
device-quality tiers) are independently implemented.

If a candidate is adopted later, requirements before merging:

1. Pin an exact version; vendor or depend with lockfile.
2. Retain the upstream `LICENSE`/`NOTICE` in the repository and add an
   attribution entry to `docs/liquid-glass/SOURCE_COMPARISON.md`.
3. Re-run `npm audit` and the Android performance probe (Phase 9).



## Dependency audit receipt — 2026-12-23

The Vercel Preview build for commit `dd14b97` reported:

- `npm install`: 104 packages audited.
- Vulnerabilities reported by npm: **0**.
- Install-script warning: `esbuild@0.25.12` has a postinstall script
  not yet covered by npm's newer `allowScripts` allowlist.

No new third-party Liquid Glass runtime dependency was added in this
follow-up. The zero-vulnerability result is the npm install audit
reported by the Vercel build; it is not a substitute for a pinned
lockfile-based audit of every transitive license and supply-chain
artifact. Review the esbuild install-script warning before tightening
install-script policy.
