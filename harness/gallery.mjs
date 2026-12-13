// Captures marketplace gallery images from the working component in the harness.
//   node build.mjs && node gallery.mjs
// Writes marketplace/00-cover.png, 01-species.png, 02-care.png, 03-stages.png,
// 04-pod.png, 06-start-here.png and demo.gif. (05-controls is the Framer
// properties panel and must be captured in Framer.)
import { createRequire } from "node:module"
import { fileURLToPath } from "node:url"
import { execFileSync } from "node:child_process"
import path from "node:path"
import fs from "node:fs"
import os from "node:os"
import { serve } from "./serve.mjs"

const { chromium } = createRequire(import.meta.url)("playwright")
const here = path.dirname(fileURLToPath(import.meta.url))
const out = path.join(here, "..", "marketplace")
const { srv, url } = await serve(path.join(here, "dist"))
const browser = await chromium.launch()
const AT = encodeURIComponent("2026-11-29T14:00:00")
const ctxOpts = { viewport: { width: 1440, height: 900 }, timezoneId: "America/New_York" }

async function demo() {
    const ctx = await browser.newContext(ctxOpts)
    // Skip first-visit greetings so the captures show the pets themselves
    await ctx.addInitScript(() => {
        const now = Date.now()
        for (const id of ["demo-hero", "demo-pod", "demo-dog", "demo-cat", "demo-goldfish", "demo-stage-baby", "demo-stage-kid", "demo-stage-grown"]) {
            const day = new Date(now)
            const key = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}-${String(day.getDate()).padStart(2, "0")}`
            localStorage.setItem(`pip-pet:${id}`, JSON.stringify({ v: 1, meters: { snacks: 62, play: 74, rest: 85 }, care: 40, lastSeen: now, lastDay: key, dismissed: false, napping: false, lastCareAt: 0, firstSeen: now - 86400000 * 9 }))
        }
    })
    const page = await ctx.newPage()
    await page.goto(`${url}/demo.html?qa=1&at=${AT}`)
    await page.waitForFunction(() => (window.__pip || []).length >= 8)
    await page.waitForTimeout(800)
    return { ctx, page }
}

// 00 cover (hero, mid-hop) + 04 pod
{
    const { ctx, page } = await demo()
    await page.mouse.move(1000, 300)
    await page.waitForTimeout(600)
    await page.evaluate(() => window.__pip.find((h) => h.id === "demo-hero").tap())
    await page.waitForTimeout(90)
    await page.screenshot({ path: path.join(out, "00-cover.png") })
    await page.evaluate(() => window.scrollTo(0, 420))
    await page.waitForTimeout(400)
    await page.screenshot({ path: path.join(out, "04-pod.png") })
    // 01 species row
    await page.evaluate(() => document.getElementById("species").scrollIntoView())
    await page.mouse.move(700, 500)
    await page.waitForTimeout(1500)
    await page.locator("#species").screenshot({ path: path.join(out, "01-species.png") })
    // 03 stages
    await page.evaluate(() => document.getElementById("stages").scrollIntoView())
    await page.waitForTimeout(500)
    await page.locator("#stages").screenshot({ path: path.join(out, "03-stages.png") })
    await ctx.close()
}

// 02 care close-up, mid-feed
{
    const { ctx, page } = await demo()
    await page.evaluate(() => window.__pip.find((h) => h.id === "demo-hero").setMeters({ snacks: 22, play: 58, rest: 70 }))
    await page.waitForTimeout(300)
    await page.evaluate(() => window.__pip.find((h) => h.id === "demo-hero").feed())
    await page.waitForTimeout(1350)
    const hero = page.locator("header > div").nth(1)
    await hero.screenshot({ path: path.join(out, "02-care.png") })
    await ctx.close()
}

// 06 start here
{
    const ctx = await browser.newContext(ctxOpts)
    const page = await ctx.newPage()
    await page.goto(`${url}/start-here.html`)
    await page.screenshot({ path: path.join(out, "06-start-here.png") })
    await ctx.close()
}

// demo.gif: a feed + play moment on the hero dog
{
    const { ctx, page } = await demo()
    const hero = page.locator("header > div").nth(1)
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pipgif-"))
    await page.mouse.move(1100, 250)
    let f = 0
    const grab = async (n, gap) => {
        for (let i = 0; i < n; i++) {
            await hero.screenshot({ path: path.join(tmp, `f${String(f++).padStart(3, "0")}.png`) })
            await page.waitForTimeout(gap)
        }
    }
    await grab(6, 60)
    await page.evaluate(() => window.__pip.find((h) => h.id === "demo-hero").feed())
    await grab(30, 40)
    await page.evaluate(() => window.__pip.find((h) => h.id === "demo-hero").play())
    await grab(50, 40)
    await ctx.close()
    execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-framerate", "12", "-i", path.join(tmp, "f%03d.png"), "-vf", "fps=12,scale=340:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=128[p];[b][p]paletteuse=dither=bayer", path.join(out, "demo.gif")])
    fs.rmSync(tmp, { recursive: true })
}

await browser.close()
srv.close()
console.log("Gallery written to marketplace/")
