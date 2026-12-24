import { Quote, ExternalLink } from 'lucide-react'
import { dailyQuoteCategories } from '../data/daily-quotes'
import type { ChessQuote } from '../data/daily-quotes/types'
import { getLocalDateKey, getLocalDayNumber } from '../lib/dailyDate'

const ROTATION_START_DATE = '2026-01-01'
const STORAGE_KEY = 'cx-daily-quotes-history-v1'

type CategoryHistory = {
  remainingIds: string[]
  usedIds: string[]
  cycle: number
}

type DailyQuoteState = {
  version: 2
  lastDate: string
  lastCategoryId: string
  lastQuoteKey: string
  histories: Record<string, CategoryHistory>
}

type LegacyCategoryHistory = {
  remainingIds: number[]
  usedIds: number[]
  cycle: number
}

type LegacyDailyQuoteState = {
  version: 1
  lastDate: string
  lastCategoryId: string
  lastQuoteId: number
  histories: Record<string, LegacyCategoryHistory>
}

function isCategoryHistory(value: unknown): value is CategoryHistory {
  if (!value || typeof value !== 'object') return false

  const history = value as Record<string, unknown>
  const hasUniqueKeys = (items: unknown[]) =>
    items.every((item) => typeof item === 'string' && item.length > 0) &&
    new Set(items).size === items.length

  return (
    Array.isArray(history.remainingIds) &&
    hasUniqueKeys(history.remainingIds) &&
    Array.isArray(history.usedIds) &&
    hasUniqueKeys(history.usedIds) &&
    Number.isInteger(history.cycle) &&
    (history.cycle as number) >= 0
  )
}

function isDailyQuoteState(value: unknown): value is DailyQuoteState {
  if (!value || typeof value !== 'object') return false

  const state = value as Record<string, unknown>

  return (
    state.version === 2 &&
    typeof state.lastDate === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(state.lastDate) &&
    typeof state.lastCategoryId === 'string' &&
    typeof state.lastQuoteKey === 'string' &&
    !!state.histories &&
    typeof state.histories === 'object' &&
    !Array.isArray(state.histories) &&
    Object.values(state.histories).every(isCategoryHistory)
  )
}

function isLegacyDailyQuoteState(value: unknown): value is LegacyDailyQuoteState {
  if (!value || typeof value !== 'object') return false

  const state = value as Record<string, unknown>
  const isLegacyHistory = (history: unknown): history is LegacyCategoryHistory => {
    if (!history || typeof history !== 'object') return false
    const entry = history as Record<string, unknown>
    return (
      Array.isArray(entry.remainingIds) &&
      entry.remainingIds.every(Number.isInteger) &&
      Array.isArray(entry.usedIds) &&
      entry.usedIds.every(Number.isInteger) &&
      Number.isInteger(entry.cycle) &&
      (entry.cycle as number) >= 0
    )
  }

  return (
    state.version === 1 &&
    typeof state.lastDate === 'string' &&
    typeof state.lastCategoryId === 'string' &&
    Number.isInteger(state.lastQuoteId) &&
    !!state.histories &&
    typeof state.histories === 'object' &&
    !Array.isArray(state.histories) &&
    Object.values(state.histories).every(isLegacyHistory)
  )
}

function getQuoteKey(quote: ChessQuote, index: number): string {
  return `${quote.id}:${index}`
}

function migrateLegacyState(state: LegacyDailyQuoteState): DailyQuoteState {
  const histories: Record<string, CategoryHistory> = {}

  for (const [categoryId, history] of Object.entries(state.histories)) {
    const category = dailyQuoteCategories.find((item) => item.id === categoryId)
    if (!category) continue

    const toKeys = (ids: number[]) => ids.flatMap((id) => {
      const index = category.quotes.findIndex((quote) => quote.id === id)
      return index < 0 ? [] : [getQuoteKey(category.quotes[index], index)]
    })

    histories[categoryId] = {
      remainingIds: [...new Set(toKeys(history.remainingIds))],
      usedIds: [...new Set(toKeys(history.usedIds))],
      cycle: history.cycle,
    }
  }

  const lastCategory = dailyQuoteCategories.find((item) => item.id === state.lastCategoryId)
  const lastIndex = lastCategory?.quotes.findIndex((quote) => quote.id === state.lastQuoteId) ?? -1
  const lastQuoteKey = lastCategory && lastIndex >= 0
    ? getQuoteKey(lastCategory.quotes[lastIndex], lastIndex)
    : ''

  return {
    version: 2,
    lastDate: state.lastDate,
    lastCategoryId: state.lastCategoryId,
    lastQuoteKey,
    histories,
  }
}

function shuffle<T>(items: T[]): T[] {
  const result = [...items]

  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[result[i], result[j]] = [result[j], result[i]]
  }

  return result
}

function seededRandom(seedText: string) {
  let seed = 0

  for (let i = 0; i < seedText.length; i++) {
    seed = (seed * 31 + seedText.charCodeAt(i)) >>> 0
  }

  return () => {
    seed = (seed + 0x6D2B79F5) >>> 0

    let value = seed
    value = Math.imul(value ^ (value >>> 15), value | 1)
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61)

    return ((value ^ (value >>> 14)) >>> 0) / 4294967296
  }
}

