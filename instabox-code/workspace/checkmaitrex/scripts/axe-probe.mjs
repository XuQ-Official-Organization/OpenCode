/**
 * Automated accessibility probe (axe-core) for key routes.
 * Usage: node scripts/axe-probe.mjs [baseUrl]
 * Requires: bun install (provides node_modules/axe-core), a running
 * production preview (bunx vite preview). Prints violations per route.
 */
import { spawn } from 'node:child_process'
import { readFile } from 'node:fs/promises'

const BASE = process.argv[2] ?? 'http://127.0.0.1:4173'
const ROUTES = [
  ['home', '/'],
  ['play', '/play'],
  ['play-now', '/play/now'],
  ['play-local', '/play/local'],
  ['computer-setup', '/play/computer'],
  ['computer-game', '/play/computer/game?difficulty=2&color=white'],
  ['analysis', '/analysis'],
  ['friend', '/play/friend'],
  ['invite', '/invite/testcode'],
  ['challenge', '/play/friend/challenge'],
  ['coach', '/play/coach'],
  ['tournaments', '/play/tournaments'],
  ['tournament-details', '/play/tournaments/test1'],
  ['puzzles', '/puzzles'],
  ['puzzles-play', '/puzzles/play'],
  ['puzzles-dashboard', '/puzzles/dashboard'],
  ['puzzles-history', '/puzzles/history'],
  ['puzzles-themes', '/puzzles/themes'],
  ['puzzles-streak', '/puzzles/streak'],
  ['puzzles-storm', '/puzzles/storm'],
  ['puzzles-rush', '/puzzles/rush'],
  ['puzzles-battle', '/puzzles/battle'],
  ['puzzles-turbo', '/puzzles/turbo'],
  ['learn', '/learn'],
  ['watch', '/watch'],
  ['more', '/more'],
  ['settings', '/settings'],
  ['settings-account', '/settings/account'],
  ['legal', '/legal'],
  ['profile', '/profile'],
  ['profile-ratings', '/profile/ratings'],
  ['profile-games', '/profile/games'],
  ['profile-friends', '/profile/friends'],
  ['profile-achievements', '/profile/achievements'],
  ['profile-edit', '/profile/edit'],
  ['notifications', '/notifications'],
  ['search', '/search'],
  ['streak', '/streak'],
  ['maitronx', '/maitronx'],
  ['openings', '/openings'],
  ['history', '/history'],
  ['leaderboard', '/leaderboard'],
  ['lab', '/liquid-glass-lab'],
]

const axeSource = await readFile(
  new URL('../node_modules/axe-core/axe.min.js', import.meta.url),
  'utf8',
)

const PORT = 9231
const chromium = spawn(
  'chromium',
  ['--headless', '--no-sandbox', '--disable-gpu', '--enable-unsafe-swiftshader', `--remote-debugging-port=${PORT}`, 'about:blank'],
  { stdio: 'ignore' },
)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
async function getWsUrl() {
  for (let i = 0; i < 40; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json/list`)
      const page = (await res.json()).find((t) => t.type === 'page')
      if (page?.webSocketDebuggerUrl) return page.webSocketDebuggerUrl
    } catch {}
    await sleep(250)
  }
  throw new Error('No CDP target')
}
const ws = new WebSocket(await getWsUrl())
await new Promise((resolve, reject) => {
  ws.addEventListener('open', resolve, { once: true })
  ws.addEventListener('error', reject, { once: true })
})
let nextId = 1
const pending = new Map()
ws.addEventListener('message', (e) => {
  const m = JSON.parse(e.data)
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id) }
})
const send = (method, params = {}) =>
  new Promise((resolve) => {
    const id = nextId++
    pending.set(id, resolve)
    ws.send(JSON.stringify({ id, method, params }))
  })
async function evaluate(expr) {
  const res = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true })
  if (res.result?.exceptionDetails) {
    throw new Error(JSON.stringify(res.result.exceptionDetails).slice(0, 400))
  }
  return res.result?.result?.value
}

try {
  await send('Page.enable')
  await send('Runtime.enable')
  for (const [name, path] of ROUTES) {
    await send('Page.navigate', { url: `${BASE}${path}` })
    await sleep(3200)
    await evaluate(axeSource)
    const result = await evaluate(`(async () => {
      const r = await window.axe.run(document, { resultTypes: ['violations'] });
      return r.violations.map(v => ({ id: v.id, impact: v.impact, nodes: v.nodes.length, help: v.help, targets: v.nodes.slice(0, 3).map(n => (n.target || []).join(' ')) }));
    })()`)
    console.log(JSON.stringify({ route: name, path, violations: result }))
  }
} finally {
  try { ws.close() } catch {}
  chromium.kill('SIGKILL')
}
