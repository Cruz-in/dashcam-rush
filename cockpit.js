// The driver's seat: a 3D cabin held in front of the camera, with a wheel and hands that turn, gauges that
// move, mirrors that really look back, and whatever is in your right hand.
// x, y are where a thing shows, in half-screen-heights from the middle of the picture; z comes toward you.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const DEPTH = 1.5, PPU = 480; // how far off the cabin sits; canvas pixels per half-screen-height
const PERSPECTIVE = 0.78;     // tan of half the usual field of view
const shrink = (z) => 1 - PERSPECTIVE * z; // what a size at depth z is multiplied by, to show at its x, y size
const at = (x, y, z) => new THREE.Vector3(x * shrink(z), y * shrink(z), z);
const MOUTH = { x: 0.01, y: -1.07, z: 0.6 };
const WHEEL = { x: -0.36, y: -0.96, z: 0.36, r: 0.55, tilt: -0.45 };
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

export function createCockpit(camera) {
  const cabin = new THREE.Group(); // everything here
  const room = new THREE.Group();  // the car's inside: first person only
  room.visible = false;
  cabin.add(room);
  camera.add(cabin);

  // its own light, so the night outside does not leave it black
  const hemi = new THREE.HemisphereLight(0xaab6ff, 0x3a2a22, 1.5);
  const lamp = new THREE.DirectionalLight(0xffcf9a, 1.8);
  lamp.position.set(0.7, 1, 1.2);
  lamp.target = new THREE.Object3D();
  cabin.add(hemi, lamp, lamp.target);
  hemi.layers.set(2);
  lamp.layers.set(2);

  const made = (material) => { material.userData.cab = true; material.fog = false; return material; }; // cab: goes black, but stays, in a blackout
  const matte = (color, more) => made(new THREE.MeshLambertMaterial({ color, ...more }));
  const gloss = (color, shininess = 60, more) => made(new THREE.MeshPhongMaterial({ color, shininess, specular: 0x666a80, ...more }));
  const lit = (color, more) => made(new THREE.MeshBasicMaterial({ color, ...more })); // shows by itself
  const add = (geometry, material, parent = room, position) => {
    const m = new THREE.Mesh(geometry, material);
    m.layers.set(2);
    if (position) m.position.copy(position);
    parent.add(m);
    return m;
  };
  // a rounded bar from a to b, fatter or thinner at the far end
  const bar = (a, b, r0, r1, material, parent) => {
    const along = b.clone().sub(a), length = along.length();
    const m = add(new THREE.CylinderGeometry(r1, r0, length, 14), material, parent, a.clone().addScaledVector(along, 0.5));
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), along.normalize());
    add(new THREE.SphereGeometry(r0, 12, 8), material, parent, a.clone());
    add(new THREE.SphereGeometry(r1, 12, 8), material, parent, b.clone());
    return m;
  };
  // a flat outline, as seen at depth z, given thickness going away from you
  const slab = (points, z, thick, material, parent) => {
    const p = shrink(z), shape = new THREE.Shape();
    points.forEach(([x, y, x2, y2], i) => (i === 0 ? shape.moveTo(x * p, y * p) : x2 === undefined ? shape.lineTo(x * p, y * p) : shape.quadraticCurveTo(x * p, y * p, x2 * p, y2 * p)));
    const geometry = new THREE.ExtrudeGeometry(shape, { depth: thick, bevelThickness: 0.02, bevelSize: 0.012, bevelSegments: 3, curveSegments: 24 });
    return add(geometry.translate(0, 0, z - thick), material, parent);
  };
  const block = (x, y, z, w, h, thick, material, parent) => {
    const p = shrink(z), r = 0.025;
    return slab([[x - w / 2, y - h / 2 + r / p], [x - w / 2, y + h / 2, x - w / 2 + r / p, y + h / 2], [x + w / 2, y + h / 2, x + w / 2, y + h / 2 - r / p], [x + w / 2, y - h / 2, x + w / 2 - r / p, y - h / 2], [x - w / 2, y - h / 2, x - w / 2, y - h / 2 + r / p]], z, thick, material, parent);
  };
  const picture = (w, h, draw, more) => lit(0xffffff, { map: painting(w, h, 0, 0, draw), transparent: true, ...more });

  const plastic = matte(0x2b3044), dark = matte(0x14161f), trim = gloss(0x3a4160, 50), black = matte(0x08090d), red = gloss(0xb3261e, 80);

  // roof, the pillars, the door
  slab([[-1.8, 1.4], [1.8, 1.4], [1.8, 0.96], [0.6, 0.9, -0.5, 0.91], [-1.0, 0.92, -1.8, 0.85]], -0.05, 0.3, dark);
  bar(at(-1.2, 1.1, -0.15), at(-0.68, -0.36, -0.45), 0.075, 0.055, plastic);
  bar(at(1.42, 1.1, -0.1), at(1.36, -0.4, -0.4), 0.09, 0.07, plastic);
  bar(at(-1.56, 1.0, 0), at(-1.6, -0.35, 0), 0.05, 0.05, plastic);
  slab([[-1.8, -0.36], [-1.2, -0.42, -0.68, -0.38], [-0.8, -1.35], [-1.8, -1.35]], 0, 0.45, plastic);
  bar(at(-1.7, -0.37, 0.02), at(-0.7, -0.39, 0), 0.025, 0.022, trim);
  block(-1.25, -0.66, 0.04, 0.36, 0.07, 0.05, black); // door handle
  // dashboard, deep enough to see the top of
  slab([[-0.92, -0.4], [-0.3, -0.33, 0.5, -0.4], [1.0, -0.44, 1.8, -0.38], [1.8, -1.35], [-0.92, -1.35]], -0.08, 0.42, plastic);
  bar(at(-0.88, -0.45, -0.07), at(0.55, -0.45, -0.07), 0.007, 0.007, red);
  block(1.3, -0.95, -0.04, 0.62, 0.4, 0.04, dark); // glovebox
  block(1.3, -0.8, -0.01, 0.16, 0.035, 0.03, trim);

  // instrument pod, and the hood that shades it
  slab([[-0.82, -0.86], [-0.82, -0.36, -0.36, -0.38], [0.1, -0.36, 0.12, -0.86]], -0.03, 0.05, black);
  const brow = new THREE.QuadraticBezierCurve3(at(-0.83, -0.6, 0.02), at(-0.82, -0.34, 0.02), at(-0.36, -0.37, 0.02));
  const brow2 = new THREE.QuadraticBezierCurve3(at(-0.36, -0.37, 0.02), at(0.1, -0.34, 0.02), at(0.12, -0.6, 0.02));
  for (const curve of [brow, brow2]) add(new THREE.TubeGeometry(curve, 24, 0.035, 10), dark);

  const needles = DIALS.map((d) => {
    const z = 0.04, p = shrink(z), r = d.r * p;
    add(new THREE.CircleGeometry(r, 40), picture(d.r * 2, d.r * 2, (g) => {
      disc(g, 0, 0, d.r, shade(g, d.r, -d.r, '#ffb62e', '#b86a08'));
      const count = Math.round(d.max / d.step);
      for (let i = 0; i <= count; i++) {
        const a = angle(i / count), c = Math.cos(a), s = Math.sin(a);
        line(g, [[c * d.r * 0.74, s * d.r * 0.74], [c * d.r * 0.92, s * d.r * 0.92]], 0.008, '#241400');
        if (d.key !== 'boost') write(g, String(i * d.step), c * d.r * 0.55, s * d.r * 0.55, d.r * 0.16, '#241400');
      }
      write(g, d.label, 0, -d.r * 0.45, d.r * 0.19, '#3a2200');
    }), room, at(d.x, d.y, z));
    add(new THREE.TorusGeometry(r * 1.07, r * 0.11, 12, 48), gloss(0x8a92ad, 120), room, at(d.x, d.y, z + 0.015));
    const needle = add(new THREE.BoxGeometry(r * 0.95, 0.014, 0.008).translate(r * 0.32, 0, 0), lit(0xff2a1a), room, at(d.x, d.y, z + 0.022));
    add(new THREE.CylinderGeometry(r * 0.14, r * 0.14, 0.03, 20).rotateX(Math.PI / 2), black, room, at(d.x, d.y, z + 0.03));
    return needle;
  });

  // centre stack: radio, knobs, vents
  slab([[0.22, -0.66], [0.86, -0.66], [0.92, -1.35], [0.18, -1.35]], 0, 0.08, dark);
  block(0.54, -0.77, 0.035, 0.52, 0.16, 0.035, black);
  add(new THREE.PlaneGeometry(0.45 * shrink(0.06), 0.11 * shrink(0.06)), picture(0.45, 0.11, (g) => {
    g.fillStyle = '#10261f'; g.fillRect(-0.23, -0.06, 0.46, 0.12);
    write(g, 'SNOW FM 98.7', -0.03, 0.02, 0.042, '#7dffb0');
    write(g, '\u266A late night drive', -0.03, -0.025, 0.028, '#4fae7c', 'normal');
  }), room, at(0.54, -0.77, 0.06));
  for (const x of [0.33, 0.54, 0.75]) {
    add(new THREE.CylinderGeometry(0.045, 0.052, 0.07, 24).rotateX(Math.PI / 2), trim, room, at(x, -0.92, 0.05));
    add(new THREE.BoxGeometry(0.007, 0.028, 0.006), lit(0xe8ecff), room, at(x, -0.897, 0.088));
  }
  for (const x of [0.92, 1.22]) {
    block(x, -0.55, -0.04, 0.26, 0.14, 0.04, black);
    for (let i = 0; i < 4; i++) block(x, -0.595 + i * 0.03, -0.02, 0.21, 0.011, 0.02, trim);
  }

  // the finish: stitching along the dash, a lit ambient strip, air vents by the pillar, a button bank and a start button
  add(mergeGeometries(Array.from({ length: 70 }, (_, i) => {
    const q = at(-0.86 + i * 0.02, -0.472, -0.005);
    return new THREE.BoxGeometry(0.011, 0.0035, 0.004).translate(q.x, q.y, q.z);
  })), lit(0xb9843a), room);
  bar(at(0.95, -0.66, 0.0), at(1.8, -0.64, 0.0), 0.005, 0.005, lit(0x35b8ff));
  bar(at(0.18, -0.68, 0.085), at(0.2, -1.3, 0.085), 0.004, 0.004, lit(0x35b8ff));
  const chrome = gloss(0xaab2c8, 160);
  for (const x of [0.92, 1.22]) {
    const q = shrink(0.0);
    add(new THREE.BoxGeometry(0.014 * q, 0.034 * q, 0.02), chrome, room, at(x, -0.55, 0.0)); // vent slider
    for (const y of [-0.476, -0.624]) bar(at(x - 0.13, y, -0.01), at(x + 0.13, y, -0.01), 0.006, 0.006, chrome);
  }
  for (let i = 0; i < 5; i++) {
    block(0.34 + i * 0.1, -1.04, 0.07, 0.072, 0.05, 0.03, black);
    add(new THREE.PlaneGeometry(0.03, 0.008), lit(i === 2 ? 0xff8a2a : 0x7fd6ff), room, at(0.34 + i * 0.1, -1.04, 0.09));
  }
  add(new THREE.CircleGeometry(0.045, 24), picture(0.1, 0.1, (g) => {
    disc(g, 0, 0, 0.05, '#101218'); g.lineWidth = 0.007; g.strokeStyle = '#ff3b2e'; g.beginPath(); g.arc(0, 0, 0.038, 0, Math.PI * 2); g.stroke();
    write(g, 'START', 0, 0.006, 0.02, '#f2f4ff'); write(g, 'ENGINE', 0, -0.016, 0.014, '#9aa0b8');
  }), room, at(0.16, -0.98, 0.09));
  add(new THREE.TorusGeometry(0.046, 0.006, 8, 30), chrome, room, at(0.16, -0.98, 0.09));
  for (const d of DIALS) { // a soft glow ring inside each dial bezel
    add(new THREE.TorusGeometry(d.r * shrink(0.04) * 0.965, 0.003, 6, 48), lit(0xffd27a), room, at(d.x, d.y, 0.052));
  }
  // a little tree freshener swinging off the mirror
  const freshener = new THREE.Group();
  freshener.position.copy(at(0.5, 0.67, -0.1));
  room.add(freshener);
  add(new THREE.BoxGeometry(0.003, 0.13, 0.003), black, freshener, new THREE.Vector3(0, -0.065, 0));
  add(new THREE.PlaneGeometry(0.1, 0.14), picture(0.1, 0.14, (g) => {
    fill(g, [[0, 0.07], [0.03, 0.028], [0.015, 0.028], [0.042, -0.012], [0.022, -0.012], [0.05, -0.05], [0.008, -0.05], [0.008, -0.07], [-0.008, -0.07], [-0.008, -0.05], [-0.05, -0.05], [-0.022, -0.012], [-0.042, -0.012], [-0.015, 0.028], [-0.03, 0.028]], '#1f9a54');
    write(g, 'RUSH', 0, -0.03, 0.022, '#d9ffe6');
  }), freshener, new THREE.Vector3(0, -0.19, 0));

  // mirrors: a housing, and live glass just proud of it
  bar(at(0.6, 0.97, -0.14), at(0.57, 0.68, -0.14), 0.022, 0.022, black);
  bar(at(-0.92, -0.33, -0.14), at(-1.0, -0.26, -0.14), 0.035, 0.03, black);
  const mirrors = MIRRORS.map((m, i) => {
    const z = -0.08, p = shrink(z);
    block(m.x, m.y, z - 0.005, m.w + 0.08, m.h + 0.08, 0.09, i ? gloss(0x23277a, 90) : black);
    const target = new THREE.WebGLRenderTarget(Math.round(m.w * 420), Math.round(m.h * 420), { type: THREE.HalfFloatType });
    const eye = new THREE.PerspectiveCamera(m.fov, m.w / m.h, 0.4, 320);
    const glass = add(new THREE.PlaneGeometry(m.w * p, m.h * p).scale(-1, 1, 1), lit(0xffffff, { map: target.texture, side: THREE.DoubleSide }), room, at(m.x, m.y, z + 0.022)); // flipped, as a mirror is
    glass.material.userData.lamp = true; // what it reflects has already been blacked out
    return { ...m, target, eye };
  });

  // the wheel, tipped back on its column
  const column = new THREE.Group();
  column.position.copy(at(WHEEL.x, WHEEL.y, WHEEL.z));
  column.scale.setScalar(shrink(WHEEL.z));
  column.rotation.x = WHEEL.tilt;
  room.add(column);
  const wheel = new THREE.Group();
  column.add(wheel);
  const R = WHEEL.r, leather = gloss(0x1b2a7a, 45);
  add(new THREE.TorusGeometry(R, 0.048, 18, 90), leather, wheel);
  add(new THREE.TorusGeometry(R, 0.0485, 18, 10, 0.09).rotateZ(Math.PI / 2 - 0.045), red, wheel); // top centre
  for (const [x, y] of [[-R, 0.02], [R, 0.02], [0, -R]]) bar(new THREE.Vector3(0, -0.02, -0.03), new THREE.Vector3(x, y, 0), 0.05, 0.035, dark, wheel);
  add(new THREE.CylinderGeometry(0.15, 0.17, 0.08, 32).rotateX(Math.PI / 2).scale(1.1, 0.85, 1), dark, wheel, new THREE.Vector3(0, -0.02, 0));
  add(new THREE.PlaneGeometry(0.22, 0.09), picture(0.22, 0.09, (g) => write(g, 'RUSH', 0, 0, 0.065, '#ffcf4a')), wheel, new THREE.Vector3(0, -0.02, 0.043));
  for (const x of [-0.24, 0.24]) add(new THREE.SphereGeometry(0.022, 12, 8), red, wheel, new THREE.Vector3(x, 0, 0.02));
  // contrast stitching round the inside of the rim, a chrome ring on the boss, shift paddles
  const thread = lit(0xd8a24a);
  add(mergeGeometries(Array.from({ length: 84 }, (_, i) => {
    const a = (i / 84) * Math.PI * 2;
    return new THREE.BoxGeometry(0.004, 0.018, 0.004).rotateZ(a + Math.PI / 2 + 0.35).translate(Math.cos(a) * (R - 0.034), Math.sin(a) * (R - 0.034), 0.036);
  })), thread, wheel);
  add(new THREE.TorusGeometry(0.135, 0.007, 8, 48).scale(1.1, 0.85, 1), gloss(0xaab2c8, 160), wheel, new THREE.Vector3(0, -0.02, 0.042));
  for (const x of [-1, 1]) bar(new THREE.Vector3(x * 0.2, 0.075, -0.07), new THREE.Vector3(x * 0.34, 0.14, -0.07), 0.028, 0.012, gloss(0x8a92ad, 140), wheel);
  bar(at(WHEEL.x, WHEEL.y, WHEEL.z - 0.05), at(WHEEL.x, -1.0, -0.15), 0.09, 0.11, black); // column

  // a hand closed round the rim, its arm running off the bottom of the picture. side: -1 left, 1 right
  const skin = gloss(0xc08660, 14, { specular: 0x3a241c, emissive: 0x1c0d08 }), skin2 = gloss(0xb5744f, 14, { specular: 0x3a241c, emissive: 0x1a0c07 });
  const nail = gloss(0xe0a48c, 90, { emissive: 0x2a1410 }), sleeve = matte(0x232838), hem = matte(0x2c3248);
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  // a soft tapered length with round ends, so fingers and arms have no seams
  const flesh = (a, b, ra, rb, material, parent) => {
    const span = b.clone().sub(a), mid = a.clone().add(b).multiplyScalar(0.5);
    add(new THREE.CylinderGeometry(rb, ra, span.length(), 14, 1, true), material, parent, mid).quaternion.setFromUnitVectors(V(0, 1, 0), span.normalize());
    add(new THREE.SphereGeometry(ra, 14, 10), material, parent, a);
    add(new THREE.SphereGeometry(rb, 14, 10), material, parent, b);
  };
  const hands = [-1, 1].map((side) => {
    const hand = new THREE.Group();
    (side < 0 ? room : cabin).add(hand); // the right one also shows on the dashcam when it is busy
    const at = (x, y, z) => V(side * x, y, z); // x grows outward, away from the other hand
    add(new THREE.SphereGeometry(1, 24, 18).scale(0.058, 0.098, 0.048), skin, hand, at(0.064, -0.006, 0.012)); // palm
    add(new THREE.SphereGeometry(1, 18, 12).scale(0.036, 0.052, 0.034), skin, hand, at(0.052, -0.05, 0.048)); // heel of the thumb
    // four fingers, three bones each, curled round the rim; the little one is the finest
    [1.0, 1.06, 1.0, 0.84].forEach((size, i) => {
      const y = 0.069 - i * 0.043, r = 0.0215 * size;
      const joints = [at(0.066, y, 0.026), at(0.006, y + 0.002, 0.069 * size + 0.004), at(-0.056 * size, y - 0.002, 0.044), at(-0.067 * size, y - 0.006, -0.008)];
      for (let j = 0; j < 3; j++) flesh(joints[j], joints[j + 1], r * (1.04 - j * 0.1), r * (0.94 - j * 0.1), j === 1 ? skin2 : skin, hand);
      add(new THREE.SphereGeometry(r * 1.12, 12, 8), skin2, hand, at(0.064, y, 0.03)); // knuckle
      add(new THREE.SphereGeometry(1, 10, 8).scale(r * 0.42, r * 0.62, r * 0.9), nail, hand, at(-0.078 * size, y - 0.005, 0.01));
    });
    flesh(at(0.07, -0.062, 0.028), at(0.022, -0.018, 0.092), 0.032, 0.025, skin, hand); // thumb
    flesh(at(0.022, -0.018, 0.092), at(-0.03, 0.012, 0.086), 0.025, 0.02, skin, hand);
    add(new THREE.SphereGeometry(1, 10, 8).scale(0.017, 0.011, 0.007), nail, hand, at(-0.028, 0.016, 0.104)).rotation.z = -side * 0.5;
    flesh(at(0.078, -0.06, 0.012), at(0.19, -0.35, 0.056), 0.054, 0.072, skin, hand); // wrist and forearm
    flesh(at(0.185, -0.34, 0.054), at(0.38, -1.05, 0.12), 0.092, 0.132, sleeve, hand);
    const along = at(0.195, -0.71, 0.066).normalize();
    const band = (p, r, thick, material) => add(new THREE.TorusGeometry(r, thick, 10, 30), material, hand, p).quaternion.setFromUnitVectors(V(0, 0, 1), along);
    band(at(0.19, -0.355, 0.056), 0.083, 0.016, hem); // cuff
    if (side < 0) {
      band(at(0.135, -0.208, 0.036), 0.062, 0.011, matte(0x0c0d12)); // watch strap
      const face = at(0.128, -0.205, 0.103);
      add(new THREE.CylinderGeometry(0.037, 0.04, 0.018, 24).rotateX(Math.PI / 2), gloss(0xcfd6e2, 180, { emissive: 0x101418 }), hand, face);
      add(new THREE.CircleGeometry(0.029, 24), lit(0x0b2030), hand, face.clone().add(V(0, 0, 0.01)));
      for (const [w, h, turn] of [[0.004, 0.021, 0.9], [0.0035, 0.027, -0.5]]) add(new THREE.PlaneGeometry(w, h).translate(0, h / 2 - 0.002, 0), lit(0xdff6ff), hand, face.clone().add(V(0, 0, 0.011))).rotation.z = turn;
    }
    return hand;
  });

  // what the free hand holds. All of it swings up to your face, whichever view you are in
  const smoke = new THREE.Group(), cig = new THREE.Group(), joint = new THREE.Group(), cart = new THREE.Group(), bottle = new THREE.Group();
  cabin.add(smoke, bottle);
  smoke.add(cig, joint, cart);
  const stick = (top, bottom, h, y, material, parent) => add(new THREE.CylinderGeometry(top, bottom, h, 32), material, parent, V(0, y, 0));
  const ring = (r, thick, y, material, parent) => add(new THREE.TorusGeometry(r, thick, 8, 32).rotateX(Math.PI / 2), material, parent, V(0, y, 0));
  const dot = (r, x, y, z, material, parent) => add(new THREE.SphereGeometry(r, 8, 6), material, parent, V(x, y, z));
  // lots of little spheres drawn in one go
  const scatter = (list, material, parent) => add(mergeGeometries(list.map(([r, x, y, z, tall = 1]) => new THREE.SphereGeometry(r, 6, 5).scale(1, tall, 1).translate(x, y, z))), material, parent);
  // the same scatter every time, so nothing shimmers between visits
  let seed = 7;
  const chance = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const speckle = (g, count, colors, r0, r1) => {
    for (let i = 0; i < count; i++) disc(g, chance() - 0.5, chance() - 0.5, r0 + (r1 - r0) * chance(), colors[i % colors.length]);
  };
  // a wrapper painted round a cylinder: -0.5..0.5 both ways, up is toward the top of the stick
  const wrap = (base, draw, more) => matte(0xffffff, { map: painting(1, 1, 0, 0, (g) => { g.fillStyle = base; g.fillRect(-0.5, -0.5, 1, 1); draw(g); }), ...more });
  const ash = wrap('#8b8781', (g) => speckle(g, 260, ['#bdb9b2', '#4d4a46', '#d8d4cc'], 0.008, 0.03), { emissive: 0x1a1816 });
  const char = matte(0x17110d), gold = gloss(0xd2ab4a, 110, { specular: 0xfff0c0 }), steel = gloss(0xc9ced8, 140, { specular: 0xffffff });

  // a cigarette: printed paper, cork filter with gold bands, a column of ash and the ring still burning under it
  const cigEnd = new THREE.Group(); // ash, char and embers: whatever burns
  cigEnd.name = 'burnt';
  cig.add(cigEnd);
  const cigPaper = stick(0.025, 0.025, 0.3, 0.05, wrap('#f4f1e8', (g) => {
    for (let y = -0.44; y < 0.5; y += 0.11) line(g, [[-0.5, y], [0.5, y]], 0.006, '#e4e0d4');
    line(g, [[0.21, -0.5], [0.23, 0.5]], 0.008, '#d8d3c4');
    g.save(); g.scale(0.3, 1); write(g, 'CAMEL', 0, -0.35, 0.11, '#1f7a3a'); g.restore();
    speckle(g, 90, ['#ebe7db'], 0.003, 0.008);
  }, { emissive: 0x2b2a24 }), cig);
  cigPaper.name = 'body';
  cigPaper.rotation.y = Math.PI; // the print faces you
  stick(0.0262, 0.0262, 0.13, -0.165, wrap('#d28f45', (g) => speckle(g, 420, ['#a8652a', '#efbd74', '#8d5220'], 0.006, 0.022), { emissive: 0x241608 }), cig);
  for (const y of [-0.104, -0.118]) ring(0.0264, 0.0018, y, gloss(0x1f9a4a, 110, { emissive: 0x062a12 }), cig);
  dot(0.0065, 0, -0.165, 0.025, gloss(0x2fd8a0, 160, { emissive: 0x0a4a30 }), cig);
  ring(0.0185, 0.003, -0.23, matte(0xece4d4), cig);
  ring(0.0248, 0.0028, 0.2, char, cigEnd);
  stick(0.019, 0.0245, 0.048, 0.228, ash, cigEnd);
  scatter(Array.from({ length: 9 }, () => [0.006 + 0.004 * chance(), (chance() - 0.5) * 0.028, 0.25 + 0.006 * chance(), (chance() - 0.5) * 0.028]), ash, cigEnd);

  // a joint: a hand-rolled cone, green showing through the paper, a rolled card tip and a ragged lit end
  const jointPaper = stick(0.047, 0.021, 0.36, 0.035, wrap('#e9e2c9', (g) => {
    speckle(g, 130, ['#b9bd8e', '#a3a873', '#cfc9a4'], 0.008, 0.034);
    for (let i = 0; i < 46; i++) {
      const x = chance() - 0.5, y = chance() - 0.5;
      line(g, [[x, y], [x + 0.1 * chance() - 0.05, y + 0.05 * chance()]], 0.004, i % 2 ? '#fbf6e2' : '#cbc3a6');
    }
    line(g, [[-0.14, -0.5], [0.02, 0, 0.2, 0.5]], 0.012, '#c4bb9b');
  }, { emissive: 0x2a281c }), joint);
  jointPaper.name = 'body';
  stick(0.0215, 0.019, 0.08, -0.185, wrap('#c4a677', (g) => {
    for (let y = -0.45; y < 0.5; y += 0.16) line(g, [[-0.5, y], [0.5, y + 0.05]], 0.02, '#a98a5b');
    speckle(g, 160, ['#dcc496', '#8f7248'], 0.004, 0.012);
  }, { emissive: 0x1c140a }), joint);
  for (const [r, thick] of [[0.015, 0.0028], [0.008, 0.0024]]) ring(r, thick, -0.225, matte(0xdfc89c), joint);
  ring(0.022, 0.0018, -0.145, matte(0x8f7a55), joint);
  const paper = matte(0xe9e2c9, { emissive: 0x2a281c });
  const twist = new THREE.Group(), burnt = new THREE.Group(); // unlit, or burning
  twist.name = 'twist'; burnt.name = 'burnt';
  joint.add(twist, burnt);
  stick(0.012, 0.047, 0.035, 0.232, paper, twist);
  stick(0.002, 0.012, 0.045, 0.271, paper, twist).rotation.z = 0.25;
  ring(0.0455, 0.005, 0.217, char, burnt);
  stick(0.03, 0.045, 0.035, 0.232, ash, burnt);
  for (const [material, count] of [[ash, 11], [char, 5]]) scatter(Array.from({ length: count }, () => [0.006 + 0.008 * chance(), (chance() - 0.5) * 0.06, 0.245 + 0.016 * chance(), (chance() - 0.5) * 0.06]), material, burnt);

  // the cart: clear mouthpiece and bore, steel collar with air holes, a glass tank of amber oil, a metal battery
  const glass = (color, opacity, emissive) => gloss(color, 180, { transparent: true, opacity, emissive, specular: 0xffffff, depthWrite: false });
  const tip = gloss(0x0c0c10, 200, { specular: 0xffffff }); // black mouthpiece
  stick(0.022, 0.017, 0.1, -0.2, tip, cart);
  ring(0.0165, 0.0035, -0.249, tip, cart);
  stick(0.008, 0.008, 0.004, -0.2525, black, cart); // the bore
  stick(0.029, 0.029, 0.035, -0.132, steel, cart);
  for (const y of [-0.147, -0.117]) ring(0.0295, 0.0022, y, gloss(0x8d93a0, 120), cart);
  for (const x of [-0.015, 0, 0.015]) dot(0.0042, x, -0.132, 0.027, black, cart);
  stick(0.006, 0.006, 0.14, -0.045, gold, cart); // the post up the middle
  stick(0.012, 0.012, 0.045, -0.085, gold, cart); // the coil housing round its foot
  for (const x of [-0.006, 0.006]) dot(0.0035, x, -0.084, 0.0115, black, cart);
  stick(0.0235, 0.0235, 0.115, -0.052, gloss(0xe0a012, 160, { transparent: true, opacity: 0.62, emissive: 0x3a2400, specular: 0xfff0b0, depthWrite: false }), cart); // oil
  ring(0.022, 0.0014, 0.006, gloss(0xffd86a, 100, { emissive: 0x3a2a00 }), cart); // where the oil stands
  dot(0.008, -0.01, -0.002, 0.017, glass(0xfff2c0, 0.75, 0x5a4a10), cart); // the air bubble
  stick(0.0275, 0.0275, 0.14, -0.045, glass(0xffffff, 0.16, 0x0c0c10), cart);
  stick(0.0016, 0.0016, 0.12, 0, lit(0xffffff, { transparent: true, opacity: 0.55 }), cart).position.set(-0.013, -0.045, 0.026); // a glint down the glass
  stick(0.03, 0.03, 0.016, 0.031, gold, cart);
  stick(0.0302, 0.0302, 0.03, 0.054, wrap('#8f3420', (g) => { g.rotate(Math.PI); g.scale(0.16, 1); write(g, '\u25BD RUSH \u25BD', 0, 0, 0.42, '#f6e7d8'); }, { emissive: 0x1c0804 }), cart).rotation.y = Math.PI;
  const casing = gloss(0xc0727a, 220, { specular: 0xffe0e0, emissive: 0x34141a });
  stick(0.032, 0.032, 0.245, 0.19, casing, cart);
  for (const y of [0.07, 0.31]) ring(0.0322, 0.0018, y, steel, cart);
  stick(0.0155, 0.0155, 0.006, 0, black, cart).rotation.x = Math.PI / 2; // the button
  cart.children.at(-1).position.set(0, 0.098, 0.0315);
  add(new THREE.TorusGeometry(0.0155, 0.0022, 8, 28), steel, cart, V(0, 0.098, 0.033));
  add(new THREE.CircleGeometry(0.008, 20), tip, cart, V(0, 0.098, 0.0355));
  const decal = (w, h, y, z, draw, parent) => add(new THREE.PlaneGeometry(w, h), lit(0xffffff, { map: painting(1, 1, 0, 0, draw), transparent: true, depthWrite: false }), parent, V(0, y, z));
  decal(0.036, 0.09, 0.162, 0.0326, (g) => { g.rotate(Math.PI / 2); g.scale(0.4, 1); write(g, 'HONEYSTICK', 0, 0, 0.34, '#14080a'); }, cart);
  decal(0.05, 0.115, 0.256, 0.0328, (g) => fill(g, [[-0.5, 0.5], [-0.5, -0.28], [-0.5, -0.5, 0, -0.5], [0.5, -0.5, 0.5, -0.28], [0.5, 0.5]], '#07070b'), cart);
  const glow = dot(0.013, 0, 0.327, 0, lit(0xfff2d0, { transparent: true }), cart);
  ring(0.016, 0.002, 0.327, steel, cart);

  const embers = [
    dot(0.012, 0, 0.253, 0, lit(0xff6a1a, { transparent: true }), cigEnd), ring(0.0242, 0.0022, 0.206, lit(0xff5a10, { transparent: true }), cigEnd),
    dot(0.022, 0, 0.251, 0, lit(0xff6a1a, { transparent: true }), burnt), ring(0.0438, 0.003, 0.223, lit(0xff5a10, { transparent: true }), burnt),
  ];
  for (const ember of embers) ember.name = 'ember';
  // the end that goes between your lips sits at each one's origin in the hand
  cig.position.y = 0.23;
  joint.position.y = 0.225;
  cart.position.y = 0.2875; // a chunky one, so the counter can be read
  cart.scale.set(0.9, 1.15, 0.9); // slim, but long enough to read the counter
  const puffs = Array.from({ length: 7 }, () => add(new THREE.PlaneGeometry(0.26, 0.26), picture(0.26, 0.26, (g) => { // soft-edged, or they look like coins
    const s = g.createRadialGradient(0, 0, 0, 0, 0, 0.13);
    s.addColorStop(0, 'rgba(200,204,216,1)');
    s.addColorStop(1, 'rgba(200,204,216,0)');
    disc(g, 0, 0, 0.13, s);
  }, { depthWrite: false }), smoke));
  for (const p of puffs) p.layers.set(3); // drawn with the cabin, left out of its sharpness mask
  const readout = document.createElement('canvas');
  readout.width = readout.height = 128;
  const seconds = new THREE.CanvasTexture(readout);
  seconds.colorSpace = THREE.SRGBColorSpace;
  let shown = null;
  const count = (text) => { // redrawn only when the number changes
    if (text === shown) return;
    shown = text;
    const g = readout.getContext('2d');
    g.fillStyle = '#05080e'; g.fillRect(0, 0, 128, 128);
    g.font = 'bold 84px ui-monospace, Consolas, monospace'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = '#7ef2ff'; g.fillText(text, 64, 58);
    g.font = 'bold 26px ui-monospace, Consolas, monospace'; g.fillText('SEC', 64, 110);
    seconds.needsUpdate = true;
  };
  count('0');
  const counter = (size, y, z, parent) => add(new THREE.PlaneGeometry(size, size), lit(0xffffff, { map: seconds }), parent, V(0, y, z));
  const cartCount = counter(0.046, 0.268, 0.0334, cart);
  cartCount.name = 'count';

  // a Corona, open: clear glass, pale lager, gold foil, the label painted on, a lime wedge pushed into the neck.
  // The lip is at the bottle's origin, so that is what meets your mouth
  const beer = new THREE.Group();
  beer.position.y = -0.485;
  bottle.add(beer);
  const profile = [[0, -0.47], [0.115, -0.47], [0.132, -0.455], [0.135, -0.43], [0.135, 0.05], [0.128, 0.11], [0.098, 0.19], [0.06, 0.28], [0.047, 0.34], [0.046, 0.45], [0.056, 0.458], [0.056, 0.468], [0.05, 0.472], [0.052, 0.485], [0.036, 0.485], [0.034, 0.43]];
  const lathe = (points, material) => add(new THREE.LatheGeometry(points.map(([x, y]) => new THREE.Vector2(x, y)), 48), material, beer);
  // the lager first, then the glass round it
  lathe([[0, -0.45], [0.122, -0.445], [0.126, -0.42], [0.126, 0.05], [0.118, 0.11], [0.09, 0.185], [0.052, 0.28], [0.04, 0.33], [0, 0.335]], gloss(0xd9a011, 60, { emissive: 0x3c2a00, specular: 0x333018, transparent: true, opacity: 0.93 }));
  ring(0.051, 0.006, 0.283, gloss(0xfff6d8, 60, { emissive: 0x3a3420 }), beer); // the head
  scatter(Array.from({ length: 40 }, () => { const a = chance() * Math.PI * 2, r = 0.128 * (0.4 + 0.6 * chance()); return [0.0022 + 0.002 * chance(), Math.sin(a) * r, -0.42 + 0.6 * chance(), Math.cos(a) * r]; }), glass(0xfff3c4, 0.7, 0x5a4a18), beer); // fizz
  lathe(profile, glass(0xf4fbf4, 0.12, 0x060804)).material.side = THREE.DoubleSide;
  for (const x of [-0.11, 0.108]) stick(0.0035, 0.0035, 0.4, 0, lit(0xffffff, { transparent: true, opacity: 0.4 }), beer).position.set(x, -0.18, Math.sqrt(0.137 ** 2 - x * x)); // glints
  // lime
  const lime = add(new THREE.SphereGeometry(0.036, 16, 10, 0, Math.PI), matte(0x8fc82a, { emissive: 0x1c2c04, side: THREE.DoubleSide }), beer, V(0.004, 0.375, 0));
  lime.scale.set(0.85, 1.5, 0.8);
  add(new THREE.CircleGeometry(0.034, 20), matte(0xd8ec9a, { emissive: 0x33401a, side: THREE.DoubleSide }), beer, V(0.004, 0.375, 0.001)).scale.set(0.8, 1.45, 1);
  // the label, printed straight onto the glass
  const label = (r, h, y, w, draw) => {
    const map = painting(1, 1, 0, 0, draw);
    add(new THREE.CylinderGeometry(r, r, h, 48, 1, true, -w / 2, w), matte(0xffffff, { map, emissive: 0x2a2a24, transparent: true, depthWrite: false }), beer, V(0, y, 0));
  };
  label(0.1362, 0.3, -0.13, 2.6, (g) => {
    g.save(); g.scale(0.8, 1);
    for (const x of [-0.07, 0, 0.07]) disc(g, x, 0.36 + (x ? 0 : 0.03), 0.024, '#c8982a'); // a little crown
    fill(g, [[-0.1, 0.27], [-0.09, 0.34], [0.09, 0.34], [0.1, 0.27]], '#c8982a');
    write(g, 'Corona', 0, 0.12, 0.3, '#12306e');
    write(g, 'Extra', 0, -0.07, 0.17, '#12306e', 'italic bold');
    line(g, [[-0.36, -0.18], [0.36, -0.18]], 0.014, '#c8982a');
    write(g, 'LA CERVEZA MAS FINA', 0, -0.25, 0.07, '#12306e');
    write(g, 'IMPORTED \u00B7 355 mL', 0, -0.34, 0.055, '#12306e', 'normal');
    g.restore();
  });
  label(0.0645, 0.06, 0.262, 2.8, (g) => write(g, 'Corona', 0, 0, 0.5, '#12306e'));
  stick(0.0492, 0.0535, 0.085, 0.395, gold, beer).material = glass(0xd8ac3c, 0.75, 0x3a2a06); // foil, the lime showing through
  ring(0.044, 0.006, 0.487, gloss(0xdfeee0, 200, { specular: 0xffffff }), beer); // the open lip
  ring(0.048, 0.004, 0.456, gloss(0xcfe0d0, 160), beer);
  const sweat = glass(0xffffff, 0.55, 0x2a2a28);
  scatter(Array.from({ length: 110 }, () => {
    const a = chance() * Math.PI * 2;
    return [0.0022 + 0.0045 * chance() * chance(), Math.sin(a) * 0.1385, -0.43 + 0.48 * chance(), Math.cos(a) * 0.1385, 1.35];
  }), sweat, beer);

  // the other choice for J: a Geek Bar Pulse 2, tropical mango ice. Mouthpiece at its origin, front toward you
  const geek = new THREE.Group();
  smoke.add(geek);
  const box = (w, h, d, r, material, y, parent = geek) => add(new RoundedBoxGeometry(w, h, d, 4, r), material, parent, V(0, y, 0));
  // the flared, see-through yellow mouthpiece
  const amber = gloss(0xffee20, 200, { transparent: true, opacity: 0.88, emissive: 0x5c4c00, specular: 0xffffff });
  stick(0.025, 0.033, 0.05, 0.027, amber, geek).scale.z = 0.55;
  stick(0.037, 0.04, 0.022, 0.062, amber, geek).scale.z = 0.6;
  stick(0.012, 0.012, 0.003, 0.001, black, geek);
  // pale mango body in a clear shell
  box(0.19, 0.33, 0.066, 0.034, gloss(0xffe400, 90, { emissive: 0x6a5600, specular: 0x555533 }), 0.235);
  box(0.202, 0.342, 0.074, 0.04, glass(0xfffbe0, 0.08, 0x141000), 0.235);
  // flat art on the front. u is in widths of the panel, y up, and it reads upright with the mouthpiece up.
  // Mouth-up turns the device round, so what is at -x here shows on your right
  const face = (w, h, x, y, z, draw) => {
    const map = painting(1, 1, 0, 0, (g) => { g.scale(1, w / h); draw(g); });
    const m = add(new THREE.PlaneGeometry(w, h), lit(0xffffff, { map, transparent: true, depthWrite: false }), geek, V(x, y, z));
    m.rotation.z = Math.PI;
    return m;
  };
  const pink = '#ff2f8e', leaf = '#4fd03a';
  face(0.118, 0.3, 0.028, 0.235, 0.0378, (g) => {
    g.lineWidth = 0.04; g.strokeStyle = pink;
    g.beginPath(); g.arc(-0.02, 0.12, 0.38, 0, Math.PI * 2); g.stroke();
    line(g, [[-0.42, 0.72], [-0.05, 0.5]], 0.05, leaf);
    line(g, [[-0.36, 0.95], [0.02, 0.55]], 0.012, '#333333');
    for (const [x, y, s, color] of [[0.22, 0.78, 0.09, pink], [0.36, 0.45, 0.06, '#ffffff'], [-0.32, -0.66, 0.1, leaf], [0.24, -0.92, 0.08, pink], [-0.1, 0.98, 0.05, '#ffffff'], [0.38, -0.6, 0.05, leaf]]) {
      fill(g, [[x - s, y - s * 0.6], [x + s, y - s * 0.3], [x - s * 0.2, y + s]], color);
    }
    line(g, [[-0.32, -0.66], [0.1, -0.5]], 0.012, leaf);
    g.translate(0, 0.02); g.rotate(-1.08);
    write(g, 'GEEK BAR', 0, 0.06, 0.26, pink);
    write(g, 'TROPICAL', -0.02, -0.17, 0.13, '#ffffff');
    write(g, 'MANGO ICE', 0.04, -0.31, 0.13, '#ffffff');
  });
  // the screen down one side: orange rim, black glass, both gauges and the black hole between them
  box(0.086, 0.318, 0.03, 0.014, gloss(0xff8a14, 140, { emissive: 0x582400 }), 0.235).position.set(-0.058, 0.235, 0.03);
  box(0.07, 0.302, 0.028, 0.014, gloss(0x0a0a0e, 220, { specular: 0xffffff }), 0.235).position.set(-0.058, 0.235, 0.034);
  face(0.066, 0.29, -0.058, 0.235, 0.0488, (g) => {
    const top = 0.5 * 0.29 / 0.066; // half the screen's height, in widths
    const arc = (y, from, to) => {
      for (let i = 0; i < 7; i++) {
        const a = from + ((to - from) * i) / 6;
        line(g, [[Math.cos(a) * 0.32, y + Math.sin(a) * 0.32], [Math.cos(a) * 0.43, y + Math.sin(a) * 0.43]], 0.085, '#2fe05a');
      }
    };
    arc(top - 0.52, 0.2, Math.PI - 0.2);
    arc(-top + 0.52, Math.PI + 0.2, 2 * Math.PI - 0.2);
    fill(g, [[0.06, top - 0.3], [-0.12, top - 0.56], [-0.01, top - 0.54], [-0.06, top - 0.75], [0.13, top - 0.46], [0.02, top - 0.48]], '#2fe05a'); // bolt
    fill(g, [[0, -top + 0.7], [0.11, -top + 0.5, 0.09, -top + 0.42], [0, -top + 0.3, -0.09, -top + 0.42], [-0.11, -top + 0.5, 0, -top + 0.7]], '#2fe05a'); // drop
    write(g, '100', 0, top - 1.05, 0.4, '#ffffff');
    write(g, '100', 0, -top + 1.05, 0.4, '#ffffff');
    const ringed = (y, r, color, width) => { g.save(); g.translate(0, y); g.scale(1, 0.34); g.beginPath(); g.arc(0, 0, r, Math.PI * 1.02, Math.PI * 1.98); g.restore(); g.lineWidth = width; g.strokeStyle = color; g.stroke(); };
    disc(g, 0, 0.03, 0.2, '#ff9b1a'); disc(g, 0, 0.03, 0.12, '#05050a');
    g.save(); g.scale(1, 0.3); g.beginPath(); g.arc(0, 0, 0.4, 0, Math.PI * 2); g.lineWidth = 0.09; g.strokeStyle = '#ffb52e'; g.stroke(); g.restore();
    for (const [y, s] of [[0.56, 1], [-0.56, -1]]) {
      ringed(y, 0.34, '#ff5a1a', 0.05); ringed(y - 0.14 * s, 0.26, '#ffd23a', 0.04);
      for (const [dx, dy] of [[0.09, 0], [0, 0.11]]) line(g, [[-dx, y + 0.2 * s - dy], [dx, y + 0.2 * s + dy]], 0.03, '#ffd23a');
      line(g, [[0, y + 0.34 * s], [0, y + 0.5 * s]], 0.02, '#ff5a1a');
    }
  });
  box(0.09, 0.012, 0.03, 0.004, black, 0.408); // charging port
  const geekCount = counter(0.058, 0.235, 0.0502, geek);
  geekCount.position.x = -0.058;
  geekCount.visible = false;
  geek.scale.setScalar(1.25);

  // on the dashboard: the pack of reds, the Corona, and whichever of the three is not in your hand
  const dash = new THREE.Group();
  room.add(dash);
  const pack = new THREE.Group();
  const front = painting(1, 1, 0, 0, (g) => {
    g.scale(1, 0.135 / 0.215); // drawn in pack widths; y runs about -0.8 to 0.8
    g.fillStyle = '#04100c'; g.fillRect(-0.5, -0.8, 1, 1.6);
    for (const [cx, cy, reach, colors] of [[-0.34, 0.05, 0.42, ['#17a04a', '#4fe06a', '#0c6a34']], [0.36, 0.22, 0.4, ['#1596d8', '#2fc6ee', '#0b5a94']], [-0.2, -0.5, 0.36, ['#7be05a', '#1fae74']], [0.32, -0.46, 0.34, ['#12a8b8', '#0d6c9c']]]) {
      for (let i = 0; i < 260; i++) { // paint splatter
        const angle = chance() * Math.PI * 2, far = reach * chance() * chance();
        disc(g, cx + Math.cos(angle) * far, cy + Math.sin(angle) * far, 0.004 + 0.035 * chance() * (1 - far / reach), colors[i % colors.length]);
      }
    }
    fill(g, [[-0.5, 0.8], [-0.5, 0.33], [0.5, 0.33], [0.5, 0.8]], 'rgba(2,8,6,0.55)');
    // CAMEL on an arch
    [...'CAMEL'].forEach((letter, i) => {
      g.save(); g.translate((i - 2) * 0.18, 0.62 - (i - 2) ** 2 * 0.022); g.rotate((2 - i) * 0.13);
      write(g, letter, 0.008, -0.008, 0.29, '#052a12'); write(g, letter, 0, 0, 0.27, '#35c24a');
      g.restore();
    });
    write(g, 'CRUSH', 0, 0.42, 0.19, '#f2f6f4');
    write(g, 'MENTHOL', 0, 0.3, 0.1, '#e4ece8', 'normal');
    line(g, [[-0.5, 0.23], [0.5, 0.23]], 0.008, '#000000'); // the lid
    disc(g, 0, -0.17, 0.33, '#d8e8e0'); disc(g, 0, -0.17, 0.315, '#04180c'); disc(g, 0, -0.17, 0.27, '#0c4424');
    // the camel
    g.save(); g.translate(0, -0.17); g.scale(0.5, 0.5);
    fill(g, [[-0.34, 0.2], [-0.4, 0.34, -0.3, 0.36], [-0.18, 0.34], [-0.17, 0.27], [-0.24, 0.24], [-0.22, 0.1], [-0.12, 0.08], [-0.05, 0.14], [0.08, 0.42, 0.2, 0.16], [0.36, 0.12, 0.34, -0.04], [0.37, -0.18], [0.33, -0.16], [0.3, -0.04], [0.26, -0.1], [0.3, -0.42], [0.24, -0.42], [0.18, -0.12], [0.12, -0.14], [0.12, -0.42], [0.07, -0.42], [0.04, -0.1], [-0.12, -0.08], [-0.12, -0.42], [-0.17, -0.42], [-0.19, -0.12], [-0.22, -0.42], [-0.27, -0.42], [-0.27, -0.02], [-0.34, 0.06]], '#5fd878');
    g.restore();
    write(g, 'MENTHOL \u25B8 MORE MENTHOL', 0, -0.68, 0.072, '#eef4f0');
  });
  const side = matte(0x0a2a1c, { emissive: 0x041008 });
  add(new THREE.BoxGeometry(0.135, 0.215, 0.05), [side, side, side, side, matte(0xffffff, { map: front, emissive: 0x303030 }), side], pack, V(0, 0.1075, 0));
  add(new THREE.BoxGeometry(0.135, 0.012, 0.05), gold, pack, V(0, 0.216, 0)); // foil, the lid flipped back
  add(new THREE.BoxGeometry(0.135, 0.06, 0.008), side, pack, V(0, 0.243, -0.035)).rotation.x = -0.35;
  for (const [x, up] of [[-0.035, 0.02], [0.0, 0.045], [0.035, 0.008]]) {
    stick(0.0135, 0.0135, 0.05, 0.225 + up, matte(0xf4f1e8, { emissive: 0x2b2a24 }), pack).position.x = x;
    stick(0.0138, 0.0138, 0.022, 0.261 + up, matte(0xd28f45, { emissive: 0x241608 }), pack).position.x = x;
  }
  dash.add(pack);
  const onDash = { beer: beer.clone(), cart: cart.clone(), bar: geek.clone(), joint: joint.clone() };
  onDash.cart.getObjectByName('count').visible = false;
  onDash.joint.getObjectByName('burnt').visible = false;
  for (const o of [...onDash.joint.getObjectByName('burnt').children]) if (o.name === 'ember') o.removeFromParent(); // nothing on the dash is lit
  onDash.joint.getObjectByName('twist').visible = true;
  dash.add(...Object.values(onDash));

  // what you breathe out: clouds from your mouth, just under the picture, rolling up and away
  const cloud = painting(1, 1, 0, 0, (g) => {
    for (let i = 0; i < 46; i++) {
      const angle = chance() * Math.PI * 2, far = 0.28 * Math.sqrt(chance()), r = 0.08 + 0.14 * chance();
      const x = Math.cos(angle) * far, y = Math.sin(angle) * far, soft = g.createRadialGradient(x, y, 0, x, y, r);
      soft.addColorStop(0, 'rgba(232,236,244,0.34)'); soft.addColorStop(1, 'rgba(232,236,244,0)');
      disc(g, x, y, r, soft);
    }
  });
  const clouds = Array.from({ length: 60 }, () => {
    const m = add(new THREE.PlaneGeometry(1, 1), lit(0xffffff, { map: cloud, transparent: true, depthWrite: false }), cabin);
    m.layers.set(3); // soft, so left out of the cabin's sharpness mask
    m.material.userData.cab = false;
    m.visible = false;
    return { m, age: 1, life: 1 };
  });
  // what the Geek Bar can do besides a plain cloud: rings, and a ghost that is blown out and pulled back in
  const hoop = painting(1, 1, 0, 0, (g) => {
    for (const [width, alpha] of [[0.2, 0.14], [0.13, 0.3], [0.065, 0.75]]) {
      g.beginPath(); g.arc(0, 0, 0.36, 0, Math.PI * 2);
      g.lineWidth = width; g.strokeStyle = `rgba(236,240,248,${alpha})`; g.stroke();
    }
  });
  const puff = (map) => {
    const m = add(new THREE.PlaneGeometry(1, 1), lit(0xffffff, { map, transparent: true, depthWrite: false }), cabin);
    m.layers.set(3);
    m.material.userData.cab = false;
    m.visible = false;
    return m;
  };
  const rings = Array.from({ length: 10 }, () => puff(hoop)), ghost = Array.from({ length: 5 }, () => puff(cloud));
  let ringsLeft = 0, ringDue = 0, ringNext = 0, haunt = 9;
  const tricks = (dt) => {
    if (ringsLeft > 0 && (ringDue -= dt) <= 0) {
      ringDue = 0.42;
      ringsLeft--;
      const ring = rings[ringNext++ % rings.length];
      ring.userData = { age: 0, x: (Math.random() - 0.5) * 0.2 };
    }
    for (const ring of rings) {
      const d = ring.userData, share = (d.age += dt) / 2.4;
      ring.visible = share < 1;
      if (!ring.visible) continue;
      const slow = 1 - Math.exp(-d.age * 1.4), size = (0.09 + 0.4 * slow) * (0.8 + hit * 0.035);
      place(ring, d.x * slow, -0.86 + 0.72 * slow + d.age * 0.04, 0.55, size);
      ring.scale.y *= 0.82; // seen a little from below
      ring.rotation.z = d.x;
      ring.material.opacity = Math.min(1, share * 9) * (1 - share * share);
    }
    // out for the first six tenths, hangs, then drawn back into your mouth
    const before = haunt;
    haunt += dt;
    const out = haunt < 0.6 ? 1 - (1 - haunt / 0.6) ** 2 : haunt < 0.95 ? 1 : Math.max(0, 1 - ((haunt - 0.95) / 0.55) ** 2);
    ghost.forEach((m, i) => {
      m.visible = haunt < 1.5;
      if (!m.visible) return;
      const size = (0.1 + 0.3 * out) * (0.8 + hit * 0.05), a = i * 2.4 + haunt * 1.5, apart = i ? 0.07 * out : 0;
      place(m, Math.cos(a) * apart, -1.0 + 0.62 * out + Math.sin(a) * apart, 0.55, size);
      m.material.opacity = Math.min(0.85, haunt * 8);
    });
    if (before < 1.5 && haunt >= 1.5) breath = 0.6; // what is left comes out plain
  };
  let breath = 0, hit = 4, due = 0, next = 0, wasDrawing = false, wasLifted = false, drew = 0;
  const breathe = (dt, lifted, drawing, puffing, smokes, kind, asked) => {
    if (drawing) drew += dt;
    // hit is its weight in seconds of pull: a vape's is timed, a cigarette or joint takes its usual drag
    if (wasDrawing && !drawing) {
      hit = drew;
      drew = 0;
      const trick = kind === 'bar' ? asked || ['plain', 'rings', 'ghost'][Math.floor(Math.random() * 3)] : 'plain';
      if (trick === 'rings') { ringsLeft = Math.min(rings.length, 2 + Math.round(hit * 0.55)); ringDue = 0; }
      else if (trick === 'ghost') haunt = 0;
      else breath = 0.4 + hit * 0.32;
    }
    tricks(dt);
    if (!drawing && wasLifted && !lifted && puffing) { hit = smokes; breath = 0.4 + hit * 0.32; }
    wasDrawing = drawing; wasLifted = lifted;
    if (breath > 0) {
      breath -= dt;
      for (due += dt * (4 + hit * 1.5); due >= 1; due--) {
        const c = clouds[next++ % clouds.length];
        Object.assign(c, { big: 0.55 + hit * 0.06, age: 0, life: 1.8 + chance() * 1.2, x: (chance() - 0.5) * 0.16, vx: (chance() - 0.5) * 0.5, vy: 0.3 + 0.45 * chance(), spin: (chance() - 0.5) * 1.2, turn: chance() * 6 });
      }
    }
    for (const c of clouds) {
      c.age += dt;
      const share = c.age / c.life;
      c.m.visible = share < 1;
      if (!c.m.visible) continue;
      const slow = 1 - Math.exp(-c.age * 1.3); // blown out fast, then hanging
      place(c.m, c.x + c.vx * slow, -1.02 + c.vy * slow * 1.25 + c.age * 0.05, 0.5, (0.14 + 0.85 * slow) * c.big);
      c.m.rotation.z = c.turn + c.spin * c.age;
      c.m.material.opacity = Math.min(0.82, 0.45 + c.big * 0.25) * Math.min(1, share * 8) * (1 - share);
    }
  };

  const bake = (group) => {
    group.updateMatrixWorld(true);
    const home = group.matrixWorld.clone().invert(), lots = new Map(), done = [];
    group.traverseVisible((o) => {
      if (!o.isMesh || Array.isArray(o.material) || o.material.transparent) return; // glass and prints keep their order
      const flat = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
      flat.applyMatrix4(home.clone().multiply(o.matrixWorld));
      if (!lots.has(o.material)) lots.set(o.material, []);
      lots.get(o.material).push(flat);
      done.push(o);
    });
    for (const o of done) o.removeFromParent();
    for (const [material, list] of lots) add(mergeGeometries(list), material, group);
  };
  for (const thing of [...hands, onDash.beer, onDash.cart, onDash.bar, pack]) bake(thing);

  // show something so that it lands at x, y on screen, this big
  const place = (object, x, y, z, size) => { object.position.copy(at(x, y, z)); object.scale.setScalar(size * shrink(z)); };
  const grip = new THREE.Vector3();
  place(pack, 0.6, -0.375, 0.1, 1.1);
  place(onDash.beer, 0.82, -0.375 + 0.47 * 0.42, 0.1, 0.42);
  place(onDash.cart, 1.02, -0.375 + 0.3125 * 0.64, 0.1, 0.64); // 0.3125: the end of its battery, which it stands on
  onDash.cart.scale.x *= 0.85;
  onDash.cart.scale.z *= 0.85;
  place(onDash.bar, 1.17, -0.375 + 0.41 * 0.76, 0.1, 0.76);
  place(onDash.joint, 0.99, -0.355, 0.14, 0.62);
  onDash.cart.rotation.z = onDash.bar.rotation.z = Math.PI;
  onDash.joint.rotation.z = -Math.PI / 2 + 0.12;
  // how each sits in your hand when you are not using it: where its mouth end is, from the fist, and its lean
  // each drag eats a quarter of what is left to smoke; at the filter, the next one you light is fresh
  const burn = { cig: 0, joint: 0 }, drag = { cig: 0, joint: 0 }, worn = { cig: -1, joint: -1 };
  const wear = () => {
    if (worn.cig !== burn.cig) {
      const left = 1 - 0.85 * burn.cig, paper = cig.getObjectByName('body');
      paper.scale.y = left;
      paper.position.y = -0.1 + 0.15 * left; // the filter end stays put
      cig.getObjectByName('burnt').position.y = -0.3 * (1 - left);
      worn.cig = burn.cig;
    }
    if (Math.abs(worn.joint - burn.joint) > 0.01 || (burn.joint === 0 && worn.joint !== 0)) {
      const left = 1 - 0.85 * burn.joint, wide = 0.021 + 0.026 * left; // a cone: narrower where it has burned to
      const shape = new THREE.CylinderGeometry(wide, 0.021, 0.36 * left, 32);
      jointPaper.geometry.dispose();
      for (const thing of [joint, onDash.joint]) {
        const paper = thing.getObjectByName('body'), end = thing.getObjectByName('burnt');
        paper.geometry = shape;
        paper.position.y = -0.145 + 0.18 * left;
        end.scale.set(wide / 0.047, 1, wide / 0.047);
        end.position.y = -0.36 * (1 - left);
      }
      worn.joint = burn.joint;
    }
  };
  const smokeDown = (which, remaining, dt) => {
    if (remaining > 0) {
      if (!drag[which]) { // a new drag
        if (burn[which] > 0.99) burn[which] = 0;
        drag[which] = 0.25 / remaining;
      }
      burn[which] = Math.min(1, burn[which] + drag[which] * dt);
    } else drag[which] = 0;
  };
  const HELD = { cig: { x: 0, y: 0.13, z: 1.0, size: 0.95 }, cart: { x: -0.06, y: 0.33, z: 2.85, size: 0.85 }, bar: { x: -0.03, y: 0.27, z: 2.95, size: 0.95 }, joint: { x: -0.02, y: -0.1, z: 0.35, size: 1 } };
  const items = { cig, cart, bar: geek, joint };
  let turn = 0, raised = 0, inside = false;
  const last = {};
  return {
    // a new run starts with clear air and nothing in your mouth
    reset() {
      Object.assign(last, { smoking: 0, toking: 0, sipping: 0, secs: 0, blinker: false, trick: null, dark: false });
      for (const c of clouds) { c.age = c.life; c.m.visible = false; }
      for (const m of [...rings, ...ghost]) { m.visible = false; m.userData.age = 9; }
      breath = drew = ringsLeft = 0;
      burn.cig = burn.joint = drag.cig = drag.joint = 0;
      wear();
      haunt = 9;
      wasDrawing = wasLifted = false;
    },
    set visible(on) {
      inside = room.visible = on;
      hands[1].visible = on || raised > 0.05; // switched while paused, when update() does not run
      smoke.visible &&= hands[1].visible;
    },
    power(on) { hemi.intensity = on ? 1.5 : 0; lamp.intensity = on ? 1.8 : 0; }, // off in a blackout
    // hands: -1 full left to 1 full right
    update(changes = {}) {
      const { hands: steer = 0, speed = 0, rpm = 900, boost = 1, smoking = 0, toking = 0, sipping = 0, hold = null, secs = 0, blinker = false, trick = null, dark = false, now = 0, dt = 0 } = Object.assign(last, { dt: 0 }, changes);
      const k = DEPTH * Math.tan((camera.fov * Math.PI) / 360);
      cabin.position.z = -DEPTH;
      // narrow screens squeeze in to keep the door mirror; past about 16:9 the cabin stretches to reach the sides
      cabin.scale.set(k * (camera.aspect < 4 / 3 ? camera.aspect / (4 / 3) : Math.max(1, camera.aspect / 1.75)), k, DEPTH * PERSPECTIVE);
      turn = -steer * 1.5;
      wheel.rotation.z = turn;
      const values = { speed, rpm: rpm / 1000, boost };
      DIALS.forEach((d, i) => { needles[i].rotation.z = angle(values[d.key] / d.max); });
      // the right hand leaves the wheel and brings it to your face
      const drinking = sipping > 0, puffing = smoking > 0 || toking > 0;
      const pen = hold === 'cart' || hold === 'bar';
      const drawing = pen && toking > 0; // held to your lips for the whole hit
      const holding = inside && !!hold && !drinking && !(smoking > 0); // the right hand keeps it, off the wheel
      const kind = smoking > 0 ? 'cig' : (holding || toking > 0) && hold ? hold : 'cig';
      const held = smoking > 0 ? null : HELD[kind]; // lit, a cigarette sits as it always has
      const lifting = drinking || drawing || (puffing && Math.sin(now * 0.0021) > -0.2);
      raised = dt ? raised + (Number(lifting) - raised) * Math.min(1, 6 * dt) : Number(lifting);
      const mix = (from, to) => from + (to - from) * raised;
      const on = { x: 0, y: 0, z: 0 };
      hands.forEach((hand, i) => {
        const home = Math.PI * (i ? 0.13 : 0.87), a = home + Math.max(-0.75, Math.min(0.75, turn));
        grip.set(Math.cos(a) * R, Math.sin(a) * R, 0).applyEuler(column.rotation).multiplyScalar(column.scale.x).add(column.position);
        let x = grip.x / shrink(grip.z), y = grip.y / shrink(grip.z), z = grip.z, size = 1;
        if (i && holding) [x, y, z, size] = [0.33, -0.8, 0.55, 1.15];
        if (i) {
          // beside what it holds: low for a cigarette, up the battery for a cart, round the bottle for a beer
          [x, y, z] = [mix(x, drinking ? 0.17 : 0.15), mix(y, drinking ? -0.58 : drawing ? -0.74 : -0.88), mix(z, 0.62)];
          size = mix(size, drinking ? 1.4 : 1.5); // nearer your eyes, so bigger
          Object.assign(on, { x, y, z });
          hand.visible = inside || raised > 0.05;
        }
        place(hand, x, y, z, size);
      });
      smoke.visible = holding || (puffing && !drinking && (inside || raised > 0.05));
      for (const [name, item] of Object.entries(items)) item.visible = name === kind;
      glow.material.opacity = drawing ? 0.75 + 0.25 * Math.sin(now * 0.02) : 0.15;
      smokeDown('cig', smoking, dt);
      smokeDown('joint', kind === 'joint' ? toking : 0, dt);
      wear();
      cigEnd.visible = smoking > 0 || burn.cig > 0; // a new one has no ash on it
      burnt.visible = toking > 0 || burn.joint > 0;
      twist.visible = !burnt.visible;
      onDash.joint.getObjectByName('burnt').visible = burn.joint > 0;
      onDash.joint.getObjectByName('twist').visible = !burn.joint;
      // in the fingers until you use it, then in your mouth, which is just under the bottom of the picture:
      // the far end points away down the road
      const from = held ? { x: on.x + held.x, y: on.y + held.y, z: on.z + 0.08, lean: held.z, size: held.size } : { x: on.x + 0.05, y: on.y + 0.04, z: on.z + 0.08, lean: 1.2, size: 0.7 };
      place(smoke, mix(from.x, MOUTH.x), mix(from.y, MOUTH.y), mix(from.z, MOUTH.z), mix(from.size, 1.7));
      smoke.rotation.set(mix(0, pen ? -0.65 : -0.95), 0, mix(from.lean, -0.07)); // a vape tips less, to show its screen
      // the seconds of this hit, up to 12; a blinker flashes there for a few seconds more
      const full = blinker && secs >= 11.9 && secs < 15;
      count(full ? (Math.floor(now / 180) % 2 ? '' : '12') : toking > 0 ? String(Math.min(12, Math.floor(secs))) : '0');
      cartCount.rotation.z = geekCount.rotation.z = drawing ? 0 : Math.PI; // upright, whichever end is up
      geekCount.visible = kind === 'bar' && (drawing || full);
      breathe(dt, raised > 0.5, drawing, puffing && !drinking, kind === 'joint' ? 6 : 3, kind, trick);
      freshener.rotation.z = Math.sin(now / 640) * 0.07 + Math.sin(now / 190) * 0.012;
      // whatever is in your hand is not on the dash
      dash.visible = !!hold;
      onDash.beer.visible = !bottle.visible;
      for (const name of ['cart', 'bar', 'joint']) onDash[name].visible = !(smoke.visible && kind === name);
      const holdsBeer = holding && hold === 'beer';
      bottle.visible = holdsBeer || (drinking && raised > 0.02);
      // the lip in your mouth, the bottom of it up in front of your eyes
      place(bottle, mix(on.x - 0.05, MOUTH.x), mix(on.y + 0.4, MOUTH.y), mix(on.z, MOUTH.z), mix(0.6, 1.3));
      bottle.rotation.set(mix(0, -0.75), 0, mix(0, 3.04));
      for (const ember of embers) {
        ember.visible = puffing; // unlit while you only hold it
        ember.material.opacity = 0.6 + 0.4 * Math.sin(now * 0.012);
      }
      puffs.forEach((p, i) => {
        p.visible = !drawing && puffing; // nothing comes off a vape until you breathe out
        const age = (now * 0.00035 + i / puffs.length) % 1;
        p.position.set(Math.sin(age * 5 + i) * 0.08, 0.5 + age * 0.62 - 0.26 * burn[kind === 'joint' ? 'joint' : 'cig'], 0);
        p.scale.setScalar(0.4 + age * 2.2);
        p.material.opacity = 0.5 * (1 - age);
      });
      if (dark) for (const m of [...puffs, ...rings, ...ghost, ...clouds.map((c) => c.m)]) m.visible = false; // no smoke in a blackout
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
