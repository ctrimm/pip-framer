// Pip QA — runs the 12 gates of AGENT_INSTRUCTIONS §5 in headless Chromium and
// writes harness/qa-results.json plus screenshots in harness/screenshots/.
//
//   cd harness && npm install && npm run qa
//
import { createRequire } from "node:module"
import { fileURLToPath } from "node:url"
import path from "node:path"
import fs from "node:fs"
import { serve } from "./serve.mjs"

const { chromium } = createRequire(import.meta.url)("playwright")
const here = path.dirname(fileURLToPath(import.meta.url))
const shots = path.join(here, "screenshots")
fs.mkdirSync(shots, { recursive: true })
const { srv, url } = await serve(path.join(here, "dist"))
const browser = await chromium.launch()
const results = []
const extra = {}
const started = new Date().toISOString()
const DAY = "2026-11-29T14:00:00" // a mid-afternoon local time, outside the night window
const H = 3600 * 1000

function record(gate, name, pass, evidence) {
    results.push({ gate, name, pass: !!pass, evidence })
    console.log(`${pass ? "PASS" : "FAIL"}  ${gate}. ${name}`)
    if (!pass) console.log("      ", JSON.stringify(evidence))
}
const enc = (o) => encodeURIComponent(JSON.stringify(o))

async function newCtx({ reduced = false, viewport = { width: 1280, height: 800 } } = {}) {
    return browser.newContext({ viewport, reducedMotion: reduced ? "reduce" : "no-preference", timezoneId: "America/New_York" })
}
async function openIn(ctx, query) {
    const page = await ctx.newPage()
    const errors = []
    page.on("console", (m) => m.type() === "error" && errors.push(m.text()))
    page.on("pageerror", (e) => errors.push(String(e)))
    await page.goto(`${url}/${query}`)
    await page.waitForFunction(() => (window.__pip || []).length > 0, null, { timeout: 10000 }).catch(() => {})
    await page.waitForTimeout(250)
    return { page, errors }
}
async function open(query, opts) {
    const ctx = await newCtx(opts)
    const o = await openIn(ctx, query)
    return { ctx, ...o }
}
const fixture = (pets, at = DAY) => `fixture.html?qa=1&at=${encodeURIComponent(at)}&pets=${enc(pets)}`

// ── Gate 1: 3 species × 3 stages render, no console errors ──
{
    const pets = []
    for (const species of ["dog", "cat", "goldfish"]) for (const stage of ["baby", "kid", "grown"]) pets.push({ species, stage, petId: `${species}-${stage}`, petName: `${species} ${stage}`, w: 220, h: 250, greeting: "" })
    const o = await open(fixture(pets), { viewport: { width: 1280, height: 900 } })
    await o.page.waitForTimeout(800)
    const r = await o.page.evaluate(() =>
        Array.from(document.querySelectorAll(".pet-slot svg[data-stage]")).map((svg) => {
            const pos = svg.querySelector("[data-pos]")
            const box = pos.getBBox()
            const imgs = Array.from(pos.querySelectorAll("image"))
            return {
                stage: svg.getAttribute("data-stage"),
                shapes: pos.querySelectorAll("image,ellipse,circle,path").length,
                w: +box.width.toFixed(1),
                h: +box.height.toFixed(1),
                atlas: (imgs[0]?.getAttribute("href") || "").split("/").pop(),
                layers: imgs.length,
                loaded: imgs.every((im) => im.getBBox().width > 0),
                eyes: pos.querySelectorAll("[data-eye]").length,
            }
        })
    )
    await o.page.screenshot({ path: path.join(shots, "gate01-species-stages.png"), fullPage: true })
    await o.ctx.close()
    const stagesOk = r.every((x, i) => x.stage === ["baby", "kid", "grown"][i % 3] && x.shapes > 5)
    // Feature-per-stage: each stage draws from its own rendered atlas (collar, stripes, ruff, fancy tail)
    const cat = r.slice(3, 6)
    const atlases = r.map((x) => x.atlas)
    const featureOk = new Set(atlases).size === 9 && r.every((x, i) => x.atlas === `${pets[i].species}-${pets[i].stage}.webp` && x.layers >= (pets[i].species === "goldfish" ? 3 : 4) && x.eyes >= 1)
    record(1, "All 3 species × 3 stages render with no console errors", stagesOk && featureOk && r.length === 9 && o.errors.length === 0, {
        rendered: r.length,
        perPet: r.map((x, i) => ({ pet: pets[i].petId, stage: x.stage, shapes: x.shapes })),
        atlasPerPet: atlases,
        layersPerPet: r.map((x) => x.layers),
        consoleErrors: o.errors,
        screenshot: "screenshots/gate01-species-stages.png",
    })
}

