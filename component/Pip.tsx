// Pip — a tiny pet that lives on your website.
// A Framer code component. Three species (dog, cat, goldfish) drawn from clay
// sprite atlases on the Framer CDN, care meters that persist in the visitor's
// own browser, cursor-aware eyes drawn in code.
// Dependencies: react, react-dom, framer, framer-motion. No audio, no tracking.
//
// DOM scope: Pip only reads and writes its own rendered output (its SVG, via
// refs). The only page-level touches are read-only or self-owned:
//   - document.hidden / "visibilitychange": pause the loop while the tab is hidden
//   - "pagehide": save the visitor's own pet state
//   - Corner pod mode renders Pip's own pod into document.body via a portal
// It never queries, measures, or modifies other elements on the page.

import * as React from "react"
import { createPortal } from "react-dom"
import { addPropertyControls, ControlType, RenderTarget } from "framer"
import { motion, useAnimationControls } from "framer-motion"

// ─────────────────────────────────────────────────────────────────────────────
// Care model (pure functions — the harness drives these with an injected clock)
// ─────────────────────────────────────────────────────────────────────────────

const SCHEMA = 1
const KEY_PREFIX = "pip-pet:"
const HOUR = 3600 * 1000
/** Offline decay is capped at 12 hours (DECISION_LOG D7). */
const OFFLINE_CAP_HOURS = 12
/** A greeting on return needs at least this long away. */
const RETURN_GREETING_HOURS = 8
const THRILLED_MS = 60 * 1000
const STAGE_KID = 25
const STAGE_GROWN = 90
const FEED_GAIN = 35
const PLAY_GAIN = 35
const PLAY_REST_COST = 5
const CARE_FEED = 2
const CARE_PLAY = 3
const CARE_NEW_DAY = 1
/** Care points are only earned when the pet actually needed it (D12). */
const CARE_NEED_BELOW = 90
const TIRED_BELOW = 15
const TIRED_WAKE_AT = 35
const PLAY_MS = 5000

/** Per-hour change at the Normal rate. Negative = decay. */
const RATES = {
    awake: { snacks: -4, play: -3, rest: -5 },
    asleep: { snacks: -2, play: -1.5, rest: 12 },
}
const SPEEDS: Record<string, number> = { chill: 0.5, normal: 1, needy: 2 }

type Species = "dog" | "cat" | "goldfish"
type Stage = "baby" | "kid" | "grown"
type Mood = "asleep" | "hungry" | "bored" | "thrilled" | "content"

interface Meters {
    snacks: number
    play: number
    rest: number
}

interface PetState {
    v: number
    meters: Meters
    care: number
    lastSeen: number
    lastDay: string
    dismissed: boolean
    napping: boolean
    lastCareAt: number
    firstSeen: number
}

const clamp100 = (n: number) => (n < 0 ? 0 : n > 100 ? 100 : n)

function freshState(now: number): PetState {
    return {
        v: SCHEMA,
        meters: { snacks: 70, play: 70, rest: 80 },
        care: 0,
        lastSeen: now,
        lastDay: dayKey(new Date(now)),
        dismissed: false,
        napping: false,
        lastCareAt: 0,
        firstSeen: now,
    }
}

function decay(m: Meters, hours: number, asleep: boolean, speed: number): Meters {
    if (hours <= 0) return { ...m }
    const r = asleep ? RATES.asleep : RATES.awake
    return {
        snacks: clamp100(m.snacks + r.snacks * speed * hours),
        play: clamp100(m.play + r.play * speed * hours),
        rest: clamp100(m.rest + r.rest * speed * hours),
    }
}

function dayKey(d: Date) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
}

/** Is this local time inside the night window? Handles windows that cross midnight. */
function inNight(d: Date, from: number, to: number) {
    const h = d.getHours() + d.getMinutes() / 60
    if (from === to) return false
    return from < to ? h >= from && h < to : h >= from || h < to
}

interface CareOpts {
    speed: number
    nightOn: boolean
    sleepFrom: number
    sleepTo: number
}

/** Decay for time spent away, capped at 12 h, in 15-minute steps so night hours count as sleep. */
function offlineDecay(state: PetState, now: number, o: CareOpts): Meters {
    const elapsed = Math.max(0, Math.min(now - state.lastSeen, OFFLINE_CAP_HOURS * HOUR))
    let m = { ...state.meters }
    const step = 15 * 60 * 1000
    // Walk the most recent `elapsed` window, ending now
    let t = now - elapsed
    let rest = m.rest
    let tired = rest < TIRED_BELOW
    while (t < now) {
        const dt = Math.min(step, now - t)
        const night = o.nightOn && inNight(new Date(t), o.sleepFrom, o.sleepTo)
        tired = m.rest < TIRED_BELOW || (tired && m.rest < TIRED_WAKE_AT)
        m = decay(m, dt / HOUR, state.napping || night || tired, o.speed)
        t += dt
    }
    return m
}

function stageFor(care: number): Stage {
    return care >= STAGE_GROWN ? "grown" : care >= STAGE_KID ? "kid" : "baby"
}

function moodFor(asleep: boolean, m: Meters, now: number, lastCareAt: number): Mood {
    if (asleep) return "asleep"
    if (m.snacks < 30) return "hungry"
    if (m.play < 30) return "bored"
    if (lastCareAt && now - lastCareAt < THRILLED_MS) return "thrilled"
    return "content"
}

function readStore(id: string): PetState | null {
    try {
        const raw = window.localStorage.getItem(KEY_PREFIX + id)
        if (!raw) return null
        const s = JSON.parse(raw)
        if (!s || s.v !== SCHEMA || !s.meters) return null
        return s as PetState
    } catch {
        return null
    }
}

function writeStore(id: string, s: PetState) {
    try {
        window.localStorage.setItem(KEY_PREFIX + id, JSON.stringify(s))
    } catch {
        // Private mode or storage disabled: Pip still works for this visit.
    }
}

/** Load (or create) the pet, apply offline decay and the new-day point. */
function loadPet(id: string, now: number, o: CareOpts) {
    const stored = readStore(id)
    if (!stored) return { state: freshState(now), firstVisit: true, longAway: false }
    const s: PetState = { ...stored, meters: offlineDecay(stored, now, o) }
    const today = dayKey(new Date(now))
    if (s.lastDay !== today) {
        s.care += CARE_NEW_DAY
        s.lastDay = today
    }
    const longAway = now - stored.lastSeen >= RETURN_GREETING_HOURS * HOUR
    s.lastSeen = now
    return { state: s, firstVisit: false, longAway }
}

const qaClock = () => {
    const qa = qaWindow()?.__PIP_QA__
    return qa && typeof qa.now === "function" ? qa.now() : Date.now()
}

// ─────────────────────────────────────────────────────────────────────────────
// Drawing helpers
// ─────────────────────────────────────────────────────────────────────────────

function parseColor(c: string): [number, number, number] | null {
    const s = (c || "").trim()
    let m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(s)
    if (m) {
        let v = m[1]
        if (v.length === 3) v = v.split("").map((x) => x + x).join("")
        const n = parseInt(v, 16)
        return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
    }
    m = /^rgba?\(([^)]+)\)$/i.exec(s)
    if (m) {
        const p = m[1].split(",").map((x) => parseFloat(x))
        return [p[0], p[1], p[2]]
    }
    return null
}

function shade(c: string, amt: number) {
    const rgb = parseColor(c)
    if (!rgb) return c
    const f = (v: number) => Math.round(amt < 0 ? v * (1 + amt) : v + (255 - v) * amt)
    return `rgb(${f(rgb[0])},${f(rgb[1])},${f(rgb[2])})`
}

function isDark(c: string) {
    const rgb = parseColor(c)
    if (!rgb) return false
    return (0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2]) / 255 < 0.5
}

/** Small drawn icons: snack, ball, moon, heart. Drawn in a 20×20 box centred on 0,0. */
function Icon({ kind, size = 14, color }: { kind: "snack" | "ball" | "moon" | "heart"; size?: number; color?: string }) {
    const s = size / 20
    return (
        <g transform={`scale(${s})`}>
            {kind === "snack" && (
                <g>
                    <circle cx={-6} cy={-3} r={3.4} fill={color || "#E8A15C"} />
                    <circle cx={-6} cy={3} r={3.4} fill={color || "#E8A15C"} />
                    <circle cx={6} cy={-3} r={3.4} fill={color || "#E8A15C"} />
                    <circle cx={6} cy={3} r={3.4} fill={color || "#E8A15C"} />
                    <rect x={-6} y={-2.6} width={12} height={5.2} fill={color || "#E8A15C"} />
                </g>
            )}
            {kind === "ball" && (
                <g>
                    <circle r={8} fill={color || "#6BAA75"} />
                    <path d="M-8,0 Q0,-5 8,0" stroke="#fff" strokeWidth={1.6} fill="none" />
                    <path d="M-8,0 Q0,5 8,0" stroke="#fff" strokeWidth={1.6} fill="none" />
                </g>
            )}
            {kind === "moon" && <path d="M3,-8 A8,8 0 1,0 8,4 A6.5,6.5 0 1,1 3,-8 Z" fill={color || "#6C8CD5"} />}
            {kind === "heart" && <path d="M0,7 C-9,1 -8,-7 -3.5,-7 C-1.5,-7 0,-5.5 0,-4 C0,-5.5 1.5,-7 3.5,-7 C8,-7 9,1 0,7 Z" fill={color || "#E25D6A"} />}
        </g>
    )
}

const MOOD_ICON: Record<Mood, "snack" | "ball" | "moon" | "heart" | null> = {
    hungry: "snack",
    bored: "ball",
    asleep: "moon",
    thrilled: "heart",
    content: null,
}

// ─────────────────────────────────────────────────────────────────────────────
// Sprite rig: Blender-rendered clay layers, tinted live, with drawn eyes.
// One rig for all three species; species differ only in their atlas.
//   primary / secondary – neutral clay, tinted by the colourway (SVG multiply)
//   fixed               – parts that keep their colour (muzzle, nose, collar…)
//   tail                – rotated about its pivot for wags
//   tongue (dog)        – panted (scaled) about its root at the mouth
//   whiskerL/R (cat)    – twitched about their roots on the muzzle
//   back / glass        – goldfish bowl behind / in front of the fish
// Eyes are not in the atlas: they are drawn here so they can track, blink and
// change shape with mood.
// ─────────────────────────────────────────────────────────────────────────────

type Layer = "back" | "tail" | "primary" | "secondary" | "fixed" | "tongue" | "whiskerL" | "whiskerR" | "glass"
interface PoseMeta {
    cells: Partial<Record<Layer, [number, number]>>
    order: Layer[]
    eyes: { x: number; y: number; r: number }[]
    bbox: [number, number, number, number]
    tail?: [number, number]
    tongue?: [number, number]
    whiskerL?: [number, number]
    whiskerR?: [number, number]
    mouth?: [number, number]
    fish?: [number, number]
    bowl?: [number, number, number, number]
    waterY?: number
}
interface StageMeta {
    file: string
    cols: number
    rows: number
    poses: { awake: PoseMeta; sleep?: PoseMeta }
}

