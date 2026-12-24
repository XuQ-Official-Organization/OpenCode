# CheckmaîtréX implementation coverage matrix

**Branch:** `feat/home-dynamic-welcome`  
**Purpose:** Keep implementation balanced across content, product modules, shared features, backend foundations, quality, and release work. This is an audit baseline, not a completion certificate.

## Working rules

- Do not treat content-count growth as the whole project.
- Rotate work between the seven Daily Chess Quote categories, the three Chess Corner libraries, the five Home daily cards, primary navigation modules, shared features, backend foundations, and quality/release checks.
- Preserve existing production behavior, IDs, content, navigation, localStorage state, selectors, and Daily Chess Challenge unless a verified defect requires a narrowly scoped fix.
- Add only source-verifiable quotations, historical claims, and facts. Keep legacy records even when duplicates are found; report duplicates rather than silently deleting or rewriting them.
- Do not introduce a database or runtime API for the daily editorial cards without a concrete requirement. The existing JSON/build-time approach remains appropriate for these cards.
- No merge, production deployment, production data/settings/secrets change, or destructive edit without explicit approval.

## 1. Daily content coverage

### Daily Chess Quote — seven equal-priority categories

| Category | Current entries | Target | Gap |
|---|---:|---:|---:|
| Chess Philosophy | 14 | 1,500 | 1,486 |
| Chess Strategy & Calculations | 14 | 1,500 | 1,486 |
| Chess Psychology & Mindset | 12 | 1,500 | 1,488 |
| Chess Learning & Mastery | 17 | 1,500 | 1,483 |
| Chess Competition & Sportsmanship | 14 | 1,500 | 1,486 |
| Chess Theory & Principles | 31 | 1,500 | 1,469 |
| Chess History & Legacy | 31 | 1,500 | 1,469 |
| **Total** | **133** | **10,500** | **10,367** |

Counts are current source-file inventory counts, not a certification that every quote is independently re-authenticated. Existing category rotation and localStorage no-repeat history are protected. The smaller categories must not be neglected simply because the other two have more entries.

### Chess Corner daily libraries

| Library | Current entries | Target | Gap |
|---|---:|---:|---:|
| Chess Facts | 398 | 10,000 | 9,602 |
| Chess Tips | 932 | 10,000 | 9,068 |
| Today in Chess | 197 | 10,000 | 9,803 |

All new facts/history require source title and HTTPS URL. Tips must remain original, actionable, technically sound, and non-repetitive. Year-only history spotlights must not be presented as exact-date anniversaries.

### Five Home daily cards

- Daily Chess Quote
- Chess Fact
- Today in Chess
- Chess Tip
- Daily Chess Challenge

**Preservation:** retain the existing card sizing/layout, daily selection behavior, category schedule, localStorage history, fallback behavior, and Challenge functionality. Visual/device QA is still required; source presence alone does not verify the experience.

## 2. Primary product modules

| Module | Source structure found | Audit status |
|---|---|---|
| Home | Page, components, styles, daily content | Present; full responsive/behavior QA pending |
| Play | Multiple game, bot, friend, coach, tournament routes | Present; live gameplay, persistence, multiplayer and backend not certified |
| Puzzles | Multiple puzzle modes, themes, levels, dashboard/history | Present; puzzle data, progression, scoring and persistence not certified |
| Learn | Courses, learning tools and panels | Present; panel completeness and persistence not certified |
| Watch | Video/series cards, toolbar and preview modal | Present; media source validity and playback QA pending |
| More | More menu, settings and legal pages | Present; destination/action completeness audit pending |

The repository has route and component files for all six navigation modules. That is not evidence that every button, route, feature, or integration works end to end.

## 3. Shared features

- Profile and profile subpages
- Notifications
- Search
- Streak
- Assistant

Audit each for navigation, state persistence, accessibility, mobile layouts, loading/empty/error states, and actual data integration. Do not mark a feature complete based only on a rendered page.

## 4. Backend and integration baseline

The inspected tree contains backend directories represented only by `.gitkeep` for:

- Home
- Play
- Puzzles
- Shared Assistant
- Shared Profile
- Shared Search
- Shared Streak

No backend implementation files were present in those directories at this audit point. Learn, Watch, and More did not have backend directories in the inspected tree. This means backend capability, API contracts, authentication, persistence, authorization, migrations, and integrations remain unverified/not implemented in this repository snapshot. Do not describe the app as having a completed backend.

The daily editorial cards are the exception: their GitHub-managed JSON files are bundled at build time and intentionally do not require a database or runtime API.

## 5. Quality, security, and release gates

| Area | Current evidence | Remaining work |
|---|---|---|
| Chess Corner content validation | `validate:chess-corner` script exists | Run on each batch; expand checks as needed |
| Chess Corner selector tests | `test:chess-corner` script exists | Run and preserve no-repeat/date behavior |
| Daily Quote validation | Seven TypeScript category files and typed schema exist | Add explicit automated integrity/coverage checks without altering quote behavior |
| TypeScript/build | CI invokes `npm run build` | Confirm latest branch CI result |
| Responsive QA | CSS/page files exist | Test Android, iPhone, tablet, laptop and desktop |
| Functional QA | Routes/components exist | Exercise all navigation, controls, empty/error states and persistence |
| Backend/API | Placeholder directories only in inspected tree | Design and implement module contracts and secure services |
| Security | Not certified by this inventory | AuthN/AuthZ, input validation, abuse controls, privacy, secrets and dependency review |
| Staging/release | PR remains separate from production | Staging verification, owner approval, production approval, deployment and post-deployment checks |

## 6. Balanced execution cadence

For each continuation batch, select work from more than one workstream when practical:

1. **Content balance:** prioritize the least-populated quote categories and rotate Facts, Tips, and History rather than expanding only one library.
2. **Product balance:** audit/fix one or more primary modules or shared features, including actual navigation and responsive behavior.
3. **Backend balance:** advance backend architecture/contracts and implementation evidence; never count placeholder folders as backend completion.
4. **Quality balance:** add/run relevant automated checks and record actual results.
5. **Release discipline:** keep changes on the feature branch; no merge or production deployment without explicit approval.

## Current verified snapshot

- Daily Quote: 133 total across seven categories.
- Chess Corner: 398 facts, 932 tips, 197 history entries.
- Six primary navigation module source structures and five shared-feature source structures are present.
- Seven backend directories are placeholders only in the inspected repository tree.
- The current work is not production-ready or fully verified. This matrix must be updated only when evidence changes.
