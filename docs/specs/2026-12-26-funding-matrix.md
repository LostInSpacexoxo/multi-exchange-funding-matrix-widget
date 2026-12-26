# Funding matrix v0.1.0

## Goal
Deliver a typed Node ESM library and CLI plus a dependency-free browser widget for comparing perpetual funding and planning a matched long/short across venues.

## Decisions
- Use the ten named SDKs for keyless market data and preserve their order defaults. Isolate missing instruments and failed calls. Report settlement units explicitly and normalize with simple annualization.
- Limit snapshot waits to 17 seconds and share market-wide calls per snapshot. Show native instruments, including USD and USDC equivalents of the USDT comparison keys.
- Serve a read-only loopback proxy and labelled deterministic fixtures. Keep credentials and trading in Node only.
- Preview a matched pair by default. Require explicit live intent, environment credentials, enforceable sizing, hard limits and durable local ownership tracking before submission. Fail closed on ambiguous state. Count at most 100 per order, 150 per process and 300 per rolling day in nominal quote units. Reserve up to four open orders and retain ambiguous cancellations until manually reconciled. Use local references and account fingerprints for cancellation.

## Acceptance criteria
- Matrix includes rates, timing, prices, basis, heat buckets and per-symbol ranges across ten venues.
- Script, automatic and iframe embeds support selection, themes, refresh, fallback and APR/8h views. CLI supports matrix, serve and plan-carry.
- Package includes working CLI, ESM, types, browser bundles, demo, license and usage including attribution and live risks.

## Test plan
Use offline unit, browser, proxy, planner and signed SDK transport tests. Check typecheck, lint, build, package installation and the disabled live-test gate. Keep production APIs and orders out of development verification.
