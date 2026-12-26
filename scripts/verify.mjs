import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"

const { name, devDependencies } = JSON.parse(await readFile("package.json", "utf8"))
const dir = await mkdtemp(join(tmpdir(), "matrix-package-"))
const exec = (file, args, cwd = dir) =>
  execFileSync(file, args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] })
try {
  const [pack] = JSON.parse(exec("npm", ["pack", "--json", "--pack-destination", dir], process.cwd()))
  const tarball = join(dir, pack.filename)
  const files = exec("tar", ["-tzf", tarball]).trim().split("\n")
  for (const path of files) {
    assert.match(
      path,
      /^package\/(?:package\.json|README\.md|LICENSE|demo\/index\.html|dist\/[a-z]+\.(?:m?js|d\.ts))$/,
    )
    assert.doesNotMatch(path, /test|spec|coverage|journal\.json/i)
    const body = exec("tar", ["-xOzf", tarball, path])
    const forbidden =
      /\/workspace\b|\/home\/box\b|-----BEGIN [^-]*PRIVATE KEY|\b(?:gh[pousr]_|github_pat_|npm_|sk-)[\w-]{20,}|\bAKIA[A-Z\d]{16}|(?:api[_-]?(?:secret|key)|access[_-]?token|password|passphrase|private[_-]?key)["']?\s*[:=]\s*["'][^"'\n]{6,}["']|\b0x[\da-f]{64}\b/i
    if (path.startsWith("package/dist/")) assert.doesNotMatch(body, /\b(?:node:test|jsdom|nock)\b/i)
    if (forbidden.test(body)) throw Error(`Suspicious content in ${path}`)
  }
  for (const file of [
    "dist/index.d.ts",
    "dist/cli.js",
    "dist/widget.js",
    "dist/widget.mjs",
    "demo/index.html",
    "LICENSE",
  ])
    assert.ok(files.includes(`package/${file}`))
  console.log("Inspected", files.length, "tarball entries")
  await writeFile(
    join(dir, "package.json"),
    JSON.stringify({ name: "matrix-consumer", type: "module", private: true }),
  )
  exec("npm", [
    "install",
    "--ignore-scripts",
    "--no-fund",
    "--no-audit",
    tarball,
    `@types/node@${devDependencies["@types/node"]}`,
  ])
  assert.match(exec(join(dir, "node_modules", ".bin", name), ["--help"]), /plan-carry/)
  exec(process.execPath, [
    "--input-type=module",
    "-e",
    `
 import {fixtureMatrix,venues} from '${name}'
 import {mount} from '${name}/widget'
 if(venues.length!==10||fixtureMatrix().source!=='fixture'||typeof mount!=='function')process.exit(1)`,
  ])
  await writeFile(
    join(dir, "consumer.ts"),
    `
 import {fixtureMatrix, type Matrix, planCarry,createMatrixServer} from '${name}'
 import {mount, type WidgetOptions} from '${name}/widget'
 const data:Matrix=fixtureMatrix()
 planCarry(data,{symbol:'SOL/USDT',long:'binance',short:'bybit',size:0.1})
 const options:WidgetOptions={theme:'dark'}
 mount('#host',options).destroy()
 createMatrixServer({fixture:true}).close()
 `,
  )
  execFileSync(
    resolve("node_modules/.bin/tsc"),
    ["--noEmit", "--strict", "--target", "ES2022", "--module", "NodeNext", "consumer.ts"],
    { cwd: dir, stdio: "inherit" },
  )
  console.log("Clean install, CLI, ESM and consumer types passed")
} finally {
  await rm(dir, { recursive: true, force: true })
}
