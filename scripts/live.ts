import { fetchMatrix } from "../src/public.js"

if (process.env.RUN_LIVE_TESTS !== "1") {
  console.error("Keyless public checks disabled. Set RUN_LIVE_TESTS=1 to run.")
  process.exit(1)
}
const matrix = await fetchMatrix(["BTC/USDT"])
for (const c of matrix.rows[0].cells) {
  const passed = c.status === "ok" && c.next > Date.now()
  console.log(
    c.venue,
    passed ? "PASS" : "FAIL",
    c.status === "ok" ? c.instrument + " " + c.bps.toFixed(4) + " bps/8h" : c.status,
  )
  if (!passed) process.exitCode = 1
}
