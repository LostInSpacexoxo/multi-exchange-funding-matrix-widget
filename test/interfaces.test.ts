import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { once } from "node:events"
import { readFile } from "node:fs/promises"
import { test } from "node:test"
import { JSDOM } from "jsdom"
import { createMatrixServer } from "../src/server.js"

test("loopback proxy is read only, filters configured symbols and serves the demo and bundles", async (t) => {
  const server = createMatrixServer({ fixture: true, symbols: ["ETH/USDT", "BTC/USDT"] }).listen(
    0,
    "127.0.0.1",
  )
  t.after(() => server.close())
  await once(server, "listening")
  const address = server.address()
  assert.ok(address && typeof address !== "string")
  const get = (path: string, method = "GET") =>
    fetch(`http://127.0.0.1:${address.port}${path}`, { method })
  assert.equal((await (await get("/health")).json()).fixture, true)
  const m = await get("/api/matrix?symbols=BTC/USDT")
  assert.equal(m.headers.get("access-control-allow-origin"), "*")
  const data = await m.json()
  assert.equal(data.source, "fixture")
  assert.equal(data.rows.length, 1)
  assert.equal(data.rows[0].cells.length, 10)
  assert.equal((await get("/api/matrix", "OPTIONS")).status, 204)
  assert.equal((await get("/api/matrix", "POST")).status, 405)
  assert.equal((await get("/api/matrix?symbols=SOL/USDT")).status, 400)
  assert.equal((await get("/api/matrix?symbols=bad")).status, 400)
  assert.equal((await get("/dist/orders.js")).status, 404)
  assert.match(await (await get("/")).text(), /SieblyFundingMatrixWidget.mount/)
  for (const path of ["/widget.js", "/dist/widget.mjs"])
    assert.match((await get(path)).headers.get("content-type") ?? "", /javascript/)
})
test("browser IIFE auto mount, symbol filter, units, details, theme, remount and fallback", async (t) => {
  const { window: w } = new JSDOM(
    '<div data-siebly-funding-matrix-widget data-fixture data-theme="dark"></div>',
    { runScripts: "outside-only", url: "https://example.invalid/" },
  )
  t.after(() => w.close())
  const script = await readFile("dist/widget.js", "utf8")
  w.eval(`${script}; window.api=SieblyFundingMatrixWidget`)
  w.document.dispatchEvent(new w.Event("DOMContentLoaded"))
  const host = w.document.querySelector("div")
  assert.ok(host?.shadowRoot)
  const root = host.shadowRoot
  const click = (selector: string) => root.querySelector<HTMLButtonElement>(selector)?.click()
  assert.equal(root.querySelectorAll("tbody button").length, 30)
  assert.ok(root.querySelector("section.dark"))
  assert.match(root.querySelector("td")?.textContent ?? "", /%/)
  click("#theme")
  assert.ok(!root.querySelector("section.dark"))
  click("#eight")
  assert.doesNotMatch(root.querySelector("td")?.textContent ?? "", /%/)
  const select = root.querySelector("select")
  assert.ok(select)
  select.value = "ETH/USDT"
  select.dispatchEvent(new w.Event("change"))
  assert.equal(root.querySelectorAll("tbody button").length, 10)
  click("tbody tr:last-child button")
  assert.match(root.querySelector("aside")?.textContent ?? "", /ETH_USDC-PERPETUAL/)
  w.fetch = async () => {
    throw Error("offline")
  }
  const widget = w.api.mount(host, { refreshMs: 0 })
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(root.querySelector(".status")?.textContent, "Fixture fallback")
  widget.destroy()
  assert.equal(root.childElementCount, 0)
  w.api.mount(host, { refreshMs: 0, fallback: false })
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(root.querySelector(".status")?.textContent, "Unavailable")
})
test("CLI labels fixture, formats CSV and cannot trade from fixtures", () => {
  function cli(...args: string[]) {
    return spawnSync(process.execPath, ["dist/cli.js", ...args], { encoding: "utf8" })
  }
  const m = cli("matrix", "--fixture", "--symbols", "BTC/USDT", "--csv")
  assert.equal(m.status, 0)
  assert.equal(m.stdout.trim().split("\n").length, 11)
  assert.match(m.stdout, /"fixture"/)
  const args = [
    "plan-carry",
    "--fixture",
    "--symbol",
    "SOL/USDT",
    "--long",
    "binance",
    "--short",
    "bybit",
    "--size",
    "0.1",
  ]
  assert.equal(JSON.parse(cli(...args).stdout).mode, "dry-run")
  const live = cli(...args, "--live")
  assert.equal(live.status, 1)
  assert.match(live.stderr, /SIEBLY.*0.1%/)
  assert.equal(cli("serve", "--port", "99999").status, 1)
})
