// The driver's seat, for the first-person view: a painted cabin held in front of the camera, with a wheel
// and hands that turn, gauges that move and mirrors that really look back.
// x, y are in half-screen-heights from the middle of the picture, like glass.js.
import * as THREE from 'three';

const DEPTH = 0.3, PPU = 480; // canvas pixels per half-screen-height
const WHEEL = { x: -0.36, y: -0.96, r: 0.6, squash: 0.86 };
// speed, revs and boost: where each dial sits, its size, and what a full sweep means
const DIALS = [
  { x: -0.55, y: -0.6, r: 0.15, max: 320, step: 40, label: 'km/h', key: 'speed' },
  { x: -0.18, y: -0.6, r: 0.15, max: 8, step: 1, label: 'x1000', key: 'rpm' },
  { x: 0.42, y: -0.53, r: 0.13, max: 1, step: 0.25, label: 'BOOST', key: 'boost' },
];
const angle = (share) => Math.PI * (1.25 - 1.5 * Math.max(0, Math.min(1, share)));

// a canvas covering w by h screen units around (cx, cy), drawn on in screen units
function painting(w, h, cx, cy, draw) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(w * PPU);
  canvas.height = Math.round(h * PPU);
  const g = canvas.getContext('2d');
  g.setTransform(PPU, 0, 0, -PPU, canvas.width / 2 - cx * PPU, canvas.height / 2 + cy * PPU);
  draw(g);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  return map;
}
const path = (g, points) => {
  g.beginPath();
  points.forEach(([x, y, x2, y2], i) => (i === 0 ? g.moveTo(x, y) : x2 === undefined ? g.lineTo(x, y) : g.quadraticCurveTo(x, y, x2, y2)));
  g.closePath();
};
const fill = (g, points, style) => { path(g, points); g.fillStyle = style; g.fill(); };
const disc = (g, x, y, r, style) => { g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fillStyle = style; g.fill(); };
const line = (g, points, width, style) => {
  g.beginPath();
  points.forEach(([x, y, x2, y2], i) => (i === 0 ? g.moveTo(x, y) : x2 === undefined ? g.lineTo(x, y) : g.quadraticCurveTo(x, y, x2, y2)));
  g.lineWidth = width; g.strokeStyle = style; g.lineCap = 'round'; g.stroke();
};
const shade = (g, y0, y1, from, to) => { const s = g.createLinearGradient(0, y0, 0, y1); s.addColorStop(0, from); s.addColorStop(1, to); return s; };
// text the right way up on a canvas whose y points up
const write = (g, text, x, y, size, style, weight = 'bold') => {
  g.save(); g.translate(x, y); g.scale(size / 100, -size / 100);
  g.font = `${weight} 100px ui-monospace, Consolas, monospace`; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillStyle = style; g.fillText(text, 0, 0); g.restore();
};

const MIRRORS = [
  // the rear-view, hung to the right of the score; the driver's door mirror, seen through the side window
  { x: 0.57, y: 0.6, w: 0.66, h: 0.2, from: [0, 1.45, 0.4], to: [0.6, 1.2, 30], fov: 17 },
  { x: -1.09, y: -0.17, w: 0.4, h: 0.23, from: [-1.05, 1.1, -0.2], to: [-2.6, 0.7, 20], fov: 24 },
];
const rounded = (g, x, y, w, h, r) => { g.beginPath(); g.roundRect(x - w / 2, y - h / 2, w, h, r); };

