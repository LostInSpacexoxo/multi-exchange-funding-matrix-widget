import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { mkdtemp, readFile, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import nock from "nock"

test("ESM trading API preflights both legs, persists SDK IDs, and cancels only by local reference", async (t) => {
  nock.disableNetConnect()
  const home = await mkdtemp(join(tmpdir(), "matrix-e2e-"))
  const env = { ...process.env }
  process.env.HOME = home
  process.env.USERPROFILE = home
  t.after(async () => {
    for (const field of [
      "HOME",
      "USERPROFILE",
      "BINANCE_API_KEY",
      "BINANCE_API_SECRET",
      "BYBIT_API_KEY",
      "BYBIT_API_SECRET",
    ]) {
      const prior = env[field]
      if (prior === undefined) delete process.env[field]
      else process.env[field] = prior
    }
    nock.cleanAll()
    nock.enableNetConnect()
    await rm(home, { recursive: true, force: true })
  })
  const { carry, cancel } = await import("../src/carry.js")
  const { directory } = await import("../src/journal.js")
  assert.equal(directory, join(home, ".funding-matrix"))
  const pair = {
    symbol: "SOL/USDT",
    long: "binance" as const,
    short: "bybit" as const,
    size: 0.1,
    buyLimit: 100,
    sellLimit: 101,
  }
  delete process.env.BYBIT_API_SECRET
  for (const field of ["BINANCE_API_KEY", "BINANCE_API_SECRET", "BYBIT_API_KEY"])
    process.env[field] = randomUUID()
  await assert.rejects(carry(pair, { live: true }), /BYBIT_API_SECRET/)
  process.env.BYBIT_API_SECRET = randomUUID()
  const quote = { nextFundingTime: Date.now() + 3600000, markPrice: "100", indexPrice: "100" }
  const publicRequests = nock(/.*/)
    .persist()
    .get(/.*/)
    .reply((uri) => {
      switch (uri.split("?")[0]) {
        case "/fapi/v1/premiumIndex":
          return [200, { ...quote, lastFundingRate: "-0.0001" }]
        case "/fapi/v1/fundingInfo":
          return [200, []]
        case "/v5/market/tickers":
          return [
            200,
            { result: { list: [{ ...quote, fundingRate: "0.0002", fundingIntervalHour: "8" }] } },
          ]
        default:
          return [404, {}]
      }
    })
  const outbound: string[] = []
  const trades = nock(/.*/)
    .persist()
    .post(/.*/)
    .reply((uri, raw) => {
      const url = new URL(uri, "https://localhost")
      const b = JSON.parse(JSON.stringify(raw))
      switch (url.pathname) {
        case "/fapi/v1/order":
          outbound.push(`${url.searchParams.get("side")} ${url.searchParams.get("quantity")}`)
          return [200, { orderId: 491 }]
        case "/v5/order/create":
          outbound.push(`${b.side} ${b.qty}`)
          return [200, { retCode: 0, result: { orderId: "492" } }]
        case "/v5/order/cancel":
          outbound.push(`cancel ${b.orderId}`)
          return [200, { retCode: 0, result: { orderId: b.orderId } }]
        default:
          return [404, {}]
      }
    })
  const preview = await carry(pair)
  assert.equal(preview.mode, "dry-run")
  assert.deepEqual(outbound, [])
  assert.equal(preview.spreadBps, 3)
  const result = await carry(pair, { live: true })
  assert.ok(result.mode === "live")
  assert.deepEqual(outbound, ["BUY 0.1", "Sell 0.1"])
  assert.deepEqual(
    result.orders.map((o) => o.id),
    ["491", "492"],
  )
  const journal = await readFile(join(directory, "orders.json"), "utf8")
  for (const field of ["BINANCE_API_KEY", "BINANCE_API_SECRET", "BYBIT_API_KEY", "BYBIT_API_SECRET"])
    assert.ok(!journal.includes(String(process.env[field])))
  await assert.rejects(cancel("492", { live: true }), /owned/)
  await cancel(result.orders[1].ref)
  assert.equal(outbound.length, 2)
  await cancel(result.orders[1].ref, { live: true })
  assert.deepEqual(outbound, ["BUY 0.1", "Sell 0.1", "cancel 492"])
  assert.ok(publicRequests.isDone() && trades.isDone())
})
