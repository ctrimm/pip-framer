// Pip — a tiny pet that lives on your website.
// A Framer code component. Three species (dog, cat, goldfish) drawn as SVG in
// code, care meters that persist in the visitor's own browser, cursor-aware eyes.
// Dependencies: react, react-dom, framer, framer-motion. No network, no assets, no audio.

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
    const qa = typeof window !== "undefined" ? (window as any).__PIP_QA__ : null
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
// Skins: one rig, three species. Hooks for the loop are data-* attributes:
//   data-eye (blink), data-pupil (cursor tracking), data-tail (wag/flick),
//   data-ear (twitch), data-plant (sway).
// Pet-local coordinates: feet at 0,0, facing right.
// ─────────────────────────────────────────────────────────────────────────────

interface SkinProps {
    stage: Stage
    mood: Mood
    happy: boolean
    primary: string
    secondary: string
}

function Eye({ x, y, r = 4.2, closed }: { x: number; y: number; r?: number; closed: boolean }) {
    if (closed) return <path d={`M${x - r},${y} Q${x},${y + r * 0.8} ${x + r},${y}`} stroke="#2a2018" strokeWidth={1.6} fill="none" strokeLinecap="round" />
    return (
        <g data-eye="" data-cx={x} data-cy={y}>
            <circle cx={x} cy={y} r={r} fill="#fff" />
            <g data-pupil="">
                <circle cx={x} cy={y} r={r * 0.66} fill="#2a2018" />
                <circle cx={x + r * 0.22} cy={y - r * 0.25} r={r * 0.2} fill="#fff" />
            </g>
        </g>
    )
}

function Mouth({ x, y, mood, happy, w = 5 }: { x: number; y: number; mood: Mood; happy: boolean; w?: number }) {
    const ink = "#2a2018"
    if (happy || mood === "thrilled")
        return <path d={`M${x - w},${y - 1} Q${x},${y + w * 1.3} ${x + w},${y - 1} Z`} fill={ink} />
    if (mood === "hungry") return <ellipse cx={x} cy={y + 1} rx={1.8} ry={2.2} fill={ink} />
    if (mood === "bored") return <path d={`M${x - w * 0.7},${y + 1} L${x + w * 0.7},${y + 1}`} stroke={ink} strokeWidth={1.5} strokeLinecap="round" />
    if (mood === "asleep") return <path d={`M${x - 2},${y + 1} L${x + 2},${y + 1}`} stroke={ink} strokeWidth={1.3} strokeLinecap="round" />
    return <path d={`M${x - w * 0.8},${y} Q${x},${y + w * 0.8} ${x + w * 0.8},${y}`} stroke={ink} strokeWidth={1.5} fill="none" strokeLinecap="round" />
}

