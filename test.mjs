// run: node test.mjs
import assert from 'node:assert';
import { bakeArrays } from './bake.js';
import { createGame, step, blockedLanes, LANES, WALL, windOnGlass, wiperSweep } from './logic.js';

const seeded = (n) => () => ((n = (n * 16807) % 2147483647) - 1) / 2147483646;
const idle = { steer: 0 };
const car = (x, z, type = 'sedan') => ({ type, lane: 1, from: 1, x, z, blink: 0, passed: false, vx: 0, dv: 0, yaw: 0, yawV: 0, loose: 0, spun: false });

// hits cost health, harder ones cost more, and only an empty bar ends the run
const hit = (speed, health = 1) => {
  const s = createGame(seeded(1));
  s.cars = [car(s.x, -6)];
  s.car.vf = speed;
  s.health = health;
  for (let i = 0; i < 60; i++) step(s, { steer: 0 }, 1 / 60);
  return s;
};
assert(!hit(72).crashed && hit(72).health < hit(35).health && hit(35).health < 1);
assert(hit(72, 0.1).crashed, 'an empty bar ends the run');
let s;

// a close pass scores, builds combo and boost
s = createGame(seeded(1));
s.cars = [car(s.x + 2.4, -3)];
s.car.vf = 50;
const events = [];
for (let i = 0; i < 30; i++) events.push(...step(s, idle, 1 / 60));
assert(!s.crashed && s.combo === 1 && s.boost > 0.3);
assert(events.some((e) => e.type === 'near'));

// ---- contact ----
const scene = (speed, others, input, seconds) => {
  const s = createGame(seeded(1));
  s.x = 1.85;
  s.car.vf = speed;
  s.cars = others;
  for (let i = 0; i < seconds * 60; i++) step(s, input, 1 / 60);
  return s;
};
// pinned between two cars, you can shove your way out, and a truck gives way far less
const pinned = (type) => {
  const right = car(3.75, 0, type);
  const s = scene(21, [car(-0.05, 0), right], { steer: 1, gas: false }, 0.5);
  return { s, moved: right.x - 3.75 };
};
assert(pinned('sedan').moved > 0.4, 'should push a car aside');
assert(pinned('truck').moved < pinned('sedan').moved * 0.7, 'trucks are heavy');
// PIT: nose into the back corner spins the car, a truck shrugs it off
const pit = (type) => {
  const target = car(3.9, type === 'truck' ? -5.5 : -3, type);
  scene(27, [target], { steer: 1 }, 1);
  return target;
};
assert(pit('sedan').spun && pit('sedan').yaw < 0, 'PIT should spin the car');
assert(!pit('truck').spun);
// a fast shunt launches the car ahead and jolts you
const ahead = car(1.85, -6);
const after = scene(72, [ahead], { steer: 0, gas: true }, 0.3);
assert(ahead.dv > 10 && after.v < 60 && after.health < 0.8 && !after.crashed);

// leaning on a car is one hit, even on a slow computer
for (const fps of [30, 144]) {
  s = createGame(seeded(1));
  s.x = 6.3;
  s.car.vf = 21;
  s.cars = [car(8.2, 0)];
  let bumps = 0;
  for (let i = 0; i < fps * 10; i++) { s.shoulder = 2.5; bumps += step(s, { steer: 1 }, 1 / fps).filter((e) => e.type === 'bump').length; }
  assert(bumps <= 2 && s.health > 0.85, `resting against a car drained health ${bumps} times at ${fps} fps`);
}

// traffic queuing behind you never stacks up inside itself
s = createGame(seeded(4));
for (let i = 0; i < 60 * 120; i++) {
  step(s, idle, 1 / 60);
  if (i % 30) continue;
  const behind = s.cars.filter((c) => c.type && c.z > 0 && c.loose <= 0 && !c.spun);
  for (const a of behind) for (const b of behind) assert(a === b || Math.abs(a.x - b.x) >= 1.6 || Math.abs(a.z - b.z) > 4, 'cars overlap behind you');
}

