import { readFile } from "node:fs/promises"
import { createServer } from "node:http"
import { fixtureMatrix, type Matrix, parseSymbols } from "./matrix.js"
import { fetchMatrix } from "./public.js"

export interface ServerOptions {
  symbols?: string[]
  fixture?: boolean
}
export function createMatrixServer({ symbols, fixture = false }: ServerOptions = {}) {
  const configured = parseSymbols(symbols)
  let cached: Promise<Matrix> | undefined
  let expires = 0
  function snapshot() {
    if (!cached || Date.now() > expires) {
      expires = Date.now() + 20000
      cached = fixture ? Promise.resolve(fixtureMatrix(configured)) : fetchMatrix(configured)
    }
    return cached
  }
  return createServer(async (req, res) => {
    res.setHeader("Access-Control-Allow-Origin", "*")
    res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS")
    res.setHeader("Access-Control-Allow-Headers", "Content-Type")
    res.setHeader("X-Content-Type-Options", "nosniff")
    res.setHeader("Cache-Control", "no-store")
    function json(status: number, body: unknown) {
      res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" })
      res.end(JSON.stringify(body))
    }
    if (req.method === "OPTIONS") {
      res.writeHead(204)
      res.end()
      return
    }
    if (req.method !== "GET") return json(405, { error: "Read only" })
    try {
      const { pathname, searchParams } = new URL(req.url ?? "/", "http://localhost")
      switch (pathname) {
        case "/health":
          return json(200, { ok: true, fixture, symbols: configured })
        case "/api/matrix": {
          let wanted: string[]
          try {
            wanted = parseSymbols(searchParams.get("symbols") ?? configured)
          } catch {
            return json(400, { error: "Invalid symbols" })
          }
          if (wanted.some((s) => !configured.includes(s)))
            return json(400, { error: "Symbol outside configured list" })
          const m = await snapshot()
          return json(200, { ...m, rows: m.rows.filter((r) => wanted.includes(r.symbol)) })
        }
        case "/":
        case "/demo/":
        case "/demo/index.html":
        case "/index.html":
          res.setHeader("Content-Type", "text/html; charset=utf-8")
          res.end(await readFile(new URL("../demo/index.html", import.meta.url)))
          return
        case "/widget.js":
        case "/widget.mjs":
        case "/dist/widget.js":
        case "/dist/widget.mjs":
          res.setHeader("Content-Type", "text/javascript; charset=utf-8")
          res.end(
            await readFile(
              new URL(
                pathname.endsWith(".mjs") ? "../dist/widget.mjs" : "../dist/widget.js",
                import.meta.url,
              ),
            ),
          )
          return
        default:
          return json(404, { error: "Not found" })
      }
    } catch {
      json(503, { error: "Snapshot or asset unavailable" })
    }
  })
}
