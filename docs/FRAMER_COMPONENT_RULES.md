# Framer component rules

House rules for every Ignite Bright Framer code component. They come from
the Framer Community code review (moderator feedback on Snowdrift, Dec 2026).
New components should meet them before submission. Existing components should
be brought up to them on their next release.

## 1. DOM targeting is scoped and read-only

- Never read layout or style from arbitrary page elements by default. When a
  component accepts a user CSS selector (e.g. "snow on these elements"), it
  searches inside a known container: its own containing frame, a
  user-provided **container selector** control, or explicit refs.
- Page-wide targeting is allowed only where the mode is page-wide by nature
  (e.g. an overlay covering the page). Document it in the control's
  description and in INSTALL.md.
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
- Reduced motion: describe exactly what a visitor with
  `prefers-reduced-motion` sees for each option. Mark the respectful option
  "(recommended)". Say plainly that an override option ignores the visitor's
  setting.

## Checklist before submission

- [ ] `grep -n "any" Component.tsx` shows no type uses; strict `tsc` is clean
- [ ] Every selector-based query has a container scope and a read-only comment
- [ ] QA asserts that targeted elements are untouched and scoped
- [ ] Control descriptions cover modes, selectors and reduced motion
- [ ] INSTALL.md has Accessibility and reduced-motion sections