// off the gas you are slower than traffic: cars come from behind and never drive through you
s = createGame(seeded(3));
let overtaking = 0;
for (let i = 0; i < 60 * 120; i++) {
  step(s, idle, 1 / 60);
  assert(!s.crashed, 'idling should never crash');
  overtaking = Math.max(overtaking, s.cars.filter((c) => c.type && c.z > 0).length);
}
assert(s.v < 21 && overtaking > 0);

// no points for passing from the shoulder
s = createGame(seeded(1));
s.x = 7.6;
s.cars = [car(5.55, -3)];
s.car.vf = 50;
for (let i = 0; i < 30; i++) step(s, idle, 1 / 60);
assert(!s.crashed && s.combo === 0, 'shoulder passes should not score');

// ten minutes of traffic on several seeds never builds a wall across all lanes
for (const seed of [2, 3, 4, 5, 6]) {
  s = createGame(seeded(seed));
  for (let i = 0; i < 60 * 600; i++) {
    s.x = WALL; s.health = 1; // on the shoulder, clear of traffic
    
    step(s, { steer: 0, gas: i % 900 < 600, brake: i % 900 > 800 }, 1 / 60);
    if (i % 6) continue;
    for (const c of s.cars) {
      if (!c.type || c.z > -10) continue;
      assert(blockedLanes(s.cars, c.z, 0).size < LANES.length, `wall: seed ${seed} frame ${i}`);
    }
  }
  assert(s.cars.filter((c) => c.type).length > 10, 'traffic should not thin out');
}
// traffic stays evenly spread however fast you have been going
for (const seed of [1, 2, 3]) {
  const g = createGame(seeded(seed));
  let worst = 0;
  for (let i = 0; i < 60 * 300; i++) {
    g.x = WALL; g.health = 1; g.car.vf = [15, 40, 70][Math.floor(i / 900) % 3]; step(g, { steer: 0 }, 1 / 60);
    if (i % 60) continue;
    const z = [-300, ...g.cars.filter((c) => c.type && c.z > -300 && c.z < 0).map((c) => c.z).sort((a, b) => a - b), 0];
    worst = Math.max(worst, ...z.slice(1).map((v, j) => v - z[j]));
  }
  assert(worst < 70, `seed ${seed}: an empty stretch of ${worst.toFixed(0)} m`);
}

// ---- handling ----
const run = (s, input, seconds) => {
  for (let i = 0; i < seconds * 60; i++) { s.cars = []; step(s, input, 1 / 60); }
};
const fresh = () => createGame(seeded(7));
const load = (s) => { const [a, b, c, d] = s.car.loads; return { front: a + b, rear: c + d, left: a + c, right: b + d }; };

s = fresh(); s.car.vf = 50; run(s, { steer: 1 }, 0.05);
assert(s.car.hands < 0.6, 'the steering wheel has weight');
run(s, { steer: 1 }, 0.55);
assert(s.x - LANES[1] > 1.5 && load(s).left > load(s).right, `a half second press at speed still moves a good part of a lane, got ${(s.x - LANES[1]).toFixed(2)}`);
run(s, { steer: 0 }, 1.5);
assert(Math.abs(s.vx) < 0.1 && Math.abs(s.car.yaw) < 0.03, 'letting go straightens the car');

s = fresh(); s.car.vf = 50; run(s, { steer: 0, brake: true }, 0.5);
assert(load(s).front > load(s).rear + 2000, 'braking loads the front');

// without the handbrake it never drifts, however you saw at the wheel
for (const pedal of [{ gas: true }, { brake: true }]) {
  s = fresh();
  for (let i = 0; i < 600; i++) { run(s, { ...pedal, steer: i % 60 < 30 ? 1 : -1 }, 1 / 60); assert(!s.car.spin && s.car.slip < 0.25 && Math.abs(s.car.yaw) < 0.65, `drifted without the handbrake: ${s.car.slip.toFixed(2)}`); }
}

