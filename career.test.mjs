import assert from 'node:assert';
import { loadCareer, settle, mission, newRun, multiplier, BONUS, PAINTS } from './career.js';

const c = loadCareer(null), run = newRun();
assert.deepEqual(settle(c, run), []);
run.near = 5;
assert.equal(settle(c, run).length, 1);
assert.deepEqual([c.stars, c.active, c.next], [1, [3, 1, 2], 4]);
assert.deepEqual(loadCareer(JSON.stringify(c)), c);
assert.equal(loadCareer('{"paint":3}').stars, 0);
assert.equal(loadCareer(JSON.stringify({ ...c, paint: 4 })).paint, 0); // a locked paint is not honoured
for (let i = 0; i < 200; i++) assert(mission(i, run).need > 0);
assert(PAINTS.every(([, , stars], i) => !i || stars > PAINTS[i - 1][2]));
assert.equal(multiplier({}), 1);
assert.equal(multiplier(Object.fromEntries(Object.keys(BONUS).map((k) => [k, true]))), 3.5);
assert.equal(multiplier({ blur: 0.5, bitrate: true }), 1.53);
console.log('career ok');