// ── Gate 2: pupils track, blink runs, tap squashes + happy face ──
{
    const o = await open(fixture([{ species: "dog", petId: "g2", greeting: "" }]))
    const box = await o.page.locator(".pet-slot svg[data-stage]").boundingBox()
    const pupil = () => o.page.evaluate(() => document.querySelector("[data-pupil]").getAttribute("transform"))
    await o.page.mouse.move(2, box.y + box.height / 2)
    await o.page.waitForTimeout(400)
    const left = await pupil()
    await o.page.mouse.move(1270, box.y + box.height / 2)
    await o.page.waitForTimeout(400)
    const right = await pupil()
    const dxOf = (t) => parseFloat(/translate\(([-\d.]+)/.exec(t || "")?.[1] || "0")
    // The pet may face either way; compare screen-space direction
    const face = await o.page.evaluate(() => window.__pip[0].pos().face)
    const leftScreen = dxOf(left) * face
    const rightScreen = dxOf(right) * face
    // Blink: watch the eye transform for 8 s
    const blinks = await o.page.evaluate(
        () =>
            new Promise((res) => {
                let n = 0
                let was = false
                const t0 = performance.now()
                const f = () => {
                    const e = document.querySelector("[data-eye]")
                    const closed = !!e && (e.getAttribute("transform") || "").includes("scale(1,0.1)")
                    if (closed && !was) n++
                    was = closed
                    performance.now() - t0 < 8000 ? requestAnimationFrame(f) : res(n)
                }
                f()
            })
    )
    // Tap: squash (motion transform) and happy face
    await o.page.mouse.move(box.x + box.width / 2, box.y + box.height * 0.8)
    const tap = await o.page.evaluate(
        () =>
            new Promise((res) => {
                const svg = document.querySelector(".pet-slot svg[data-stage]")
                const g = svg.querySelector("[data-pos] > g")
                document.querySelector(".pet-slot button[aria-label]").click()
                let minScaleY = 1
                let happy = false
                const t0 = performance.now()
                const f = () => {
                    const m = /scaleY\(([\d.]+)\)|scale\(([\d.]+),\s*([\d.]+)\)/.exec(g.style.transform || "")
                    const sy = m ? parseFloat(m[1] || m[3]) : 1
                    minScaleY = Math.min(minScaleY, sy)
                    happy = happy || svg.getAttribute("data-happy") === "1"
                    performance.now() - t0 < 600 ? requestAnimationFrame(f) : res({ minScaleY, happy, transformSample: g.style.transform })
                }
                f()
            })
    )
    await o.ctx.close()
    // Part-level animation: dog tongue pants, cat whiskers twitch, fish bubbles leave the mouth
    const o2 = await open(fixture([{ species: "dog", petId: "g2d", greeting: "" }, { species: "cat", petId: "g2c", greeting: "" }, { species: "goldfish", petId: "g2f", greeting: "" }]))
    const parts = await o2.page.evaluate(
        () =>
            new Promise((res) => {
                const svgs = Array.from(document.querySelectorAll(".pet-slot svg[data-stage]"))
                const [dog, cat, fish] = svgs
                const tongueK = new Set()
                const whiskerAngles = new Set()
                let maxWhisker = 0
                const spawns = []
                const seen = new Set()
                const t0 = performance.now()
                const f = () => {
                    const tg = dog.querySelector("[data-tongue]")
                    if (tg) tongueK.add(tg.getAttribute("data-k"))
                    for (const w of cat.querySelectorAll("[data-whisker]")) {
                        const m = /rotate\(([-\d.]+)/.exec(w.getAttribute("transform") || "")
                        if (m) {
                            whiskerAngles.add(m[1])
                            maxWhisker = Math.max(maxWhisker, Math.abs(parseFloat(m[1])))
                        }
                    }
                    const sp = fish.querySelector("[data-mx]")
                    const pos = window.__pip[2].pos()
                    fish.querySelectorAll("[data-bubble]").forEach((b, i) => {
                        const alive = b.getAttribute("opacity") !== "0"
                        if (alive && !seen.has(i)) {
                            seen.add(i)
                            const mx = pos.x + Number(sp.getAttribute("data-mx")) * pos.face
                            const my = pos.y + Number(sp.getAttribute("data-my"))
                            spawns.push(Math.hypot(Number(b.getAttribute("cx")) - mx, Number(b.getAttribute("cy")) - my))
                        } else if (!alive) seen.delete(i)
                    })
                    performance.now() - t0 < 7000 ? requestAnimationFrame(f) : res({ tongueValues: tongueK.size, whiskerValues: whiskerAngles.size, maxWhisker, bubbleSpawnDistances: spawns.map((d) => +d.toFixed(1)), mouthAnchor: !!sp })
                }
                f()
            })
    )
    await o2.ctx.close()
    const partsPass = parts.tongueValues > 10 && parts.whiskerValues > 10 && parts.maxWhisker > 4 && parts.mouthAnchor && parts.bubbleSpawnDistances.length >= 1 && parts.bubbleSpawnDistances.every((d) => d < 6)
    const pass = leftScreen < -0.5 && rightScreen > 0.5 && blinks >= 1 && tap.minScaleY < 0.95 && tap.happy && partsPass
    record(2, "Pupils track the cursor; blink cycle runs; tap produces squash + happy face; tongue pants, whiskers twitch, bubbles leave the fish's mouth", pass, {
        parts,
        pupilOffsetCursorLeft: +leftScreen.toFixed(2),
        pupilOffsetCursorRight: +rightScreen.toFixed(2),
        pupilTravelClampUnits: 1.5,
        blinksIn8s: blinks,
        tap: { minScaleY: +tap.minScaleY.toFixed(3), happyFace: tap.happy },
    })
}

// ── Gate 3: Feed / Play / Nap effects ──
{
    const o = await open(fixture([{ species: "dog", petId: "g3a", greeting: "" }, { species: "cat", petId: "g3b", greeting: "" }, { species: "goldfish", petId: "g3c", greeting: "" }]))
    const r = await o.page.evaluate(async () => {
        const wait = (ms) => new Promise((r) => setTimeout(r, ms))
        const out = {}
        for (const [i, h] of window.__pip.entries()) {
            h.setMeters({ snacks: 40, play: 40, rest: 60 })
            const before = h.getState().meters
            h.feed()
            const after = h.getState().meters
            const act0 = h.activity()
            await wait(3100)
            const actDone = h.activity()
            out[h.species] = { feedDelta: after.snacks - before.snacks, feedActivity: act0, feedEndedBy3s: actDone === null }
        }
        // Play on the dog: ~5 s vignette
        const dog = window.__pip[0]
        const b = dog.getState().meters
        dog.play()
        const a = dog.getState().meters
        await wait(4500)
        const at45 = dog.activity()
        await wait(1000)
        const at55 = dog.activity()
        out.play = { playDelta: a.play - b.play, restDelta: a.rest - b.rest, activeAt4500ms: at45, activeAt5500ms: at55 }
        // Play again ends early
        dog.play()
        await wait(300)
        dog.play()
        out.playEndsEarly = dog.activity() === null
        // Nap toggles sleep; an hour asleep recovers Rest
        const cat = window.__pip[1]
        cat.setMeters({ rest: 40, snacks: 80, play: 80 })
        cat.nap()
        const asleep = cat.isAsleep()
        cat.tick()
        window.__PIP_QA__.offset += 3600 * 1000
        cat.tick()
        const m = cat.getState().meters
        cat.nap()
        out.nap = { asleepAfterNap: asleep, restAfter1h: +m.rest.toFixed(2), snacksAfter1h: +m.snacks.toFixed(2), awakeAfterSecondNap: !cat.isAsleep() }
        return out
    })
    await o.page.screenshot({ path: path.join(shots, "gate03-after-care.png") })
    await o.ctx.close()
    const feedOk = ["dog", "cat", "goldfish"].every((s) => Math.abs(r[s].feedDelta - 35) <= 1 && r[s].feedActivity === "feed" && r[s].feedEndedBy3s)
    const playOk = Math.abs(r.play.playDelta - 35) <= 1 && Math.abs(r.play.restDelta + 5) <= 0.1 && r.play.activeAt4500ms === "play" && r.play.activeAt5500ms === null && r.playEndsEarly
    const napOk = r.nap.asleepAfterNap && Math.abs(r.nap.restAfter1h - 52) <= 0.5 && Math.abs(r.nap.snacksAfter1h - 78) <= 0.5 && r.nap.awakeAfterSecondNap
    record(3, "Feed +35 with eating animation; Play +35 over ~5 s; Nap toggles sleep and Rest recovery", feedOk && playOk && napOk, r)
}

// ── Gate 4: decay math with an injected clock, every speed, plus asleep recovery ──
{
    const o = await open(fixture([{ species: "dog", petId: "g4", nightSleep: false, greeting: "" }]))
    const r = await o.page.evaluate(() => {
        const { decay, SPEEDS } = window.__pipLib
        const start = { snacks: 80, play: 80, rest: 80 }
        const pure = {}
        for (const [k, sp] of Object.entries(SPEEDS)) {
            pure[k] = { awake2h: decay(start, 2, false, sp), asleep2h: decay(start, 2, true, sp) }
        }
        // Live: the running component under the injected clock (Normal)
        const h = window.__pip[0]
        h.setMeters({ ...start })
        h.tick()
        window.__PIP_QA__.offset += 2 * 3600 * 1000
        h.tick()
        return { pure, live: h.getState().meters }
    })
    await o.ctx.close()
    const near = (a, b) => Math.abs(a - b) < 0.05
    let pass = true
    const expect = {}
    for (const [k, sp] of Object.entries({ chill: 0.5, normal: 1, needy: 2 })) {
        const e = { awake2h: { snacks: 80 - 8 * sp, play: 80 - 6 * sp, rest: 80 - 10 * sp }, asleep2h: { snacks: 80 - 4 * sp, play: 80 - 3 * sp, rest: Math.min(100, 80 + 24 * sp) } }
        expect[k] = e
        for (const mode of ["awake2h", "asleep2h"]) for (const m of ["snacks", "play", "rest"]) if (!near(r.pure[k][mode][m], e[mode][m])) pass = false
    }
    const liveOk = Math.abs(r.live.snacks - 72) < 0.1 && Math.abs(r.live.play - 74) < 0.1 && Math.abs(r.live.rest - 70) < 0.1
    record(4, "Decay math: rates per hour at Chill/Normal/Needy, asleep recovery, live injected clock", pass && liveOk, { expected: expect, measured: r.pure, liveNormal2hFrom80: r.live })
}

// ── Gate 5: persistence round-trip and the 12 h cap ──
{
    const ctx = await newCtx()
    const q = fixture([{ species: "dog", petId: "g5", nightSleep: false, greeting: "" }])
    let o = await openIn(ctx, q)
    const before = await o.page.evaluate(() => {
        const h = window.__pip[0]
        h.setMeters({ snacks: 20, play: 20, rest: 60 })
        h.feed()
        h.play()
        return h.getState()
    })
    await o.page.reload()
    await o.page.waitForFunction(() => (window.__pip || []).length > 0)
    const after = await o.page.evaluate(() => window.__pip[0].getState())
    // Simulate a 24 h absence: rewrite lastSeen from a page without Pip (so no pagehide save
    // overwrites it), then come back
    await o.page.goto(`${url}/start-here.html?qa=1&at=${encodeURIComponent(DAY)}`)
    const away = await o.page.evaluate(() => {
        const key = "pip-pet:g5"
        const s = JSON.parse(localStorage.getItem(key))
        s.meters = { snacks: 90, play: 90, rest: 90 }
        s.lastSeen = window.__PIP_QA__.now() - 24 * 3600 * 1000
        localStorage.setItem(key, JSON.stringify(s))
        return s.meters
    })
    await o.page.goto(`${url}/${q}`)
    await o.page.waitForFunction(() => (window.__pip || []).length > 0)
    const back = await o.page.evaluate(() => window.__pip[0].getState().meters)
    await ctx.close()
    const survived = Math.abs(after.meters.snacks - before.meters.snacks) < 0.2 && Math.abs(after.meters.play - before.meters.play) < 0.2 && after.care === before.care
    // 12 h awake at Normal from 90: snacks 42, play 54, rest 30 (rest dips below 15? no: 90-60 = 30)
    const capped = Math.abs(back.snacks - 42) < 0.3 && Math.abs(back.play - 54) < 0.3 && Math.abs(back.rest - 30) < 0.3
    record(5, "Persistence round-trip survives reload; a 24 h absence decays by the 12 h cap", survived && capped, {
        storageKey: "pip-pet:g5",
        beforeReload: { meters: before.meters, care: before.care },
        afterReload: { meters: after.meters, care: after.care },
        absence: { hours: 24, startMeters: away, afterReturn: back, expected12h: { snacks: 42, play: 54, rest: 30 }, uncapped24hWouldBe: { snacks: 0, play: 18, rest: 0 } },
    })
}

// ── Gate 6: stage thresholds and override ──
{
    const o = await open(fixture([{ species: "cat", petId: "g6a", greeting: "" }, { species: "cat", petId: "g6b", stage: "grown", greeting: "" }]))
    const r = await o.page.evaluate(() => {
        const { stageFor } = window.__pipLib
        const svgs = document.querySelectorAll(".pet-slot svg[data-stage]")
        return {
            thresholds: Object.fromEntries([0, 24, 25, 89, 90, 200].map((c) => [c, stageFor(c)])),
            autoAtCare0: svgs[0].getAttribute("data-stage"),
            overrideGrownAtCare0: svgs[1].getAttribute("data-stage"),
            care: window.__pip[1].getState().care,
        }
    })
    await o.ctx.close()
    const t = r.thresholds
    record(6, "Stage thresholds: 24 → Baby, 25 → Kid, 90 → Grown; override beats Auto", t[24] === "baby" && t[25] === "kid" && t[89] === "kid" && t[90] === "grown" && r.autoAtCare0 === "baby" && r.overrideGrownAtCare0 === "grown" && r.care === 0, r)
}

// ── Gate 7: night window ──
{
    const o = await open(fixture([{ species: "dog", petId: "g7", greeting: "" }], "2026-11-29T23:30:00"))
    const before = await o.page.evaluate(() => ({ asleep: window.__pip[0].isAsleep(), mood: window.__pip[0].mood(), local: new Date(window.__PIP_QA__.now()).toString(), label: document.querySelector(".pet-slot button[aria-label]").getAttribute("aria-label") }))
    await o.page.screenshot({ path: path.join(shots, "gate07-night-asleep.png") })
    await o.page.click(".pet-slot button[aria-label]")
    await o.page.waitForTimeout(300)
    const after = await o.page.evaluate(() => ({ asleep: window.__pip[0].isAsleep(), mood: window.__pip[0].mood() }))
    const o2 = await openIn(o.ctx, fixture([{ species: "dog", petId: "g7b", greeting: "" }], "2026-11-29T14:00:00"))
    const day = await o2.page.evaluate(() => window.__pip[0].isAsleep())
    await o.ctx.close()
    record(7, "Night window: 23:30 local → starts asleep; a click wakes it", before.asleep && before.mood === "asleep" && !after.asleep && !day, { at2330: before, afterClick: after, at1400Asleep: day, window: "22:00–07:00 (defaults)", screenshot: "screenshots/gate07-night-asleep.png" })
}

// ── Gate 8: hidden tab ──
{
    const o = await open(fixture([{ species: "goldfish", petId: "g8", greeting: "" }]))
    await o.page.waitForTimeout(500)
    const setHidden = (hidden) =>
        o.page.evaluate((hidden) => {
            Object.defineProperty(document, "hidden", { configurable: true, get: () => hidden })
            Object.defineProperty(document, "visibilityState", { configurable: true, get: () => (hidden ? "hidden" : "visible") })
            document.dispatchEvent(new Event("visibilitychange"))
        }, hidden)
    const snap = () => o.page.evaluate(() => ({ frames: window.__pip[0].frames(), running: window.__pip[0].loopRunning(), meters: window.__pip[0].getState().meters }))
    const visibleA = await snap()
    await o.page.waitForTimeout(500)
    const visibleB = await snap()
    await setHidden(true)
    const h0 = await snap()
    await o.page.evaluate(() => (window.__PIP_QA__.offset += 3600 * 1000)) // an hour passes while hidden
    await o.page.waitForTimeout(2500)
    const h1 = await snap()
    await setHidden(false)
    await o.page.waitForTimeout(1300)
    const back = await snap()
    await o.ctx.close()
    const pass = visibleB.frames > visibleA.frames && !h0.running && h1.frames === h0.frames && Math.abs(back.meters.snacks - h0.meters.snacks) < 0.01 && back.running && back.frames > h1.frames
    record(8, "Hidden tab: no decay and no animation frames while hidden", pass, {
        framesWhileVisible500ms: visibleB.frames - visibleA.frames,
        framesWhileHidden2500ms: h1.frames - h0.frames,
        snacksWhenHidden: +h0.meters.snacks.toFixed(4),
        snacksAfter1hHiddenThenVisible: +back.meters.snacks.toFixed(4),
        resumed: back.running,
    })
}

// ── Gate 9: reduced motion ──
{
    const o = await open(fixture([{ species: "dog", petId: "g9a", greeting: "" }, { species: "goldfish", petId: "g9b", greeting: "" }]), { reduced: true })
    const r = await o.page.evaluate(async () => {
        const wait = (ms) => new Promise((r) => setTimeout(r, ms))
        const dog = window.__pip[0]
        const fish = window.__pip[1]
        const x0 = dog.pos().x
        const f0 = fish.pos()
        await wait(3000)
        const x1 = dog.pos().x
        const f1 = fish.pos()
        dog.setMeters({ snacks: 40, play: 40 })
        const b = dog.getState().meters
        dog.play()
        const playAct = dog.activity()
        dog.feed()
        const a = dog.getState().meters
        await wait(2000)
        const x2 = dog.pos().x
        dog.tap()
        await wait(500)
        const tapTricks = dog.tricks()
        return { tapTricks, patrolDx: Math.abs(x1 - x0), fishMove: Math.hypot(f1.x - f0.x, f1.y - f0.y), playVignette: playAct, playDelta: a.play - b.play, feedDelta: a.snacks - b.snacks, moveDuringCare: Math.abs(x2 - x1), frames: dog.frames() }
    })
    await o.page.screenshot({ path: path.join(shots, "gate09-reduced-motion.png") })
    await o.ctx.close()
    record(9, "Reduced motion: no patrol, vignette or tap tricks; Feed (and Play's meter effect) still work", r.patrolDx < 0.01 && r.fishMove < 1 && r.playVignette === null && Math.abs(r.playDelta - 35) < 1 && Math.abs(r.feedDelta - 35) < 1 && r.moveDuringCare < 0.01 && r.frames > 0 && r.tapTricks === 0, r)
}

// ── Gate 10: corner pod ──
{
    const ctx = await newCtx()
    const q = fixture([{ species: "cat", petId: "g10", mode: "pod", podCorner: "bottomRight", size: 100, greeting: "" }])
    const o = await openIn(ctx, q)
    const geo = await o.page.evaluate(() => {
        const pod = document.querySelector("[data-pip-pod]")
        const r = pod.getBoundingClientRect()
        return { position: getComputedStyle(pod).position, right: innerWidth - r.right, bottom: innerHeight - r.bottom, w: r.width, h: r.height }
    })
    await o.page.screenshot({ path: path.join(shots, "gate10-pod.png") })
    // Page content outside the pod stays clickable (including just left of the pod)
    await o.page.click("#page-button")
    await o.page.click("#corner-probe")
    await o.page.evaluate(() => window.scrollTo(0, 600))
    const afterScroll = await o.page.evaluate(() => {
        const r = document.querySelector("[data-pip-pod]").getBoundingClientRect()
        return { right: innerWidth - r.right, bottom: innerHeight - r.bottom }
    })
    await o.page.click("[data-pip-pod] button[aria-label^='Hide']")
    await o.page.waitForTimeout(200)
    const goneNow = await o.page.evaluate(() => !document.querySelector("[data-pip-pod]"))
    await o.page.reload()
    await o.page.waitForFunction(() => (window.__pip || []).length > 0)
    await o.page.waitForTimeout(300)
    const goneAfterReload = await o.page.evaluate(() => !document.querySelector("[data-pip-pod]"))
    const clicks = await o.page.evaluate(() => ({ page: window.__clicks || 0, probe: window.__probe || 0 }))
    // Owners can disable the ×
    const o2 = await openIn(ctx, fixture([{ species: "dog", petId: "g10b", mode: "pod", allowHide: false, greeting: "" }]))
    const noX = await o2.page.evaluate(() => !document.querySelector("[data-pip-pod] button[aria-label^='Hide']"))
    await ctx.close()
    const pass = geo.position === "fixed" && Math.abs(geo.right - 16) < 1 && Math.abs(geo.bottom - 16) < 1 && Math.abs(afterScroll.bottom - 16) < 1 && goneNow && goneAfterReload && noX
    record(10, "Pod: fixed position; × hides and the hide persists across reload; page outside stays clickable", pass, { geometry: geo, afterScroll600: afterScroll, hiddenNow: goneNow, hiddenAfterReload: goneAfterReload, pageClicksBeforeHide: "page button + corner probe clicked (Playwright click would throw if covered)", ownerCanDisableX: noX, screenshot: "screenshots/gate10-pod.png" })
}

// ── Gate 11: every §3.5 control changes what it names ──
{
    const ctx = await newCtx()
    const o = await openIn(ctx, `controls.html?qa=1&at=${encodeURIComponent(DAY)}`)
    const probe = (props) =>
        o.page.evaluate(async (props) => {
            const { idx, id } = await window.mount({ greeting: "", ...props })
            await new Promise((r) => setTimeout(r, 400))
            const h = window.__pip[idx]
            const slot = document.getElementById(id)
            const svg = slot.querySelector("svg[data-stage]") || document.querySelector(`[data-pip-pod] svg[data-stage]`)
            const pod = document.querySelectorAll("[data-pip-pod]")
            const lastPod = pod[pod.length - 1]
            const root = slot.firstElementChild
            const habitat = (lastPod && props.mode === "pod" ? lastPod.firstElementChild : root && root.firstElementChild) || null
            const posG = svg && svg.querySelector("[data-pos]")
            const html = (lastPod && props.mode === "pod" ? lastPod.innerHTML : slot.innerHTML)
            // Decay: one injected hour
            h.setMeters({ snacks: 80, play: 80, rest: 80 })
            h.tick()
            window.__PIP_QA__.offset += 3600 * 1000
            h.tick()
            const m = h.getState().meters
            window.__PIP_QA__.offset -= 3600 * 1000
            return {
                stageAttr: svg?.getAttribute("data-stage"),
                hasBowl: !!svg?.querySelector("image[href*='goldfish']"),
                catTail: !!svg?.querySelector("[data-tail][data-kind='cat']"),
                nameplate: habitat ? habitat.textContent : "",
                html,
                posScale: posG ? posG.querySelector("[data-h]")?.getAttribute("data-h") : "",
                podFixed: props.mode === "pod" ? (lastPod ? getComputedStyle(lastPod).position : "none") : "n/a",
                podLeft: lastPod && props.mode === "pod" ? lastPod.style.left : "",
                podRight: lastPod && props.mode === "pod" ? lastPod.style.right : "",
                podWidth: lastPod && props.mode === "pod" ? lastPod.getBoundingClientRect().width : 0,
                hideBtn: !!(lastPod && props.mode === "pod" && lastPod.querySelector("button[aria-label^='Hide']")),
                meters: slot.querySelectorAll("[role=meter]").length,
                buttons: Array.from(slot.querySelectorAll(".pip-btn")).map((b) => b.textContent),
                habitatBg: habitat ? getComputedStyle(habitat).backgroundColor + "|" + getComputedStyle(habitat).backgroundImage + "|" + getComputedStyle(habitat).borderTopWidth : "",
                snacksAfter1h: m.snacks,
                asleep: h.isAsleep(),
                storageKeys: Object.keys(localStorage).filter((k) => k.startsWith("pip-pet:")),
                greetingShown: !!slot.querySelector("[role=status]"),
                greetingText: slot.querySelector("[role=status]")?.textContent || "",
            }
        }, props)
    const night = "2026-11-29T23:30:00"
    const cases = [
        ["species", { species: "dog" }, { species: "goldfish" }, (a, b) => !a.hasBowl && b.hasBowl],
        ["petName", { petName: "Pip" }, { petName: "Waffles" }, (a, b) => a.nameplate.includes("Pip") && b.nameplate.includes("Waffles")],
        ["petId", { petId: "alpha-x" }, { petId: "beta-y" }, (a, b) => a.storageKeys.includes("pip-pet:alpha-x") && b.storageKeys.includes("pip-pet:beta-y")],
        ["mode", { mode: "inline" }, { mode: "pod" }, (a, b) => a.podFixed === "n/a" && b.podFixed === "fixed"],
        ["podCorner", { mode: "pod", podCorner: "bottomRight" }, { mode: "pod", podCorner: "bottomLeft" }, (a, b) => a.podRight === "16px" && b.podLeft === "16px"],
        ["allowHide", { mode: "pod", allowHide: true }, { mode: "pod", allowHide: false }, (a, b) => a.hideBtn && !b.hideBtn],
        ["size", { size: 60 }, { size: 140 }, (a, b) => a.posScale !== b.posScale],
        ["size (pod)", { mode: "pod", size: 60 }, { mode: "pod", size: 140 }, (a, b) => b.podWidth > a.podWidth * 2],
        ["dogColourway", { dogColourway: "golden" }, { dogColourway: "black" }, (a, b) => a.html.includes("#E2B07A") && b.html.includes("#2B2624")],
        ["catColourway", { species: "cat", catColourway: "grey" }, { species: "cat", catColourway: "lilac" }, (a, b) => a.html.includes("#C9C2B8") && b.html.includes("#B8A9B5")],
        ["fishColourway", { species: "goldfish", fishColourway: "orange" }, { species: "goldfish", fishColourway: "pearl" }, (a, b) => a.html.includes("#F08A4B") && b.html.includes("#F6EFE8")],
        ["primaryColor (Custom)", { dogColourway: "custom", primaryColor: "#E9A15B" }, { dogColourway: "custom", primaryColor: "#3366FF" }, (a, b) => !a.html.includes("#3366FF") && b.html.includes("#3366FF")],
        ["secondaryColor (Custom)", { dogColourway: "custom", secondaryColor: "#8A5A35" }, { dogColourway: "custom", secondaryColor: "#22AA44" }, (a, b) => !a.html.includes("#22AA44") && b.html.includes("#22AA44")],
        ["habitatColor", { habitatColor: "#FFF6EA" }, { habitatColor: "#123456" }, (a, b) => a.habitatBg !== b.habitatBg],
        ["habitatStyle", { habitatStyle: "card" }, { habitatStyle: "bare" }, (a, b) => a.habitatBg !== b.habitatBg],
        ["showMeters", { showMeters: true }, { showMeters: false }, (a, b) => a.meters === 3 && b.meters === 0],
        ["visitorButtons", { visitorButtons: "all" }, { visitorButtons: "feedPlay" }, (a, b) => a.buttons.length === 3 && b.buttons.join() === "Feed,Play"],
        ["visitorButtons none", { visitorButtons: "all" }, { visitorButtons: "none" }, (a, b) => a.buttons.length === 3 && b.buttons.length === 0],
        ["decaySpeed", { decaySpeed: "chill", nightSleep: false }, { decaySpeed: "needy", nightSleep: false }, (a, b) => Math.abs(80 - a.snacksAfter1h - 2) < 0.1 && Math.abs(80 - b.snacksAfter1h - 8) < 0.1],
        ["stage", { stage: "baby" }, { stage: "grown" }, (a, b) => a.stageAttr === "baby" && b.stageAttr === "grown"],
        ["greeting", { greeting: "Hello there" }, { greeting: "Welcome back, friend" }, (a, b) => a.greetingText === "Hello there" && b.greetingText === "Welcome back, friend"],
    ]
    const table = []
    for (const [name, A, B, check] of cases) {
        const a = await probe(A)
        const b = await probe(B)
        table.push({ control: name, pass: !!check(a, b) })
    }
    await ctx.close()
    // Night sleep / Sleep from / Sleep to: injected clock at 23:30
    const nightTable = []
    for (const [name, A, B] of [
        ["nightSleep", { nightSleep: true }, { nightSleep: false }],
        ["sleepFrom", { sleepFrom: 22 }, { sleepFrom: 23.75 }],
        ["sleepTo", { sleepFrom: 20, sleepTo: 23 }, { sleepFrom: 20, sleepTo: 7 }],
    ]) {
        const c = await newCtx()
        const p = await openIn(c, `controls.html?qa=1&at=${encodeURIComponent(night)}`)
        const res = []
        for (const props of [A, B]) res.push(await p.page.evaluate(async (props) => {
            const { idx } = await window.mount({ greeting: "", ...props })
            return window.__pip[idx].isAsleep()
        }, props))
        await c.close()
        const ok = name === "sleepTo" ? res[0] === false && res[1] === true : res[0] === true && res[1] === false
        nightTable.push({ control: name, asleepAt2330: res, pass: ok })
    }
    // Grows up / On tap: need state (care points) and a click, so probe them directly
    const extraTable = []
    {
        const c = await newCtx()
        const p = await openIn(c, `controls.html?qa=1&at=${encodeURIComponent(DAY)}`)
        const growth = []
        for (const grows of [true, false]) growth.push(await p.page.evaluate(async (grows) => {
            const { idx, id } = await window.mount({ greeting: "", petId: "grow-" + grows, grows })
            window.__pip[idx].setCare(120)
            await new Promise((r) => setTimeout(r, 200))
            return document.getElementById(id).querySelector("svg[data-stage]").getAttribute("data-stage")
        }, grows))
        extraTable.push({ control: "grows", stageAtCare120: growth, pass: growth[0] === "grown" && growth[1] === "baby" })
        const taps = []
        for (const tapReaction of ["trick", "hearts", "squash"]) taps.push(await p.page.evaluate(async (tapReaction) => {
            const { idx, id } = await window.mount({ greeting: "", petId: "tap-" + tapReaction, tapReaction, nightSleep: false })
            const h = window.__pip[idx]
            h.setMeters({ snacks: 80, play: 80, rest: 80 })
            await new Promise((r) => setTimeout(r, 100))
            h.tap()
            await new Promise((r) => setTimeout(r, 450))
            const slot = document.getElementById(id)
            return { hearts: slot.querySelectorAll("[data-heart]").length, tricks: h.tricks(), rotated: (slot.querySelector("[data-trick]")?.style.transform || "") }
        }, tapReaction))
        extraTable.push({ control: "tapReaction", taps, pass: taps[0].hearts > 0 && taps[0].tricks === 1 && taps[1].hearts > 0 && taps[1].tricks === 0 && taps[2].hearts === 0 && taps[2].tricks === 0 })
        await c.close()
    }
    const all = [...table, ...nightTable, ...extraTable]
    record(11, "Every control changes what it names (25 controls)", all.every((r) => r.pass), { checks: all.length, table: all })
}

// ── Gate 12: frame budget, three instances ──
{
    const o = await open(fixture([{ species: "dog", petId: "f1", greeting: "" }, { species: "cat", petId: "f2", greeting: "" }, { species: "goldfish", petId: "f3", greeting: "" }]))
    await o.page.mouse.move(300, 300)
    const sample = o.page.evaluate(
        () =>
            new Promise((resolve) => {
                const deltas = []
                let last = 0
                const t0 = performance.now()
                const tick = (ts) => {
                    if (last) deltas.push(ts - last)
                    last = ts
                    performance.now() - t0 < 6000 ? requestAnimationFrame(tick) : resolve(deltas)
                }
                requestAnimationFrame(tick)
            })
    )
    // Keep the cursor moving and trigger care while sampling
    for (let k = 0; k < 30; k++) {
        await o.page.mouse.move(200 + (k % 10) * 80, 250 + (k % 3) * 40)
        if (k === 5) await o.page.evaluate(() => window.__pip.forEach((h) => h.play()))
        if (k === 20) await o.page.evaluate(() => window.__pip.forEach((h) => h.feed()))
        await o.page.waitForTimeout(180)
    }
    const deltas = await sample
    await o.ctx.close()
    const s = [...deltas].sort((a, b) => a - b)
    const pct = (q) => s[Math.min(s.length - 1, Math.floor(q * s.length))]
    record(12, "Frame budget: p95 frame time < 20 ms with three instances", pct(0.95) < 20, { frames: deltas.length, p50ms: +pct(0.5).toFixed(2), p95ms: +pct(0.95).toFixed(2), during: "cursor moving, play + feed vignettes on all three", browser: "headless Chromium, 1280×800, DPR 1" })
}

// ── Extras: keyboard operability, accessible label, small-size legibility ──
{
    const o = await open(fixture([{ species: "dog", petId: "kb", greeting: "" }]))
    await o.page.evaluate(() => window.__pip[0].setMeters({ snacks: 40 }))
    await o.page.keyboard.press("Tab") // pet
    const first = await o.page.evaluate(() => document.activeElement.getAttribute("aria-label"))
    await o.page.keyboard.press("Tab") // Feed
    const focused = await o.page.evaluate(() => ({ text: document.activeElement.textContent, outline: getComputedStyle(document.activeElement).outlineStyle }))
    await o.page.keyboard.press("Enter")
    const snacks = await o.page.evaluate(() => window.__pip[0].getState().meters.snacks)
    await o.ctx.close()
    extra.keyboard = { firstTabStop: first, secondTabStop: focused.text, focusOutline: focused.outline, enterOnFeedRaisedSnacksTo: Math.round(snacks), pass: !!first && first.includes("Pip") && focused.text === "Feed" && focused.outline !== "none" && snacks > 70 }
    console.log(`${extra.keyboard.pass ? "PASS" : "FAIL"}  extra. Keyboard: pet and buttons are tab stops with visible focus; Enter feeds`)
}
{
    // Regression (BUGS.md B1/B2): during Play and tap tricks the pet's position stays
    // finite and its body centre stays inside its own habitat, every frame.
    const pets = ["dog", "cat", "goldfish"].map((species) => ({ species, petId: `in-${species}`, petName: species, w: 300, h: 340, greeting: "" }))
    const o = await open(fixture(pets), { viewport: { width: 1000, height: 420 } })
    await o.page.waitForTimeout(600)
    await o.page.evaluate(() => {
        window.__inside = { frames: 0, nonFinite: 0, outside: 0, worst: null }
        const f = () => {
            for (const [i, svg] of [...document.querySelectorAll(".pet-slot svg[data-stage]")].entries()) {
                const pos = svg.querySelector("[data-pos]")
                const trick = svg.querySelector("[data-trick]")
                const h = Number(svg.querySelector("[data-h]")?.getAttribute("data-h") || 100)
                const fish = i === 2 // pets are dog, cat, goldfish in slot order
                if (/NaN|Infinity/.test(pos.getAttribute("transform") || "")) window.__inside.nonFinite++
                const m = trick.getScreenCTM()
                const pt = new DOMPoint(0, fish ? 0 : -h / 2).matrixTransform(m)
                const sm = svg.getScreenCTM() // the 200×160 habitat viewBox on screen
                const a0 = new DOMPoint(0, 0).matrixTransform(sm)
                const a1 = new DOMPoint(200, 160).matrixTransform(sm)
                const r = { left: a0.x, top: a0.y, right: a1.x, bottom: a1.y, width: a1.x - a0.x, height: a1.y - a0.y }
                if (pt.x < r.left || pt.x > r.right || pt.y < r.top || pt.y > r.bottom) {
                    window.__inside.outside++
                    window.__inside.worst = { x: Math.round(pt.x - r.left), y: Math.round(pt.y - r.top), w: Math.round(r.width), h: Math.round(r.height) }
                }
            }
            window.__inside.frames++
            if (!window.__inside.stop) requestAnimationFrame(f)
        }
        requestAnimationFrame(f)
    })
    for (let k = 0; k < 5; k++) {
        await o.page.evaluate(() => window.__pip.forEach((h) => h.play()))
        await o.page.waitForTimeout(900)
        await o.page.evaluate(() => window.__pip.forEach((h) => h.play())) // Stop
        await o.page.waitForTimeout(150)
    }
    for (let k = 0; k < 2; k++) {
        await o.page.evaluate(() => window.__pip.forEach((h) => h.tap()))
        await o.page.waitForTimeout(1300)
    }
    const r = await o.page.evaluate(() => ((window.__inside.stop = true), window.__inside))
    await o.ctx.close()
    extra.staysInside = { ...r, pass: r.frames > 60 && r.nonFinite === 0 && r.outside === 0 }
    console.log(`${extra.staysInside.pass ? "PASS" : "FAIL"}  extra. Pet stays finite and inside its habitat through Play and tap tricks`)
    if (!extra.staysInside.pass) console.log("      ", JSON.stringify(r))
}
{
    const pets = ["dog", "cat", "goldfish"].map((species) => ({ species, petId: `s-${species}`, mode: "inline", size: 100, w: 120, h: 150, showMeters: false, visitorButtons: "none", greeting: "", petName: "", habitatStyle: "card", stage: "grown" }))
    const o = await open(fixture(pets), { viewport: { width: 600, height: 300 } })
    await o.page.waitForTimeout(600)
    await o.page.locator(".pet-slot").first().locator("..").screenshot({ path: path.join(shots, "small-120px-species.png") })
    await o.ctx.close()
    extra.smallSize = { screenshot: "screenshots/small-120px-species.png", note: "Visual check — dog, cat, goldfish at 120 px wide" }
}

await browser.close()
srv.close()
const out = {
    product: "Pip",
    component: "component/Pip.tsx",
    ranAt: started,
    environment: { runner: "harness/qa.mjs", browser: "Chromium (Playwright, headless), timezone America/New_York", clock: "Injected via window.__PIP_QA__ (query ?at=…)", note: "Gates run against the component source bundled with a `framer` stand-in (harness/shim/framer.tsx) and framer-motion 11.15.0. Framer-side checks are tracked in SUBMISSION_CHECKLIST.md." },
    allPass: results.every((r) => r.pass),
    gates: results,
    extra,
}
fs.writeFileSync(path.join(here, "qa-results.json"), JSON.stringify(out, null, 2) + "\n")
console.log(`\n${results.filter((r) => r.pass).length}/${results.length} gates pass → harness/qa-results.json`)
process.exit(out.allPass && extra.keyboard.pass && extra.staysInside.pass ? 0 : 1)
