// A steering wheel, pedals and a shifter, read through the browser's gamepad support.
// Browsers number the G920's controls differently from each other, so instead of guessing,
// a short setup learns which is which.

// [what it sets, what to ask for, kind]
export const STEPS = [
  ['steer', 'Turn the wheel a quarter turn to the RIGHT, then centre it', 'turn'],
  ['gas', 'Press the GAS all the way, then let go', 'pedal'],
  ['brake', 'Press the BRAKE all the way, then let go', 'pedal'],
  ['handbrake', 'Press the button you want for the HANDBRAKE', 'button'],
  ['boost', 'Press the button for BOOST', 'button'],
  ['pause', 'Press the button for PAUSE', 'button'],
  ['flash', 'Press the button to FLASH your high beams', 'button'],
  ['up', 'Pull the SHIFT UP paddle', 'button'],
  ['down', 'Pull the SHIFT DOWN paddle', 'button'],
  ...[1, 2, 3, 4, 5, 6].map((n) => [`g${n}`, `Put the shift stick in gear ${n}, then back to neutral`, 'button']),
];

// call with each new reading of the pad; returns the learned control once it has been let go again
export function learner(kind) {
  let base, found, rest, since;
  return (pad, now) => {
    const axes = [...pad.axes], buttons = pad.buttons.map((b) => b.pressed);
    base ??= { axes, buttons };
    if (kind === 'button') {
      if (!found) {
        const i = buttons.findIndex((down, n) => down && !base.buttons[n]);
        if (i >= 0) found = { button: i };
        base.buttons = base.buttons.map((down, n) => down && buttons[n]);
        return null;
      }
      return buttons[found.button] ? null : found;
    }
    const need = kind === 'turn' ? 0.12 : 0.5;
    if (!found) {
      // (a hat switch reports numbers outside -1..1 and is not a pedal)
      const i = axes.findIndex((v, n) => Math.abs(v) <= 1.05 && Math.abs(v - base.axes[n]) > need);
      if (i >= 0) found = { axis: i, full: axes[i] };
      return null;
    }
    const v = axes[found.axis];
    if (kind === 'turn') {
      if (Math.abs(v) > Math.abs(found.full)) found.full = v;
      return Math.abs(v) < 0.06 ? { axis: found.axis, sign: Math.sign(found.full) } : null;
    }
    if (Math.abs(v - base.axes[found.axis]) > Math.abs(found.full - base.axes[found.axis])) found.full = v;
    // a pedal may not report its true rest until it has moved once, so rest is read on the way back
    if (Math.abs(v - found.full) < 0.5) { since = null; return null; }
    if (since == null || Math.abs(v - rest) > 0.02) { rest = v; since = now; return null; }
    return now - since > 400 ? { axis: found.axis, rest, full: found.full } : null;
  };
}

// what the player is doing right now, going by the learned map
export function readWheel(pad, map, sensitivity = 3) {
  const down = (key) => !!(map[key] && pad.buttons[map[key].button]?.pressed);
  const pedal = (key) => {
    const c = map[key];
    if (!c) return 0;
    const amount = Math.max(0, Math.min(1, (pad.axes[c.axis] - c.rest) / (c.full - c.rest)));
    return amount < 0.04 ? 0 : amount;
  };
  const turn = map.steer ? pad.axes[map.steer.axis] * map.steer.sign * sensitivity : 0;
  return {
    steer: Math.abs(turn) < 0.02 ? 0 : Math.max(-1, Math.min(1, turn)),
    gas: pedal('gas'), brake: pedal('brake'),
    handbrake: down('handbrake'), boost: down('boost'), pause: down('pause'), flash: down('flash'), up: down('up'), down: down('down'),
    gear: [1, 2, 3, 4, 5, 6].find((n) => down(`g${n}`)) || 0,
    hasStick: [1, 2, 3, 4, 5, 6].some((n) => map[`g${n}`]),
  };
}
