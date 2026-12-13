# Pip bug log

Found by hands-on testing of the built harness pages on 2026-12-13: the demo,
fixture, mobile (390 px) and Start Here pages, driven with Playwright.

| ID | Severity | Status | Summary |
|----|----------|--------|---------|
| B1 | High | Fixed | Tap tricks pivoted far outside the pet. |
| B2 | High | Fixed | Play could strand the dog or cat at the habitat's top-left corner. |
| B3 | Medium | Fixed | The greeting bubble wrapped at half the card width. |
| B4 | Low | Fixed | The default greeting said "Pip" whatever the pet's name was. |
| B5 | Low | Fixed | The sleeping dog still showed its tongue. |
| B6 | Low | Open (design) | The pod at Size 90 covers a lot of a 390 px phone screen. |

## B1: tap tricks pivot outside the pet

- **Seen:** the dog's backflip swung over the meters and buttons and was
  clipped at the card's bottom-right. The goldfish loop also pivoted
  off-centre.
- **Cause:** the body and trick groups used fractional `originX`/`originY`.
  framer-motion resolves those against `getBBox()`. A sprite cell is a nested
  `<svg>` over the whole atlas image, so the bbox is around 1300×400 and the
  pivot lands well away from the pet.
- **Fix:** explicit pixel origins in the pet's local frame. The body squashes
  from the feet (`0px 0px`). The trick spins around the body centre
  (`0px, petTop/2`), or the fish centre (`0px 0px`).

## B2: Play strands the dog or cat at the top-left

- **Seen:** about 1 run in 3 of Feed then Play. The pet and its thought
  bubble snapped to the habitat's (0,0) and stayed there.
- **Cause:** the activity start time comes from `performance.now()`, while
  the loop uses rAF's frame timestamp, which can be slightly earlier. A
  negative `actT` gave `Math.floor(actT / 1.66) = -1`. `act.targets[-1]` is
  `undefined`, so `pos.x` became `NaN` for good.
- **Fix:** `actT` is clamped at 0. As a guard, a non-finite position is reset
  to the rest spot. This was a timing race, not part of D17: the pre-D17
  build fails the same way when the race hits.

## B3: greeting bubble wraps at half width

- **Seen:** "Hi! I'm Pip. Stay a while?" wrapped to 2 lines in the hero and
  5 lines in the pod.
- **Cause:** `left: 50%` plus `translateX(-50%)` makes the box shrink-to-fit
  into the remaining 50%.
- **Fix:** `width: max-content` with the existing `maxWidth: 86%`.

## B4: default greeting ignores the pet name

- **Fix:** the Greeting control takes a `{name}` token. The default is now
  "Hi! I'm {name}. Stay a while?".

## B5: sleeping dog shows its tongue

- **Fix:** the tongue layer is skipped in the sleep pose.

## B6: pod size on phones (open)

- **Status:** not changed. This is a design call for the owner.
- **Options:** cap the pod at about 25% of the viewport width on narrow
  screens, or document a smaller Size for mobile.

## Regression check

`harness/qa.mjs` has a new extra: **"Pet stays finite and inside its habitat
through Play and tap tricks"**.

- It samples every frame across 5 back-to-back Play rounds and 2 tap tricks
  on all three species.
- It fails on the pre-fix build: 824 non-finite frames and 822 outside the
  habitat.
- It passes on the fix.