// @generated-sprites-start
// Generated by art/embed_sprites.mjs from art/atlas/manifest.json — do not edit by hand.
const SPRITE_CELL = 512
const SPRITES: Record<Species, Record<Stage, StageMeta>> = {"dog":{"baby":{"file":"dog-baby.webp","cols":5,"rows":2,"poses":{"awake":{"cells":{"tail":[0,0],"primary":[1,0],"secondary":[2,0],"fixed":[3,0],"tongue":[4,0]},"order":["tail","primary","secondary","fixed","tongue"],"eyes":[{"x":0.4025,"y":0.3873,"r":0.0502},{"x":0.5979,"y":0.3873,"r":0.0502}],"bbox":[0.2383,0.1758,0.7617,0.8789],"tail":[0.4998,0.5389],"tongue":[0.5003,0.5185]},"sleep":{"cells":{"tail":[0,1],"primary":[1,1],"secondary":[2,1],"fixed":[3,1],"tongue":[4,1]},"order":["tail","primary","secondary","fixed","tongue"],"eyes":[{"x":0.3993,"y":0.4754,"r":0.0463},{"x":0.6012,"y":0.4754,"r":0.0463}],"bbox":[0.2305,0.2754,0.7695,0.8398],"tail":[0.4998,0.5828],"tongue":[0.5003,0.5968]}}},"kid":{"file":"dog-kid.webp","cols":5,"rows":2,"poses":{"awake":{"cells":{"tail":[0,0],"primary":[1,0],"secondary":[2,0],"fixed":[3,0],"tongue":[4,0]},"order":["tail","primary","secondary","fixed","tongue"],"eyes":[{"x":0.4025,"y":0.3873,"r":0.0502},{"x":0.5979,"y":0.3873,"r":0.0502}],"bbox":[0.2383,0.1758,0.7617,0.8789],"tail":[0.4998,0.5389],"tongue":[0.5003,0.5185]},"sleep":{"cells":{"tail":[0,1],"primary":[1,1],"secondary":[2,1],"fixed":[3,1],"tongue":[4,1]},"order":["tail","primary","secondary","fixed","tongue"],"eyes":[{"x":0.3993,"y":0.4754,"r":0.0463},{"x":0.6012,"y":0.4754,"r":0.0463}],"bbox":[0.2305,0.2754,0.7695,0.8398],"tail":[0.4998,0.5828],"tongue":[0.5003,0.5968]}}},"grown":{"file":"dog-grown.webp","cols":5,"rows":2,"poses":{"awake":{"cells":{"tail":[0,0],"primary":[1,0],"secondary":[2,0],"fixed":[3,0],"tongue":[4,0]},"order":["tail","primary","secondary","fixed","tongue"],"eyes":[{"x":0.4025,"y":0.3873,"r":0.0502},{"x":0.5979,"y":0.3873,"r":0.0502}],"bbox":[0.2383,0.1758,0.7617,0.8789],"tail":[0.4998,0.5389],"tongue":[0.5003,0.5185]},"sleep":{"cells":{"tail":[0,1],"primary":[1,1],"secondary":[2,1],"fixed":[3,1],"tongue":[4,1]},"order":["tail","primary","secondary","fixed","tongue"],"eyes":[{"x":0.3993,"y":0.4754,"r":0.0463},{"x":0.6012,"y":0.4754,"r":0.0463}],"bbox":[0.2305,0.2754,0.7695,0.8398],"tail":[0.4998,0.5828],"tongue":[0.5003,0.5968]}}}},"cat":{"baby":{"file":"cat-baby.webp","cols":6,"rows":2,"poses":{"awake":{"cells":{"tail":[0,0],"primary":[1,0],"secondary":[2,0],"fixed":[3,0],"whiskerL":[4,0],"whiskerR":[5,0]},"order":["tail","primary","secondary","fixed","whiskerL","whiskerR"],"eyes":[{"x":0.4039,"y":0.4049,"r":0.0495},{"x":0.5964,"y":0.4049,"r":0.0495}],"bbox":[0.2285,0.0703,0.8105,0.8691],"tail":[0.5915,0.6928],"whiskerL":[0.4367,0.4848],"whiskerR":[0.5638,0.4847]},"sleep":{"cells":{"tail":[0,1],"primary":[1,1],"secondary":[2,1],"fixed":[3,1],"whiskerL":[4,1],"whiskerR":[5,1]},"order":["tail","primary","secondary","fixed","whiskerL","whiskerR"],"eyes":[{"x":0.4007,"y":0.4892,"r":0.0456},{"x":0.5997,"y":0.4891,"r":0.0456}],"bbox":[0.2188,0.1836,0.8203,0.8418],"tail":[0.5945,0.7219],"whiskerL":[0.4345,0.5642],"whiskerR":[0.5661,0.5642]}}},"kid":{"file":"cat-kid.webp","cols":6,"rows":2,"poses":{"awake":{"cells":{"tail":[0,0],"primary":[1,0],"secondary":[2,0],"fixed":[3,0],"whiskerL":[4,0],"whiskerR":[5,0]},"order":["tail","primary","secondary","fixed","whiskerL","whiskerR"],"eyes":[{"x":0.4039,"y":0.4049,"r":0.0495},{"x":0.5964,"y":0.4049,"r":0.0495}],"bbox":[0.2285,0.1562,0.8105,0.8691],"tail":[0.5915,0.6928],"whiskerL":[0.4367,0.4848],"whiskerR":[0.5638,0.4847]},"sleep":{"cells":{"tail":[0,1],"primary":[1,1],"secondary":[2,1],"fixed":[3,1],"whiskerL":[4,1],"whiskerR":[5,1]},"order":["tail","primary","secondary","fixed","whiskerL","whiskerR"],"eyes":[{"x":0.4007,"y":0.4892,"r":0.0456},{"x":0.5997,"y":0.4891,"r":0.0456}],"bbox":[0.2188,0.2598,0.8203,0.8418],"tail":[0.5945,0.7219],"whiskerL":[0.4345,0.5642],"whiskerR":[0.5661,0.5642]}}},"grown":{"file":"cat-grown.webp","cols":6,"rows":2,"poses":{"awake":{"cells":{"tail":[0,0],"primary":[1,0],"secondary":[2,0],"fixed":[3,0],"whiskerL":[4,0],"whiskerR":[5,0]},"order":["tail","primary","secondary","fixed","whiskerL","whiskerR"],"eyes":[{"x":0.4039,"y":0.4049,"r":0.0495},{"x":0.5964,"y":0.4049,"r":0.0495}],"bbox":[0.2285,0.1562,0.8105,0.8691],"tail":[0.5915,0.6928],"whiskerL":[0.4367,0.4848],"whiskerR":[0.5638,0.4847]},"sleep":{"cells":{"tail":[0,1],"primary":[1,1],"secondary":[2,1],"fixed":[3,1],"whiskerL":[4,1],"whiskerR":[5,1]},"order":["tail","primary","secondary","fixed","whiskerL","whiskerR"],"eyes":[{"x":0.4007,"y":0.4892,"r":0.0456},{"x":0.5997,"y":0.4891,"r":0.0456}],"bbox":[0.2188,0.2598,0.8203,0.8418],"tail":[0.5945,0.7219],"whiskerL":[0.4345,0.5642],"whiskerR":[0.5661,0.5642]}}}},"goldfish":{"baby":{"file":"goldfish-baby.webp","cols":5,"rows":1,"poses":{"awake":{"cells":{"back":[0,0],"primary":[1,0],"secondary":[2,0],"fixed":[3,0],"glass":[4,0]},"order":["back","primary","secondary","fixed","glass"],"eyes":[{"x":0.5792,"y":0.5099,"r":0.0309}],"bbox":[0.3398,0.373,0.6523,0.6094],"mouth":[0.6474,0.5373],"fish":[0.5307,0.5105],"bowl":[0.1074,0.1543,0.8926,0.8438],"waterY":0.2991}}},"kid":{"file":"goldfish-kid.webp","cols":5,"rows":1,"poses":{"awake":{"cells":{"back":[0,0],"primary":[1,0],"secondary":[2,0],"fixed":[3,0],"glass":[4,0]},"order":["back","primary","secondary","fixed","glass"],"eyes":[{"x":0.5963,"y":0.5097,"r":0.0418}],"bbox":[0.2793,0.3281,0.6934,0.6426],"mouth":[0.6873,0.5464],"fish":[0.5307,0.5105],"bowl":[0.1074,0.1543,0.8926,0.8438],"waterY":0.2991}}},"grown":{"file":"goldfish-grown.webp","cols":5,"rows":1,"poses":{"awake":{"cells":{"back":[0,0],"primary":[1,0],"secondary":[2,0],"fixed":[3,0],"glass":[4,0]},"order":["back","primary","secondary","fixed","glass"],"eyes":[{"x":0.614,"y":0.5095,"r":0.053}],"bbox":[0.1777,0.2812,0.7363,0.6758],"mouth":[0.7277,0.5557],"fish":[0.5307,0.5105],"bowl":[0.1074,0.1543,0.8926,0.8438],"waterY":0.2991}}}}}
const ATLAS_URLS: Record<string, string> = {
    "dog-baby.webp": "https://framerusercontent.com/images/tZYMbEDlMZBCNkKuTUASGpz54BA.webp",
    "dog-kid.webp": "https://framerusercontent.com/images/m3RnXRqrWCGbVEYCUp4edcCrTjo.webp",
    "dog-grown.webp": "https://framerusercontent.com/images/RjY37MKlnetCM6eKiEWNtsbqg.webp",
    "cat-baby.webp": "https://framerusercontent.com/images/iZNG8RBqKPXK93bpkCrH6TUepDg.webp",
    "cat-kid.webp": "https://framerusercontent.com/images/Y8tFmthswV0qj9uny8uhLIip4.webp",
    "cat-grown.webp": "https://framerusercontent.com/images/XTjz6vnWKs7xX5lDM1qzjZH4qps.webp",
    "goldfish-baby.webp": "https://framerusercontent.com/images/k3f2T4QEaZDRLGC9bBfaEnv40s.webp",
    "goldfish-kid.webp": "https://framerusercontent.com/images/bK6BVgKtafCct4jkWTPId1OwFX4.webp",
    "goldfish-grown.webp": "https://framerusercontent.com/images/JuKOlDbwNSBcPPOi2MjamkDaQ.webp"
}
// @generated-sprites-end

/** Colourways: [title, primary, secondary]. "custom" uses the colour controls. */
const COLOURWAYS: Record<Species, Record<string, [string, string, string]>> = {
    dog: {
        golden: ["Golden", "#E2B07A", "#9C6B47"],
        cream: ["Cream", "#F3E4CF", "#A8693E"],
        chocolate: ["Chocolate", "#8B5A3C", "#5A3825"],
        blackTan: ["Black & tan", "#3A302B", "#C68A55"],
        snow: ["Snow", "#F7F4F0", "#D9CFC4"],
        black: ["All black", "#2B2624", "#1F1B19"],
        red: ["Red", "#B5532E", "#7A3420"],
    },
    cat: {
        grey: ["Grey", "#C9C2B8", "#7E766C"],
        ginger: ["Ginger", "#EE9F57", "#C4652C"],
        black: ["Black", "#3B3633", "#2A2523"],
        cream: ["Cream", "#F2E6D6", "#D4B896"],
        blue: ["Blue", "#8C96A8", "#5F6A7D"],
        lilac: ["Lilac", "#B8A9B5", "#8A7A88"],
    },
    goldfish: {
        orange: ["Orange", "#F08A4B", "#F5C16C"],
        redWhite: ["Red & white", "#E8452F", "#FFF4E8"],
        gold: ["Gold", "#F2B33D", "#FFE08A"],
        blackMoor: ["Black moor", "#3A3A42", "#6A6A78"],
        sky: ["Sky", "#5DA9E9", "#BDE3FF"],
        pearl: ["Pearl", "#F6EFE8", "#F28C38"],
    },
}

