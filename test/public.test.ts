import assert from "node:assert/strict"
import { test } from "node:test"
import nock from "nock"
import { fetchMatrix } from "../src/public.js"

test("all ten SDKs parse unsigned public responses and preserve interval and multiplier units", async (t) => {
  nock.disableNetConnect()
  t.after(() => {
    nock.cleanAll()
    nock.enableNetConnect()
  })
  const next = Date.now() + 3600000
  const q = { indexPrice: "100", markPrice: "101", fundingRate: "0.0001", nextFundingTime: next }
  const okx = (data: object) => ({ code: "0", msg: "", data: [data] })
  const htx = (data: unknown) => ({ status: "ok", data })
  const routes: Record<string, object> = {
    "/fapi/v1/premiumIndex": { ...q, lastFundingRate: q.fundingRate },
    "/fapi/v1/fundingInfo": [{ symbol: "BTCUSDT", fundingIntervalHours: 4 }],
    "/v5/market/tickers": { retCode: 0, result: { list: [{ ...q, fundingIntervalHour: "8" }] } },
    "/api/v5/public/funding-rate": okx({ ...q, fundingTime: next, nextFundingTime: next + 28800000 }),
    "/api/v5/public/mark-price": okx({ markPx: 101 }),
    "/api/v5/public/instruments": okx({ ctValCcy: "BTC", ctVal: 0.01 }),
    "/api/v5/market/index-tickers": okx({ idxPx: 100 }),
    "/api/v2/mix/market/current-fund-rate": {
      code: "00000",
      data: [{ ...q, fundingRateInterval: 8, nextUpdate: next }],
    },
    "/api/v2/mix/market/symbol-price": { code: "00000", data: [q] },
    "/api/v4/futures/usdt/contracts/BTC_USDT": {
      index_price: 100,
      mark_price: 101,
      funding_rate: q.fundingRate,
      funding_interval: 28800,
      funding_next_apply: next / 1000,
      quanto_multiplier: 0.001,
    },
    "/api/v1/contracts/XBTUSDTM": { code: "200000", data: { ...q, multiplier: 0.001 } },
    "/api/v1/funding-rate/XBTUSDTM/current": {
      code: "200000",
      data: { value: q.fundingRate, granularity: 28800000, fundingTime: next },
    },
    "/linear-swap-api/v1/swap_funding_rate": htx({
      funding_rate: q.fundingRate,
      funding_time: next,
      next_funding_time: next + 28800000,
    }),
    "/index/market/history/linear_swap_mark_price_kline": htx([{ close: 101 }]),
    "/linear-swap-api/v1/swap_index": htx([{ index_price: 100 }]),
    "/linear-swap-api/v1/swap_contract_info": htx([{ contract_size: 0.01 }]),
    "/info": [{ universe: [{ name: "BTC" }] }, [{ funding: q.fundingRate, oraclePx: 100, markPx: 101 }]],
    "/derivatives/api/v3/tickers": {
      result: "success",
      tickers: [{ ...q, symbol: "PF_XBTUSD", relativeFundingRate: 0.0001 }],
    },
    "/api/v2": {
      jsonrpc: "2.0",
      id: 1,
      result: { mark_price: 101, index_price: 100, funding_8h: 0.0001 },
    },
  }
  const missed: string[] = []
  for (const method of ["GET", "POST"])
    nock(/.*/)
      .persist()
      .intercept(/.*/, method)
      .reply(function (uri) {
        const path = uri.split("?")[0]
        if (!routes[path] || this.req.headers.authorization) missed.push(path)
        return [200, routes[path] ?? {}]
      })
  const [row] = (await fetchMatrix(["BTC/USDT"])).rows
  assert.deepEqual(missed, [])
  assert.deepEqual(
    row.cells.map((c) => (c.status === "ok" ? c.bps : c.venue)),
    [2, 1, 1, 1, 1, 1, 1, 8, 8, 1],
  )
  for (const c of row.cells)
    if (c.status === "ok") {
      assert.equal(c.mark, 101)
      assert.equal(c.index, 100)
      assert.ok(c.next > Date.now())
      if (c.venue === "gateio") assert.equal(c.contractSize, 0.001)
    }
})
