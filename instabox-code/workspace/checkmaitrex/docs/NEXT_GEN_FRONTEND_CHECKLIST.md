# CheckmaîtréX — Next-Generation Frontend Checklist

Branch: `feat/next-generation-chess-frontend`
Baseline: `0f3e1d92b5eecc0a29d9f4414a8e2ddc93c8f493`
Scope: frontend only. No backend, no production deployment, no merge.

Status key: NOT STARTED · IN PROGRESS · BLOCKED · IMPLEMENTED — NOT VERIFIED · VERIFIED · OWNER APPROVAL REQUIRED

| Module | Frontend | Backend/API boundary | Local persistence | Integrations | Security | Tests | Deployment | Verification evidence | Status | Remaining work |
|---|---|---|---|---|---|---|---|---|---|---|
| Startup / loading fix | DONE | n/a | n/a | n/a | Error boundary added | Build passes | Branch pushed | Headless Chromium: Home renders, loader hides (`is-hidden` in DOM); escalating 1–10s delay removed; Three.js failure guarded; 6s no-mount safety net in `index.html` | VERIFIED | None known |
| Liquid Glass design system | DONE (`liquid-glass.css` tokens, glass panels/buttons/nav, dark+light vars) | n/a | Theme in localStorage | n/a | No external assets | Build passes | Branch pushed | Browser probes render Home, Play, Openings, Leaderboard with new styles | VERIFIED | Light theme is token-level; some legacy pages still use hard-coded dark colors |
| Chessboard component | DONE (click, tap, drag-drop, legal dots/rings, last-move/check highlight, coordinates, flip, 3 themes, keyboard-focusable squares) | Engine boundary in `shared/chess/engine.ts` | n/a | Rust/WASM cross-check | Input validated by rules engine | Engine tests + CDP probe | Branch pushed | CDP probe on `/play/now`: 64 squares, e2 shows 2 legal dots, e4/e5 play correctly | VERIFIED | Piece animation is instant (no slide animation) |
| Chess rules (chess.js) | DONE | n/a | n/a | chess.js 1.4.0 | Illegal moves rejected | 15 engine tests | Branch pushed | Castling, en passant, promotion/underpromotion, fool's mate, stalemate, threefold, insufficient material, FEN/PGN round-trip tests pass | VERIFIED | None known |
| Local 2-player game | DONE | n/a | Auto-saves finished games | n/a | PGN/FEN size limited by textarea input | Engine tests + CDP probe | Branch pushed | e4/e5 probe; clocks/resign/draw/undo/restart implemented in `ChessGame` | VERIFIED | Clock timeout path unit-covered by logic review, not browser-automated |
| Computer game | DONE (heuristic depth 1–3 opponent, labelled as local heuristic) | Engine interface in `engine.ts` | Saved games | Stockfish NOT bundled (see limitations) | No remote APIs | Depth-2 queen-capture test | Branch pushed | Unit test captures hanging queen; route renders via preview build | IMPLEMENTED — NOT VERIFIED | Browser probe of a full computer reply outstanding; Stockfish WASM not integrated |
| Rust chess core | DONE (`crates/chess-core`, dependency-free) | n/a | n/a | Independent of chess.js | FEN validation (kings required) | 16 cargo tests incl. perft(3)=8902 | Branch pushed | `cargo test` 16 passed; perft(2)=400, perft(3)=8902 | VERIFIED | Threefold needs game history (by design); SAN generation tested on key cases |
| Rust/WASM browser integration | DONE (bindings in `public/wasm/chess-core`, adapter cross-checks vs chess.js) | n/a | n/a | wasm-bindgen 0.2.130 | Adapter reports unavailable honestly; chess.js fallback | Adapter fallback test + browser probe | Branch pushed | Chromium on `/play/now`: "Rust/WASM v0.1.0 verified · 20 legal moves match chess.js" | VERIFIED | Rebuild via `scripts/build-wasm.sh` when Rust changes |
| Puzzles | DONE playable page (4 original validated puzzles, hints, local stats) | n/a | Progress in localStorage | ChessBoard + engine | Solutions validated by engine | 2 puzzle tests | Branch pushed | CDP probe: Ra8# solved, stats update to 1 | VERIFIED | Existing dashboard/theme pages remain preview-style; only ~4 puzzles |
| Learn | Partial: existing panels (Library, Dictionary, Quiz, etc.) preserved | n/a | Existing localStorage usage preserved | Openings page now separate | n/a | Build passes | Branch pushed | Home/Learn routes render in build | IMPLEMENTED — NOT VERIFIED | Some Learn panels still route to `PlaceholderPanel`; interactive lesson board not added |
| Analysis Studio | DONE (free-play board, FEN/PGN load, move navigation, material estimate labelled non-engine) | Engine interface ready | n/a | Rust/WASM status shown | Import validated with errors shown | Engine/PGN tests | Branch pushed | `/analysis` route renders board in preview build | VERIFIED | Variation tree and engine best-line display not implemented (no Stockfish) |
| Opening Explorer | DONE (6 openings, search, step-through board, ECO, original descriptions) | n/a | n/a | Links into Analysis with FEN | n/a | 2 tests (all sequences legal) | Branch pushed | Chromium `/openings` shows Italian Game, board squares | VERIFIED | Catalogue is intentionally small; no statistics shown |
| Game History | DONE (`/history` from localStorage, replay via Analysis ?pgn, export, delete) | Future backend boundary documented | `cx-game-history-v1` | Analysis replay | Delete requires confirm | Build passes | Branch pushed | Finished games auto-save in `ChessGame`; page implemented | IMPLEMENTED — NOT VERIFIED | Browser probe with a pre-seeded saved game outstanding |
| Leaderboard | DONE as labelled sample-data preview | Future backend boundary documented | n/a | n/a | n/a | Build passes | Branch pushed | Chromium shows "SAMPLE DATA — NOT GLOBAL RANKINGS" | VERIFIED | Real rankings require a backend (out of scope) |
| Profile | Existing pages preserved | n/a | Existing localStorage profile preview preserved | n/a | n/a | Build passes | Branch pushed | Routes render | IMPLEMENTED — NOT VERIFIED | No new profile work this phase |
| Settings | DONE functional Appearance (theme/board), Accessibility (reduce motion), Privacy (clear local data); Account/Notifications/About link to existing pages | n/a | localStorage prefs | Game board theme reads `cx-board-theme` | Clear-data requires confirm | Build passes | Branch pushed | Implementation in `SettingsPage`; dead sub-routes removed | IMPLEMENTED — NOT VERIFIED | Per-category sub-pages replaced by inline panels |
| Accessibility | Focus-visible, aria labels on squares, keyboard buttons, reduced-motion support (media + manual setting), touch targets | n/a | Motion pref persisted | n/a | n/a | Manual DOM/CDP checks | Branch pushed | Squares are real `<button>`s with aria-labels | IMPLEMENTED — NOT VERIFIED | No automated axe audit run |
| Performance | Build passes; ~613 kB gzip single chunk (Three.js + all routes) | n/a | n/a | n/a | n/a | Build output recorded | Branch pushed | Vite chunk-size warning present | BLOCKED | Code-splitting (React.lazy routes / dynamic Three.js) not done yet |
| Security | No secrets added; imports validated; no new external calls | n/a | Local only | n/a | Error boundary | Dependency audit NOT run (offline constraint) | Branch pushed | Code review of diff | IMPLEMENTED — NOT VERIFIED | Run `npm audit` in CI/owner environment |
| Vercel Preview | Not deployed this phase (code-only instruction) | n/a | n/a | Branch pushed to GitHub | n/a | n/a | PENDING | Commits pushed; owner to trigger/inspect preview of `feat/next-generation-chess-frontend` | OWNER APPROVAL REQUIRED | Generate preview after owner review of this branch |