/** Pet height in habitat units (viewBox 200×160) at Size 100 %, per stage. */
const STAGE_HEIGHT: Record<Stage, number> = { baby: 100, kid: 116, grown: 132 }
/** Goldfish: the bowl's width in habitat units (the fish's stage is in the render). */
const BOWL_WIDTH = 168
/** The fish is drawn a little larger than in the bowl render so it reads at small sizes. */
/** Fish body width in habitat units per stage (the bowl is BOWL_WIDTH wide). */
const FISH_WIDTH: Record<Stage, number> = { baby: 62, kid: 78, grown: 96 }

function atlasUrl(species: Species, stage: Stage) {
    const file = SPRITES[species]?.[stage]?.file
    if (!file) return ""
    const base = qaWindow()?.__PIP_ASSET_BASE__
    return base ? `${base}${file}` : ATLAS_URLS[file] || ""
}

/** One atlas cell, drawn into a C×C box at the origin. */
function Cell({ href, meta, at, C, filter }: { href: string; meta: StageMeta; at: [number, number]; C: number; filter?: string }) {
    return (
        <g filter={filter}>
            <svg x={0} y={0} width={C} height={C} viewBox={`${at[0] * SPRITE_CELL} ${at[1] * SPRITE_CELL} ${SPRITE_CELL} ${SPRITE_CELL}`} overflow="hidden">
                <image href={href} x={0} y={0} width={meta.cols * SPRITE_CELL} height={meta.rows * SPRITE_CELL} preserveAspectRatio="none" />
            </svg>
        </g>
    )
}

/** Eyes drawn over the sprite. Shapes follow mood; the loop moves pupils and blinks. */
function Eyes({ eyes, C, ox, oy, mood, happy }: { eyes: PoseMeta["eyes"]; C: number; ox: number; oy: number; mood: Mood; happy: boolean }) {
    const ink = "#1E1612"
    return (
        <g>
            {eyes.map((e, i) => {
                const x = e.x * C - ox
                const y = e.y * C - oy
                const r = e.r * C
                if (mood === "asleep")
                    return <path key={i} d={`M${x - r},${y} Q${x},${y + r * 0.9} ${x + r},${y}`} stroke={ink} strokeWidth={r * 0.32} fill="none" strokeLinecap="round" />
                if (happy || mood === "thrilled")
                    return <path key={i} d={`M${x - r},${y + r * 0.35} Q${x},${y - r * 1.1} ${x + r},${y + r * 0.35}`} stroke={ink} strokeWidth={r * 0.36} fill="none" strokeLinecap="round" />
                const lid = mood === "bored" ? 0.55 : 1
                return (
                    <g key={i} data-eye="" data-cy={y.toFixed(2)}>
                        <g data-pupil="" data-r={r.toFixed(2)}>
                            <ellipse cx={x} cy={y + r * 1.12 * (1 - lid)} rx={r} ry={r * 1.12 * lid} fill={ink} />
                            <circle cx={x + r * 0.3} cy={y - r * 0.42 + r * 1.12 * (1 - lid)} r={r * 0.32 * (lid < 1 ? 0.8 : 1)} fill="#FFFFFF" />
                            <circle cx={x - r * 0.32} cy={y + r * 0.34} r={r * 0.14} fill="#FFFFFF" opacity={0.9} />
                        </g>
                    </g>
                )
            })}
        </g>
    )
}

/** The pet itself, in pet-local units: feet (or fish centre) at 0,0, facing right. */
function PetSprite({ species, stage, pose, uid, mood, happy, size }: { species: Species; stage: Stage; pose: "awake" | "sleep"; uid: string; mood: Mood; happy: boolean; size: number }) {
    const meta = SPRITES[species]?.[stage]
    if (!meta) return null
    const pm = (pose === "sleep" && meta.poses.sleep) || meta.poses.awake
    const href = atlasUrl(species, stage)
    const fish = species === "goldfish"
    const C = fish ? FISH_WIDTH[stage] / (pm.bbox[2] - pm.bbox[0]) : (STAGE_HEIGHT[stage] * size) / (pm.bbox[3] - pm.bbox[1])
    const ox = fish ? (pm.fish as [number, number])[0] * C : ((pm.bbox[0] + pm.bbox[2]) / 2) * C
    const oy = fish ? (pm.fish as [number, number])[1] * C : pm.bbox[3] * C
    const tint = (l: Layer) => (l === "primary" || l === "tail" ? `url(#${uid}-tp)` : l === "secondary" ? `url(#${uid}-ts)` : undefined)
    // A sleeping pet keeps its tongue in
    const layers = pm.order.filter((l) => l !== "back" && l !== "glass" && !(pose === "sleep" && l === "tongue"))
    return (
        <g
            data-h={((pm.bbox[3] - pm.bbox[1]) * C).toFixed(1)}
            data-mx={pm.mouth ? (pm.mouth[0] * C - ox).toFixed(2) : undefined}
            data-my={pm.mouth ? (pm.mouth[1] * C - oy).toFixed(2) : undefined}
        >
            {layers.map((l) => {
                const cell = pm.cells[l] as [number, number]
                const body = (
                    <g key={l} transform={`translate(${-ox},${-oy})`}>
                        <Cell href={href} meta={meta} at={cell} C={C} filter={tint(l)} />
                    </g>
                )
                // Animated layers get a wrapper carrying their pivot (sprite units)
                const pivot = l === "tail" || l === "tongue" || l === "whiskerL" || l === "whiskerR" ? pm[l] : undefined
                if (pivot) {
                    const hook = l === "tail" ? { "data-tail": "" } : l === "tongue" ? { "data-tongue": "" } : { "data-whisker": l === "whiskerL" ? "-1" : "1" }
                    return (
                        <g key={l} {...hook} data-ox={(pivot[0] * C - ox).toFixed(2)} data-oy={(pivot[1] * C - oy).toFixed(2)}>
                            {body}
                        </g>
                    )
                }
                return body
            })}
            <Eyes eyes={pm.eyes} C={C} ox={ox} oy={oy} mood={mood} happy={happy} />
        </g>
    )
}

/** Goldfish bowl layers in habitat coordinates (behind or in front of the fish). */
function BowlLayer({ stage, which }: { stage: Stage; which: "back" | "glass" }) {
    const meta = SPRITES.goldfish?.[stage]
    if (!meta) return null
    const pm = meta.poses.awake
    const cell = pm.cells[which]
    if (!cell || !pm.bowl) return null
    const C = BOWL_WIDTH / (pm.bowl[2] - pm.bowl[0])
    const x = 100 - ((pm.bowl[0] + pm.bowl[2]) / 2) * C
    const y = 154 - pm.bowl[3] * C
    return (
        <g transform={`translate(${x},${y})`} opacity={which === "glass" ? 0.85 : 1}>
            <Cell href={atlasUrl("goldfish", stage)} meta={meta} at={cell} C={C} />
        </g>
    )
}

/** Bowl geometry in habitat units, for the swim path and water tint. */
function bowlGeometry(stage: Stage) {
    const pm = SPRITES.goldfish?.[stage]?.poses.awake
    if (!pm || !pm.bowl || !pm.fish) return { cx: 100, cy: 92, r: 62, water: 52, rest: { x: 100, y: 92 } }
    const C = BOWL_WIDTH / (pm.bowl[2] - pm.bowl[0])
    const x0 = 100 - ((pm.bowl[0] + pm.bowl[2]) / 2) * C
    const y0 = 154 - pm.bowl[3] * C
    const r = ((pm.bowl[2] - pm.bowl[0]) * C) / 2
    // The bowl's top is cut open, so its centre sits one radius above the bottom
    return { cx: 100, cy: y0 + pm.bowl[3] * C - r, r, water: y0 + (pm.waterY ?? pm.bowl[1]) * C, rest: { x: x0 + pm.fish[0] * C, y: y0 + pm.fish[1] * C } }
}

// ─────────────────────────────────────────────────────────────────────────────
// Component
// ─────────────────────────────────────────────────────────────────────────────

type Mode = "inline" | "pod"
type Corner = "bottomRight" | "bottomLeft"
type HabitatStyle = "card" | "soft" | "bare"
type Buttons = "all" | "feedPlay" | "none"
type Decay = "chill" | "normal" | "needy"
type StageOverride = "auto" | Stage

interface PipProps {
    species: Species
    petName: string
    petId: string
    mode: Mode
    podCorner: Corner
    allowHide: boolean
    size: number
    dogColourway: string
    catColourway: string
    fishColourway: string
    primaryColor: string
    secondaryColor: string
    habitatColor: string
    habitatStyle: HabitatStyle
    showMeters: boolean
    visitorButtons: Buttons
    decaySpeed: Decay
    nightSleep: boolean
    sleepFrom: number
    sleepTo: number
    greeting: string
    stage: StageOverride
    grows: boolean
    tapReaction: TapReaction
    style?: React.CSSProperties
}

const DEFAULTS: PipProps = {
    species: "dog",
    petName: "Pip",
    petId: "main",
    mode: "inline",
    podCorner: "bottomRight",
    allowHide: true,
    size: 100,
    dogColourway: "golden",
    catColourway: "grey",
    fishColourway: "orange",
    primaryColor: "#E9A15B",
    secondaryColor: "#8A5A35",
    habitatColor: "#FFF6EA",
    habitatStyle: "card",
    showMeters: true,
    visitorButtons: "all",
    decaySpeed: "normal",
    nightSleep: true,
    sleepFrom: 22,
    sleepTo: 7,
    greeting: "Hi! I'm {name}. Stay a while?",
    stage: "auto",
    grows: true,
    tapReaction: "trick",
}

type TapReaction = "trick" | "hearts" | "squash"

/** Stage shown: an explicit pick wins; Auto follows care, or stays Baby when growing is off. */
function resolveStage(pick: StageOverride, grows: boolean, care: number): Stage {
    if (pick !== "auto") return pick as Stage
    return grows === false ? "baby" : stageFor(care)
}

/** Top of the pet relative to its origin (feet for dog/cat, body centre for fish), in habitat units. */
function petTopY(species: Species, stage: Stage, size: number): number {
    const pm = SPRITES[species]?.[stage]?.poses.awake
    if (!pm) return -100
    if (species === "goldfish") {
        const C = FISH_WIDTH[stage] / (pm.bbox[2] - pm.bbox[0])
        return (pm.bbox[1] - (pm.fish as [number, number])[1]) * C
    }
    return -STAGE_HEIGHT[stage] * size
}

/** The greeting with `{name}` swapped for the pet's name ("Pip" when the name is empty). */
function greetingText(greeting: string, name: string): string {
    return greeting.split("{name}").join(name.trim() || "Pip")
}

const HEART = "M0,3 C-6,-2 -5,-7 -2.6,-7 C-1.2,-7 0,-6 0,-4.8 C0,-6 1.2,-7 2.6,-7 C5,-7 6,-2 0,3 Z"

type Activity =
    | { kind: "feed"; start: number; x: number; lastChomp?: number }
    | { kind: "play"; start: number; targets: number[]; lastPounce?: number; burst?: boolean }
    | null

/** Detail of the "pip:saved" event that keeps same-ID instances in sync. */
interface PipSavedDetail {
    id: string
    uid: string
}

/** Options a QA harness can set before Pip mounts. Never set on real sites. */
interface PipQAOptions {
    /** Injected clock for time-travel tests. */
    now?: () => number
}

/** Per-instance handle pushed onto window.__pip when QA is on. */
interface PipQAHandle {
    id: string
    species: Species
    uid: string
    getState: () => PetState
    setCare: (n: number) => void
    setMeters: (m: Partial<Meters>) => void
    isAsleep: () => boolean
    mood: () => Mood
    stage: () => Stage
    tricks: () => number
    activity: () => "feed" | "play" | null
    feed: () => void
    play: () => void
    nap: () => void
    tap: () => void
    tick: () => void
    frames: () => number
    loopRunning: () => boolean
    pos: () => PetPos
}

