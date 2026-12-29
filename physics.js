// Car handling: heavy steering that slides a little, and a handbrake that throws the rear
// out. Once the rear is loose it keeps coming round until you countersteer.

export const CAR = {
  side: 11,               // sideways speed at full lock (m/s)
  grip: 8.5,                // how fast the car follows the wheel (lower = more slide)
  wheel: 72,              // steering wheel stiffness (lower = heavier)
  hang: 0.07,             // tail hang in a normal turn (radians)
  yank: 3,                // handbrake kick
  steer: 6.5,              // how hard the front wheels can swing the slide back and forth
  momentum: 0.3,          // the loose tail wants to keep coming round
  settle: 4.5,            // damping of the slide
  carry: 3,             // how fast a sliding car changes direction (lower = floatier)
  most: 0.8,             // furthest sideways (radians)
  punch: 0.6,               // how hard the engine pulls (lower = slower to build speed)
  braking: 18, coast: 3,  // m/s2 (coasting also gets wind drag)
  heavyFrom: 22, heavyFull: 65, // m/s over which the car grows heavy to turn
  wide: 0.25,             // share of sideways speed lost when fully heavy
  numb: 0.24,             // share of grip lost, so it takes longer to start and stop turning
  push: 0.14,             // more of the same on the gas: lift off to tighten the line
  scrub: 5,               // m/s2 lost while turning hard at speed
  airFrom: 28, air: 0.91, // m/s where the wind starts to bite, and how much pull it eats at the top
};

// six-speed: road speed at the 8000 rpm redline, and how hard each gear pulls
export const GEARS = [65, 110, 155, 200, 245, 330].map((kmh) => kmh / 3.6); // m/s
const PULL = [9, 7.4, 5.8, 4.5, 3.4, 2.6]; // m/s2
export const REDLINE = 8000;
const SHIFT_TIME = 0.16; // s with no drive while changing gear

// settled = off both pedals and back down at cruising speed
function shiftGears(c, gas, settled, dt) {
  c.shift = Math.max(0, c.shift - dt);
  c.rpm = Math.max(900, (c.vf / GEARS[c.gear]) * REDLINE);
  if (c.shift) return;
  // on the gas it revs out; off the gas it settles into a higher gear
  // lifting or braking never shifts up, so tapping the pedals cannot make it hunt
  const up = gas ? 7600 : settled ? 4200 : Infinity, down = gas ? 4200 : 2200;
  const next = c.rpm > up && c.gear < 5 ? 1 : c.rpm < down && c.gear > 0 ? -1 : 0;
  if (!next) return;
  c.gear += next;
  c.shift = SHIFT_TIME;
}

// a stick shift: want is 1 to 6, or 0 for neutral, and the car does exactly that
function manualGears(c, want, dt) {
  c.shift = Math.max(0, c.shift - dt);
  if (want && want - 1 !== c.gear) { c.gear = want - 1; c.shift = SHIFT_TIME; }
  c.neutral = !want;
  c.rpm = want ? Math.max(900, Math.min(REDLINE, (c.vf / GEARS[c.gear]) * REDLINE)) : 900 + c.throttle * 6100;
}

export function createCar(speed) {
  return {
    vf: speed, vx: 0, yaw: 0, yawV: 0, delta: 0, throttle: 0, brake: 0,
    pitch: 0, roll: 0, // felt acceleration, for body lean and tire loads
    spin: false, slip: 0, drift: 0, loads: [0, 0, 0, 0],
    driftV: 0, handsV: 0, nose: 0,
    gear: 1, rpm: 900, shift: 0, hands: 0,
  };
}

const approach = (value, target, rate) => value + Math.sign(target - value) * Math.min(Math.abs(target - value), rate);
const ease = (value, target, rate, dt) => value + (target - value) * Math.min(1, rate * dt);
const clamp = (value, most) => Math.max(-most, Math.min(most, value));

