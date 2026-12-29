// Events on top of the driving: heat, police chase, truck squeeze, black ice, drop-off runs.
// No graphics in here, so `node gimmicks.test.mjs` can check it.
// s.modes says which are on: { chase, squeeze, heat, ice, dropoff }. With no modes, nothing happens.

export const RULES = {
  heatMax: 5, heatStep: 0.2, heatHold: 6,      // each level adds 20% to points, and fades after 6 s without a close pass
  wantedSpeed: 44, wantedTime: 20,             // this long above 158 km/h and the police notice
  copSpeed: 48, copGap: 110, escapeGap: 300, copRest: 45, nearGain: 18, bumpLoss: 25,
  escapePrize: 2000, bustKeeps: 0.75,
  squeezeFirst: 800, squeezeEvery: [1300, 2200], squeezeAhead: 230, squeezeTime: 10, squeezePrize: 1500,
  iceEvery: [250, 600], iceLength: 18,
  farePace: 34, fareSpare: 16, fareRest: 8, dropSpeed: 25, // m/s: slow to 90 km/h to pull in
  boardTime: 5, farePay: 3,   // picking up costs 5 s standing still; delivering pays three times the trip
  smokeTime: 6, smokeHeal: 0.25,            // a cigarette gives back a quarter of your health
  drinkPay: 0.5, drunkTime: 30, drunkMax: 3, // each drink: half as many points again, and worse steering
  cartHit: [2, 5], blinker: 12, doubleTap: 0.35,
  trickHit: [3, 4], ringLead: 2.2, ringEarly: 0.4, ringSlack: 0.3, // a double tap on the Geek Bar: a 3-4 s rip whose ring lands just before it ends; tap with it for a trick  // a tap draws on the cart for 2-5 s; a second tap makes it a blinker
  boxFree: 5, boxFull: 25, boxMax: 40, boxAir: 0.25, // seconds of hits before the car clouds up, how many more fill it, and how fast it airs out
  jointTime: 8, highTime: 30,                // a joint is for show: eight seconds in the hand, richer colour for thirty
  supply: 3, restock: 45,                    // three of each; one of each comes back every 45 s, all at a gas station
  darkChance: 0.4, darkPay: 5,   // not every tunnel blacks out, and the ones that do pay five times
};
// the turn-off at a gas station: the barrier opens `depth` further out, easing open and shut over `taper`
export const BAY = { half: 45, taper: 30, depth: 7.3 };
const WALL = 8.2; // where the barrier stops you (logic.js)

export function limitAt(s, side) {
  if (!s.stop || side !== s.stop.side) return WALL;
  return WALL + BAY.depth * Math.max(0, Math.min(1, (BAY.half + BAY.taper - Math.abs(s.stop.z)) / BAY.taper));
}
// leaving for, or coming back from, a turn-off: the shoulder and barrier rules are off on that side
export const exiting = (s) => !!s.stop && Math.sign(s.x) === s.stop.side && Math.abs(s.stop.z) < BAY.half + BAY.taper + 60;

// what each mode switched on in the menu adds to every point
export const MODE_BONUS = { heat: 0.1, dropoff: 0.2, ice: 0.4, manual: 1.5 }; // smokes and drinks pay only while you drink
const modeBonus = (modes) => Object.entries(MODE_BONUS).reduce((sum, [key, worth]) => sum + (modes?.[key] ? worth : 0), 0);
export const payOf = (s) => s.mult * (1 + modeBonus(s.modes)) * (1 + RULES.heatStep * (s.heat || 0)) * (1 + RULES.drinkPay * (s.drunk || 0)) * (s.dark ? RULES.darkPay : 1);

const between = (s, [a, b]) => a + (b - a) * s.rng();
const sideName = (side) => (side < 0 ? 'LEFT' : 'RIGHT');
const say = (events, text) => events.push({ type: 'toast', text });
const win = (s, events, points, label) => {
  const got = Math.round(points * payOf(s));
  s.score += got;
  events.push({ type: 'prize' });
  say(events, `${label}\n+${got}`);
};

