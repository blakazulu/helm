# Drift: stunts for boats, and a start screen

Date: 2027-01-01. Mockup: `mockups/round121/` (playable, not committed). Its `src/` is what gets built from, so the folder stays until
the work is in the repo. Builds on [2026-12-31-drift-boat-race-design.md](2026-12-31-drift-boat-race-design.md).

## Why

The user finds the race too flat: two identical ramps on a map at most. They asked for "more ramps and parkour things for boats, be
creative", and for a start screen with all the maps. Asked what makes a great jump (tricks, risky shortcuts or chaos), they said
"i want all".

## The user's decisions (2027-01-01)

1. **The start screen is option 1, three coasts** (`1-start-three-coasts.html`). Not picked: the fly-over, the sea chart.
2. **Every stunt of the mockup stays** ("all great"), on the maps and at the places it has there.
3. **Tricks, shortcuts and chaos**, all three.
4. Night storm's lights are fixed in the game now, apart from this work (done the same day).
5. **Best laps start again**, because the courses are different now.
6. **This design is approved.**

## Goals

- Every map has 7 or 8 stunts and one that only it has: the log flume (fjord), the shipwreck and the lily pads (lagoon), the big wave
  through the lighthouse (storm).
- A stunt is a choice. Who stays off it can still win, and a missed one costs time, never the race.
- From the board to a race in two presses: Ctrl+Shift+G, Enter.

## Non-goals

- No new maps, trick score, stunt list to complete, or unlocks.
- No number keys that jump to a stunt, and no "Try a stunt" list: they are for the mockup only.

## Anti-goals

- A boat gets stuck on, in or under a stunt, rivals included.
- A question of an agent waits behind the start screen without being shown.
- Nova loads anything of the game before its first start, or its security rules are loosened.

## Approaches

| | How | Good | Bad |
| --- | --- | --- | --- |
| **A, built in the mockup** | One new file, `stunts.js`. A stunt is a surface given by a height function along the course; it is drawn from the same function the boats drive on | What you see is what you drive on; a new stunt is a few lines; costs little, because a boat asks only about surfaces near it | No real loops or upside-down driving |
| B | A physics engine with 3D models | Loops are possible | The boats would handle differently from the race the user likes; a much larger file |

The user played A and kept all of it. B is ruled out: it would throw away the handling.

## The stunts

- **Surfaces:** ramps, wall rides, half-pipes, roofs, tipping barges, the ferry's moving ramp, the flume, rails (pipe, chain), the high
  bridge. **Bounces:** whale and lily pads. **Carried:** the waterspout.
- Wall rides and rails fill boost. A rail holds the boat in line; steering hard for a moment jumps off.
- A boat that comes from the side or from under goes past or is pushed aside. It never stops dead there.
- The ferry's lamps are green when its ramp is down and red when it goes up. The ramp's position shows it too.
- Every stunt has its name on a board before it, and a diamond on the small map.
- **Tricks:** in the air, Space with left or right rolls, with up or down flips. Let go and the boat comes round by itself. A clean
  landing fills boost for each trick. Landing on its side or its back is a belly flop: about half the speed is gone.
- **Rivals** take a stunt about a third to half of the time and steer clear of it otherwise. They roll now and then.
- The two random ramps of a map go away. Crates and hazards keep clear of the stunts, as they did of the ramps.
- With reduced motion the boat still turns over (it is the game), and the camera stays level, as it does now.

## The start screen

- Drift always opens on it. Nothing 3D is built until Race, so it is there at once.
- Three tall pictures of the real game. The chosen one is wide and shows the course with its stunts, its signature stunt in one
  line and the best lap ("No lap yet" without one). The map of the last race is chosen first.
- Below: Race, Weapons (Any, Silly, Awesome), "Pick a map for me", "Back to the board".
- Left and right choose, Enter races, Esc goes back to the board, Tab goes round the buttons. A click chooses, a second click races.
- In a narrow window the three lie on top of each other.
- "Next map" in the pause menu and in the results becomes "Choose another map" and opens this screen.

## How it fits into Nova

- A new state, `start`, before `load`. The handle, the keys and the pausing keep their rules.
- **An agent that needs the user:** the question card comes over the start screen as it does over a race. Its second button says
  "Not now". Nova AI's actions put the screen on hold like a race, and it comes back as it was.
- As on every card that opens by itself, keys that press do nothing for the first 0.8 s when the screen comes back after a hold.
  After the user's own Ctrl+Shift+G it answers at once.
- The pictures lie inside `lib/drift/drift.js` as WebP (about 300 KB for the three, the file is 961 KB now). The security rules allow
  pictures from data already, so nothing changes there. They are taken again from the finished game.
- The names and places of the stunts exist once, in `stunts.js`. The start screen and the small map read them from there.

## Tests

- Fast, without a browser: every stunt lies inside its course, clear of land, rocks and the other stunts; each map's list is whole.
- In the game's test mode: a boat aimed at each stunt gets onto it and off again; all six boats finish three laps on every map; each
  trick, a clean landing and a belly flop; a rescued boat keeps no trick.
- **The game runs on a page that is not Nova's.** That would have caught the storm's lights: the game used a name that only Nova's
  page happened to have.
- The start screen in `e2e/tests/drift.spec.ts`, app and demo: keys, the last map, a question over it, hold and back, Esc.

## The designer's calls, shown and not changed

- Until now each start took another map than the last one. Now the last map is chosen and "Pick a map for me" gives another.
- No points for tricks, only boost.

## Left to the builder

Names, file split, exact numbers of grip and boost, and how the surfaces are culled.