## Liquid Glass v2 Overhaul (iOS 27-inspired) — evidence

Statuses use the overhaul taxonomy: NOT STARTED · IN PROGRESS · IMPLEMENTED · TESTED · VERIFIED · BLOCKED.
Full design documentation: `docs/LIQUID_GLASS_DESIGN_SYSTEM.md`. Screenshots:
`docs/visual-verification/before/` and `docs/visual-verification/after/` (10 routes × desktop/mobile).

| Task | Evidence | Status |
|---|---|---|
| Phase 0 audit (tokens, duplicated blur in 11 legacy CSS files, mixed hard-coded themes) | Audit in PR description of commit `9114d9a`; before-screenshots + metrics captured first | VERIFIED |
| Unified semantic tokens + 5 glass material levels, atmosphere, specular edges, forced-colors fallback | `liquid-glass.css` v2; `tests/design-system.test.ts` (9 tests incl. token/level/fallback assertions) | VERIFIED |
| Reusable glass components (Surface/Panel/Card/Button/IconButton/Badge/Divider/Toggle/Modal/PlayerCard) | `frontend/shared/components/glass/`; server-render tests pass; adopted in ChessGame, Settings, ErrorBoundary | VERIFIED |
| Application-wide application (Home, Play, Computer setup, Puzzles, Learn, Watch, Profile, Settings, game screens) | Per-module override blocks; after-screenshots for all routes | VERIFIED |
| Light-theme contrast defects fixed (Home topbar/welcome, Play/Computer/Puzzles headers, Settings palette) | Before: invisible greeting/titles. After: re-screenshotted readable (`home-desktop`, `play-mobile`, `puzzles-desktop`, `settings-desktop`) | VERIFIED |
| Chessboard/gameplay regression (click/drag paths, promotion modal, clocks, undo, resign/draw) | CDP interaction probe: e4/e5 local, computer replied Nc6, Ra8# puzzle solved, GlassPlayerCard renders, 0 console errors | VERIFIED |
| Rust/WASM preserved + cross-verified in browser | Status text on game screens: "Rust/WASM v0.1.0 verified · 20 legal moves match chess.js"; `cargo test` 16 passed | VERIFIED |
| Responsive (1280×900, 390×844, 10 routes) | `metrics.json`: no horizontal overflow, loader gone, on every route/viewport | VERIFIED |
| Accessibility (focus, labels, reduced motion, forced-colors) | Manual + DOM checks; no automated axe run | TESTED |
| Performance measured | Build: JS 4.6 MB / 618 KB gzip, CSS 456 KB / 70 KB gzip (vs 613 KB gzip pre-overhaul); blur applied selectively | TESTED |
| Full test suite + production build | `bunx tsc -b` ✅ · `bun test tests/` ✅ 29 pass · `cargo test` ✅ 16 pass · `bun run build` ✅ | VERIFIED |
| Vercel Preview of final commit | Pending final push verification (see final report) | IN PROGRESS |

