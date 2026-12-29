// Car bodies built from smooth cross-sections (no model files). Forward is -z.
// Each kind of car is built once; every car of that kind shares the same shapes.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { TessellateModifier } from 'three/addons/modifiers/TessellateModifier.js';
import { bakeGeometries } from './bake.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const std = (color, roughness, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness });
const lit = (color, strength) => new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(strength) });
export const coat = (color) => new THREE.MeshPhysicalMaterial({ color, metalness: 0.6, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.05, envMapIntensity: 1.4, vertexColors: true });

export const MATERIALS = {
  glass: new THREE.MeshPhysicalMaterial({ color: 0x0a111c, metalness: 0.9, roughness: 0.04, envMapIntensity: 1.6 }),
  dark: std(0x0b0b0e, 0.75),
  chrome: std(0xd2d6de, 0.2, 1),
  trailer: std(0x9aa0aa, 0.45, 0.6),
  tail: lit(0xff0614, 1.9),
  head: lit(0xfff1d6, 4),
  marker: lit(0xff8a00, 2),
  plate: std(0xe8e4d4, 0.6),
};
for (const name of ['dark', 'chrome', 'trailer']) MATERIALS[name].vertexColors = true; // carry the baked shading
const amber = lit(0xffa000, 5);
// vehicle lights: the only things still drawn when a tunnel blacks out
for (const m of [MATERIALS.tail, MATERIALS.head, MATERIALS.marker, amber]) m.userData.lamp = true;
const blinkerShape = new THREE.SphereGeometry(0.085, 10, 8);

// ---- shape helpers ----
// a smooth curve through [z, value] points, read by z
function curve(points) {
  const line = new THREE.SplineCurve(points.map(([z, v]) => new THREE.Vector2(z, v))).getPoints(points.length * 12);
  return (z) => {
    let i = 1;
    while (i < line.length - 1 && line[i].x < z) i++;
    const a = line[i - 1], b = line[i];
    return a.y + (b.y - a.y) * THREE.MathUtils.clamp((z - a.x) / (b.x - a.x || 1), 0, 1);
  };
}

// a skin stretched over rounded cross-sections running nose to tail
function loft({ from, to, half, bottom, top, tuck = 0.12, square = 4, rings = 64, around = 32 }) {
  const position = [], index = [];
  for (let i = 0; i <= rings; i++) {
    const z = from + ((to - from) * i) / rings;
    const w = half(z), b = bottom(z), t = Math.max(b + 0.01, top(z));
    for (let j = 0; j < around; j++) {
      const a = (j / around) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
      const x = Math.sign(c) * Math.abs(c) ** (2 / square) * w;
      const y = Math.sign(s) * Math.abs(s) ** (2 / square);
      position.push(x * (1 - tuck * Math.max(0, y) ** 2), (b + t) / 2 + (y * (t - b)) / 2, z);
    }
  }
  for (let i = 0; i < rings; i++) {
    for (let j = 0; j < around; j++) {
      const a = i * around + j, b = i * around + ((j + 1) % around);
      index.push(a, b, a + around, b, b + around, a + around);
    }
  }
  // close both ends
  for (const [ring, z, flip] of [[0, from, true], [rings, to, false]]) {
    const center = position.length / 3;
    position.push(0, (bottom(z) + Math.max(bottom(z), top(z))) / 2, z);
    for (let j = 0; j < around; j++) {
      const a = ring * around + j, b = ring * around + ((j + 1) % around);
      index.push(...(flip ? [center, b, a] : [center, a, b]));
    }
  }
  const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

const at = (geometry, x, y, z, rx = 0, ry = 0, rz = 0) => {
  geometry.rotateX(rx).rotateY(ry).rotateZ(rz).translate(x, y, z);
  return geometry;
};
const rounded = (w, h, d, r, x, y, z) => at(new RoundedBoxGeometry(w, h, d, 2, r), x, y, z);
const tube = (points, radius) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p))), 20, radius, 8);

