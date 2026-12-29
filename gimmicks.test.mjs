import assert from 'node:assert';
import { createGame, step, LANES, WALL } from './logic.js';
import { runGimmicks, status, payOf, limitAt, BAY, RULES } from './gimmicks.js';

const game = (modes, extra) => Object.assign(createGame(() => 0.4), { modes, v: 50 }, extra);
const tick = (s, seconds, events = () => []) => {
  const seen = [];
  for (let i = 0; i < seconds * 60; i++) {
    const e = events(i);
    s.dist += s.v / 60;
    runGimmicks(s, e, 1 / 60, LANES);
    seen.push(...e);
  }
  return seen.filter((e) => e.type === 'toast').map((e) => e.text.split('\n')[0]);
};
const at = (i, type) => (i === 0 ? [{ type }] : []);

// with no modes nothing happens
let s = game(undefined);
assert.deepEqual(tick(s, 60), []);

// heat builds with close passes, pays more, drops on a hit and fades
s = game({ heat: true });
tick(s, 0.1, (i) => (i < 3 ? [{ type: 'near' }] : []));
assert(s.heat === 3 && Math.abs(payOf(s) - 1.1 * 1.6) < 1e-9 && status(s).includes('HEAT'));
tick(s, RULES.heatHold + 0.2);
assert.equal(s.heat, 2);
tick(s, 0.1, (i) => at(i, 'bump'));
assert.equal(s.heat, 0);

// police: notice you, can be outrun, and can catch you without ending the run
s = game({ chase: true });
assert(tick(s, RULES.wantedTime + 1).includes('POLICE BEHIND YOU') && s.cop);
s.v = 70;
assert(tick(s, 15).includes('YOU LOST THEM') && !s.cop && s.score > 0);
s = game({ chase: true }, { score: 1000, cop: { gap: 30, siren: 0 }, v: 20 });
assert(tick(s, 3).includes('BUSTED') && s.score === 750 && !s.crashed);

// the squeeze: two trucks close in, and getting between them pays
s = game({ squeeze: true }, { dist: RULES.squeezeFirst + 1 });
tick(s, 0.1);
const [a, b] = s.squeeze.trucks;
assert(a.type === 'truck' && b.type === 'truck' && b.x - a.x > 7);
tick(s, RULES.squeezeTime);
assert(Math.abs(b.x - a.x - 3.6) < 0.01, 'gap ends too tight to fit');
a.z = b.z = 1;
s.x = (a.x + b.x) / 2;
assert(tick(s, 0.1).includes('THREADED THE NEEDLE') && !s.squeeze && !a.squeeze);

// black ice: hidden until flashed, and slippery
s = game({ ice: true });
tick(s, 5.6);
assert(s.patches.length && s.patches[0].seen <= 0);
tick(s, 0.02, () => [{ type: 'flash' }]);
assert(s.patches[0].seen > 0);
Object.assign(s.patches[0], { x: s.x, z: -1 });
assert(tick(s, 0.05).includes('BLACK ICE') && s.icy);
const slide = (ice) => { const g = createGame(() => 0.4); g.cars = []; g.car.vf = 30; for (let i = 0; i < 40; i++) { g.cars = []; g.icy = ice; step(g, { steer: 1, gas: true }, 1 / 60); } return g.car.vx; };
assert(slide(true) < slide(false) * 0.6);