Known v2 limitations are listed in `docs/LIQUID_GLASS_DESIGN_SYSTEM.md`
(light theme token-driven on some legacy surfaces, single JS chunk,
no Stockfish, variants use standard rules with notice).

## Advanced Liquid Glass (v3) — research, prototype, integration

Evidence: `docs/liquid-glass/OPEN_SOURCE_RESEARCH.md`, `SOURCE_COMPARISON.md`,
`LICENSE_AUDIT.md`, `VISUAL_VERIFICATION.md`, `INTERACTION_VERIFICATION.md`,
`PERFORMANCE_REPORT.md`; screenshots in `docs/liquid-glass/visual/`.

| Task | Evidence | Status |
|---|---|---|
| Historical v3 baseline (`8e165bc` was HEAD at the time of that phase) | Phase 0 inspection and prior visual set; subsequent commits and repository-wide open PRs are tracked separately below | VERIFIED (HISTORICAL) |
| Open-source research (glassy-liquid, simple-liquid-glass, liquidGL, gentpan/liquidglass + search) | Source-level inspection of clones (architecture, deps, tests, maintenance) | VERIFIED |
| License audit (all MIT; liquidGL GitHub API `NOASSERTION` vs MIT file noted) | `LICENSE_AUDIT.md`; no code copied | VERIFIED |
| Source comparison + selection (independent engine; no dependency adopted) | `SOURCE_COMPARISON.md` matrix | VERIFIED |
| Interactive prototype (`/liquid-glass-lab`: refraction, touch light, drag spring, morph menu, scroll, tiers, fallback, board protection) | CDP probe: light tracked 25%→46%, puck `114,74 → 24,24`, morph panel opens, 0 console errors; lab screenshots | VERIFIED |
| Optical rendering (SVG displacement on high tier, blur medium, opaque low) | `GlassRefractionFilter` mounted in AppLayout; tier logic unit-tested; headless detected `medium` so high-tier displacement is code/shader-path verified, not screenshot-verified | TESTED |
| Adaptive materials (theme/tier/quality-aware) | Tokens + `data-glass-quality` applied pre-paint; Settings shows tier | TESTED |
| Touch response + spring motion + morphing + scroll-aware nav | Lab CDP probe (above); Home command dock morph class; modal morph animation | VERIFIED |
| Application-wide integration (refraction on nav/board-frame/modal, edge fades, all modules reviewed) | 28-route after-set (`docs/liquid-glass/visual/after/`): 0 overflow, 0 console errors | VERIFIED |
| Chess regression (CDP: local e4/e5, computer reply, puzzle solve, WASM status) | Interaction probe results in `INTERACTION_VERIFICATION.md` | VERIFIED |
| Android verification | Emulated Android Chrome (Pixel UA, touch): tap e2→e4 works, ~51 fps scroll, heap ~13.5 MB. **No physical device available** | TESTED |
| Accessibility | Focus/labels/reduced-motion/forced-colors implemented + static tests; no automated axe run | TESTED |
| Performance measured | Bundle JS 622,019 B gzip / CSS 71,789 B gzip (+~0.6%/+2% vs v2); heap/fps above | TESTED |
| Rust/WASM regression | `cargo test` 16 passed (re-run this phase); browser WASM cross-check text present | VERIFIED |
| New Vercel Preview on final commit | Pending final push (see report) | IN PROGRESS |

