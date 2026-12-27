import assert from "node:assert/strict"
import test from "node:test"
import {
  extractRepositories,
  fetchMarketCatalog,
  fetchRepositoryStats,
  findMarketEntry,
  marketDownloadsFromEntry,
  normalizeStats,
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
          count: 1000,
          start: "2026-11-27",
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
          count: 1000,
          start: "2026-11-27",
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
      downloads: 1000,
      downloadsStart: "2026-11-27",
      downloadsEnd: "2026-12-26",
      downloadsCheckedAt: "2026-12-27",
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
  assert.deepEqual(marketDownloadsFromEntry(entry), {
    count: 1000,
    start: "2026-11-27",
    end: "2026-12-26",
    checkedAt: "2026-12-27",
  })
  assert.equal(marketDownloadsFromEntry({ name: "dsh-radar", downloads: null }), undefined)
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
