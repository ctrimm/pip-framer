# Pip — a tiny pet that lives on your website

A Framer code component: a Tamagotchi-style site pet. Visitors feed it, play
with it, and put it to bed; it remembers them between visits.

## Why this exists

The #1 free component on the Framer Marketplace is a character (Mochi) whose
eyes follow the cursor. It is charming for exactly one visit — it has no
memory. Pip keeps the charm (cursor-tracking eyes, tap reactions, idle sleep)
and adds the thing Mochi structurally lacks: a care loop that persists in the
visitor's own browser. A pet that is hungry when you come back, grows as you
care for it, and sleeps at night gives a site a reason to be revisited — and
gives the site owner a component visitors talk about.

Three species at launch, chosen in the panel: **dog, cat, goldfish**.

Free on the Framer Marketplace — a funnel product for the Ignite Bright
catalog, in the lane of Waymark and Azulitos.

## The product

- One code component, `component/Pip.tsx`. The pets are clay characters
  rendered in Blender (`art/`), shipped as layered WebP sprite sheets on
  Framer's CDN and animated in code: live eyes, colourway tinting, tail wags,
  a panting dog tongue, twitching cat whiskers, and goldfish bubbles.
- Three meters (Snacks, Play, Rest) decay in real time and persist in the
  visitor's `localStorage`. Nothing is collected or sent anywhere.
- Feed / Play / Nap interactions, cursor-tracking eyes, moods, night sleep by
  the visitor's clock, and three growth stages earned through care.
- Two modes: inline habitat (hero, 404, footer) and a fixed corner pod.
- Respects `prefers-reduced-motion`; pauses when the tab is hidden.

## Repo map

- `AGENT_INSTRUCTIONS.md` — the build spec. Start here.
- `component/` — the component and its `INSTALL.md` (written during the build).
- `harness/` — local verification harness (built during the build, not shipped).
- `MARKETPLACE_LISTING.md` — paste-ready listing copy.
- `SUBMISSION_CHECKLIST.md` — what "done" means, gate by gate.
- `DECISION_LOG.md` — every data-backed decision, dated.
- `assets/` — none at seed; the component draws everything.
- `marketplace/` — OG image, favicons, gallery media.

## Status

Seeded 2026-11-29. Not yet built. Build runs on Claude Code (cloud) from
`AGENT_INSTRUCTIONS.md`; see that file §2 for the environment rules.
