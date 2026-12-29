// Gameplay only: no graphics in here, so `node test.mjs` can check it.
// Units are meters and seconds. The player stays at z = 0; negative z is ahead.
// How the car itself behaves is in physics.js.
import { createCar, drive } from './physics.js';
import { collide, settle, bumpTraffic } from './collide.js';

export const LANES = [-5.55, -1.85, 1.85, 5.55];
export const WALL = 8.2;

// ---- tuning knobs ----
export const TUNE = {
  minSpeed: 8, cruise: 15, maxSpeed: 72, boostSpeed: 90, // m/s (x3.6 = km/h)
  traffic: 32,          // cars on the road
  // the traffic is one long loop around the player: a car leaving one end comes back at the other,
  // so the spacing it started with never turns into bunches and empty stretches
  from: -420, to: 150,
  // one speed for all traffic: spawn() leaves a gap, so it can never close up into a wall
  trafficSpeed: 21,
  // the shoulder is for saving a wide turn or dodging a crash, not for living on
  shoulder: 7,          // further out than this is shoulder
  shoulderTime: 2.5,    // seconds of it you get for free
  shoulderBack: 0.3,    // seconds earned back for each second in the lanes
  shoulderDrain: 0.07,  // health lost per second once it has run out
  // nor is a lane line: crossing is fine, riding between two queues of cars is not
  lineWide: 0.75,       // this close to a line counts as riding it
  lineTime: 2.5,        // seconds of it you get for free
  lineBack: 0.8,        // seconds earned back for each second off it
  lineDrain: 0.035,     // health lost per second on a line once it has run out (the shoulder is worse)
  nearGap: 1.2,         // side gap that counts as a near miss
  razorGap: 0.45,       // closer than this pays double
  damage: 0.01,         // health lost per m/s of impact (1 = the whole bar)
  nearSpeed: 36,        // must be going at least this fast
  comboTime: 3,         // seconds to chain the next near miss
};

export const TYPES = {
  sedan: { w: 1.85, l: 4.5 },
  suv:   { w: 2.0,  l: 4.8 },
  truck: { w: 2.5,  l: 11 },
};
const PLAYER = { w: 1.85, l: 4.4 };

// a wiper blade over one wipe: 0 parked, 1 at the far end, and back
export const wiperSweep = (t) => (1 - Math.cos(2 * Math.PI * Math.min(1, t))) / 2;

// how fast the wind drives a flake up the windshield, in half-screens a second
export const windOnGlass = (speed) => 1.9 * (Math.min(1, speed / 75)) ** 1.3;

export function createGame(rng = Math.random) {
  const s = {
    rng, x: LANES[1], vx: 0, v: TUNE.cruise, car: createCar(TUNE.cruise), dist: 0, score: 0, combo: 0, comboLeft: 0,
    mult: 1, boost: 0.3, boosting: false, health: 1, hurt: 0, crashed: false, cars: [],
  };
  const spacing = (TUNE.to - TUNE.from) / TUNE.traffic; // evenly spread, a little ragged
  for (let i = 0; i < TUNE.traffic; i++) {
    const car = {}, z = TUNE.from + spacing * (i + 0.3 + 0.4 * rng());
    s.cars.push(car);
    spawn(s, car, z - 3, z + 3);
  }
  return s;
}

// How many lanes have a car overlapping the stretch z +/- reach.
export function blockedLanes(cars, z, reach, skip) {
  const lanes = new Set();
  for (const c of cars) {
    if (c !== skip && c.type && Math.abs(c.z - z) < reach + TYPES[c.type].l / 2) lanes.add(c.lane).add(c.from);
  }
  return lanes;
}

function fits(s, lane, z, self) {
  const near = blockedLanes(s.cars, z, 18, self);
  if (near.has(lane)) return false;
  near.add(lane);
  if (self.type) near.add(self.lane); // a lane changer straddles both for a moment
  return near.size < LANES.length; // always leave a way through
}

