// Demo page (AGENT_INSTRUCTIONS §4): hero Pip (dog, inline) + the page's own corner
// pod, a species row, How care works, and a stages strip. Copy from MARKETPLACE_LISTING.md.
import * as React from "react"
import { createRoot } from "react-dom/client"
import Pip from "../../component/Pip"

const ink = "#2A2018"
const muted = "rgba(42,32,24,0.68)"
const cream = "#FFF6EA"
const paper = "#FBF3E6"

function H2({ children }: { children: React.ReactNode }) {
    return <h2 style={{ fontSize: 34, lineHeight: 1.15, margin: "0 0 10px", letterSpacing: "-0.01em" }}>{children}</h2>
}

function Feature({ title, body }: { title: string; body: string }) {
    return (
        <div style={{ flex: 1, minWidth: 220, padding: 22, borderRadius: 18, background: "#fff", border: "1px solid rgba(42,32,24,0.08)" }}>
            <h3 style={{ margin: "0 0 6px", fontSize: 17 }}>{title}</h3>
            <p style={{ margin: 0, color: muted, lineHeight: 1.55, fontSize: 15 }}>{body}</p>
        </div>
    )
}

function Demo() {
    return (
        <div style={{ background: paper, color: ink, fontFamily: "'Inter', system-ui, sans-serif", minHeight: "100vh" }}>
            {/* The page's own corner pod */}
            <Pip mode="pod" species="cat" petName="Biscuit" petId="demo-pod" size={90} greeting="Psst — I live down here. Feed me sometimes?" />
            <div style={{ maxWidth: 1080, margin: "0 auto", padding: "28px 24px 120px" }}>
                <nav style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "6px 0 0" }}>
                    <strong style={{ fontSize: 18 }}>Pip</strong>
                    <span style={{ display: "flex", gap: 22, fontSize: 15 }}>
                        <a href="#species" style={{ color: ink }}>Species</a>
                        <a href="#care" style={{ color: ink }}>How care works</a>
                        <a href="./start-here.html" style={{ color: ink }}>Start here</a>
                    </span>
                </nav>

                <header style={{ display: "flex", gap: 48, alignItems: "center", padding: "72px 0 40px", flexWrap: "wrap" }}>
                    <div style={{ flex: "1 1 380px" }}>
                        <p style={{ margin: "0 0 12px", fontWeight: 600, color: "#B4692F" }}>A pet that lives on your website</p>
                        <h1 style={{ fontSize: 56, lineHeight: 1.05, margin: "0 0 18px", letterSpacing: "-0.02em" }}>Your site, but it wags when people come back.</h1>
                        <p style={{ fontSize: 19, lineHeight: 1.55, color: muted, margin: 0 }}>
                            Pip is a tiny pet that lives on your pages — a dog, a cat, or a goldfish in a bowl. It watches your visitors’ cursors, hops when they tap it, and does the thing no other site pet does: it remembers them.
                        </p>
                    </div>
                    <div style={{ flex: "0 0 340px", height: 390 }}>
                        <Pip species="dog" petName="Pip" petId="demo-hero" habitatColor={cream} />
                    </div>
                </header>

                <section id="species" style={{ paddingTop: 72 }}>
                    <H2>Three species, one component</H2>
                    <p style={{ color: muted, margin: "0 0 24px", fontSize: 17 }}>Feed it. Play with it. Put it to bed.</p>
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(280px, 1fr))", gap: 20 }}>
                        {[
                            { species: "dog", name: "Rufus", note: "Dog — tail wags faster when it’s happy, tongue out when it’s thrilled", color: "#E9A15B", sec: "#8A5A35" },
                            { species: "cat", name: "Miso", note: "Cat — tail flicks, ear twitches, pounces at cursors that wander close", color: "#B8B2A7", sec: "#5E5A55" },
                            { species: "goldfish", name: "Bubbles", note: "Goldfish — swims its bowl, follows visitors hoping for flakes, blows bubbles", color: "#F28C38", sec: "#E0582B" },
                        ].map((x) => (
                            <figure key={x.species} style={{ margin: 0 }}>
                                <div style={{ height: 320 }}>
                                    <Pip species={x.species as any} petName={x.name} petId={`demo-${x.species}`} primaryColor={x.color} secondaryColor={x.sec} habitatColor="#FFFFFF" />
                                </div>
                                <figcaption style={{ marginTop: 10, color: muted, fontSize: 15, lineHeight: 1.5 }}>{x.note}</figcaption>
                            </figure>
                        ))}
                    </div>
                </section>

                <section id="care" style={{ paddingTop: 96 }}>
                    <H2>How care works</H2>
                    <div style={{ display: "flex", gap: 16, flexWrap: "wrap", marginTop: 20 }}>
                        <Feature title="Three meters" body="Snacks, Play, Rest — they run down in real time, so a regular visitor is greeted by a pet that’s glad, hungry, or ready for a game." />
                        <Feature title="It remembers" body="Pip’s memory lives in each visitor’s own browser. No accounts, no tracking, no data collected — nothing to disclose, nothing to leak." />
                        <Feature title="It grows" body="Care makes Pip grow: three stages, from baby to grown, earned by feeding and playing across visits." />
                        <Feature title="It sleeps" body="At night Pip sleeps (by your visitor’s clock), and a neglected Pip just gets sleepy — it always recovers with a snack and a game." />
                    </div>
                </section>

                <section id="stages" style={{ paddingTop: 96 }}>
                    <H2>Baby, kid, grown</H2>
                    <p style={{ color: muted, margin: "0 0 24px", fontSize: 17 }}>Shown here with the stage override, so you can see the grown-up today.</p>
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(280px, 1fr))", gap: 20 }}>
                        {(["baby", "kid", "grown"] as const).map((st) => (
                            <figure key={st} style={{ margin: 0 }}>
                                <div style={{ height: 250 }}>
                                    <Pip species="dog" stage={st} petName={st[0].toUpperCase() + st.slice(1)} petId={`demo-stage-${st}`} habitatColor={cream} showMeters={false} visitorButtons="none" greeting="" />
                                </div>
                            </figure>
                        ))}
                    </div>
                </section>

                <p style={{ marginTop: 96, color: muted, fontSize: 15 }}>
                    Reduced-motion visitors get a calm Pip that still blinks, eats, and naps. No audio, no network calls, no dependencies beyond Framer’s own.
                </p>
            </div>
        </div>
    )
}

createRoot(document.getElementById("root")!).render(<Demo />)
