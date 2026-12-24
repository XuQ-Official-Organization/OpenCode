import factsData from '../data/chess-corner/facts.json'
import historyData from '../data/chess-corner/history.json'
import tipsData from '../data/chess-corner/tips.json'
import { getLocalDateKey, getLocalDayNumber } from './dailyDate'

export type ChessCornerFact = {
  id: string
  text: string
  sourceTitle: string
  sourceUrl: string
}

export type ChessCornerTip = {
  id: string
  text: string
}

export type ChessHistoryEvent = {
  id: string
  monthDay: string | null
  year: number
  title: string
  detail: string
  sourceTitle: string
  sourceUrl: string
}

type ContentFile<T> = { version: number; items: T[] }

const facts = factsData as ContentFile<ChessCornerFact>
const tips = tipsData as ContentFile<ChessCornerTip>
const history = historyData as ContentFile<ChessHistoryEvent>
const ROTATION_EPOCH = Date.UTC(2026, 0, 1)

function selectByDay<T>(items: T[], dayNumber: number, offset = 0): T {
  if (!items.length) throw new Error('Chess Corner content library is empty')
  return items[((dayNumber + offset) % items.length + items.length) % items.length]
}

export function getDailyChessCornerContent(date = new Date()) {
  const dayNumber = getLocalDayNumber(date)
  const monthDay = getLocalDateKey(date).slice(5)
  const historyCycleLength = history.items.length
  const historyCycleStart = Math.floor(dayNumber / historyCycleLength) * historyCycleLength
  const historyCycleSlot = dayNumber - historyCycleStart
  const historyOrder = history.items.map((_, index) =>
    (historyCycleStart + index + 2) % historyCycleLength
  )

  // Keep anniversary entries inside the cycle's permutation: move the
  // matching event into today's slot instead of overriding the daily sequence.
  // A cycle longer than a year repeats each monthDay; only place the
  // anniversary at its first occurrence in the cycle, otherwise the repeat
  // swap would displace it from the first date.
  const seenMonthDays = new Set<string>()
  for (let slot = 0; slot < historyCycleLength; slot += 1) {
    const calendarDate = new Date(ROTATION_EPOCH + (historyCycleStart + slot) * 86_400_000)
    const calendarMonthDay = `${String(calendarDate.getUTCMonth() + 1).padStart(2, '0')}-${String(calendarDate.getUTCDate()).padStart(2, '0')}`
    if (seenMonthDays.has(calendarMonthDay)) continue
    seenMonthDays.add(calendarMonthDay)
    const anniversaryIndex = history.items.findIndex((item) => item.monthDay === calendarMonthDay)
    if (anniversaryIndex < 0) continue

    const currentSlot = historyOrder.indexOf(anniversaryIndex)
    if (currentSlot !== slot) {
      ;[historyOrder[slot], historyOrder[currentSlot]] = [historyOrder[currentSlot], historyOrder[slot]]
    }
  }

  const historyEvent = history.items[historyOrder[historyCycleSlot]]
  const historyIsExactDate = historyEvent.monthDay === monthDay

  return {
    dateKey: getLocalDateKey(date),
    fact: selectByDay(facts.items, dayNumber),
    tip: selectByDay(tips.items, dayNumber, 3),
    history: historyEvent,
    historyIsExactDate,
  }
}
