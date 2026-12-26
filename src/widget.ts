import {
  type Funding,
  fixtureMatrix,
  type Matrix,
  normalize,
  parseSymbols,
  type Venue,
  venues,
} from "./matrix.js"

export interface WidgetOptions {
  endpoint?: string
  symbols?: string[] | string
  theme?: "light" | "dark"
  unit?: "apr" | "8h"
  fixture?: boolean
  fallback?: boolean
  refreshMs?: number
}
export interface Widget {
  refresh: () => Promise<void>
  destroy: () => void
}
const labels: Record<Venue, string> = {
  binance: "Binance",
  bybit: "Bybit",
  okx: "OKX",
  bitget: "Bitget",
  gateio: "Gate.io",
  kucoin: "KuCoin",
  htx: "HTX",
  hyperliquid: "Hyperliquid",
  kraken: "Kraken",
  coinbase: "Coinbase",
}
const script =
  typeof document !== "undefined" ? (document.currentScript as HTMLScriptElement | null)?.src : undefined
const mounted = new WeakMap<HTMLElement, Widget>()
const styles = `
:host{display:block;min-width:0}
*{box-sizing:border-box}
section{--bg:#fff;--line:#e4e9f0;--ink:#17243a;--muted:#586880;--base:#f3f6fa;--accent:#435ade;--up:#006458;--down:#a3264a;--green:#29d5ad;--red:#ff7f9d;color-scheme:light;background:var(--bg);color:var(--ink);font:14px/1.45 system-ui,sans-serif;font-variant-numeric:tabular-nums;border:1px solid var(--line);border-radius:18px;overflow:hidden;box-shadow:0 12px 40px #16254c0b;container-type:inline-size}
section.dark{--bg:#121c2c;--line:#2a384b;--ink:#f2f6ff;--muted:#a3b2c9;--base:#1a283b;--up:#8af5d4;--down:#ffb1c6;--green:#05aa87;--red:#bd426a;--accent:#92a4ff;color-scheme:dark}
header,.bar,.group,footer,.legend,h2,.status,.title{display:flex;align-items:center;gap:9px}
header,.bar,footer{justify-content:space-between;flex-wrap:wrap}
header{padding:21px 24px 16px}
h2{font-size:21px;letter-spacing:-.7px;margin:0;font-weight:690}
.logo{background:#465be1;color:white;padding:6px;border-radius:10px;width:33px;height:33px}
.status{color:var(--muted);font-size:12px;gap:6px}
.status:before{content:'';width:7px;height:7px;border-radius:50%;background:#df9632}
.live:before{background:#13b993}
button,select{background:var(--bg);border:1px solid var(--line);color:var(--ink);font:inherit;font-weight:550;cursor:pointer;border-radius:8px;padding:7px 12px}
button:hover,select:hover{border-color:var(--accent)}
button:focus-visible,select:focus-visible{outline:2px solid var(--accent);outline-offset:-2px}
button:disabled{opacity:.5}
.icon{display:grid;place-items:center;width:34px;height:34px;padding:0}
svg{display:block;width:17px;height:17px;stroke:currentColor;fill:none;stroke-width:1.75;stroke-linecap:round;stroke-linejoin:round}
.bar{padding:0 24px 15px;font-size:13px}
.units{background:var(--base);padding:3px;border-radius:9px;gap:1px}
.units button{background:transparent;color:var(--muted);padding:5px 14px;border:0;border-radius:7px}
.units [aria-pressed=true]{color:var(--ink);background:var(--bg);box-shadow:0 1px 5px #0e1e4024}
.scroll{overflow:auto;padding:0 17px 8px}
table{width:100%;border-spacing:6px 4px;white-space:nowrap;table-layout:fixed}
th,td{text-align:center;padding:0}
th{font-size:13px;font-weight:630}
th:first-child{text-align:left;width:155px;position:sticky;left:0;background:var(--bg);z-index:1}
thead th{color:var(--muted);padding:5px 0}
.title{padding:0 2px}
.mark{border-radius:7px;width:24px;height:24px;display:grid;place-items:center;font-size:13px;font-weight:780;background:color-mix(in srgb,var(--brand) 14%,var(--bg));color:color-mix(in srgb,var(--brand) 75%,var(--ink))}
td button,td span{display:block;overflow:hidden;text-overflow:ellipsis;width:100%;border:1px solid transparent;border-radius:6px;line-height:20px;padding:7px 0;font:600 14px/20px ui-monospace,monospace;letter-spacing:-.35px}
td span{color:var(--muted);font-size:12px;font-weight:400}
td button[aria-pressed=true]{border-color:currentColor;box-shadow:inset 0 0 0 1px currentColor}
[data-h]{background:var(--base)}
[data-h^="-"]{color:var(--down);--tone:var(--red)}
[data-h="1"],[data-h="2"],[data-h="3"]{color:var(--up);--tone:var(--green)}
[data-h$="1"]{background:color-mix(in srgb,var(--tone) 12%,var(--bg))}
[data-h$="2"]{background:color-mix(in srgb,var(--tone) 25%,var(--bg))}
[data-h$="3"]{background:color-mix(in srgb,var(--tone) 42%,var(--bg))}
tfoot th,tfoot td{padding:9px 0 4px;font-weight:650;font-size:13px}
aside{display:flex;flex-wrap:wrap;align-items:center;gap:12px 24px;background:var(--base);padding:14px 24px;font-size:13px;font-weight:600}
aside div:first-child{margin-right:auto}
small{font-size:11px;color:var(--muted);font-weight:500;display:block;margin-bottom:2px}
footer{padding:13px 24px;font-size:12px;color:var(--muted)}
.legend{gap:4px}
i{width:15px;height:10px;border-radius:2px}
@container(max-width:570px){header,.bar,aside,footer{padding-left:12px;padding-right:12px}header{padding-top:14px;gap:10px}h2{font-size:18px}.scroll{padding:0 6px 8px}th:first-child{width:103px}table{border-spacing:4px}thead th{font-size:11px;overflow:hidden;text-overflow:ellipsis}.title{gap:5px}.mark{width:19px;height:21px;font-size:11px}th,td button,tfoot td,tfoot th{font-size:11px}.group{gap:5px}.units button{padding:6px 9px}aside{gap:10px 14px}.status{font-size:11px}}
`
function validate(data: Matrix) {
  if (
    !["live", "fixture"].includes(data.source) ||
    !Number.isFinite(data.timestamp) ||
    !data.rows.length
  )
    throw Error()
  parseSymbols(data.rows.map((r) => r.symbol))
  for (const row of data.rows) {
    if (
      row.cells.length !== venues.length ||
      !(row.spreadBps === null || Number.isFinite(row.spreadBps))
    )
      throw Error()
    for (const [i, c] of row.cells.entries()) {
      if (c.venue !== venues[i]) throw Error()
      if (c.status === "ok") {
        if (typeof c.instrument !== "string" || !Number.isFinite(new Date(c.next).valueOf()))
          throw Error()
        row.cells[i] = normalize(c.venue, c)
      }
    }
  }
  if (!data.rows.some((r) => r.cells.some((c) => c.status === "ok"))) throw Error()
  return data
}
function element<K extends keyof HTMLElementTagNameMap>(tag: K, text = "") {
  const e = document.createElement(tag)
  e.textContent = text
  return e
}
function time(ms: number) {
  return `${new Date(ms).toISOString().slice(11, 19)} UTC`
}
function detail(c: Funding) {
  return [
    [labels[c.venue], c.instrument],
    ["Mark", String(+c.mark.toPrecision(11))],
    ["Index", String(+c.index.toPrecision(11))],
    ["Basis", `${c.basisBps.toFixed(2)} bps`],
    [`Funding / ${c.hours}h`, `${(c.rate * 100).toFixed(5)}%`],
    ["Next funding", time(c.next)],
  ]
}
export function mount(target: HTMLElement | string, options: WidgetOptions = {}): Widget {
  const host = typeof target === "string" ? document.querySelector<HTMLElement>(target) : target
  if (!host) throw Error("Missing widget container")
  const symbols = options.symbols ? parseSymbols(options.symbols) : undefined
  mounted.get(host)?.destroy()
  const root = host.shadowRoot ?? host.attachShadow({ mode: "open" })
  root.innerHTML = `<style>${styles}</style><section>
 <header><h2><svg class="logo" viewBox="0 0 24 24" stroke="white"><path stroke-width="3" d="M4 13v6M9 5v10M15 10v9M20 5v6"/></svg>Funding matrix</h2>
 <div class="group"><span class="status" role="status">Loading</span>
 <button type="button" class="icon" id="refresh" aria-label="Refresh"><svg viewBox="0 0 24 24"><path d="M21 5v6h-6M3 19v-6h6M4 8a9 9 0 0 1 17 3M3 13a9 9 0 0 0 17 3"/></svg></button>
 <button type="button" class="icon" id="theme" aria-label="Toggle dark theme"><svg viewBox="0 0 24 24"><path d="M21 13A9 9 0 1 1 11 3a8 8 0 0 0 10 10Z"/></svg></button></div></header>
 <div class="bar"><select aria-label="Symbol"><option value="">All symbols</option></select><div class="group units"><button type="button" id="apr">APR %</button><button type="button" id="eight">8h bps</button></div></div>
 <div class="scroll"><table aria-label="Perpetual funding rates"></table></div>
 <aside aria-live="polite"></aside>
 <footer><div class="legend">Negative ${[-3, -2, -1, 0, 1, 2, 3].map((h) => `<i data-h="${h}"></i>`).join("")} Positive</div><span id="stamp"></span></footer>
 </section>`
  function get<T extends HTMLElement = HTMLElement>(selector: string) {
    return root.querySelector(selector) as T
  }
  const panel = get("section"),
    table = get<HTMLTableElement>("table"),
    select = get<HTMLSelectElement>("select"),
    status = get(".status"),
    button = get<HTMLButtonElement>("#refresh")
  const theme = get("#theme")
  function dark(on: boolean) {
    panel.classList.toggle("dark", on)
    theme.setAttribute("aria-pressed", String(on))
  }
  dark(options.theme === "dark")
  theme.onclick = () => dark(!panel.classList.contains("dark"))
  let apr = options.unit !== "8h"
  let data: Matrix | undefined,
    selected = "",
    timer: ReturnType<typeof setTimeout> | undefined,
    controller: AbortController | undefined
  let destroyed = false
  function render() {
    get("#apr").setAttribute("aria-pressed", String(apr))
    get("#eight").setAttribute("aria-pressed", String(!apr))
    if (!data) return
    const rows = data.rows.filter((r) => !select.value || r.symbol === select.value)
    table.replaceChildren()
    table.style.minWidth = `${102 + rows.length * 74}px`
    const header = table.createTHead().insertRow()
    header.append(element("th", "Exchange"), ...rows.map((r) => element("th", r.symbol)))
    const body = table.createTBody()
    const colors = [
      "#d79400",
      "#ea9414",
      "#737780",
      "#02adcd",
      "#2673ef",
      "#04aa86",
      "#3978ee",
      "#06b7a5",
      "#8256ff",
      "#2866ff",
    ]
    const buttons = new Map<string, HTMLButtonElement>()
    function inspect(key: string, c: Funding) {
      buttons.get(selected)?.setAttribute("aria-pressed", "false")
      selected = key
      buttons.get(key)?.setAttribute("aria-pressed", "true")
      get("aside").replaceChildren(
        ...detail(c).map(([label, value]) => {
          const item = element("div", value)
          item.prepend(element("small", label))
          return item
        }),
      )
    }
    let first: HTMLButtonElement | undefined
    for (const [i, v] of venues.entries()) {
      const tr = body.insertRow(),
        th = element("th"),
        title = element("div", labels[v]),
        mark = element("span", labels[v][0])
      title.className = "title"
      mark.className = "mark"
      mark.style.setProperty("--brand", colors[i])
      title.prepend(mark)
      th.append(title)
      tr.append(th)
      for (const row of rows) {
        const c = row.cells[i],
          td = tr.insertCell()
        if (c.status !== "ok") {
          td.append(element("span", c.status === "spot-only" ? "Spot only" : "—"))
          td.title = c.status
          continue
        }
        const key = v + row.symbol
        const value = apr ? c.apr : c.bps
        const b = element("button", (value > 0 ? "+" : "") + value.toFixed(2) + (apr ? "%" : ""))
        b.type = "button"
        b.dataset.h = String(c.heat)
        b.title = detail(c)
          .map(([k, v]) => `${k} ${v}`)
          .join(" · ")
        b.setAttribute("aria-pressed", "false")
        b.onclick = () => inspect(key, c)
        buttons.set(key, b)
        first ??= b
        td.append(b)
      }
    }
    const foot = table.createTFoot().insertRow()
    foot.append(element("th", "Max − min"))
    for (const r of rows)
      foot.insertCell().textContent =
        r.spreadBps === null
          ? "—"
          : (r.spreadBps * (apr ? 10.95 : 1)).toFixed(2) + (apr ? " pp" : " bps")
    get("aside").replaceChildren()
    ;(buttons.get(selected) ?? first)?.click()
  }
  select.onchange = render
  get("#apr").onclick = () => {
    apr = true
    render()
  }
  get("#eight").onclick = () => {
    apr = false
    render()
  }
  function update(matrix: Matrix, label: string) {
    data = matrix
    const prev = select.value
    select.replaceChildren(
      new Option("All symbols", ""),
      ...data.rows.map((r) => new Option(r.symbol, r.symbol)),
    )
    if (data.rows.some((r) => r.symbol === prev)) select.value = prev
    status.classList.toggle("live", matrix.source === "live")
    status.textContent = label
    get("#stamp").textContent = `Updated ${time(data.timestamp)}`
    render()
  }
  async function refresh() {
    if (destroyed || button.disabled) return
    clearTimeout(timer)
    button.disabled = true
    controller = new AbortController()
    const abort = setTimeout(() => controller?.abort(), 18000)
    try {
      if (options.fixture) {
        update(fixtureMatrix(symbols), "Fixture")
        return
      }
      const endpoint = new URL(
        options.endpoint ?? "/api/matrix",
        options.endpoint ? document.baseURI : (script ?? document.baseURI),
      )
      if (symbols) endpoint.searchParams.set("symbols", symbols.join(","))
      const res = await fetch(endpoint, {
        signal: controller.signal,
        credentials: "omit",
        referrerPolicy: "no-referrer",
      })
      if (!res.ok) throw Error()
      const m = validate(await res.json())
      if (!destroyed) update(m, m.source === "live" ? "Live" : "Fixture")
    } catch {
      if (destroyed) return
      if (options.fallback !== false)
        update(fixtureMatrix(symbols ?? data?.rows.map((r) => r.symbol)), "Fixture fallback")
      else {
        status.textContent = data ? "Stale" : "Unavailable"
        status.classList.remove("live")
      }
    } finally {
      clearTimeout(abort)
      button.disabled = false
      if (!destroyed && !options.fixture && options.refreshMs !== 0)
        timer = setTimeout(refresh, Math.max(5000, options.refreshMs ?? 30000))
    }
  }
  button.onclick = refresh
  const widget = {
    refresh,
    destroy() {
      destroyed = true
      controller?.abort()
      clearTimeout(timer)
      if (mounted.get(host) === widget) {
        root.replaceChildren()
        mounted.delete(host)
      }
    },
  }
  mounted.set(host, widget)
  render()
  void refresh()
  return widget
}
function auto() {
  for (const host of document.querySelectorAll<HTMLElement>("[data-siebly-funding-matrix-widget]")) {
    if (mounted.has(host)) continue
    const d = host.dataset
    try {
      mount(host, {
        endpoint: d.endpoint,
        symbols: d.symbols,
        fixture: d.fixture !== undefined && d.fixture !== "false",
        fallback: d.fallback !== "false",
        theme: d.theme === "dark" ? "dark" : "light",
        unit: d.unit === "8h" ? "8h" : "apr",
      })
    } catch {
      host.textContent = "Invalid funding matrix configuration"
    }
  }
}
if (typeof document !== "undefined") {
  if (document.readyState === "loading")
    document.addEventListener("DOMContentLoaded", auto, { once: true })
  else auto()
}
