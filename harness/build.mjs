// Bundles the harness pages with esbuild. `framer` resolves to ./shim/framer.tsx.
import * as esbuild from "esbuild"
import { fileURLToPath } from "node:url"
import path from "node:path"
import fs from "node:fs"

const here = path.dirname(fileURLToPath(import.meta.url))
const entries = ["fixture", "demo", "start-here", "controls"]
fs.mkdirSync(path.join(here, "dist"), { recursive: true })

const opts = {
    entryPoints: Object.fromEntries(entries.map((e) => [e, path.join(here, "src", `${e}.tsx`)])),
    bundle: true,
    outdir: path.join(here, "dist"),
    format: "iife",
    target: "es2020",
    jsx: "automatic",
    alias: { framer: path.join(here, "shim", "framer.tsx") },
    nodePaths: [path.join(here, "node_modules")],
    define: { "process.env.NODE_ENV": '"production"' },
    minify: false,
    logLevel: "info",
}
for (const e of entries) fs.copyFileSync(path.join(here, "pages", `${e}.html`), path.join(here, "dist", `${e}.html`))
// Sprite atlases are served locally so QA never depends on the network
const atlasDir = path.join(here, "..", "art", "atlas")
if (fs.existsSync(atlasDir)) {
    fs.mkdirSync(path.join(here, "dist", "atlas"), { recursive: true })
    for (const f of fs.readdirSync(atlasDir)) if (f.endsWith(".webp")) fs.copyFileSync(path.join(atlasDir, f), path.join(here, "dist", "atlas", f))
}

if (process.argv.includes("--serve")) {
    const ctx = await esbuild.context(opts)
    const { port } = await ctx.serve({ servedir: path.join(here, "dist"), port: 8787 })
    console.log(`Harness at http://localhost:${port}/fixture.html`)
} else {
    await esbuild.build(opts)
}
