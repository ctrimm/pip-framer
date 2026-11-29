// Start Here page (AGENT_INSTRUCTIONS §4), built in the harness.
import * as React from "react"
import { createRoot } from "react-dom/client"

const CONTROLS: [string, string][] = [
    ["Species", "Dog, Cat, or Goldfish."],
    ["Pet name", "Shown on the name plate; also used in the pet’s accessible label."],
    ["Pet ID", "Pips with the same ID share one memory. Give each pet on a site its own ID."],
    ["Mode", "Inline sits in its frame; Corner pod floats in a corner of the screen."],
    ["Pod corner", "Bottom right or bottom left."],
    ["Visitors can hide pod", "Shows a small × that tucks the pod away; the choice is remembered."],
    ["Size", "Inline: the pet’s size in its habitat. Pod: the pod’s size."],
    ["Primary colour", "Coat, fur, or scales."],
    ["Secondary colour", "Ears and spot, stripes, or fins and tail."],
    ["Habitat background", "The habitat’s colour; text and buttons adapt to light or dark."],
    ["Habitat style", "Card (framed), Soft (rounded glow), or Bare (no frame)."],
    ["Show meters", "Snacks, Play, and Rest bars."],
    ["Visitor buttons", "All, Feed and Play only, or None."],
    ["Decay speed", "Chill, Normal, or Needy — how fast Pip gets hungry, bored, and sleepy."],
    ["Night sleep", "Pip sleeps during the night window, by the visitor’s clock."],
    ["Sleep from / Sleep to", "The night window, in 24-hour time (default 22:00–07:00)."],
    ["Greeting", "Shown on a visitor’s first visit, and when they come back after 8+ hours."],
    ["Stage", "Auto grows with care; Baby, Kid, or Grown to show a stage off."],
]

const FAQ: [string, string][] = [
    ["What if visitors neglect Pip?", "Nothing bad happens. Meters run down and Pip gets hungry, bored, or sleepy — then recovers with a snack and a game. There is no death and no punishment. Time away counts for at most 12 hours, so a visitor back after a month finds a hungry pet, not an empty one."],
    ["What happens at night?", "Between Sleep from and Sleep to (the visitor’s local time) Pip starts asleep and Rest recovers. Any tap or button wakes it for that visit."],
    ["Can I have more than one Pip?", "Yes. Give each one its own Pet ID; pets that share an ID share one memory (useful for the same pet on several pages)."],
    ["Can visitors hide it?", "In Corner pod mode, if “Visitors can hide pod” is on, a small × tucks it away and Pip stays hidden for that visitor."],
]

const MORE: [string, string][] = [
    ["Turnaround", "before & after gallery component ($18)"],
    ["Groundsmith", "landscaping scenes & elements for Framer ($29)"],
    ["Porthole", "60 image masks & matching frames ($12)"],
    ["Waymark", "free link-in-bio template, ten styles"],
]

function H2({ children }: { children: React.ReactNode }) {
    return <h2 style={{ fontSize: 24, margin: "48px 0 12px" }}>{children}</h2>
}

function StartHere() {
    return (
        <main style={{ maxWidth: 760, margin: "0 auto", padding: "56px 24px 96px", fontFamily: "'Inter', system-ui, sans-serif", color: "#2A2018", lineHeight: 1.6, background: "#FBF3E6" }}>
            <p style={{ margin: 0, color: "#8A6B4E" }}>Pip · Start here</p>
            <h1 style={{ fontSize: 44, margin: "6px 0 8px", letterSpacing: "-0.02em" }}>A pet that lives on your website</h1>
            <p style={{ fontSize: 18, color: "#5C4A3A" }}>Everything you need to give your site a Pip, in five minutes.</p>

            <H2>Adding Pip to a page</H2>
            <ol>
                <li>Drag the Pip component onto your page. A good first size is 280 × 320.</li>
                <li>Pick a Species and give it a name.</li>
                <li>If you have more than one Pip on your site, give each a different Pet ID.</li>
                <li>Preview: tap the pet, then try Feed, Play, and Nap.</li>
            </ol>

            <H2>Pod vs inline</H2>
            <p><strong>Inline</strong> puts Pip in a habitat card inside its frame — great for heroes, 404s, empty states, thank-you pages, and footers.</p>
            <p><strong>Corner pod</strong> floats Pip in a small habitat in the bottom corner of the screen, above your page, on every scroll position. It only covers its own box, so the rest of the page stays clickable. Visitors can tuck it away with the × (you can turn that off).</p>

            <H2>Every control, in one line</H2>
            <dl style={{ margin: 0 }}>
                {CONTROLS.map(([k, v]) => (
                    <div key={k} style={{ display: "grid", gridTemplateColumns: "190px 1fr", gap: 12, padding: "8px 0", borderBottom: "1px solid #EADBC6" }}>
                        <dt style={{ fontWeight: 600 }}>{k}</dt>
                        <dd style={{ margin: 0 }}>{v}</dd>
                    </div>
                ))}
            </dl>

            <H2>Privacy</H2>
            <p>Pip’s memory lives in each visitor’s own browser (localStorage). Nothing is collected or sent anywhere: no accounts, no tracking, no cookies, no network calls. There is nothing to disclose and nothing to leak.</p>

            <H2>Care FAQ</H2>
            {FAQ.map(([qq, a]) => (
                <div key={qq} style={{ marginBottom: 14 }}>
                    <p style={{ margin: 0, fontWeight: 600 }}>{qq}</p>
                    <p style={{ margin: "2px 0 0" }}>{a}</p>
                </div>
            ))}

            <H2>Reduced motion</H2>
            <p>Visitors who ask their system for reduced motion get a calm Pip: no wandering, no play vignettes, no hop-in. Pip still blinks, eats, and naps, and Play still counts — with one gentle bounce.</p>

            <H2>More from Ignite Bright</H2>
            <ul>
                {MORE.map(([name, desc]) => (
                    <li key={name}>
                        <strong>{name}</strong> — {desc}. <span style={{ color: "#8a6d1f" }}>[Live URL to be supplied]</span>
                    </li>
                ))}
            </ul>
        </main>
    )
}

document.body.style.background = "#FBF3E6"
createRoot(document.getElementById("root")!).render(<StartHere />)