/** Pure care-model functions exposed to the harness. */
interface PipQALib {
    decay: typeof decay
    offlineDecay: typeof offlineDecay
    stageFor: typeof stageFor
    moodFor: typeof moodFor
    inNight: typeof inNight
    loadPet: typeof loadPet
    freshState: typeof freshState
    RATES: typeof RATES
    SPEEDS: typeof SPEEDS
    KEY_PREFIX: typeof KEY_PREFIX
    OFFLINE_CAP_HOURS: typeof OFFLINE_CAP_HOURS
}

/** Window additions Pip reads or writes. All optional and QA/dev only. */
interface PipQAWindow extends Window {
    __PIP_QA__?: PipQAOptions
    /** Dev-only override for the sprite atlas base URL. */
    __PIP_ASSET_BASE__?: string
    __pip?: PipQAHandle[]
    __pipLib?: PipQALib
}

/** Live position of the pet in habitat units, mutated by the animation loop. */
interface PetPos {
    x: number
    y: number
    face: number
    target: number
    nextWander: number
    vx: number
    pounceAt: number
    nearSince: number
    /** Previous frame's x, used to face the fish the way it swims. */
    px?: number
}

const qaWindow = (): PipQAWindow | undefined => (typeof window !== "undefined" ? (window as PipQAWindow) : undefined)

function usePrefersReducedMotion() {
    const [reduced, setReduced] = React.useState(false)
    React.useEffect(() => {
        if (typeof window === "undefined" || !window.matchMedia) return
        const mq = window.matchMedia("(prefers-reduced-motion: reduce)")
        const update = () => setReduced(mq.matches)
        update()
        mq.addEventListener?.("change", update)
        return () => mq.removeEventListener?.("change", update)
    }, [])
    return reduced
}

function useStableId() {
    // React.useId is stable between the server render and hydration
    const raw = React.useId()
    return "pip" + String(raw).replace(/[^a-zA-Z0-9_-]/g, "")
}

/**
 * A tiny pet that lives on your website.
 *
 * Accessibility: Pip is interactive content, not decoration. The pet is a real
 * <button> with a spoken label (name, species, mood, and what a tap does);
 * Feed / Play / Nap are buttons; meters use role="meter"; the greeting is a
 * role="status" bubble. All sprites and effects are aria-hidden.
 *
 * Reduced motion: follows the visitor's prefers-reduced-motion setting live.
 * With it on there is no wandering, no hop-in, no tap tricks, and no play
 * vignettes; blinks, feeding, naps and meter changes still work.
 *
 * @framerSupportedLayoutWidth any-prefer-fixed
 * @framerSupportedLayoutHeight any-prefer-fixed
 * @framerIntrinsicWidth 280
 * @framerIntrinsicHeight 320
 */
