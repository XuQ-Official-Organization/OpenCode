const DAILY_EPOCH = Date.UTC(2026, 0, 1)

/** Return a stable YYYY-MM-DD key using the visitor's local calendar date. */
export function getLocalDateKey(date: Date): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

/**
 * Convert local calendar components to a UTC ordinal only after reading them.
 * This keeps daily rotations stable across time zones and daylight-saving changes.
 */
export function getLocalDayNumber(date: Date, epoch = DAILY_EPOCH): number {
  const localCalendarDay = Date.UTC(
    date.getFullYear(),
    date.getMonth(),
    date.getDate()
  )
  return Math.max(0, Math.floor((localCalendarDay - epoch) / 86_400_000))
}
