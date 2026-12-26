import { chmod } from "node:fs/promises"
import { build } from "esbuild"

const common = {
  entryPoints: ["src/widget.ts"],
  bundle: true,
  platform: "browser",
  target: "es2020",
  minify: true,
}
await build({
  ...common,
  outfile: "dist/widget.js",
  format: "iife",
  globalName: "SieblyFundingMatrixWidget",
})
await build({ ...common, outfile: "dist/widget.mjs", format: "esm" })
await chmod("dist/cli.js", 0o755)