function DogSkin({ stage, mood, happy, primary, secondary }: SkinProps) {
    const asleep = mood === "asleep"
    const dark = shade(primary, -0.22)
    const light = shade(primary, 0.45)
    const headR = stage === "baby" ? 19 : 17
    const head = asleep ? { x: 16, y: -22 } : { x: 18, y: -42 }
    return (
        <g>
            {/* tail */}
            <g data-tail="" data-ox={-24} data-oy={asleep ? -10 : -24} transform="">
                <path d={asleep ? "M-24,-10 Q-34,-6 -30,2" : "M-24,-24 Q-36,-34 -36,-48"} stroke={primary} strokeWidth={6.5} strokeLinecap="round" fill="none" />
            </g>
            {/* body */}
            {!asleep && [-17, -7, 9, 19].map((lx, i) => <ellipse key={i} cx={lx} cy={-4} rx={5.5} ry={5} fill={dark} />)}
            <ellipse cx={0} cy={asleep ? -11 : -21} rx={asleep ? 30 : 28} ry={asleep ? 12 : 17} fill={primary} />
            {stage === "grown" && <ellipse cx={-7} cy={asleep ? -14 : -25} rx={10} ry={asleep ? 6 : 8} fill={secondary} />}
            {/* head */}
            <g transform={`translate(${head.x},${head.y})`}>
                <g data-ear="" data-ox={-headR * 0.7} data-oy={-headR * 0.5}>
                    <ellipse cx={-headR * 0.78} cy={0} rx={6} ry={13} fill={secondary} transform={`rotate(18 ${-headR * 0.78} 0)`} />
                </g>
                <ellipse cx={headR * 0.78} cy={0} rx={6} ry={13} fill={secondary} transform={`rotate(-18 ${headR * 0.78} 0)`} />
                <circle r={headR} fill={primary} />
                <ellipse cx={0} cy={6} rx={9} ry={7} fill={light} />
                <ellipse cx={0} cy={2.5} rx={3.2} ry={2.4} fill="#2a2018" />
                <Eye x={-6.5} y={-5} closed={asleep} />
                <Eye x={6.5} y={-5} closed={asleep} />
                <Mouth x={0} y={7} mood={mood} happy={happy} w={4} />
                {(mood === "thrilled" || happy) && <ellipse cx={0} cy={12.5} rx={2.6} ry={3.4} fill="#E86A7A" />}
                {stage !== "baby" && !asleep && <path d={`M${-headR * 0.75},${headR * 0.72} Q0,${headR * 1.08} ${headR * 0.75},${headR * 0.72}`} stroke="#D94F4F" strokeWidth={4} fill="none" strokeLinecap="round" />}
                {stage !== "baby" && !asleep && <circle cx={0} cy={headR * 0.98} r={2.4} fill="#F2C94C" />}
            </g>
        </g>
    )
}

function CatSkin({ stage, mood, happy, primary, secondary }: SkinProps) {
    const asleep = mood === "asleep"
    const dark = shade(primary, -0.22)
    const earScale = stage === "baby" ? 1.4 : 1
    const head = asleep ? { x: 15, y: -22 } : { x: 18, y: -38 }
    const r = 15
    const ear = (side: 1 | -1) => (
        <path d={`M${side * 4},${-r + 3} L${side * 13 * earScale},${-r - 11 * earScale} L${side * 14},${-r + 8} Z`} fill={primary} stroke={dark} strokeWidth={1} />
    )
    return (
        <g>
            {/* tail: its path is rewritten every frame by the loop */}
            <path data-tail="" data-kind="cat" data-asleep={asleep ? "1" : "0"} d="M-24,-14 C-40,-20 -44,-40 -36,-52" stroke={primary} strokeWidth={6} strokeLinecap="round" fill="none" />
            {stage !== "baby" && <path data-tail-stripe="" d="M-24,-14 C-40,-20 -44,-40 -36,-52" stroke={secondary} strokeWidth={6} strokeDasharray="3 6" strokeLinecap="butt" fill="none" />}
            {!asleep && [-15, -6, 8, 16].map((lx, i) => <ellipse key={i} cx={lx} cy={-4} rx={4.5} ry={5} fill={dark} />)}
            <ellipse cx={0} cy={asleep ? -10 : -19} rx={asleep ? 27 : 25} ry={asleep ? 11 : 15} fill={primary} />
            {/* head */}
            <g transform={`translate(${head.x},${head.y})`}>
                <g data-ear="" data-ox={6} data-oy={-r}>{ear(1)}</g>
                {ear(-1)}
                <circle r={r} fill={primary} />
                {stage === "grown" && <path d={`M${-10},${r - 3} L${-6},${r + 5} L${-2},${r - 1} L${2},${r + 6} L${6},${r - 1} L${10},${r + 4} L${11},${r - 4} Z`} fill="#FFF8EE" />}
                <path d="M-1.8,3 L1.8,3 L0,5.2 Z" fill="#E86A7A" />
                {[-1, 1].map((sd) => (
                    <g key={sd} stroke="#5a4a3a" strokeWidth={0.8} strokeLinecap="round">
                        <line x1={sd * 4} y1={5} x2={sd * 16} y2={2} />
                        <line x1={sd * 4} y1={6.5} x2={sd * 16} y2={7} />
                    </g>
                ))}
                <Eye x={-5.5} y={-3} r={3.8} closed={asleep} />
                <Eye x={5.5} y={-3} r={3.8} closed={asleep} />
                <Mouth x={0} y={7} mood={mood} happy={happy} w={3} />
            </g>
        </g>
    )
}

