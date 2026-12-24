import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'

const routes = readFileSync(
  new URL('../frontend/app/routing/AppRoutes.tsx', import.meta.url),
  'utf8',
)
const layout = readFileSync(
  new URL('../frontend/app/layouts/AppLayout.tsx', import.meta.url),
  'utf8',
)

describe('route-level code splitting', () => {
  test('feature pages are loaded through React.lazy dynamic imports', () => {
    expect(routes).toContain("lazy(() => import('../../home/frontend/pages/HomePage'))")
    expect(routes).toContain("lazy(() => import('../../play/frontend/pages/LocalGamePage'))")
    expect(routes).toContain("lazy(() => import('../../puzzles/frontend/pages/PlayPuzzlesPage'))")
    expect(routes).toContain("lazy(() => import('../../learn/frontend/pages/LearnPage'))")
    expect(routes).toContain("lazy(() => import('../../watch/frontend/pages/WatchPage'))")
    expect(routes).toContain("lazy(() => import('../../more/frontend/pages/SettingsPage'))")
  })

  test('existing core routes remain registered', () => {
    for (const path of [
      'play/now',
      'play/computer/game',
      'analysis',
      'openings',
      'history',
      'leaderboard',
      'puzzles/play',
      'learn',
      'watch',
      'settings',
      'profile',
      'liquid-glass-lab',
    ]) {
      expect(routes).toContain(`path="${path}"`)
    }
  })

  test('the app shell keeps navigation mounted while a route chunk loads', () => {
    expect(layout).toContain('<Suspense')
    expect(layout).toContain('<Outlet />')
    expect(layout).toContain('aria-live="polite"')
  })

  test('large Home Chess Corner libraries are loaded after the Home route mounts', () => {
    const home = readFileSync(
      new URL('../frontend/home/frontend/pages/HomePage.tsx', import.meta.url),
      'utf8',
    )
    expect(home).toContain("import('../lib/chessCornerContent')")
    expect(home).not.toContain("import { getDailyChessCornerContent }")
    expect(home).toContain('Loading today’s chess fact')
  })
})
