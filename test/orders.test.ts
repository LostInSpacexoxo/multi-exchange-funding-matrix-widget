import assert from "node:assert/strict"
import { generateKeyPairSync, randomBytes } from "node:crypto"
import { test } from "node:test"
import nock from "nock"
import { instrument, venues } from "../src/matrix.js"
import { route } from "../src/orders.js"

for (const venue of venues)
  test(`${venue} signed order retains SDK attribution`, async (t) => {
    nock.disableNetConnect()
    t.after(() => {
      nock.cleanAll()
      nock.enableNetConnect()
    })
    const ephemeral = () => randomBytes(32).toString("base64")
    const hyper = venue === "hyperliquid"
    const auth = {
      apiKey: hyper ? `0x${randomBytes(20).toString("hex")}` : ephemeral(),
      apiPass: ephemeral(),
      account: "",
      apiSecret: hyper
        ? `0x${randomBytes(32).toString("hex")}`
        : venue === "coinbase"
          ? generateKeyPairSync("ec", { namedCurve: "prime256v1" })
              .privateKey.export({ format: "pem", type: "pkcs8" })
              .toString()
          : ephemeral(),
    }
    const bearer = ephemeral()
    let signed = false,
      attributed = false,
      referral = false
    nock(/.*/)
      .persist()
      .post(/.*/)
      .reply(200, function (uri, raw) {
        const h = this.req.headers
        const query = new URL(uri, "https://localhost").searchParams
        const b =
          typeof raw === "string"
            ? Object.fromEntries(new URLSearchParams(raw))
            : JSON.parse(JSON.stringify(raw))
        switch (venue) {
          case "binance":
            signed = Boolean(query.get("signature") || b.signature)
            attributed = /^x-AmC1cKnh/.test(query.get("newClientOrderId") ?? b.newClientOrderId)
            return { orderId: 123 }
          case "bybit":
            signed = !!h["x-bapi-sign"]
            attributed = h["x-referer"] === "bybitapinode"
            return { retCode: 0, result: { orderId: "123" } }
          case "bitget":
            signed = !!h["access-sign"]
            attributed = h["x-channel-api-code"] === "hbnni"
            return { code: "00000", data: { orderId: "123" } }
          case "okx":
            signed = !!h["ok-access-sign"]
            attributed = b.tag === "159881cb7207BCDE"
            return { code: "0", msg: "", data: [{ sCode: "0", ordId: "123" }] }
          case "kucoin":
            signed = !!h["kc-api-sign"] && !!h["kc-api-partner-sign"]
            attributed = h["kc-api-partner"] === "NODESDKFUTURES"
            return { code: "200000", data: { orderId: "123" } }
          case "gateio":
            signed = !!h.sign
            attributed = h["x-gate-channel-id"] === "gateapinode"
            return { id: 123 }
          case "kraken":
            signed = !!h.authent
            attributed = b.broker === "AA56 N84G TOOP ELJQ"
            return { result: "success", sendStatus: { status: "placed", order_id: "123" } }
          case "htx":
            signed = query.has("Signature")
            attributed = b.channel_code === "AA8568bd0c"
            return { status: "ok", data: { order_id_str: "123" } }
          case "coinbase":
            if (b.method === "public/auth") {
              signed = b.params.token.split(".").length === 3
              return {
                jsonrpc: "2.0",
                id: b.id,
                result: { token_type: "bearer", access_token: bearer, expires_in: 900 },
              }
            }
            signed = signed && h.authorization === `Bearer ${bearer}`
            attributed = b.params.label.startsWith("cbnode")
            return { jsonrpc: "2.0", id: b.id, result: { order: { order_id: "123" } } }
          case "hyperliquid":
            if (b.type === "maxBuilderFee") return "100"
            if (b.action.type === "setReferrer") {
              referral = b.action.code === "SIEBLY" && !!b.signature.r
              return { status: "ok", response: { type: "default" } }
            }
            signed = !!b.signature.r && !!b.signature.s
            attributed =
              b.action.builder?.b === "0x72f1ad41b790228c4bc4c08eb1e007bf6e4448c2" &&
              b.action.builder?.f === 100
            return {
              status: "ok",
              response: { type: "order", data: { statuses: [{ resting: { oid: 123 } }] } },
            }
        }
      })
    const id = await route(
      {
        venue,
        side: "buy",
        instrument: instrument(venue, "SOL"),
        assetId: 1,
        quantity: 1,
        price: 50,
        notional: 50,
      },
      auth,
    ).catch(() => {
      throw Error("submission failed")
    })
    assert.equal(id, "123")
    assert.ok(signed, "signature")
    assert.ok(attributed, "attribution")
    if (hyper) assert.ok(referral, "referral")
  })