function FishSkin({ stage, mood, happy, primary, secondary }: SkinProps) {
    const asleep = mood === "asleep"
    const fancy = stage === "grown"
    const longFins = stage !== "baby"
    return (
        <g>
            {/* tail: rewritten each frame for the wiggle */}
            <path data-tail="" data-kind={fancy ? "fancy" : "fish"} d={fancy ? "M-12,0 C-26,-16 -34,-10 -30,0 C-34,10 -26,16 -12,0 Z" : "M-12,0 L-24,-9 L-22,0 L-24,9 Z"} fill={secondary} opacity={0.95} />
            <ellipse cx={0} cy={0} rx={15} ry={10} fill={primary} />
            <path d={longFins ? "M-2,-9 Q4,-22 10,-8 Z" : "M-2,-9 Q3,-15 8,-8 Z"} fill={secondary} />
            <path d={longFins ? "M0,8 Q4,20 9,7 Z" : "M0,8 Q3,13 7,7 Z"} fill={secondary} />
            <path d="M5,-8 Q2,0 5,8" stroke={shade(primary, -0.2)} strokeWidth={1.2} fill="none" />
            <Eye x={8} y={-2} r={3.4} closed={asleep} />
            <Mouth x={13.2} y={2} mood={mood} happy={happy} w={1.8} />
        </g>
    )
}

function Bowl({ habitatInk, clipId }: { habitatInk: string; clipId: string }) {
    // Glass bowl, water line, gravel, one plant. Centre 100,86.
    return (
        <g>
            <defs>
                <clipPath id={clipId}>
                    <path d="M58,40 A56,56 0 1,0 142,40 Z" />
                </clipPath>
            </defs>
            <path d="M58,40 A56,56 0 1,0 142,40" fill="rgba(190,225,255,0.22)" stroke="rgba(120,160,200,0.55)" strokeWidth={2} />
            <g clipPath={`url(#${clipId})`}>
                <rect x={40} y={50} width={120} height={110} fill="rgba(110,180,235,0.32)" />
                {Array.from({ length: 22 }).map((_, i) => (
                    <ellipse key={i} cx={64 + ((i * 37) % 74)} cy={132 + (i % 3) * 3} rx={4 + (i % 3)} ry={3} fill={["#C9B79C", "#A89276", "#E0D2B8"][i % 3]} />
                ))}
                <path data-plant="" d="M78,136 C74,120 84,110 78,94 M80,136 C86,122 78,112 86,100" stroke="#4E9A5B" strokeWidth={3.2} fill="none" strokeLinecap="round" />
            </g>
            <path data-water="" d="M60,50 Q80,47 100,50 T140,50" stroke="rgba(255,255,255,0.85)" strokeWidth={1.6} fill="none" />
            <path d="M70,40 L130,40" stroke={habitatInk} strokeOpacity={0.25} strokeWidth={2} strokeLinecap="round" />
            <path d="M74,60 Q68,80 74,100" stroke="rgba(255,255,255,0.6)" strokeWidth={3} fill="none" strokeLinecap="round" />
        </g>
    )
}

const STAGE_SCALE: Record<Stage, number> = { baby: 0.85, kid: 1.1, grown: 1.35 }
const FISH_STAGE_SCALE: Record<Stage, number> = { baby: 0.7, kid: 0.95, grown: 1.2 }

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
    greeting: "Hi! I'm Pip. Stay a while?",
    stage: "auto",
}

type Activity =
    | { kind: "feed"; start: number; x: number }
    | { kind: "play"; start: number; targets: number[] }
    | null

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

let instanceCounter = 0