## Full-platform completion pass (visible transformation + data layer)

| Area | Frontend UI | Backend | Database | Integrations | Security | Accessibility | Testing | Preview | Evidence |
|---|---|---|---|---|---|---|---|---|---|
| Visible Liquid Glass transformation (aurora, floating shell, pill topbar, glass welcome, frosted cards, Learn/Watch sheets) | Verified | n/a | n/a | n/a | n/a | Verified (see axe row) | Passed | Pending final push | Before: `docs/visual-verification/before` + this session's baseline probe; After: `docs/liquid-glass/visual/after` (16 captures, quality=high) |
| Local-first data repository (games, puzzle progress, Watch Later, prefs; export/import) | Verified | Not implemented (hosted backend BLOCKED on owner provider/credentials) | Implemented (versioned localStorage, schema v1, sanitized) | n/a | Implemented (validated import, clear-with-confirm) | n/a | Passed (6 repository tests) | Pending | `frontend/shared/data/repository.ts`, `tests/repository.test.ts` |
| Learn Downloads + Watch Later panels (were LibraryPanel aliases) | Verified | n/a | Implemented (shared Watch Later store) | Implemented (generates real .pgn/.txt from app data) | n/a | Implemented | Passed (build + route probe) | Pending | `DownloadsPanel.tsx`, `WatchLaterPanel.tsx` |
| Watch sample labelling + persisted bookmarks | Verified | Not implemented | Implemented | n/a | n/a | Implemented | Passed | Pending | Header SAMPLE badge; modal honest text; repository-backed saves |
| Analysis heuristic suggestion | Implemented | n/a | n/a | Heuristic only (Stockfish BLOCKED: GPL-3.0 engine + bundling decision for owner) | n/a | Implemented | Passed (unit + build) | Pending | `ChessGame.suggestMove`, labelled depth-3 material search |
| Accessibility (automated axe) | Verified | n/a | n/a | axe-core devDep + `scripts/axe-probe.mjs` | n/a | Verified | Passed (0 violations on home/play/puzzles/learn/settings/lab) | Pending | Board semantics, single-main landmarks, labelled navs/asides fixed from critical axe findings |
| Security audit | n/a | n/a | n/a | n/a | Implemented (no dangerous sinks/secrets found; `bun audit`: no vulnerabilities in 175 packages) | n/a | Passed | Pending | Grep audit + bun audit output recorded in final report |
| Hosted backend / auth / cloud sync | Not implemented | BLOCKED (owner must choose provider + credentials; no production DB writes authorized) | BLOCKED | BLOCKED | BLOCKED | n/a | Not started | Not deployed | Repository interface (`LocalRepository` shapes) is the documented integration boundary |
| Stockfish WASM engine | Not implemented | n/a | n/a | BLOCKED (GPL-3.0 licensing decision + mobile bundle/perf validation) | n/a | n/a | Not started | Not deployed | Heuristic opponent remains honestly labelled; Rust/WASM verified separately |
| CI (feature branch) | n/a | n/a | n/a | Implemented (workflow triggers on this branch) | Implemented | n/a | Passed (`51266383336` at `70cac47`; re-polled for final HEAD) | Pending | `.github/workflows/ci.yml` |

