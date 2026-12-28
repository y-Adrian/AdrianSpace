#!/usr/bin/env node

import { readFile, rename, writeFile } from "node:fs/promises"
import path from "node:path"
import { fileURLToPath } from "node:url"

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const HOMEPAGE_FILE = path.join(ROOT, "content", "index.md")
const STATS_FILE = path.join(ROOT, "quartz", "static", "project-stats.json")
const GITHUB_REPOSITORY = /https:\/\/github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)/gu
const MARKET_CATALOG_URL = "https://awesome-dsh-plugin.com/plugins.json"
const NPM_REGISTRY_URL = "https://registry.npmjs.org"
const NPM_DOWNLOADS_URL = "https://api.npmjs.org/downloads/range"
const NPMMIRROR_DOWNLOADS_URL = "https://registry.npmmirror.com/downloads/range"
const OBSIDIAN_COMMUNITY_URL = "https://community.obsidian.md/plugins"
const OBSIDIAN_PLUGIN_URL = /https:\/\/community\.obsidian\.md\/plugins\/([A-Za-z0-9_.-]+)/gu
const MAX_DOWNLOAD_RANGE_DAYS = 365

function isCount(value) {
  return typeof value === "number" && Number.isInteger(value) && value >= 0
}

export function extractRepositories(markdown) {
  const repositories = new Map()
  for (const [, owner, rawName] of markdown.matchAll(GITHUB_REPOSITORY)) {
    const name = rawName.replace(/\.git$/iu, "")
    if (!owner || !name) continue
    const key = `${owner}/${name}`
    if (!repositories.has(key)) repositories.set(key, { owner, name })
  }
  return [...repositories.values()]
}

export function extractObsidianPlugins(markdown) {
  const plugins = new Map()
  for (const [, rawId] of markdown.matchAll(OBSIDIAN_PLUGIN_URL)) {
    const pluginId = rawId.replace(/\.+$/u, "").toLowerCase()
    if (pluginId) plugins.set(pluginId, pluginId)
  }
  return [...plugins.values()]
}

export function normalizeStats(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {}
  const normalized = []
  for (const [key, value] of Object.entries(raw)) {
    if (
      value === null ||
      typeof value !== "object" ||
      Array.isArray(value) ||
      !isCount(value.stars) ||
      !isCount(value.forks)
    ) {
      continue
    }
    const stats = { stars: value.stars, forks: value.forks }
    const marketDownloads = normalizeMarketDownloads(value.marketDownloads)
    if (marketDownloads) stats.marketDownloads = marketDownloads
    const obsidianDownloads = normalizeObsidianDownloads(value.obsidianDownloads)
    if (obsidianDownloads) stats.obsidianDownloads = obsidianDownloads
    normalized.push([key, stats])
  }
  return Object.fromEntries(normalized)
}

export function normalizeMarketDownloads(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw) || !isCount(raw.count)) {
    return undefined
  }
  const downloads = { count: raw.count }
  for (const field of ["start", "end", "checkedAt", "npmPackage"]) {
    if (typeof raw[field] === "string" && raw[field].trim()) downloads[field] = raw[field]
  }
  return downloads
}

export function normalizeObsidianDownloads(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw) || !isCount(raw.count)) {
    return undefined
  }
  const downloads = { count: raw.count }
  if (typeof raw.checkedAt === "string" && raw.checkedAt.trim()) {
    downloads.checkedAt = raw.checkedAt
  }
  return downloads
}

export function repositoryKeyFromGitHubUrl(url) {
  if (typeof url !== "string") return undefined
  try {
    const parsed = new URL(url)
    if (parsed.hostname.toLowerCase() !== "github.com") return undefined
    const [owner, rawName] = parsed.pathname.split("/").filter(Boolean)
    const name = rawName?.replace(/\.git$/u, "")
    if (!owner || !name) return undefined
    return `${owner}/${name}`.toLowerCase()
  } catch {
    return undefined
  }
}