// the handbrake throws the rear out, it stays out, and only countersteer catches it
const slide = (speed) => { const g = fresh(); g.car.vf = speed; for (let i = 0; i < 36; i++) { run(g, { steer: 1, gas: true, handbrake: true }, 1 / 60); g.x = 0; } return g; };
for (const speed of [20, 40, 65]) {
  s = slide(speed);
  assert(s.car.spin && s.car.drift > 0.45, `handbrake slide at ${speed} m/s only reached ${s.car.drift.toFixed(2)}`);
  for (let i = 0; i < 42; i++) { run(s, { steer: 0, gas: true }, 1 / 60); s.x = 0; }
  assert(s.car.drift > 0.45, `it fixed itself: ${s.car.drift.toFixed(2)}`);
  s = slide(speed);
  let caught = 0, other = 0;
  for (let i = 0; i < 120; i++) {
    run(s, { steer: !caught && s.car.drift > 0.2 ? -1 : 0, gas: true }, 1 / 60); s.x = 0;
    other = Math.min(other, s.car.drift);
    if (!caught && !s.car.spin) caught = i / 60;
  }
  assert(caught && caught < 1.5 && other > -0.5 && Math.abs(s.car.drift) < 0.1, `countersteer at ${speed}: caught ${caught}, swung ${other.toFixed(2)}, ends ${s.car.drift.toFixed(2)}`);
}
s = fresh(); s.car.vf = 40; run(s, { steer: 0, handbrake: true }, 1);
assert(!s.car.spin && Math.abs(s.car.yaw) < 0.01 && s.v < 40, 'handbrake in a straight line just slows');
{ // same slide on a slow and a fast computer
  const at = (fps) => { const g = fresh(); g.car.vf = 40; for (let i = 0; i < fps; i++) { g.cars = []; step(g, { steer: 1, gas: true, handbrake: i < fps / 2 }, 1 / fps); g.x = 0; } return g.car.drift; };
  assert(Math.abs(at(30) - at(144)) < 0.1, `${at(30).toFixed(2)} at 30 fps, ${at(144).toFixed(2)} at 144`);
}
{ // mash everything: never breaks, never stuck sideways
  const roll = seeded(11);
  s = fresh();
  let input = {};
  for (let i = 0; i < 7200; i++) {
    if (i % 20 === 0) input = { steer: Math.floor(roll() * 3) - 1, gas: roll() < 0.7, brake: roll() < 0.15, handbrake: roll() < 0.3 };
    run(s, input, 1 / 60);
    assert([s.car.vx, s.car.yaw, s.car.vf, s.x].every(Number.isFinite) && Math.abs(s.car.yaw) <= 1.4);
  }
  for (let i = 0; i < 300; i++) { run(s, { steer: s.car.spin ? -Math.sign(s.car.drift) : 0, brake: s.car.spin }, 1 / 60); }
  assert(!s.car.spin && Math.abs(s.car.yaw) < 0.1, `stuck at ${s.car.yaw.toFixed(2)}`);
}
// nothing snaps: not the nose on a barrier, not the steering wheel when a drift is caught
for (const speed of [15, 30, 60]) for (const sliding of [false, true]) {
  s = fresh(); s.car.vf = speed; s.x = WALL - 2;
  let yaw = 0, wheel = 0, turn = 0, spin = 0;
  for (let i = 0; i < 240; i++) {
    const steer = i < 80 ? 1 : -1;
    run(s, { steer, gas: true, handbrake: sliding && i < 36 }, 1 / 60);
    turn = Math.max(turn, Math.abs(s.car.yaw - yaw)); spin = Math.max(spin, Math.abs(s.car.delta - wheel) * 20);
    yaw = s.car.yaw; wheel = s.car.delta;
  }
  assert(turn < 0.12 && spin < 0.4, `${speed} m/s: nose jumped ${turn.toFixed(2)}, wheel ${spin.toFixed(2)} rad in one frame`);
}
// six-speed: believable acceleration, one upshift per gear, no hunting
s = fresh();
const times = {};
let shifts = 0, gear = s.car.gear;
for (let i = 1; i <= 60 * 90; i++) {
  run(s, { gas: true }, 1 / 60);
  if (s.car.gear !== gear) { if (i > 30) shifts++; gear = s.car.gear; }
  for (const kmh of [100, 200, 255]) if (!times[kmh] && s.v * 3.6 >= kmh) times[kmh] = i / 60;
}
assert(times[100] > 1.2 && times[100] < 4, `54-100 km/h took ${times[100]}s`);
assert(times[200] > 11 && times[200] < 22, `54-200 km/h took ${times[200]}s`);
assert(times[255] > 30 && times[255] < 80 && gear === 5 && shifts <= 6, `top gear ${gear + 1}, ${shifts} shifts, 255 at ${times[255]}s`);
run(s, {}, 30);
assert(s.car.gear <= 2 && s.car.rpm > 2000 && s.car.rpm < 4500, `slows to a relaxed gear, got ${s.car.gear + 1} at ${s.car.rpm} rpm`);
// at speed the car turns wider, wider still on the gas, and turning costs speed
const swerve = (speed, gas) => { const g = fresh(); g.car.vf = speed; run(g, { steer: 1, gas }, 0.6); return { moved: g.x - LANES[1], v: g.v }; };
assert(swerve(70, true).moved < swerve(70, false).moved && swerve(70, false).moved < swerve(30, false).moved);
assert(swerve(70, true).moved > 0.8 && swerve(70, true).v < 69, 'still steerable, and it scrubs speed');
console.log('lane moved in 0.6 s:', [30, 50, 70].map((v) => `${v} m/s gas ${swerve(v, true).moved.toFixed(2)}, lifted ${swerve(v, false).moved.toFixed(2)}`).join(' | '));
// the shoulder saves you for a moment, then hurts, and hopping off does not reset it at once
{
  const g = fresh(); g.car.vf = 40;
  const sit = (x, seconds) => { for (let i = 0; i < seconds * 60; i++) { g.cars = []; g.x = x; step(g, { steer: 0, gas: true }, 1 / 60); } };
  sit(7.6, 2);
  assert(g.health === 1 && !g.camping, 'a short save is free');
  sit(7.6, 2);
  assert(g.health < 0.95 && g.camping && g.v < 40, 'camping costs health and speed');
  sit(0, 1);
  assert(!g.camping && g.shoulder < 0.5, 'one second in the lanes earns little back');
  sit(7.6, 30);
  assert(g.crashed, 'camping ends the run');
}
// weaving across the lines is free; sitting on one is not
{
  const g = fresh(); g.car.vf = 40;
  const drive = (at, seconds) => { for (let i = 0; i < seconds * 60; i++) { g.cars = []; g.x = at(i / 60); step(g, { steer: 0, gas: true }, 1 / 60); } };
  drive((t) => 3.7 + 1.85 * Math.sin(t * 2.5), 20);
  assert(g.health === 1, `zig zagging cost ${(1 - g.health).toFixed(2)}`);
  drive(() => LANES[2], 2);
  drive(() => 3.7, 2);
  assert(g.health === 1, 'two seconds on the line is still free');
  drive(() => 3.7, 2);
  assert(g.health < 0.97 && g.health > 0.93 && g.camping, 'riding the line costs health, slowly');
}
// light baking: a floor under a lid is darker than open floor, and a light reaches only what it can see
{
  const quad = (x0, x1, z0, z1, y, up) => {
    const p = [x0, y, z0, x1, y, z0, x1, y, z1, x0, y, z0, x1, y, z1, x0, y, z1];
    return { position: new Float32Array(p), normal: new Float32Array(p.map((_, i) => (i % 3 === 1 ? up : 0))) };
  };
  const spots = { position: new Float32Array([-0.5, 0, 0, 1.5, 0, 0]), normal: new Float32Array([0, 1, 0, 0, 1, 0]) };
  const lid = quad(-1, 0, -0.5, 0.5, 0.2, -1), floor = quad(-1, 2, -0.5, 0.5, -0.001, 1);
  const lights = [{ at: [-0.5, 0.5, 0], color: [1, 0, 0], range: 3 }];
  const [, , out] = bakeArrays([floor, lid, spots], { cell: 0.05, reach: 0.6, lights });
  assert(out.color[0] < 0.75 && out.color[3] > 0.95, `under the lid ${out.color[0]}, in the open ${out.color[3]}`);
  assert(out.baked[0] === 0 && out.baked[3] > 0, 'the lid blocks the light');
}

