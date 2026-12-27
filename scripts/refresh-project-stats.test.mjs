import assert from "node:assert/strict"
import test from "node:test"
import {
  downloadDateRanges,
  extractRepositories,
  fetchAllTimeDownloads,
  fetchMarketCatalog,
  fetchRepositoryStats,
  findMarketEntry,
  normalizeStats,
  shiftDay,
  sumDailyDownloads,
} from "./refresh-project-stats.mjs"

test("extractRepositories finds unique GitHub repositories", () => {
  const markdown = [
    "[forknote](https://github.com/y-Adrian/forknote)",
    "[forknote again](https://github.com/y-Adrian/forknote)",
    "[pocket](https://github.com/y-Adrian/pocket.git)",
    "[profile](https://github.com/y-Adrian)",
    "[elsewhere](https://example.com/y-Adrian/other)",
  ].join("\n")

  assert.deepEqual(extractRepositories(markdown), [
    { owner: "y-Adrian", name: "forknote" },
    { owner: "y-Adrian", name: "pocket" },
  ])
})

test("normalizeStats drops malformed values", () => {
  assert.deepEqual(
    normalizeStats({
      "a/b": { stars: 2, forks: 0 },
      "c/d": { stars: "1", forks: 0 },
      "e/f": null,
      "g/h": {
        stars: 4,
        forks: 1,
        marketDownloads: {
          count: 1019,
          start: "2026-12-12",
          end: "2026-12-26",
          checkedAt: "2026-12-27",
        },
      },
      "i/j": { stars: 1, forks: 0, marketDownloads: { count: "1k" } },
    }),
    {
      "a/b": { stars: 2, forks: 0 },
      "g/h": {
        stars: 4,
        forks: 1,
        marketDownloads: {
          count: 1019,
          start: "2026-12-12",
          end: "2026-12-26",
          checkedAt: "2026-12-27",
        },
      },
      "i/j": { stars: 1, forks: 0 },
    },
  )
})

test("fetchRepositoryStats reads counts from the GitHub API response", async () => {
  let requestUrl
  const stats = await fetchRepositoryStats(
    { owner: "y-Adrian", name: "forknote" },
    {
      token: "test-token",
      apiUrl: "https://api.example.test",
      fetchImpl: async (url, options) => {
        requestUrl = url
        assert.equal(options.headers.Authorization, "Bearer test-token")
        return {
          ok: true,
          json: async () => ({ stargazers_count: 12, forks_count: 3 }),
        }
      },
    },
  )

  assert.equal(requestUrl, "https://api.example.test/repos/y-Adrian/forknote")
  assert.deepEqual(stats, { stars: 12, forks: 3 })
})

test("finds the matching dshmarket entry by repository URL, not by plugin name", () => {
  const entries = [
    {
      name: "dsh-radar",
      owner: "pengGgxp",
      url: "https://github.com/pengGgxp/dsh-radar",
      downloads: 5,
    },
    {
      name: "dsh-radar",
      owner: "y-Adrian",
      url: "https://github.com/y-Adrian/dsh-radar/",
      npm: "dsh-radar-board",
    },
    {
      url: "https://example.com/y-Adrian/dsh-radar",
      downloads: 9999,
    },
  ]

  const entry = findMarketEntry(entries, {
    owner: "y-Adrian",
    name: "dsh-radar",
  })
  assert.equal(entry?.owner, "y-Adrian")
  assert.equal(entry?.npm, "dsh-radar-board")
})

test("fetchMarketCatalog reads the dshmarket plugins list from the public catalog", async () => {
  const entries = await fetchMarketCatalog({
    catalogUrl: "https://catalog.example.test/plugins.json",
    fetchImpl: async (url, options) => {
      assert.equal(url, "https://catalog.example.test/plugins.json")
      assert.equal(options.headers.Authorization, undefined)
      return {
        ok: true,
        json: async () => ({
          plugins: [{ url: "https://github.com/y-Adrian/dsh-radar" }],
        }),
      }
    },
  })

  assert.equal(entries.length, 1)
  assert.equal(entries[0].url, "https://github.com/y-Adrian/dsh-radar")

  await assert.rejects(
    fetchMarketCatalog({
      fetchImpl: async () => ({ ok: false, status: 503 }),
    }),
    /dshmarket catalog responded with 503/,
  )
})

test("downloadDateRanges splits a package lifetime into ranges of at most 365 days", () => {
  assert.equal(shiftDay("2026-12-31", 1), "2027-01-01")
  assert.deepEqual(downloadDateRanges("2025-01-01", "2027-01-09"), [
    ["2025-01-01", "2025-12-31"],
    ["2026-01-01", "2026-12-31"],
    ["2027-01-01", "2027-01-09"],
  ])
  assert.deepEqual(downloadDateRanges("2026-12-12", "2026-12-12"), [["2026-12-12", "2026-12-12"]])
  assert.deepEqual(downloadDateRanges("2026-12-13", "2026-12-12"), [])
})

test("sumDailyDownloads adds daily counts and rejects malformed payloads", () => {
  assert.equal(
    sumDailyDownloads({
      downloads: [
        { day: "2026-12-12", downloads: 610 },
        { day: "2026-12-13", downloads: 344 },
      ],
    }),
    954,
  )
  assert.throws(() => sumDailyDownloads({}), /unexpected format/)
  assert.throws(
    () => sumDailyDownloads({ downloads: [{ day: "2026-12-12" }] }),
    /unexpected format/,
  )
})

test("fetchAllTimeDownloads sums npm and npmmirror from first publish through yesterday", async () => {
  const requests = []
  const fetchImpl = async (url) => {
    requests.push(url)
    if (url === "https://registry.example.test/dsh-radar-board") {
      return {
        ok: true,
        json: async () => ({ time: { created: "2026-12-12T11:38:14.965Z" } }),
      }
    }
    if (url === "https://npm-downloads.example.test/2026-12-12:2026-12-26/dsh-radar-board") {
      return {
        ok: true,
        json: async () => ({
          downloads: [
            { day: "2026-12-12", downloads: 610 },
            { day: "2026-12-26", downloads: 344 },
          ],
        }),
      }
    }
    if (url === "https://mirror-downloads.example.test/2026-12-12:2026-12-26/dsh-radar-board") {
      return {
        ok: true,
        json: async () => ({
          downloads: [
            { day: "2026-12-12", downloads: 17 },
            { day: "2026-12-26", downloads: 48 },
          ],
        }),
      }
    }
    throw new Error(`unexpected request: ${url}`)
  }

  const stats = await fetchAllTimeDownloads("dsh-radar-board", {
    fetchImpl,
    npmRegistryUrl: "https://registry.example.test",
    npmDownloadsUrl: "https://npm-downloads.example.test",
    npmmirrorDownloadsUrl: "https://mirror-downloads.example.test",
    today: "2026-12-27",
  })

  assert.deepEqual(stats, {
    count: 1019,
    start: "2026-12-12",
    end: "2026-12-26",
    checkedAt: "2026-12-27",
  })
  assert.equal(requests.length, 3)
})