## Limitations (honest)

- Stockfish is **not** bundled; the computer opponent is a transparent depth-1–3 material search in TypeScript, labelled as a local heuristic everywhere it appears.
- Chess variants (Chess960, King of the Hill, etc.) are **not** playable; the setup UI now says standard rules are used when a variant is selected.
- Rust/WASM is used for legal-move cross-verification at load; full gameplay validation still runs through chess.js, with the Rust move sets proven equal at startup.
- No Web Worker yet: heuristic search (depth ≤3) runs on the main thread and is fast at this size.
- Light theme is token-based; some legacy pages retain hard-coded dark surfaces.
- Bundle is a single ~4.7 MB JS chunk (gzip ~613 kB) — code-splitting is future work.


## Direct execution follow-up — 2026-12-23

This section supersedes any older "pending final push" statements above.
The approved working branch was re-read from GitHub before each write.
Latest observed branch HEAD at this checklist update: `dd14b9762179dc2045427dbb397ec80e50283066`.

| Task | Evidence / current state | Status | Remaining work |
|---|---|---|---|
| Actual branch state | GitHub branch `feat/next-generation-chess-frontend` points to the latest commit above; writes were limited to this branch. | VERIFIED | Re-check before every subsequent write. |
| Liquid Glass Lab contrast correction | Commit `56a83d31b4ac074ed34821c4c8c6c06ed169cedb`; stronger text/background contrast and distinct light/dark label surfaces. | IMPLEMENTED | Capture fresh Preview screenshot and inspect on Android. |
| Feature-branch CI trigger | `.github/workflows/ci.yml` now triggers on pushes to this branch (previously it only triggered pushes to `feat/home-dynamic-welcome`). | IMPLEMENTED | Confirm run result. |
| Complete automated test coverage in CI | Workflow now runs `bun test tests/`, Rust chess-core tests, Rust/WASM crate native tests, and `npm run build` (content checks, TypeScript, Vite production build). | IN PROGRESS | Latest run for commit `6633f7c` must complete successfully. |
| Glass pointer lifecycle cleanup | `useGlassInteraction` cancels pending animation frames and clears pending interaction state on unmount. Commit `93f19ed`. | IMPLEMENTED | Confirm test/build and browser route-transition behavior. |
| Dialog keyboard accessibility | `GlassModal` now moves focus into the dialog, traps Tab/Shift+Tab, closes on Escape, and restores prior focus. Commit `2a6a39c`. | IMPLEMENTED | Keyboard interaction test in browser and automated accessibility audit remain. |
| Dialog focus regression assertion | Server-render test asserts the dialog has a programmatic focus target. Commit `6633f7c`. | IMPLEMENTED | CI result pending. |
| Latest Vercel Preview | Deployment `dpl_GQRbuvQYKaidnEXgjgLHqGCwikMY` is `READY`, target `preview`, and source commit is `dd14b97`. | VERIFIED (DEPLOYMENT METADATA) | Browser-level visual inspection is still blocked by deployment protection. |
| Physical Android verification | Existing evidence is Android-emulated Chrome only. | BLOCKED | Requires a physical Android device and measured touch/GPU/thermal/battery data. |
| Automated accessibility audit | No axe/Playwright accessibility report is currently recorded. | NOT STARTED | Add automated axe checks and resolve findings. |
| Route-level code splitting | React.lazy route chunks; Home content data deferred into a separate chunk. CI/Vercel build output records 108 JS assets; initial Home route chunks total 355.58 KB gzip. | VERIFIED (BUILD OUTPUT) | Large raw chunks still trigger Vite warning; further splitting and physical-device measurement remain. |
| Chess engine scope | Rust/WASM core and current standard-chess functionality remain; Stockfish and playable variants are not integrated. | BLOCKED | Separate engineering work; do not represent as completed. |

