// QA fixture. ?pets=[{...props, w, h}] renders each pet inline; pod pets portal to a corner.
import * as React from "react"
import { createRoot } from "react-dom/client"
import Pip from "../../component/Pip"

const q = new URLSearchParams(location.search)
const pets: any[] = (() => {
    try {
        return JSON.parse(q.get("pets") || "[{}]")
    } catch {
        return [{}]
    }
})()

function App() {
    return (
        <div style={{ fontFamily: "system-ui, sans-serif", padding: 24, minHeight: "200vh", background: "#f4efe6" }}>
            <h1 style={{ margin: "0 0 16px" }}>Pip fixture</h1>
            <div style={{ display: "flex", gap: 20, flexWrap: "wrap", alignItems: "flex-start" }}>
                {pets.map((pp, i) => (
                    <div key={i} className="pet-slot" style={{ width: pp.w || 280, height: pp.h || 320 }}>
                        <Pip {...pp} />
                    </div>
                ))}
            </div>
            <p style={{ marginTop: 40 }}>
                <button id="page-button" onClick={() => ((window as any).__clicks = ((window as any).__clicks || 0) + 1)}>Page button</button>
            </p>
            <div id="corner-probe" style={{ position: "fixed", right: 260, bottom: 20, width: 40, height: 40, background: "#ddd" }} onClick={() => ((window as any).__probe = ((window as any).__probe || 0) + 1)} />
        </div>
    )
}
createRoot(document.getElementById("root")!).render(<App />)