function cabinArt(g) {
  const trim = '#11131b', edge = '#323850';
  // roof and visor
  fill(g, [[-1.7, 1.25], [1.7, 1.25], [1.7, 0.95], [0.6, 0.89, -0.5, 0.9], [-1.0, 0.91, -1.7, 0.84]], shade(g, 1.2, 0.86, '#07080c', trim));
  // the pillar you look past, between the windshield and your side window
  fill(g, [[-1.24, 0.95], [-0.99, 0.95], [-0.95, 0.4, -0.66, -0.36], [-0.9, -0.36], [-1.14, 0.35, -1.24, 0.95]], '#0c0e15');
  line(g, [[-0.99, 0.93], [-0.95, 0.4, -0.67, -0.34]], 0.018, edge);
  // far pillar
  fill(g, [[1.27, 0.95], [1.7, 0.95], [1.7, -0.4], [1.42, -0.36]], '#0c0e15');
  // side window frame and the door under it
  fill(g, [[-1.7, 1.0], [-1.5, 0.98], [-1.55, -0.3], [-1.7, -0.3]], '#0c0e15');
  fill(g, [[-1.7, -0.34], [-1.2, -0.4, -0.66, -0.36], [-0.8, -1.2], [-1.7, -1.2]], shade(g, -0.34, -1.2, '#171a28', '#07080d'));
  line(g, [[-1.7, -0.35], [-1.2, -0.41, -0.68, -0.37]], 0.022, edge);
  // dashboard
  fill(g, [[-0.92, -0.38], [-0.3, -0.31, 0.5, -0.38], [1.0, -0.42, 1.7, -0.36], [1.7, -1.2], [-0.92, -1.2]], shade(g, -0.32, -1.1, '#1c1f2c', '#08090e'));
  line(g, [[-0.9, -0.39], [-0.3, -0.32, 0.5, -0.39], [1.0, -0.43, 1.7, -0.37]], 0.016, '#444b66');
  line(g, [[-0.85, -0.44], [-0.3, -0.38, 0.5, -0.45]], 0.006, '#b3261e');
  // instrument hood behind the wheel
  fill(g, [[-0.82, -0.8], [-0.82, -0.34, -0.36, -0.38], [0.1, -0.34, 0.12, -0.8]], '#0b0c12');
  line(g, [[-0.82, -0.55], [-0.8, -0.36, -0.36, -0.39], [0.08, -0.36, 0.11, -0.55]], 0.014, edge);
  // dials
  for (const d of DIALS) {
    disc(g, d.x, d.y, d.r * 1.14, '#3b4157');
    disc(g, d.x, d.y, d.r * 1.04, '#05060a');
    disc(g, d.x, d.y, d.r * 0.96, shade(g, d.y + d.r, d.y - d.r, '#ffb62e', '#b86a08'));
    const count = Math.round(d.max / d.step);
    for (let i = 0; i <= count; i++) {
      const a = angle(i / count), c = Math.cos(a), s = Math.sin(a);
      line(g, [[d.x + c * d.r * 0.72, d.y + s * d.r * 0.72], [d.x + c * d.r * 0.9, d.y + s * d.r * 0.9]], 0.008, '#241400');
      if (d.key !== 'boost') write(g, String(i * d.step), d.x + c * d.r * 0.53, d.y + s * d.r * 0.53, d.r * 0.16, '#241400');
    }
    write(g, d.label, d.x, d.y - d.r * 0.45, d.r * 0.19, '#3a2200');
  }
  // centre stack: radio, vents, knobs
  fill(g, [[0.22, -0.66], [0.86, -0.66], [0.92, -1.2], [0.18, -1.2]], '#0d0f16');
  rounded(g, 0.54, -0.76, 0.5, 0.15, 0.02); g.fillStyle = '#05060a'; g.fill();
  rounded(g, 0.54, -0.76, 0.45, 0.11, 0.01); g.fillStyle = '#10261f'; g.fill();
  write(g, 'SNOW FM 98.7', 0.51, -0.74, 0.042, '#7dffb0');
  write(g, '\u266A late night drive', 0.51, -0.785, 0.028, '#4fae7c', 'normal');
  for (const x of [0.33, 0.54, 0.75]) { disc(g, x, -0.91, 0.052, '#2e3347'); disc(g, x, -0.91, 0.036, '#0a0b10'); line(g, [[x, -0.91], [x + 0.02, -0.882]], 0.008, '#e8ecff'); }
  for (const x of [0.92, 1.22]) {
    rounded(g, x, -0.55, 0.24, 0.13, 0.03); g.fillStyle = '#05060a'; g.fill();
    for (let i = 0; i < 4; i++) line(g, [[x - 0.09, -0.59 + i * 0.027], [x + 0.09, -0.59 + i * 0.027]], 0.008, '#2a2f42');
  }
  line(g, [[0.98, -0.72], [1.6, -0.7]], 0.006, '#262b3d'); // glovebox
  line(g, [[0.98, -0.72], [1.0, -1.1]], 0.006, '#262b3d');
  // mirror arms and housings, with holes for the live glass
  const [rear, side] = MIRRORS;
  line(g, [[0.6, 0.93], [0.57, 0.68]], 0.035, '#07080b');
  rounded(g, rear.x, rear.y, rear.w + 0.06, rear.h + 0.06, 0.07); g.fillStyle = '#0a0b10'; g.fill();
  fill(g, [[side.x + 0.14, side.y - 0.1], [-0.86, -0.34], [-0.9, -0.38], [side.x + 0.06, side.y - 0.14]], '#0a0b10');
  rounded(g, side.x, side.y, side.w + 0.08, side.h + 0.08, 0.1); g.fillStyle = shade(g, side.y + 0.15, side.y - 0.15, '#2b2f86', '#141746'); g.fill();
  g.globalCompositeOperation = 'destination-out';
  for (const m of MIRRORS) { rounded(g, m.x, m.y, m.w, m.h, 0.05); g.fill(); }
  g.globalCompositeOperation = 'source-over';
}

