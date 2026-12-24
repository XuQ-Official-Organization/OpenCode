import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import ts from 'typescript'

const root = process.cwd()
process.env.TZ = 'Asia/Manila'
const readJson = (path) => JSON.parse(readFileSync(root + '/' + path, 'utf8'))
const replacements = [
  [/^import factsData from ['"].*facts\.json['"]\s*$/m, 'const factsData = ' + JSON.stringify(readJson('frontend/home/frontend/data/chess-corner/facts.json'))],
  [/^import historyData from ['"].*history\.json['"]\s*$/m, 'const historyData = ' + JSON.stringify(readJson('frontend/home/frontend/data/chess-corner/history.json'))],
  [/^import tipsData from ['"].*tips\.json['"]\s*$/m, 'const tipsData = ' + JSON.stringify(readJson('frontend/home/frontend/data/chess-corner/tips.json'))],
]
const dateSource = readFileSync(root + '/frontend/home/frontend/lib/dailyDate.ts', 'utf8')
const dateCompiled = ts.transpileModule(dateSource, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
const dateModule = { exports: {} }
new Function('exports', 'require', 'module', dateCompiled)(dateModule.exports, createRequire(import.meta.url), dateModule)
assert.equal(dateModule.exports.getLocalDateKey(new Date('2026-07-19T16:30:00.000Z')), '2026-07-20', 'Daily date must follow Asia/Manila local midnight')
assert.equal(dateModule.exports.getLocalDayNumber(new Date(2026, 0, 1)), 0, 'Daily rotation must start on the local calendar epoch')
process.env.TZ = 'America/New_York'
const beforeDst = new Date(2026, 2, 8)
const afterDst = new Date(2026, 2, 9)
assert.equal(
  dateModule.exports.getLocalDayNumber(afterDst) - dateModule.exports.getLocalDayNumber(beforeDst),
  1,
  'Daily rotation must advance by one across the spring daylight-saving transition'
)
assert.equal(
  dateModule.exports.getLocalDateKey(new Date('2026-03-08T04:30:00.000Z')),
  '2026-03-07',
  'Daily date must follow the local calendar before midnight in a DST-observing timezone'
)
process.env.TZ = 'Asia/Manila'

let source = readFileSync(root + '/frontend/home/frontend/lib/chessCornerContent.ts', 'utf8')
const dateImport = /^import \{ getLocalDateKey, getLocalDayNumber \} from ['"].*dailyDate['"]\s*$/m
assert.match(source, dateImport, 'Shared daily date import changed; update the test adapter.')
source = source.replace(dateImport, 'const { getLocalDateKey, getLocalDayNumber } = __dailyDate')
for (const [pattern, replacement] of replacements) {
  assert.match(source, pattern, 'Selector data import changed; update the test adapter.')
  source = source.replace(pattern, replacement)
}
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
const loaded = { exports: {} }
new Function('exports', 'require', 'module', '__dailyDate', compiled)(loaded.exports, createRequire(import.meta.url), loaded, dateModule.exports)
const { getDailyChessCornerContent } = loaded.exports
assert.equal(typeof getDailyChessCornerContent, 'function')
const libraries = [
  ['fact', 'fact', readJson('frontend/home/frontend/data/chess-corner/facts.json').items.length],
  ['tip', 'tip', readJson('frontend/home/frontend/data/chess-corner/tips.json').items.length],
  ['history', 'history', readJson('frontend/home/frontend/data/chess-corner/history.json').items.length],
]
const start = new Date(2026, 0, 1)
for (const [key, field, length] of libraries) {
  const seen = new Set()
  for (let day = 0; day < length * 5; day += 1) {
    if (day % length === 0) seen.clear()
    const date = new Date(start.getFullYear(), start.getMonth(), start.getDate() + day)
    const item = getDailyChessCornerContent(date)[field]
    assert.ok(item && item.id, key + ' selector returned no item on ' + date.toDateString())
    assert.ok(!seen.has(item.id), key + ' repeated ' + item.id + ' before exhausting ' + length + ' entries')
    seen.add(item.id)
  }
  assert.equal(seen.size, length, key + ' did not serve every entry in the final full cycle')
  console.log('✓ ' + key + ': five cycles checked; ' + length + ' unique daily selections per cycle')
}
const sampleA = getDailyChessCornerContent(new Date(2026, 6, 20))
const sampleB = getDailyChessCornerContent(new Date(2026, 6, 20))
assert.deepEqual(sampleA, sampleB, 'Same local date must produce identical content')
assert.equal(sampleA.historyIsExactDate, true, 'Known FIDE anniversary must be marked exact')
assert.equal(sampleA.history.monthDay, '07-20', 'Exact anniversary must match the selected calendar date')
const historyItems = readJson('frontend/home/frontend/data/chess-corner/history.json').items
for (const event of historyItems.filter((item) => item.monthDay)) {
  const [month, day] = event.monthDay.split('-').map(Number)
  const anniversary = new Date(2026, month - 1, day)
  const selected = getDailyChessCornerContent(anniversary)
  assert.equal(selected.history.id, event.id, 'Anniversary must be selected on ' + event.monthDay)
  assert.equal(selected.historyIsExactDate, true, 'Anniversary must be marked exact on ' + event.monthDay)
}
const spotlight = getDailyChessCornerContent(new Date(2026, 1, 1))
assert.equal(spotlight.historyIsExactDate, false, 'Undated history must be labelled as a spotlight')
console.log('Chess Corner selector behavior tests passed.')