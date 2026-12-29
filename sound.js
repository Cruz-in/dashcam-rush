// All the sound, made on the spot (no audio files), heard through a cheap dashcam microphone.

const VOLUME = 2.6; // overall loudness
const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const curve = (drive) => Float32Array.from({ length: 512 }, (_, i) => Math.tanh((i / 255.5 - 1) * drive) / Math.tanh(drive));

// Four tires, each singing its own slightly different note. Each note wanders, flutters as the rubber
// catches and lets go, and breaks up into rough patches, over the hiss of tread scrubbing tarmac.
function squealLoop(rate, seconds = 3) {
  const n = Math.floor(rate * seconds), fade = Math.floor(rate * 0.2), raw = new Float32Array(n + fade);
  const wander = (hz) => { // a slow random line between -1 and 1
    let from = 0, to = 0, at = 0;
    const step = hz / rate;
    return () => {
      if ((at += step) >= 1) { at -= 1; from = to; to = rand(-1, 1); }
      return from + (to - from) * at * at * (3 - 2 * at);
    };
  };
  for (const [base, level] of [[830, 1], [868, 0.7], [1015, 0.45], [742, 0.35]]) {
    const drift = wander(3), jitter = wander(55), swell = wander(7), catching = wander(38);
    let phase = Math.random();
    for (let i = 0; i < raw.length; i++) {
      phase += (base * (1 + 0.05 * drift() + 0.012 * jitter())) / rate;
      const w = phase * 2 * Math.PI;
      const tone = Math.sin(w) + 0.55 * Math.sin(2 * w + 1) + 0.28 * Math.sin(3 * w + 2) + 0.12 * Math.sin(5 * w);
      raw[i] += tone * level * Math.max(0, 0.75 + 0.5 * swell()) * (0.7 + 0.45 * catching());
    }
  }
  let smooth = 0, low = 0;
  for (let i = 0; i < raw.length; i++) { // tread scrub: noise between about 500 Hz and 4 kHz
    const white = Math.random() * 2 - 1;
    smooth += 0.4 * (white - smooth);
    low += 0.07 * (smooth - low);
    raw[i] = Math.tanh(raw[i] * 0.55 + (smooth - low) * 1.6);
  }
  const loop = raw.slice(0, n); // the tail is folded into the head, so it goes round without a click
  for (let i = 0; i < fade; i++) loop[i] = raw[i] * (i / fade) + raw[n + i] * (1 - i / fade);
  return loop;
}

