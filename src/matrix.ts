export const venues = [
  "binance",
  "bybit",
  "okx",
  "bitget",
  "gateio",
  "kucoin",
  "htx",
  "hyperliquid",
  "kraken",
  "coinbase",
] as const
export type Venue = (typeof venues)[number]
export const defaultSymbols = ["BTC/USDT", "ETH/USDT", "SOL/USDT"]
export const hour = 3600000
export function parseSymbols(input: string | string[] = defaultSymbols) {
  const list = Array.isArray(input) ? input : input.split(",")
  const symbols = [...new Set(list.map((s) => s.trim().toUpperCase()))]
  if (!symbols.length || symbols.length > 12 || symbols.some((s) => !/^([A-Z0-9]{1,15})\/USDT$/.test(s)))
    throw Error("Expected 1–12 symbols like BTC/USDT")
  return symbols
}
export interface Quote {
  instrument: string
  /** Decimal funding fraction per native interval. */
  rate: number
  hours: number
  /** Unix milliseconds. */
  next: number
  mark: number
  index: number
  /** Base units per order size unit. */
  contractSize: number
  assetId?: number
}
export type Sources = Partial<Record<Venue, (base: string) => Promise<Quote | "spot-only" | null>>>
export interface Funding extends Quote {
  venue: Venue
  status: "ok"
  bps: number
  apr: number
  basisBps: number
  heat: number
}
export type Cell = Funding | { venue: Venue; status: "spot-only" | "unavailable" | "error" }
export interface Matrix {
  source: "fixture" | "live"
  timestamp: number
  rows: { symbol: string; cells: Cell[]; spreadBps: number | null }[]
}
export function normalize(venue: Venue, q: Quote): Funding {
  if (
    typeof q.instrument !== "string" ||
    !q.instrument ||
    !Number.isFinite(new Date(q.next).getTime()) ||
    ![q.mark, q.index, q.hours, q.next, q.contractSize].every((n) => Number.isFinite(n) && n > 0) ||
    !Number.isFinite(q.rate) ||
    q.hours > 24
  )
    throw Error("Invalid quote")
  const bps = (q.rate * 80000) / q.hours
  const basisBps = (q.mark / q.index - 1) * 10000
  const apr = bps * 10.95
  if (![bps, basisBps, apr].every(Number.isFinite)) throw Error("Invalid metrics")
  // Decimal rates such as 0.0003 can land just below a bucket boundary in binary.
  const a = Number(Math.abs(bps).toPrecision(14))
  return {
    ...q,
    venue,
    status: "ok",
    bps,
    apr,
    basisBps,
    heat: a < 0.1 ? 0 : Math.sign(bps) * (a < 1 ? 1 : a < 3 ? 2 : 3),
  }
}
function row(symbol: string, cells: Cell[]) {
  const rates = cells.flatMap((c) => (c.status === "ok" ? [c.bps] : []))
  return { symbol, cells, spreadBps: rates.length < 2 ? null : Math.max(...rates) - Math.min(...rates) }
}
// Include multi-request adapters and injected readers in the snapshot deadline.
export async function buildMatrix(
  symbols: string[],
  sources: Sources,
  timeoutMs = 17000,
): Promise<Matrix> {
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) throw Error("Invalid snapshot timeout")
  const timestamp = Date.now()
  const rows = await Promise.all(
    parseSymbols(symbols).map(async (symbol) => {
      const cells = await Promise.all(
        venues.map(async (venue): Promise<Cell> => {
          const read = sources[venue]
          if (!read) return { venue, status: "unavailable" }
          let timer: ReturnType<typeof setTimeout> | undefined
          try {
            const deadline = new Promise<never>((_, reject) => {
              timer = setTimeout(() => reject(Error("Quote timeout")), timeoutMs)
            })
            const q = await Promise.race([read(symbol.split("/")[0]), deadline])
            if (!q || q === "spot-only") return { venue, status: q ?? "unavailable" }
            return normalize(venue, q)
          } catch (error) {
            const status = (error as { status?: number } | null)?.status
            return { venue, status: status === 404 ? "unavailable" : "error" }
          } finally {
            clearTimeout(timer)
          }
        }),
      )
      return row(symbol, cells)
    }),
  )
  return { source: "live", timestamp, rows }
}
export function instrument(venue: Venue, base: string) {
  switch (venue) {
    case "kraken":
      return `PF_${base === "BTC" ? "XBT" : base}USD`
    case "coinbase":
      return `${base}_USDC-PERPETUAL`
    case "gateio":
      return `${base}_USDT`
    case "htx":
      return `${base}-USDT`
    case "okx":
      return `${base}-USDT-SWAP`
    case "hyperliquid":
      return base
    case "kucoin":
      return `${base === "BTC" ? "XBT" : base}USDTM`
    default:
      return `${base}USDT`
  }
}
export function fixtureMatrix(symbols = defaultSymbols, timestamp = Date.now()): Matrix {
  const prices: Record<string, number> = { BTC: 68000, ETH: 3400, SOL: 148 }
  const rows = parseSymbols(symbols).map((symbol) => {
    const base = symbol.split("/")[0]
    const seed = Array.from(base).reduce((a, c) => a + c.charCodeAt(0), 0)
    const index = prices[base] ?? 100
    return row(
      symbol,
      venues.map((venue, i) => {
        const hours = ["hyperliquid", "kraken"].includes(venue) ? 1 : 8
        const factor = base === "ETH" ? 0.62 : base === "SOL" ? 1.43 : 1
        const bps =
          factor * [1.15, 0.46, -0.57, 2.13, -1.62, 0.05, 3.21, 1.71, -0.24, 0.82][(i * 3 + seed) % 10]
        return normalize(venue, {
          instrument: instrument(venue, base),
          index,
          mark: +(index * (1 + bps / 5000)).toPrecision(10),
          rate: (bps * hours) / 80000,
          hours,
          next: (Math.floor(timestamp / hour / hours) + 1) * hours * hour,
          contractSize: 1,
        })
      }),
    )
  })
  return { source: "fixture", timestamp, rows }
}
function csv(value: string | number) {
  if (typeof value === "number") return String(value)
  const prefix = /^\s*[+@=-]|^[\t\r\n]/.test(value) ? "'" : ""
  return `"${prefix}${value.replaceAll('"', '""')}"`
}
export function asCsv(matrix: Matrix) {
  return [
    "source,symbol,venue,status,instrument,bps8h,aprPct,mark,index,basisBps,nextMs,spreadBps",
    ...matrix.rows.flatMap((r) =>
      r.cells.map((c) =>
        [
          matrix.source,
          r.symbol,
          c.venue,
          c.status,
          ...(c.status === "ok"
            ? [c.instrument, c.bps, c.apr, c.mark, c.index, c.basisBps, c.next]
            : Array(7).fill("")),
          r.spreadBps ?? "",
        ]
          .map(csv)
          .join(","),
      ),
    ),
  ].join("\r\n")
}
