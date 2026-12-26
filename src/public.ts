import { buildMatrix, defaultSymbols, hour, instrument, type Sources } from "./matrix.js"
import {
  Binance,
  Bitget,
  Bybit,
  Coinbase,
  Gate,
  Htx,
  Hyperliquid,
  Kraken,
  Kucoin,
  network,
  Okx,
} from "./sdk.js"

function number(value: unknown) {
  if (typeof value === "number" || (typeof value === "string" && value.trim())) return Number(value)
  return NaN
}
function boundary(hours: number) {
  const interval = hours * hour
  return (Math.floor(Date.now() / interval) + 1) * interval
}
// Share only within a snapshot, including concurrent readers.
function once<T>(load: () => Promise<T>) {
  let result: Promise<T> | undefined
  return () => (result ??= load())
}
export function publicSources(): Required<Sources> {
  const binance = new Binance({}, network)
  const fundingInfo = once(() => binance.getFundingRates())
  const hyper = once(() => new Hyperliquid({}, network).getPerpAssetContexts())
  const kraken = once(async () => (await new Kraken({}, network).getTickers()).tickers)
  const bybit = new Bybit({}, network)
  const okx = new Okx({}, network)
  const bitget = new Bitget({}, network)
  const kucoin = new Kucoin({}, network)
  const coinbase = new Coinbase({}, network)
  const gate = new Gate({}, network)
  const htx = new Htx({}, network)
  return {
    async binance(base) {
      const symbol = instrument("binance", base)
      const [p, info] = await Promise.all([binance.getMarkPrice({ symbol }), fundingInfo()])
      const hours = info.find((f) => f.symbol === symbol)?.fundingIntervalHours ?? 8
      return {
        instrument: symbol,
        rate: number(p.lastFundingRate),
        hours: number(hours),
        next: number(p.nextFundingTime),
        mark: number(p.markPrice),
        index: number(p.indexPrice),
        contractSize: 1,
      }
    },
    async bybit(base) {
      const symbol = instrument("bybit", base)
      const [t] = (await bybit.getTickers({ category: "linear", symbol })).result.list
      if (!t) return null
      const hours = t.fundingIntervalHour
        ? number(t.fundingIntervalHour)
        : number(
            (await bybit.getInstrumentsInfo({ category: "linear", symbol })).result.list[0]
              .fundingInterval,
          ) / 60
      return {
        instrument: symbol,
        rate: number(t.fundingRate),
        hours,
        next: number(t.nextFundingTime),
        mark: number(t.markPrice),
        index: number(t.indexPrice),
        contractSize: 1,
      }
    },
    async okx(base) {
      const instId = instrument("okx", base)
      const params = { instId, instType: "SWAP" as const }
      const [[f], [p], [i], [spec]] = await Promise.all([
        okx.getFundingRate({ instId }),
        okx.getMarkPrice(params),
        okx.getIndexTickers({ instId: base + "-USDT" }),
        okx.getInstruments(params),
      ])
      if (!f || !spec || spec.ctValCcy !== base) return null
      const next = number(f.fundingTime)
      return {
        instrument: instId,
        rate: number(f.fundingRate),
        hours: (number(f.nextFundingTime) - next) / hour,
        next,
        mark: number(p.markPx),
        index: number(i.idxPx),
        contractSize: number(spec.ctVal),
      }
    },
    async bitget(base) {
      const symbol = instrument("bitget", base)
      const params = { symbol, productType: "USDT-FUTURES" as const }
      const [funding, prices] = await Promise.all([
        bitget.getFuturesCurrentFundingRate(params),
        bitget.getFuturesSymbolPrice(params),
      ])
      const [f] = funding.data,
        [p] = prices.data
      if (!f || !p) return null
      return {
        instrument: symbol,
        rate: number(f.fundingRate),
        hours: number(f.fundingRateInterval),
        next: number(f.nextUpdate),
        mark: number(p.markPrice),
        index: number(p.indexPrice),
        contractSize: 1,
      }
    },
    async gateio(base) {
      const contract = instrument("gateio", base)
      const q = await gate.getFuturesContract({ settle: "usdt", contract })
      if (q.in_delisting) return null
      return {
        instrument: contract,
        rate: number(q.funding_rate),
        hours: number(q.funding_interval) / 3600,
        next: number(q.funding_next_apply) * 1000,
        mark: number(q.mark_price),
        index: number(q.index_price),
        contractSize: number(q.quanto_multiplier),
      }
    },
    async kucoin(base) {
      const symbol = instrument("kucoin", base)
      const [{ data: q }, { data: f }] = await Promise.all([
        kucoin.getSymbol({ symbol }),
        kucoin.getFundingRate({ symbol }),
      ])
      return {
        instrument: symbol,
        rate: number(f.value),
        hours: number(f.granularity) / hour,
        next: number(f.fundingTime),
        mark: number(q.markPrice),
        index: number(q.indexPrice),
        contractSize: number(q.multiplier),
      }
    },
    async htx(base) {
      const contract_code = instrument("htx", base)
      const params = { contract_code }
      const [
        { data: f },
        {
          data: [mark],
        },
        {
          data: [index],
        },
        {
          data: [contract],
        },
      ] = await Promise.all([
        htx.getLinearSwapFundingRate(params),
        htx.getLinearSwapMarkKlines({ ...params, period: "1min", size: 1 }),
        htx.getLinearSwapIndexPrice(params),
        htx.getLinearSwapContractInfo(params),
      ])
      if (!contract || !f) return null
      const next = number(f.funding_time)
      const hours = f.next_funding_time
        ? (number(f.next_funding_time) - next) / hour
        : (next -
            number(
              (await htx.getLinearSwapHistoricalFundingRate({ ...params, page_size: 1 })).data.data[0]
                .funding_time,
            )) /
          hour
      return {
        instrument: contract_code,
        rate: number(f.funding_rate),
        hours,
        next,
        mark: number(mark.close),
        index: number(index.index_price),
        contractSize: number(contract.contract_size),
      }
    },
    async hyperliquid(base) {
      const [meta, contexts] = await hyper()
      const assetId = meta.universe.findIndex((a) => a.name === base && !a.isDelisted)
      if (assetId < 0) return null
      const q = contexts[assetId]
      return {
        instrument: base,
        assetId,
        rate: number(q.funding),
        hours: 1,
        next: boundary(1),
        mark: number(q.markPx),
        index: number(q.oraclePx),
        contractSize: 1,
      }
    },
    async kraken(base) {
      const symbol = instrument("kraken", base)
      const q = (await kraken()).find((t) => t.symbol === symbol || t.symbol === "PF_" + base + "USD")
      if (!q || q.suspended) return null
      const index = number(q.indexPrice)
      return {
        instrument: q.symbol,
        rate: q.relativeFundingRate ?? number(q.fundingRate) / index,
        hours: 1,
        next: boundary(1),
        mark: number(q.markPrice),
        index,
        contractSize: 1,
      }
    },
    async coinbase(base) {
      const name = instrument("coinbase", base)
      const q = await coinbase.getTicker({ instrument_name: name })
      if (q.funding_8h == null) return null
      return {
        instrument: name,
        rate: number(q.funding_8h),
        hours: 8,
        next: boundary(8),
        mark: number(q.mark_price),
        index: number(q.index_price),
        contractSize: 1,
      }
    },
  }
}
export function fetchMatrix(symbols = defaultSymbols) {
  return buildMatrix(symbols, publicSources())
}
