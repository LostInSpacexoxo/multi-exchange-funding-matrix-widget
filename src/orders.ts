import { createHash, randomUUID } from "node:crypto"
import type { Venue } from "./matrix.js"
import type { Leg } from "./plan.js"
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

export function credentials(venue: Venue) {
  function required(field: string) {
    const key = `${venue.toUpperCase()}_${field}`
    const value = process.env[key]?.trim()
    if (!value) throw Error(`Missing ${key}`)
    return value
  }
  const apiKey = required(venue === "hyperliquid" ? "ACCOUNT_ADDRESS" : "API_KEY")
  const apiSecret = venue === "hyperliquid" ? required("PRIVATE_KEY") : required("API_SECRET")
  const apiPass = ["bitget", "kucoin", "okx"].includes(venue) ? required("PASSPHRASE") : undefined
  return { apiKey, apiSecret, apiPass, account: createHash("sha256").update(apiKey).digest("hex") }
}
type Auth = ReturnType<typeof credentials>
function accepted(value: unknown) {
  if (!value) throw Error("Unconfirmed order response")
}
export function validId(id: unknown) {
  return (
    (typeof id === "string" || (typeof id === "number" && Number.isSafeInteger(id))) &&
    /^[a-zA-Z0-9_-]{1,128}$/.test(String(id))
  )
}
// Internal only. Return a venue id for placement or the confirmed id for cancellation.
export async function route(leg: Leg, auth: Auth, cancelId?: string) {
  const { apiKey, apiSecret, apiPass } = auth
  const { venue, instrument: symbol, side, quantity, price } = leg
  const size = String(quantity),
    px = String(price)
  const buy = side === "buy"
  let id: unknown
  if (cancelId !== undefined && !validId(cancelId)) throw Error("Invalid order id")
  switch (venue) {
    case "binance": {
      const c = new Binance({ api_key: apiKey, api_secret: apiSecret }, network)
      const r = cancelId
        ? await c.cancelOrder({ symbol, orderId: cancelId })
        : await c.submitNewOrder({
            symbol,
            side: buy ? "BUY" : "SELL",
            type: "LIMIT",
            quantity,
            price,
            timeInForce: "GTC",
          })
      id = r.orderId
      break
    }
    case "bybit": {
      const c = new Bybit({ key: apiKey, secret: apiSecret }, network)
      const r = cancelId
        ? await c.cancelOrder({ category: "linear", symbol, orderId: cancelId })
        : await c.submitOrder({
            category: "linear",
            symbol,
            side: buy ? "Buy" : "Sell",
            orderType: "Limit",
            qty: size,
            price: px,
          })
      accepted(r.retCode === 0)
      id = r.result.orderId
      break
    }
    case "okx": {
      const c = new Okx({ apiKey, apiSecret, apiPass }, network)
      const [r] = cancelId
        ? await c.cancelOrder({ instId: symbol, ordId: cancelId })
        : await c.submitOrder({ instId: symbol, tdMode: "cross", ordType: "limit", side, sz: size, px })
      accepted(r.sCode === "0")
      id = r.ordId
      break
    }
    case "bitget": {
      const c = new Bitget({ apiKey, apiSecret, apiPass }, network)
      const common = { symbol, productType: "USDT-FUTURES" as const, marginCoin: "USDT" }
      const r = cancelId
        ? await c.futuresCancelOrder({ ...common, orderId: cancelId })
        : await c.futuresSubmitOrder({
            ...common,
            side,
            size,
            price: px,
            marginMode: "crossed",
            orderType: "limit",
            force: "gtc",
          })
      accepted(r.code === "00000")
      id = r.data.orderId
      break
    }
    case "gateio": {
      const c = new Gate({ apiKey, apiSecret }, network)
      const r = cancelId
        ? await c.cancelFuturesOrder({ settle: "usdt", order_id: cancelId })
        : await c.submitFuturesOrder({
            settle: "usdt",
            contract: symbol,
            size: buy ? quantity : -quantity,
            price: px,
            tif: "gtc",
          })
      id = r.id
      break
    }
    case "kucoin": {
      const c = new Kucoin({ apiKey, apiSecret, apiPassphrase: apiPass }, network)
      if (cancelId) {
        const r = await c.cancelOrderById({ orderId: cancelId })
        accepted(r.data.cancelledOrderIds.includes(cancelId))
        id = cancelId
      } else
        id = (
          await c.submitOrder({
            clientOid: randomUUID(),
            symbol,
            side,
            type: "limit",
            size: quantity,
            price: px,
            leverage: 1,
          })
        ).data.orderId
      break
    }
    case "htx": {
      const c = new Htx({ apiKey, apiSecret }, network)
      if (cancelId) {
        const r = await c.cancelLinearSwapCrossOrder({ contract_code: symbol, order_id: cancelId })
        accepted(r.data.successes === cancelId)
        id = cancelId
      } else
        id = (
          await c.submitLinearSwapCrossOrder({
            contract_code: symbol,
            direction: side,
            offset: "open",
            volume: quantity,
            price: px,
            lever_rate: 1,
            order_price_type: "limit",
          })
        ).data.order_id_str
      break
    }
    case "kraken": {
      const c = new Kraken({ apiKey, apiSecret }, network)
      if (cancelId) {
        const r = await c.cancelOrder({ order_id: cancelId })
        accepted(r.cancelStatus.status === "cancelled")
        id = cancelId
      } else {
        const { sendStatus } = await c.submitOrder({
          symbol,
          orderType: "lmt",
          side,
          size: quantity,
          limitPrice: price,
        })
        accepted(["placed", "filled", "partiallyFilled"].includes(sendStatus.status))
        id = sendStatus.order_id
      }
      break
    }
    case "coinbase": {
      const c = new Coinbase({ apiKey, apiSecret: apiSecret.replaceAll("\\n", "\n") }, network)
      if (cancelId) id = (await c.cancelOrder({ order_id: cancelId })).order_id
      else {
        const params = { instrument_name: symbol, type: "limit" as const, amount: quantity, price }
        const r = buy ? await c.submitBuy(params) : await c.submitSell(params)
        id = r.order.order_id
      }
      break
    }
    case "hyperliquid": {
      const c = new Hyperliquid({ privateKey: apiSecret, accountAddress: apiKey }, network)
      const asset = leg.assetId ?? symbol
      if (cancelId) {
        accepted(Number.isSafeInteger(Number(cancelId)))
        const r = await c.cancelOrders({ cancels: [{ a: asset, o: Number(cancelId) }] })
        accepted(r.status === "ok" && r.response.data.statuses[0] === "success")
        id = cancelId
      } else {
        const r = await c.submitLimitOrder({ symbol: asset, side, size, price: px })
        if (r.status === "ok") {
          const s = r.response.data.statuses[0]
          if ("resting" in s) id = s.resting.oid
          if ("filled" in s) id = s.filled.oid
        }
      }
      break
    }
  }
  accepted(validId(id) && (!cancelId || String(id) === cancelId))
  return String(id)
}