### Current verification boundaries

- A GitHub commit proves the source change exists; it does not prove runtime behavior.
- A Vercel `READY` state proves deployment readiness for its exact source commit; it does not prove the latest branch HEAD is deployed or that SSO-protected pages were visually inspected.
- The v3 screenshot and performance sets predate the latest contrast and accessibility hardening commits. They are historical evidence, not fresh evidence for those changes.
- Latest CI run `51265723875` passed on commit `dd14b97`; see the dated verification update below. Browser-level visual verification remains unclaimed.


### Final automated and Preview verification update — 2026-12-23

| Check | Receipt | Status |
|---|---|---|
| Branch HEAD | `dd14b9762179dc2045427dbb397ec80e50283066` on `feat/next-generation-chess-frontend`. | VERIFIED |
| Bun tests | GitHub Actions run `51265723875`: **40 pass, 0 fail**. Includes route-splitting and deferred Home content tests. | VERIFIED |
| Rust chess core | `cargo test --manifest-path crates/chess-core/Cargo.toml`: **16 pass, 0 fail**. | VERIFIED |
| Rust/WASM binding crate | `cargo test --manifest-path crates/chess-wasm/Cargo.toml`: command succeeded; crate currently reports 0 unit tests. This is a compile/test-command receipt, not a WASM browser runtime test. | TESTED |
| Content validation | Chess Corner validation and daily quote audit completed in the production build. | VERIFIED |
| TypeScript + Vite production build | `npm run build` passed; Vite reported 1795 modules transformed and built in 5.42 seconds. | VERIFIED |
| Dependency audit signal | Vercel install reported 104 packages audited and 0 vulnerabilities. npm also warned that esbuild's install script is not covered by the newer install-scripts allowlist. | TESTED |
| Vercel Preview | `dpl_GQRbuvQYKaidnEXgjgLHqGCwikMY`, READY, target Preview, exact source commit `dd14b97`. | VERIFIED |
| Physical Android | No physical device measurement. | BLOCKED |
| Browser visual / keyboard audit | Deployment is protected; no new browser screenshot, axe report, or physical-device keyboard test is claimed. | BLOCKED |

The initial Home route now loads the shared entry chunk (219.58 KB gzip)
and Home page chunk (136.00 KB gzip), approximately 355.58 KB gzip total.
The larger Chess Corner content chunk (136.03 KB gzip) is fetched after
the Home page mounts. Compared with the historical 622.02 KB gzip
single-bundle baseline, the initial route payload is approximately 42.8%
smaller. This is a build-output comparison, not a measured real-device
network or performance result.