function heat(s, events, dt, hit, near) {
  if (!s.modes.heat) { s.heat = 0; return; }
  s.heat ||= 0;
  s.heatLeft = (s.heatLeft || 0) - dt;
  if (hit) s.heat = 0;
  else if (near) { s.heat = Math.min(RULES.heatMax, s.heat + near); s.heatLeft = RULES.heatHold; }
  else if (s.heat && s.heatLeft <= 0) { s.heat--; s.heatLeft = RULES.heatHold; }
}

function chase(s, events, dt, bumped, near) {
  if (!s.modes.chase) { s.cop = null; return; }
  s.copRest = (s.copRest || 0) - dt;
  s.wanted ||= 0;
  if (!s.cop) {
    if (s.v > RULES.wantedSpeed && s.copRest <= 0) s.wanted += dt;
    if (s.wanted >= RULES.wantedTime) {
      s.cop = { gap: RULES.copGap, siren: 0 };
      s.wanted = 0;
      say(events, 'POLICE BEHIND YOU\nLOSE THEM');
    }
    return;
  }
  const cop = s.cop;
  cop.gap += (s.v - RULES.copSpeed) * dt + near * RULES.nearGain - (bumped ? RULES.bumpLoss : 0);
  cop.siren -= dt;
  if (cop.siren <= 0) {
    cop.siren = 0.65;
    events.push({ type: 'siren', level: 1 - cop.gap / RULES.escapeGap });
  }
  if (cop.gap >= RULES.escapeGap) win(s, events, RULES.escapePrize, 'YOU LOST THEM');
  else if (cop.gap <= 0) {
    s.score *= RULES.bustKeeps;
    s.heat = 0;
    say(events, 'BUSTED\nA QUARTER OF YOUR SCORE IS GONE');
  } else return;
  s.cop = null;
  s.copRest = RULES.copRest;
}

// two trucks far ahead, a lane apart, drifting together
function squeeze(s, events, dt, lanes) {
  if (!s.modes.squeeze) { // switched off mid-squeeze: the trucks go back to being traffic
    for (const c of s.squeeze?.trucks || []) c.squeeze = null;
    s.squeeze = null;
    return;
  }
  s.squeezeAt ??= RULES.squeezeFirst;
  const run = s.squeeze;
  if (!run) {
    if (s.dist < s.squeezeAt || s.v < 42 || s.cop) return;
    // borrow two cars nobody can see right now
    const spare = s.cars.filter((c) => c.type && !(c.loose > 0) && !c.spun && (c.z > 40 || c.z < -300));
    if (spare.length < 2) return;
    const left = s.rng() < 0.5 ? 0 : 1, middle = (lanes[left] + lanes[left + 2]) / 2;
    for (const c of s.cars) if (c.type && Math.abs(c.z + RULES.squeezeAhead) < 30) Object.assign(c, { type: null, z: 999 });
    const trucks = spare.slice(0, 2).map((c, i) => Object.assign(c, {
      type: 'truck', lane: left + i * 2, from: left + i * 2, x: lanes[left + i * 2], z: -RULES.squeezeAhead,
      vx: 0, dv: 0, yaw: 0, yawV: 0, blink: 0, passed: false, mood: 'calm',
      squeeze: { from: lanes[left + i * 2], to: middle + (i ? 1.8 : -1.8) },
    }));
    s.squeeze = { trucks, t: 0 };
    say(events, 'TRUCK SQUEEZE\nGET BETWEEN THEM BEFORE IT SHUTS');
    return;
  }
  run.t += dt;
  const [a, b] = run.trucks;
  const broken = run.trucks.some((c) => !c.squeeze || c.loose > 0 || c.spun);
  const passed = !broken && a.z > 0 && b.z > 0;
  if (!broken && !passed && a.z > -330) {
    for (const c of run.trucks) c.x = c.squeeze.from + (c.squeeze.to - c.squeeze.from) * Math.min(1, run.t / RULES.squeezeTime);
    return;
  }
  if (passed && s.x > a.x && s.x < b.x) win(s, events, RULES.squeezePrize, 'THREADED THE NEEDLE');
  for (const c of run.trucks) c.squeeze = null;
  s.squeeze = null;
  s.squeezeAt = s.dist + between(s, RULES.squeezeEvery);
}

