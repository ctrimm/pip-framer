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
- **D12 — Clay sprites rendered in Blender, reversing D3 (Cory, 2026-11-30).**
  The SVG rigs read as flat. Cory picked style B · Clay with big eyes from
  rendered pick sheets. Characters are built procedurally in `art/` (Blender,
  Cycles) and rendered as layered sprites: tintable primary/secondary layers,
  fixed-colour parts, and separate layers for every part that moves (tail,
  dog tongue, cat whiskers). Animated parts are hidden — not held out — when
  the layers behind them render, so a wag, pant or twitch never uncovers a
  hole. Eyes are not rendered: their positions are projected to 2D and drawn
  in code so they still track, blink and change with mood. Dogs and cats get a
  lying-down sleep pose.
- **D13 — Colourways, not free colour pickers (Cory, 2026-11-30).** Each
  species has a curated colourway control (dog 7 incl. All black; cat 6;
  goldfish 6) plus Custom, which unlocks the Primary/Secondary pickers.
  Tinting is an SVG multiply filter over neutral clay, so one atlas serves
  every colourway.
- **D14 — Artwork on Framer's CDN (Cory, 2026-11-30).** Sprite sheets are
  WebP atlases (one per species × stage) uploaded to `framerusercontent.com`
  and referenced by URL from the component. Keeps `Pip.tsx` a single pasteable
  file without multi-MB inlined images. Trade-off: Pip now makes image
  requests to Framer's CDN; the listing's "no network calls" became "no
  tracking". Only the atlas for the species and stage on screen is loaded.
- **D15 — Part animation follows mood (2026-11-30).** The dog pants (fast
  after play or when thrilled, slow and tucked in when hungry, barely while
  asleep); the cat's whiskers sway and do a quick double twitch every few
  seconds; goldfish bubbles leave from the mouth anchor and flip with the
  fish. All of it is still under reduced motion.
- **D16 — "Grows up" toggle and tap tricks (Cory, 2026-11-30).** Owners can
  switch growth off (Auto then stays Baby; an explicit Stage still wins), so a
  brand mascot can keep one look. Tapping the pet now does a species trick
  plus floating hearts (On tap: Trick + hearts / Hearts / Squash only). Tricks
  are cosmetic: no meter or care-point change, so tapping can't be farmed.
  Under reduced motion only the squash and a fade of hearts remain.
- **D17: Framer review rules applied (2026-12-13).** The Framer moderator
  review of Snowdrift set three rules, recorded in
  `docs/FRAMER_COMPONENT_RULES.md`. Pip now meets all three:
  1. **DOM scope.** Pip only touches its own output.
     - It reads and writes its own SVG through refs.
     - Page-level use is limited to tab visibility, `pagehide` and the pod's
       own portal. The file header and INSTALL §7 document this.
  2. **No `any`.**
     - The QA and window globals now have typed interfaces: `PipQAWindow`,
       `PipQAOptions`, `PipQAHandle`, `PipQALib`. The `pip:saved` event uses
       `PipSavedDetail`.
     - Fields that were patched on at runtime are typed: `PetPos.px`, and
       `lastChomp`, `lastPounce` and `burst` on `Activity`.
     - `hidden` callbacks take `PipProps`. The generated sprite table no
       longer needs a cast; `embed_sprites.mjs` was updated to match.
     - Strict `tsc` is clean.
  3. **Descriptions and docs.**
     - Every non-obvious control has a description.
     - The JSDoc and a new INSTALL §6 document Pip as interactive content
       (button label, meters, status bubble) and describe the reduced-motion
       behaviour.

  QA on this change:
  - Gates 1–11 pass, plus the keyboard extra and SSR 24/24.
  - Gate 12 (frame budget) fails, but the pre-change commit fails it
    identically in this container. Frames lock at 33.3 ms, which is this
    headless Chromium running at 30 fps. The runtime logic is unchanged
    (types and docs only), so the committed `qa-results.json` was kept from
    the last full run.
- **D18: Bug bash fixes (2026-12-13).** Hands-on testing found six bugs,
  logged in `BUGS.md`; B1–B5 are fixed.
  - Trick and squash pivots are now explicit pixels in the pet's frame.
    getBBox includes the whole sprite atlas, so fractional origins pivoted
    far away from the pet.
  - Play's elapsed time is clamped at 0, which fixes a rare NaN position.
  - The greeting bubble is sized to its text, and the Greeting control takes
    a `{name}` token.
  - The sleeping dog no longer shows its tongue.

  QA on this change:
  - A new QA extra checks the pet stays finite and inside its habitat. It
    fails on the old build and passes now.
  - Gates 1–11 pass, plus both extras, and SSR is 24/24.
  - Gate 12 is still limited by this container's 30 fps headless Chromium:
    p50 16.7 ms and p95 33.3 ms.
  - `qa-results.json` is from this run. Re-run gate 12 on a desktop browser
    before submission.
