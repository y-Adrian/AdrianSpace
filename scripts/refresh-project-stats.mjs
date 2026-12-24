#!/usr/bin/env node

import { readFile, rename, writeFile } from "node:fs/promises"
import path from "node:path"
import { fileURLToPath } from "node:url"

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const HOMEPAGE_FILE = path.join(ROOT, "content", "index.md")
const STATS_FILE = path.join(ROOT, "quartz", "static", "project-stats.json")
const GITHUB_REPOSITORY = /https:\/\/github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)/gu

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
  return Object.fromEntries(
    Object.entries(raw)
      .filter(
        ([, value]) =>
          value !== null &&
          typeof value === "object" &&
          isCount(value.stars) &&
          isCount(value.forks),
      )
      .map(([key, value]) => [key, { stars: value.stars, forks: value.forks }]),
  )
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

  const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN
  const next = {}
  let failed = 0
  for (const repository of repositories) {
    const key = `${repository.owner}/${repository.name}`
    try {
      next[key] = await fetchRepositoryStats(repository, { token })
    } catch (error) {
      failed++
      const message = error instanceof Error ? error.message : String(error)
      console.warn(`[project-stats] Could not refresh ${key}: ${message}`)
      if (previous[key]) next[key] = previous[key]
    }
  }

  const sorted = Object.fromEntries(Object.entries(next).sort(([a], [b]) => a.localeCompare(b)))
  const temporaryFile = `${STATS_FILE}.tmp`
  await writeFile(temporaryFile, `${JSON.stringify(sorted, null, 2)}\n`, "utf8")
  await rename(temporaryFile, STATS_FILE)

  console.log(
    `[project-stats] Wrote ${Object.keys(sorted).length}/${repositories.length} repositories${
      failed ? ` (${failed} failed, kept previous values where available)` : ""
    }`,
  )
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main()