function ice(s, events, dt, flashed, lanes) {
  if (!s.modes.ice) { s.patches = null; s.icy = false; return; }
  s.patches ||= [];
  s.iceAt ??= s.dist + 200;
  if (s.dist >= s.iceAt) {
    s.patches.push({ x: lanes[Math.floor(s.rng() * lanes.length)], z: -200, len: RULES.iceLength, seen: 0 });
    s.iceAt = s.dist + between(s, RULES.iceEvery);
  }
  const was = s.icy;
  s.icy = false;
  for (const p of s.patches) {
    p.z += s.v * dt;
    p.seen -= dt;
    if (flashed && p.z < 0 && p.z > -130) p.seen = 2.5; // only the high beams pick it out
    if (Math.abs(p.z) < p.len / 2 && Math.abs(s.x - p.x) < 1.9) s.icy = true;
  }
  s.patches = s.patches.filter((p) => p.z < 30);
  if (s.icy && !was) say(events, 'BLACK ICE');
}

function vices(s, events, dt) {
  if (!s.modes.vices) { s.smoking = s.drunk = s.sipping = s.toking = s.high = s.fill = s.hotbox = s.exhale = 0; s.ring = false; return; }
  if (s.free) s.cigs = s.bottles = RULES.supply; // never runs out
  s.cigs ??= RULES.supply;
  s.bottles ??= RULES.supply;
  s.restock = (s.restock ?? RULES.restock) - dt;
  if (s.restock <= 0) {
    s.restock = RULES.restock;
    s.cigs = Math.min(RULES.supply, s.cigs + 1);
    s.bottles = Math.min(RULES.supply, s.bottles + 1);
  }
  const busy = s.smoking > 0 || s.sipping > 0 || s.toking > 0; // one hand, one thing at a time
  if (s.cart && s.toking > 0 && !s.blinker && !s.trick && s.hitAge < RULES.doubleTap && events.some((e) => e.type === 'joint')) { // double tap
    if (s.pen === 'bar') {
      const length = between(s, RULES.trickHit); // from the first tap
      s.toking = length - s.hitAge;
      s.ringAt = length - RULES.ringEarly;
      s.ring = true;
      s.trick = 'plain'; // a plain exhale unless you time it
      say(events, 'TRICK RIP \u00B7 TIME THE RING');
    } else {
      s.toking = RULES.blinker - s.hitAge; // twelve from the first tap
      s.blinker = true;
      say(events, 'BLINKER \u00B7 12 SECONDS');
    }
  }
  for (const e of events.filter((e) => ['smoke', 'drink', 'joint'].includes(e.type))) {
    if (busy) break;
    if (e.type === 'smoke' && s.cigs > 0) {
      s.cigs--;
      s.smoking = RULES.smokeTime;
      say(events, s.free ? 'CIGARETTE' : `CIGARETTE \u00B7 ${s.cigs} DRAGS LEFT`);
    } else if (e.type === 'drink' && s.bottles > 0 && (s.free || (s.drunk || 0) < RULES.drunkMax)) {
      s.bottles--;
      s.sipping = 3;
      s.drunk = Math.min(RULES.drunkMax, (s.drunk || 0) + 1);
      s.drunkLeft = RULES.drunkTime;
      say(events, `DRINK \u00B7 POINTS +${Math.round(RULES.drinkPay * s.drunk * 100)}%`);
    } else if (e.type === 'joint') {
      s.toking = s.cart ? between(s, RULES.cartHit) : RULES.jointTime;
      s.hitAge = 0;
      s.blinker = false;
      s.ring = false;
      s.trick = null;
      s.high = RULES.highTime;
      say(events, !s.cart ? 'JOINT' : s.pen === 'bar' ? 'GEEK BAR HIT' : 'CART HIT');
    } else continue;
    break;
  }
  // one tap decides it, once the ring has started to close
  if (s.ring && s.hitAge >= s.ringAt - RULES.ringLead && events.some((e) => e.type === 'joint')) {
    const hit = Math.abs(s.hitAge - s.ringAt) <= RULES.ringSlack;
    s.trick = hit ? (s.rng() < 0.5 ? 'ghost' : 'rings') : 'plain';
    s.ring = false;
    say(events, !hit ? 'MISSED IT' : s.trick === 'ghost' ? 'PERFECT \u00B7 GHOST' : 'PERFECT \u00B7 O\'S');
  }
  if (s.smoking > 0) {
    s.health = Math.min(1, s.health + (RULES.smokeHeal * Math.min(dt, s.smoking)) / RULES.smokeTime);
    s.smoking -= dt;
  }
  s.sipping = (s.sipping || 0) - dt;
  const toking = s.toking > 0;
  s.toking = (s.toking || 0) - dt;
  if (s.toking <= 0) s.ring = false;
  s.hitAge = (s.hitAge || 0) + dt;
  // every second of a hit stays in the car until it airs out
  s.fill = s.toking > 0 ? Math.min(RULES.boxMax, (s.fill || 0) + dt) : Math.max(0, (s.fill || 0) - RULES.boxAir * dt);
  s.exhale = toking && !(s.toking > 0) ? 2 : Math.max(0, (s.exhale || 0) - dt);
  s.hotbox = Math.max(0, Math.min(1, (s.fill - RULES.boxFree) / RULES.boxFull));
  if (s.hotbox > 0.1 && !s.boxed) { s.boxed = true; say(events, 'HOTBOXED'); }
  else if (!s.hotbox) s.boxed = false;
  s.high = (s.high || 0) - dt;
  if (s.drunk && (s.drunkLeft -= dt) <= 0) {
    s.drunk--;
    s.drunkLeft = RULES.drunkTime;
  }
}

