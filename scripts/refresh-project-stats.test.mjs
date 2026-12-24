import assert from "node:assert/strict"
import test from "node:test"
import {
  extractRepositories,
  fetchRepositoryStats,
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
    }),
    { "a/b": { stars: 2, forks: 0 } },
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