function seededShuffle<T>(items: T[], seed: string): T[] {
  const result = [...items]
  const random = seededRandom(seed)

  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[result[i], result[j]] = [result[j], result[i]]
  }

  return result
}

function getDateInformation() {
  const now = new Date()
  const [year, month, day] = ROTATION_START_DATE.split('-').map(Number)
  const startDate = Date.UTC(year, month - 1, day)
  const elapsedDays = getLocalDayNumber(now, startDate)

  return {
    dateKey: getLocalDateKey(now),
    elapsedDays,
    categoryIndex: elapsedDays % 7,
    categoryOccurrence: Math.floor(elapsedDays / 7),
  }
}

function getFallbackQuote(
  category: (typeof dailyQuoteCategories)[number],
  occurrence: number
): ChessQuote | null {
  const quotes = category.quotes

  if (!quotes.length) return null

  const cycle = Math.floor(occurrence / quotes.length)
  const position = occurrence % quotes.length

  const orderedQuotes = seededShuffle(
    quotes,
    `${category.id}-${cycle}`
  )

  return orderedQuotes[position] ?? null
}

function getDailyQuote(): ChessQuote | null {
  const {
    dateKey,
    categoryIndex,
    categoryOccurrence,
  } = getDateInformation()

  const category = dailyQuoteCategories[categoryIndex]

  if (!category || !category.quotes.length) {
    return null
  }

  const quotes = category.quotes

  try {
    const savedText = localStorage.getItem(STORAGE_KEY)

    const parsedState: unknown = savedText
      ? JSON.parse(savedText)
      : null

    let state: DailyQuoteState = isDailyQuoteState(parsedState)
      ? parsedState
      : isLegacyDailyQuoteState(parsedState)
        ? migrateLegacyState(parsedState)
        : {
            version: 2,
            lastDate: '',
            lastCategoryId: '',
            lastQuoteKey: '',
            histories: {},
          }

    const currentKeys = quotes.map(getQuoteKey)

    if (
      state.lastDate === dateKey &&
      state.lastCategoryId === category.id
    ) {
      const savedIndex = currentKeys.indexOf(state.lastQuoteKey)
      if (savedIndex >= 0) return quotes[savedIndex]
    }

    const previousHistory = state.histories[category.id]

    let usedIds = (previousHistory?.usedIds ?? [])
      .filter((key) => currentKeys.includes(key))

    let remainingIds = (previousHistory?.remainingIds ?? [])
      .filter((key) => currentKeys.includes(key))

    let cycle = previousHistory?.cycle ?? 0

    const knownIds = new Set([
      ...usedIds,
      ...remainingIds,
    ])

    const newIds = currentKeys.filter(
      (key) => !knownIds.has(key)
    )

    if (newIds.length) {
      remainingIds = shuffle([
        ...remainingIds,
        ...newIds,
      ])
    }

    if (!remainingIds.length) {
      remainingIds = shuffle(currentKeys)
      usedIds = []
      cycle += 1
    }

    const selectedKey = remainingIds.shift()

    if (selectedKey === undefined) return null

    usedIds.push(selectedKey)

    const selectedIndex = currentKeys.indexOf(selectedKey)
    const selectedQuote = selectedIndex >= 0 ? quotes[selectedIndex] : null

    if (!selectedQuote) return null

    state = {
      version: 2,
      lastDate: dateKey,
      lastCategoryId: category.id,
      lastQuoteKey: selectedKey,
      histories: {
        ...state.histories,
        [category.id]: {
          remainingIds,
          usedIds,
          cycle,
        },
      },
    }

    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify(state)
    )

    return selectedQuote
  } catch {
    return getFallbackQuote(
      category,
      categoryOccurrence
    )
  }
}

function DailyQuote() {
  const dailyQuote = getDailyQuote()

  if (!dailyQuote) return null

  return (
    <section className="cx-section cx-daily-quote" aria-label="Slide 1 of 5: Daily Chess Quote">
      <div className="cx-daily-quote-card">

        <div className="cx-daily-quote-heading">
          <div>
            <span className="cx-overline">
              DAILY INSPIRATION
            </span>

            <span className="cx-daily-quote-category">
              {dailyQuote.category}
            </span>
          </div>

          <div className="cx-daily-quote-icon">
            <Quote size={25} />
          </div>
        </div>

        <blockquote className="cx-daily-quote-text">
          “{dailyQuote.quote}”
        </blockquote>

        <div className="cx-daily-quote-author">
          <span className="cx-daily-quote-author-line" />

          <div>
            <strong>{dailyQuote.author}</strong>

            <span>{dailyQuote.source}</span>
          </div>
        </div>

        <div className="cx-daily-quote-footer">
          <span>
            CHECKMAÎTRÉX DAILY QUOTE
            {' '}· #{dailyQuote.id}
          </span>

          <a
            href={dailyQuote.sourceUrl}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`View source — original quote source by ${dailyQuote.author}`}
          >
            View source
            <ExternalLink size={12} />
          </a>
        </div>

      </div>
    </section>
  )
}

export default DailyQuote
