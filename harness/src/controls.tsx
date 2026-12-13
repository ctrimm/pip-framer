// window.mount(props) renders an isolated Pip and resolves to { idx, id } where idx
// indexes window.__pip and #id is the container. Used by gate 11.
import * as React from "react"
import { createRoot } from "react-dom/client"
import { flushSync } from "react-dom"
import Pip from "../../component/Pip"

let n = 0
const w = window as any
w.mount = (props: any) => {
    const holder = document.createElement("div")
    const id = `slot-${++n}`
    holder.id = id
    holder.style.cssText = "position:relative;width:280px;height:320px;margin:8px;display:inline-block;vertical-align:top"
    document.body.appendChild(holder)
    const before = (w.__pip || []).length
    const root = createRoot(holder)
    flushSync(() => root.render(<Pip petId={`ctl-${n}`} {...props} />))
    return new Promise((resolve) => {
        const check = () => ((w.__pip || []).length > before ? resolve({ idx: w.__pip.length - 1, id }) : requestAnimationFrame(check))
        check()
    })
}
