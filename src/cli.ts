#!/usr/bin/env node
import { parseArgs } from "node:util"
import { cancel, carry } from "./carry.js"
import { asCsv, fixtureMatrix, parseSymbols, venues } from "./matrix.js"
import { notice } from "./plan.js"
import { fetchMatrix } from "./public.js"
import { createMatrixServer } from "./server.js"

const help = `multi-exchange-funding-matrix-widget 0.1.0

  matrix [--symbols BTC/USDT,ETH/USDT,SOL/USDT] [--fixture] [--json | --csv]
  serve [--port 8787] [--symbols BTC/USDT,ETH/USDT,SOL/USDT] [--fixture]
  plan-carry --symbol SOL/USDT --long binance --short bybit --size 0.1
             [--fixture] [--buy-limit PRICE --sell-limit PRICE] [--live]
  cancel --ref JOURNAL_REF [--live]

Size is in base coins. Orders and cancellations default to dry-run.
Live pairs require both limits and credentials for both venues.
${notice}
Venues: ${venues.join(", ")}`
const flag = { type: "boolean" } as const
const arg = { type: "string" } as const
const market = { symbols: arg, fixture: flag }
function print(data: unknown) {
  console.log(JSON.stringify(data, null, 2))
}
function venue(value?: string) {
  const v = venues.find((v) => v === value)
  if (!v) throw Error("Choose a listed venue")
  return v
}
async function run() {
  const [command, ...args] = process.argv.slice(2)
  if (!command || command === "--help" || command === "-h" || args.includes("--help"))
    return console.log(help)
  switch (command) {
    case "matrix": {
      const { values: v } = parseArgs({ args, options: { ...market, json: flag, csv: flag } })
      const symbols = parseSymbols(v.symbols)
      if (v.csv && v.json) throw Error("Choose JSON or CSV")
      const m = v.fixture ? fixtureMatrix(symbols) : await fetchMatrix(symbols)
      if (v.json) return print(m)
      if (v.csv) return console.log(asCsv(m))
      console.log(`${m.source.toUpperCase()} · funding (bps/8h) · annualized APR`)
      for (const r of m.rows) {
        console.log(`${r.symbol}  spread ${r.spreadBps?.toFixed(2) ?? "—"} bps`)
        for (const c of r.cells)
          console.log(
            c.venue.padEnd(13),
            c.status === "ok"
              ? `${c.bps.toFixed(2).padStart(6)}  ${c.apr.toFixed(2).padStart(7)}%`
              : c.status,
          )
      }
      return
    }
    case "serve": {
      const { values: v } = parseArgs({ args, options: { ...market, port: arg } })
      const port = Number(v.port ?? 8787)
      if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error("Invalid port")
      const server = createMatrixServer({ symbols: parseSymbols(v.symbols), fixture: v.fixture })
      server.on("error", () => {
        console.error("Cannot start loopback server")
        process.exitCode = 1
      })
      server.listen(port, "127.0.0.1", () =>
        console.log(`Funding matrix (${v.fixture ? "fixture" : "live"}) http://127.0.0.1:${port}/`),
      )
      return
    }
    case "plan-carry": {
      const { values: v } = parseArgs({
        args,
        options: {
          symbol: arg,
          long: arg,
          short: arg,
          size: arg,
          "buy-limit": arg,
          "sell-limit": arg,
          live: flag,
          fixture: flag,
        },
      })
      print(
        await carry(
          {
            symbol: v.symbol ?? "",
            long: venue(v.long),
            short: venue(v.short),
            size: Number(v.size),
            buyLimit: v["buy-limit"] === undefined ? undefined : Number(v["buy-limit"]),
            sellLimit: v["sell-limit"] === undefined ? undefined : Number(v["sell-limit"]),
          },
          { live: v.live, fixture: v.fixture },
        ),
      )
      return
    }
    case "cancel": {
      const { values: v } = parseArgs({ args, options: { ref: arg, live: flag } })
      if (!v.ref) throw Error("Missing journal reference")
      print(await cancel(v.ref, { live: v.live }))
      return
    }
    default:
      throw Error("Unknown command")
  }
}
run().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : ""
  // Never dump request objects, credential values or raw CLI input.
  const safe =
    /^(Missing |Invalid |Expected |Choose |Order |Session |Daily |Open order |Reconcile |Journal |Live requires|No matching|Submission |Cancellation |Limit must|Expired |Unknown command)/
  console.error(
    safe.test(message) && !message.includes("\n")
      ? message
      : "Command failed. Check --help and the local journal.",
  )
  process.exitCode = 1
})