// merge into one shape per material, so a whole car is only a handful of draws,
// then bake the soft shadows in seams, arches and underneath
const SHADED = ['paint', 'dark', 'chrome', 'trailer'];
function pack(parts, ground = true) {
  const merged = Object.entries(parts).map(([name, list]) => {
    const flat = list.map((g) => {
      const n = g.index ? g.toNonIndexed() : g;
      for (const key of Object.keys(n.attributes)) if (key !== 'position' && key !== 'normal') n.deleteAttribute(key);
      return n;
    });
    let shape = mergeGeometries(flat);
    if (name === 'trailer') shape = new TessellateModifier(0.3, 8).modify(shape); // big flat walls need more points
    return [name, shape];
  });
  bakeGeometries(merged.map(([, g]) => g), { cell: 0.05, reach: 0.55, ground });
  for (const [name, g] of merged) {
    g.deleteAttribute('baked'); // no colored lights on cars
    if (!SHADED.includes(name)) g.deleteAttribute('color');
  }
  return merged;
}
const assemble = (packed, paint, group = new THREE.Group()) => {
  for (const [name, geometry] of packed) group.add(new THREE.Mesh(geometry, name === 'paint' ? paint : MATERIALS[name]));
  return group;
};

// ---- wheels: rounded tire, dished five-spoke rim, brake disc ----
function wheelParts(radius, width, side) {
  const profile = [[0.64, -0.5], [0.86, -0.5], [0.97, -0.38], [1, -0.2], [1, 0.2], [0.97, 0.38], [0.86, 0.5], [0.64, 0.5]]
    .map(([r, y]) => new THREE.Vector2(r * radius, y * width));
  const axle = (g) => g.rotateZ(-side * Math.PI / 2); // lathe axis to x, face outward
  const dark = [axle(new THREE.LatheGeometry(profile, 36)), axle(new THREE.CylinderGeometry(radius * 0.6, radius * 0.6, width * 0.3, 24))];
  const lip = new THREE.TorusGeometry(radius * 0.65, radius * 0.045, 8, 36).rotateY(Math.PI / 2).translate(side * width * 0.46, 0, 0);
  const disc = axle(new THREE.CylinderGeometry(radius * 0.46, radius * 0.46, width * 0.06, 24)).translate(side * width * 0.2, 0, 0);
  const hub = axle(new THREE.CylinderGeometry(radius * 0.15, radius * 0.19, width * 0.14, 16)).translate(side * width * 0.44, 0, 0);
  const chrome = [lip, disc, hub];
  for (let i = 0; i < 5; i++) {
    for (const offset of [-0.13, 0.13]) {
      const spoke = new THREE.BoxGeometry(width * 0.09, radius * 0.52, radius * 0.075).translate(0, radius * 0.39, 0);
      chrome.push(spoke.rotateX((i / 5) * Math.PI * 2 + offset).translate(side * width * 0.42, 0, 0));
    }
  }
  return { dark, chrome };
}

// ---- bodies ----
const KINDS = {
  sedan: {
    half: 2.25, wide: 0.92, wheel: 0.34, axles: [-1.42, 1.38], lamp: 0.72,
    top: [[-2.25, 0.62], [-2.05, 0.76], [-1.2, 0.9], [-0.7, 0.96], [0.9, 1.0], [1.75, 1.02], [2.15, 0.98], [2.25, 0.8]],
    roof: [[-1.0, 0.94], [-0.45, 1.28], [-0.05, 1.43], [0.55, 1.45], [1.05, 1.34], [1.65, 0.98]],
  },
  suv: {
    half: 2.4, wide: 1.0, wheel: 0.4, axles: [-1.55, 1.5], lamp: 0.95,
    top: [[-2.4, 0.82], [-2.15, 1.0], [-1.25, 1.12], [-0.8, 1.18], [1.2, 1.18], [2.3, 1.14], [2.4, 0.95]],
    roof: [[-1.1, 1.14], [-0.55, 1.62], [-0.1, 1.82], [1.5, 1.82], [2.05, 1.7], [2.32, 1.14]],
  },
  coupe: {
    half: 2.25, wide: 0.94, wheel: 0.35, axles: [-1.4, 1.4], lamp: 0.66,
    top: [[-2.25, 0.5], [-2.0, 0.66], [-1.2, 0.82], [-0.6, 0.9], [0.9, 0.98], [1.7, 1.0], [2.15, 0.94], [2.25, 0.75]],
    roof: [[-0.85, 0.87], [-0.25, 1.17], [0.2, 1.28], [0.65, 1.24], [1.15, 1.1], [1.6, 0.96]],
  },
};

