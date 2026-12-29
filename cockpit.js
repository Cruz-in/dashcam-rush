// The driver's seat: a 3D cabin held in front of the camera, with a wheel and hands that turn, gauges that
// move, mirrors that really look back, and whatever is in your right hand.
// x, y are where a thing shows, in half-screen-heights from the middle of the picture; z comes toward you.
import * as THREE from 'three';

const DEPTH = 1.5, PPU = 480; // how far off the cabin sits; canvas pixels per half-screen-height
const PERSPECTIVE = 0.78;     // tan of half the usual field of view
const shrink = (z) => 1 - PERSPECTIVE * z; // what a size at depth z is multiplied by, to show at its x, y size
const at = (x, y, z) => new THREE.Vector3(x * shrink(z), y * shrink(z), z);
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
  bar(at(WHEEL.x, WHEEL.y, WHEEL.z - 0.05), at(WHEEL.x, -1.0, -0.15), 0.09, 0.11, black); // column

  // a hand closed round the rim, its arm running off the bottom of the picture. side: -1 left, 1 right
  const skin = matte(0xc08660), knuckle = matte(0xae7450), sleeve = matte(0x232838);
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const hands = [-1, 1].map((side) => {
    const hand = new THREE.Group();
    (side < 0 ? room : cabin).add(hand); // the right one also shows on the dashcam when it is busy
    add(new THREE.SphereGeometry(1, 20, 14).scale(0.075, 0.105, 0.055), skin, hand, V(side * 0.055, -0.005, 0.015));
    const finger = new THREE.TorusGeometry(0.066, 0.022, 8, 18, Math.PI * 1.15).rotateX(Math.PI / 2);
    for (let i = 0; i < 4; i++) {
      const y = 0.072 - i * 0.045;
      add(finger, i % 2 ? skin : knuckle, hand, V(0, y, 0));
      add(new THREE.SphereGeometry(0.022, 8, 6), skin, hand, V(-side * 0.059, y, -0.03)); // fingertip
    }
    bar(V(side * 0.07, -0.06, 0.03), V(-side * 0.035, 0.0, 0.085), 0.033, 0.024, skin, hand); // thumb
    bar(V(side * 0.07, -0.07, 0.01), V(side * 0.2, -0.38, 0.06), 0.06, 0.075, skin, hand);
    bar(V(side * 0.18, -0.33, 0.055), V(side * 0.38, -1.05, 0.12), 0.092, 0.13, sleeve, hand);
    return hand;
  });

  // what the free hand holds. All of it swings up to your face, whichever view you are in
  const smoke = new THREE.Group(), cig = new THREE.Group(), joint = new THREE.Group(), bottle = new THREE.Group();
  cabin.add(smoke, bottle);
  smoke.add(cig, joint);
  const stick = (top, bottom, h, y, material, parent) => add(new THREE.CylinderGeometry(top, bottom, h, 16), material, parent, V(0, y, 0));
  stick(0.025, 0.025, 0.3, 0.05, matte(0xf2efe6, { emissive: 0x38362f }), cig);
  stick(0.026, 0.026, 0.13, -0.165, matte(0xd08c42, { emissive: 0x2a1a08 }), cig);
  stick(0.022, 0.025, 0.035, 0.215, matte(0x77726b), cig);
  stick(0.047, 0.02, 0.36, 0.035, matte(0xe6dfc4, { emissive: 0x302d22 }), joint); // cone-rolled
  stick(0.021, 0.019, 0.08, -0.185, matte(0xb99a6a), joint);
  stick(0.02, 0.047, 0.04, 0.235, matte(0x5d6b34), joint);
  const embers = [cig, joint].map((parent) => add(new THREE.SphereGeometry(0.024, 14, 10), lit(0xff6a1a, { transparent: true }), parent, V(0, parent === cig ? 0.238 : 0.262, 0)));
  const puffs = Array.from({ length: 7 }, () => add(new THREE.PlaneGeometry(0.26, 0.26), picture(0.26, 0.26, (g) => { // soft-edged, or they look like coins
    const s = g.createRadialGradient(0, 0, 0, 0, 0, 0.13);
    s.addColorStop(0, 'rgba(200,204,216,1)');
    s.addColorStop(1, 'rgba(200,204,216,0)');
    disc(g, 0, 0, 0.13, s);
  }, { depthWrite: false }), smoke));
  // a bottle of beer, neck up; it tips over to drink
  const profile = [[0, -0.47], [0.13, -0.47], [0.14, -0.43], [0.14, 0.08], [0.128, 0.17], [0.062, 0.28], [0.048, 0.34], [0.047, 0.45], [0.056, 0.46], [0.056, 0.48], [0, 0.48]];
  add(new THREE.LatheGeometry(profile.map(([x, y]) => new THREE.Vector2(x, y)), 40), gloss(0x7a3a0a, 120, { specular: 0xffdca8, emissive: 0x1c0a00, transparent: true, opacity: 0.93 }), bottle);
  add(new THREE.CylinderGeometry(0.1425, 0.1425, 0.29, 40, 1, true, Math.PI), matte(0xffffff, { emissive: 0x222018, map: painting(0.9, 0.29, 0, 0, (g) => {
    g.fillStyle = '#e8d9a8'; g.fillRect(-0.45, -0.145, 0.9, 0.29);
    g.fillStyle = '#b3261e'; g.fillRect(-0.45, 0.09, 0.9, 0.025);
    write(g, 'BEER', 0, 0.01, 0.1, '#4a2408');
    write(g, 'NIGHT LAGER', 0, -0.085, 0.032, '#4a2408');
  }) }), bottle, V(0, -0.15, 0));
  add(new THREE.CylinderGeometry(0.06, 0.06, 0.045, 24), gloss(0xc9a94a, 100), bottle, V(0, 0.485, 0));

  // show something so that it lands at x, y on screen, this big
  const place = (object, x, y, z, size) => { object.position.copy(at(x, y, z)); object.scale.setScalar(size * shrink(z)); };
  const grip = new THREE.Vector3();
  let turn = 0, raised = 0, inside = false;
  return {
    set visible(on) {
      inside = room.visible = on;
      hands[1].visible = on || raised > 0.05; // switched while paused, when update() does not run
      smoke.visible &&= hands[1].visible;
    },
    power(on) { hemi.intensity = on ? 1.5 : 0; lamp.intensity = on ? 1.8 : 0; }, // off in a blackout
    // hands: -1 full left to 1 full right
    update({ hands: steer = 0, speed = 0, rpm = 900, boost = 1, smoking = 0, toking = 0, sipping = 0, now = 0, dt = 0 } = {}) {
      const k = DEPTH * Math.tan((camera.fov * Math.PI) / 360);
      cabin.position.z = -DEPTH;
      cabin.scale.set(k * Math.min(1, camera.aspect / (4 / 3)), k, DEPTH * PERSPECTIVE); // narrow screens keep the door mirror
      turn = -steer * 1.5;
      wheel.rotation.z = turn;
      const values = { speed, rpm: rpm / 1000, boost };
      DIALS.forEach((d, i) => { needles[i].rotation.z = angle(values[d.key] / d.max); });
      // the right hand leaves the wheel and brings it to your face
      const drinking = sipping > 0, puffing = smoking > 0 || toking > 0;
      const lifting = drinking || (puffing && Math.sin(now * 0.0021) > -0.2);
      raised = dt ? raised + (Number(lifting) - raised) * Math.min(1, 6 * dt) : Number(lifting);
      const mix = (from, to) => from + (to - from) * raised;
      const on = { x: 0, y: 0, z: 0 };
      hands.forEach((hand, i) => {
        const home = Math.PI * (i ? 0.13 : 0.87), a = home + Math.max(-0.75, Math.min(0.75, turn));
        grip.set(Math.cos(a) * R, Math.sin(a) * R, 0).applyEuler(column.rotation).multiplyScalar(column.scale.x).add(column.position);
        let x = grip.x / shrink(grip.z), y = grip.y / shrink(grip.z), z = grip.z, size = 1;
        if (i) {
          [x, y, z] = [mix(x, drinking ? 0.34 : 0.2), mix(y, drinking ? -0.5 : -0.72), mix(z, 0.25)];
          size = mix(1, drinking ? 1.5 : 1.7); // nearer your eyes, so bigger
          Object.assign(on, { x, y, z });
          hand.visible = inside || raised > 0.05;
        }
        place(hand, x, y, z, size);
      });
      smoke.visible = puffing && !drinking && (inside || raised > 0.05);
      cig.visible = !(toking > 0);
      joint.visible = toking > 0;
      // in the fingers on the way up, then between your lips at the bottom of the picture
      place(smoke, mix(on.x - 0.1, 0.02), mix(on.y + 0.1, -0.74), mix(on.z + 0.08, 0.35), mix(0.7, 1.7));
      smoke.rotation.set(mix(0, -0.35), 0, mix(1.2, -0.28));
      bottle.visible = drinking && raised > 0.02;
      // neck down to your mouth, the bottom of it up in front of your eyes
      place(bottle, mix(on.x - 0.05, 0.16), mix(on.y + 0.12, -0.3), mix(on.z, 0.25), mix(0.6, 1.25));
      bottle.rotation.set(mix(0, -0.45), 0, mix(0, 2.75));
      for (const ember of embers) ember.material.opacity = 0.6 + 0.4 * Math.sin(now * 0.012);
      puffs.forEach((p, i) => {
        const age = (now * 0.00035 + i / puffs.length) % 1;
        p.position.set(Math.sin(age * 5 + i) * 0.08, 0.26 + age * 0.62, 0);
        p.scale.setScalar(0.4 + age * 2.2);
        p.material.opacity = 0.5 * (1 - age);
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
