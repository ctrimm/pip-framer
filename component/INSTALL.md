# Installing Pip in Framer

`Pip.tsx` is the whole product: one file that imports only `react`, `react-dom`,
`framer` and `framer-motion`. No audio, no tracking.

The pets are clay characters rendered in Blender (see `art/`). Their artwork
is nine small WebP sprite sheets (one per species × stage, ~40–120 KB each)
served from Framer's own image CDN (`framerusercontent.com`). Nothing to
upload: the URLs are baked into the file. The only network requests Pip makes
are for those images, and only for the species and stage on screen.

## 1. Add the code file

1. In your Framer project, open **Assets → Code** and click **+ → New code file**.
2. Name it `Pip` (Framer adds `.tsx`).
3. Replace everything in the file with the contents of
   [`component/Pip.tsx`](./Pip.tsx), byte for byte, and save.
4. **Pip** now appears under Assets → Code. The file has one default export.

## 2. Put a Pip on a page

### Inline (heroes, 404s, empty states, footers)

1. Drag **Pip** onto the page. 280 × 320 is a good first size. The habitat fills
   whatever frame you give it, and the pet sits on its ground line.
2. Pick a **Species**, a **Pet name**, and a **Colourway**.
3. With more than one Pip on a site, give each its own **Pet ID**. Pips that
   share an ID share one memory, which is useful for the same pet on several pages.

### Corner pod

1. Drag **Pip** anywhere on the page and set **Mode = Corner pod**.
2. On the published site (and in Preview) the pod is fixed in the chosen
   corner, 16 px from the edges, above page content. It only covers its own box,
   so everything else on the page stays clickable. In the editor canvas it
   previews inside the component's box.
3. **Size** sets the pod width (100 % = 200 px; 60 % = 120 px).
4. **Visitors can hide pod** shows a small ×. A visitor's choice to hide it is
   remembered in their browser.
5. Use one pod per page. Put it in your layout template for site-wide presence.

## 3. Controls

| Control | What it does |
| --- | --- |
| Species | Dog, Cat, or Goldfish (the goldfish lives in a bowl). |
| Pet name | Name plate text and part of the pet's accessible label. Empty hides the plate. |
| Pet ID | Memory key: `localStorage["pip-pet:<Pet ID>"]`. Default `main`. |
| Mode | Inline or Corner pod. |
| Pod corner | Bottom right / Bottom left (pod only). |
| Visitors can hide pod | Shows the × (pod only). |
| Size | Inline: pet scale in its habitat (40–160 %). Pod: pod size. |
| Dog colourway | Golden, Cream, Chocolate, Black & tan, Snow, All black, Red, or Custom (dog only). |
| Cat colourway | Grey, Ginger, Black, Cream, Blue, Lilac, or Custom (cat only). |
| Fish colourway | Orange, Red & white, Gold, Black moor, Sky, Pearl, or Custom (goldfish only). |
| Primary colour | Custom colourway only: coat, fur, or scales. |
| Secondary colour | Custom colourway only: dog ears and spot, cat stripes, fish fins and tail. |
| Habitat background | Habitat colour; ink and buttons switch for dark colours. |
| Habitat style | Card (framed), Soft (rounded glow), Bare (no frame). |
| Show meters | Snacks, Play, Rest bars. |
| Visitor buttons | All / Feed and Play only / None. |
| Decay speed | Chill ×0.5, Normal ×1, Needy ×2. |
| Night sleep | On/off. |
| Sleep from / Sleep to | Night window in the visitor's local time, 24-hour, half-hour steps (default 22–7). |
| Greeting | Bubble on a visitor's first visit and after 8+ hours away. `{name}` becomes the pet's name. Empty = none. |
| Grows up | Yes: Baby → Kid → Grown as visitors care for it. No: stays one size. |
| Stage | Auto (earned by care; stays Baby when Grows up is off) or fix Baby / Kid / Grown. |
| On tap | Trick + hearts (default), Hearts, or Squash only. |

