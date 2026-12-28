import {
  PROJECT_STATS_REFRESH_INTERVAL_MS,
  downloadDateRanges,
  obsidianDownloadsFromStats,
  shiftUtcDay,
  sumDailyDownloads,
  utcDay,
} from "./projectStatsHelpers"

const NPM_DOWNLOADS_URL = "https://api.npmjs.org/downloads/range"
const NPMMIRROR_DOWNLOADS_URL = "https://registry.npmmirror.com/downloads/range"
const OBSIDIAN_STATS_URL =
  "https://raw.githubusercontent.com/obsidianmd/obsidian-releases/master/community-plugin-stats.json"
const REQUEST_TIMEOUT_MS = 30_000

async function fetchJson(url: string): Promise<unknown> {
  const response = await fetch(url, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  })
  if (!response.ok) throw new Error(`HTTP ${response.status} from ${new URL(url).host}`)
  return response.json()
}

async function fetchNpmTotal(
  baseUrl: string,
  npmPackage: string,
  start: string,
  end: string,
  source: string,
): Promise<number> {
  let total = 0
  for (const [from, to] of downloadDateRanges(start, end)) {
    const payload = await fetchJson(`${baseUrl}/${from}:${to}/${encodeURIComponent(npmPackage)}`)
    total += sumDailyDownloads(payload, source)
  }
  return total
}

function updateDownloadCount(anchor: HTMLAnchorElement, count: number, checkedAt: string) {
  const countElement = anchor.querySelector<HTMLElement>(".home-project-download-count")
  if (!countElement) return

  const formatted = count.toLocaleString("en")
  const project = anchor.dataset.project ?? "project"
  const kind = anchor.dataset.projectDownload
  countElement.textContent = formatted
  countElement.setAttribute("aria-label", String(count))
  countElement.title = formatted

  if (kind === "npm") {
    const start = anchor.dataset.downloadStart
    const period = start ? ` since ${start}` : ""
    anchor.title = `${formatted} total downloads from npm and npmmirror${period} · checked ${checkedAt}`
    anchor.setAttribute(
      "aria-label",
      `${formatted} total downloads from npm and npmmirror for ${project}`,
    )
  } else {
    anchor.title = `${formatted} total downloads from Obsidian Community · checked ${checkedAt}`
    anchor.setAttribute(
      "aria-label",
      `${formatted} total downloads from Obsidian Community for ${project}`,
    )
  }
  anchor.dataset.lastRefreshed = checkedAt
}

async function refreshNpmDownloads(anchor: HTMLAnchorElement, today: string): Promise<void> {
  const npmPackage = anchor.dataset.npmPackage
  const start = anchor.dataset.downloadStart
  if (!npmPackage || !start) return

  const end = shiftUtcDay(today, -1)
  if (end < start) return
  const [npmTotal, npmmirrorTotal] = await Promise.all([
    fetchNpmTotal(NPM_DOWNLOADS_URL, npmPackage, start, end, "npm downloads API"),
    fetchNpmTotal(NPMMIRROR_DOWNLOADS_URL, npmPackage, start, end, "npmmirror downloads API"),
  ])
  updateDownloadCount(anchor, npmTotal + npmmirrorTotal, today)
}

async function refreshObsidianDownloads(
  anchor: HTMLAnchorElement,
  today: string,
  statsPromise: Promise<unknown>,
): Promise<void> {
  const pluginId = anchor.dataset.obsidianPlugin
  if (!pluginId) return
  const count = obsidianDownloadsFromStats(await statsPromise, pluginId)
  if (count === undefined) throw new Error(`Obsidian stats are missing ${pluginId}`)
  updateDownloadCount(anchor, count, today)
}

async function refreshProjectDownloads(): Promise<void> {
  const today = utcDay()
  const anchors = [
    ...document.querySelectorAll<HTMLAnchorElement>(
      "a.home-project-download[data-project-download]",
    ),
  ]
  if (anchors.length === 0) return

  let obsidianStats: Promise<unknown> | undefined
  const getObsidianStats = () => {
    obsidianStats ??= fetchJson(OBSIDIAN_STATS_URL)
    return obsidianStats
  }

  await Promise.allSettled(
    anchors.map(async (anchor) => {
      const label = anchor.dataset.project ?? "project"
      try {
        if (anchor.dataset.projectDownload === "obsidian") {
          await refreshObsidianDownloads(anchor, today, getObsidianStats())
        } else if (anchor.dataset.projectDownload === "npm") {
          await refreshNpmDownloads(anchor, today)
        }
      } catch (error) {
        console.warn(`[project-stats] Could not refresh live download count for ${label}`, error)
      }
    }),
  )
}

document.addEventListener("nav", () => {
  const anchors = document.querySelectorAll("a.home-project-download[data-project-download]")
  if (anchors.length === 0) return

  let timer: number | undefined
  let lastRefresh = 0
  let refreshing = false
  let stopped = false

  const schedule = () => {
    if (stopped) return
    window.clearTimeout(timer)
    timer = window.setTimeout(() => void run(), PROJECT_STATS_REFRESH_INTERVAL_MS)
  }

  const run = async () => {
    if (stopped || refreshing) return
    if (document.visibilityState === "hidden") {
      schedule()
      return
    }

    refreshing = true
    await refreshProjectDownloads()
    refreshing = false
    lastRefresh = Date.now()
    schedule()
  }

  const handleVisibilityChange = () => {
    if (
      document.visibilityState === "visible" &&
      Date.now() - lastRefresh >= PROJECT_STATS_REFRESH_INTERVAL_MS
    ) {
      window.clearTimeout(timer)
      void run()
    }
  }

  document.addEventListener("visibilitychange", handleVisibilityChange)
  window.addCleanup(() => {
    stopped = true
    window.clearTimeout(timer)
    document.removeEventListener("visibilitychange", handleVisibilityChange)
  })

  void run()
})