export function createSound(given) {
  let ctx, noise, out, tape, mic, dry, outside, echo, layer, muted = false, silenced = false;
  let chirpEnd = 0, chirpNext = 0, diedAt = 0, was = { wipe: 0 }, scraping = 0, hornAt = 0, rainAt = 0, rushAt = 0, rattleAt = 0, rumbleAt = 0, passed = new WeakMap();

  const make = (type, settings = {}) => {
    const node = ctx[`create${type}`]();
    for (const [key, value] of Object.entries(settings)) {
      if (node[key] instanceof AudioParam) node[key].value = value; else node[key] = value;
    }
    return node;
  };
  const chain = (...nodes) => { nodes.reduce((a, b) => (a.connect(b), b)); return nodes[0]; };
  const gain = (value = 0) => make('Gain', { gain: value });
  const filter = (type, frequency, Q = 0.7) => make('BiquadFilter', { type, frequency, Q });
  const hiss = () => { const s = make('BufferSource', { buffer: noise, loop: true }); s.start(0, Math.random()); return s; };
  const tone = (type, frequency = 100) => { const o = make('Oscillator', { type, frequency }); o.start(); return o; };
  const to = (param, value, glide = 0.05) => param.setTargetAtTime(value, ctx.currentTime, glide);

  function start() {
    if (ctx) return ctx.resume?.();
    ctx = given || new AudioContext();
    noise = ctx.createBuffer(1, ctx.sampleRate * 7, ctx.sampleRate);
    noise.getChannelData(0).forEach((_, i, d) => { d[i] = Math.random() * 2 - 1; });

    // everything -> mic -> a 2000s handheld camcorder: a tiny muffled microphone, automatic gain that
    // pumps, coarse digital crunch, a tape that wobbles -> speaker
    out = gain(muted || silenced ? 0 : VOLUME);
    mic = gain(0.3);
    const steps = make('WaveShaper', { curve: Float32Array.from({ length: 4096 }, (_, i) => Math.round((i / 2047.5 - 1) * 64) / 64) });
    tape = make('Delay', { delayTime: 0.006 });
    chain(mic, filter('highpass', 85), filter('lowpass', 1200), filter('lowpass', 2200),
      make('BiquadFilter', { type: 'peaking', frequency: 750, Q: 0.9, gain: 3 }), // boxy little mic
      make('WaveShaper', { curve: curve(1.6) }), gain(0.34),
      make('DynamicsCompressor', { threshold: -20, ratio: 12, attack: 0.008, release: 0.35 }),
      gain(2), steps, gain(0.5), filter('lowpass', 1400), filter('lowpass', 1800), tape, out, ctx.destination); // muffled last, over the crunch too
    // wow and flutter: the pitch never quite holds
    for (const [rate, depth] of [[0.9, 0.0007], [8.5, 0.00006]]) chain(tone('sine', rate), gain(depth), tape.delayTime);
    // tape hiss and the whine of the recorder's own motor
    chain(hiss(), filter('highpass', 1400), gain(0.022), steps);
    chain(tone('triangle', 2350), gain(0.003), steps);
    dry = gain(1);
    dry.connect(mic);
    // you are sitting inside: everything out there comes through glass and steel
    outside = gain(1.6);
    chain(outside, filter('lowpass', 750), filter('lowpass', 1400), dry);
    // the echo of concrete overhead: a second and a half of dying noise
    const tail = ctx.createBuffer(2, ctx.sampleRate * 1.5, ctx.sampleRate);
    for (let c = 0; c < 2; c++) tail.getChannelData(c).forEach((_, i, d) => { d[i] = (Math.random() * 2 - 1) * (1 - i / d.length) ** 3; });
    echo = gain(0.03);
    chain(dry, make('Convolver', { buffer: tail }), echo, mic);

    // engine: a V8 built from four pulses, roughed up and then filtered; it holds steady
    const pulses = [['sawtooth', 1, 0.4], ['sawtooth', 0.5, 0.48], ['square', 0.25, 0.3], ['sawtooth', 2, 0.14]].map(([type, ratio, level]) => {
      const osc = tone(type), g = gain(level);
      osc.connect(g);
      return { osc, g, ratio };
    });
    const drive = make('WaveShaper', { curve: curve(2.6) }), muffler = filter('lowpass', 1500, 1.4), engine = gain();
    for (const p of pulses) p.g.connect(drive);
    chain(drive, muffler, make('BiquadFilter', { type: 'lowshelf', frequency: 160, gain: 7 }), engine, dry);
        const intake = filter('bandpass', 600, 1.4), intakeGain = gain();
    chain(hiss(), intake, intakeGain, dry);

    // air, tires, weather
    const windTone = filter('lowpass', 900), windGain = gain();
    chain(hiss(), filter('highpass', 120), windTone, windGain, outside);
    const road = gain(), slush = gain();
    chain(hiss(), filter('lowpass', 380), road, outside);
    chain(hiss(), filter('highpass', 900), slush, outside);

    // tires letting go. Joined on after the engine's muffle, with its own gentler one, so it stays audible
    const screech = gain();
    const rubber = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate);
    rubber.getChannelData(0).set(squealLoop(ctx.sampleRate));
    const squeal = make('BufferSource', { buffer: rubber, loop: true });
    squeal.start();
    chain(squeal, filter('highpass', 300), filter('lowpass', 1100), filter('lowpass', 1500), screech, tape);
    const grind = gain();
    chain(hiss(), filter('bandpass', 2400, 2.5), gain(2.4), grind, outside);
    // boost: turbo whistle
    // the wrecked recorder: nothing but static
    const snow = gain();
    chain(hiss(), filter('highpass', 300), snow, mic);
    const turbo = tone('sine', 1200), turboGain = gain();
    chain(turbo, turboGain, dry);

    layer = { snow, pulses, muffler, engine, intake, intakeGain, windTone, windGain, road, slush, screech, squeal, grind, turbo, turboGain };
  }

  // ---- one-off sounds ----
  const pan = (where, into = dry) => { const p = make('StereoPanner', { pan: clamp(where, -1, 1) }); p.connect(into); return p; };
  function envelope(level, attack, seconds, at, into) {
    const g = gain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, level), at + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, at + seconds);
    g.connect(into);
    return g;
  }
  function sweep(type, from, end, seconds, level, { at = 0, attack = 0.005, into = dry } = {}) {
    const t = ctx.currentTime + at, o = make('Oscillator', { type });
    o.frequency.setValueAtTime(from, t);
    o.frequency.exponentialRampToValueAtTime(end, t + seconds);
    o.connect(envelope(level, attack, seconds, t, into));
    o.start(t); o.stop(t + seconds + 0.02);
  }
  function burst(kind, from, end, seconds, level, { at = 0, attack = 0.003, Q = 1, into = dry } = {}) {
    const t = ctx.currentTime + at, s = make('BufferSource', { buffer: noise }), f = filter(kind, from, Q);
    f.frequency.setValueAtTime(from, t);
    f.frequency.exponentialRampToValueAtTime(end, t + seconds);
    chain(s, f, envelope(level, attack, seconds, t, into));
    s.start(t, Math.random() * 1.2); s.stop(t + seconds + 0.02);
  }
  const ready = () => ctx && !muted && !silenced;
  const level = () => { if (out) out.gain.value = muted || silenced ? 0 : VOLUME; };

  function crash(damage, side = 0) {
    const into = pan(side * 0.5), big = clamp(damage * 5, 0.5, 2.4);
    sweep('sine', 130, 32, 0.35, 0.5 * big, { into });                       // body thud
    burst('lowpass', 900, 120, 0.3, 0.6 * big, { into });
    for (const f of [640, 1350, 2400, 3900]) burst('bandpass', f * rand(0.85, 1.15), f * 0.8, rand(0.12, 0.4) * big, 0.9 * big, { at: rand(0, 0.05), Q: 14, into }); // ringing sheet metal
    if (damage > 0.14) for (let i = 0; i < 14; i++) sweep('sine', rand(3000, 7500), rand(2500, 6000), rand(0.04, 0.14), rand(0.02, 0.07), { at: rand(0.02, 0.45), into }); // glass
  }
  function horn(low, side) {
    if (ctx.currentTime < hornAt) return;
    hornAt = ctx.currentTime + 3;
    const into = pan(side, outside), length = rand(0.45, 1), bend = rand(0.9, 0.95);
    const muffle = filter('lowpass', low ? 1100 : 2400);
    muffle.connect(into);
    for (const f of low ? [155, 196] : [405, 510]) sweep('sawtooth', f, f * bend, length, 0.09, { at: 0.12, attack: 0.02, into: muffle });
  }

  // something big going by: a short hard rush with a low punch under it, sweeping to one side
  function rush(side, level, heavy) {
    const into = pan(side, outside);
    into.pan.setTargetAtTime(clamp(side * 2, -1, 1), ctx.currentTime, 0.1);
    burst('lowpass', heavy ? 900 : 1600, 90, heavy ? 0.6 : 0.34, level * 0.55, { attack: 0.04, into });
    sweep('sine', heavy ? 95 : 130, 38, heavy ? 0.5 : 0.28, level * 0.22, { attack: 0.03, into });
  }

  return {
    start,
    // an overhead sign or bridge
    whoosh(side, level) { if (ready()) rush(side, clamp(level, 0, 1.2), true); },
    // tires over an expansion joint: two thuds, the rear one a wheelbase later
    joint(gap, level) {
      if (!ready()) return;
      for (const at of [0, gap]) {
        sweep('sine', 85, 45, 0.11, 0.2 * level, { at });
        burst('lowpass', 700, 200, 0.06, 0.2 * level, { at });
      }
    },
    get ctx() { return ctx; },
    get out() { return out; },
    mute() { muted = !muted; level(); },
    silence(on) { silenced = on; level(); }, // the site's mute, which M cannot undo
    hide(hidden) { if (ctx && !given) hidden ? ctx.suspend() : ctx.resume(); },

    // called every frame
    update(game, { running, speed, throttle, boosting, covered, echoing, weather, stalled, braking, wipe = 0 }) {
      if (!ctx) return;
      const L = layer, car = game.car, on = running ? 1 : 0, fast = Math.min(1, speed / 75);
      const rpm = car.rpm, f = rpm / 48; // low and heavy
      if (running || !game.crashed) diedAt = 0;
      else diedAt ||= ctx.currentTime;
      // static comes up after the bang, spits for a moment, then settles to something bearable
      const dead = diedAt ? ctx.currentTime - diedAt : 0;
      to(L.snow.gain, dead > 0.25 ? (dead < 3 ? 0.55 : 0.2) * rand(0.6, 1.2) : 0, 0.02);
      mic.gain.value = stalled ? 0.09 : 0.3; // turned down early, so the loud things have room

      for (const p of L.pulses) to(p.osc.frequency, f * p.ratio, 0.025);
      to(L.muffler.frequency, 1100 + rpm * 0.4 + throttle * 2600); // open exhaust
      const limiter = rpm > 7900 && throttle > 0.5 ? (Math.floor(ctx.currentTime * 28) % 2 ? 0.45 : 1) : 1;
      to(L.engine.gain, on * (car.shift ? 0.045 : 0.135 + throttle * 0.07) * limiter, 0.02);
      to(L.intake.frequency, 300 + f * 4);
      to(L.intakeGain.gain, on * throttle * 0.012 * rpm / 8000);

      to(L.windTone.frequency, 500 + speed * 34, 0.2);
      to(L.windGain.gain, on * fast ** 2 * 0.42 * (covered ? 0.7 : 1), 0.2);
      to(L.road.gain, on * Math.min(1, speed / 55) * 0.3, 0.1);
      to(L.slush.gain, on * fast * (weather === 'rain' ? 0.11 : weather === 'snow' ? 0.035 : 0.012), 0.15);
      to(echo.gain, covered ? 0.55 : echoing ? 0.35 : 0.03, 0.12);

      // tires complain when slid on the handbrake, thrown hard into a turn, or stood on the brakes
      const sliding = car.spin ? clamp((car.slip - 0.1) * 2.2, 0, 1) * Math.min(1, speed / 12) : 0;
      const cornering = clamp((Math.abs(car.vx) - 4.5) / 3, 0, 1) * clamp((speed - 22) / 15, 0, 1);
      const stopping = braking ? clamp((speed - 14) / 20, 0, 1) * (car.brake ?? 1) : 0;
      // stamp on the gas in a low gear and the rears chirp for a moment
      if (running && throttle >= 0.15 && was.throttle < 0.15 && car.gear <= 2 && ctx.currentTime > chirpNext) {
        chirpEnd = ctx.currentTime + 0.7;
        chirpNext = ctx.currentTime + 1.2;
      }
      const chirp = clamp((chirpEnd - ctx.currentTime) / 0.45, 0, 1) * (car.gear === 2 ? 0.6 : 0.9);
      const howl = running ? Math.max(sliding, cornering * 0.85, stopping * 0.8, chirp) : 0;
      to(L.screech.gain, howl * 0.16, howl > 0 ? 0.22 : 0.3); // swells up and dies away
      // the note climbs as the tire works harder
      to(L.squeal.playbackRate, 0.85 + howl * 0.18 + speed * 0.0012, 0.12);
      scraping = Math.max(0, scraping - 0.08);
      to(L.grind.gain, on * scraping * 0.2 * Math.min(1, speed / 30), 0.03);
      to(L.turbo.frequency, boosting ? 2100 + speed * 22 : 900, 0.35);
      to(L.turboGain.gain, on * (boosting ? 0.028 : 0), boosting ? 0.25 : 0.05);

      if (ready() && running) {
        if (car.shift && !was.shift) { // the gearbox bangs home
          sweep('sine', 150, 55, 0.09, 0.14);
          burst('bandpass', 1800, 700, 0.07, 0.25, { Q: 2 });
        }
        if (was.throttle >= 0.5 && throttle < 0.5 && rpm > 4200) { // lift off: the exhaust pops
          for (let i = 0; i < 7; i++) burst('lowpass', rand(700, 1800), 180, rand(0.03, 0.08), rand(0.18, 0.5), { at: 0.08 + i * rand(0.04, 0.09) });
        }
        if (was.boosting && !boosting) burst('highpass', 3200, 900, 0.32, 0.16, { attack: 0.02 }); // blow-off
        if (boosting && !was.boosting) burst('bandpass', 300, 2600, 0.6, 0.3, { attack: 0.25 });
        if (braking && !was.braking && speed > 15) for (const at of [0, 0.05]) burst('bandpass', 2900, 2500, 0.05, 0.09, { at, Q: 6 }); // pads biting
        if (car.spin && !was.spin) for (let i = 0; i < 5; i++) burst('highpass', 2600, 2000, 0.02, 0.22, { at: i * 0.028 }); // handbrake ratchet
        if (weather === 'rain' && !covered && ctx.currentTime > rainAt) { // drops drumming on the glass
          rainAt = ctx.currentTime + rand(0.02, 0.07);
          burst('bandpass', rand(1800, 4500), 1500, 0.02, rand(0.05, 0.16), { Q: 3, into: pan(rand(-0.8, 0.8)) });
        }
        // wipers: rubber dragging over wet glass, and a soft knock where they turn round
        const out = wipe > 0 && was.wipe === 0, turns = wipe >= 0.5 && was.wipe > 0 && was.wipe < 0.5, parks = wipe === 0 && was.wipe > 0;
        if (out || turns) burst('bandpass', out ? 700 : 1500, out ? 1500 : 700, 0.5, weather === 'rain' ? 0.3 : 0.22, { attack: 0.18, Q: 2.5 });
        if (turns || parks) {
          sweep('sine', 120, 65, 0.09, 0.09);
          burst('lowpass', 900, 300, 0.05, 0.12);
        }

        // loose trim buzzing: little plastic ticks, more of them the faster you go
        if (speed > 25 && ctx.currentTime > rattleAt) {
          rattleAt = ctx.currentTime + rand(0.05, 0.5) * (75 / speed);
          for (let i = 0; i < 1 + Math.random() * 3; i++) burst('bandpass', rand(2200, 3800), 1800, 0.018, rand(0.03, 0.09) * fast, { at: i * rand(0.015, 0.035), Q: 7, into: pan(rand(-0.6, 0.6)) });
        }
        // tires on the rumble strip
        if (game.onShoulder && speed > 6 && ctx.currentTime > rumbleAt) {
          rumbleAt = ctx.currentTime + clamp(1.6 / speed, 0.035, 0.16);
          sweep('square', 95, 60, 0.035, 0.11);
          burst('lowpass', 600, 200, 0.03, 0.16);
        }
        // traffic rushing past your windows
        for (const c of game.cars) {
          if (!c.type) continue;
          const before = passed.get(c), dx = c.x - game.x;
          passed.set(c, c.z);
          if (before === undefined || before >= -2 || c.z < -2 || c.z - before > 12 || Math.abs(dx) > 4.2 || ctx.currentTime < rushAt) continue;
          rushAt = ctx.currentTime + rand(1.2, 2.5);
          const near = (1 - Math.abs(dx) / 6) * fast, truck = c.type === 'truck';
          rush(dx / 3, near * (truck ? 1.5 : 1), truck);
        }
      }
      was = { shift: car.shift, throttle, boosting, braking, spin: car.spin, wipe };
    },

    event(e) {
      if (e.type === 'scrape' || e.type === 'rub') scraping = 1;
      if (!ready()) return;
      if (e.type === 'flash') sweep('square', 1900, 1500, 0.04, 0.05); // the stalk clicking
      if (e.type === 'brakecheck') horn(true, 0);
      if (e.type === 'siren') { // one wail up and down, louder the closer they are
        const loud = 0.02 + 0.07 * Math.max(0, e.level);
        sweep('square', 620, 1250, 0.32, loud, { attack: 0.05 });
        sweep('square', 1250, 620, 0.32, loud, { at: 0.32, attack: 0.05 });
      }
      if (e.type === 'near') {
        sweep('triangle', 760, 1180, 0.12, 0.07);
        if (Math.random() < 0.3) horn(false, e.side);
      }
      if (e.type === 'bump') {
        crash(e.damage);
        if (e.damage > 0.05 && Math.random() < 0.6) horn(Math.random() < 0.3, rand(-0.6, 0.6));
      }
    },
    wreck() {
      if (!ready()) return;
      crash(0.6);
      burst('lowpass', 2500, 60, 1.6, 0.8);
      sweep('sine', 70, 24, 1.4, 0.5);
    },
    // the recorder locking a clip
    beep() {
      if (!ready()) return;
      for (const at of [0, 0.16]) sweep('sine', 1200, 1200, 0.08, 0.05, { at, into: mic });
    },
    // the recorder's speaker breaking up: chopped bursts of static
    crackle(seconds) {
      if (!ready()) return;
      for (let at = 0; at < seconds; at += 0.07) burst('highpass', 500, 500, rand(0.02, 0.055), rand(0.3, 0.9), { at, into: mic });
    },
  };
}