function wheelArt(g) {
  const r = WHEEL.r;
  const rim = (radius, width, style) => { g.beginPath(); g.arc(0, 0, radius, 0, Math.PI * 2); g.lineWidth = width; g.strokeStyle = style; g.stroke(); };
  // spokes first, the rim over them
  for (const [x, y] of [[-r * 0.92, 0.02], [r * 0.92, 0.02], [0, -r * 0.92]]) line(g, [[0, -0.03], [x, y]], 0.1, '#14161f');
  rim(r * 0.9, 0.095, '#1b2a7a');
  rim(r * 0.94, 0.022, '#3d5bd6'); // light catching the top of the rim
  rim(r * 0.86, 0.018, '#0c1240');
  line(g, [[0, r * 0.855], [0, r * 0.945]], 0.035, '#e0412f'); // top centre
  rounded(g, 0, -0.04, 0.3, 0.22, 0.07); g.fillStyle = '#12141c'; g.fill();
  write(g, 'RUSH', 0, -0.035, 0.065, '#ffcf4a');
  for (const x of [-0.24, 0.24]) disc(g, x, 0.0, 0.022, '#c23a2a');
}

// one hand on the rim, its arm running off the bottom of the picture. side: -1 left, 1 right
function handArt(g, side) {
  const skin = '#b47a56', dark = '#8a583c', sleeve = '#1c1f2b';
  line(g, [[side * 0.05, -0.05], [side * 0.14, -0.26, side * 0.22, -0.5]], 0.16, skin);
  line(g, [[side * 0.17, -0.38], [side * 0.25, -0.6, side * 0.3, -0.9]], 0.21, sleeve);
  disc(g, side * 0.02, -0.01, 0.092, skin);
  for (let i = 0; i < 4; i++) { // fingers wrapped over the rim
    const y = 0.07 - i * 0.042;
    line(g, [[side * 0.03, y], [-side * 0.05, y + 0.028, -side * 0.085, y - 0.004]], 0.04, i % 2 ? skin : '#bd835e');
    line(g, [[side * 0.015, y - 0.02], [-side * 0.06, y - 0.002]], 0.006, dark);
  }
  line(g, [[side * 0.0, -0.06], [-side * 0.06, -0.085, -side * 0.085, -0.045]], 0.046, skin); // thumb
}