// drop-off: a station on either side, reached by pulling in slowly; missed, or bailed after three bumps
const waiting = (roll) => { const g = game({ dropoff: true }, { rng: () => roll }); assert(tick(g, 6.1).includes('PASSENGER WAITING')); return g; };
// picks them up, drives off, and returns with the drop-off station assigned
const fare = (roll) => {
  const g = waiting(roll);
  g.stop.z = -1;
  Object.assign(g, { x: 12 * g.stop.side, v: 20 });
  tick(g, 0.1);
  assert(g.fare.stage === 'boarding' && g.v === 0 && status(g).includes('GETTING IN'));
  assert(tick(g, RULES.boardTime).includes('PASSENGER IN'));
  Object.assign(g, { x: 0, v: 50 });
  assert(tick(g, 8).includes('DROP THEM OFF') && g.fare.stage === 'drop' && g.score === 0);
  return g;
};
assert.equal(waiting(0.2).stop.side, -1);
s = waiting(0.8);
s.stop.z = BAY.half + 1;
assert(tick(s, 0.1).includes('YOU LEFT THEM THERE'));
s = fare(0.8);
assert.equal(s.stop.side, 1);
s.stop.z = -600;
assert(limitAt(s, 1) === WALL && limitAt(s, -1) === WALL, 'barrier shut until you get there');
s.stop.z = -1;
assert(limitAt(s, 1) > 15 && limitAt(s, -1) === WALL, 'barrier opens on that side only');
Object.assign(s, { x: 12, v: 20 });
const trip = s.fare.length;
assert(!tick(s, 0.1).includes('DROPPED OFF') && s.fare.stage === 'alighting' && s.v === 0);
assert(tick(s, RULES.boardTime).includes('DROPPED OFF') && s.score === Math.round(trip * RULES.farePay * 1.2)) // the mode's own +20%;
s = fare(0.8);
s.stop.z = BAY.half + 1;
assert(tick(s, 0.1).includes('YOU MISSED THE EXIT'));
s = fare(0.8);
assert(tick(s, 0.1, (i) => (i < 3 ? [{ type: 'bump' }] : [])).includes('PASSENGER BAILED') && s.score === 0);

// parked with the real driving step: stays stopped with the gas down, then drives away
const p = createGame(() => 0.4);
Object.assign(p, { modes: { dropoff: true }, stop: { side: 1, z: -1 }, x: 13, cars: [], fare: { stage: 'pickup', left: 1, patience: 3 } });
for (let i = 0; i < 60; i++) { p.cars = []; step(p, { steer: 0, gas: true }, 1 / 60); }
assert(p.fare.stage === 'boarding' && p.v === 0 && p.stop.z === p.stop.z && Math.abs(p.stop.z) < BAY.half && p.health === 1);
const at0 = p.stop.z, had = p.score;
for (let i = 0; i < 3 * 60; i++) { p.cars = []; step(p, { steer: 1, gas: true }, 1 / 60); }
assert(p.stop.z === at0 && p.score === had && p.x === 13, 'nothing moves while they get in');
for (let i = 0; i < 3 * 60; i++) { p.cars = []; step(p, { steer: 0, gas: true }, 1 / 60); }
assert(p.fare.stage === 'leaving' && p.v > 8 && Number.isFinite(p.x));

// pulling in does not scrape the barrier or count as camping on the shoulder
const g = createGame(() => 0.4);
Object.assign(g, { modes: { dropoff: true }, fareWait: 99, stop: { side: 1, z: -1 }, x: 13, cars: [] });
const got = step(g, { steer: 0, gas: false }, 1 / 60);
assert(g.x > 12 && !g.onShoulder && !got.some((e) => e.type === 'scrape'));

// switching drop-offs off beside the pumps leaves the barrier open
s = fare(0.8);
s.stop.z = -1; s.v = 0; s.x = 14; s.modes.dropoff = false;
tick(s, 0.1);
assert(!s.fare && limitAt(s, 1) > 14);

// every mode switched on adds to the rate
assert(Math.abs(payOf({ mult: 1, modes: { ice: true, dropoff: true, chase: true } }) - 1.6) < 1e-9);

// a cigarette heals, a drink pays more and steers worse, and both run out
s = game({ vices: true }, { health: 0.5 });
tick(s, 0.1, (i) => at(i, 'smoke'));
tick(s, RULES.smokeTime);
assert(Math.abs(s.health - 0.75) < 0.01 && s.cigs === RULES.supply - 1);
tick(s, 0.1, (i) => at(i, 'drink'));
assert(s.drunk === 1 && Math.abs(payOf(s) - 1.5) < 1e-9 && status(s).includes('DRUNK'));
for (let i = 0; i < 4; i++) { tick(s, 3.1); tick(s, 0.1, (j) => at(j, 'drink')); }
assert(s.drunk === RULES.drunkMax && s.bottles === 0);
tick(s, RULES.drunkTime * 3 + 1);
assert.equal(s.drunk, 0);
const drive = (drunk) => { const g = createGame(() => 0.4); g.car.vf = 30; const x0 = g.x; let worst = 0; for (let i = 0; i < 180; i++) { g.cars = []; g.drunk = drunk; step(g, { steer: 0, gas: true }, 1 / 60); worst = Math.max(worst, Math.abs(g.x - x0)); } return worst; };
assert(drive(3) > drive(0) + 0.3, 'drunk wanders');