export function findMarketEntry(entries, repository) {
  if (!Array.isArray(entries)) return undefined
  const key = `${repository.owner}/${repository.name}`.toLowerCase()
  return entries.find(
    (entry) =>
      entry !== null && typeof entry === "object" && repositoryKeyFromGitHubUrl(entry.url) === key,
  )
}

export function shiftDay(day, offset) {
  const date = new Date(`${day}T00:00:00.000Z`)
  if (Number.isNaN(date.getTime())) throw new Error(`Invalid day: ${day}`)
  date.setUTCDate(date.getUTCDate() + offset)
  return date.toISOString().slice(0, 10)
}

export function downloadDateRanges(start, end) {
  const ranges = []
  let cursor = start
  while (cursor <= end) {
    const chunkEnd = shiftDay(cursor, MAX_DOWNLOAD_RANGE_DAYS - 1)
    const rangeEnd = chunkEnd < end ? chunkEnd : end
    ranges.push([cursor, rangeEnd])
    cursor = shiftDay(rangeEnd, 1)
  }
  return ranges
}

export function sumDailyDownloads(payload, source = "npm downloads API") {
  if (!payload || typeof payload !== "object" || !Array.isArray(payload.downloads)) {
    throw new Error(`${source} returned an unexpected format`)
  }
  let total = 0
  for (const day of payload.downloads) {
    if (!day || typeof day !== "object" || !isCount(day.downloads)) {
      throw new Error(`${source} returned an unexpected format`)
    }
    total += day.downloads
  }
  return total
}

export async function fetchPackageCreatedAt(
  npmPackage,
  { registryUrl = process.env.NPM_REGISTRY_URL ?? NPM_REGISTRY_URL, fetchImpl = fetch } = {},
) {
  const response = await fetchImpl(
    `${registryUrl.replace(/\/$/u, "")}/${encodeURIComponent(npmPackage)}`,
    {
      headers: {
        Accept: "application/json",
        "User-Agent": "adrian-blog-project-stats",
      },
      signal: AbortSignal.timeout(30_000),
    },
  )
  if (!response.ok) throw new Error(`npm registry responded with ${response.status}`)

  const metadata = await response.json()
  const createdAt = metadata?.time?.created
  if (typeof createdAt !== "string" || Number.isNaN(Date.parse(createdAt))) {
    throw new Error("npm registry returned an invalid creation date")
  }
  return new Date(createdAt).toISOString().slice(0, 10)
}

export async function fetchDownloadRange(
  baseUrl,
  npmPackage,
  start,
  end,
  source,
  fetchImpl = fetch,
) {
  let total = 0
  for (const [from, to] of downloadDateRanges(start, end)) {
    const response = await fetchImpl(
      `${baseUrl.replace(/\/$/u, "")}/${from}:${to}/${encodeURIComponent(npmPackage)}`,
      {
        headers: {
          Accept: "application/json",
          "User-Agent": "adrian-blog-project-stats",
        },
        signal: AbortSignal.timeout(30_000),
      },
    )
    if (!response.ok) throw new Error(`${source} responded with ${response.status}`)
    total += sumDailyDownloads(await response.json(), source)
  }
  return total
}

