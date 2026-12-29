// What keeps you coming back: three missions at a time, a star for each, and stars unlock hood paint.

export const PAINTS = [ // [name, color, stars needed]
  ['Rust', 0x7a2c00, 0], ['Blue', 0x0c2a6b, 2], ['Silver', 0x8d929c, 5], ['Black', 0x08090c, 9], ['Green', 0x0b4a38, 14], ['Purple', 0x3d1763, 20],
];

// each kind comes round again, harder; all are done within a single run
const KINDS = [
  { stat: 'near', need: (t) => 5 + 5 * t, text: (n) => `${n} close passes in one run` },
  { stat: 'km', need: (t) => 1 + t, text: (n) => `Drive ${n} km in one run` },
  { stat: 'combo', need: (t) => Math.min(12, 3 + t), text: (n) => `Chain a x${n} combo` },
  { stat: 'kmh', need: (t) => Math.min(250, 160 + 20 * t), text: (n) => `Reach ${n} km/h` },
  { stat: 'score', need: (t) => 1500 * (t + 1) * (t + 1), text: (n) => `Score ${n} in one run` },
];

export function mission(index, run) {
  const kind = KINDS[index % KINDS.length], need = kind.need(Math.floor(index / KINDS.length));
  return { text: kind.text(need), need, have: Math.min(need, Math.floor(run[kind.stat] || 0)) };
}

// the harder an effect makes it to see the road, the more it adds to every point while it is on
export const BONUS = {
  bitrate: 0.4, stutter: 0.35, tear: 0.3, blur: 0.25, shake: 0.25, glass: 0.2, rush: 0.2,
  lens: 0.15, falling: 0.15, glare: 0.1, wide: 0.1, glow: 0.05, static: 0,
};
// settings run from 0 (or false) to 1 (or true); a slider half way up pays half
export const multiplier = (fx) => Math.round((1 + Object.entries(BONUS).reduce((sum, [key, worth]) => sum + worth * Number(fx[key] || 0), 0)) * 100) / 100;

export const newRun = () => ({ near: 0, km: 0, combo: 0, kmh: 0, score: 0 });

export function loadCareer(saved) {
  const fresh = { active: [0, 1, 2], next: 3, stars: 0, paint: 0 };
  try {
    const c = JSON.parse(saved);
    const whole = (n) => Number.isInteger(n) && n >= 0;
    if (c && Array.isArray(c.active) && c.active.length === 3 && c.active.every(whole) && whole(c.next) && whole(c.stars) && PAINTS[c.paint]?.[2] <= c.stars) return c;
  } catch { /* garbled: start over */ }
  return fresh;
}

// finished missions are swapped for new ones; returns what was just completed
export function settle(career, run) {
  const done = [];
  // a replacement the run already meets counts too, so it all lands in one announcement
  career.active.forEach((_, slot) => {
    for (let m; (m = mission(career.active[slot], run)).have >= m.need; career.active[slot] = career.next++) {
      done.push(m.text);
      career.stars++;
    }
  });
  return done;
}
