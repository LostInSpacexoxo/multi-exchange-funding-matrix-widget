import { randomUUID } from "node:crypto"
import { mkdir, readFile, rename, rmdir, writeFile } from "node:fs/promises"
import { homedir } from "node:os"
import { join } from "node:path"
import { venues } from "./matrix.js"
import { credentials, route, validId } from "./orders.js"
import { caps, type Leg } from "./plan.js"

interface RecordEntry {
  ref: string
  time: number
  account: string
  leg: Leg
  status: "pending" | "owned" | "cancel-requested" | "not-sent" | "closed"
  id?: string
}
export const directory = join(homedir(), ".funding-matrix")
let session = 0
async function locked<T>(
  dir: string,
  work: (entries: RecordEntry[], save: () => Promise<void>) => Promise<T>,
) {
  await mkdir(dir, { recursive: true, mode: 0o700 })
  const lock = join(dir, "lock")
  const file = join(dir, "orders.json")
  await mkdir(lock).catch(() => {
    throw Error("Journal locked. Reconcile outstanding orders before clearing stale locks.")
  })
  try {
    const raw = await readFile(file, "utf8").catch((e: NodeJS.ErrnoException) => {
      if (e.code === "ENOENT") return "[]"
      throw Error("Cannot read journal")
    })
    let entries: RecordEntry[]
    try {
      entries = JSON.parse(raw)
    } catch {
      throw Error("Invalid journal")
    }
    if (!Array.isArray(entries)) throw Error("Invalid journal")
    const references = new Set<string>()
    for (const e of entries) {
      if (
        !e?.leg ||
        !Number.isSafeInteger(e.time) ||
        e.time <= 0 ||
        references.has(e.ref) ||
        (e.status === "owned" && !validId(e.id)) ||
        !Number.isFinite(e.leg.notional) ||
        e.leg.notional <= 0 ||
        !venues.includes(e.leg.venue) ||
        !["pending", "owned", "cancel-requested", "not-sent", "closed"].includes(e.status) ||
        typeof e.ref !== "string" ||
        !e.ref ||
        typeof e.account !== "string" ||
        !/^[a-f0-9]{64}$/.test(e.account)
      )
        throw Error("Invalid journal")
      references.add(e.ref)
    }
    async function save() {
      const tmp = join(dir, randomUUID())
      await writeFile(tmp, JSON.stringify(entries, null, 2), { mode: 0o600, flag: "wx", flush: true })
      await rename(tmp, file)
    }
    return await work(entries, save)
  } finally {
    await rmdir(lock)
  }
}

export async function submitPair(legs: Leg[], expires: number, dir = directory, send = route) {
  const auth = legs.map((l) => credentials(l.venue))
  return locked(dir, async (entries, save) => {
    const now = Date.now()
    const total = legs.reduce((s, l) => s + l.notional, 0)
    const spent = entries
      .filter((e) => e.time > now - 86400000 && e.status !== "not-sent")
      .reduce((s, e) => s + e.leg.notional, 0)
    if (entries.some((e) => e.status === "pending")) throw Error("Reconcile pending orders first")
    if (legs.length !== 2 || legs.some((l) => !(l.notional > 0 && l.notional <= caps.order)))
      throw Error("Invalid order size")
    if (spent + total > caps.daily) throw Error("Daily cap exceeded")
    if (session + total > caps.session) throw Error("Session cap exceeded")
    // An exchange may acknowledge a cancellation before it takes effect.
    if (entries.filter((e) => e.status !== "not-sent" && e.status !== "closed").length + 2 > caps.open)
      throw Error("Open order cap exceeded. Reconcile the journal.")
    if (now >= expires) throw Error("Expired snapshot")
    const reserved = legs.map(
      (leg, i): RecordEntry => ({
        ref: randomUUID(),
        leg,
        time: now,
        account: auth[i].account,
        status: "pending",
      }),
    )
    entries.push(...reserved)
    await save()
    session += total
    for (const [i, e] of reserved.entries()) {
      try {
        if (Date.now() >= expires) throw Error("Expired snapshot")
        e.id = await send(e.leg, auth[i])
        e.status = "owned"
        await save()
      } catch {
        if (i === 0) reserved[1].status = "not-sent"
        await save()
        throw Error("Submission interrupted. Check both venues and the journal before further action.")
      }
    }
    return reserved.map(({ ref, id, leg }) => ({ ref, id, venue: leg.venue }))
  })
}
export async function cancelOwned(ref: string, dir = directory, send = route) {
  return locked(dir, async (entries, save) => {
    const e = entries.find((x) => x.ref === ref)
    if (e?.status !== "owned" || !e.id || !validId(e.id)) throw Error("No matching owned order")
    const auth = credentials(e.leg.venue)
    if (auth.account !== e.account) throw Error("Order account mismatch")
    await send(e.leg, auth, e.id).catch(() => {
      throw Error("Cancellation unconfirmed")
    })
    e.status = "cancel-requested"
    await save()
    return { ref, status: e.status }
  })
}