// cruising lane change: the nose follows the road, the front wheels stay believable
for (const speed of [8, 15, 30]) {
  s = fresh(); s.car.vf = speed;
  let drift = 0, wheels = 0;
  for (let i = 0; i < 60; i++) { run(s, { steer: 1 }, 1 / 60); s.x = 0; drift = Math.max(drift, Math.abs(s.car.drift)); wheels = Math.max(wheels, Math.abs(s.car.delta * 4)); }
  assert(drift < 0.3 && wheels < 0.8, `at ${speed} m/s drift ${drift.toFixed(2)} wheels ${wheels.toFixed(2)}`);
}

// braking only shifts down, and tapping the gas does not make the box hunt
for (const input of [() => ({ brake: true }), (i) => ({ gas: i % 36 < 18 })]) {
  s = fresh(); s.car.vf = 47; run(s, { gas: true }, 1);
  let last = s.car.gear, ups = 0, changes = 0;
  for (let i = 0; i < 360; i++) { run(s, input(i), 1 / 60); if (s.car.gear !== last) { changes++; if (s.car.gear > last) ups++; last = s.car.gear; } }
  assert(input(0).brake ? ups === 0 : changes <= 3, `shifted ${changes} times, ${ups} up`);
}

// leaning into the barrier scrapes without turning the car sideways
s = fresh(); s.car.vf = 40; s.x = WALL;
run(s, { steer: 1, gas: true }, 3);
assert(Math.abs(s.car.yaw) < 0.05 && s.v > 15, `against the wall: yaw ${s.car.yaw.toFixed(2)}, ${s.v.toFixed(0)} m/s`);
// snow on the windshield: still when parked, quicker the faster you go
assert.equal(windOnGlass(0), 0);
assert.ok(windOnGlass(10) < windOnGlass(30) && windOnGlass(30) < windOnGlass(60));