export default function Pip(incoming: Partial<PipProps>) {
    const p = { ...DEFAULTS, ...incoming } as PipProps
    const isCanvas = RenderTarget.current() === RenderTarget.canvas
    const reduced = usePrefersReducedMotion()
    const [mounted, setMounted] = React.useState(false)
    const uid = useStableId()
    const cwKey = p.species === "dog" ? p.dogColourway : p.species === "cat" ? p.catColourway : p.fishColourway
    const cw = COLOURWAYS[p.species]?.[cwKey]
    const primary = cwKey === "custom" || !cw ? p.primaryColor : cw[1]
    const secondary = cwKey === "custom" || !cw ? p.secondaryColor : cw[2]
    const care: CareOpts = { speed: SPEEDS[p.decaySpeed] ?? 1, nightOn: !!p.nightSleep, sleepFrom: p.sleepFrom, sleepTo: p.sleepTo }

    // ── State ─────────────────────────────────────────────────────────────
    const stateRef = React.useRef<PetState>(freshState(0))
    const [, setVersion] = React.useState(0)
    const rerender = React.useCallback(() => setVersion((v) => v + 1), [])
    const visit = React.useRef({ nightWoken: false, wokeAt: 0, tired: false, loaded: false })
    const [activity, setActivityState] = React.useState<Activity>(null)
    const activityRef = React.useRef<Activity>(null)
    const setActivity = React.useCallback((a: Activity) => {
        activityRef.current = a // the loop and QA read this synchronously
        setActivityState(a)
    }, [])
    const [happyUntil, setHappyUntil] = React.useState(0)
    const [greetingUntil, setGreetingUntil] = React.useState(0)
    const live = React.useRef({ p, care, reduced })
    live.current = { p, care, reduced }

    const save = React.useCallback(() => {
        if (isCanvas || typeof window === "undefined") return
        const s = stateRef.current
        s.lastSeen = qaClock()
        writeStore(live.current.p.petId, s)
        try {
            window.dispatchEvent(new CustomEvent("pip:saved", { detail: { id: live.current.p.petId, uid } }))
        } catch {}
    }, [isCanvas, uid])

    const isAsleep = React.useCallback(() => {
        const s = stateRef.current
        const { care: c } = live.current
        const now = qaClock()
        const night = c.nightOn && inNight(new Date(now), c.sleepFrom, c.sleepTo) && !visit.current.nightWoken
        const v = visit.current
        v.tired = (s.meters.rest < TIRED_BELOW || (v.tired && s.meters.rest < TIRED_WAKE_AT)) && now - v.wokeAt > 2 * 60 * 1000
        return s.napping || night || v.tired
    }, [])

    // ── Load once, on the client ──────────────────────────────────────────
    React.useEffect(() => {
        setMounted(true)
        if (isCanvas) return
        const now = qaClock()
        const { state, firstVisit, longAway } = loadPet(p.petId, now, care)
        stateRef.current = state
        visit.current.loaded = true
        writeStore(p.petId, state)
        if (firstVisit || longAway) {
            setGreetingUntil(now + 5000)
            if (!live.current.reduced) pendingHop.current = firstVisit ? "in" : "hop"
        }
        rerender()
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [p.petId, isCanvas])

    // Another instance with the same Pet ID saved: pick up its meters
    React.useEffect(() => {
        if (isCanvas) return
        const onSaved = (e: Event) => {
            const detail = (e as CustomEvent<PipSavedDetail>).detail
            if (!detail || detail.uid === uid || detail.id !== live.current.p.petId) return
            const s = readStore(live.current.p.petId)
            if (s) {
                stateRef.current = { ...s }
                rerender()
            }
        }
        window.addEventListener("pip:saved", onSaved)
        return () => window.removeEventListener("pip:saved", onSaved)
    }, [isCanvas, uid, rerender])

    // ── Real-time decay (1 s tick; paused while the tab is hidden) ────────
    React.useEffect(() => {
        if (isCanvas) return
        let lastTick = qaClock()
        let lastSave = lastTick
        const tick = () => {
            if (document.hidden) return
            const now = qaClock()
            const dt = Math.max(0, now - lastTick)
            lastTick = now
            const s = stateRef.current
            s.meters = decay(s.meters, dt / HOUR, isAsleep(), live.current.care.speed)
            if (now - lastSave > 15000) {
                lastSave = now
                save()
            }
            rerender()
        }
        const iv = setInterval(tick, 1000)
        const onVis = () => {
            if (document.hidden) {
                // Bank the time up to now, then save; hidden time never decays (D7)
                const now = qaClock()
                const s = stateRef.current
                s.meters = decay(s.meters, Math.max(0, now - lastTick) / HOUR, isAsleep(), live.current.care.speed)
                lastTick = now
                save()
            } else {
                lastTick = qaClock()
            }
        }
        const onHide = () => save()
        document.addEventListener("visibilitychange", onVis)
        window.addEventListener("pagehide", onHide)
        tickRef.current = tick
        return () => {
            clearInterval(iv)
            document.removeEventListener("visibilitychange", onVis)
            window.removeEventListener("pagehide", onHide)
            save()
        }
    }, [isCanvas, isAsleep, save, rerender])
    const tickRef = React.useRef<() => void>(() => {})

    // ── Derived view state ────────────────────────────────────────────────
    const s = stateRef.current
    const nowR = isCanvas ? 0 : qaClock()
    const asleep = isCanvas ? false : isAsleep()
    const mood: Mood = isCanvas ? "content" : moodFor(asleep, s.meters, nowR, s.lastCareAt)
    const stage: Stage = resolveStage(p.stage, p.grows, s.care)
    const happy = !asleep && nowR < happyUntil
    const showGreeting = !!p.greeting && nowR < greetingUntil && !asleep

    // ── Motion (framer-motion springs for squash and hop) ────────────────
    const body = useAnimationControls()
    const pendingHop = React.useRef<"in" | "hop" | null>(null)
    // Tricks spin/wiggle an inner group about the pet's centre, so squash and hop keep their ground origin
    const trick = useAnimationControls()
    const trickBusy = React.useRef(false)
    const trickCount = React.useRef(0)
    const burstReq = React.useRef(false)
    const [hearts, setHearts] = React.useState<number[]>([])
    const squash = React.useCallback(async () => {
        await body.start({ scaleX: 1.16, scaleY: 0.8 }, { duration: 0.07 })
        await body.start({ scaleX: 1, scaleY: 1 }, { type: "spring", stiffness: 600, damping: 9 })
    }, [body])
    const hop = React.useCallback(
        async (height = 22) => {
            await body.start({ y: -height }, { type: "spring", stiffness: 500, damping: 14 })
            await body.start({ y: 0 }, { type: "spring", stiffness: 420, damping: 11 })
        },
        [body]
    )
    React.useEffect(() => {
        if (!mounted || !pendingHop.current) return
        const kind = pendingHop.current
        pendingHop.current = null
        if (kind === "in") {
            body.set({ y: -90, opacity: 0 })
            body.start({ y: 0, opacity: 1 }, { type: "spring", stiffness: 260, damping: 13 })
        } else hop(26)
    })

    // ── Actions ───────────────────────────────────────────────────────────
    const touch = () => {
        visit.current.nightWoken = true
        visit.current.wokeAt = qaClock()
        visit.current.tired = false
    }
    const wakeIfAsleep = () => {
        if (!isAsleep()) return false
        stateRef.current.napping = false
        touch()
        hop(16)
        return true
    }

    const feed = React.useCallback(() => {
        const st = stateRef.current
        wakeIfAsleep()
        touch()
        const needed = st.meters.snacks < CARE_NEED_BELOW
        st.meters = { ...st.meters, snacks: clamp100(st.meters.snacks + FEED_GAIN) }
        if (needed) st.care += CARE_FEED
        st.lastCareAt = qaClock()
        save()
        const x = live.current.p.species === "goldfish" ? 100 : Math.max(30, Math.min(170, posRef.current.x + (posRef.current.x > 100 ? -34 : 34)))
        if (live.current.reduced) {
            setActivity({ kind: "feed", start: performance.now(), x })
            squash()
        } else setActivity({ kind: "feed", start: performance.now(), x })
        rerender()
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [save, squash, rerender])

    const play = React.useCallback(() => {
        if (activityRef.current?.kind === "play") {
            setActivity(null) // tapping Play again ends it early
            return
        }
        const st = stateRef.current
        wakeIfAsleep()
        touch()
        const needed = st.meters.play < CARE_NEED_BELOW
        st.meters = { ...st.meters, play: clamp100(st.meters.play + PLAY_GAIN), rest: clamp100(st.meters.rest - PLAY_REST_COST) }
        if (needed) st.care += CARE_PLAY
        st.lastCareAt = qaClock()
        save()
        if (live.current.reduced) {
            hop(8) // one gentle bounce, no vignette
        } else {
            const targets = [0, 1, 2].map(() => 50 + Math.random() * 100)
            setActivity({ kind: "play", start: performance.now(), targets })
        }
        rerender()
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [save, hop, rerender])

    const nap = React.useCallback(() => {
        const st = stateRef.current
        if (isAsleep()) {
            st.napping = false
            touch()
            hop(16)
        } else {
            st.napping = true
            setActivity(null)
        }
        save()
        rerender()
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isAsleep, save, hop, rerender])

    const doTrick = React.useCallback(async () => {
        if (trickBusy.current) return
        trickBusy.current = true
        const n = trickCount.current++
        const sp = live.current.p.species
        try {
            if (sp === "dog") {
                if (n % 2 === 0) {
                    // Backflip
                    hop(28)
                    await trick.start({ rotate: -360 }, { duration: 0.62, ease: [0.45, 0, 0.3, 1] })
                    trick.set({ rotate: 0 })
                } else {
                    // Happy wiggle, then a little hop
                    await trick.start({ rotate: [0, -12, 12, -10, 10, 0] }, { duration: 0.6 })
                    await hop(18)
                }
            } else if (sp === "cat") {
                if (n % 2 === 0) {
                    // Butt-wiggle, then pounce
                    await trick.start({ x: [0, -3, 3, -3, 3, 0] }, { duration: 0.45 })
                    await hop(34)
                } else {
                    // Big stretch
                    await trick.start({ scaleX: 1.22, scaleY: 0.84 }, { duration: 0.35, ease: "easeOut" })
                    await trick.start({ scaleX: 1, scaleY: 1 }, { type: "spring", stiffness: 380, damping: 10 })
                }
            } else {
                // Goldfish: a loop-the-loop and a burst of bubbles
                burstReq.current = true
                await trick.start({ rotate: 360 }, { duration: 0.7, ease: [0.45, 0, 0.3, 1] })
                trick.set({ rotate: 0 })
            }
        } finally {
            trickBusy.current = false
        }
    }, [trick, hop])

    const tapPet = React.useCallback(() => {
        if (wakeIfAsleep()) {
            save()
            rerender()
            return
        }
        touch()
        squash()
        setHappyUntil(qaClock() + 1200)
        const how = live.current.p.tapReaction || "trick"
        if (how !== "squash") {
            const id = Date.now() + Math.random()
            setHearts((h) => [...h.slice(-3), id])
            setTimeout(() => setHearts((h) => h.filter((x) => x !== id)), 1400)
        }
        if (how === "trick" && !live.current.reduced) setTimeout(() => doTrick(), 160)
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [squash, save, rerender, doTrick])

    const dismiss = React.useCallback(() => {
        stateRef.current.dismissed = true
        save()
        rerender()
    }, [save, rerender])

    // ── The single animation loop ─────────────────────────────────────────
    const svgRef = React.useRef<SVGSVGElement>(null)
    const posRef = React.useRef<PetPos>({ x: 100, y: -1, face: 1, target: 100, nextWander: 0, vx: 0, pounceAt: 0, nearSince: 0 })
    const pointer = React.useRef({ x: -1e6, y: -1e6, t: 0 })
    const framesRef = React.useRef(0)

    React.useEffect(() => {
        if (isCanvas) return
        const onMove = (e: PointerEvent) => {
            pointer.current = { x: e.clientX, y: e.clientY, t: performance.now() }
        }
        window.addEventListener("pointermove", onMove, { passive: true })
        return () => window.removeEventListener("pointermove", onMove)
    }, [isCanvas])

    React.useEffect(() => {
        if (isCanvas || !mounted) return
        const svg = svgRef.current
        if (!svg) return
        let raf = 0
        let running = false
        let onScreen = true
        let last = 0
        let t = 0
        let rect = svg.getBoundingClientRect()
        let rectAt = 0
        let blinkAt = 1.5
        let blinkEnd = 0
        let earAt = 3
        let whiskerAt = 2
        let twitchStart = -10
        let whiskerDir = 1
        const bubbles = Array.from(svg.querySelectorAll<SVGCircleElement>("[data-bubble]"))
        const bubbleState = bubbles.map(() => ({ x: 0, y: -100, r: 2, alive: false }))
        let bubbleAcc = 0
        const zs = Array.from(svg.querySelectorAll<SVGTextElement>("[data-z]"))

        const q = (sel: string) => Array.from(svg.querySelectorAll<SVGGraphicsElement>(sel))
        let hooks = { thought: q("[data-thought]")[0], pos: q("[data-pos]")[0], eyes: q("[data-eye]"), pupils: q("[data-pupil]"), tail: q("[data-tail]")[0], stripe: q("[data-tail-stripe]")[0], ear: q("[data-ear]")[0], plant: q("[data-plant]")[0], props: q("[data-prop]"), tongue: q("[data-tongue]")[0], whiskers: q("[data-whisker]") }
        let hookVersion = -1

        const frame = (ts: number) => {
            raf = 0
            if (!running) return
            framesRef.current++
            const dt = last ? Math.min(0.05, (ts - last) / 1000) : 0
            last = ts
            t += dt
            const { p: P, reduced: R } = live.current
            const ver = Number(svg.getAttribute("data-version") || 0)
            if (ver !== hookVersion) {
                hookVersion = ver
                hooks = { thought: q("[data-thought]")[0], pos: q("[data-pos]")[0], eyes: q("[data-eye]"), pupils: q("[data-pupil]"), tail: q("[data-tail]")[0], stripe: q("[data-tail-stripe]")[0], ear: q("[data-ear]")[0], plant: q("[data-plant]")[0], props: q("[data-prop]"), tongue: q("[data-tongue]")[0], whiskers: q("[data-whisker]") }
            }
            if (ts - rectAt > 400) {
                rect = svg.getBoundingClientRect()
                rectAt = ts
            }
            const asleepNow = svg.getAttribute("data-asleep") === "1"
            const moodNow = (svg.getAttribute("data-mood") || "content") as Mood
            const st = stateRef.current
            const pos = posRef.current
            const fish = P.species === "goldfish"
            const bowl = bowlGeometry((svg.getAttribute("data-stage") || "grown") as Stage)
            if (pos.y < 0) {
                // start at rest, not mid-swim
                pos.x = fish ? bowl.rest.x : pos.x
                pos.y = fish ? bowl.rest.y : 140
            }
            const vb = { w: 200, h: 160 }
            const sx = rect.width / vb.w || 1
            const sy = rect.height / vb.h || 1
            const cur = { x: (pointer.current.x - rect.left) / sx, y: (pointer.current.y - rect.top) / sy }
            const near = pointer.current.x > rect.left - 80 && pointer.current.x < rect.right + 80 && pointer.current.y > rect.top - 80 && pointer.current.y < rect.bottom + 80
            if (near) pos.nearSince = pos.nearSince || ts
            else pos.nearSince = 0
            const watching = near && ts - pos.nearSince > 600
            const act = activityRef.current
            // rAF's frame timestamp can predate an activity started mid-frame (act.start
            // comes from performance.now()), so clamp: a negative actT indexed
            // act.targets[-1] and turned the pet's x into NaN for good.
            const actT = act ? Math.max(0, (ts - act.start) / 1000) : 0

            // ── Position ────────────────────────────────────────────────
            if (fish) {
                if (asleepNow) {
                    pos.x += (bowl.cx - pos.x) * Math.min(1, dt * 0.8)
                    pos.y += (bowl.cy + bowl.r * 0.34 - pos.y) * Math.min(1, dt * 0.8)
                } else if (R) {
                    // Reduced motion: no patrol — the fish holds its place
                } else if (act?.kind === "feed") {
                    pos.x += (bowl.cx - pos.x) * Math.min(1, dt * 2.5)
                    pos.y += (bowl.water + bowl.r * 0.18 - pos.y) * Math.min(1, dt * 2.5)
                } else if (act?.kind === "play") {
                    const a = (actT / 2.5) * Math.PI * 2 // two loops in 5 s
                    const tx = bowl.cx + Math.cos(a) * bowl.r * 0.32
                    const ty = bowl.cy + Math.sin(a) * bowl.r * 0.28
                    pos.x += (tx - pos.x) * Math.min(1, dt * 6)
                    pos.y += (ty - pos.y) * Math.min(1, dt * 6)
                } else {
                    const w = 0.45
                    let tx = bowl.cx + bowl.r * 0.36 * Math.sin(w * t)
                    const ty = bowl.cy + bowl.r * 0.12 * Math.sin(2 * w * t)
                    if (near && pointer.current.x > -1e5) tx += Math.max(-1, Math.min(1, (cur.x - bowl.cx) / 60)) * bowl.r * 0.22 // hoping for food
                    pos.x += (tx - pos.x) * Math.min(1, dt * 1.5)
                    pos.y += (ty - pos.y) * Math.min(1, dt * 1.5)
                }
            } else {
                let target = pos.target
                let speed = 28
                if (asleepNow || R) target = pos.x
                else if (act?.kind === "feed") {
                    target = act.x - (act.x > pos.x ? 18 : -18)
                    speed = 60
                } else if (act?.kind === "play") {
                    const i = Math.min(2, Math.floor(actT / 1.66))
                    target = act.targets[i]
                    speed = 110
                } else if (watching) {
                    target = pos.x
                    // Cat pounces at a cursor that wanders close, when Play is high
                    if (P.species === "cat" && st.meters.play > 60 && Math.abs(cur.x - pos.x) < 55 && cur.y > 40 && ts - pos.pounceAt > 4000) {
                        pos.pounceAt = ts
                        pos.target = Math.max(40, Math.min(160, cur.x))
                        hop(18)
                    }
                } else if (t > pos.nextWander) {
                    pos.target = 55 + Math.random() * 90
                    pos.nextWander = t + 3 + Math.random() * 4
                }
                if (!asleepNow && !R && !act && !watching) target = pos.target
                if (ts - pos.pounceAt < 700) {
                    target = pos.target
                    speed = 140
                }
                const d = target - pos.x
                const step = Math.sign(d) * Math.min(Math.abs(d), speed * dt)
                pos.x += step
                if (Math.abs(step) > 0.05) pos.face = step > 0 ? 1 : -1
                else if (watching && !asleepNow) pos.face = cur.x >= pos.x ? 1 : -1
                pos.y = 140
            }
            if (fish && !asleepNow) {
                const vx = pos.x - (pos.px ?? pos.x)
                if (Math.abs(vx) > 0.02) pos.face = vx > 0 ? 1 : -1
            }
            if (!Number.isFinite(pos.x) || !Number.isFinite(pos.y)) {
                // Never let a bad frame strand the pet at the SVG origin
                pos.x = fish ? bowl.rest.x : 100
                pos.y = fish ? bowl.rest.y : 140
            }
            pos.px = pos.x
            const scale = 1 // sprite size is baked into PetSprite (stage × Size)
            const petH = Number(hooks.pos?.querySelector("[data-h]")?.getAttribute("data-h") || 100)
            hooks.pos?.setAttribute("transform", `translate(${pos.x.toFixed(2)},${pos.y.toFixed(2)}) scale(${pos.face},1)`)
            if (fish) hooks.pos?.setAttribute("opacity", asleepNow ? "0.65" : "1")

            if (hooks.thought) {
                const tx = Math.max(16, Math.min(184, pos.x + (fish ? 8 : 18) * pos.face))
                const ty = Math.max(16, fish ? pos.y - petH * 0.5 - 14 : pos.y - petH - 8)
                hooks.thought.setAttribute("transform", `translate(${tx.toFixed(1)},${ty.toFixed(1)})`)
            }

            // ── Blink ───────────────────────────────────────────────────
            if (t > blinkAt) {
                blinkEnd = t + 0.12
                blinkAt = t + 2.5 + Math.random() * 3
            }
            const blinking = t < blinkEnd
            for (const e of hooks.eyes) {
                const cy = e.getAttribute("data-cy") || "0"
                e.setAttribute("transform", blinking ? `translate(0,${cy}) scale(1,0.1) translate(0,${-Number(cy)})` : "")
            }

            // ── Pupils track the cursor (clamped travel) ────────────────
            const headX = pos.x
            const headY = fish ? pos.y : pos.y - petH * 0.62
            let dx = cur.x - headX
            let dy = cur.y - headY
            const len = Math.hypot(dx, dy) || 1
            const travel = pointer.current.x < -1e5 ? 0 : Math.min(1, len / 40)
            dx = (dx / len) * travel * pos.face
            dy = (dy / len) * travel
            for (const pu of hooks.pupils) {
                const r = Number(pu.getAttribute("data-r") || 4) * 0.2 // clamped travel: a fifth of the eye
                pu.setAttribute("transform", `translate(${(dx * r).toFixed(2)},${(dy * r).toFixed(2)})`)
            }

            // ── Tails, ears, plant ──────────────────────────────────────
            const tail = hooks.tail
            if (tail) {
                const kind = tail.getAttribute("data-kind")
                if (kind === "cat") {
                    const lash = moodNow === "bored" ? 18 * Math.sin(t * 5) : 8 * Math.sin(t * 1.4)
                    const tip = tail.getAttribute("data-asleep") === "1" ? "M-24,-8 C-34,-4 -30,4 -12,4" : `M-24,-14 C-40,-20 ${-44 + lash * 0.4},-40 ${-36 + lash},-52`
                    const d = R ? "M-24,-14 C-40,-20 -44,-40 -36,-52" : tip
                    tail.setAttribute("d", d)
                    hooks.stripe?.setAttribute("d", d)
                } else if (kind === "fish" || kind === "fancy") {
                    const w = asleepNow ? 0.6 : moodNow === "thrilled" ? 3 : 1.6
                    const k = Math.sin(t * w * 3) * (R ? 0 : 5)
                    tail.setAttribute(
                        "d",
                        kind === "fancy"
                            ? `M-12,0 C-26,${-16 + k} -36,${-12 + k} -32,${k * 0.6} C-36,${12 + k} -26,${16 + k} -12,0 Z`
                            : `M-12,0 L-24,${-9 + k * 0.5} L-22,${k * 0.3} L-24,${9 + k * 0.5} Z`
                    )
                } else if (P.species === "cat") {
                    // Cat: lazy flick when idle, lashing when bored
                    const ang = R || asleepNow ? 0 : moodNow === "bored" ? Math.sin(t * 6) * 14 : Math.sin(t * 1.3) * 6
                    tail.setAttribute("transform", `rotate(${ang.toFixed(1)} ${tail.getAttribute("data-ox")} ${tail.getAttribute("data-oy")})`)
                } else {
                    // Dog: wag speed follows mood — fastest just after play, faster when Play is high
                    const speed = asleepNow ? 0 : moodNow === "thrilled" || act?.kind === "play" ? 16 : moodNow === "content" ? 4 + (st.meters.play / 100) * 6 : moodNow === "hungry" ? 3 : 1.5
                    const ang = R ? 0 : Math.sin(t * speed) * 16
                    const ox = tail.getAttribute("data-ox")
                    const oy = tail.getAttribute("data-oy")
                    tail.setAttribute("transform", `rotate(${ang.toFixed(1)} ${ox} ${oy})`)
                }
            }
            // ── Dog tongue: pants in and out about its root ─────────────
            if (hooks.tongue) {
                const tg = hooks.tongue
                const rate = asleepNow ? 1.1 : moodNow === "thrilled" || act?.kind === "play" ? 11 : moodNow === "content" ? 5 : moodNow === "hungry" ? 2.2 : 3
                const depth = asleepNow ? 0.06 : moodNow === "thrilled" || act?.kind === "play" ? 0.32 : 0.18
                // Hungry dogs keep the tongue a little tucked in; asleep it rests just out
                const base = asleepNow ? 0.8 : moodNow === "hungry" ? 0.85 : 1.05
                const k = R ? 1 : base + Math.sin(t * rate) * depth
                const oy = Number(tg.getAttribute("data-oy"))
                tg.setAttribute("transform", `translate(0,${oy.toFixed(2)}) scale(1,${k.toFixed(3)}) translate(0,${(-oy).toFixed(2)})`)
                tg.setAttribute("data-k", k.toFixed(3))
            }

            // ── Cat whiskers: gentle sway plus a quick twitch now and then
            if (hooks.whiskers.length) {
                if (t > whiskerAt) {
                    twitchStart = t
                    whiskerAt = t + (moodNow === "thrilled" ? 1.2 : 2.5) + Math.random() * 3.5
                    whiskerDir = Math.random() < 0.5 ? -1 : 1
                }
                // A twitch is a quick double flick lasting ~0.4 s
                const u = (t - twitchStart) / 0.4
                const twitch = u >= 0 && u <= 1 ? Math.sin(u * Math.PI * 2) * (1 - u) : 0
                for (const w of hooks.whiskers) {
                    const side = Number(w.getAttribute("data-whisker") || 1)
                    const sway = asleepNow ? Math.sin(t * 0.7) * 1.5 : Math.sin(t * 1.3 + side) * 2.5
                    const tw = asleepNow ? 0 : twitch * 10 * whiskerDir
                    // Mirror the two sides: both pairs lift (or drop) together
                    const ang = R ? 0 : (sway + tw) * side
                    w.setAttribute("transform", `rotate(${ang.toFixed(2)} ${w.getAttribute("data-ox")} ${w.getAttribute("data-oy")})`)
                }
            }

            if (hooks.ear) {
                if (t > earAt) earAt = t + 4 + Math.random() * 5
                const tw = earAt - t > 4 && P.species === "cat" && !R ? -14 : 0
                hooks.ear.setAttribute("transform", tw ? `rotate(${tw} ${hooks.ear.getAttribute("data-ox")} ${hooks.ear.getAttribute("data-oy")})` : "")
            }
            if (hooks.plant && !R) hooks.plant.setAttribute("transform", `rotate(${(Math.sin(t * 0.9) * 3).toFixed(2)} 80 136)`)

            // ── Activity props (snack, ball, dot, flakes, hoop) ─────────
            for (const el of hooks.props) {
                const role = el.getAttribute("data-prop")
                if (!act) {
                    el.setAttribute("opacity", "0")
                    continue
                }
                if (act.kind === "feed" && role === "snack") {
                    const fall = Math.min(1, actT / 0.5)
                    const eaten = actT > 1.2 ? Math.min(1, (actT - 1.2) / 1.2) : 0
                    const y = fish ? bowl.water + Math.min(1, actT / 1.5) * 8 : -10 + fall * 146
                    el.setAttribute("transform", `translate(${act.x},${y}) scale(${(1 - eaten * 0.9).toFixed(2)})`)
                    el.setAttribute("opacity", R ? String(Math.max(0, 1 - actT / 1.5)) : String(1 - eaten))
                } else if (act.kind === "play" && role === "toy") {
                    const i = Math.min(2, Math.floor(actT / 1.66))
                    const k = (actT - i * 1.66) / 1.66
                    const from = i === 0 ? pos.x : act.targets[i - 1]
                    const to = act.targets[i]
                    if (P.species === "dog") {
                        const x = from + (to - from) * Math.min(1, k * 1.6)
                        const y = 134 - Math.sin(Math.min(1, k * 1.6) * Math.PI) * 60
                        el.setAttribute("transform", `translate(${x.toFixed(1)},${y.toFixed(1)})`)
                    } else if (P.species === "cat") {
                        const x = to + Math.sin(actT * 9) * 6
                        el.setAttribute("transform", `translate(${x.toFixed(1)},${(136 - Math.abs(Math.sin(actT * 7)) * 4).toFixed(1)})`)
                    } else {
                        el.setAttribute("transform", `translate(${bowl.cx},${bowl.cy}) scale(${(bowl.r / 70).toFixed(3)})`)
                    }
                    el.setAttribute("opacity", "1")
                } else el.setAttribute("opacity", "0")
            }
            if (act && !R) {
                if (act.kind === "feed") {
                    // Chomp squash ×3 between 1.2 s and 2.4 s
                    const c = Math.floor((actT - 1.2) / 0.4)
                    if (actT > 1.2 && c < 3 && c !== act.lastChomp) {
                        act.lastChomp = c
                        squash()
                    }
                    if (actT > 2.7) setActivity(null)
                } else if (act.kind === "play") {
                    const i = Math.floor(actT / 1.66)
                    if (P.species === "cat" && i !== act.lastPounce && i < 3) {
                        act.lastPounce = i
                        setTimeout(() => hop(20), 700)
                    }
                    if (fish && actT > 4.6 && !act.burst) {
                        act.burst = true
                        for (let b = 0; b < bubbleState.length; b++) bubbleState[b] = { x: bowl.cx + (Math.random() - 0.5) * 30, y: bowl.cy + (Math.random() - 0.5) * 20, r: 1.5 + Math.random() * 2.5, alive: true }
                    }
                    if (actT * 1000 > PLAY_MS) setActivity(null)
                }
            } else if (act && R && actT > 1.6) setActivity(null)

            // ── Bubbles (goldfish) ──────────────────────────────────────
            if (fish && bubbles.length && burstReq.current) {
                burstReq.current = false
                const sp = hooks.pos?.querySelector("[data-mx]")
                const mx = sp ? Number(sp.getAttribute("data-mx")) : petH * 0.45
                const my = sp ? Number(sp.getAttribute("data-my")) : -2
                for (let b = 0; b < 5; b++) bubbleState[b] = { x: pos.x + mx * pos.face + (Math.random() - 0.5) * 8, y: pos.y + my - b * 5, r: 1.4 + Math.random() * 2.2, alive: true }
            }
            if (fish && bubbles.length) {
                const rate = R || asleepNow ? 0 : moodNow === "thrilled" ? 1.6 : moodNow === "content" ? 0.6 : 0.25
                bubbleAcc += rate * dt
                if (bubbleAcc >= 1) {
                    bubbleAcc = 0
                    const free = bubbleState.findIndex((b) => !b.alive)
                    if (free >= 0) {
                        // Bubbles leave the fish's mouth (sprite anchor, flipped with the fish)
                        const sp = hooks.pos?.querySelector("[data-mx]")
                        const mx = sp ? Number(sp.getAttribute("data-mx")) : petH * 0.45
                        const my = sp ? Number(sp.getAttribute("data-my")) : -2
                        bubbleState[free] = { x: pos.x + mx * pos.face, y: pos.y + my - 1, r: 1.2 + Math.random() * 1.6, alive: true }
                    }
                }
                bubbleState.forEach((b, i) => {
                    if (b.alive) {
                        b.y -= 22 * dt
                        b.x += Math.sin(t * 3 + i) * 0.15
                        if (b.y < bowl.water + 2) b.alive = false
                    }
                    bubbles[i].setAttribute("cx", b.x.toFixed(1))
                    bubbles[i].setAttribute("cy", b.y.toFixed(1))
                    bubbles[i].setAttribute("r", b.r.toFixed(1))
                    bubbles[i].setAttribute("opacity", b.alive ? "0.85" : "0")
                })
            }

            // ── Floating Z's while asleep ───────────────────────────────
            zs.forEach((z, i) => {
                if (!asleepNow) {
                    z.setAttribute("opacity", "0")
                    return
                }
                const k = ((t * 0.45 + i / zs.length) % 1)
                const zx = pos.x + (fish ? 14 : petH * 0.3) + k * 14
                const zy = (fish ? pos.y - 12 : pos.y - petH * 0.55) - k * 26
                z.setAttribute("x", zx.toFixed(1))
                z.setAttribute("y", zy.toFixed(1))
                z.setAttribute("opacity", R ? (i === 0 ? "0.8" : "0") : (Math.sin(k * Math.PI) * 0.85).toFixed(2))
            })

            raf = requestAnimationFrame(frame)
        }

        const shouldRun = () => !document.hidden && onScreen
        const start = () => {
            if (running || !shouldRun()) return
            running = true
            last = 0
            raf = requestAnimationFrame(frame)
        }
        const stop = () => {
            running = false
            if (raf) cancelAnimationFrame(raf)
            raf = 0
        }
        const sync = () => (shouldRun() ? start() : stop())
        const onVis = () => sync()
        document.addEventListener("visibilitychange", onVis)
        let io: IntersectionObserver | null = null
        if (typeof IntersectionObserver !== "undefined") {
            io = new IntersectionObserver((entries) => {
                onScreen = entries.some((e) => e.isIntersecting)
                sync()
            })
            io.observe(svg)
        }
        sync()
        loopRef.current = { isRunning: () => running }
        return () => {
            stop()
            document.removeEventListener("visibilitychange", onVis)
            io?.disconnect()
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isCanvas, mounted, p.species, p.mode, p.podCorner, s.dismissed])
    const loopRef = React.useRef<{ isRunning: () => boolean }>({ isRunning: () => false })

    // ── QA hook (only when a harness asks for it) ─────────────────────────
    React.useEffect(() => {
        const w = qaWindow()
        if (isCanvas || !w || !w.__PIP_QA__) return
        w.__pipLib = { decay, offlineDecay, stageFor, moodFor, inNight, loadPet, freshState, RATES, SPEEDS, KEY_PREFIX, OFFLINE_CAP_HOURS }
        const handle: PipQAHandle = {
            id: live.current.p.petId,
            species: live.current.p.species,
            getState: () => JSON.parse(JSON.stringify(stateRef.current)),
            setCare: (n: number) => {
                stateRef.current.care = n
                rerender()
            },
            setMeters: (m: Partial<Meters>) => {
                stateRef.current.meters = { ...stateRef.current.meters, ...m }
                rerender()
            },
            isAsleep: () => isAsleep(),
            mood: () => moodFor(isAsleep(), stateRef.current.meters, qaClock(), stateRef.current.lastCareAt),
            stage: () => resolveStage(live.current.p.stage, live.current.p.grows, stateRef.current.care),
            tricks: () => trickCount.current,
            activity: () => (activityRef.current ? activityRef.current.kind : null),
            feed: () => feed(),
            play: () => play(),
            nap: () => nap(),
            tap: () => tapPet(),
            tick: () => tickRef.current(),
            frames: () => framesRef.current,
            loopRunning: () => loopRef.current.isRunning(),
            pos: () => ({ ...posRef.current }),
            uid,
        }
        const list = (w.__pip = w.__pip || [])
        list.push(handle)
        return () => {
            const i = list.indexOf(handle)
            if (i >= 0) list.splice(i, 1)
        }
    }, [isCanvas, uid, feed, play, nap, tapPet, isAsleep, rerender])

    // ── Render ────────────────────────────────────────────────────────────
    const dismissed = !isCanvas && s.dismissed && p.mode === "pod"
    const pod = p.mode === "pod" && !isCanvas
    const habitatInk = isDark(p.habitatColor) ? "#FFF8EE" : "#2A2018"
    const subInk = isDark(p.habitatColor) ? "rgba(255,248,238,0.72)" : "rgba(42,32,24,0.66)"
    const label = `${p.petName || "Pip"}, a ${p.species === "goldfish" ? "goldfish" : p.species}, ${asleep ? "asleep" : `feeling ${mood}`}. Tap to ${asleep ? "wake" : "pet"}.`
    const icon = isCanvas ? null : MOOD_ICON[mood]
    const fish = p.species === "goldfish"
    const btnSet = p.visitorButtons
    const podWidth = Math.round(200 * Math.max(0.6, Math.min(1.6, p.size / 100)))
    const compact = pod && podWidth < 180
    // Deterministic (same on server and client): tells the loop to re-query its hooks
    const skinVersion = `${p.species}|${stage}|${asleep ? "sleep" : "awake"}|${mood}|${happy}|${primary}|${secondary}|${p.size}`
    let versionNum = 0
    for (let i = 0; i < skinVersion.length; i++) versionNum = (versionNum * 31 + skinVersion.charCodeAt(i)) >>> 0
    const geo = fish ? bowlGeometry(stage) : null
    const sizeK = p.mode === "pod" ? 1 : Math.max(0.4, Math.min(1.6, p.size / 100))

    const frameStyle: React.CSSProperties =
        p.habitatStyle === "bare"
            ? { background: "transparent" }
            : p.habitatStyle === "soft"
              ? { background: `radial-gradient(120% 90% at 50% 20%, ${shade(p.habitatColor, 0.35)} 0%, ${p.habitatColor} 70%)`, borderRadius: 28 }
              : { background: p.habitatColor, borderRadius: 20, border: `1px solid ${isDark(p.habitatColor) ? "rgba(255,255,255,0.12)" : "rgba(42,32,24,0.12)"}`, boxShadow: "0 1px 2px rgba(0,0,0,0.08), 0 8px 24px rgba(0,0,0,0.08)" }

    const css = `
.${uid} button { font: inherit; cursor: pointer; }
.${uid} button:focus-visible { outline: 2px solid ${habitatInk}; outline-offset: 2px; }
.${uid} .pip-btn:hover { background: ${isDark(p.habitatColor) ? "rgba(255,255,255,0.18)" : "rgba(42,32,24,0.12)"}; }
`

    const meter = (name: string, value: number, kind: "snack" | "ball" | "moon", color: string) => (
        <div key={name} role="meter" aria-label={name} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(value)} style={{ display: "flex", alignItems: "center", gap: 6, flex: 1, minWidth: 0 }}>
            <svg width={14} height={14} viewBox="-10 -10 20 20" aria-hidden="true" style={{ flex: "none" }}>
                <Icon kind={kind} size={18} color={color} />
            </svg>
            <div style={{ flex: 1, height: 6, borderRadius: 3, background: isDark(p.habitatColor) ? "rgba(255,255,255,0.14)" : "rgba(42,32,24,0.1)", overflow: "hidden" }}>
                <div style={{ width: `${clamp100(value)}%`, height: "100%", borderRadius: 3, background: color, transition: "width 400ms ease" }} />
            </div>
        </div>
    )

    const button = (key: string, text: string, onClick: () => void, pressed?: boolean) => (
        <button key={key} type="button" className="pip-btn" onClick={onClick} aria-pressed={pressed} style={{ flex: 1, minWidth: 0, border: "none", borderRadius: 999, padding: compact ? "5px 6px" : "7px 10px", fontSize: compact ? 12 : 13, fontWeight: 600, color: habitatInk, background: isDark(p.habitatColor) ? "rgba(255,255,255,0.1)" : "rgba(42,32,24,0.07)", transition: "background 150ms" }}>
            {text}
        </button>
    )

    const habitat = (
        <div className={uid} style={{ position: "relative", width: "100%", height: "100%", display: "flex", flexDirection: "column", overflow: "hidden", fontFamily: "Inter, system-ui, -apple-system, sans-serif", color: habitatInk, boxSizing: "border-box", padding: p.habitatStyle === "bare" ? 0 : compact ? 8 : 12, ...frameStyle }}>
            <style>{css}</style>
            {p.petName && p.habitatStyle !== "bare" && (
                <div style={{ position: "absolute", left: compact ? 8 : 12, top: compact ? 8 : 12, fontSize: compact ? 11 : 12, fontWeight: 700, letterSpacing: "0.02em", padding: "3px 9px", borderRadius: 999, background: isDark(p.habitatColor) ? "rgba(255,255,255,0.1)" : "rgba(42,32,24,0.07)", zIndex: 2 }}>{p.petName}</div>
            )}
            {pod && p.allowHide && (
                <button type="button" onClick={dismiss} aria-label={`Hide ${p.petName || "Pip"}`} style={{ position: "absolute", right: 6, top: 6, width: 24, height: 24, border: "none", borderRadius: 12, background: "transparent", color: subInk, fontSize: 16, lineHeight: "24px", padding: 0, zIndex: 3 }}>
                    ×
                </button>
            )}
            {showGreeting && (
                <div role="status" style={{ position: "absolute", left: "50%", top: compact ? 30 : 38, transform: "translateX(-50%)", width: "max-content", maxWidth: "86%", boxSizing: "border-box", padding: "6px 12px", borderRadius: 14, fontSize: compact ? 12 : 13, fontWeight: 500, lineHeight: 1.35, textAlign: "center", background: isDark(p.habitatColor) ? "rgba(255,255,255,0.92)" : "#FFFFFF", color: "#2A2018", boxShadow: "0 2px 10px rgba(0,0,0,0.12)", zIndex: 2 }}>{greetingText(p.greeting, p.petName)}</div>
            )}
            <button type="button" onClick={tapPet} aria-label={label} style={{ position: "relative", flex: 1, minHeight: 0, width: "100%", border: "none", padding: 0, background: "transparent", display: "block", borderRadius: 12 }}>
                <svg
                    ref={svgRef}
                    viewBox="0 0 200 160"
                    preserveAspectRatio="xMidYMax meet"
                    aria-hidden="true"
                    data-version={versionNum}
                    data-asleep={asleep ? "1" : "0"}
                    data-mood={mood}
                    data-stage={stage}
                    data-happy={happy ? "1" : "0"}
                    style={{ position: "absolute", inset: 0, width: "100%", height: "100%", overflow: "visible", display: "block" }}
                >
                    <defs>
                        {[["tp", primary], ["ts", secondary]].map(([k, c]) => (
                            <filter key={k} id={`${uid}-${k}`} x="0" y="0" width="1" height="1" colorInterpolationFilters="sRGB">
                                <feFlood floodColor={c} result="flood" />
                                <feComposite in="flood" in2="SourceAlpha" operator="in" result="tint" />
                                <feBlend in="tint" in2="SourceGraphic" mode="multiply" result="mul" />
                                <feComponentTransfer in="mul">
                                    <feFuncR type="linear" slope="1.06" />
                                    <feFuncG type="linear" slope="1.06" />
                                    <feFuncB type="linear" slope="1.06" />
                                </feComponentTransfer>
                            </filter>
                        ))}
                        {geo && (
                            <clipPath id={`${uid}-water`}>
                                <circle cx={geo.cx} cy={geo.cy} r={geo.r * 0.96} />
                            </clipPath>
                        )}
                    </defs>
                    {fish ? <BowlLayer stage={stage} which="back" /> : <ellipse cx={100} cy={141} rx={70} ry={4} fill={habitatInk} opacity={0.08} />}
                    {/* Feed / play props, driven by the loop */}
                    <g data-prop="snack" opacity={0}>
                        {fish ? (
                            <g>{[-14, -6, 2, 9, 15].map((fx, i) => <rect key={i} x={fx} y={(i % 2) * 3} width={3.4} height={2.2} rx={0.8} fill="#E07A3F" transform={`rotate(${i * 30} ${fx} 0)`} />)}</g>
                        ) : (
                            <g transform="translate(0,-4)"><Icon kind="snack" size={18} color="#C98B4E" /></g>
                        )}
                    </g>
                    <g data-prop="toy" opacity={0}>
                        {p.species === "dog" && <Icon kind="ball" size={14} color="#E25D6A" />}
                        {p.species === "cat" && <circle r={3} fill="#E5484D" style={{ filter: "drop-shadow(0 0 3px rgba(229,72,77,0.8))" }} />}
                        {fish && <circle r={24} fill="none" stroke="#F2C94C" strokeWidth={3} />}
                    </g>
                    <g data-pos="" transform={`translate(${geo ? geo.rest.x : 100},${geo ? geo.rest.y : 140})`}>
                        {/* Origins are explicit px in the pet's local frame (feet at 0,0;
                            fish centred on 0,0). Fractional origins resolve against getBBox,
                            which includes the whole unclipped sprite atlas, so flips and
                            squashes pivoted far outside the pet. */}
                        <motion.g animate={body} initial={false} style={{ originX: "0px", originY: "0px" }}>
                            <motion.g data-trick="" animate={trick} initial={false} style={{ originX: "0px", originY: fish ? "0px" : `${(petTopY(p.species, stage, sizeK) / 2).toFixed(1)}px` }}>
                                <PetSprite species={p.species} stage={stage} pose={asleep ? "sleep" : "awake"} uid={uid} mood={mood} happy={happy} size={sizeK} />
                            </motion.g>
                        </motion.g>
                        {hearts.map((id) => {
                            const top = petTopY(p.species, stage, fish ? 1 : sizeK)
                            return (
                                <g key={id} data-heart="" transform={`translate(0,${(top - 4).toFixed(1)})`} pointerEvents="none">
                                    {[-14, 0, 14].map((dx, i) => (
                                        <motion.path
                                            key={i}
                                            d={HEART}
                                            fill={i === 1 ? "#E8577A" : "#F08AA2"}
                                            initial={{ x: dx * 0.3, y: 0, scale: 0.4, opacity: 0 }}
                                            animate={reduced ? { opacity: [0, 1, 0] } : { x: dx, y: -22 - i * 5, scale: i === 1 ? 1.25 : 0.9, opacity: [0, 1, 0] }}
                                            transition={{ duration: 1.2, delay: i * 0.08, ease: "easeOut" }}
                                        />
                                    ))}
                                </g>
                            )
                        })}
                    </g>
                    {geo && <rect x={0} y={geo.water} width={200} height={160} fill="#9FD3F5" opacity={0.16} clipPath={`url(#${uid}-water)`} />}
                    {fish && <BowlLayer stage={stage} which="glass" />}
                    {fish && Array.from({ length: 8 }).map((_, i) => <circle key={i} data-bubble="" cx={0} cy={-100} r={2} fill="none" stroke="rgba(255,255,255,0.9)" strokeWidth={1} opacity={0} />)}
                    {[0, 1, 2].map((i) => (
                        <text key={i} data-z="" x={0} y={0} opacity={0} fontSize={11 + i * 2} fontWeight={700} fill={subInk} fontFamily="Inter, system-ui, sans-serif">z</text>
                    ))}
                    {icon && !showGreeting && (
                        <g data-thought="" transform="translate(100,22)">
                            <circle cx={-12} cy={16} r={2.2} fill="#fff" opacity={0.95} />
                            <rect x={-13} y={-13} width={26} height={24} rx={12} fill="#fff" opacity={0.95} />
                            <g transform="translate(0,-1)"><Icon kind={icon} size={15} /></g>
                        </g>
                    )}
                </svg>
            </button>
            {p.showMeters && (
                <div style={{ display: "flex", gap: compact ? 6 : 10, marginTop: compact ? 6 : 10 }}>
                    {meter("Snacks", s.meters.snacks, "snack", "#E39A4F")}
                    {meter("Play", s.meters.play, "ball", "#5FA56C")}
                    {meter("Rest", s.meters.rest, "moon", "#6C8CD5")}
                </div>
            )}
            {btnSet !== "none" && (
                <div style={{ display: "flex", gap: 6, marginTop: compact ? 6 : 10 }}>
                    {button("feed", "Feed", feed)}
                    {button("play", activity?.kind === "play" ? "Stop" : "Play", play, activity?.kind === "play")}
                    {btnSet === "all" && button("nap", asleep ? "Wake" : "Nap", nap, asleep)}
                </div>
            )}
        </div>
    )

    if (dismissed) return <div style={{ width: "100%", height: "100%", ...p.style }} aria-hidden="true" />

    if (pod) {
        const podEl = (
            <div
                data-pip-pod=""
                style={{
                    position: "fixed",
                    bottom: 16,
                    [p.podCorner === "bottomLeft" ? "left" : "right"]: 16,
                    width: podWidth,
                    height: Math.round(podWidth * (p.showMeters ? 1.28 : 1.1) + (btnSet === "none" ? -30 : 0)),
                    zIndex: 9990,
                } as React.CSSProperties}
            >
                {habitat}
            </div>
        )
        return (
            <div style={{ width: "100%", height: "100%", ...p.style }}>
                {mounted && typeof document !== "undefined" ? createPortal(podEl, document.body) : null}
            </div>
        )
    }

    return <div style={{ width: "100%", height: "100%", ...p.style }}>{habitat}</div>
}

Pip.displayName = "Pip"

addPropertyControls(Pip, {
    species: { type: ControlType.Enum, title: "Species", options: ["dog", "cat", "goldfish"], optionTitles: ["Dog", "Cat", "Goldfish"], defaultValue: DEFAULTS.species, description: "The goldfish lives in a bowl and swims instead of walking." },
    petName: { type: ControlType.String, title: "Pet name", defaultValue: DEFAULTS.petName, description: "Shown on the name plate and read by screen readers. Empty hides the plate." },
    petId: {
        type: ControlType.String,
        title: "Pet ID",
        defaultValue: DEFAULTS.petId,
        description: "Pips with the same ID share one memory. Give each pet on a site its own ID.",
    },
    mode: { type: ControlType.Enum, title: "Mode", options: ["inline", "pod"], optionTitles: ["Inline", "Corner pod"], displaySegmentedControl: true, defaultValue: DEFAULTS.mode, description: "Inline lives in this frame. Corner pod floats in a page corner (Pip's own element, added to the page body); it never touches other page elements." },
    podCorner: { type: ControlType.Enum, title: "Pod corner", options: ["bottomRight", "bottomLeft"], optionTitles: ["Bottom right", "Bottom left"], defaultValue: DEFAULTS.podCorner, hidden: (x: PipProps) => x.mode !== "pod" },
    allowHide: { type: ControlType.Boolean, title: "Visitors can hide pod", defaultValue: DEFAULTS.allowHide, hidden: (x: PipProps) => x.mode !== "pod", description: "Shows a × so visitors can hide the pod. Remembered in their browser." },
    size: { type: ControlType.Number, title: "Size", min: 40, max: 160, step: 5, unit: "%", defaultValue: DEFAULTS.size, description: "Inline: the pet's size in its habitat. Pod: the pod's size." },
    dogColourway: {
        type: ControlType.Enum,
        title: "Colourway",
        options: [...Object.keys(COLOURWAYS.dog), "custom"],
        optionTitles: [...Object.values(COLOURWAYS.dog).map((c) => c[0]), "Custom"],
        defaultValue: DEFAULTS.dogColourway,
        hidden: (x: PipProps) => x.species !== "dog",
    },
    catColourway: {
        type: ControlType.Enum,
        title: "Colourway",
        options: [...Object.keys(COLOURWAYS.cat), "custom"],
        optionTitles: [...Object.values(COLOURWAYS.cat).map((c) => c[0]), "Custom"],
        defaultValue: DEFAULTS.catColourway,
        hidden: (x: PipProps) => x.species !== "cat",
    },
    fishColourway: {
        type: ControlType.Enum,
        title: "Colourway",
        options: [...Object.keys(COLOURWAYS.goldfish), "custom"],
        optionTitles: [...Object.values(COLOURWAYS.goldfish).map((c) => c[0]), "Custom"],
        defaultValue: DEFAULTS.fishColourway,
        hidden: (x: PipProps) => x.species !== "goldfish",
    },
    primaryColor: { type: ControlType.Color, title: "Coat colour", defaultValue: DEFAULTS.primaryColor, hidden: (x: PipProps) => (x.species === "dog" ? x.dogColourway : x.species === "cat" ? x.catColourway : x.fishColourway) !== "custom" },
    secondaryColor: { type: ControlType.Color, title: "Accent colour", defaultValue: DEFAULTS.secondaryColor, hidden: (x: PipProps) => (x.species === "dog" ? x.dogColourway : x.species === "cat" ? x.catColourway : x.fishColourway) !== "custom" },
    habitatColor: { type: ControlType.Color, title: "Habitat background", defaultValue: DEFAULTS.habitatColor },
    habitatStyle: { type: ControlType.Enum, title: "Habitat style", options: ["card", "soft", "bare"], optionTitles: ["Card", "Soft", "Bare"], displaySegmentedControl: true, defaultValue: DEFAULTS.habitatStyle, description: "Card: framed. Soft: rounded glow. Bare: no frame, sits on your background." },
    showMeters: { type: ControlType.Boolean, title: "Show meters", defaultValue: DEFAULTS.showMeters, description: "Snacks, Play and Rest bars. Screen readers announce them as meters." },
    visitorButtons: { type: ControlType.Enum, title: "Visitor buttons", options: ["all", "feedPlay", "none"], optionTitles: ["All", "Feed and Play only", "None"], defaultValue: DEFAULTS.visitorButtons, description: "Which care buttons visitors see. The pet itself is always a button (pet or wake)." },
    decaySpeed: { type: ControlType.Enum, title: "Decay speed", options: ["chill", "normal", "needy"], optionTitles: ["Chill", "Normal", "Needy"], displaySegmentedControl: true, defaultValue: DEFAULTS.decaySpeed, description: "How fast Pip gets hungry, bored, and sleepy." },
    nightSleep: { type: ControlType.Boolean, title: "Night sleep", defaultValue: DEFAULTS.nightSleep, description: "Pip sleeps during the hours below, in the visitor's local time." },
    sleepFrom: { type: ControlType.Number, title: "Sleep from", min: 0, max: 23.5, step: 0.5, unit: "h", defaultValue: DEFAULTS.sleepFrom, description: "Visitor's local time, 24-hour clock.", hidden: (x: PipProps) => !x.nightSleep },
    sleepTo: { type: ControlType.Number, title: "Sleep to", min: 0, max: 23.5, step: 0.5, unit: "h", defaultValue: DEFAULTS.sleepTo, hidden: (x: PipProps) => !x.nightSleep },
    greeting: { type: ControlType.String, title: "Greeting", defaultValue: DEFAULTS.greeting, displayTextArea: true, description: "Shown on a visitor's first visit, and when they come back after 8+ hours. {name} becomes the pet's name." },
    grows: { type: ControlType.Boolean, title: "Grows up", enabledTitle: "Yes", disabledTitle: "No", defaultValue: DEFAULTS.grows, description: "Yes: Baby → Kid → Grown as visitors care for it. No: stays one size." },
    stage: { type: ControlType.Enum, title: "Stage", options: ["auto", "baby", "kid", "grown"], optionTitles: ["Auto", "Baby", "Kid", "Grown"], defaultValue: DEFAULTS.stage, description: "Auto follows Grows up (stays Baby when off). Pick a stage to fix it." },
    tapReaction: { type: ControlType.Enum, title: "On tap", options: ["trick", "hearts", "squash"], optionTitles: ["Trick + hearts", "Hearts", "Squash only"], defaultValue: DEFAULTS.tapReaction, description: "What Pip does when a visitor clicks it. Visitors who prefer reduced motion never get the trick." },
})
