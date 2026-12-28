export const PROJECT_STATS_REFRESH_INTERVAL_MS = 10 * 60 * 1000
const MAX_DOWNLOAD_RANGE_DAYS = 365

export function utcDay(date: Date = new Date()): string {
  return date.toISOString().slice(0, 10)
}

export function shiftUtcDay(day: string, offset: number): string {
  const date = new Date(`${day}T00:00:00.000Z`)
  if (Number.isNaN(date.getTime())) throw new Error(`Invalid day: ${day}`)
  date.setUTCDate(date.getUTCDate() + offset)
  return date.toISOString().slice(0, 10)
}

export function downloadDateRanges(start: string, end: string): [string, string][] {
  const ranges: [string, string][] = []
  let cursor = start
  while (cursor <= end) {
    const chunkEnd = shiftUtcDay(cursor, MAX_DOWNLOAD_RANGE_DAYS - 1)
    const rangeEnd = chunkEnd < end ? chunkEnd : end
    ranges.push([cursor, rangeEnd])
    cursor = shiftUtcDay(rangeEnd, 1)
  }
  return ranges
}

export function sumDailyDownloads(payload: unknown, source: string): number {
  if (!payload || typeof payload !== "object") {
    throw new Error(`${source} returned an unexpected format`)
  }
  const downloads = (payload as { downloads?: unknown }).downloads
  if (!Array.isArray(downloads)) {
    throw new Error(`${source} returned an unexpected format`)
  }

  let total = 0
  for (const day of downloads) {
    if (
      !day ||
      typeof day !== "object" ||
      !Number.isInteger((day as { downloads?: unknown }).downloads) ||
      ((day as { downloads: number }).downloads ?? -1) < 0
    ) {
      throw new Error(`${source} returned an unexpected format`)
    }
    total += (day as { downloads: number }).downloads
  }
  return total
}

export function obsidianDownloadsFromStats(payload: unknown, pluginId: string): number | undefined {
  if (!payload || typeof payload !== "object" || !pluginId) return undefined
  const entry = (payload as Record<string, unknown>)[pluginId]
  if (!entry || typeof entry !== "object") return undefined
  const downloads = (entry as { downloads?: unknown }).downloads
  return Number.isInteger(downloads) && (downloads as number) >= 0
    ? (downloads as number)
    : undefined
}