export async function fetchAllTimeDownloads(
  npmPackage,
  {
    fetchImpl = fetch,
    npmRegistryUrl = process.env.NPM_REGISTRY_URL ?? NPM_REGISTRY_URL,
    npmDownloadsUrl = process.env.NPM_DOWNLOADS_URL ?? NPM_DOWNLOADS_URL,
    npmmirrorDownloadsUrl = process.env.NPMMIRROR_DOWNLOADS_URL ?? NPMMIRROR_DOWNLOADS_URL,
    today = new Date().toISOString().slice(0, 10),
  } = {},
) {
  if (typeof npmPackage !== "string" || !npmPackage.trim()) {
    throw new Error("npm package name is missing")
  }
  const packageName = npmPackage.trim()
  const created = await fetchPackageCreatedAt(packageName, {
    registryUrl: npmRegistryUrl,
    fetchImpl,
  })
  const end = shiftDay(today, -1)
  if (end < created) return { count: 0, start: created, end, checkedAt: today }

  const [npmTotal, npmmirrorTotal] = await Promise.all([
    fetchDownloadRange(npmDownloadsUrl, packageName, created, end, "npm downloads API", fetchImpl),
    fetchDownloadRange(
      npmmirrorDownloadsUrl,
      packageName,
      created,
      end,
      "npmmirror downloads API",
      fetchImpl,
    ),
  ])
  return {
    count: npmTotal + npmmirrorTotal,
    start: created,
    end,
    checkedAt: today,
  }
}

export function parseObsidianPluginDownloads(html) {
  if (typeof html !== "string") return undefined
  const match = html.match(
    /<div[^>]*class="[^"]*\btext-muted\b[^"]*"[^>]*>\s*Downloads\s*<\/div>\s*<div[^>]*>\s*([\d,]+)\s*<\/div>/u,
  )
  if (!match) return undefined
  const count = Number(match[1].replaceAll(",", ""))
  return isCount(count) ? count : undefined
}

export async function fetchObsidianPluginDownloads(
  pluginId,
  {
    fetchImpl = fetch,
    communityUrl = process.env.OBSIDIAN_COMMUNITY_URL ?? OBSIDIAN_COMMUNITY_URL,
    today = new Date().toISOString().slice(0, 10),
  } = {},
) {
  const id = typeof pluginId === "string" ? pluginId.trim() : ""
  if (!id) throw new Error("Obsidian plugin id is missing")

  const response = await fetchImpl(
    `${communityUrl.replace(/\/$/u, "")}/${encodeURIComponent(id)}`,
    {
      headers: {
        Accept: "text/html,application/xhtml+xml",
        "User-Agent": "Mozilla/5.0 (compatible; adrian-blog-project-stats)",
      },
      signal: AbortSignal.timeout(30_000),
    },
  )
  if (!response.ok) throw new Error(`Obsidian Community responded with ${response.status}`)

  const count = parseObsidianPluginDownloads(await response.text())
  if (count === undefined) throw new Error("Obsidian Community returned an unexpected format")
  return { count, checkedAt: today }
}

export async function fetchMarketCatalog({ catalogUrl, fetchImpl = fetch } = {}) {
  const response = await fetchImpl(
    catalogUrl ?? process.env.DSH_MARKET_CATALOG_URL ?? MARKET_CATALOG_URL,
    {
      headers: {
        Accept: "application/json",
        "User-Agent": "adrian-blog-project-stats",
      },
      signal: AbortSignal.timeout(45_000),
    },
  )
  if (!response.ok) throw new Error(`dshmarket catalog responded with ${response.status}`)

  const payload = await response.json()
  const entries = Array.isArray(payload) ? payload : payload?.plugins
  if (!Array.isArray(entries)) throw new Error("dshmarket catalog returned an unexpected format")
  return entries
}

export async function fetchRepositoryStats(repository, { token, apiUrl, fetchImpl = fetch } = {}) {
  const owner = encodeURIComponent(repository.owner)
  const name = encodeURIComponent(repository.name)
  const headers = {
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "adrian-blog-project-stats",
  }
  if (token) headers.Authorization = `Bearer ${token}`

  const response = await fetchImpl(
    `${(apiUrl ?? process.env.GITHUB_API_URL ?? "https://api.github.com").replace(/\/$/u, "")}/repos/${owner}/${name}`,
    { headers, signal: AbortSignal.timeout(15_000) },
  )
  if (!response.ok) throw new Error(`GitHub API responded with ${response.status}`)

  const stats = await response.json()
  if (!isCount(stats.stargazers_count) || !isCount(stats.forks_count)) {
    throw new Error("GitHub API returned invalid counts")
  }
  return { stars: stats.stargazers_count, forks: stats.forks_count }
}

