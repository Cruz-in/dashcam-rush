import assert from 'node:assert';
import { learner, readWheel } from './wheel.js';
import { createCar, drive, GEARS } from './physics.js';

const pad = (axes, on = []) => ({ axes, buttons: Array.from({ length: 24 }, (_, i) => ({ pressed: on.includes(i) })) });

// a pedal that reports 0 until first touched, then rests at 1 and bottoms out at -1
let learn = learner('pedal');
assert.equal(learn(pad([0, 0]), 0), null);
assert.equal(learn(pad([0, -1]), 100), null);
assert.equal(learn(pad([0, 1]), 200), null);
const gas = learn(pad([0, 1]), 700);
assert.deepEqual(gas, { axis: 1, rest: 1, full: -1 });
learn = learner('turn');
learn(pad([0, 1]), 0); learn(pad([0.3, 1]), 100);
const steer = learn(pad([0, 1]), 200);
assert.deepEqual(steer, { axis: 0, sign: 1 });
learn = learner('button');
learn(pad([0], [3]), 0); // already held: ignored
assert.equal(learn(pad([0], [3, 5]), 10), null);
assert.deepEqual(learn(pad([0]), 20), { button: 5 });

const map = { steer, gas, g3: { button: 14 } };
const r = readWheel(pad([0.1, 0], [14]), map);
assert(Math.abs(r.steer - 0.3) < 1e-9 && r.gas === 0.5 && r.brake === 0 && r.gear === 3 && r.hasStick);

const run = (input, seconds, speed = 20) => { const c = createCar(speed); for (let i = 0; i < seconds * 240; i++) drive(c, input, 1 / 240, 72, 15); return c; };
assert(run({ gas: true, gear: 1 }, 20).vf <= GEARS[0] + 0.2, 'first gear tops out');
assert(run({ gas: true, gear: 0 }, 3).vf < 20, 'neutral does not drive');
assert(run({ gas: true, gear: 1 }, 1, 60).vf < 55, 'a low gear at speed brakes the car');
assert(run({ gas: 0.5 }, 5).vf < run({ gas: true }, 5).vf, 'half pedal is slower');
assert(run({ wheel: true, steer: 1 }, 0.3).hands > 0.95, 'the wheel is direct');
assert(run({ brake: 0.1 }, 1, 70).vf <= run({}, 1, 70).vf, 'a light brake is never weaker than lifting off');
assert(run({ gas: 0.1 }, 1, 8).vf >= run({}, 1, 8).vf - 0.01, 'a light press is never weaker than none below cruise');
console.log('wheel ok');
