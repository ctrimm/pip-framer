// Renders Pip with react-dom/server for every species × mode under both the
// preview and the editor-canvas render targets. Framer renders pages on the
// server and in its canvas, so a crash here is a crash in Framer.
//   node ssr-check.mjs   → exits non-zero on any error
import * as esbuild from "esbuild"
import { fileURLToPath } from "node:url"
import path from "node:path"
import fs from "node:fs"
import os from "node:os"
import { createRequire } from "node:module"

const here = path.dirname(fileURLToPath(import.meta.url))
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pip-ssr-"))
const entry = path.join(here, "src", "_ssr-entry.tsx")
fs.writeFileSync(
    entry,
    `import * as React from "react"
import { renderToString } from "react-dom/server"
import Pip from "../../component/Pip"
export function run() {
  const out: any[] = []
  for (const rt of ["PREVIEW", "CANVAS"]) {
    ;(globalThis as any).__RENDER_TARGET__ = rt
    for (const species of ["dog", "cat", "goldfish"]) for (const mode of ["inline", "pod"]) for (const stage of ["auto", "grown"]) {
      try { const html = renderToString(<Pip species={species as any} mode={mode as any} stage={stage as any} />); out.push({ rt, species, mode, stage, ok: true, bytes: html.length }) }
      catch (e) { out.push({ rt, species, mode, stage, ok: false, error: String((e as any)?.stack || e).slice(0, 600) }) }
    }
  }
  return out
}
`
)
try {
    await esbuild.build({
        entryPoints: [entry],
        bundle: true,
        platform: "node",
        format: "cjs",
        jsx: "automatic",
        outfile: path.join(tmp, "ssr.cjs"),
        alias: { framer: path.join(here, "shim", "framer.tsx") },
        nodePaths: [path.join(here, "node_modules")],
        define: { "process.env.NODE_ENV": '"production"' },
        logLevel: "error",
    })
} finally {
    fs.rmSync(entry)
}
const results = createRequire(import.meta.url)(path.join(tmp, "ssr.cjs")).run()
const failed = results.filter((r) => !r.ok)
for (const f of failed) console.log("FAIL", f.rt, f.species, f.mode, f.stage, "\n", f.error)
console.log(`${results.length - failed.length}/${results.length} server renders ok`)
fs.writeFileSync(path.join(here, "ssr-results.json"), JSON.stringify({ ranAt: new Date().toISOString(), results }, null, 2) + "\n")
process.exit(failed.length ? 1 : 0)