// how far ahead to put the station, so that it never lands inside a tunnel (they repeat every 1500 m)
function stationAhead(s) {
  let length = 0;
  for (let i = 0; i < 30; i++) {
    length = between(s, [900, 1600]);
    if (s.tunnelAt === undefined) break;
    const past = (((s.tunnelAt + length + 75) % 1500) + 1500) % 1500; // tunnel mouth, measured from the bay's far end
    if (past >= 470) break;
  }
  return length;
}

// pick up at one gas station, drop off at another. s.fare.stage: pickup, boarding, leaving, drop
function dropoff(s, events, dt, bumped) {
  if (!s.modes.dropoff) { s.fare = null; if (!s.stop) return; }
  const scroll = s.scroll || 1; // the roadside streams past a little faster than the speedometer says
  if (s.stop) {
    s.stop.z += s.v * scroll * dt;
    if (s.stop.z > 340) s.stop = null;
  }
  const newStop = () => {
    const side = s.rng() < 0.5 ? -1 : 1, length = stationAhead(s);
    s.stop = { side, z: -length };
    return length;
  };
  if (!s.fare) {
    if (s.stop || !s.modes.dropoff) return;
    s.fareWait = (s.fareWait ?? 6) - dt;
    if (s.fareWait > 0) return;
    const length = newStop();
    s.fare = { stage: 'pickup', left: length, patience: 3, warned: false };
    say(events, `PASSENGER WAITING\nSTOP AT THE GAS STATION ON THE ${sideName(s.stop.side)}`);
    return;
  }
  const fare = s.fare, stop = s.stop;
  const end = () => {
    s.fare = null;
    s.fareWait = RULES.fareRest;
    if (s.stop && s.stop.z < -600) s.stop = null; // still out of sight, so it can just go
  };
  if (bumped && fare.stage !== 'pickup' && --fare.patience <= 0) {
    say(events, 'PASSENGER BAILED\nTOO MANY BUMPS \u00B7 TIME WASTED');
    return end();
  }
  if (fare.stage === 'alighting') { // parked again while they get out
    s.v = s.car.vf = s.car.vx = 0;
    fare.boarding -= dt;
    if (fare.boarding > 0) return;
    win(s, events, fare.length * RULES.farePay, 'DROPPED OFF');
    return end();
  }
  if (fare.stage === 'boarding') { // parked at the pumps: the clock on everything else keeps running
    s.v = s.car.vf = s.car.vx = 0;
    fare.boarding -= dt;
    if (fare.boarding > 0) return;
    fare.stage = 'leaving';
    s.cigs = s.bottles = RULES.supply; // and you stocked up while you waited
    say(events, 'PASSENGER IN\nPULL OUT');
    return;
  }
  if (fare.stage === 'leaving') {
    if (stop) return; // the next station appears once this one is well behind
    const length = newStop();
    Object.assign(fare, { stage: 'drop', length, left: length, warned: false, time: length / (RULES.farePace * scroll) + RULES.fareSpare });
    say(events, `DROP THEM OFF\nGAS STATION ON THE ${sideName(s.stop.side)} \u00B7 WORTH ${Math.round(length * RULES.farePay * payOf({ ...s, dark: false }))}`);
    return;
  }
  fare.left = stop ? Math.max(0, -stop.z) : 0;
  if (stop && !fare.warned && fare.left < 400) {
    fare.warned = true;
    say(events, `EXIT AHEAD ON THE ${sideName(stop.side)}\nSLOW TO ${Math.round(RULES.dropSpeed * 3.6)}`);
  }
  const there = stop && Math.abs(stop.z) < BAY.half && s.x * stop.side > WALL + 2.5 && s.v <= RULES.dropSpeed;
  const missed = !stop || stop.z > BAY.half;
  if (fare.stage === 'pickup') {
    if (there) {
      Object.assign(fare, { stage: 'boarding', boarding: RULES.boardTime });
      s.v = s.car.vf = s.car.vx = 0;
    } else if (missed) { say(events, 'YOU LEFT THEM THERE'); end(); }
    return;
  }
  fare.time -= dt;
  if (there) {
    Object.assign(fare, { stage: 'alighting', boarding: RULES.boardTime });
    s.v = s.car.vf = s.car.vx = 0;
    return;
  }
  if (missed) say(events, 'YOU MISSED THE EXIT\nTIME WASTED');
  else if (fare.time <= 0) say(events, 'PASSENGER BAILED\nTOO SLOW \u00B7 TIME WASTED');
  else return;
  end();
}

