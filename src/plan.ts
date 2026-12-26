import { type Funding, type Matrix, parseSymbols, type Venue, venues } from "./matrix.js"

export const caps = Object.freeze({ order: 100, session: 150, daily: 300, open: 4 })
export const notice =
  "Hyperliquid: SDK attempts SIEBLY referral and may request builder approval. Approved orders include a 0.1% builder fee."
export interface Pair {
  symbol: string
  long: Venue
  short: Venue
  /** Matched quantity of the base coin. */
  size: number
  buyLimit?: number
  sellLimit?: number
}
export interface Leg {
  venue: Venue
  instrument: string
  assetId?: number
  side: "buy" | "sell"
  price: number
  quantity: number
  notional: number
}
export function checkPair(pair: Pair) {
  if (!venues.includes(pair.long) || !venues.includes(pair.short) || pair.long === pair.short)
    throw Error("Choose two different venues")
  if (!Number.isFinite(pair.size) || pair.size <= 0) throw Error("Expected positive base size")
  return parseSymbols([pair.symbol])[0]
}
export function planCarry(matrix: Matrix, pair: Pair) {
  const symbol = checkPair(pair)
  const row = matrix.rows.find((r) => r.symbol === symbol)
  function funding(venue: Venue): Funding {
    const c = row?.cells.find((c) => c.venue === venue)
    if (c?.status !== "ok") throw Error("Missing perpetual quote")
    return c
  }
  const long = funding(pair.long),
    short = funding(pair.short)
  function leg(c: Funding, side: Leg["side"], price = c.mark): Leg {
    if (!(price > 0) || !Number.isFinite(price) || Math.abs(price / c.mark - 1) > 0.02)
      throw Error("Limit must be within 2% of mark")
    const notional = Math.max(price, c.mark) * pair.size
    if (!Number.isFinite(notional) || notional <= 0 || notional > caps.order)
      throw Error("Order cap exceeded")
    let quantity = pair.size / c.contractSize
    if (["gateio", "kucoin", "htx"].includes(c.venue)) {
      if (Math.abs(Math.round(quantity) - quantity) > 1e-10)
        throw Error("Choose a whole number of contracts")
      quantity = Math.round(quantity)
    }
    if (!(quantity > 0) || !Number.isFinite(quantity) || quantity > Number.MAX_SAFE_INTEGER)
      throw Error("Invalid quantity")
    return {
      venue: c.venue,
      instrument: c.instrument,
      assetId: c.assetId,
      side,
      price,
      quantity,
      notional,
    }
  }
  const legs = [leg(long, "buy", pair.buyLimit), leg(short, "sell", pair.sellLimit)]
  const total = legs[0].notional + legs[1].notional
  if (total > caps.session) throw Error("Session cap exceeded")
  return {
    mode: "dry-run" as const,
    source: matrix.source,
    symbol,
    size: pair.size,
    spreadBps: short.bps - long.bps,
    total,
    legs,
  }
}