function bodyParts(kind) {
  const { half, wide, wheel, axles, lamp, top, roof } = KINDS[kind];
  const topAt = curve(top), roofAt = curve(roof);
  const width = curve([[-half, wide * 0.72], [-half + 0.22, wide * 0.93], [-half + 0.8, wide], [-0.2, wide * 0.97], [half - 0.8, wide], [half - 0.15, wide * 0.93], [half, wide * 0.8]]);
  const arch = wheel + 0.07;
  const under = (z) => {
    let y = z < -half + 0.3 || z > half - 0.3 ? 0.34 : 0.22;
    for (const a of axles) if (Math.abs(z - a) < arch) y = Math.max(y, wheel + Math.sqrt(arch * arch - (z - a) ** 2));
    return y;
  };
  const parts = { paint: [], glass: [], dark: [], chrome: [], tail: [], head: [], plate: [] };

  parts.paint.push(loft({ from: -half, to: half, half: width, bottom: under, top: topAt, rings: 72 }));

  // glasshouse, with a painted roof panel and pillars over it
  const first = roof[0][0], last = roof[roof.length - 1][0];
  const cabinWide = (z) => width(z) * 0.9;
  parts.glass.push(loft({ from: first, to: last, half: cabinWide, bottom: (z) => topAt(z) - 0.05, top: roofAt, tuck: 0.3, square: 5 }));
  const roofFrom = roof[2][0] - 0.1, roofTo = roof[roof.length - 2][0] - (kind === 'suv' ? 0 : 0.25);
  parts.paint.push(loft({ from: roofFrom, to: roofTo, half: (z) => cabinWide(z) * 0.72, bottom: (z) => roofAt(z) - 0.05, top: (z) => roofAt(z) + 0.015, tuck: 0.2, rings: 20 }));
  for (const s of [-1, 1]) {
    const edge = (z, lift = 0) => [s * cabinWide(z) * 0.73, roofAt(z) + lift - 0.02, z];
    parts.paint.push(tube([[s * cabinWide(first) * 0.97, topAt(first), first], [s * cabinWide(roof[1][0]) * 0.83, roofAt(roof[1][0]) - 0.04, roof[1][0]], edge(roofFrom)], 0.035));
    parts.paint.push(tube([edge(roofTo), [s * cabinWide(last) * 0.94, topAt(last), last - 0.08]], 0.05));
    parts.dark.push(tube([[s * cabinWide(0.3) * 0.99, topAt(0.3) - 0.02, 0.3], [s * cabinWide(0.3) * 0.74, roofAt(0.3) - 0.04, 0.3]], 0.035)); // B pillar
    // window line, sill, door mirrors, handles, door gaps
    parts.chrome.push(tube([first, (first + last) / 2, last].map((z) => [s * cabinWide(z) * 1.005, topAt(z) + 0.015, z]), 0.012));
    parts.dark.push(rounded(0.1, 0.16, axles[1] - axles[0] - arch * 2.1, 0.05, s * (wide * 0.95), 0.3, (axles[0] + axles[1]) / 2));
    parts.paint.push(at(new THREE.SphereGeometry(1, 14, 10).scale(0.15, 0.085, 0.1), s * (wide + 0.1), topAt(first) + 0.07, first + 0.2));
    parts.dark.push(rounded(0.14, 0.04, 0.06, 0.015, s * (wide - 0.01), topAt(first) + 0.02, first + 0.22));
    for (const z of [-0.05, 0.85]) parts.chrome.push(rounded(0.03, 0.035, 0.17, 0.012, s * width(z) * 0.995, topAt(z) - 0.17, z));
    for (const z of [first + 0.15, 0.3, 1.15]) parts.dark.push(tube([[s * width(z) * 0.93, topAt(z) - 0.02, z], [s * width(z) * 1.002, (topAt(z) + 0.3) / 2, z], [s * width(z) * 0.97, 0.36, z]], 0.006));
    // lights
    parts.head.push(rounded(0.44, 0.085, 0.14, 0.04, s * (wide * 0.55), lamp - 0.1, -half + 0.04));
    parts.dark.push(rounded(0.52, 0.14, 0.1, 0.05, s * (wide * 0.55), lamp - 0.1, -half + 0.045));
    parts.tail.push(rounded(0.5, 0.085, 0.1, 0.035, s * (wide * 0.54), lamp + 0.06, half - 0.02));
    parts.dark.push(rounded(0.58, 0.16, 0.08, 0.04, s * (wide * 0.54), lamp + 0.06, half - 0.035));
    // exhausts, and a dark liner inside each wheel arch
    parts.chrome.push(at(new THREE.CylinderGeometry(0.065, 0.065, 0.14, 16, 1, true), s * wide * 0.5, 0.36, half - 0.02, Math.PI / 2));
    axles.forEach((z) => {
      parts.dark.push(at(new THREE.CylinderGeometry(arch, arch, 0.08, 24), s * (wide - 0.4), wheel, z, 0, 0, Math.PI / 2));
    });
  }
  parts.tail.push(rounded(wide * 0.6, 0.03, 0.06, 0.012, 0, lamp + 0.06, half - 0.01));
  parts.dark.push(rounded(wide * 1.0, 0.2, 0.1, 0.05, 0, 0.45, -half + 0.03), rounded(wide * 1.65, 0.2, 0.22, 0.08, 0, 0.38, half - 0.12));
  for (let i = 0; i < 4; i++) parts.chrome.push(rounded(wide * 0.8, 0.012, 0.02, 0.005, 0, 0.39 + i * 0.04, -half - 0.02));
  parts.plate.push(rounded(0.34, 0.16, 0.02, 0.008, 0, lamp - 0.14, half + 0.005));
  return parts;
}