/**
 * A tiny pet that lives on your website.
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
    const uid = React.useMemo(() => `pip-${++instanceCounter}`, [])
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
        const onSaved = (e: any) => {
            if (!e.detail || e.detail.uid === uid || e.detail.id !== live.current.p.petId) return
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
        ;(tickRef as any).current = tick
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
    const stage: Stage = p.stage !== "auto" ? (p.stage as Stage) : stageFor(s.care)
    const happy = !asleep && nowR < happyUntil
    const showGreeting = !!p.greeting && nowR < greetingUntil && !asleep

    // ── Motion (framer-motion springs for squash and hop) ────────────────
    const body = useAnimationControls()
    const pendingHop = React.useRef<"in" | "hop" | null>(null)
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

    const tapPet = React.useCallback(() => {
        if (wakeIfAsleep()) {
            save()
            rerender()
            return
        }
        touch()
        squash()
        setHappyUntil(qaClock() + 1200)
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [squash, save, rerender])

    const dismiss = React.useCallback(() => {
        stateRef.current.dismissed = true
        save()
        rerender()
    }, [save, rerender])

    // ── The single animation loop ─────────────────────────────────────────
    const svgRef = React.useRef<SVGSVGElement>(null)
    const posRef = React.useRef({ x: 100, y: -1, face: 1, target: 100, nextWander: 0, vx: 0, pounceAt: 0, nearSince: 0 })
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
        const bubbles = Array.from(svg.querySelectorAll<SVGCircleElement>("[data-bubble]"))
        const bubbleState = bubbles.map(() => ({ x: 0, y: -100, r: 2, alive: false }))
        let bubbleAcc = 0
        const zs = Array.from(svg.querySelectorAll<SVGTextElement>("[data-z]"))

        const q = (sel: string) => Array.from(svg.querySelectorAll<SVGGraphicsElement>(sel))
        let hooks = { thought: q("[data-thought]")[0], pos: q("[data-pos]")[0], eyes: q("[data-eye]"), pupils: q("[data-pupil]"), tail: q("[data-tail]")[0], stripe: q("[data-tail-stripe]")[0], ear: q("[data-ear]")[0], plant: q("[data-plant]")[0], props: q("[data-prop]") }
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
                hooks = { thought: q("[data-thought]")[0], pos: q("[data-pos]")[0], eyes: q("[data-eye]"), pupils: q("[data-pupil]"), tail: q("[data-tail]")[0], stripe: q("[data-tail-stripe]")[0], ear: q("[data-ear]")[0], plant: q("[data-plant]")[0], props: q("[data-prop]") }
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
            if (pos.y < 0) pos.y = fish ? 88 : 140 // start at rest, not mid-swim
            const vb = { w: 200, h: 160 }
            const sx = rect.width / vb.w || 1
            const sy = rect.height / vb.h || 1
            const cur = { x: (pointer.current.x - rect.left) / sx, y: (pointer.current.y - rect.top) / sy }
            const near = pointer.current.x > rect.left - 80 && pointer.current.x < rect.right + 80 && pointer.current.y > rect.top - 80 && pointer.current.y < rect.bottom + 80
            if (near) pos.nearSince = pos.nearSince || ts
            else pos.nearSince = 0
            const watching = near && ts - pos.nearSince > 600
            const act = activityRef.current
            const actT = act ? (ts - act.start) / 1000 : 0

            // ── Position ────────────────────────────────────────────────
            if (fish) {
                if (asleepNow) {
                    pos.x += (100 - pos.x) * Math.min(1, dt * 0.8)
                    pos.y += (124 - pos.y) * Math.min(1, dt * 0.8)
                } else if (R) {
                    // Reduced motion: no patrol — the fish holds its place
                } else if (act?.kind === "feed") {
                    pos.x += (100 - pos.x) * Math.min(1, dt * 2.5)
                    pos.y += (58 - pos.y) * Math.min(1, dt * 2.5)
                } else if (act?.kind === "play") {
                    const a = (actT / 2.5) * Math.PI * 2 // two loops in 5 s
                    const tx = 100 + Math.cos(a) * 24
                    const ty = 82 + Math.sin(a) * 24
                    pos.x += (tx - pos.x) * Math.min(1, dt * 6)
                    pos.y += (ty - pos.y) * Math.min(1, dt * 6)
                } else {
                    const w = 0.45
                    let tx = 100 + 34 * Math.sin(w * t)
                    const ty = 86 + 12 * Math.sin(2 * w * t)
                    if (near && pointer.current.x > -1e5) tx += Math.max(-1, Math.min(1, (cur.x - 100) / 60)) * 18 // hoping for food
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
                const vx = pos.x - (pos as any).px || 0
                if (Math.abs(vx) > 0.02) pos.face = vx > 0 ? 1 : -1
            }
            ;(pos as any).px = pos.x
            const scale = (fish ? FISH_STAGE_SCALE : STAGE_SCALE)[(svg.getAttribute("data-stage") || "grown") as Stage] * (P.mode === "pod" ? 1 : Math.max(0.4, Math.min(1.6, P.size / 100)))
            hooks.pos?.setAttribute("transform", `translate(${pos.x.toFixed(2)},${pos.y.toFixed(2)}) scale(${(pos.face * scale).toFixed(3)},${scale.toFixed(3)})`)
            if (fish) hooks.pos?.setAttribute("opacity", asleepNow ? "0.6" : "1")

            if (hooks.thought) {
                const tx = Math.max(16, Math.min(184, pos.x + (fish ? 6 : 20) * pos.face * scale))
                const ty = Math.max(16, fish ? pos.y - 26 * scale : pos.y - 88 * scale)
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
            const headX = pos.x + (fish ? 8 : 18) * pos.face * scale
            const headY = fish ? pos.y : pos.y - 40 * scale
            let dx = cur.x - headX
            let dy = cur.y - headY
            const len = Math.hypot(dx, dy) || 1
            const travel = pointer.current.x < -1e5 ? 0 : Math.min(1, len / 40) * 1.5
            dx = (dx / len) * travel * pos.face
            dy = (dy / len) * travel
            for (const pu of hooks.pupils) pu.setAttribute("transform", `translate(${dx.toFixed(2)},${dy.toFixed(2)})`)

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
                } else {
                    // Dog: wag speed follows mood — fastest just after play, faster when Play is high
                    const speed = asleepNow ? 0 : moodNow === "thrilled" || act?.kind === "play" ? 16 : moodNow === "content" ? 4 + (st.meters.play / 100) * 6 : moodNow === "hungry" ? 3 : 1.5
                    const ang = R ? 0 : Math.sin(t * speed) * 22
                    const ox = tail.getAttribute("data-ox")
                    const oy = tail.getAttribute("data-oy")
                    tail.setAttribute("transform", `rotate(${ang.toFixed(1)} ${ox} ${oy})`)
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
                    const y = fish ? 50 + Math.min(1, actT / 1.5) * 8 : -10 + fall * 146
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
                        el.setAttribute("transform", "translate(100,82)")
                    }
                    el.setAttribute("opacity", "1")
                } else el.setAttribute("opacity", "0")
            }
            if (act && !R) {
                if (act.kind === "feed") {
                    // Chomp squash ×3 between 1.2 s and 2.4 s
                    const c = Math.floor((actT - 1.2) / 0.4)
                    if (actT > 1.2 && c < 3 && c !== (act as any).lastChomp) {
                        ;(act as any).lastChomp = c
                        squash()
                    }
                    if (actT > 2.7) setActivity(null)
                } else if (act.kind === "play") {
                    const i = Math.floor(actT / 1.66)
                    if (P.species === "cat" && i !== (act as any).lastPounce && i < 3) {
                        ;(act as any).lastPounce = i
                        setTimeout(() => hop(20), 700)
                    }
                    if (fish && actT > 4.6 && !(act as any).burst) {
                        ;(act as any).burst = true
                        for (let b = 0; b < bubbleState.length; b++) bubbleState[b] = { x: 100 + (Math.random() - 0.5) * 30, y: 82 + (Math.random() - 0.5) * 20, r: 1.5 + Math.random() * 2.5, alive: true }
                    }
                    if (actT * 1000 > PLAY_MS) setActivity(null)
                }
            } else if (act && R && actT > 1.6) setActivity(null)

            // ── Bubbles (goldfish) ──────────────────────────────────────
            if (fish && bubbles.length) {
                const rate = R || asleepNow ? 0 : moodNow === "thrilled" ? 1.6 : moodNow === "content" ? 0.6 : 0.25
                bubbleAcc += rate * dt
                if (bubbleAcc >= 1) {
                    bubbleAcc = 0
                    const free = bubbleState.findIndex((b) => !b.alive)
                    if (free >= 0) bubbleState[free] = { x: pos.x + 14 * pos.face * scale, y: pos.y - 2, r: 1.5 + Math.random() * 1.8, alive: true }
                }
                bubbleState.forEach((b, i) => {
                    if (b.alive) {
                        b.y -= 22 * dt
                        b.x += Math.sin(t * 3 + i) * 0.15
                        if (b.y < 52) b.alive = false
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
                const zx = pos.x + (fish ? 10 : 26) * scale + k * 14
                const zy = (fish ? pos.y - 10 : pos.y - 34 * scale) - k * 26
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
        ;(loopRef as any).current = { isRunning: () => running }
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
        if (isCanvas || typeof window === "undefined" || !(window as any).__PIP_QA__) return
        const w = window as any
        w.__pipLib = { decay, offlineDecay, stageFor, moodFor, inNight, loadPet, freshState, RATES, SPEEDS, KEY_PREFIX, OFFLINE_CAP_HOURS }
        const handle = {
            id: live.current.p.petId,
            species: live.current.p.species,
            getState: () => JSON.parse(JSON.stringify(stateRef.current)),
            setMeters: (m: Partial<Meters>) => {
                stateRef.current.meters = { ...stateRef.current.meters, ...m }
                rerender()
            },
            isAsleep: () => isAsleep(),
            mood: () => moodFor(isAsleep(), stateRef.current.meters, qaClock(), stateRef.current.lastCareAt),
            stage: () => (live.current.p.stage !== "auto" ? live.current.p.stage : stageFor(stateRef.current.care)),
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
        w.__pip = w.__pip || []
        w.__pip.push(handle)
        return () => {
            const i = w.__pip.indexOf(handle)
            if (i >= 0) w.__pip.splice(i, 1)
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
    const Skin = fish ? FishSkin : p.species === "cat" ? CatSkin : DogSkin
    const btnSet = p.visitorButtons
    const podWidth = Math.round(200 * Math.max(0.6, Math.min(1.6, p.size / 100)))
    const compact = pod && podWidth < 180
    const skinVersion = `${p.species}|${stage}|${mood}|${happy}|${p.primaryColor}|${p.secondaryColor}`
    const versionNum = React.useMemo(() => Math.random(), [skinVersion])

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
                <div role="status" style={{ position: "absolute", left: "50%", top: compact ? 30 : 38, transform: "translateX(-50%)", maxWidth: "86%", padding: "6px 12px", borderRadius: 14, fontSize: compact ? 12 : 13, fontWeight: 500, lineHeight: 1.35, textAlign: "center", background: isDark(p.habitatColor) ? "rgba(255,255,255,0.92)" : "#FFFFFF", color: "#2A2018", boxShadow: "0 2px 10px rgba(0,0,0,0.12)", zIndex: 2 }}>{p.greeting}</div>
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
                    {fish ? <Bowl habitatInk={habitatInk} clipId={`${uid}-bowl`} /> : <path d="M8,140 L192,140" stroke={habitatInk} strokeOpacity={0.18} strokeWidth={2} strokeLinecap="round" />}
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
                    <g data-pos="" transform={`translate(100,${fish ? 86 : 140}) scale(${(fish ? FISH_STAGE_SCALE : STAGE_SCALE)[stage]})`}>
                        <motion.g animate={body} initial={false} style={{ originX: 0.5, originY: fish ? 0.5 : 1 }}>
                            <Skin stage={stage} mood={mood} happy={happy} primary={p.primaryColor} secondary={p.secondaryColor} />
                        </motion.g>
                    </g>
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
    species: { type: ControlType.Enum, title: "Species", options: ["dog", "cat", "goldfish"], optionTitles: ["Dog", "Cat", "Goldfish"], defaultValue: DEFAULTS.species },
    petName: { type: ControlType.String, title: "Pet name", defaultValue: DEFAULTS.petName },
    petId: {
        type: ControlType.String,
        title: "Pet ID",
        defaultValue: DEFAULTS.petId,
        description: "Pips with the same ID share one memory. Give each pet on a site its own ID.",
    },
    mode: { type: ControlType.Enum, title: "Mode", options: ["inline", "pod"], optionTitles: ["Inline", "Corner pod"], displaySegmentedControl: true, defaultValue: DEFAULTS.mode },
    podCorner: { type: ControlType.Enum, title: "Pod corner", options: ["bottomRight", "bottomLeft"], optionTitles: ["Bottom right", "Bottom left"], defaultValue: DEFAULTS.podCorner, hidden: (x: any) => x.mode !== "pod" },
    allowHide: { type: ControlType.Boolean, title: "Visitors can hide pod", defaultValue: DEFAULTS.allowHide, hidden: (x: any) => x.mode !== "pod" },
    size: { type: ControlType.Number, title: "Size", min: 40, max: 160, step: 5, unit: "%", defaultValue: DEFAULTS.size, description: "Inline: the pet's size in its habitat. Pod: the pod's size." },
    primaryColor: { type: ControlType.Color, title: "Primary colour", defaultValue: DEFAULTS.primaryColor },
    secondaryColor: { type: ControlType.Color, title: "Secondary colour", defaultValue: DEFAULTS.secondaryColor },
    habitatColor: { type: ControlType.Color, title: "Habitat background", defaultValue: DEFAULTS.habitatColor },
    habitatStyle: { type: ControlType.Enum, title: "Habitat style", options: ["card", "soft", "bare"], optionTitles: ["Card", "Soft", "Bare"], displaySegmentedControl: true, defaultValue: DEFAULTS.habitatStyle },
    showMeters: { type: ControlType.Boolean, title: "Show meters", defaultValue: DEFAULTS.showMeters },
    visitorButtons: { type: ControlType.Enum, title: "Visitor buttons", options: ["all", "feedPlay", "none"], optionTitles: ["All", "Feed and Play only", "None"], defaultValue: DEFAULTS.visitorButtons },
    decaySpeed: { type: ControlType.Enum, title: "Decay speed", options: ["chill", "normal", "needy"], optionTitles: ["Chill", "Normal", "Needy"], displaySegmentedControl: true, defaultValue: DEFAULTS.decaySpeed, description: "How fast Pip gets hungry, bored, and sleepy." },
    nightSleep: { type: ControlType.Boolean, title: "Night sleep", defaultValue: DEFAULTS.nightSleep },
    sleepFrom: { type: ControlType.Number, title: "Sleep from", min: 0, max: 23.5, step: 0.5, unit: "h", defaultValue: DEFAULTS.sleepFrom, description: "Visitor's local time, 24-hour clock.", hidden: (x: any) => !x.nightSleep },
    sleepTo: { type: ControlType.Number, title: "Sleep to", min: 0, max: 23.5, step: 0.5, unit: "h", defaultValue: DEFAULTS.sleepTo, hidden: (x: any) => !x.nightSleep },
    greeting: { type: ControlType.String, title: "Greeting", defaultValue: DEFAULTS.greeting, displayTextArea: true, description: "Shown on a visitor's first visit, and when they come back after 8+ hours." },
    stage: { type: ControlType.Enum, title: "Stage", options: ["auto", "baby", "kid", "grown"], optionTitles: ["Auto", "Baby", "Kid", "Grown"], defaultValue: DEFAULTS.stage, description: "Auto grows with care. Pick a stage to show it off." },
})