## 4. How care works (for your own reference)

- Meters run 0–100. First visit: Snacks 70, Play 70, Rest 80.
- Per hour at Normal, awake: Snacks −4, Play −3, Rest −5. Asleep: Rest +12,
  Snacks −2, Play −1.5. Decay speed multiplies every rate.
- Time away decays up to **12 hours** at most; night hours away count as sleep.
  Nothing decays while the tab is hidden.
- **Feed** +35 Snacks. **Play** +35 Play and −5 Rest, with a ~5-second game
  (tap Play again to stop). **Nap** toggles sleep. Tapping the pet squashes it
  and makes it smile; tapping a sleeping pet wakes it. With **On tap = Trick +
  hearts** it also does a trick (dog: backflip or happy wiggle; cat: pounce or
  big stretch; goldfish: loop-the-loop with a burst of bubbles) and hearts
  float up. Tapping never changes the meters.
- Asleep when: in the night window (until the visitor interacts), napping, or
  Rest below 15 (it wakes once Rest is back to 35, or when tapped).
- Mood, in priority: Asleep → Hungry (Snacks < 30) → Bored (Play < 30) →
  Thrilled (within 60 s of Feed or Play) → Content.
- Care points: Feed +2, Play +3, first visit of a new day +1. Feed and Play only
  earn points when that meter was below 90, so mashing a button doesn't grow
  the pet. Kid at 25 points, Grown at 90.
- Saved on every Feed/Play/Nap/tap, every 15 s, and when the tab is hidden or
  closed. Instances with the same Pet ID on one page stay in sync.

## 5. Behaviour notes

- Each pet is layered clay sprites tinted live for the colourway, with eyes
  drawn in code so they track the cursor, blink, and change with mood. The dog
  wags and pants (faster when thrilled, slower when hungry); the cat flicks its
  tail and twitches its whiskers; the goldfish swims and blows bubbles from its
  mouth. Dogs and cats lie down to sleep.
- One animation loop per instance. It pauses while the tab is hidden or the
  pet is off-screen.
- Reduced motion (`prefers-reduced-motion`): no wandering, no play vignettes,
  no tap tricks, no hop-in. Blinks, feeding and naps still work, and Play applies its meter
  change with one gentle bounce.
- Private browsing or blocked storage: Pip still works for the visit and simply
  won't remember it.

## 6. Accessibility

Pip is interactive content, not decoration, so it is fully exposed to
assistive technology:

- **The pet is a button.** Its label reads the name, species, mood and what a
  tap does, for example "Biscuit, a dog, feeling content. Tap to pet."
  Enter or Space pets it or wakes it.
- **Feed, Play and Nap** are real buttons in tab order after the pet. Focus
  rings are visible.
- **Meters** use `role="meter"` with their current value, and the greeting
  bubble is a `role="status"` message.
- **Sprites, eyes, hearts, bubbles and props** are `aria-hidden`, so screen
  readers skip them.
- **Corner pod:** visitors can hide it with the × when "Visitors can hide pod"
  is on. The × has its own label ("Hide Biscuit").

**Reduced motion.** Pip follows the visitor's `prefers-reduced-motion` setting
and updates live if they change it. With reduced motion on:

- no wandering, no hop-in, no tap tricks and no play vignettes;
- blinks, feeding and naps still work;
- Play still applies its meter change, with one gentle bounce.

There is no override: visitors who ask for less motion always get the calm
version.

## 7. What Pip touches on your page

Pip only reads and writes its own rendered output. The only page-level things
it uses are:

- the tab's visibility, to pause while hidden;
- `pagehide`, to save the visitor's pet;
- in Corner pod mode, its own pod element added to the page body.

It never queries, measures or changes your other elements. Pet state lives in
the visitor's own browser under `localStorage["pip-pet:<Pet ID>"]`.
