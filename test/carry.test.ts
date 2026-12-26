import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { cancel, carry } from "../src/carry.js"
import { cancelOwned, submitPair } from "../src/journal.js"
import { fixtureMatrix } from "../src/matrix.js"
import { type Pair, planCarry } from "../src/plan.js"

const pair: Pair = { symbol: "SOL/USDT", size: 0.1, long: "binance", short: "bybit" }
test("preview, caps, limits, contract units and live gates", async () => {
  const preview = await carry(pair, { fixture: true })
  assert.equal(preview.mode, "dry-run")
  assert.deepEqual(
    preview.legs.map((l) => l.side),
    ["buy", "sell"],
  )
  assert.equal((await cancel("foreign")).mode, "dry-run")
  await assert.rejects(carry(pair, { live: true, fixture: true }), /Live requires/)
  await assert.rejects(
    carry({ ...pair, buyLimit: 148, sellLimit: 148 }, { live: true, fixture: true }),
    /Live requires/,
  )
  const m = fixtureMatrix()
  for (const size of [NaN, -1, 0, Infinity, 1, 0.6]) assert.throws(() => planCarry(m, { ...pair, size }))
  assert.throws(() => planCarry(m, { ...pair, buyLimit: 1 }), /within/)
  assert.throws(() => planCarry(m, { ...pair, long: pair.short }), /different/)
  const gate = m.rows[2].cells.find((c) => c.venue === "gateio")
  assert.ok(gate?.status === "ok")
  gate.contractSize = 0.01
  const plan = planCarry(m, { ...pair, long: "gateio" })
  assert.equal(plan.legs[0].quantity, 10)
  assert.throws(() => planCarry(m, { ...pair, long: "gateio", size: 0.015 }), /whole/)
})
test("journal requires both keys, reserves before send, caps, locks, partial failures and ownership", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "carry-"))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const file = join(dir, "orders.json")
  const read = async () => JSON.parse(await readFile(file, "utf8"))
  const legs = planCarry(fixtureMatrix(), pair).legs
  const expires = Date.now() + 60000
  let sent = 0
  const send = async () => {
    sent++
    return String(sent)
  }
  for (const k of ["BINANCE_API_KEY", "BINANCE_API_SECRET", "BYBIT_API_SECRET"])
    process.env[k] = randomUUID()
  delete process.env.BYBIT_API_KEY
  await assert.rejects(submitPair(legs, expires, dir, send), /Missing/)
  assert.equal(sent, 0)
  process.env.BYBIT_API_KEY = randomUUID()
  await assert.rejects(submitPair(legs, 0, dir, send), /Expired/)
  const [first, second] = await submitPair(legs, expires, dir, async () => {
    const journal = await read()
    assert.equal(journal.length, 2)
    assert.equal(journal[1].status, "pending")
    await assert.rejects(submitPair(legs, expires, dir, send), /locked/)
    return send()
  })
  assert.equal(sent, 2)
  await assert.rejects(cancelOwned("foreign", dir, send), /owned/)
  process.env.BYBIT_API_KEY = randomUUID()
  await assert.rejects(cancelOwned(second.ref, dir, send), /mismatch/)
  await cancelOwned(first.ref, dir, async (leg, _, id) => {
    assert.equal(id, first.id)
    assert.equal(leg.venue, "binance")
    return "1"
  })
  await assert.rejects(cancelOwned(first.ref, dir, send), /owned/)
  await assert.rejects(
    submitPair(planCarry(fixtureMatrix(), { ...pair, size: 0.45 }).legs, expires, dir, send),
    /Session/,
  )
  const current = await read()
  const replace = async (count: number) =>
    writeFile(
      file,
      JSON.stringify(Array.from({ length: count }, () => ({ ...current[0], ref: randomUUID() }))),
    )
  for (const broken of ["{", "null", JSON.stringify([current[1], current[1]]), JSON.stringify([{}])]) {
    await writeFile(file, broken)
    await assert.rejects(submitPair(legs, expires, dir, send), /Invalid journal/)
  }
  await replace(4)
  await assert.rejects(submitPair(legs, expires, dir, send), /Open order/)
  await replace(25)
  await assert.rejects(submitPair(legs, expires, dir, send), /Daily/)
  await replace(0)
  await assert.rejects(
    submitPair(legs, expires, dir, async (leg) => {
      if (leg.side === "sell") throw Error("transport")
      return "3"
    }),
    /interrupted/,
  )
  const partial = await read()
  assert.equal(partial[0].id, "3")
  assert.equal(partial[1].status, "pending")
  await assert.rejects(submitPair(legs, expires, dir, send), /pending/)
})