assert.ok(wiperSweep(0) === 0 && wiperSweep(0.5) === 1 && wiperSweep(1) < 1e-9, 'a wipe goes out and parks again');
console.log('200 km/h at', times[200].toFixed(1), 's, 255 at', times[255].toFixed(1), 's');
console.log('all good');

// high beams and drivers: each kind answers a flash in its own way, and rubbing doors raises sparks
{
  const ask = (mood, times, z = -30) => {
    const g = createGame(() => 0.9), c = { type: 'sedan', lane: 1, from: 1, z, x: LANES[1], color: 0, blink: 0, vx: 0, dv: 0, yaw: 0, yawV: 0, loose: 0, mood, flashed: 0, sway: 0 };
    g.cars = [c];
    g.x = LANES[1];
    const seen = [];
    for (let i = 0; i < times; i++) {
      seen.push(...step(g, { steer: 0, flash: true }, 1 / 60));
      for (let j = 0; j < 30; j++) step(g, { steer: 0 }, 1 / 60);
    }
    return { c, seen: seen.map((e) => e.type) };
  };
  assert(ask('calm', 1).seen.includes('flash') && ask('calm', 1).c.next === 2, 'a calm driver moves over');
  assert(ask('hog', 1).c.next === undefined && ask('hog', 2).c.next === 2, 'a hog needs two flashes');
  assert(ask('drowsy', 1).c.mood === 'calm', 'a flash wakes a drowsy driver');
  assert(ask('cutter', 1).seen.includes('brakecheck'), 'a cutter brake-checks');
  const g = createGame(() => 0.9);
  g.cars = [{ type: 'sedan', lane: 2, from: 2, z: 0, x: g.x + 1.6, color: 0, blink: 0, vx: 0, dv: 0, yaw: 0, yawV: 0, loose: 0, mood: 'calm' }];
  assert(step(g, { steer: 0 }, 1 / 60).some((e) => e.type === 'rub' && e.side === 1), 'side contact throws sparks');
  console.log('drivers ok');
}
