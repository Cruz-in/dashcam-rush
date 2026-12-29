# Dashcam Rush

Cut through night traffic on the freeway. Pass cars close to score, chain passes for a combo, spend the boost you earn.

## Run it

It needs a small local server (opening `index.html` directly won't work) and internet, because three.js loads from a CDN.

```
python -m http.server 8794
```

Then open http://localhost:8794. No install, no build.

## Files

| File | What's in it |
|---|---|
| `logic.js` | Rules: speed, traffic, crashes, near misses. **Tuning numbers are at the top.** |
| `physics.js` | How the car handles: lane-change speed, drift angle, body lean. **Knobs at the top.** |
| `collide.js` | Contact: shoving, PIT spins, rear-end hits, car weights. **Knobs at the top.** |
| `bake.js` | Light baking: soft shadows and glow worked out once at load |
| `cars.js` | Car bodies, wheels and shadows |
| `hood.js` | What the dashcam sees of your own car: hood and wipers |
| `scenery.js` | Tunnels, overpasses, sound walls, gas station |
| `snow.js` | Falling snow |
| `sound.js` | All the sound, generated as you play |
| `glass.js` | Snow on the windshield and on the lens |
| `assets/` | Night reflections for the cars from [Poly Haven](https://polyhaven.com), CC0 |
| `game.js` | Looks, the dashcam effects, sound and controls |
| `index.html` | Menu and on-screen numbers |
| `test.mjs` | Checks the rules: `node test.mjs` |

## Building it together

One of you takes `logic.js` (how it plays), the other `game.js` (how it looks), so you rarely edit the same file.

## Driving it

W gas, S brake, A/D steer, Space handbrake, Shift boost, M sound, T snow / rain / clear, Q less glow.

Only the handbrake breaks the rear loose; countersteer to catch it. Hitting a car costs health, more the faster the hit, and the run ends when the battery at the top right (your health) is empty. Camera freezes, screen tears and bitrate drops are off by default: pick how to play on the start screen: DASHCAM (camera effects, big points) or DRIVER'S SEAT (3D cockpit with working mirrors, fewer points; there Z smokes to get health back, X drinks for more points at the cost of control, and J smokes a joint for richer colors, all switchable under GAME MODES). GAME MODES also has manual gears (Q down, E up) for ×2.5 points. FREE MODE has no points, lane or shoulder timers, has endless drinks and smokes, and lets you change the camera, the pixel look and every game mode from pause. J is a cart, a Geek Bar (tap for a 2-5 s hit, double tap: a 12 s blinker on the cart, a 3-4 s trick rip on the Geek Bar) or a joint, chosen from the start or pause menu; enough hits hotbox the car. On the dashcam, switch them on under VISUAL EFFECTS, or press FULL CHAOS, for more points. Their warnings on screen mean it is the camera, not your computer.

Missions earn stars and stars unlock hood paint (`career.js`, check with `node career.test.mjs`). On CrazyGames or localhost `platform.js` loads their SDK; anywhere else it does nothing.

A Logitech G920 (or another wheel) works too: open STEERING WHEEL on the menu and press SET UP (`wheel.js`, check with `node wheel.test.mjs`).

Press F to flash your high beams. Other drivers answer in their own way: some move over, left-lane hogs need two flashes, drowsy ones wake up, and cutters may brake-check you.

The semi truck is a CC0 model from [mint.gg](https://mint.gg/free-3d-models/semi-truck-with-trailer) (AI-generated). Delete its line in `MODELS` (`cars.js`) to go back to the built-in truck.

Events (`gimmicks.js`, check with `node gimmicks.test.mjs`): some tunnels black out (worth five times the points), each game mode adds to your points, the screen starts calm (glitches and the camera overlay are switches), pick-up and drop-off runs use gas station turn-offs on either side (stop to collect the passenger, deliver for a triple payout, three bumps and they bail), speeding long enough brings a police chase, and two trucks sometimes squeeze a gap shut ahead of you. GAME MODES on the menu switches the heat meter, drop-off runs and black ice.

Ideas for next: more player cars, police chase, day and rain toggles, two-player ghost race, leaderboard.

**Geek Bar tricks:** a single hit exhales a plain cloud, O rings or a ghost at random. A double tap is a 3-4 second rip with a timing ring (the cart's double tap is still the 12 second blinker): tap J as the blue ring lands on the gold one for a ghost or O's, miss it for a plain exhale.

**Arrow keys:** up does what J does; left and right switch between cart, Geek Bar, joint, cigarette and beer, and J (or up) uses the one in your hand. Z and X still smoke and drink. Steer with A/D, gas with W.