// a joint is only for show: colour, no health, no points
s = game({ vices: true }, { health: 0.5 });
tick(s, 0.1, (i) => at(i, 'joint'));
assert(s.toking > 0 && s.high > 0 && payOf(s) === payOf({ mult: s.mult, modes: s.modes }));
tick(s, 1, (i) => at(i, 'smoke'));
assert(s.health === 0.5 && !(s.smoking > 0), 'one hand, one thing');
tick(s, RULES.highTime);
assert(!(s.high > 0) && !(s.toking > 0));

// free mode: beers never run out (drunk still tops out), no lane or shoulder timers
s = game({ vices: true }, { free: true });
for (let i = 0; i < 8; i++) { tick(s, 0.1, (j) => at(j, 'drink')); assert(s.sipping > 2.8, 'drink ' + i); tick(s, 3.1); }
assert(s.drunk === RULES.drunkMax && s.bottles === RULES.supply);
for (let i = 0; i < 600; i++) { s.cars = []; s.x = 7.6; step(s, { steer: 0, gas: true }, 1 / 60); }
assert(!s.camping && !s.onShoulder && !s.onLine);

// the cart: a tap is a 2-5 s hit, a double tap a 12 s blinker, and enough of them hotbox the car
s = game({ vices: true }, { cart: true });
tick(s, 0.1, (i) => at(i, 'joint'));
assert(s.toking > 1.8 && s.toking <= 5 && !s.hotbox);
tick(s, 1, (i) => at(i - 40, 'joint')); // too late to be a double tap
assert(s.toking < 4);
tick(s, 6);
tick(s, 0.3, (i) => (i === 0 || i === 12 ? [{ type: 'joint' }] : []));
assert(s.blinker && s.toking > 11);
assert(tick(s, 13).includes('HOTBOXED') && s.hotbox > 0.2 && s.exhale > 0);
const boxed = s.hotbox;
tick(s, 0.1, (i) => at(i, 'joint'));
tick(s, 6);
assert(s.hotbox > boxed);
tick(s, 200);
assert(!s.hotbox);

// the Geek Bar's ring: tap with it for a trick, miss it for a plain exhale
const ring = (tapAt) => {
  const g = game({ vices: true }, { cart: true, pen: 'bar' });
  tick(g, 0.3, (i) => (i === 0 || i === 12 ? [{ type: 'joint' }] : []));
  assert(g.ring && !g.blinker && g.trick === 'plain' && g.toking > 2.5 && g.toking < 4);
  const at0 = tapAt === null ? null : g.ringAt + tapAt;
  while (g.hitAge < 5) { runGimmicks(g, at0 !== null && Math.abs(g.hitAge - at0) < 1 / 120 ? [{ type: 'joint' }] : [], 1 / 60, LANES); }
  assert(!g.ring);
  return g.trick;
};
assert.notEqual(ring(0), 'plain');
assert.equal(ring(-1), 'plain');
assert.equal(ring(null), 'plain');

// shifting yourself pays two and a half times
assert(Math.abs(payOf({ mult: 1, modes: { manual: true } }) - 2.5) < 1e-9);

// the wheel gets yanked, harder with every drink
const yanked = (drunk) => { let seed = 5; const g = createGame(() => ((seed = (seed * 16807) % 2147483647) / 2147483647)); g.car.vf = 30; let worst = 0; for (let i = 0; i < 900; i++) { g.cars = []; g.drunk = drunk; g.x = 0; g.car.vx = 0; step(g, { steer: 0, gas: true }, 1 / 60); worst = Math.max(worst, Math.abs(g.car.hands)); } return worst; };
assert(yanked(0) < 0.01 && yanked(1) < yanked(2) && yanked(2) < yanked(3) && yanked(3) > 0.4, [yanked(1), yanked(2), yanked(3)].join());

// five times the points in a blackout
assert.equal(payOf({ mult: 1, dark: true }), RULES.darkPay);

// a long run with everything on stays sane
let seed = 7;
const rng = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
s = Object.assign(createGame(rng), { modes: { chase: true, squeeze: true, heat: true, ice: true, dropoff: true } });
for (let i = 0; i < 60 * 240; i++) { s.health = 1; step(s, { gas: true, boost: i % 600 < 200, steer: Math.sin(i / 90) * 0.4 }, 1 / 60); }
assert(Number.isFinite(s.score) && s.cars.filter((c) => c.type).length > 10);
console.log('gimmicks ok');
