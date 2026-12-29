// What happens when cars touch. Everything has weight: shoves, PIT spins, big rear-end hits.
// x is sideways (right is +), z is the distance from the player (ahead is -), yaw + is turned right.

export const HIT = {
  player: 1.3,                                // weights, in tonnes
  mass: { sedan: 1.6, suv: 2.3, truck: 9 },
  bounce: 0.2,
  pit: 1.25,          // how easily a tap on the back corner spins a car
  spunAt: 0.55,      // turned this far (radians), the driver has lost it
};

// Let a knocked car slide, spin and settle. Returns its speed along the road.
export function settle(c, cruise, barrier, dt) {
  c.x += c.vx * dt;
  c.yaw += c.yawV * dt;
  c.vx *= Math.exp(-1.6 * dt);
  c.yawV *= Math.exp(-(c.spun ? 0.9 : 3) * dt);
  if (c.spun) {
    c.dv = Math.max(-cruise, c.dv - 9 * dt); // skids to a stop
  } else {
    c.dv *= Math.exp(-0.5 * dt);             // eases back to traffic speed
    c.yaw *= Math.exp(-1.2 * dt);
    if (Math.abs(c.yaw) > HIT.spunAt) c.spun = true;
  }
  if (Math.abs(c.x) > barrier) {
    c.x = Math.sign(c.x) * barrier;
    c.vx *= -0.35;
    c.yawV *= 0.5;
  }
  return cruise + c.dv;
}

// Player against one car that it overlaps. reach/gap = how close centers can be.
// Moves both apart, trades momentum, and returns how hard the hit was (m/s).
export function collide(s, c, { reach, gap, before, wall, cruise, minSpeed }) {
  const me = s.car, m = HIT.mass[c.type], P = HIT.player;
  const share = (P * m) / (P + m);
  const dx = s.x - c.x, away = Math.sign(dx) || 1;
  const depth = reach - Math.abs(dx);
  const closing = s.v - (cruise + c.dv);
  const fromSide = Math.abs(before) < gap || depth < 0.6;

  if (fromSide) {
    const approach = Math.max(0, (me.vx - c.vx) * -away);
    // the lighter one gives way more; a barrier behind you sends it all into the other car
    s.x += away * depth * (m / (P + m));
    s.x = Math.max(-wall, Math.min(wall, s.x));
    c.x = s.x - away * reach;
    const j = approach * (1 + HIT.bounce) * share;
    c.vx -= (away * j) / m;
    me.vx += (away * j) / P;
    // PIT: contact behind their middle swings their tail away (in front, the nose)
    const lever = Math.max(-1, Math.min(1, -c.z / (gap * 0.7)));
    c.yawV += (away * approach * lever * HIT.pit * (0.5 + s.v / 60)) / m;
    me.roll += away * approach * 1.5;
    return approach > 2 ? approach + Math.abs(closing) * 0.15 : 0;
  }

  // end on: the faster car shunts the slower one
  const front = c.z < 0; // they are ahead of you
  const speed = front ? closing : -closing;
  c.z = front ? -gap - 0.05 : gap + 0.05;
  if (speed <= 0) return 0;
  const j = speed * (1 + HIT.bounce) * share;
  const sign = front ? 1 : -1;
  c.dv += (sign * j) / m;
  me.vf = Math.max(minSpeed, me.vf - (sign * j) / P);
  s.v = me.vf;
  // off-center hits twist both cars
  const off = dx / reach;
  c.yawV -= (sign * off * speed * 0.14) / m;
  c.vx -= (off * speed * 0.3) / m;
  me.vx += off * speed * 0.25;
  me.yawV += off * speed * 0.12;
  me.pitch -= sign * speed * 0.8;
  return speed > 2 ? speed : 0;
}

// Keep a knocked car from passing through other traffic.
export function bumpTraffic(a, b, width, length) {
  const dx = a.x - b.x, dz = a.z - b.z;
  const overX = width - Math.abs(dx), overZ = length - Math.abs(dz);
  if (overX <= 0 || overZ <= 0) return;
  const ma = HIT.mass[a.type], mb = HIT.mass[b.type];
  const ka = mb / (ma + mb), kb = 1 - ka;
  const sideways = overX / width < overZ / length;
  const key = sideways ? 'vx' : 'dv';
  const n = sideways ? Math.sign(dx) || 1 : -Math.sign(dz) || 1; // direction a is pushed (dv is forward)
  if (sideways) { a.x += n * overX * ka; b.x -= n * overX * kb; }
  else { a.z -= n * overZ * ka; b.z += n * overZ * kb; }
  const approach = (b[key] - a[key]) * n;
  if (approach <= 0) return;
  a[key] += n * approach * 1.2 * ka;
  b[key] -= n * approach * 1.2 * kb;
  a.yawV += n * approach * 0.08;
  b.yawV -= n * approach * 0.08;
  a.loose = b.loose = 3;
}
