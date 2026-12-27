#!/usr/bin/env node

import { readFile, rename, writeFile } from "node:fs/promises"
import path from "node:path"
import { fileURLToPath } from "node:url"

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const HOMEPAGE_FILE = path.join(ROOT, "content", "index.md")
const STATS_FILE = path.join(ROOT, "quartz", "static", "project-stats.json")
const GITHUB_REPOSITORY = /https:\/\/github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)/gu
const MARKET_CATALOG_URL = "https://awesome-dsh-plugin.com/plugins.json"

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
    normalized.push([key, stats])
  }
  return Object.fromEntries(normalized)
}

export function normalizeMarketDownloads(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw) || !isCount(raw.count)) {
    return undefined
  }
  const downloads = { count: raw.count }
  for (const field of ["start", "end", "checkedAt"]) {
    if (typeof raw[field] === "string" && raw[field].trim()) downloads[field] = raw[field]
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

export function marketDownloadsFromEntry(entry) {
  if (!entry || typeof entry !== "object" || !isCount(entry.downloads)) return undefined
  const downloads = { count: entry.downloads }
  for (const [field, source] of [
    ["start", "downloadsStart"],
    ["end", "downloadsEnd"],
    ["checkedAt", "downloadsCheckedAt"],
  ]) {
    if (typeof entry[source] === "string" && entry[source].trim()) downloads[field] = entry[source]
  }
  return downloads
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
    console.warn(`[project-stats] Could not refresh dshmarket downloads: ${message}`)
  }

  const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN
  const next = {}
  let failed = 0
  let marketRefreshed = 0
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
    if (repositoryStats.marketDownloads) {
      stats.marketDownloads = repositoryStats.marketDownloads
    }
    if (marketEntries) {
      const downloads = marketDownloadsFromEntry(findMarketEntry(marketEntries, repository))
      if (downloads) {
        stats.marketDownloads = downloads
        marketRefreshed++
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
    }${marketRefreshed ? ` (${marketRefreshed} dshmarket download counts refreshed)` : ""}`,
  )
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main()