function addWheels(parts, x, radius, width, axles) {
  for (const side of [-1, 1]) {
    for (const z of axles) {
      const w = wheelParts(radius, width, side);
      for (const key of ['dark', 'chrome']) parts[key].push(...w[key].map((g) => g.translate(side * x, radius, z)));
    }
  }
}

function truckParts() {
  const parts = { paint: [], glass: [], dark: [], chrome: [], trailer: [], tail: [], head: [], marker: [], plate: [] };
  parts.paint.push(loft({ from: -5.5, to: -3.1, half: curve([[-5.5, 0.98], [-5.3, 1.17], [-3.1, 1.2]]), bottom: () => 0.7, top: curve([[-5.5, 2.35], [-5.25, 2.95], [-4.6, 3.25], [-3.1, 3.3]]), square: 7, tuck: 0.08 }));
  parts.glass.push(rounded(2.02, 0.8, 0.2, 0.09, 0, 2.35, -5.4));
  parts.dark.push(rounded(1.7, 0.75, 0.12, 0.05, 0, 1.35, -5.49), rounded(2.4, 0.4, 0.3, 0.1, 0, 0.72, -5.42), rounded(2.1, 0.3, 10.2, 0.08, 0, 0.85, 0.2), rounded(2.4, 0.1, 0.12, 0.04, 0, 0.55, 5.4));
  parts.trailer.push(rounded(2.46, 2.65, 8.1, 0.09, 0, 2.45, 1.4));
  for (let z = -2.1; z < 5.2; z += 0.8) for (const s of [-1, 1]) parts.chrome.push(rounded(0.03, 2.5, 0.05, 0.012, s * 1.235, 2.45, z));
  for (const x of [-0.6, 0, 0.6]) parts.chrome.push(rounded(0.04, 2.5, 0.04, 0.015, x, 2.45, 5.47)); // rear door bars
  for (const s of [-1, 1]) {
    for (let i = 0; i < 5; i++) parts.chrome.push(rounded(1.55 - i * 0.02, 0.014, 0.02, 0.006, 0, 1.08 + i * 0.13, -5.56));
    parts.head.push(rounded(0.34, 0.16, 0.08, 0.05, s * 0.88, 0.75, -5.55));
    parts.tail.push(rounded(0.4, 0.12, 0.05, 0.02, s * 0.85, 1.22, 5.46));
    parts.marker.push(rounded(0.06, 0.05, 0.12, 0.02, s * 1.24, 1.2, -1.5), rounded(0.06, 0.05, 0.12, 0.02, s * 1.24, 1.2, 2.5), rounded(0.12, 0.06, 0.05, 0.02, s * 1.05, 3.72, 5.46));
    parts.dark.push(rounded(0.07, 0.62, 0.55, 0.02, s * 1.0, 0.62, 5.05), rounded(0.12, 0.55, 0.2, 0.05, s * 1.36, 2.3, -4.9));
    parts.chrome.push(at(new THREE.CylinderGeometry(0.32, 0.32, 1.3, 18), s * 0.95, 0.75, -1.4, Math.PI / 2), tube([[s * 1.2, 2.2, -4.9], [s * 1.35, 2.55, -4.9]], 0.02));
  }
  parts.plate.push(rounded(0.4, 0.18, 0.02, 0.008, 0, 0.82, 5.46));
  addWheels(parts, 1.04, 0.52, 0.34, [-4.45, -2.6, 3.0, 4.35]);
  return parts;
}

