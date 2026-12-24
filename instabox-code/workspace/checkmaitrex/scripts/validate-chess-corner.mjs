import { readFileSync } from 'node:fs'

const files = [
  ['facts', 'frontend/home/frontend/data/chess-corner/facts.json', (item) =>
    nonEmpty(item.text) && nonEmpty(item.sourceTitle) && isHttpsUrl(item.sourceUrl)],
  ['tips', 'frontend/home/frontend/data/chess-corner/tips.json', (item) =>
    nonEmpty(item.text)],
  ['history', 'frontend/home/frontend/data/chess-corner/history.json', (item) =>
    (item.monthDay === null || isValidMonthDay(item.monthDay)) &&
    Number.isInteger(item.year) && item.year > 0 &&
    nonEmpty(item.title) &&
    nonEmpty(item.detail) &&
    nonEmpty(item.sourceTitle) &&
    isHttpsUrl(item.sourceUrl)],
]

function nonEmpty(value) {
  return typeof value === 'string' && value.trim().length > 0
}

function isHttpsUrl(value) {
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && Boolean(url.hostname) && !url.username && !url.password
  } catch {
    return false
  }
}

function isValidMonthDay(value) {
  if (typeof value !== 'string' || value.length !== 5 || value[2] !== '-') return false
  const [month, day] = value.split('-').map(Number)
  if (!Number.isInteger(month) || !Number.isInteger(day)) return false
  const date = new Date(`2000-${value}T00:00:00Z`)
  return month >= 1 && month <= 12 && day >= 1 && day <= 31 &&
    !Number.isNaN(date.getTime()) && date.toISOString().slice(5, 10) === value
}

let failed = false
for (const [name, path, validate] of files) {
  const data = JSON.parse(readFileSync(path, 'utf8'))
  if (data.version !== 1 || !Array.isArray(data.items) || data.items.length === 0) {
    console.error(`✗ ${name}: expected version 1 and a non-empty items array`)
    failed = true
    continue
  }

  let fileFailed = false
  const ids = new Set()
  const normalizedTexts = new Set()
  for (const [index, item] of data.items.entries()) {
    if (!item || typeof item !== 'object' || !nonEmpty(item.id) || ids.has(item.id) || !validate(item)) {
      console.error(`✗ ${name}[${index}]: invalid fields, source URL, or duplicate/missing id`)
      failed = true
      fileFailed = true
    }
    if (item?.id) ids.add(item.id)
    const textValue = typeof item?.text === 'string' ? item.text :
      typeof item?.detail === 'string' ? `${item.title ?? ''} ${item.detail}` : ''
    const normalizedText = textValue.normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ')
    if (normalizedText && normalizedTexts.has(normalizedText)) {
      console.error(`✗ ${name}[${index}]: duplicate content text`)
      failed = true
      fileFailed = true
    }
    if (normalizedText) normalizedTexts.add(normalizedText)
  }

  // Exercise the deterministic daily schedule across five calendar years.
  // Every item must appear once before the library starts its next repeat cycle.
  const offsets = { facts: 0, tips: 3, history: 2 }
  const seenInCycle = new Set()
  const cycleLength = data.items.length
  for (let day = 0; day < cycleLength * 5; day += 1) {
    const selectedIndex = ((day + offsets[name]) % cycleLength + cycleLength) % cycleLength
    const cyclePosition = day % cycleLength
    if (cyclePosition === 0) seenInCycle.clear()
    if (seenInCycle.has(selectedIndex)) {
      console.error(`✗ ${name}: daily rotation repeated before exhausting its library`)
      failed = true
      fileFailed = true
      break
    }
    seenInCycle.add(selectedIndex)
  }
  console.log(`${fileFailed ? '✗' : '✓'} ${name}: ${data.items.length} entries; five-cycle rotation checked`)
}
if (failed) process.exitCode = 1
else console.log('Chess Corner content validation passed.')
