# Framer component rules

House rules for every Ignite Bright Framer code component. They come from
the Framer Community code review (two rounds of moderator feedback on
Snowdrift, Dec 2026).
New components should meet them before submission. Existing components should
be brought up to them on their next release.

## 1. DOM targeting is scoped and read-only

- Prefer refs to the component's own output. Never read layout or style from
  arbitrary page elements by default.
- When a component accepts a user CSS selector (e.g. "snow on these
  elements"), it searches from its own position in the page: its containing
  frame by default, or a container selector resolved with `host.closest(sel)`
  (an ancestor) or inside that containing frame.
- **Never query `document`**: no `document.querySelector(All)`, and no
  `document` as the default search root, not even for page-wide modes such as
  an overlay. The second review rejected a page-wide default for overlays.
- If the container isn't found, match nothing. Never silently fall back to the
  whole document.
- Matched elements are **measured only**: `getBoundingClientRect`,
  `getComputedStyle` reads. Never write styles, classes, attributes or
  listeners to elements the component doesn't own. Say so in a code comment
  next to the query helper, and in the docs.
- QA proves it. Snapshot the matched elements' `outerHTML` and `style` before and
  after a run, and assert that they are identical.

## 2. No `any`: typed globals and extension points

- No `any` or `as any` anywhere in the component. `tsc --strict --noEmit` must be clean.
- QA/test hooks on `window` go through a typed interface
  (`interface XQAWindow extends Window { __X_QA__?: XQAOptions; __x?: XQAHandle[] }`)
  and one `const qaWindow = window as XQAWindow` cast.
- Objects that other code extends at runtime, such as engine handles or refs
  that later gain a `sync` method, get named interfaces with the optional members
  declared, so they aren't patched through casts.
- Timers are `ReturnType<typeof setTimeout>`. Event handlers use the concrete DOM
  event type. `hidden: (p) => ...` callbacks are typed with the component's props
  interface.
- Ad-hoc state on objects (`(obj as any).lastX = ...`) becomes a typed field.

## 3. Property descriptions and accessibility docs

- Every non-obvious control has a `description`: a short sentence on what it
  does and what the default means.
- Decorative components say so in the component's JSDoc, in the main mode control's
  description, and in an **Accessibility** section of INSTALL.md. That covers
  `aria-hidden`, `pointer-events: none`, never taking focus, and carrying no content.
- Reduced motion is **always respected**. There is no control or option
  that lets the owner ignore `prefers-reduced-motion`; the second review
  rejected an "Owner's full effect" option. Describe exactly what a visitor
  with reduced motion sees, in the JSDoc and INSTALL.md.

## 4. Static rendering: `useIsStaticRenderer`

- Call `useIsStaticRenderer()` from `framer`. When it returns true (the editor
  canvas, thumbnails, exports), start **no** animation loop, interval,
  observer or DOM scan, and render a still fallback that previews the
  effect from props.
- `RenderTarget.current()` alone does not cover every static case. It may be
  used in addition, never instead.
- Hooks still run unconditionally: return early inside effects
  (`if (isStatic) return`), list `isStatic` in their deps, and switch to the
  fallback in the render output.
- QA proves it. Simulate canvas, export and thumbnail targets and count
  `requestAnimationFrame`, `setInterval` and DOM queries from page load; all
  must be 0.

## 5. Effects depend on values, not serialisation

- Don't build effect keys with `JSON.stringify(...)` of derived objects.
  Memoize derived settings with `React.useMemo` on the exact props they
  read, and depend on that value (or on the props directly).
- Keep the latest props for long-lived loops in a ref, not in effect deps
  that would restart the loop.

## Checklist before submission

- [ ] `grep -n "any" Component.tsx` shows no type uses; strict `tsc` is clean
- [ ] Every selector-based query has a container scope and a read-only comment
- [ ] `grep -n "document\.querySelector" Component.tsx` finds nothing
- [ ] QA asserts that targeted elements are untouched and scoped, and that no
      `document` queries run
- [ ] No control can override `prefers-reduced-motion`
- [ ] `useIsStaticRenderer` gates every loop, timer and scan, and a still
      fallback renders. QA counts 0 rAF, intervals and queries in static targets
- [ ] No `JSON.stringify` in effect deps; derived settings are memoized
- [ ] Control descriptions cover modes, selectors and reduced motion
- [ ] INSTALL.md has Accessibility and reduced-motion sections