function spawn(s, car, from, to) {
  car.type = null;
  const r = s.rng();
  const type = r < 0.6 ? 'sedan' : r < 0.85 ? 'suv' : 'truck';
  for (let i = 0; i < 30; i++) {
    const lane = Math.floor(s.rng() * LANES.length);
    const z = from + (to - from) * s.rng();
    if (!fits(s, lane, z, car) || (Math.abs(z) < 35 && Math.abs(LANES[lane] - s.x) < 1)) continue; // never on top of you
    Object.assign(car, { type, lane, from: lane, z, x: LANES[lane],
      color: Math.floor(s.rng() * 6), blink: 0, passed: false,
      vx: 0, dv: 0, yaw: 0, yawV: 0, loose: 0, spun: false });
    return;
  }
  Object.assign(car, { type: null, z: 999 }); // no room: try again next step
}

// input: { steer: -1..1, gas, brake, boost, handbrake }. Returns events that happened this step.
export function step(s, input, dt) {
  const events = [];
  if (s.crashed) return events;

  s.boosting = !!input.boost && s.boost > 0;
  if (s.boosting) s.boost = Math.max(0, s.boost - 0.3 * dt);
  // physics runs in small slices so fast slides stay stable
  const car = s.car;
  const limit = s.boosting ? TUNE.boostSpeed : TUNE.maxSpeed;
  // steering into a barrier you are already against does nothing but scrape
  const pinned = Math.abs(s.x) >= WALL && Math.sign(input.steer) === Math.sign(s.x);
  const controls = { steer: pinned ? 0 : input.steer, gas: input.gas, brake: input.brake, boost: s.boosting, handbrake: input.handbrake, gear: input.gear, wheel: input.wheel && !pinned };
  for (let i = 0; i < 4; i++) drive(car, controls, dt / 4, limit, TUNE.cruise);
  car.vf = Math.max(TUNE.minSpeed, car.vf);
  s.v = car.vf;
  s.vx = car.vx;
  s.dist += s.v * dt;
  s.score += s.v * dt * 0.1 * s.mult; // mult: what the camera effects switched on are worth
  s.x += s.vx * dt;

  if (Math.abs(s.x) > WALL || pinned) {
    const side = Math.sign(s.x);
    s.x = side * WALL;
    car.vx = 0;
    car.spin = false; // the barrier stops a slide
    car.vf = Math.max(TUNE.minSpeed, car.vf - 8 * dt);
    s.combo = 0;
    events.push({ type: 'scrape' });
  }

  s.shoulder ??= TUNE.shoulderTime;
  s.onShoulder = Math.abs(s.x) > TUNE.shoulder;
  s.shoulder = s.onShoulder ? Math.max(0, s.shoulder - dt) : Math.min(TUNE.shoulderTime, s.shoulder + TUNE.shoulderBack * dt);
  s.line ??= TUNE.lineTime;
  // only counts while you are overtaking the traffic
  s.onLine = (s.v > TUNE.trafficSpeed || s.line === 0) && [-3.7, 0, 3.7].some((x) => Math.abs(s.x - x) < TUNE.lineWide);
  s.line = s.onLine ? Math.max(0, s.line - dt) : Math.min(TUNE.lineTime, s.line + TUNE.lineBack * dt);
  s.camping = (s.onShoulder && s.shoulder === 0) || (s.onLine && s.line === 0);
  if (s.camping) { // it drags you down and chews the car up
    car.vf = Math.max(TUNE.minSpeed, car.vf - 9 * dt);
    s.v = car.vf;
    s.health = Math.max(0, s.health - (s.onShoulder ? TUNE.shoulderDrain : TUNE.lineDrain) * dt);
    if (s.health === 0) {
      s.crashed = true;
      events.push({ type: 'crash' });
      return events;
    }
  }

  s.hurt -= dt; // a short grace period, so one hit is only counted once
  s.comboLeft -= dt;
  if (s.comboLeft <= 0) s.combo = 0;

  for (const c of s.cars) {
    if (!c.type) { spawn(s, c, TUNE.from, TUNE.from + 60); continue; }
    const size = TYPES[c.type];

    c.loose -= dt;
    c.touch -= dt;
    // lane changes, signalled for a second first
    if (c.loose > 0 || c.spun) {
      c.blink = 0;
    } else if (c.blink > 0) {
      c.blink -= dt;
      if (c.blink <= 0) {
        if (fits(s, c.next, c.z, c)) c.lane = c.next;
        c.blink = 0;
      }
    } else if (c.from === c.lane && c.type !== 'truck' && c.z < -Math.max(40, 2.5 * (s.v - TUNE.trafficSpeed)) && s.rng() < 0.06 * dt) {
      const next = c.lane + (s.rng() < 0.5 ? -1 : 1);
      if (next >= 0 && next < LANES.length) { c.next = next; c.blink = 1; }
    }
    if (c.loose <= 0 && !c.spun) { // the driver steers back to the middle of the nearest lane
      const dx = LANES[c.lane] - c.x;
      c.x += Math.sign(dx) * Math.min(Math.abs(dx), 2.5 * dt);
      if (c.x === LANES[c.lane]) c.from = c.lane;
    }
    const speed = settle(c, TUNE.trafficSpeed, WALL + 0.1, dt);

    const before = c.z;
    c.z += (s.v - speed) * dt;

    const { w, l: length } = PLAYER;
    const tail = -Math.sin(car.yaw); // sideways, the hanging tail can clip the car beside it
    const width = w + ((c.x - s.x) * tail > 0 ? 1.6 * Math.abs(tail) : 0);
    const side = Math.abs(c.x - s.x) - (size.w + width) / 2;
    const overlapZ = Math.abs(c.z) < (size.l + length) / 2;
    // barely narrower than the bodies: splitting two cars works, with about a hand of room; not beside a truck
    const reach = ((size.w + width) / 2) * 0.92, gap = (size.l + length) / 2;
    const apart = Math.abs(c.x - s.x);
    // traffic coming up behind sits on your tail instead of driving through you
    if (c.loose <= 0 && !c.spun && before >= gap && c.z < gap + 1 && apart < reach) {
      c.z = gap + 1;
    } else if (overlapZ && apart < reach) {
      const fresh = !(c.touch > 0); // still leaning from a moment ago does no new damage
      c.touch = 0.2;
      const impact = collide(s, c, { reach, gap, before, wall: WALL, cruise: TUNE.trafficSpeed, minSpeed: TUNE.minSpeed });
      // shoved out of its lane, the driver needs a moment (nearest lane once recovered)
      c.loose = 2;
      c.lane = c.from = LANES.reduce((best, x, i) => (Math.abs(x - c.x) < Math.abs(LANES[best] - c.x) ? i : best), 0);
      if (impact && fresh && s.hurt <= 0) {
        s.hurt = 0.6;
        s.combo = 0;
        const damage = Math.min(0.5, impact * TUNE.damage);
        s.health = Math.max(0, s.health - damage);
        events.push({ type: 'bump', damage });
        if (s.health === 0) {
          s.crashed = true;
          events.push({ type: 'crash' });
          return events;
        }
      }
    }
    if (c.z < -5) c.passed = false; // back in front, so it can be passed again
    if (!c.passed && before < 0 && c.z >= 0) {
      c.passed = true;
      if (side < TUNE.nearGap && s.v >= TUNE.nearSpeed && Math.abs(s.x) <= LANES[LANES.length - 1]) {
        s.combo++;
        s.comboLeft = TUNE.comboTime;
        const razor = side < TUNE.razorGap, points = Math.round(50 * s.combo * (razor ? 2 : 1) * s.mult);
        s.score += points;
        s.boost = Math.min(1, s.boost + 0.12);
        events.push({ type: 'near', points, razor, combo: s.combo, side: Math.sign(c.x - s.x) });
      }
    }
    if (c.loose > 0 || c.spun) {
      for (const o of s.cars) {
        if (o !== c && o.type) bumpTraffic(c, o, (size.w + TYPES[o.type].w) / 2, (size.l + TYPES[o.type].l) / 2);
      }
    }
    // round the loop: off one end, back on at the other with a new body and lane
    const span = TUNE.to - TUNE.from;
    const z = c.z > TUNE.to ? c.z - span : c.z < TUNE.from ? c.z + span : null;
    if (z !== null) spawn(s, c, z - 2, z + 2);
  }
  // cars queuing behind you keep their distance from each other too
  const line = s.cars.filter((c) => c.type && c.loose <= 0 && !c.spun).sort((a, b) => a.z - b.z);
  line.forEach((c, i) => {
    for (let j = 0; j < i; j++) {
      const o = line[j];
      if (c.z > 0 && Math.abs(o.x - c.x) < 1.6) c.z = Math.max(c.z, o.z + (TYPES[o.type].l + TYPES[c.type].l) / 2 + 1);
    }
  });
  return events;
}
