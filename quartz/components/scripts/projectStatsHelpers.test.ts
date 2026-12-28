import test from "node:test"
import assert from "node:assert/strict"
import {
  PROJECT_STATS_REFRESH_INTERVAL_MS,
  downloadDateRanges,
  obsidianDownloadsFromStats,
  shiftUtcDay,
  sumDailyDownloads,
  utcDay,
} from "./projectStatsHelpers"

test("project download stats refresh every ten minutes", () => {
  assert.equal(PROJECT_STATS_REFRESH_INTERVAL_MS, 10 * 60 * 1000)
})

test("UTC day helpers handle month and year boundaries", () => {
  assert.equal(utcDay(new Date("2026-12-28T16:39:00+08:00")), "2026-12-28")
  assert.equal(shiftUtcDay("2026-12-28", -1), "2026-12-27")
  assert.equal(shiftUtcDay("2027-01-01", -1), "2026-12-31")
})

test("download date ranges chunk long spans into at most one year", () => {
  assert.deepEqual(downloadDateRanges("2026-12-12", "2026-12-15"), [["2026-12-12", "2026-12-15"]])
  assert.deepEqual(downloadDateRanges("2024-01-01", "2026-12-31"), [
    ["2024-01-01", "2024-12-30"],
    ["2024-12-31", "2025-12-30"],
    ["2025-12-31", "2026-12-30"],
    ["2026-12-31", "2026-12-31"],
  ])
  assert.deepEqual(downloadDateRanges("2026-12-15", "2026-12-12"), [])
})

test("sumDailyDownloads adds npm-style daily payloads and rejects invalid data", () => {
  assert.equal(
    sumDailyDownloads(
      { downloads: [{ day: "2026-12-26", downloads: 19 }, { downloads: 2759 }] },
      "npm",
    ),
    2778,
  )
  assert.equal(sumDailyDownloads({ downloads: [] }, "x"), 0)
  assert.throws(() => sumDailyDownloads({ downloads: [{ downloads: -1 }] }, "x"), /unexpected/)
})

test("obsidianDownloadsFromStats reads only a valid count for the requested plugin", () => {
  const payload = { "foldable-content": { downloads: 87, updated: 1 }, broken: { downloads: "80" } }
  assert.equal(obsidianDownloadsFromStats(payload, "foldable-content"), 87)
  assert.equal(obsidianDownloadsFromStats(payload, "missing"), undefined)
  assert.equal(obsidianDownloadsFromStats(payload, "broken"), undefined)
  assert.equal(obsidianDownloadsFromStats(null, "foldable-content"), undefined)
})
