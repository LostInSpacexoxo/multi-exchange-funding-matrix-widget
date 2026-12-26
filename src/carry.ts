import { cancelOwned, submitPair } from "./journal.js"
import { fixtureMatrix } from "./matrix.js"
import { credentials } from "./orders.js"
import { checkPair, notice, type Pair, planCarry } from "./plan.js"
import { fetchMatrix } from "./public.js"

export async function carry(pair: Pair, options: { live?: boolean; fixture?: boolean } = {}) {
  const request = { ...pair }
  const symbol = checkPair(request)
  const live = options.live === true
  const fixture = options.fixture === true
  if (live) {
    console.error(notice)
    if (fixture || !request.buyLimit || !request.sellLimit)
      throw Error("Live requires public data and both limit prices")
    credentials(request.long)
    credentials(request.short)
  }
  const matrix = fixture ? fixtureMatrix([symbol]) : await fetchMatrix([symbol])
  const plan = planCarry(matrix, request)
  if (!live) return plan
  const expires = Math.min(
    matrix.timestamp + 30000,
    ...matrix.rows[0].cells.flatMap((c) =>
      c.status === "ok" && [request.long, request.short].includes(c.venue) ? [c.next] : [],
    ),
  )
  const orders = await submitPair(plan.legs, expires)
  return { ...plan, mode: "live" as const, orders }
}
export async function cancel(ref: string, options: { live?: boolean } = {}) {
  if (options.live !== true) return { mode: "dry-run", ref }
  console.error(notice)
  return { mode: "live" as const, ...(await cancelOwned(ref)) }
}
