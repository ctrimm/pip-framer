# Decision Log — Pip

Every data-backed decision, dated. Revisit an entry when new evidence
contradicts it; never let an unevidenced call harden into lore.

- **D1 — Free at launch (2026-11-29).** The reference product (Mochi, KOJA
  Studios) is free and holds the #1 free-component spot; its value to KOJA is
  adoption and brand, and KOJA runs several top free components the same way.
  Pip is a funnel product for the Ignite Bright catalog (the Waymark/Azulitos
  lane). A paid "Pip Pro" (more species, outfits, games) is a candidate only
  after the free version proves installs; not scoped now.
- **D2 — Species at launch: dog, cat, goldfish (Cory, 2026-11-29).** One
  component, species is a panel control. The three rigs share one animation
  and state system; the goldfish's bowl makes its habitat diegetic, the dog
  and cat cover the two default internet pets.
- **D3 — 2D SVG rigs, no WebGL, no image assets (2026-11-29).** Mochi's edge
  is its care-and-charm loop, not its renderer. SVG + spring physics is
  lighter, sharper at every size, needs no generated art pipeline, and keeps
  the component a single self-contained file.
- **D4 — Persistence lives in the visitor's localStorage (2026-11-29).**
  Versioned key, namespaced by a Pet ID control so multiple instances on one
  site do not fight. Nothing leaves the browser — no accounts, no tracking —
  and the listing says so; it is a selling point, not a limitation.
- **D5 — No death, no punishment (2026-11-29).** A neglected Pip gets sleepy
  and dusty and recovers with care. A dead pet on a business website is a
  brand incident for the site owner; the Tamagotchi death mechanic does not
  survive contact with commercial use.
- **D6 — No audio in v1 (2026-11-29).** Sites autoplay nothing; a barking
  component is an uninstall. Revisit only with a visitor-initiated,
  off-by-default design.
- **D7 — Meters decay in real time, capped (2026-11-29).** Decay is computed
  from elapsed wall-clock time, capped at 12 hours of offline decay, and
  paused while the tab is hidden. A visitor returning after a month finds a
  hungry pet, not a zeroed one.
- **D8 — Three growth stages earned by care (2026-11-29).** Baby → Kid →
  Grown at lifetime care-point thresholds (feed +2, play +3, a new day +1).
  Stage changes are visual: scale plus one feature per species per stage.
  A panel override exists so owners (and the demo) can show any stage.
- **D9 — Two modes: inline habitat and corner pod (2026-11-29).** Inline is
  the Mochi-proven placement (hero, 404, empty states). The corner pod is the
  Tamagotchi placement — always present, visitor-dismissible, and the
  dismissal is remembered. Same component, one Mode control.
- **D10 — Build venue: Claude Code (cloud), repo-first (2026-11-29).** Same
  pattern as Turnaround: the repo, a local harness, and `component/INSTALL.md`
  are the deliverables; Framer-side assembly follows INSTALL.md whether or
  not the session has Framer tools. See AGENT_INSTRUCTIONS §2.
- **D11 — Name "Pip" is a working name (2026-11-29).** Chosen by Cory in the
  brainstorm. Formal Marketplace collision check is a submission gate, not an
  assumption. Fallbacks if taken: Pocket Pal, Tagalong, Doot.