// ---- soft shadow under a car ----
let shadowMaterial;
function shadow(w, l) {
  if (!shadowMaterial) {
    const canvas = document.createElement('canvas');
    canvas.width = 64; canvas.height = 128;
    const g = canvas.getContext('2d');
    g.filter = 'blur(9px)';
    g.fillStyle = '#000';
    g.beginPath(); g.roundRect(14, 14, 36, 100, 12); g.fill();
    shadowMaterial = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(canvas), transparent: true, opacity: 0.85, depthWrite: false });
  }
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, l), shadowMaterial);
  m.rotation.x = -Math.PI / 2;
  m.position.y = 0.014;
  m.renderOrder = 1;
  return m;
}

// ---- downloaded models (CC0, see README). Until one arrives, or if it fails, the built-in body is used ----
// size: the box it is stretched to (matches the hitbox); turn: spins it so its nose points to -z
const MODELS = {
  truck: { file: 'semi-truck-with-trailer', size: [2.5, 3.5, 11], turn: Math.PI },
};
const loaded = {};
for (const [type, { file, size, turn }] of Object.entries(MODELS)) {
  new GLTFLoader().load(`assets/models/${file}.glb`, ({ scene }) => {
    scene.rotation.y = turn;
    const box = new THREE.Box3().setFromObject(scene), span = box.getSize(new THREE.Vector3()), mid = box.getCenter(new THREE.Vector3());
    scene.position.set(-mid.x, -box.min.y, -mid.z);
    const fitted = new THREE.Group();
    fitted.add(scene);
    fitted.scale.set(size[0] / span.x, size[1] / span.y, size[2] / span.z);
    loaded[type] = fitted;
  });
}
export const hasModel = (type) => !!loaded[type];
const lampShape = new THREE.BoxGeometry(0.3, 0.12, 0.05);
const markerShape = new THREE.BoxGeometry(0.05, 0.09, 0.2);
const shades = {};

const built = {};
export function makeTraffic(type, paint) {
  if (loaded[type]) {
    const car = new THREE.Group(), [w, , l] = MODELS[type].size;
    car.add(loaded[type].clone(), (shades[type] ??= shadow(w * 1.4, l * 1.22)).clone());
    for (const side of [-1, 1]) { // the textures have no light of their own
      for (const [z, y, material] of [[l / 2 + 0.01, 1.1, MATERIALS.tail], [-l / 2 - 0.01, 0.8, MATERIALS.head]]) {
        const lamp = new THREE.Mesh(lampShape, material);
        lamp.position.set(side * (w / 2 - 0.3), y, z);
        car.add(lamp);
      }
    }
    if (type === 'truck') { // the yellow lights down each side of the trailer
      for (const x of [-w / 2 - 0.01, w / 2 + 0.01]) {
        for (const z of [-1.5, 0.7, 2.9, 5.2]) {
          const marker = new THREE.Mesh(markerShape, MATERIALS.marker);
          marker.position.set(x, 1.3, z);
          car.add(marker);
        }
      }
    }
    return addBlinkers(car, w / 2, 1.1, l / 2 + 0.1);
  }
  built[type] ??= (() => {
    if (type === 'truck') return { packed: pack(truckParts()), half: 5.5, wide: 1.2, lamp: 1.2, shade: shadow(3.4, 13.5) };
    const k = KINDS[type];
    const parts = bodyParts(type);
    addWheels(parts, k.wide - 0.14, k.wheel, 0.26, k.axles);
    return { packed: pack(parts), half: k.half, wide: k.wide, lamp: k.lamp + 0.06, shade: shadow(k.wide * 2.9, k.half * 2.5) };
  })();
  const { packed, half, wide, lamp, shade } = built[type];
  const car = assemble(packed, paint);
  car.add(shade.clone());
  return addBlinkers(car, wide, lamp, half);
}

function addBlinkers(car, wide, lamp, half) {
  car.userData.blinkers = [-1, 1].map((side) => {
    const m = new THREE.Mesh(blinkerShape, amber);
    m.position.set(side * (wide - 0.1), lamp, half - 0.08);
    m.visible = false;
    car.add(m);
    return m;
  });
  return car;
}

