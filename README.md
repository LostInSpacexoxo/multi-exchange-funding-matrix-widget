# multi-exchange-funding-matrix-widget

```sh
npm install multi-exchange-funding-matrix-widget
npx multi-exchange-funding-matrix-widget serve --port 8787 --fixture
```

Open [the local demo](http://127.0.0.1:8787/) to compare perpetual funding across ten venues. Requires Node.js 22.13+ and npm. The npm commands target the published package. The GitHub install uses the default branch once this version is merged.

```sh
npm install github:LostInSpacexoxo/multi-exchange-funding-matrix-widget
```

> **Hyperliquid referral and 0.1% builder fee**
>
> On the first trading action, including cancellation, the SDK attempts to set the `SIEBLY` referral. It checks builder approval and includes a **0.1% builder fee** on approved orders. With a main-wallet signer, the SDK may attempt builder approval in the background. Review the [SDK terms and behavior](https://github.com/sieblyio/hyperliquid-api#readme) before enabling trading. Market data and previews need no keys.

## Compare rates

```sh
npx multi-exchange-funding-matrix-widget matrix --fixture --symbols SOL/USDT
```

### Captured fixture output

```text
FIXTURE · funding (bps/8h) · annualized APR
SOL/USDT  spread 6.91 bps
binance        -0.34    -3.76%
bybit           0.66     7.20%
okx            -2.32   -25.37%
bitget          2.45    26.78%
gateio          1.64    18.01%
kucoin          3.05    33.35%
htx             4.59    50.26%
hyperliquid     1.17    12.84%
kraken         -0.82    -8.93%
coinbase        0.07     0.78%
```

For keyless public data, omit `--fixture`. Use `--json` for full metrics and native instruments or `--csv` for one record per cell.

```sh
npx multi-exchange-funding-matrix-widget matrix --symbols BTC/USDT,ETH/USDT,SOL/USDT --json
npx multi-exchange-funding-matrix-widget matrix --csv
npx multi-exchange-funding-matrix-widget serve --port 8787 --symbols BTC/USDT,ETH/USDT,SOL/USDT
```

The proxy binds to `127.0.0.1`. It serves `/`, `/demo/index.html`, `/dist/widget.js`, `/dist/widget.mjs`, `/health`, and `/api/matrix`. GET and OPTIONS allow cross-origin reads without credentials. A request such as `/api/matrix?symbols=BTC/USDT` filters a shared 20-second snapshot of the configured symbols. Choose up to 12 symbols. There are no trading endpoints or telemetry. For remote embeds, serve the public assets and read-only feed over HTTPS on a host accessible to viewers. A loopback URL points to the viewer's computer.

## Embed

Use one of these examples per container. For a script served by the proxy the automatic mount defaults to the script origin's `/api/matrix`.

```html
<div data-siebly-funding-matrix-widget data-symbols="BTC/USDT,ETH/USDT"
     data-theme="dark" data-unit="8h"></div>
<script defer src="http://127.0.0.1:8787/dist/widget.js"></script>
```

```html
<div id="rates"></div>
<script src="http://127.0.0.1:8787/dist/widget.js"></script>
<script>
  const widget = window.SieblyFundingMatrixWidget.mount("#rates", {
    endpoint: "http://127.0.0.1:8787/api/matrix",
    symbols: ["BTC/USDT", "SOL/USDT"],
    theme: "light", unit: "apr", refreshMs: 30000, fallback: true
  })
  // Call widget.refresh() on demand and widget.destroy() before removing it.
</script>
```

```html
<iframe title="Perpetual funding" width="100%" height="840"
  src="http://127.0.0.1:8787/demo/index.html?theme=dark&amp;unit=8h&amp;symbols=BTC/USDT,ETH/USDT"></iframe>
```

Click a cell to inspect mark, index, basis, native funding and next funding in UTC. The selector filters visible columns. The dependency-free browser module exports `mount` from `multi-exchange-funding-matrix-widget/widget` or `/dist/widget.mjs`. Set `endpoint` for a separate API origin. The widget uses Shadow DOM and polls every 30 seconds by default. Set `refreshMs: 0` for manual refresh.

For offline use, set `fixture: true`, add `data-fixture`, or append `&fixture=1` to the iframe example. Opening the built demo via `file:` also selects fixtures. An unreachable or wholly unusable feed displays **Fixture fallback** unless `fallback: false` or `data-fallback="false"` is set. Partial outages leave the other rates intact. A dash means no usable perpetual quote. Fixtures use synthetic rates, prices and size units.

## Typed ESM library

```ts
import {
  fetchMatrix, fixtureMatrix, planCarry, type Matrix
} from "multi-exchange-funding-matrix-widget"

const sample: Matrix = fixtureMatrix(["SOL/USDT"])
const preview = planCarry(sample, {
  symbol: "SOL/USDT", long: "binance", short: "bybit", size: 0.1
})
console.log(preview.legs)
const snapshot = await fetchMatrix(["BTC/USDT", "ETH/USDT"])
console.log(snapshot.rows[0].spreadBps)
```

`buildMatrix(symbols, sources)` accepts injectable async readers keyed by venue. Each returns a quote, `null` for unavailable or `"spot-only"`. Failures produce an `error` cell. Timestamps are Unix milliseconds. A native decimal rate `r` over `h` hours becomes `r × 10,000 × 8 / h` basis points per eight hours. Simple APR in percent is `bps × 3 × 365 / 100`. The heat scale changes at absolute 0.1, 1 and 3 bps, with separate colors for each sign. Basis is `(mark / index − 1) × 10,000` bps. The range is the highest minus lowest usable rate, or null with fewer than two venues. The APR view shows that range in percentage points.

The USDT symbol is a comparison key. Kraken uses USD perpetuals, Hyperliquid uses the native coin and oracle, and Coinbase uses USDC linear Global Derivatives perpetuals. The other feeds use linear USDT contracts. Kraken and Hyperliquid use the next UTC hour boundary and Coinbase the next eight-hour boundary as estimates. Binance uses an eight-hour default for contracts absent from funding adjustments. HTX uses the latest one-minute mark candle and, when needed, the previous funding timestamp for the interval. Quotes may mix current, last and projected rates. No FX, depeg, execution costs, borrow rates or future funding changes are modeled. Annualization assumes the rate stays constant.

## Preview a carry pair

```sh
npx multi-exchange-funding-matrix-widget plan-carry --fixture --symbol SOL/USDT --long binance --short bybit --size 0.1
```

The planner creates two limit templates for the same base quantity. Its gross spread is the short rate minus the long rate. Remove `--fixture` for a keyless preview at current marks. Gate.io, HTX and KuCoin require whole contracts. The planner converts contract sizes using public metadata. Check instrument eligibility, tick and lot sizes, margin mode, leverage, trading permissions and existing positions before trading. Orders can be rejected by the exchange.

**Live orders involve real financial risk.** The CLI requires `--live`, `--buy-limit` and `--sell-limit` with explicit prices, a fresh public snapshot and both sets of environment credentials. Fixtures are rejected. The library's `carry(pair, { live: true })` also requires `pair.buyLimit` and `pair.sellLimit`. The pure `planCarry` function never submits orders. Limits must be within 2% of the mark. The two legs are submitted sequentially. An acknowledgement does not establish a fill. One leg may fill alone, leaving directional exposure. There is no automatic unwind or retry.

Use the uppercase venue identifier with suffixes `_API_KEY` and `_API_SECRET` (for example `BINANCE_API_KEY` and `BINANCE_API_SECRET`). OKX, KuCoin and Bitget also need `_PASSPHRASE`. Coinbase takes a CDP key name and private key. Hyperliquid uses `HYPERLIQUID_ACCOUNT_ADDRESS` and `HYPERLIQUID_PRIVATE_KEY` instead. Keep credentials in the Node process environment only. Use trading-only permissions and avoid withdrawal access.

Hard limits use base size times the greater of mark or limit price, counting both legs in nominal USD-equivalent quote units. The maximum is 100 per order, 150 per process session, 300 per rolling 24 hours and four potentially open orders. These limits cover orders recorded in this local journal. Other trading activity is outside their scope.

The journal at `~/.funding-matrix/orders.json` reserves both legs under an exclusive lock before sending. Keep it private and use a single persistent home directory. A successful placement returns a local `ref` for each order. This command previews cancellation.

```sh
npx multi-exchange-funding-matrix-widget cancel --ref JOURNAL_REF
```

Replace the placeholder with a recorded reference. Only `--live` sends cancellation, and only for an owned order with matching account fingerprint. The ESM equivalent is `cancel(ref, { live: true })`.

After an interruption, check both exchange accounts for orders, fills and residual positions before further action. A pending submission blocks new pairs. Cancellation acknowledgements still count toward the open cap. To reconcile, stop all local writers, back up the journal and confirm terminal state on the exchange. Set only the verified entry's `status` to `closed` to free its slot while retaining daily spend. Never delete reservations to retry. Clear a stale `lock` directory only after confirming the writer has exited and reconciling its activity.

## SDKs

The Siebly SDKs are easy to use because their typed clients describe venue-specific parameters, sign private requests and handle WebSocket reconnects for streaming consumers. This widget polls REST snapshots. It leaves SDK broker, referral and builder attribution in place.

| Venue ID | npm | GitHub |
| --- | --- | --- |
| htx | [@siebly/htx-api](https://www.npmjs.com/package/@siebly/htx-api) | [sieblyio/htx-api](https://github.com/sieblyio/htx-api) |
| hyperliquid | [@siebly/hyperliquid-api](https://www.npmjs.com/package/@siebly/hyperliquid-api) | [sieblyio/hyperliquid-api](https://github.com/sieblyio/hyperliquid-api) |
| kraken | [@siebly/kraken-api](https://www.npmjs.com/package/@siebly/kraken-api) | [sieblyio/kraken-api](https://github.com/sieblyio/kraken-api) |
| binance | [binance](https://www.npmjs.com/package/binance) | [sieblyio/binance](https://github.com/sieblyio/binance) |
| bitget | [bitget-api](https://www.npmjs.com/package/bitget-api) | [sieblyio/bitget-api](https://github.com/sieblyio/bitget-api) |
| bybit | [bybit-api](https://www.npmjs.com/package/bybit-api) | [sieblyio/bybit-api](https://github.com/sieblyio/bybit-api) |
| coinbase | [coinbase-api](https://www.npmjs.com/package/coinbase-api) | [sieblyio/coinbase-api](https://github.com/sieblyio/coinbase-api) |
| gateio | [gateio-api](https://www.npmjs.com/package/gateio-api) | [sieblyio/gateio-api](https://github.com/sieblyio/gateio-api) |
| kucoin | [kucoin-api](https://www.npmjs.com/package/kucoin-api) | [sieblyio/kucoin-api](https://github.com/sieblyio/kucoin-api) |
| okx | [okx-api](https://www.npmjs.com/package/okx-api) | [sieblyio/okx-api](https://github.com/sieblyio/okx-api) |

## Develop and verify

```sh
npm ci
npm run typecheck
npm run build
npm run lint
npm test
npm run verify:package
```

The build produces both widget formats and declarations in `dist/`. Run `node dist/cli.js serve --fixture` from a checkout. Offline tests exercise real SDK signing against mocked transports with ephemeral credentials. Package verification packs, inspects, installs and typechecks a temporary consumer.

`npm run test:live` fails closed by default. `RUN_LIVE_TESTS=1 npm run test:live` contacts all ten public feeds for BTC, prints per-venue PASS/FAIL and exits nonzero on any failure. It uses no credentials and places no orders. Regional restrictions and exchange outages can affect results.

[MIT license](LICENSE)
