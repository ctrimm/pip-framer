# Submission Checklist — Pip

✅ = done and verified. 🔲 = not done. Nothing gets ticked on someone's
say-so — the published preview is the evidence.

**Name & spec**

- 🔲 **Name-collision check (formal):** "Pip" searched on the Marketplace as
  a component, template, vector set, and plugin name. Fallbacks if taken:
  Pocket Pal, Tagalong, Doot (DECISION_LOG D11).
- ✅ **Tooling reality check recorded:** whether the Framer MCP could
  create/edit the code component, or the repo `.tsx` +
  `component/INSTALL.md` paste-in path was used (AGENT_INSTRUCTIONS §2).
  *Evidence:* the Framer MCP wrote `Pip.tsx` into "Pip — Site Pet" directly
  from the committed file (byte-for-byte, no diagnostics) and built both
  pages; sprite atlases were uploaded to Framer's CDN through the MCP.

**Component (AGENT_INSTRUCTIONS §3, §5)**

- 🔲 `component/Pip.tsx` in repo = the shipped component, byte-for-byte;
  dependencies only `framer` / `framer-motion`; the only network requests
  are the sprite sheets on `framerusercontent.com` (DECISION_LOG D14); no
  tracking, no audio.
- 🔲 Harness QA: all 12 gates in `harness/qa-results.json` pass (species ×
  stages, cursor tracking, feed/play/nap effects, decay math, persistence
  round-trip with the 12 h cap, stage thresholds, night window, hidden-tab
  pause, reduced motion, pod hide persistence, every control wired, frame
  budget).
- 🔲 Three species read clearly at small sizes (pod mode): dog, cat, and
  goldfish are unmistakable at 120 px.
- 🔲 Meters and buttons are keyboard-operable with visible focus; the pet
  itself has an accessible label; decorative mode respected where offered.

**Demo & project**

- 🔲 Demo page shows: hero Pip (dog, inline), the species row, How care
  works, the stages strip, and a live corner pod on the page itself.
- 🔲 Start Here page: setup, pod vs inline, every control in one line, the
  privacy note, care FAQ, reduced-motion note, "More from Ignite Bright"
  cross-references with live URLs supplied by Cory; no guessed URLs.
  *Status 2026-11-30:* every section is built in Framer (with a live cat Pip
  in the header). Open: the four cross-reference cards show "Link coming
  soon" slots (layers named "URL slot") until Cory supplies live URLs.
- 🔲 Hygiene: no scratch pages; project titled "Pip — Site Pet".

**Gallery & listing**

- 🔲 Gallery images in `marketplace/` are screenshots of the actual working
  component, badge-free (`00`–`06` + `demo.gif` per MARKETPLACE_LISTING).
- ✅ OG image + favicon set present in `marketplace/` (supplied with the
  seed repo) and set in the Framer project. *Evidence:* site metadata in
  Framer has `socialImage` = the clay `marketplace/og-image.png` (1200×630,
  replaces the flat seed card, kept as `og-image-flat.png`), `favicon` =
  `favicon-32x32.png`, `appleTouchIcon` = `apple-touch-icon.png`.
- 🔲 Listing copy within limits: name "Pip" 3 chars (limit 20), byline
  "A pet that lives on your website" 33 chars (limit 34), price Free.
- 🔲 Every listing claim re-checked against the shipped component on
  submission day — persistence and night sleep especially.

**Cory's steps**

- 🔲 Publish the demo preview; in a fresh browser profile: feed, play, nap,
  hide the pod, reload and confirm the pet remembers.
- 🔲 Creator → New Component submission (Free).
- 🔲 Optional: Community feed post announcing Pip.
