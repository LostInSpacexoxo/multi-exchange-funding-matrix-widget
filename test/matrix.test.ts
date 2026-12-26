import assert from "node:assert/strict"
import { test } from "node:test"
import { asCsv, buildMatrix, fixtureMatrix, normalize, parseSymbols, venues } from "../src/matrix.js"

const sample = {
  instrument: "SOLUSDT",
  rate: -0.0001,
  hours: 4,
  next: 1900000000000,
  mark: 101,
  index: 100,
  contractSize: 1,
}
test("simple 8h normalization, APR, signed heat and price basis", () => {
  const cell = normalize("binance", sample)
  assert.equal(cell.bps, -2)
  assert.equal(cell.apr, -21.9)
  assert.equal(cell.heat, -2)
  assert.ok(Math.abs(cell.basisBps - 100) < 1e-8)
  for (const hours of [0, -1, NaN, Infinity])
    assert.throws(() => normalize("bybit", { ...sample, hours }))
})
test("unavailable, spot-only and failed calls do not corrupt ranges or leak errors", async () => {
  const m = await buildMatrix(["SOL/USDT", "BTC/USDT"], {
    binance: async () => sample,
    bybit: async (base) => (base === "BTC" ? null : { ...sample, rate: 0.0002 }),
    gateio: async () => {
      throw Error("internal")
    },
    coinbase: async () => "spot-only",
  })
  const [sol, btc] = m.rows
  assert.equal(sol.cells.length, 10)
  assert.equal(sol.spreadBps, 6)
  assert.equal(btc.spreadBps, null)
  assert.equal(sol.cells.find((c) => c.venue === "coinbase")?.status, "spot-only")
  assert.equal(sol.cells.find((c) => c.venue === "gateio")?.status, "error")
  assert.ok(!JSON.stringify(m).includes("internal"))
})
test("strict canonical inputs, labelled deterministic fixtures and safe CSV", () => {
  assert.deepEqual(parseSymbols(" btc/usdt, BTC/USDT"), ["BTC/USDT"])
  for (const bad of ["ETH", "", "=x/USDT", "DOGE/USD", "BTC/USDT,"])
    assert.throws(() => parseSymbols(bad))
  const m = fixtureMatrix(["ETH/USDT"], 0)
  assert.equal(m.source, "fixture")
  assert.equal(m.rows[0].cells.length, venues.length)
  assert.deepEqual(m, fixtureMatrix(["ETH/USDT"], 0))
  m.rows[0].symbol = ' \t=SUM(1,2)"'
  assert.match(asCsv(m), /"' \t=SUM\(1,2\)"""/)
})
test("a hung reader or missing product leaves fast quotes intact", async () => {
  const [row] = (
    await buildMatrix(
      ["SOL/USDT"],
      {
        binance: async () => sample,
        bybit: async () => new Promise(() => {}),
        okx: async () => {
          throw Object.assign(Error(), { status: 404 })
        },
      },
      10,
    )
  ).rows
  assert.deepEqual(
    row.cells.slice(0, 3).map((c) => c.status),
    ["ok", "error", "unavailable"],
  )
  assert.equal(row.spreadBps, null)
})
test("heat thresholds are symmetric and a missing index cannot enter a spread", () => {
  for (const bps of [-3, -1, -0.1, -0.01, 0, 0.01, 0.1, 1, 3]) {
    const heat = normalize("okx", { ...sample, hours: 8, rate: bps / 10000 }).heat
    assert.equal(
      heat,
      Math.abs(bps) < 0.1
        ? 0
        : Math.sign(bps) * (Math.abs(bps) === 0.1 ? 1 : Math.abs(bps) === 1 ? 2 : 3),
    )
  }
  assert.throws(() => normalize("okx", { ...sample, index: 0 }))
})