async function main() {
  const markdown = await readFile(HOMEPAGE_FILE, "utf8")
  const repositories = extractRepositories(markdown)
  const obsidianPlugins = extractObsidianPlugins(markdown)
  if (repositories.length === 0) {
    console.warn("[project-stats] No GitHub repositories found in content/index.md")
    return
  }

  let previous = {}
  try {
    previous = normalizeStats(JSON.parse(await readFile(STATS_FILE, "utf8")))
  } catch (error) {
    if (!(error instanceof Error) || !("code" in error) || error.code !== "ENOENT") {
      console.warn("[project-stats] Ignoring invalid existing stats file")
    }
  }

  let marketEntries = null
  try {
    marketEntries = await fetchMarketCatalog()
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    console.warn(`[project-stats] Could not load dshmarket catalog for npm packages: ${message}`)
  }

  const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN
  const next = {}
  let failed = 0
  let marketRefreshed = 0
  let obsidianRefreshed = 0
  for (const repository of repositories) {
    const key = `${repository.owner}/${repository.name}`
    let repositoryStats
    try {
      repositoryStats = await fetchRepositoryStats(repository, { token })
    } catch (error) {
      failed++
      const message = error instanceof Error ? error.message : String(error)
      console.warn(`[project-stats] Could not refresh ${key}: ${message}`)
      repositoryStats = previous[key]
    }
    if (!repositoryStats) continue

    const stats = {
      stars: repositoryStats.stars,
      forks: repositoryStats.forks,
    }
    const previousDownloads = previous[key]?.marketDownloads
    if (previousDownloads) {
      stats.marketDownloads = previousDownloads
    }
    const previousObsidianDownloads = previous[key]?.obsidianDownloads
    if (previousObsidianDownloads) {
      stats.obsidianDownloads = previousObsidianDownloads
    }
    if (marketEntries) {
      const entry = findMarketEntry(marketEntries, repository)
      const npmPackage = typeof entry?.npm === "string" ? entry.npm.trim() : ""
      if (npmPackage) {
        try {
          stats.marketDownloads = { ...(await fetchAllTimeDownloads(npmPackage)), npmPackage }
          marketRefreshed++
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error)
          console.warn(
            `[project-stats] Could not refresh all-time downloads for ${key}: ${message}`,
          )
        }
      } else if (previousDownloads) {
        console.warn(
          `[project-stats] No npm package listed for ${key}; kept previous download total`,
        )
      }
    }
    const obsidianPluginId = obsidianPlugins.find(
      (pluginId) => pluginId === repository.name.toLowerCase(),
    )
    if (obsidianPluginId) {
      try {
        stats.obsidianDownloads = await fetchObsidianPluginDownloads(obsidianPluginId)
        obsidianRefreshed++
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        console.warn(
          `[project-stats] Could not refresh Obsidian Community downloads for ${key}: ${message}`,
        )
      }
    }
    next[key] = stats
  }

  const sorted = Object.fromEntries(Object.entries(next).sort(([a], [b]) => a.localeCompare(b)))
  const temporaryFile = `${STATS_FILE}.tmp`
  await writeFile(temporaryFile, `${JSON.stringify(sorted, null, 2)}\n`, "utf8")
  await rename(temporaryFile, STATS_FILE)

  console.log(
    `[project-stats] Wrote ${Object.keys(sorted).length}/${repositories.length} repositories${
      failed ? ` (${failed} failed, kept previous values where available)` : ""
    }${marketRefreshed ? ` (${marketRefreshed} all-time download counts refreshed)` : ""}${
      obsidianRefreshed
        ? ` (${obsidianRefreshed} Obsidian Community download counts refreshed)`
        : ""
    }`,
  )
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main()