// input: { steer: -1..1, gas, brake, boost, handbrake }, limit = speed the engine stops pushing at
export function drive(c, input, dt, limit, cruise) {
  input = { ...input, steer: input.steer || 0 }; // hands off the wheel, not a NaN
  // keys are all or nothing; pedals send how far they are pressed (0 to 1)
  const foot = input.boost ? 1 : Number(input.gas || 0), stamp = Number(input.brake || 0);
  c.throttle = approach(c.throttle, foot, 4 * dt);
  c.brake = approach(c.brake, stamp, 4 * dt);

  let target = input.brake ? 0 : input.gas || input.boost ? limit : cruise;
  const before = c.vf;
  const gas = !input.brake && !!(input.gas || input.boost);
  const manual = input.gear !== undefined;
  if (manual) manualGears(c, input.gear, dt);
  else { c.neutral = false; shiftGears(c, gas, !input.brake && c.vf <= cruise + 0.5, dt); }
  // a light brake never slows less than lifting off does
  let slowing = Math.max(input.brake ? CAR.braking * stamp * (input.ice ? 0.3 : 1) : 0, CAR.coast + c.vf * c.vf * 0.0006);
  // too fast for the gear you just grabbed: the engine drags you down to it
  const overRev = manual && !c.neutral && c.vf > GEARS[c.gear] + 0.1;
  if (overRev) { target = Math.min(target, GEARS[c.gear]); slowing = Math.max(slowing, 8); }
  if (manual && c.neutral && !input.brake) target = 0; // out of gear it just rolls down
  // the faster you are, the harder the next km/h is to win
  const air = Math.max(0, Math.min(1, (c.vf - CAR.airFrom) / (limit - CAR.airFrom)));
  // by hand: nothing in neutral or on the limiter, and a high gear at low revs labours
  const hand = !manual ? 1 : c.neutral || c.vf >= GEARS[c.gear] ? 0 : Math.max(0.35, Math.min(1, c.rpm / 3500));
  const pull = c.shift ? 0 : hand * (gas && c.vf >= cruise ? foot : 1) * PULL[c.gear] * CAR.punch * (input.boost ? 1.7 : 1) * (1 - CAR.air * air);
  c.vf = approach(c.vf, target, (target < c.vf ? slowing : pull) * dt);
  const ax = (c.vf - before) / dt;

  // the steering wheel has weight: it takes a moment to wind on, and springs back
  const counter = input.steer * c.drift < 0;
  const k = input.steer ? (counter ? CAR.wheel * 1.8 : CAR.wheel / (1 + c.vf / (c.spin || input.handbrake ? 150 : 115))) : CAR.wheel * 0.8;
  c.handsV += (k * (input.steer - c.hands) - 2 * Math.sqrt(k) * c.handsV) * dt;
  c.hands = clamp(c.hands + c.handsV * dt, 1.08);
  // a real wheel already has weight: the car goes where it is pointed
  if (input.wheel) { c.hands = ease(c.hands, input.steer, 25, dt); c.handsV = 0; }

  // only the handbrake breaks the rear loose
  const fast = c.vf > (c.spin && !input.brake ? 7 : 9); // the gap stops it flickering
  const pull2 = !!input.handbrake && fast;
  if (pull2 && Math.abs(c.hands) > 0.12) c.spin = true;
  if (!fast) c.spin = false;
  if (pull2) c.vf -= 5 * dt;

  const was = c.drift;
  if (c.spin) {
    const way = Math.sign(c.drift || c.hands);
    // countersteer bites fully; steering further in only eases the angle out, so you can place it
    const push = CAR.steer * c.hands * (pull2 ? 1 : c.hands * c.drift < 0 ? 0.8 : 0.3)
      + (pull2 && !counter ? CAR.yank * way : 0)
      + CAR.momentum * c.drift
      + (gas ? 0.05 : -0.8) * way;
    c.driftV += (push - CAR.settle * c.driftV) * dt;
    c.vf -= Math.abs(c.drift) * 7 * dt; // sliding sideways scrubs speed
  } else {
    const hang = c.hands * CAR.hang * Math.min(1, c.vf / 30);
    c.driftV = clamp(c.driftV + (120 * (hang - c.drift) - 15 * c.driftV) * dt, 2); // no whip straight
  }
  c.drift += (c.driftV + c.yawV) * dt; // yawV is the twist a collision gives you
  c.yawV *= Math.exp(-6 * dt);
  if (Math.abs(c.drift) > CAR.most) { c.drift = clamp(c.drift, CAR.most); c.driftV = 0; }
  // caught it: the rear grips again once it is nearly straight and no longer swinging hard
  if (c.spin && !pull2 && Math.abs(c.driftV) < 2.5 && (Math.abs(c.drift) < 0.12 || was * c.drift < 0)) {
    c.spin = false;
    c.hands = c.handsV = 0; // the wheel unwinds, so a late key does not throw the car back
  }

  // where the car actually travels
  const heavy = c.spin ? 0 : Math.max(0, Math.min(1, (c.vf - CAR.heavyFrom) / (CAR.heavyFull - CAR.heavyFrom)));
  const under = 1 - (gas ? CAR.push * heavy : 0); // the nose pushes wide on the gas
  const reach = Math.min(CAR.side, c.vf * 0.5) * (1 - CAR.wide * heavy) * under; // calmer when crawling
  c.vf -= CAR.scrub * heavy * Math.min(1, Math.abs(c.hands)) * dt; // turning costs speed
  const vxBefore = c.vx;
  if (c.spin) c.vx = ease(c.vx, reach * clamp(c.drift * 0.9 + c.hands * 0.45, 1), CAR.carry, dt);
  // on black ice the car all but stops listening
  else c.vx = ease(c.vx, reach * clamp(c.hands, 1), CAR.grip * (1 - CAR.numb * heavy) * (input.ice ? 0.08 : 1), dt);
  const ay = (c.vx - vxBefore) / dt;
  c.nose = ease(c.nose, Math.atan2(c.vx, c.vf), 10, dt); // a wall or a car stops vx at once; the nose turns, never snaps
  c.yaw = clamp(c.nose + c.drift, 1.4);
  c.slip = Math.abs(c.drift);
  c.delta = approach(c.delta, c.hands * 0.12, 1.1 * dt); // the drawn wheels follow the hands without jumping

  // the body sits on springs: it overshoots, then rocks back
  c.pitchV = (c.pitchV || 0) + ((ax - c.pitch) * 70 - (c.pitchV || 0) * 8) * dt;
  c.pitch = clamp(c.pitch + c.pitchV * dt, 20);
  c.roll = ease(c.roll, clamp(ay * 0.45 + c.vx * 0.5, 16), 5, dt);
  const front = 6600 - c.pitch * 250, rear = 6150 + c.pitch * 250, lean = c.roll * 220;
  c.loads = [front / 2 + lean, front / 2 - lean, rear / 2 + lean, rear / 2 - lean].map((n) => Math.max(0, n));
}