export function createCockpit(camera) {
  const cabin = new THREE.Group(); // everything here
  const room = new THREE.Group();  // the car's inside: first person only
  room.visible = false;
  cabin.add(room);
  camera.add(cabin);
  const add = (geometry, look, order, parent = room) => {
    const material = new THREE.MeshBasicMaterial({ ...look, transparent: true, depthTest: false, depthWrite: false, fog: false, side: THREE.DoubleSide });
    material.userData.cab = true; // goes black, but stays, when the tunnel lights fail
    const m = new THREE.Mesh(geometry, material);
    m.renderOrder = order;
    m.layers.set(1); // with the glass, after the motion blur
    parent.add(m);
    return m;
  };
  const sheet = (w, h, cx, cy, draw, order, parent) => add(new THREE.PlaneGeometry(w, h), { map: painting(w, h, cx, cy, draw) }, order, parent);

  // live mirrors, behind the painted housings
  const mirrors = MIRRORS.map((m) => {
    const target = new THREE.WebGLRenderTarget(Math.round(m.w * 420), Math.round(m.h * 420), { type: THREE.HalfFloatType });
    const eye = new THREE.PerspectiveCamera(m.fov, m.w / m.h, 0.4, 320);
    const glass = add(new THREE.PlaneGeometry(m.w, m.h).scale(-1, 1, 1), { map: target.texture }, 22); // flipped, as a mirror is
    glass.position.set(m.x, m.y, 0);
    glass.material.userData.lamp = true; // what it reflects has already been blacked out
    return { ...m, target, eye };
  });
  sheet(3.4, 2.5, 0, 0, cabinArt, 24);

  const needles = DIALS.map((d) => {
    const needle = add(new THREE.PlaneGeometry(d.r * 0.92, 0.014).translate(d.r * 0.34, 0, 0), { color: 0xff2a1a }, 25);
    needle.position.set(d.x, d.y, 0);
    add(new THREE.CircleGeometry(d.r * 0.13, 16), { color: 0x0a0a0d }, 26).position.set(d.x, d.y, 0);
    return needle;
  });

  const column = new THREE.Group();
  column.position.set(WHEEL.x, WHEEL.y, 0);
  column.scale.y = WHEEL.squash;
  room.add(column);
  const size = WHEEL.r * 2.1;
  const wheel = sheet(size, size, 0, 0, wheelArt, 28, column);
  const hands = [-1, 1].map((side) => {
    const hand = new THREE.Group();
    (side < 0 ? room : cabin).add(hand); // the right one also shows on the dashcam when it is busy
    sheet(0.8, 1.04, 0, -0.4, (g) => handArt(g, side), 32, hand).position.set(0, -0.4, 0);
    return hand;
  });
  // what the free hand holds. Both swing up to your face, whichever view you are in
  const smoke = new THREE.Group(), bottle = new THREE.Group();
  cabin.add(smoke, bottle);
  const paper = (w, h, color, y, order) => add(new THREE.PlaneGeometry(w, h), { color }, order, smoke).position.set(0, y, 0);
  paper(0.052, 0.3, 0xe8e4da, 0.05, 36);
  paper(0.056, 0.13, 0xc9823c, -0.165, 37); // the filter, at your lips
  paper(0.054, 0.035, 0x6b6660, 0.215, 37);
  const ember = add(new THREE.CircleGeometry(0.032, 14), { color: 0xff6a1a }, 38, smoke);
  ember.position.set(0, 0.238, 0);
  const puffs = Array.from({ length: 7 }, () => sheet(0.26, 0.26, 0, 0, (g) => { // soft-edged, or they look like coins
    const s = g.createRadialGradient(0, 0, 0, 0, 0, 0.13);
    s.addColorStop(0, 'rgba(200,204,216,1)');
    s.addColorStop(1, 'rgba(200,204,216,0)');
    disc(g, 0, 0, 0.13, s);
  }, 39, smoke));
  // a bottle of beer, drawn neck up; it tips over to drink
  sheet(0.34, 1.0, 0, 0, (g) => {
    fill(g, [[-0.14, -0.47], [0.14, -0.47], [0.14, 0.08], [0.13, 0.2, 0.055, 0.27], [0.048, 0.45], [-0.048, 0.45], [-0.055, 0.27], [-0.13, 0.2, -0.14, 0.08]], 'rgba(92,44,10,.94)');
    line(g, [[-0.09, -0.42], [-0.09, 0.07]], 0.035, 'rgba(255,180,90,.55)');
    line(g, [[-0.022, 0.29], [-0.022, 0.43]], 0.014, 'rgba(255,190,110,.55)');
    fill(g, [[-0.138, -0.3], [0.138, -0.3], [0.138, -0.01], [-0.138, -0.01]], '#e8d9a8');
    fill(g, [[-0.138, -0.06], [0.138, -0.06], [0.138, -0.035], [-0.138, -0.035]], '#b3261e');
    write(g, 'BEER', 0, -0.15, 0.085, '#4a2408');
    write(g, 'NIGHT LAGER', 0, -0.24, 0.028, '#4a2408');
    fill(g, [[-0.058, 0.44], [0.058, 0.44], [0.058, 0.49], [-0.058, 0.49]], '#c9a94a');
  }, 30, bottle);

  let turn = 0, raised = 0, inside = false;
  return {
    set visible(on) {
      inside = room.visible = on;
      hands[1].visible = on || raised > 0.05; // switched while paused, when update() does not run
      smoke.visible &&= hands[1].visible;
    },
    // hands: -1 full left to 1 full right
    update({ hands: steer = 0, speed = 0, rpm = 900, boost = 1, smoking = 0, sipping = 0, now = 0, dt = 0 } = {}) {
      const k = DEPTH * Math.tan((camera.fov * Math.PI) / 360);
      cabin.position.z = -DEPTH;
      cabin.scale.set(k * Math.min(1, camera.aspect / (4 / 3)), k, 1); // narrow screens keep the door mirror
      turn = -steer * 1.5;
      wheel.rotation.z = turn;
      const values = { speed, rpm: rpm / 1000, boost };
      DIALS.forEach((d, i) => { needles[i].rotation.z = angle(values[d.key] / d.max); });
      // the right hand leaves the wheel and brings it to your face
      const drinking = sipping > 0, lifting = drinking || (smoking > 0 && Math.sin(now * 0.0021) > -0.2);
      raised = dt ? raised + (Number(lifting) - raised) * Math.min(1, 6 * dt) : Number(lifting);
      const mix = (from, to) => from + (to - from) * raised;
      hands.forEach((hand, i) => {
        const home = Math.PI * (i ? 0.13 : 0.87), a = home + Math.max(-0.75, Math.min(0.75, turn));
        let x = WHEEL.x + Math.cos(a) * WHEEL.r * 0.9, y = WHEEL.y + Math.sin(a) * WHEEL.r * 0.9 * WHEEL.squash;
        if (i) {
          [x, y] = [mix(x, drinking ? 0.34 : 0.2), mix(y, drinking ? -0.5 : -0.72)];
          hand.scale.setScalar(mix(1, drinking ? 1.7 : 1.9)); // nearer your eyes, so bigger
          hand.visible = inside || raised > 0.05;
        }
        hand.position.set(x, y, 0);
      });
      const right = hands[1].position;
      smoke.visible = smoking > 0 && !drinking && (inside || raised > 0.05);
      // in the fingers on the way up, then between your lips at the bottom of the picture
      smoke.position.set(mix(right.x - 0.1, 0.02), mix(right.y + 0.1, -0.74), 0);
      smoke.rotation.z = mix(1.2, -0.28);
      smoke.scale.setScalar(mix(0.6, 2));
      bottle.visible = drinking && raised > 0.02;
      // neck down to your mouth, the bottom of it up in front of your eyes
      bottle.position.set(mix(right.x - 0.04, 0.16), mix(right.y + 0.12, -0.3), 0);
      bottle.rotation.z = mix(0, 2.75);
      bottle.scale.setScalar(mix(0.55, 1.45));
      ember.material.opacity = 0.6 + 0.4 * Math.sin(now * 0.012);
      puffs.forEach((p, i) => {
        const age = (now * 0.00035 + i / puffs.length) % 1;
        p.position.set(Math.sin(age * 5 + i) * 0.08, 0.26 + age * 0.62, 0);
        p.scale.setScalar(0.4 + age * 2.2);
        p.material.opacity = 0.55 * (1 - age);
      });
    },
    // draw what each mirror sees; one a frame, to spare slow machines
    reflect(renderer, scene, carX, skip) {
      const m = mirrors[(this.turnOf = ((this.turnOf || 0) + 1) % mirrors.length)];
      const was = renderer.getRenderTarget(), seen = skip.visible;
      skip.visible = false; // the road's own reflection would be a third whole picture
      m.eye.position.set(carX + m.from[0], m.from[1], m.from[2]);
      m.eye.lookAt(carX + m.to[0], m.to[1], m.to[2]);
      renderer.setRenderTarget(m.target);
      renderer.clear();
      renderer.render(scene, m.eye);
      renderer.setRenderTarget(was);
      skip.visible = seen;
    },
  };
}