// called once a step, after the driving; reads what just happened from events
export function runGimmicks(s, events, dt, lanes) {
  if (!s.modes) return;
  const bumped = events.some((e) => e.type === 'bump'), hit = bumped || events.some((e) => e.type === 'scrape');
  const near = events.filter((e) => e.type === 'near').length;
  heat(s, events, dt, hit, near);
  chase(s, events, dt, bumped, near);
  squeeze(s, events, dt, lanes);
  ice(s, events, dt, events.some((e) => e.type === 'flash'), lanes);
  dropoff(s, events, dt, bumped);
  vices(s, events, dt);
}

// the lines shown under the score
export function status(s) {
  const lines = [];
  if (s.cop) lines.push(`POLICE ${Math.ceil(s.cop.gap)} M BEHIND`);
  if (s.squeeze) lines.push(`SQUEEZE SHUTS IN ${Math.max(0, Math.ceil(RULES.squeezeTime * 0.85 - s.squeeze.t))}s`);
  const fare = s.fare, hearts = fare && '\u2665'.repeat(Math.max(0, fare.patience));
  if (fare?.stage === 'boarding') lines.push(`PASSENGER GETTING IN \u00B7 ${Math.ceil(fare.boarding)}s`);
  else if (fare?.stage === 'alighting') lines.push(`PASSENGER GETTING OUT \u00B7 ${Math.ceil(fare.boarding)}s`);
  else if (fare?.stage === 'leaving') lines.push(`PASSENGER IN \u00B7 PULL OUT \u00B7 ${hearts}`);
  else if (fare && s.stop) {
    const drop = fare.stage === 'drop';
    lines.push(`${drop ? 'DROP' : 'PICK UP'} ${sideName(s.stop.side)} \u00B7 ${Math.round(fare.left / 10) * 10} M${drop ? ` \u00B7 ${Math.ceil(fare.time)}s \u00B7 ${hearts}` : ''}`);
    if (fare.left < 400) lines.push(s.v > RULES.dropSpeed ? `SLOW TO ${Math.round(RULES.dropSpeed * 3.6)}` : `PULL IN ${sideName(s.stop.side)}`);
  }
  if (s.dark) lines.push(`BLACKOUT \u00D7${RULES.darkPay}`);
  if (s.heat) lines.push(`HEAT ${'\u25A0'.repeat(s.heat)}${'\u25A1'.repeat(RULES.heatMax - s.heat)} +${Math.round(RULES.heatStep * s.heat * 100)}%`);
  if (s.smoking > 0) lines.push('SMOKING \u00B7 HEALTH COMING BACK');
  if (s.drunk) lines.push(`DRUNK ${'\u25CF'.repeat(s.drunk)} +${Math.round(RULES.drinkPay * s.drunk * 100)}%`);
  return lines.join('\n');
}
