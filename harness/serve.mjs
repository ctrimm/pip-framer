// Tiny static server for dist/ (used by qa.mjs).
import http from "node:http"
import fs from "node:fs"
import path from "node:path"
const types = { ".html": "text/html", ".js": "text/javascript", ".png": "image/png", ".json": "application/json", ".webp": "image/webp" }
export function serve(dir, port = 0) {
    return new Promise((resolve) => {
        const srv = http.createServer((req, res) => {
            const p = path.join(dir, decodeURIComponent(new URL(req.url, "http://x").pathname))
            if (!p.startsWith(dir) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) {
                res.writeHead(404)
                return res.end()
            }
            res.writeHead(200, { "content-type": types[path.extname(p)] || "application/octet-stream" })
            fs.createReadStream(p).pipe(res)
        })
        srv.listen(port, "127.0.0.1", () => resolve({ srv, url: `http://127.0.0.1:${srv.address().port}` }))
    })
}
