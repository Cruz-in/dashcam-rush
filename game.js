// Graphics, sound and input. Game rules live in logic.js.
import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { createGame, step, TUNE } from './logic.js';
import { createHood } from './hood.js';
import { createCockpit } from './cockpit.js';
import { createPerson } from './person.js';
import { createScenery } from './scenery.js';
import { createSnow } from './snow.js';
import { createGlass } from './glass.js';
import { createSound } from './sound.js';
import { coat, hasModel, makeTraffic, MATERIALS } from './cars.js';
import { platform } from './platform.js';
import { STEPS, learner, readWheel } from './wheel.js';
import { createSparks } from './sparks.js';
import { BAY, MODE_BONUS, RULES, payOf, status } from './gimmicks.js';
import { BONUS, PAINTS, loadCareer, mission, multiplier, newRun, settle } from './career.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { Pass } from 'three/addons/postprocessing/Pass.js';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';

const rand = (a, b) => a + Math.random() * (b - a);
const pick = (list) => list[Math.floor(Math.random() * list.length)];

// ---------- renderer ----------
const renderer = new THREE.WebGLRenderer();
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.1));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.15;
document.body.prepend(renderer.domElement);

const scene = new THREE.Scene();
const HAZE = 0x211f2d; // snow haze: dark, with a little purple in it
scene.background = new THREE.Color(HAZE);
scene.fog = new THREE.FogExp2(HAZE, 0.0088);
const camera = new THREE.PerspectiveCamera(62, 1, 0.1, 900);

const sky = new THREE.HemisphereLight(0x9fb4e0, 0x232833, 1.1);
scene.add(sky);
const NIGHT_SKY = sky.color.clone(), TUNNEL_SKY = new THREE.Color(0xffd9a0);
const moon = new THREE.DirectionalLight(0x9db4ff, 0.9);
moon.position.set(-30, 50, 20);
scene.add(moon);

// environment map so paint and glass have something to reflect
let studio;
{
  const env = new THREE.Scene();
  env.background = new THREE.Color(0x0b1020);
  for (const [color, x, y, z, w, h] of [
    [0xffa040, -10, 3, 0, 1, 6], [0x40c8ff, 10, 4, -4, 1, 8], [0xff3070, 4, 2, 10, 8, 1], [0xffffff, 0, 12, 0, 14, 3],
  ]) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(4), side: THREE.DoubleSide }));
    m.position.set(x, y, z);
    m.lookAt(0, 0, 0);
    env.add(m);
  }
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = studio = pmrem.fromScene(env, 0.04).texture; // stand-in until the night photo arrives
  new RGBELoader().load('assets/preller_drive_1k.hdr', (hdr) => {
    hdr.mapping = THREE.EquirectangularReflectionMapping;
    scene.environment = pmrem.fromEquirectangular(hdr).texture;
    hdr.dispose();
  });
}

// ---------- painted textures ----------
function texture(w, h, draw, srgb = true) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = renderer.capabilities.getMaxAnisotropy();
  return t;
}
const speckle = (g, w, h, n, shades) => {
  for (let i = 0; i < n; i++) { g.fillStyle = pick(shades); g.fillRect(rand(0, w), rand(0, h), rand(1, 3), rand(1, 4)); }
};
const glow = texture(64, 64, (g) => {
  const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  r.addColorStop(0, '#fff'); r.addColorStop(1, '#000');
  g.fillStyle = r; g.fillRect(0, 0, 64, 64);
});

// ---------- sky: heavy snow cloud, a paler strip along the horizon ----------
{
  const night = texture(1024, 512, (g, w, h) => {
    const s = g.createLinearGradient(0, 0, 0, h / 2);
    s.addColorStop(0, '#0c0b14'); s.addColorStop(0.6, '#171522'); s.addColorStop(0.88, '#33293d'); s.addColorStop(1, '#211f2d');
    g.fillStyle = s; g.fillRect(0, 0, w, h / 2);
    g.fillStyle = '#211f2d'; g.fillRect(0, h / 2, w, h / 2);
    for (let i = 0; i < 2600; i++) { g.fillStyle = `rgba(210,208,220,${rand(0.05, 0.3)})`; g.fillRect(rand(0, w), rand(0, h / 2), 1, 1); } // far-off snow
    for (let i = 0; i < 260; i++) { // cloud, drawn twice where it crosses the seam
      const x = rand(0, w), y = rand(0, h * 0.42), r = rand(20, 90), tone = Math.random() < 0.6 ? '24,23,28' : '128,120,134';
      for (const at of [x - w, x, x + w]) {
        g.save(); g.translate(at, y); g.scale(1, 0.35);
        const c = g.createRadialGradient(0, 0, 0, 0, 0, r);
        c.addColorStop(0, `rgba(${tone},${rand(0.08, 0.28)})`); c.addColorStop(1, `rgba(${tone},0)`);
        g.fillStyle = c; g.fillRect(-r, -r, r * 2, r * 2);
        g.restore();
      }
    }
  });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(800, 32, 24), new THREE.MeshBasicMaterial({ map: night, side: THREE.BackSide, fog: false, depthWrite: false }));
  dome.renderOrder = -1;
  scene.add(dome);
}

// ---------- road: a mirror with see-through asphalt on top ----------
const ROAD_W = 19, ROAD_L = 900, TILE = 24, BEHIND = 260;
function markings(g, w, h) {
  const px = (m) => ((m + ROAD_W / 2) / ROAD_W) * w;
  for (const [x, color] of [[-7.5, '#d9a21b'], [7.5, '#cfd6e0']]) { g.fillStyle = color; g.fillRect(px(x) - 3, 0, 6, h); }
  g.fillStyle = '#6d7078'; // rumble strips just outside the edge lines
  for (const x of [-7.9, 7.9]) for (let y = 0; y < h; y += h / 40) g.fillRect(px(x) - 7, y, 14, h / 90);
  g.fillStyle = '#cfd6e0';
  for (const x of [-3.7, 0, 3.7]) for (const y of [0, h / 2]) g.fillRect(px(x) - 3, y, 6, h / 8);
}
const asphalt = texture(512, 1024, (g, w, h) => {
  g.fillStyle = '#23252b'; g.fillRect(0, 0, w, h);
  speckle(g, w, h, 16000, ['#2e3037', '#1a1b20', '#383a42']);
  // tar snakes: sealed cracks, the fine detail that shows speed
  g.strokeStyle = '#101116';
  for (let i = 0; i < 26; i++) {
    let x = rand(0, w), y = rand(0, h);
    g.lineWidth = rand(1.5, 4);
    g.beginPath(); g.moveTo(x, y);
    for (let k = 0; k < 7; k++) g.lineTo((x += rand(-14, 14)), (y += rand(8, 30)));
    g.stroke();
  }
  markings(g, w, h);
});
const paint = texture(512, 1024, (g, w, h) => { g.fillStyle = '#000'; g.fillRect(0, 0, w, h); markings(g, w, h); });
// green channel = opacity: darker patches are puddles that show more reflection
const puddles = texture(256, 512, (g, w, h) => {
  g.fillStyle = 'rgb(235,235,235)'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 45; i++) {
    const x = rand(30, w - 30), y = rand(40, h - 40), r = rand(8, 30);
    const s = g.createRadialGradient(x, y, 0, x, y, r);
    s.addColorStop(0, 'rgba(90,90,90,.9)'); s.addColorStop(1, 'rgba(90,90,90,0)');
    g.fillStyle = s; g.fillRect(x - r, y - r, r * 2, r * 2);
  }
}, false);
const grit = texture(256, 512, (g, w, h) => {
  g.fillStyle = '#808080'; g.fillRect(0, 0, w, h);
  speckle(g, w, h, 14000, ['#b8b8b8', '#4a4a4a', '#9a9a9a']);
}, false);
const scrolling = [asphalt, paint, puddles, grit];

// baked street light: one 40 m stretch, worked out from where the lamps really are
const LAMP_GAP = 40;
const lampLight = texture(128, 256, (g, w, h) => {
  const image = g.createImageData(w, h);
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      const x = ((i + 0.5) / w - 0.5) * ROAD_W, z = ((j + 0.5) / h - 0.5) * LAMP_GAP;
      let e = 0;
      for (const lx of [-7.45, 7.45]) for (const lz of [-LAMP_GAP, 0, LAMP_GAP]) e += (9 / Math.hypot(x - lx, 9, z - lz)) ** 3;
      const corner = 1 - 0.6 * Math.max(0, (Math.abs(x) - 8) / 1.5); // shade at the foot of the barriers
      const v = Math.min(1, 0.04 + e * 0.6) * corner * 255;
      image.data.set([v, v * 0.66, v * 0.36, 255], (j * w + i) * 4);
    }
  }
  g.putImageData(image, 0, 0);
}, false);
lampLight.repeat.set(1, ROAD_L / LAMP_GAP);
for (const t of scrolling) t.repeat.set(1, ROAD_L / TILE);
grit.repeat.set(3, (ROAD_L / TILE) * 3);
const GRIT_RATE = 3; // it repeats three times as often, so it scrolls three times as fast

const flat = (w, l, material, y, z) => {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, l), material);
  m.rotation.x = -Math.PI / 2;
  m.position.set(0, y, z);
  scene.add(m);
  return m;
};
const mirror = new Reflector(new THREE.PlaneGeometry(ROAD_W, ROAD_L), { textureWidth: 768, textureHeight: 768, color: 0x8890a0 });
mirror.rotation.x = -Math.PI / 2;
mirror.position.set(0, -0.02, -ROAD_L / 2 + BEHIND);
scene.add(mirror);
const roadMaterial = new THREE.MeshStandardMaterial({
  map: asphalt, alphaMap: puddles, lightMap: lampLight, lightMapIntensity: 15, bumpMap: grit, bumpScale: 1.4, transparent: true, roughness: 0.55, metalness: 0.1,
  emissive: 0xffffff, emissiveMap: paint, emissiveIntensity: 0.22, envMapIntensity: 0.25,
});
roadMaterial.envMap = studio; // the night photo makes the road look glassy
roadMaterial.envMapIntensity = 1; // same strength it had as the scene's own reflections
const tunnelZ = { value: -1e4 };
roadMaterial.onBeforeCompile = (shader) => {
  shader.uniforms.tunnelZ = tunnelZ;
  shader.vertexShader = 'varying float vRoadZ;\n' + shader.vertexShader.replace('#include <fog_vertex>', '#include <fog_vertex>\nvRoadZ = (modelMatrix * vec4(transformed, 1.0)).z;');
  shader.fragmentShader = 'uniform float tunnelZ;\nvarying float vRoadZ;\n' + shader.fragmentShader.replace('#include <lights_fragment_maps>', THREE.ShaderChunk.lights_fragment_maps.replace(
    'lightMapTexel.rgb * lightMapIntensity',
    'lightMapTexel.rgb * lightMapIntensity * (vRoadZ < tunnelZ + 6.0 && vRoadZ > tunnelZ - 326.0 ? 0.27 : 1.0)'));
};
flat(ROAD_W, ROAD_L, roadMaterial, 0, -ROAD_L / 2 + BEHIND);
flat(400, ROAD_L, new THREE.MeshStandardMaterial({ color: 0x66738f, roughness: 1 }), -0.2, -ROAD_L / 2 + BEHIND);

// concrete barriers
const concrete = new THREE.MeshStandardMaterial({ color: 0x6d7280, roughness: 0.85 });
const snowCap = new THREE.MeshStandardMaterial({ color: 0xaab8d6, roughness: 1 });
// the tunnel has no snow in it
snowCap.onBeforeCompile = (shader) => {
  shader.uniforms.tunnelZ = tunnelZ;
  shader.vertexShader = 'varying float vCapZ;\n' + shader.vertexShader.replace('#include <fog_vertex>', '#include <fog_vertex>\nvCapZ = (modelMatrix * vec4(transformed, 1.0)).z;');
  shader.fragmentShader = 'uniform float tunnelZ;\nvarying float vCapZ;\n' + shader.fragmentShader.replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\nif (vCapZ < tunnelZ + 6.0 && vCapZ > tunnelZ - 326.0) discard;');
};
for (const side of [-1, 1]) {
  // highway barrier profile: wide foot, sloped face, narrow cap
  const profile = [[0.42, 0], [0.42, 0.08], [0.26, 0.3], [0.17, 0.95], [0.12, 1.02], [-0.12, 1.02], [-0.17, 0.95], [-0.26, 0.3], [-0.42, 0.08], [-0.42, 0]];
  const shape = new THREE.Shape(profile.map(([x, y]) => new THREE.Vector2(x, y)));
  const wall = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: ROAD_L, bevelEnabled: false }), concrete);
  wall.position.set(side * 9.65, 0, BEHIND - ROAD_L);
  const cap = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.06, ROAD_L), snowCap);
  cap.position.set(side * 9.65, 1.04, BEHIND - ROAD_L / 2);
  scene.add(wall, cap);
}

// ---------- turn-offs ----------
// (side, near z, far z): whatever stands along that side of the road is not drawn between the two
const gap = { value: new THREE.Vector3() };
function opens(material) {
  if (material.userData.opens) return;
  material.userData.opens = true;
  const before = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    shader.uniforms.gap = gap;
    shader.vertexShader = 'varying vec3 vGapAt;\n' + shader.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
      vec4 gapAt = vec4(transformed, 1.0);
      #ifdef USE_INSTANCING
        gapAt = instanceMatrix * gapAt;
      #endif
      vGapAt = (modelMatrix * gapAt).xyz;`);
    shader.fragmentShader = 'uniform vec3 gap; varying vec3 vGapAt;\n' + shader.fragmentShader.replace('#include <clipping_planes_fragment>',
      '#include <clipping_planes_fragment>\nif (gap.x * vGapAt.x > 9.0 && abs(vGapAt.x) < 23.0 && vGapAt.y < 7.5 && vGapAt.z > gap.y && vGapAt.z < gap.z) discard;');
  };
  const key = `gap ${before}`; // the same patch over different shaders must not share a program
  material.customProgramCacheKey = () => key;
}
opens(concrete);
opens(snowCap);

// ---------- roadside, all instanced. Each group repeats every `period` meters ----------
const movers = [];
const dummy = new THREE.Object3D();
function instanced(geometry, material, places, period) {
  const mesh = new THREE.InstancedMesh(geometry, material, places.length);
  places.forEach(([x, y, z, sx = 1, sy = 1, sz = 1, rx = 0, ry = 0], i) => {
    dummy.position.set(x, y, z);
    dummy.scale.set(sx, sy, sz);
    dummy.rotation.set(rx, ry, 0);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
  });
  mesh.frustumCulled = false;
  scene.add(mesh);
  movers.push({ object: mesh, period, places });
  return mesh;
}
const every = (spacing, make) => {
  const out = [];
  for (let z = 240; z > -640; z -= spacing) out.push(...make(z));
  return out;
};
const lit = (color, strength) => new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(strength) });
const additive = (color, opacity, extra) => new THREE.MeshBasicMaterial({ color, opacity, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, ...extra });

// reflector studs on the barriers
instanced(new THREE.BoxGeometry(0.06, 0.12, 0.3), lit(0xff9a20, 2.5), every(8, (z) => [[-9.43, 0.75, z], [9.43, 0.75, z]]), 8);

// marker posts along the top of both barriers: the flicker of speed at the edges of the picture
instanced(new THREE.BoxGeometry(0.09, 0.75, 0.09), concrete, every(10, (z) => [[-9.65, 1.4, z + 4], [9.65, 1.4, z + 4]]), 10);
instanced(new THREE.BoxGeometry(0.11, 0.16, 0.11), lit(0xe8f0ff, 1.8), every(10, (z) => [[-9.65, 1.72, z + 4], [9.65, 1.72, z + 4]]), 10);
// cat's eyes on the lane lines, rushing under the hood
instanced(new THREE.BoxGeometry(0.14, 0.04, 0.5), lit(0xdfe8ff, 1.5), every(10, (z) => [-3.7, 0, 3.7].map((x) => [x, 0.03, z + 2])), 10);
// an expansion joint in the road every so often: you see it, hear it and feel it
const JOINT = 96;
instanced(new THREE.PlaneGeometry(ROAD_W, 0.45).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x07080a, roughness: 0.5 }), every(JOINT, (z) => [[0, 0.012, z]]), JOINT);

// street lamps: pole, arm, head, light beam, pool of light
const firstLamp = movers.length;
const SP = 40, both = (make) => every(SP, (z) => [make(-1, z), make(1, z)]);
instanced(new THREE.CylinderGeometry(0.08, 0.16, 8, 10), concrete, both((s, z) => [s * 10.3, 4, z]), SP);
for (const s of [-1, 1]) {
  const arm = new THREE.CatmullRomCurve3([[10.3, 7.9], [10.05, 8.75], [9.1, 9.12], [7.6, 9.02]].map(([x, y]) => new THREE.Vector3(s * x, y, 0)));
  instanced(new THREE.TubeGeometry(arm, 16, 0.065, 8), concrete, every(SP, (z) => [[s * 0.001, 0, z]]), SP); // x only says which side
}
instanced(new THREE.SphereGeometry(0.5, 12, 8).scale(0.95, 0.24, 0.5), concrete, both((s, z) => [s * 7.45, 9.02, z]), SP);
instanced(new THREE.SphereGeometry(0.5, 12, 8).scale(0.66, 0.14, 0.34), lit(0xffc070, 6), both((s, z) => [s * 7.45, 8.92, z]), SP);
instanced(new THREE.PlaneGeometry(9, 9), additive(0xffd2a0, 0.34, { alphaMap: glow }), both((s, z) => [s * 7.45, 8.9, z]), SP);
const fade = texture(4, 128, (g) => {
  const s = g.createLinearGradient(0, 0, 0, 128);
  s.addColorStop(0, '#fff'); s.addColorStop(1, '#000');
  g.fillStyle = s; g.fillRect(0, 0, 4, 128);
});
instanced(new THREE.ConeGeometry(3.6, 9, 24, 1, true), additive(0xffa850, 0.045, { alphaMap: fade, side: THREE.DoubleSide }), both((s, z) => [s * 7.5, 4.4, z]), SP);

const lampMeshes = movers.slice(firstLamp);

// skyline: two or three window styles, scaled boxes
const PERIOD = 320;
for (const tint of [['#ffd58a', '#ffedc4'], ['#7dffd0', '#d8f4ff'], ['#ffc27a', '#9fd0ff']]) {
  const windows = texture(256, 512, (g, w, h) => {
    g.fillStyle = '#000'; g.fillRect(0, 0, w, h);
    for (let y = 8; y < h; y += 16) {
      const floor = Math.random(); // whole floors tend to be lit or dark together
      g.fillStyle = 'rgb(34,38,52)'; g.fillRect(0, y - 4, w, 3); // balcony ledges
      for (let x = 6; x < w; x += 18) {
        g.globalAlpha = 1;
        g.fillStyle = 'rgb(7,9,16)'; g.fillRect(x, y, 13, 9);
        if (Math.random() > 0.05 + floor * floor * 0.25) continue;
        g.globalAlpha = rand(0.25, 0.9); g.fillStyle = pick(tint); g.fillRect(x + 1, y + 1, 11, 7);
        g.globalAlpha = 0.5; g.fillStyle = '#000'; g.fillRect(x + 6, y + 1, 1, 7); g.fillRect(x + 1, y + 1, 11, rand(0, 4)); // frame and blind
      }
    }
    g.globalAlpha = 1;
  });
  const material = new THREE.MeshStandardMaterial({ color: 0x394258, roughness: 0.85, emissive: 0xffffff, emissiveMap: windows, emissiveIntensity: 1.3 });
  const chunk = [];
  for (let i = 0; i < 22; i++) {
    const side = i % 2 ? 1 : -1, w = rand(8, 18), h = rand(12, 55), d = rand(8, 20);
    chunk.push([side * rand(side > 0 ? 33 : 24, 75), h / 2, rand(0, -PERIOD), w, h, d]);
  }
  const places = [];
  for (const shift of [PERIOD, 0, -PERIOD, -PERIOD * 2]) for (const [x, y, z, w, h, d] of chunk) places.push([x, y, z + shift, w, h, d]);
  instanced(new THREE.BoxGeometry(1, 1, 1), material, places, PERIOD);
  const roofs = places.map(([x, y, z, w, h, d]) => [x, h + 1.1, z, w * 0.45, 2.2, d * 0.45]);
  instanced(new THREE.BoxGeometry(1, 1, 1), concrete, roofs, PERIOD);
  instanced(new THREE.SphereGeometry(0.28, 8, 6), lit(0xff2020, 3), places.filter((p) => p[4] > 38).map(([x, , z, , h]) => [x, h + 2.6, z]), PERIOD);
}

// overhead highway signs
for (const { object } of movers) opens(object.material);

const SIGN_GAP = 260;
const signs = new THREE.Group();
[['NORTHGATE', 'EXIT 14  ·  2 km'], ['HARBOUR RD', 'KEEP LEFT'], ['MIDTOWN', 'EXIT 22  ·  5 km']].forEach(([a, b], i) => {
  const face = texture(512, 192, (g, w, h) => {
    g.fillStyle = '#0b6b45'; g.fillRect(0, 0, w, h);
    g.strokeStyle = '#fff'; g.lineWidth = 6; g.strokeRect(10, 10, w - 20, h - 20);
    g.fillStyle = '#fff'; g.textAlign = 'center';
    g.font = 'bold 64px system-ui'; g.fillText(a, w / 2, 90);
    g.font = 'bold 40px system-ui'; g.fillText(b, w / 2, 150);
  });
  const gantry = new THREE.Group();
  const board = new THREE.Mesh(new THREE.PlaneGeometry(7, 2.6), new THREE.MeshBasicMaterial({ map: face, color: 0xbbbbbb }));
  board.position.set(i % 2 ? 3 : -3, 7.4, 0.2);
  const beam = new THREE.Mesh(new THREE.BoxGeometry(20, 0.3, 0.3), concrete);
  beam.position.y = 8.9;
  gantry.add(board, beam);
  for (const side of [-1, 1]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.3, 9, 0.3), concrete);
    post.position.set(side * 10, 4.5, 0);
    gantry.add(post);
  }
  gantry.position.z = -90 - i * SIGN_GAP;
  signs.add(gantry);
});
scene.add(signs);

// rain
const DROPS = 1400;
const rain = new Float32Array(DROPS * 6);
for (let i = 0; i < DROPS; i++) {
  const x = rand(-25, 25), y = rand(0, 18), z = rand(-70, 12);
  rain.set([x, y, z, x, y + 0.5, z - 0.12], i * 6);
}
const rainGeometry = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(rain, 3));
const rainLines = new THREE.LineSegments(rainGeometry, new THREE.LineBasicMaterial({ color: 0x9fb8e0, transparent: true, opacity: 0.22 }));
rainLines.frustumCulled = false;
scene.add(rainLines);

const scenery = createScenery(scene, texture);
const snow = createSnow(scene, tunnelZ);
function hideLampsInTunnel() {
  for (const { object, places } of lampMeshes) {
    places.forEach(([x, y, z, sx = 1, sy = 1, sz = 1, rx = 0, ry = 0], i) => {
      dummy.position.set(x, y, z);
      dummy.rotation.set(rx, ry, 0);
      const at = z + object.position.z; // no lamps inside the tunnel or through an overpass
      const exit = x * gap.value.x > 0 && at > gap.value.y && at < gap.value.z; // whole lamp, not just the pole's foot
      if (exit || scenery.covers(at) || Math.abs(at - scenery.bridgeZ) < 5) dummy.scale.setScalar(0); else dummy.scale.set(sx, sy, sz);
      dummy.updateMatrix();
      object.setMatrixAt(i, dummy.matrix);
    });
    object.instanceMatrix.needsUpdate = true;
  }
}

// ---------- cars (shapes live in cars.js) ----------
const paints = [0x8a0f1c, 0x1b3f8f, 0xc9ccd2, 0x14161b, 0x1d6b5a, 0x6b4a8c].map(coat);

const beam = new THREE.Mesh(new THREE.PlaneGeometry(7, 22), additive(0xfff0c8, 0.22, { alphaMap: glow }));
beam.rotation.x = -Math.PI / 2;
beam.position.set(0, 0.025, -12);
scene.add(beam);

// ---------- tire smoke from cars you have knocked loose ----------
const PUFFS = 240, smoke = new Float32Array(PUFFS * 3).fill(-50), life = new Float32Array(PUFFS);
const smokeGeometry = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(smoke, 3));
const smokePoints = new THREE.Points(smokeGeometry, new THREE.PointsMaterial({ color: 0x9aa0b0, size: 0.9, map: glow, alphaMap: glow, transparent: true, opacity: 0.16, depthWrite: false }));
smokePoints.frustumCulled = false;
scene.add(smokePoints);
let nextPuff = 0;

function tires(dt, scroll) {
  for (const other of game.cars) {
    const sliding = other.type && (Math.abs(other.yawV) > 0.6 || (other.spun && other.dv > -18));
    if (!running || !sliding) continue;
    life[nextPuff] = 1;
    smoke.set([other.x + rand(-1, 1), 0.3, other.z + rand(-1.5, 2)], nextPuff * 3);
    nextPuff = (nextPuff + 1) % PUFFS;
  }
  for (let i = 0; i < PUFFS; i++) {
    life[i] -= dt * 2;
    if (life[i] <= 0) { smoke[i * 3 + 1] = -50; continue; }
    smoke[i * 3 + 1] += 1.6 * dt;
    smoke[i * 3 + 2] += scroll * dt * 0.35;
  }
  smokeGeometry.attributes.position.needsUpdate = true;
}

// ---------- the dashcam, and weather ----------
const hoodPaint = coat(0x7a2c00);
hoodPaint.envMap = studio; // the photo's sky and lawn turn a hood this close to the lens milky
hoodPaint.envMapIntensity = 1.3;
hoodPaint.roughness = 0.3;
const mount = createHood(hoodPaint);
scene.add(mount.cabin);
mount.lean.add(camera);
camera.position.set(0, 1.32, -0.3); // behind the windshield, in the middle
camera.fov = 76; // about 92 degrees across, like a cheap wide lens
// headlights wash number plates out into blank bright rectangles
MATERIALS.plate.emissive.set(0xfff1dc);
MATERIALS.plate.emissiveIntensity = 2.5;
const glass = createGlass(camera);
const cockpit = createCockpit(camera);
const person = createPerson(scene);

const sound = createSound();
let weather = 'snow', wet = false, lastTick = -1, wipe = 0;
const spot = new THREE.Vector3();
let exposure = 1, cold = 1, lastYaw = 0, eventUntil = 0, stamped = '';
let stallAt = 6000, stallEnd = 0; // when the recorder next chokes
let tearAt = 3000, tearEnd = 0, dropAt = 9000, dropEnd = 0; // next screen tear, next bitrate drop
function setWet(on) {
  wet = on;
  mirror.visible = rainLines.visible = on;
  roadMaterial.transparent = on;
  roadMaterial.needsUpdate = true;
}

// ---------- post: bloom, then color grade ----------
// the dashcam records at a lower resolution and blows its lights out
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
// motion blur on the world outside only: nothing in the middle, none on the hood
const blur = new ShaderPass({
  uniforms: { tDiffuse: { value: null }, amount: { value: 0 }, lip: { value: 0.259 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float amount, lip; varying vec2 vUv;
    void main(){
      vec2 away = vUv - vec2(0.5, 0.53);
      vec2 step = away * amount * smoothstep(0.12, 0.6, length(away)) * smoothstep(lip, lip + 0.08, vUv.y) / 6.0;
      vec3 sum = vec3(0.0);
      for (float k = 0.0; k < 6.0; k++) sum += texture2D(tDiffuse, vUv - step * k).rgb;
      gl_FragColor = vec4(sum / 6.0, 1.0);
    }`,
});
composer.addPass(blur);
// where the driver's cabin covers the picture, so it can stay sharp while the road stays chunky
const cabinMask = new THREE.WebGLRenderTarget(1, 1);
const white = new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false, side: THREE.DoubleSide });
const onGlass = Object.assign(new Pass(), { needsSwap: false });
onGlass.render = (r, write, read) => {
  const sky = scene.background, clear = r.autoClear;
  scene.background = null;
  r.autoClear = false;
  camera.layers.set(1);
  r.setRenderTarget(read);
  r.render(scene, camera);
  r.clearDepth(); // the cabin is solid: it needs a depth of its own, in front of everything
  camera.layers.set(2);
  camera.layers.enable(3); // the smoke
  r.render(scene, camera);
  if (grade.uniforms.clean.value) {
    camera.layers.set(2); // solid things only, or the soft smoke masks as squares
    cabinMask.setSize(read.width, read.height);
    r.setRenderTarget(cabinMask);
    r.clear();
    scene.overrideMaterial = white;
    r.render(scene, camera);
    scene.overrideMaterial = null;
  }
  camera.layers.set(0);
  scene.background = sky;
  r.autoClear = clear;
};
composer.addPass(onGlass);
const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.72, 0.55, 0.86);
composer.addPass(bloom);
composer.addPass(new OutputPass());
const grade = new ShaderPass({
  uniforms: { lip: { value: 0.259 }, tDiffuse: { value: null }, cells: { value: new THREE.Vector2(640, 360) }, seed: { value: 0 }, dark: { value: 0 }, beam: { value: 0 }, wet: { value: 0 }, bump: { value: 0 }, gain: { value: new THREE.Vector3(1, 1, 1) }, gop: { value: 0 }, glitch: { value: 0 }, starve: { value: 0 }, tear: { value: new THREE.Vector3() }, skew: { value: 0 }, lamp: { value: 0 }, glareA: { value: new THREE.Vector3() }, glareB: { value: new THREE.Vector3() }, sweep: { value: new THREE.Vector2() }, lens: { value: 1 }, shine: { value: 1 }, clean: { value: 0 }, crisp: { value: 0 }, cabin: { value: null } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform vec3 glareA, glareB; uniform vec2 sweep; uniform float lip, seed, wet, bump, gop, skew, lamp, glitch, starve, lens, shine, dark, beam, clean, crisp; uniform vec3 tear; uniform vec3 gain; uniform vec2 cells; uniform sampler2D cabin; varying vec2 vUv;
    const vec3 W = vec3(0.2126, 0.7152, 0.0722);
    float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    // a lamp caught by the windshield: a bloom, a long smear down the glass, and the wiper's arcs lit up
    vec3 glare(vec2 at, vec3 lamp){
      vec2 g = (at - lamp.xy) * vec2(cells.x / cells.y, 1.0);
      float halo = exp(-dot(g, g) * 9.0);
      float smear = exp(-abs(g.x + g.y * 0.28) * 38.0) * exp(-abs(g.y) * 1.8) + 0.5 * exp(-abs(g.y) * 90.0) * exp(-abs(g.x) * 3.0);
      float arcs = pow(0.5 + 0.5 * sin(length(at - vec2(0.36, -0.25)) * 170.0), 6.0) * exp(-dot(g, g) * 3.0);
      // dust and fine scratches that only show when a light is behind them
      float dust = step(0.993, hash(floor(at * vec2(330.0, 250.0))));
      float scratch = step(0.86, hash(vec2(floor((at.x * 0.8 + at.y) * 260.0), 3.0))) * step(0.6, hash(floor(at * vec2(40.0, 30.0))));
      return vec3(1.0, 0.78, 0.5) * lamp.z * (0.14 * halo + 0.22 * smear + 0.04 * arcs + (0.5 * dust + 0.07 * scratch) * exp(-dot(g, g) * 5.0));
    }
    // sweep.x runs 0 to 1 as a lamp goes over the car, sweep.y is how bright
    vec3 overhead(vec2 on){
      // lip is where the hood meets the road
      float dash = 1.0 - smoothstep(lip - 0.012, lip, on.y);
      float light = 0.0;
      for (float side = -1.0; side < 2.0; side += 2.0) {
        // on the glass: a slanted bar of reflected light, sliding down and out to its side
        vec2 g = (on - vec2(0.5 + side * (0.1 + 0.3 * sweep.x), 1.02 - 0.85 * sweep.x)) * vec2(cells.x / cells.y, 1.0);
        float along = g.x * side * 0.8 + g.y, across = g.x - g.y * side * 0.8;
        float glass = exp(-across * across * 90.0 - along * along * 9.0) + 0.45 * exp(-dot(g, g) * 16.0)
          + 0.35 * exp(-pow(across - 0.16, 2.0) * 900.0 - along * along * 14.0);
        // on the dashboard: a long pool that slides the same way
        vec2 d = vec2((on.x - 0.5 - side * (0.34 - 0.3 * sweep.x)) * 3.2, (on.y - lip + 0.05 + 0.1 * sweep.x) * 11.0);
        light += glass * (1.0 - dash) * 0.17 + exp(-dot(d, d)) * dash * 0.22 + dash * exp(-pow((on.y - lip + 0.012) * 110.0, 2.0)) * exp(-d.x * d.x) * 0.18;
      }
      return vec3(1.0, 0.76, 0.46) * light * sweep.y;
    }
    vec3 dashcam(vec2 uv){
      vec2 at = uv;
      vec2 px = 1.0 / cells;
      vec2 o = uv - 0.5;
      uv = 0.5 + o * (0.93 + 0.2 * dot(o, o));                        // wide cheap lens
      vec2 on = uv; // where on the windshield and dash this bit of the picture is
      // rolling shutter: a hit ripples the picture, a swinging view leans it
      uv.x += sin(uv.y * 9.0 + seed * 2.1) * bump * 0.006 + (uv.y - 0.5) * skew;
      if (wet > 0.5) {                                                 // drops on the glass bend the view
        vec2 g = uv * cells * 9.0 / min(cells.x, cells.y), id = floor(g), at = fract(g) - 0.5;
        float r = hash(id) * 0.3;
        float drop = step(0.72, hash(id + 7.0)) * (1.0 - smoothstep(r * 0.4, r, length(at)));
        uv -= at * drop * 0.06;
      }
      // screen tear: everything under one line is from a frame that lands sideways
      float torn = step(uv.y, tear.x) * tear.z - step(uv.y, tear.y) * tear.z * 1.7 + step(uv.y, tear.y * 0.55) * tear.z * 1.4;
      uv.x += torn;
      vec2 size = floor(cells * (starve > 0.0 ? 360.0 / cells.y : 1.0) * (1.0 - 0.76 * starve));                  // a bitrate drop throws detail away
      px = 1.0 / size;
      uv = (floor(uv * size) + 0.5) * px;                              // the sensor's pixels
      vec2 d = uv - 0.5;
      vec2 split = d * dot(d, d) * 0.004;                              // a little color fringing
      vec3 c = vec3(texture2D(tDiffuse, uv + split).r, texture2D(tDiffuse, uv).g, texture2D(tDiffuse, uv - split).b);
      // over-sharpened, the way cheap cameras process it; softens as each keyframe ages
      vec3 near = (texture2D(tDiffuse, uv + vec2(px.x, 0.0)).rgb + texture2D(tDiffuse, uv - vec2(px.x, 0.0)).rgb
        + texture2D(tDiffuse, uv + vec2(0.0, px.y)).rgb + texture2D(tDiffuse, uv - vec2(0.0, px.y)).rgb) * 0.25;
      c += (dot(c, W) - dot(near, W)) * mix(0.9, 0.5, gop);
      // tape keeps colour far more coarsely than brightness, and lets it drag to the side
      vec3 soft = (texture2D(tDiffuse, uv - vec2(px.x * 3.5, 0.0)).rgb + texture2D(tDiffuse, uv - vec2(px.x * 1.5, 0.0)).rgb
        + texture2D(tDiffuse, uv + vec2(px.x * 0.5, 0.0)).rgb) / 3.0;
      c = max(vec3(dot(c, W)) + (soft - dot(soft, W)) * 1.25, 0.0);
      // a cheap sensor bleeds a streak up and down from every bright lamp
      vec3 streak = vec3(0.0);
      for (float k = 1.0; k <= 5.0; k++) {
        vec3 up = texture2D(tDiffuse, uv + vec2(0.0, k * k * 0.0045)).rgb, down = texture2D(tDiffuse, uv - vec2(0.0, k * k * 0.0045)).rgb;
        streak += (max(up - 0.82, 0.0) + max(down - 0.82, 0.0)) / (k + 1.0);
      }
      c += streak * 0.22;
      // and a thin sideways one, the way a small lens flares on headlights
      vec3 flare = vec3(0.0);
      for (float k = 1.0; k <= 5.0; k++) {
        vec3 left = texture2D(tDiffuse, uv - vec2(k * k * 0.006, 0.0)).rgb, right = texture2D(tDiffuse, uv + vec2(k * k * 0.006, 0.0)).rgb;
        flare += (max(left - 0.86, 0.0) + max(right - 0.86, 0.0)) / (k + 1.0);
      }
      c += flare * vec3(0.1, 0.14, 0.22);
      // a starved video encoder: dark sky and road break into flat blocks
      vec3 block = texture2D(tDiffuse, (floor(uv * size / 8.0) + 0.5) * 8.0 * px).rgb;
      float dark = 1.0 - smoothstep(0.05, 0.45, dot(c, W));
      float flatness = 1.0 - smoothstep(0.03, 0.12, abs(dot(block - c, W)));    // never square off a light
      float blocky = min(0.9, (0.12 + 0.25 * dark + 0.05 * gop) * (1.0 - crisp) + 0.6 * glitch + 0.85 * starve);   // worst right after a stutter
      c = mix(c, clamp(block + (dot(c, W) - dot(block, W)) * 0.6, 0.0, 1.0), blocky * max(flatness, max(glitch, starve)));
      // exposure and white balance, always a moment behind the light; clipped highlights, flat picture
      c = max(c * gain, 0.0) * (1.0 - dot(d, d) * 0.45);
      c = pow(c, vec3(0.9)) * 0.94 + vec3(0.05, 0.038, 0.082); // blacks lifted to purple, never true black
      vec3 lights = (glare(at, glareA) + glare(at, glareB) + overhead(on)) * shine;
      c += lights;
      // the lights ahead, caught upside down in the glossy hood
      float hood = 1.0 - smoothstep(lip - 0.045, lip, on.y);
      if (hood > 0.0) {
        vec2 back = vec2(uv.x + sin(uv.y * 190.0) * 0.004, lip + (lip - on.y) * 2.8);
        c += max(texture2D(tDiffuse, back).rgb - 0.38, 0.0) * hood * 0.65; // how much the hood mirrors
      }
      // the dashboard ghosting on the glass, brighter as a lamp passes over
      float band = smoothstep(0.07, 0.0, abs(at.y - lip - 0.045 - 0.1 * (at.x - 0.5) * (at.x - 0.5)));
      float vent = smoothstep(0.09, 0.0, length((at - vec2(0.74, 0.27)) * vec2(0.6, 1.6)));
      c += vec3(0.9, 0.85, 1.0) * (band + vent) * (0.02 + 0.03 * lamp);
      vec2 cell = floor(uv * cells / 2.0) + floor(fract(seed * vec2(0.618, 0.414)) * 97.0);
      c += (hash(cell) - 0.5) * (0.035 + 0.05 * dark);
      c += (vec3(hash(cell + 3.0), hash(cell + 11.0), hash(cell + 19.0)) - 0.5) * 0.025 * dark;
      float q = mix(mix(48.0, 28.0, dark), 255.0, starve > 0.0 ? 0.0 : crisp) * (1.0 - 0.78 * starve);
      c = floor(c * q + 0.5) / q;                                      // banding
      c += (hash(vec2(floor(uv.y * cells.y / 2.0), seed)) - 0.5) * 0.018; // tape lines
      // turning the lens filter down fades to the clean picture; tears and bitrate drops still show
      return mix(texture2D(tDiffuse, uv).rgb * gain + lights, mix(vec3(dot(c, W)), c, 1.08), max(lens, starve));
    }
    // the tunnel lights fail: pitch black but for vehicle lights, until you flash
    vec3 blackout(vec3 c, vec2 uv){
      if (dark <= 0.0) return c;
      vec2 o = uv - 0.5; // the same wide-lens bend as the picture, or lamps show twice
      vec3 raw = clean > 0.5 ? c : texture2D(tDiffuse, 0.5 + o * (0.93 + 0.2 * dot(o, o))).rgb;
      vec2 far = (uv - vec2(0.5, 0.45)) * vec2(1.7, 2.6);
      float reveal = clamp(beam * 1.4 * exp(-dot(far, far)), 0.0, 1.0);
      // without a flash only the lights were drawn, so the picture already is what you can see
      // mid-flash, keep red tail lights and anything bright (headlamps, the semis' yellow lights)
      vec3 lamps = beam > 0.0 ? raw * max(smoothstep(0.08, 0.35, raw.r - raw.g), smoothstep(0.75, 0.95, raw.r)) : raw;
      return mix(c, c * reveal + lamps * (1.0 - reveal), dark);
    }
    // first person: the same chunky pixels, nothing else
    vec3 pixels(vec2 uv){
      if (crisp > 0.5 || texture2D(cabin, uv).r > 0.5) return texture2D(tDiffuse, uv).rgb;
      vec2 size = floor(cells * 0.75);
      return texture2D(tDiffuse, (floor(uv * size) + 0.5) / size).rgb;
    }
    void main(){
      vec3 c;
      if (clean > 0.5) c = pixels(vUv) + (glare(vUv, glareA) + glare(vUv, glareB) + overhead(vUv)) * shine;
      else c = dashcam(vUv);
      gl_FragColor = vec4(blackout(c, vUv), 1.0);
    }`,
});
composer.addPass(grade);
grade.uniforms.cabin.value = cabinMask.texture; // set here: the pass copies the uniforms it is given
// drunk: over everything you see, windshield or lens. amount runs 0 to 3, one for each drink
const booze = new ShaderPass({
  uniforms: { tDiffuse: { value: null }, amount: { value: 0 }, time: { value: 0 }, high: { value: 0 }, haze: { value: 0 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float amount, time, high, haze; varying vec2 vUv;
    float grain(vec2 p){
      vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
      vec4 h = fract(sin(vec4(0.0, 1.0, 57.0, 58.0) + dot(i, vec2(1.0, 57.0))) * 43758.5453);
      return mix(mix(h.x, h.y, f.x), mix(h.z, h.w, f.x), f.y);
    }
    vec3 soft(vec2 uv, float r){
      return (texture2D(tDiffuse, uv + vec2(r, r)).rgb + texture2D(tDiffuse, uv + vec2(-r, r)).rgb
        + texture2D(tDiffuse, uv + vec2(r, -r)).rgb + texture2D(tDiffuse, uv - vec2(r, r)).rgb) * 0.25;
    }
    void main(){
      vec2 uv = 0.5 + (vUv - 0.5) * (1.0 - 0.025 * amount);
      uv += vec2(sin(uv.y * 6.0 + time * 1.3), cos(uv.x * 5.0 + time * 1.1)) * 0.005 * amount; // the world swims
      float r = 0.0015 * amount * amount;                                                     // and will not focus
      vec2 two = vec2(0.014 * sin(time * 0.7) + 0.006, 0.006 * cos(time * 0.9)) * amount;      // and there are two of it
      vec3 c = mix(soft(uv, r), soft(uv + two, r), min(1.0, amount) * 0.45);
      float edge = smoothstep(0.8 - 0.12 * amount, 0.15, length(vUv - 0.5));
      c *= mix(1.0, edge, min(0.85, 0.3 * amount));
      float lids = max(0.0, sin(time * 0.55) - 0.75) * 4.0 * clamp(amount - 1.5, 0.0, 1.0);    // heavy eyelids, when far gone
      float grey = dot(c, vec3(0.2126, 0.7152, 0.0722));                                       // the joint: richer colour, nothing else
      c = mix(c, (mix(vec3(grey), c, 1.9) - 0.5) * 1.08 + 0.5, high);
      if (haze > 0.0) { // hotboxed: slow clouds rolling through the cabin, thicker low down
        float cloud = 0.65 * grain(vUv * vec2(4.0, 3.0) + vec2(time * 0.12, -time * 0.07)) + 0.35 * grain(vUv * 9.0 - vec2(time * 0.2, time * 0.11));
        c = mix(c, vec3(0.66, 0.68, 0.72), min(1.0, haze) * (0.25 + 0.75 * cloud) * (0.9 - 0.25 * vUv.y));
      }
      gl_FragColor = vec4(c * (1.0 - 0.85 * lids), 1.0);
    }`,
});
booze.enabled = false;
composer.addPass(booze);
let quality = 0; // turned up by adapt() when the machine cannot keep up
// free mode may drop the chunky pixels, on either camera
let pixelLook = platform.get('dashcam-pixels') !== 'off';
// only the dashcam records in pixels: your own eyes don't. Free mode can switch them off there too
const crisp = () => !!grade.uniforms.clean.value || (!pixelLook && document.body.classList.contains('free'));
function resize() {
  // (a phone keeps a strip either side of the picture for the thumbs)
  const room = document.body.classList.contains('touch') ? innerWidth - 2 * Math.round(Math.min(160, innerWidth * 0.2)) : innerWidth;
  // the dashcam records 4:3; from the driver's seat you get the whole window
  const width = grade.uniforms.clean.value ? room : Math.min(room, Math.round((innerHeight * 4) / 3)), bar = Math.floor((innerWidth - width) / 2);
  renderer.setSize(width, innerHeight);
  renderer.domElement.style.left = `${bar}px`;
  document.documentElement.style.setProperty('--bar', `${bar}px`);
  composer.setPixelRatio(quality > 1 ? 0.55 : quality ? 0.65 : crisp() || grade.uniforms.clean.value ? Math.min(devicePixelRatio, 1.1) : 0.75);
  composer.setSize(width, innerHeight);
  camera.aspect = width / innerHeight;
  camera.updateProjectionMatrix();
  const rows = crisp() ? Math.round(innerHeight * Math.min(devicePixelRatio, 1.1)) : 360; // the sensor's pixel rows
  grade.uniforms.cells.value.set(Math.round(rows * camera.aspect), rows);
  grade.uniforms.crisp.value = crisp() ? 1 : 0;
  lastTick = -1;
  stallEnd = 0;
}
addEventListener('resize', resize);
setWet(false);
resize();

// no droning from a background tab
// leaving the tab mid-run pauses it
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { pause(); sound.hide(true); }
  else if (!paused) sound.hide(false);
});

// ---------- input ----------
const held = new Set();
let touchScreen = false; // the player says which, on the first screen
const $ = (id) => document.getElementById(id);
addEventListener('keydown', (e) => {
  if (e.code === 'Escape' && $('screen').dataset.panel) { openPanel(''); return; }
  if (e.target.closest?.('#screen :is(button, input), #device') && /^(Space|Enter|Arrow|Home|End|Page)/.test(e.code)) return; // arrows and space work the menu's own controls
  if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
  held.add(e.code);
  if (e.repeat) return;
  if (e.code === 'KeyM') sound.mute();
  // left and right flick through what J lights, once your hand is free
  if ((e.code === 'ArrowLeft' || e.code === 'ArrowRight') && running && !paused && game.modes.vices) {
    const had = jay;
    pickJ(e.code === 'ArrowRight' ? 1 : -1);
    if (jay !== had) toast(J_NAMES[jay].toUpperCase(), 1);
  }
  if (e.code === 'KeyH') toggleGuide();
  if (e.code === 'KeyT') {
    weather = { snow: 'rain', rain: 'clear', clear: 'snow' }[weather];
    setWet(weather === 'rain');
    applyFx();
  }
  // your own gearbox: E up, Q down
  if (running && !paused && !e.repeat && e.code === 'KeyE') paddleGear = Math.min(6, paddleGear + 1);
  if (running && !paused && !e.repeat && e.code === 'KeyQ') paddleGear = Math.max(1, paddleGear - 1);
  if (running && (e.code === 'Escape' || e.code === 'KeyP')) paused && !countUntil ? resume() : pause();
  if (paused && e.code === 'Enter') resume();
  if (!running && !$('screen').hidden && !$('screen').dataset.panel && !document.body.classList.contains('choosing') && (e.code === 'Enter' || e.code === 'Space' || e.code === 'KeyR')) start();
});
addEventListener('keyup', (e) => held.delete(e.code));
// the key list at the side: shown until you hide it, and remembered
function showGuide(on) {
  $('guide-list').hidden = !on;
  $('guide-toggle').textContent = on ? 'HIDE CONTROLS (H)' : 'CONTROLS (H)';
  $('guide-toggle').setAttribute('aria-expanded', on);
}
showGuide(platform.get('dashcam-guide') !== 'off');
function toggleGuide() {
  const on = $('guide-list').hidden;
  showGuide(on);
  platform.set('dashcam-guide', on ? 'on' : 'off');
}
$('guide-toggle').addEventListener('pointerdown', (e) => e.preventDefault()); // or Space, the handbrake, would press it again
$('guide-toggle').addEventListener('click', (e) => { toggleGuide(); e.currentTarget.blur(); });
addEventListener('blur', () => held.clear());
// desktop or mobile: asked every visit, with the likely answer already picked out
function choose(mobile) {
  touchScreen = mobile;
  document.body.classList.toggle('touch', mobile);
  document.body.classList.remove('choosing');
  resize();
}
$('desktop').addEventListener('click', () => choose(false));
$('mobile').addEventListener('click', () => choose(true));
$(matchMedia('(pointer: coarse)').matches ? 'mobile' : 'desktop').focus();
// a phone turned upright mid-run waits for you
matchMedia('(orientation: portrait)').addEventListener('change', (e) => { if (e.matches && touchScreen) pause(); });
for (const button of document.querySelectorAll('[data-key]')) {
  button.addEventListener('pointerdown', (e) => { e.preventDefault(); button.setPointerCapture(e.pointerId); held.add(button.dataset.key); });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) button.addEventListener(type, () => held.delete(button.dataset.key));
}
$('pause-button').addEventListener('click', () => pause());

// ---------- steering wheel ----------
let rig = { map: {}, sensitivity: 3, manual: false }, pedals = null, setup = null, paddleGear = 1;
try { Object.assign(rig, JSON.parse(platform.get('dashcam-wheel')) || {}); } catch { /* garbled */ }
const saveRig = () => platform.set('dashcam-wheel', JSON.stringify(rig));
function findPad() {
  const pads = [...(navigator.getGamepads?.() || [])].filter(Boolean);
  return pads.find((p) => /G920|G29|G923|wheel|046d/i.test(p.id)) || pads[0];
}
function showRig(text) {
  const learned = Object.keys(rig.map).length;
  $('wheel-status').textContent = text || (!findPad() ? 'Plug in the wheel, then press any button on it.' : learned ? (rig.map.flash ? 'Wheel ready.' : 'Wheel ready. Press SET UP AGAIN to add the high-beam button.') : 'Wheel found. Press SET UP.');
  $('wheel-setup').textContent = setup ? 'CANCEL' : learned ? 'SET UP AGAIN' : 'SET UP';
  $('wheel-skip').hidden = !setup;
}
function nextStep() {
  setup.at++;
  const step = STEPS[setup.at];
  if (!step) { rig.map = setup.map; setup = null; saveRig(); showRig('Done. Your wheel is ready.'); return; }
  setup.learn = learner(step[2]);
  showRig(`${setup.at + 1}/${STEPS.length}: ${step[1]}`);
}
$('wheel-setup').addEventListener('click', () => {
  if (setup) { setup = null; showRig(); return; }
  if (!findPad()) { showRig(); return; }
  setup = { at: -1, map: {} };
  nextStep();
});
$('wheel-skip').addEventListener('click', () => setup && nextStep());
$('wheel-sense').value = rig.sensitivity;
$('wheel-sense').addEventListener('input', (e) => { rig.sensitivity = Number(e.target.value); saveRig(); });
$('wheel-manual').checked = rig.manual;
$('wheel-manual').addEventListener('input', (e) => { rig.manual = e.target.checked; saveRig(); });
addEventListener('gamepadconnected', () => showRig());
addEventListener('gamepaddisconnected', () => { setup = null; showRig(); });
showRig();
// once a frame: read the wheel, run the setup, and act on its buttons
function pollWheel(now) {
  const pad = findPad(), before = pedals;
  if (setup) {
    pedals = null;
    const got = pad && setup.learn(pad, now);
    if (got) { setup.map[STEPS[setup.at][0]] = got; nextStep(); }
    return;
  }
  pedals = pad ? readWheel(pad, rig.map, rig.sensitivity) : null;
  if (!pedals || !before) return;
  if (pedals.pause && !before.pause) {
    if (running) paused && !countUntil ? resume() : pause();
    else if (!$('screen').hidden && !$('screen').dataset.panel && !document.body.classList.contains('choosing')) start();
  }
  if (pedals.up && !before.up) paddleGear = Math.min(6, paddleGear + 1);
  if (pedals.down && !before.down) paddleGear = Math.max(1, paddleGear - 1);
}

function readInput() {
  const key = (...codes) => codes.some((c) => held.has(c));
  const steer = (key('KeyD') ? 1 : 0) - (key('KeyA') ? 1 : 0);
  const brake = key('KeyS', 'ArrowDown');
  // on a touch screen the gas is held for you unless you brake
  const input = { steer, gas: key('KeyW') || (touchScreen && !brake), brake, boost: key('ShiftLeft', 'ShiftRight'), handbrake: key('Space'), flash: key('KeyF'), smoke: key('KeyZ') || (jay === 'cig' && key('KeyJ', 'ArrowUp')), drink: key('KeyX') || (jay === 'beer' && key('KeyJ', 'ArrowUp')), joint: jay !== 'cig' && jay !== 'beer' && key('KeyJ', 'ArrowUp') };
  const byHand = modes.manual && !touchScreen; // no gear buttons on a phone
  if (byHand) input.gear = paddleGear;
  game.modes.manual = byHand;
  if (!pedals || !Object.keys(rig.map).length) return input;
  // keys still work alongside the wheel
  if (!steer) { input.steer = pedals.steer; input.wheel = !!rig.map.steer; }
  input.gas = input.gas ? 1 : pedals.gas;
  input.brake = input.brake ? 1 : pedals.brake;
  input.boost ||= pedals.boost;
  input.handbrake ||= pedals.handbrake;
  input.flash ||= pedals.flash;
  // with a stick it is whatever gear the stick is in; with paddles, whatever you last clicked to
  if (byHand || rig.manual) {
    input.gear = pedals.hasStick ? pedals.gear : paddleGear;
    game.modes.manual = true; // shifting yourself on the wheel pays the same
  }
  return input;
}

// ---------- visual effect settings ----------
// sliders run 0 to 1, switches are true or false; all of it is remembered in this browser
const EFFECTS = {
  driver: ["Driver's seat", false], // picked on the start screen, not in the list
  lens: ['Lens filter and grain', 0.5], blur: ['Speed blur', 0.25], wide: ['Wide view at speed', 0.5], rush: ['Road rush', 0.4],
  shake: ['Camera shake', 0.3], glow: ['Glow', 0.8], glare: ['Lamp glare', true], glass: ['Windshield and wipers', true],
  falling: ['Falling snow and rain', true], stutter: ['Camera freezes', false], tear: ['Screen tears', false],
  bitrate: ['Bitrate drops', false], static: ['Crash static', false], overlay: ['Camera overlay', false],
};
const fx = Object.fromEntries(Object.entries(EFFECTS).map(([key, [, on]]) => [key, on]));
try {
  const saved = JSON.parse(platform.get('dashcam-fx2')) || {};
  for (const key in fx) if (typeof saved[key] === typeof fx[key]) fx[key] = saved[key];
} catch { /* garbled */ }
// your own eyes, not a camera: what only a camera does to the picture is off, and pays nothing
// shake, glare, speed blur and the wide view stay: your own eyes get those too
const NO_CAMERA = { lens: 0, stutter: false, tear: false, bitrate: false, static: false, overlay: false };
const cam = {}; // what is really in force
let inHand = null; // the vape or joint in your fist, set with the game modes
const look = () => Object.assign(cam, fx, fx.driver && NO_CAMERA);
// only what can actually be seen pays: no snow in clear weather, and a glitch once it has first happened
const seen = { stutter: true, tear: true, bitrate: true };
const MODES = { heat: ['Heat meter', true], dropoff: ['Pick-up & drop-off', false], ice: ['Black ice', false], manual: ['Manual gears (Q down, E up)', false], vices: ["Smokes and drinks (driver's seat, free)", true], chase: ['Cop chase', true], squeeze: ['Truck squeeze', true] };
const modes = Object.fromEntries(Object.entries(MODES).map(([key, [, on]]) => [key, on]));
try { Object.assign(modes, JSON.parse(platform.get('dashcam-modes')) || {}); } catch { /* garbled */ }
const worn = () => ({
  ...look(),
  falling: weather !== 'clear' && fx.falling, glass: weather !== 'clear' && fx.glass, glow: bloom.enabled && fx.glow,
  stutter: seen.stutter && cam.stutter, tear: seen.tear && cam.tear, bitrate: seen.bitrate && cam.bitrate,
});
// the two ways to play: the dashcam is paid for what it puts you through; in the driver's seat only your own choices pay
const basePay = () => (fx.driver ? 1 : multiplier(worn()));
function showWorth() {
  const worth = `\u00D7${payOf({ mult: basePay(), modes }).toFixed(2)}`;
  $('fx-worth').textContent = worth;
  $('mult').textContent = worth;
}
function applyFx() {
  look();
  cockpit.visible = cam.driver;
  glass.show(fx.glass, !cam.driver);
  if (!!grade.uniforms.clean.value !== !!cam.driver) {
    grade.uniforms.clean.value = cam.driver ? 1 : 0;
    resize(); // the frame changes shape with the view
  }
  camera.position.x = cam.driver ? -0.34 : 0; // the driver's seat; set here too, for switching while paused
  if (cam.driver) cockpit.update({ hold: inHand });
  showWorth();
  document.body.classList.toggle('overlay', cam.overlay);
  bloom.strength = 0.72 * fx.glow;
  onGlass.enabled = true; // the car's inside and whatever is in your hand are drawn in this pass too
  snow.points.visible = weather === 'snow' && fx.falling;
  grade.uniforms.lens.value = cam.lens;
  grade.uniforms.shine.value = cam.glare ? 1 : 0;
  $('static').style.visibility = cam.static ? '' : 'hidden';
  lastTick = -1;
}
function showFx() {
  $('fx').replaceChildren(...Object.entries(EFFECTS).filter(([key]) => key !== 'driver').map(([key, [label, standard]]) => {
    const row = document.createElement('label'), input = document.createElement('input'), slider = typeof standard === 'number';
    if (slider) Object.assign(input, { type: 'range', min: 0, max: 1, step: 0.05, value: fx[key] });
    else Object.assign(input, { type: 'checkbox', checked: fx[key] });
    input.addEventListener('input', () => {
      fx[key] = slider ? Number(input.value) : input.checked;
      platform.set('dashcam-fx2', JSON.stringify(fx));
      applyFx();
    });
    input.disabled = fx.driver && key in NO_CAMERA; // nothing for it to do in first person
    const name = document.createElement('span');
    name.textContent = label;
    if (BONUS[key] && !fx.driver) {
      const pay = document.createElement('em');
      pay.textContent = ` +${Math.round(BONUS[key] * 100)}%`;
      name.append(pay);
    }
    row.append(name, input);
    return row;
  }));
}
$('fx-reset').addEventListener('click', () => {
  for (const key in fx) if (key !== 'driver') fx[key] = EFFECTS[key][1];
  platform.set('dashcam-fx2', JSON.stringify(fx));
  showFx();
  applyFx();
});
$('fx-chaos').addEventListener('click', () => { // everything on, for the most points
  for (const key in fx) if (key !== 'overlay' && key !== 'driver') fx[key] = typeof fx[key] === 'number' ? 1 : true;
  platform.set('dashcam-fx2', JSON.stringify(fx));
  showFx();
  applyFx();
});
showFx();
applyFx();

// ---------- missions and paint ----------
let career = loadCareer(platform.get('dashcam-career')), run = newRun(), toastUntil = 0, bonusUntil = 0;
// the pop-up for a close pass
function callOut({ points, razor, combo }) {
  const el = $('bonus');
  el.textContent = `${razor ? 'RAZOR ' : ''}+${points}${combo > 1 ? `  \u00D7${combo}` : ''}`;
  el.classList.toggle('razor', razor);
  el.hidden = false;
  el.style.animation = 'none';
  void el.offsetWidth; // so a second pass pops again
  el.style.animation = '';
  bonusUntil = performance.now() + 900;
}
const keep = () => platform.set('dashcam-career', JSON.stringify(career));
let toastAt = -1e4;
// free mode has no points, so what the game says leaves them out
const plain = (text) => (game.free ? text.replace(/ \u00B7 POINTS \+\d+%| \u00B7 \u00D7\d+| \u00D7\d+$| \+\d+%|\n\+[\d,]+| \u00B7 WORTH \d+|\nA QUARTER OF YOUR SCORE IS GONE/gm, '') : text);
function toast(text, seconds = 3) {
  const now = performance.now(); // two raised in the same moment are both shown
  $('toast').textContent = now - toastAt < 100 ? `${$('toast').textContent}\n${text}` : text;
  toastAt = now;
  toastUntil = performance.now() + seconds * 1000;
}
function showCareer() {
  $('stars').textContent = `\u2605 ${career.stars}`;
  $('missions').replaceChildren(...career.active.map((index) => {
    const m = mission(index, run), item = document.createElement('li'), count = document.createElement('span');
    count.textContent = `${m.have}/${m.need}`;
    item.append(m.text, count);
    return item;
  }));
  $('paints').replaceChildren(...PAINTS.map(([name, color, stars], i) => {
    const b = document.createElement('button'), open = career.stars >= stars;
    b.type = 'button';
    b.disabled = !open;
    b.textContent = open ? '' : `\u2605${stars}`;
    b.title = open ? `${name} paint` : `${name} paint: needs ${stars} stars`;
    b.setAttribute('aria-label', b.title);
    b.setAttribute('aria-pressed', career.paint === i);
    b.style.setProperty('--paint', `#${color.toString(16).padStart(6, '0')}`);
    b.addEventListener('click', () => { career.paint = i; keep(); wear(); showCareer(); $('paints').children[i].focus(); });
    return b;
  }));
}
function wear() {
  hoodPaint.color.setHex(PAINTS[career.paint][1]);
  lastTick = -1;
}
function score() {
  Object.assign(run, { km: game.dist / 1000, score: game.score, kmh: Math.max(run.kmh, game.v * 3.6) });
  const done = settle(career, run);
  if (!done.length) return;
  keep();
  toast(`\u2605 MISSION COMPLETE\n${done.join('\n')}`);
  sound.beep();
}
wear();
showCareer();
platform.onMute((on) => sound.silence(on));

// ---------- game loop ----------
let game = createGame(), running = false, shake = 0;
const meshes = new Map(); // traffic car -> { mesh, key }
let best = 0;
best = Number(platform.get('gapshot-best')) || 0;
function start() {
  openPanel('');
  cockpit.reset();
  eventUntil = 0;
  // the recorder's hiccups count from the start of the run, not from when the page opened
  const began = performance.now();
  stallAt = began + rand(30000, 40000); tearAt = began + rand(20000, 25000); dropAt = began + rand(40000, 50000);
  stallEnd = tearEnd = dropEnd = 0;
  seen.stutter = seen.tear = seen.bitrate = false;
  showWorth();
  life.fill(0);
  glass.clear();
  for (const { mesh } of meshes.values()) scene.remove(mesh); // shapes are shared, nothing to free
  meshes.clear();
  game = createGame();
  applyModes();
  taped = 0;
  bonusUntil = 0;
  run = newRun();
  paddleGear = 1;
  platform.playing(true);
  toast((touchScreen ? 'ARROWS STEER \u00B7 THE GAS IS ON' : 'W GAS \u00B7 A D STEER \u00B7 F FLASH \u00B7 P PAUSE') + (free ? '' : '\nPASS CLOSE TO SCORE'), 5);
  running = true;
  $('screen').hidden = true;
  $('go').blur();
  sound.start();
}
$('go').addEventListener('click', () => {
  $('go').blur();
  paused ? resume() : start();
});

function showStats(record) {
  $('s-score').textContent = Math.floor(game.score);
  $('s-dist').textContent = `${(game.dist / 1000).toFixed(1)} km`;
  $('s-time').textContent = `${Math.floor(taped / 60)}:${String(Math.floor(taped % 60)).padStart(2, '0')}`;
  $('s-best').textContent = Math.floor(Math.max(best, game.score));
  $('s-best').classList.toggle('record', record);
  $('stats').hidden = false;
}

// ---------- menus ----------
// three of them: main (everything that can be changed), pause and wreck (nothing that can)
function showMenu(state) {
  openPanel('');
  $('screen').dataset.state = state;
  $('menu-button').textContent = state === 'pause' ? 'END RUN' : 'MAIN MENU';
}
// one panel at a time, over the menu; '' goes back to it
function openPanel(name) {
  if (name !== 'wheel' && setup) { setup = null; showRig(); } // leaving the wheel panel ends its setup, or it would learn from your driving
  const was = $('screen').dataset.panel;
  for (const panel of $('panels').querySelectorAll('section')) panel.hidden = panel.id !== name;
  if (name) $('screen').dataset.panel = name;
  else delete $('screen').dataset.panel;
  if (name) $('back').focus();
  else if (was) $('tabs').querySelector(`[data-panel="${was}"]`)?.focus();
}
for (const tab of document.querySelectorAll('#tabs button')) tab.addEventListener('click', () => openPanel(tab.dataset.panel));
$('back').addEventListener('click', () => openPanel(''));
function mainMenu() {
  cockpit.reset();
  if (running) { // ending from pause: keep the best score, drop the run
    if (!game.free && game.score > best) {
      best = game.score;
      platform.set('gapshot-best', String(Math.floor(best)));
    }
    running = paused = false;
    countUntil = 0;
    sound.hide(false);
  }
  for (const { mesh } of meshes.values()) scene.remove(mesh);
  meshes.clear();
  game = createGame();
  applyModes();
  seen.stutter = seen.tear = seen.bitrate = true;
  showWorth();
  run = newRun(); // missions count within one run
  showCareer();
  $('stats').hidden = true;
  $('tag').textContent = '\u25B6 PLAY \u00B7 TAPE 07';
  $('title').innerHTML = 'DASHCAM<br>RUSH';
  $('msg').innerHTML = 'Snow on the freeway, camera rolling.<span class="pts"> Pass close to score and charge your boost.</span>';
  $('go-label').textContent = 'DRIVE';
  showMenu('main');
}
$('menu-button').addEventListener('click', () => {
  // ending a run cannot be undone, so it takes two presses
  if (running && $('menu-button').textContent === 'END RUN') $('menu-button').textContent = 'PRESS AGAIN TO END'; // keeps focus, for a second Enter
  else { mainMenu(); $('menu-button').blur(); }
});
$('menu-button').addEventListener('keydown', (e) => { if (e.repeat) e.preventDefault(); }); // a held Enter is not a second press

// ---------- pause ----------
// paused covers both the menu and the countdown back in; countUntil is 0 while the menu is up
let paused = false, pausedAt = 0, countUntil = 0;
function pause() {
  if (!running || (paused && !countUntil)) return;
  $('cop').style.opacity = 0;
  if (!paused) pausedAt = performance.now();
  paused = true;
  countUntil = 0;
  held.clear();
  // hold a clean picture of where you are, not a half torn one
  grade.uniforms.tear.value.set(0, 0, 0);
  grade.uniforms.starve.value = grade.uniforms.glitch.value = 0;
  document.body.classList.remove('stalled', 'starved');
  lastTick = -1;
  $('tag').textContent = '\u275A\u275A PAUSED';
  $('title').textContent = 'PAUSED';
  $('msg').textContent = touchScreen ? 'Tape stopped. Tap RESUME to carry on.' : 'Tape stopped. Press Esc or P to carry on.';
  $('go-label').textContent = 'RESUME';
  showMenu('pause');
  showStats(!game.free && game.score > best);
  showCareer();
  platform.playing(false);
  $('count').hidden = true;
  $('bonus').hidden = true;
  $('beam').classList.remove('on');
  $('screen').hidden = false;
  // fade the driving out, so only the beeps are heard on the countdown
  sound.update(game, { running: false, speed: 0, throttle: 0, weather });
  sound.hide(true);
}
function resume() {
  if (!paused || countUntil) return;
  openPanel('');
  countUntil = performance.now() + 3000;
  $('count').textContent = '';
  $('count').hidden = false;
  $('screen').hidden = true;
  sound.hide(false);
}
function countDown(now) {
  const left = Math.ceil((countUntil - now) / 1000);
  if (left > 0) {
    if ($('count').textContent !== String(left)) { $('count').textContent = left; sound.beep(); }
    return;
  }
  // the recorder's hiccups and the event lock pick up where they left off
  const away = now - pausedAt;
  stallAt += away; stallEnd += away; tearAt += away; tearEnd += away; dropAt += away; dropEnd += away; eventUntil += away;
  paused = false;
  countUntil = 0;
  $('count').hidden = true;
  platform.playing(true);
}

function end() {
  platform.playing(false);
  seen.stutter = seen.tear = seen.bitrate = true; // the menu shows the full rate
  showWorth();
  running = false;
  shake = 1;
  sound.wreck();
  const record = !game.free && game.score > best;
  if (record) {
    best = game.score;
    platform.set('gapshot-best', String(Math.floor(best)));
    platform.happy();
  }
  $('tag').textContent = '\u25A0 SIGNAL LOST';
  $('title').textContent = 'WRECKED';
  $('msg').textContent = record ? 'New best run on this tape.' : 'The recording ends here.';
  showStats(record);
  showCareer();
  $('go-label').textContent = 'DRIVE AGAIN';
  showMenu('wreck');
  setTimeout(() => { if (!running) $('screen').hidden = false; }, 700);
}

// ---------- blackout ----------
// draw nothing but vehicle lights: everything solid goes black (so it still hides what is behind it),
// everything see-through is left out, and it is all put back straight after
const unlit = new THREE.MeshBasicMaterial({ color: 0x000000, fog: false }), black = new THREE.Color(0), haze = new THREE.Color();
const unlitMany = unlit.clone(); // sharing one material with the instanced meshes rebuilds it every switch
function shoot() {
  // one mirror a frame; both when paused, since nothing else will be drawn
  if (cam.driver) for (let n = paused ? 2 : 1; n--;) cockpit.reflect(renderer, scene, game.x, mirror);
  composer.render();
}
function draw() {
  if (!grade.uniforms.dark.value || grade.uniforms.beam.value > 0) return shoot(); // a flash shows the road
  const undo = [], sky = scene.background;
  scene.traverse((o) => {
    if (!o.visible || !(o.isMesh || o.isPoints || o.isLine || o.isSprite) || o.material.userData?.lamp) return;
    const was = o.material, list = [was].flat(); // a box can carry one material a face
    if (list[0].userData.cab) { // your own cabin: black, but still in the way
      // meshes share materials, so a colour already black is left alone, or black is what gets put back
      for (const c of list.flatMap((m) => [m.color, m.emissive])) {
        const hex = c?.getHex();
        if (!hex) continue;
        c.setHex(0);
        undo.push(() => { c.setHex(hex); });
      }
      return;
    }
    if (o.isMesh && !was.transparent && o !== mirror) { // hiding the mirror also skips its extra render
      o.material = o.isInstancedMesh ? unlitMany : unlit;
      undo.push(() => { o.material = was; });
    } else {
      o.visible = false;
      undo.push(() => { o.visible = true; });
    }
  });
  haze.copy(scene.fog.color);
  scene.fog.color.copy(black);
  scene.background = black;
  cockpit.power(false);
  shoot();
  cockpit.power(true);
  for (const put of undo) put();
  scene.fog.color.copy(haze);
  scene.background = sky;
}

// ---------- game modes ----------
// the chase and the truck squeeze are always on, unless it is free mode
let free = platform.get('dashcam-free') === 'on';
const J_NAMES = { cart: 'cart', bar: 'geek bar', joint: 'joint', cig: 'cigarette', beer: 'beer' };
let jay = J_NAMES[platform.get('dashcam-j')] ? platform.get('dashcam-j') : 'cart'; // what J lights up; changeable from pause too
$('j-pick').addEventListener('click', (e) => {
  e.currentTarget.blur();
  pickJ(1);
});
function pickJ(by) {
  if (running && (game.toking > 0 || game.smoking > 0 || game.sipping > 0)) return; // your hand is busy
  const all = Object.keys(J_NAMES);
  jay = all[(all.indexOf(jay) + by + all.length) % all.length];
  platform.set('dashcam-j', jay);
  applyModes();
  applyFx(); // shows the swap at once, paused or not
}
const applyModes = () => {
  game.free = free;
  game.cart = jay === 'cart' || jay === 'bar'; // both vapes hit the same way
  game.pen = jay;
  for (const el of document.querySelectorAll('.jname')) el.textContent = J_NAMES[jay];
  $('joint-button').textContent = jay === 'bar' ? 'BAR' : jay.toUpperCase();
  $('j-pick').textContent = `J KEY: ${J_NAMES[jay].toUpperCase()}`;
  game.modes = { ...modes, chase: !free || modes.chase, squeeze: !free || modes.squeeze, vices: modes.vices && (fx.driver || free) };
  $('smoke-button').hidden = $('drink-button').hidden = $('joint-button').hidden = !game.modes.vices;
  inHand = game.modes.vices ? jay : null;
};
$('mode-list').replaceChildren(...Object.entries(MODES).map(([key, [label]]) => {
  const row = document.createElement('label'), input = document.createElement('input');
  input.type = 'checkbox';
  input.checked = !!modes[key];
  input.addEventListener('input', () => { modes[key] = input.checked; if (key === 'manual' && running) paddleGear = game.car.gear + 1; platform.set('dashcam-modes', JSON.stringify(modes)); applyModes(); showWorth(); });
  const name = document.createElement('span'), pay = document.createElement('em');
  name.textContent = label;
  pay.textContent = MODE_BONUS[key] ? ` +${Math.round(MODE_BONUS[key] * 100)}%` : '';
  name.append(pay);
  row.append(name, input);
  if (key === 'manual') row.className = 'desk-only';
  if (key === 'chase' || key === 'squeeze') row.className = 'free-only'; // always on in the scored styles
  return row;
}));
applyModes();

// picked before a run and locked until it ends, so nobody swaps views halfway. Free mode may, from pause
function setStyle(driver, wantFree = free) {
  if (running && !free) return;
  if (running) wantFree = true; // a run stays what it started as
  fx.driver = driver;
  free = wantFree;
  platform.set('dashcam-fx2', JSON.stringify(fx));
  platform.set('dashcam-free', free ? 'on' : 'off');
  document.body.classList.toggle('driver', driver);
  document.body.classList.toggle('free', free);
  for (const [id, on] of [['style-dashcam', !free && !driver], ['style-driver', !free && driver], ['style-free', free], ['cam-dashcam', !driver], ['cam-driver', driver]]) $(id).setAttribute('aria-pressed', on);
  $('fx-note').textContent = free ? 'Set the picture however you like it.' : driver ? 'In the driver\u2019s seat these change the look only. Drinks are what pay here.' : 'More effects make it harder to see, and every point is worth more. Glitches start paying once they start happening.';
  applyModes();
  showFx();
  applyFx();
  showPixels();
}
function showPixels() {
  $('cam-pixels').textContent = `PIXEL LOOK: ${pixelLook ? 'ON' : 'OFF'}`;
  $('cam-pixels').setAttribute('aria-pressed', pixelLook);
  resize(); // redraws, so it shows while paused too
}
$('cam-pixels').addEventListener('click', (e) => {
  e.currentTarget.blur();
  pixelLook = !pixelLook;
  platform.set('dashcam-pixels', pixelLook ? 'on' : 'off');
  showPixels();
});
for (const [id, driver, wantFree] of [['style-dashcam', false, false], ['style-driver', true, false], ['style-free', undefined, true], ['cam-dashcam', false], ['cam-driver', true]]) {
  $(id).addEventListener('click', (e) => { e.currentTarget.blur(); setStyle(driver ?? fx.driver, wantFree); });
}
setStyle(fx.driver);

// patches of black ice on the road, seen only in the high beams
const icePaint = new THREE.MeshBasicMaterial({ color: 0x1a4a80, transparent: true, opacity: 0.28, blending: THREE.AdditiveBlending, depthWrite: false });
const icePatches = Array.from({ length: 3 }, () => {
  const m = new THREE.Mesh(new THREE.CircleGeometry(0.5, 24).rotateX(-Math.PI / 2), icePaint);
  m.visible = false;
  scene.add(m);
  return m;
});
let darkFor = 0, lightsDie = false, flashAt = -1e4;

// everything the events add to the picture, once a frame
function showGimmicks(now, dt) {
  icePatches.forEach((m, i) => {
    const p = running && game.patches?.[i];
    m.visible = !!p && p.seen > 0;
    if (p) { m.position.set(p.x, 0.03, p.z); m.scale.set(3.2, 1, p.len); }
  });
  // a tunnel's lights give out a moment after you are inside, and stutter as they go
  const inside = running && scenery.covers(0);
  if (inside && !darkFor) lightsDie = Math.random() < RULES.darkChance; // rolled once a tunnel
  darkFor = inside ? darkFor + dt : 0;
  const failed = lightsDie && darkFor > 1.2;
  const out = failed && !(cam.stutter && darkFor < 1.8 && Math.floor(darkFor * 14) % 2);
  game.dark = failed;
  if (failed && darkFor - dt <= 1.2) toast(plain(`LIGHTS OUT \u00B7 \u00D7${RULES.darkPay}\n${touchScreen ? 'FLASH' : 'F'} TO SEE`), 2);
  grade.uniforms.dark.value = out ? 1 : 0;
  grade.uniforms.beam.value = Math.max(0, 1 - (now - flashAt) / 700);
  const lines = running ? plain(status(game).split('\n').slice(0, 3).join('\n')) : '';
  if (running) { // heat pays too, so show the real rate
    const rate = `\u00D7${payOf(game).toFixed(2)}`;
    if ($('mult').textContent !== rate) $('mult').textContent = rate;
  }
  if ($('objective').textContent !== lines) $('objective').textContent = lines;
  const cop = running && game.cop;
  $('cop').style.opacity = cop ? Math.max(0.25, Math.min(1, 1.2 - cop.gap / 250)) : 0;
}

const sparks = createSparks(scene);
let beamUntil = 0;
// sparks come off the side of your car that is touching
const spray = (side, z, count) => sparks.burst(game.x + side * 0.95, 0.75, Math.max(-3.2, Math.min(-1.4, z)), game.v, count);

// the police behind you: out of the windshield's sight, but there in both mirrors
let cruiser = null;
const beacons = [0xff1020, 0x1840ff].map((color) => {
  const m = new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(6) });
  m.userData.lamp = true; // still flashing when a tunnel blacks out
  return new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.18, 0.3), m);
});
function syncPolice(now) {
  const cop = running && game.cop;
  if (cop && !cruiser) {
    cruiser = makeTraffic('sedan', coat(0xf2f4f8));
    beacons.forEach((b, i) => { b.position.set(i ? 0.32 : -0.32, 1.62, 0.2); cruiser.add(b); });
    cruiser.position.x = game.x;
    scene.add(cruiser);
  }
  if (!cruiser) return;
  if (cop && !cruiser.visible) cruiser.position.x = game.x - 0.6; // a new chase starts behind you
  // traffic you have passed gives way to it, so nothing drives through it in the mirrors
  for (const [c, { mesh }] of meshes) mesh.visible = !(cop && Math.abs(c.x - cruiser.position.x) < 1.9 && Math.abs(c.z - cruiser.position.z) < 4.6);
  cruiser.visible = !!cop;
  if (!cop) return;
  // closer than the real gap, so it still reads in a small mirror: 6 m when it has you, 80 m as you lose it
  cruiser.position.z = 6 + Math.max(0, cop.gap) * 0.25;
  cruiser.position.x += (game.x - 0.6 - cruiser.position.x) * 0.03;
  const red = Math.floor(now / 160) % 2 === 0;
  beacons[0].visible = red;
  beacons[1].visible = !red;
}

function syncTraffic() {
  for (const c of game.cars) {
    let entry = meshes.get(c);
    const key = c.type && `${c.type}${c.color}${hasModel(c.type)}`; // rebuilt once its model has arrived
    if (entry && entry.key !== key) { scene.remove(entry.mesh); meshes.delete(c); entry = null; }
    if (!c.type) continue;
    if (!entry) {
      entry = { key, mesh: makeTraffic(c.type, paints[c.color]) };
      meshes.set(c, entry);
      scene.add(entry.mesh);
    }
    entry.mesh.position.set(c.x, 0, c.z);
    entry.mesh.rotation.y = -c.yaw;
    const flash = (c.blink > 0 || c.from !== c.lane) && Math.floor(performance.now() / 170) % 2 === 0;
    entry.mesh.userData.blinkers.forEach((b, i) => { b.visible = flash && (i ? 1 : -1) === Math.sign(c.next - c.from); });
  }
}

const RUSH = 1.55; // the road streams past faster than the speedometer says; traffic is unchanged
// TV snow for a wrecked camera: coarse grain, torn lines, and a dark bar rolling down
const noise = $('static').getContext('2d'), grain = noise.createImageData(320, 240), dots = new Uint32Array(grain.data.buffer);
function drawStatic(now) {
  const roll = (now * 0.12) % 300 - 30;
  for (let y = 0, i = 0; y < 240; y++) {
    const dim = (Math.abs(y - roll) < 22 ? 0.45 : 1) * (Math.random() < 0.04 ? 1.5 : 1);
    for (let x = 0; x < 320; x++, i++) {
      const v = Math.min(255, Math.random() * 215 * dim) | 0;
      dots[i] = 0xff000000 | (v << 16) | (v << 8) | v;
    }
  }
  noise.putImageData(grain, 0, 0);
}

// a machine that cannot keep up gets a softer picture, a step at a time (it stays that way)
let slow = 0, frames = 0;
function adapt(seconds) {
  if (document.hidden || seconds > 0.5) return; // a hitch or a sleeping tab says nothing
  slow += seconds;
  if (++frames < 90) return;
  if (slow / frames > 1 / 40 && quality < 2) {
    quality++;
    renderer.setPixelRatio(Math.min(devicePixelRatio, quality > 1 ? 0.7 : 0.9));
    composer.setPixelRatio(quality > 1 ? 0.55 : 0.65);
    bloom.enabled = quality < 2;
    showWorth();
    resize();
  }
  slow = frames = 0;
}
let last = performance.now(), travelled = 0, crossed = -1, taped = 0; // seconds of this run on the tape
renderer.setAnimationLoop((now) => {
  const real = (now - last) / 1000, dt = Math.min(real, 0.1);
  last = now;

  pollWheel(now);

  if (paused) {
    document.body.classList.remove('playing');
    if (countUntil) countDown(now);
    if (lastTick === -1) { draw(); lastTick = 0; }
    return;
  }

  if (running) {
    adapt(real);
    // the car and traffic always move in small steps, however slow the picture is
    game.mult = basePay();
    const input = readInput(), steps = Math.max(1, Math.ceil(dt * 60 - 0.05));
    for (let i = 0; i < steps && running; i++) for (const event of step(game, input, dt / steps)) {
      if (event.type === 'near' && !game.free) { run.near++; run.combo = Math.max(run.combo, game.combo); callOut(event); }
      if (!(game.free && event.type === 'near')) sound.event(event);
      if (event.type === 'crash') end();
      if (event.type === 'bump') { // harder hits shake and thud more
        shake = Math.max(shake, 0.2 + event.damage * 1.6);
        if (event.damage > 0.12) { // the G-sensor locks the clip
          eventUntil = now + 4000;
          sound.beep();
        }
      }
      if (event.type === 'scrape') { shake = Math.max(shake, 0.25); spray(event.side, -2, 3); }
      if (event.type === 'rub') { shake = Math.max(shake, 0.15); spray(event.side, event.z, 5); }
      if (event.type === 'flash') { beamUntil = now + 140; flashAt = now; }
      if (event.type === 'toast') toast(plain(event.text), 2.5);
      if (event.type === 'prize') sound.beep();
      if (event.type === 'brakecheck') toast('BRAKE CHECK!', 1.5);
    }
  }

  const speed = running ? game.v : 0;
  if (running && !game.free) score();
  sparks.update(dt);
  showGimmicks(now, dt);
  $('beam').classList.toggle('on', now < beamUntil);
  const total = Math.floor(game.score).toLocaleString('en-US');
  if ($('total').textContent !== total) $('total').textContent = total;
  if (!$('bonus').hidden && now > bonusUntil) $('bonus').hidden = true;
  if (running && touchScreen) $('boost-button').style.setProperty('--charge', `${Math.round(game.boost * 100)}%`);
  if ($('toast').hidden !== now > toastUntil) $('toast').hidden = now > toastUntil;
  document.body.classList.toggle('playing', running);
  if (running && game.onShoulder) shake = Math.max(shake, game.camping ? 0.3 : 0.1); // the rumble strip
  let warning = '';
  if (running && game.onShoulder) warning = game.camping ? 'GET OFF THE SHOULDER' : `SHOULDER ${game.shoulder.toFixed(1)}s`;
  // the countdown only shows once a plain lane change would be over
  else if (running && game.onLine && game.line < TUNE.lineTime - 0.5) warning = game.camping ? 'PICK A LANE' : `ON THE LINE ${game.line.toFixed(1)}s`;
  if ($('warn').textContent !== warning) $('warn').textContent = warning;
  $('warn').classList.toggle('bad', !!game.camping);
  if (running && game.camping) shake = Math.max(shake, 0.3);
  const scroll = running ? game.v * (1 + (RUSH - 1) * fx.rush) : game.crashed ? 0 : 12; // the menu drifts slowly
  travelled += scroll * dt;
  for (const t of scrolling) t.offset.y = ((travelled / TILE) * (t === grit ? GRIT_RATE : 1)) % 1;
  lampLight.offset.y = (travelled / LAMP_GAP) % 1;
  for (const { object, period } of movers) object.position.z = travelled % period;
  for (const gantry of signs.children) {
    if (running && gantry.position.z < 0 && gantry.position.z + scroll * dt >= 0 && !scenery.covers(0)) sound.whoosh(0, speed / 60);
    gantry.position.z += scroll * dt;
    if (gantry.position.z > 150) gantry.position.z -= SIGN_GAP * signs.children.length;
  }
  for (let i = 0; i < DROPS * 6; i += 3) rain[i + 2] += scroll * dt;
  for (let i = 0; i < DROPS * 6; i += 6) {
    rain[i + 1] -= 14 * dt; rain[i + 4] -= 14 * dt;
    const low = rain[i + 1] < 0, past = rain[i + 2] > 12;
    if (low) { rain[i + 1] += 18; rain[i + 4] += 18; }
    if (past) { rain[i + 2] -= 82; rain[i + 5] = rain[i + 2] - 0.12; } else rain[i + 5] = rain[i + 2] - 0.12;
  }
  rainGeometry.attributes.position.needsUpdate = true;

  const bridge = scenery.bridgeZ;
  game.scroll = 1 + (RUSH - 1) * fx.rush;
  game.tunnelAt = scenery.z;
  const stop = running ? game.stop : null;
  scenery.update(scroll, dt, stop);
  person.update(game, now);
  const drunk = booze.uniforms.amount;
  drunk.value = running ? drunk.value + ((game.drunk || 0) - drunk.value) * Math.min(1, 1.5 * dt) : 0; // it creeps up on you
  booze.uniforms.time.value = now / 1000;
  const high = booze.uniforms.high;
  high.value = running ? high.value + (Number(game.high > 0) - high.value) * Math.min(1, 0.8 * dt) : 0;
  const haze = booze.uniforms.haze;
  haze.value = running && !game.dark ? haze.value + ((game.hotbox || 0) * 0.95 + (game.exhale || 0) * 0.15 - haze.value) * Math.min(1, 1.5 * dt) : 0;
  booze.enabled = drunk.value > 0.02 || high.value > 0.01 || haze.value > 0.01;
  gap.value.set(stop ? stop.side : 0, stop ? stop.z - BAY.half - BAY.taper : 0, stop ? stop.z + BAY.half + BAY.taper : 0);
  if (running && bridge < 0 && bridge > -9e3 && scenery.bridgeZ >= 0 && !scenery.covers(0)) sound.whoosh(0, speed / 45);
  // over a joint: front wheels, then rear
  const joint = Math.floor((travelled - 46.6) / JOINT);
  if (running && joint !== crossed) {
    shake = Math.max(shake, 0.08);
    sound.joint(2.8 / Math.max(8, speed), Math.min(1, speed / 40));
  }
  crossed = joint;
  hideLampsInTunnel();
  for (const gantry of signs.children) gantry.visible = !scenery.covers(gantry.position.z) && !(gap.value.x && gantry.position.z > gap.value.y && gantry.position.z < gap.value.z);
  const covered = scenery.covers(0);
  rainLines.visible = wet && !covered && fx.falling;
  snow.update(now, travelled, scenery.bridgeZ);
  wipe = glass.update(dt, speed, !covered && running, game.car.yaw, weather) * (fx.glass ? 1 : 0);
  sky.color.lerp(covered ? TUNNEL_SKY : NIGHT_SKY, Math.min(1, 5 * dt));
  tunnelZ.value = scenery.z;
  sky.intensity += ((covered ? 2 : 1.1) - sky.intensity) * Math.min(1, 5 * dt);

  syncTraffic();
  syncPolice(now);
  const c = game.car;
  beam.position.x = game.x;
  tires(dt, scroll);

  const rush = THREE.MathUtils.clamp((speed - 35) / (TUNE.boostSpeed - 35), 0, 1);
  shake *= Math.exp(-4 * dt);
  // a rigid mount: the car's own heave and buzz, ringing after a hit
  mount.update(game);
  const wave = (hz) => Math.sin(now * 0.00628 * hz), fast = Math.min(1, speed / 40);
  mount.lean.rotation.x += (0.003 * wave(1.4) * rush + 0.0022 * wave(11) * fast + shake * 0.03 * wave(9)) * cam.shake;
  mount.lean.rotation.z += (0.0016 * wave(13) * fast + shake * 0.012 * wave(7)) * cam.shake;
  camera.rotation.set(-0.07, c.yaw * 0.8 * 0.4, 0, 'YXZ'); // swings with the car, keeps the road in frame
  // the mount buzzes on its own, faster and harder with road speed and revs
  const revs = running ? c.rpm / 8000 : 0;
  camera.position.x = cam.driver ? -0.34 : 0; // the driver's seat
  camera.position.y = 1.32 + (0.0022 * fast * wave(19) + 0.004 * rush * wave(14) + 0.0011 * revs * wave(27)) * cam.shake;
  camera.rotation.z = (0.0016 * fast * wave(17) + 0.0028 * rush * wave(23)) * cam.shake + 0.008 * (game.drunk || 0) * Math.sin(now * 0.0013); // a slow, mild sway
  const flying = THREE.MathUtils.clamp((speed - 12) / 46, 0, 1);
  blur.uniforms.amount.value = 0.25 * flying * cam.blur;
  camera.fov += (76 + 28 * flying * cam.wide - camera.fov) * Math.min(1, 3 * dt);
  camera.updateProjectionMatrix();
  cockpit.update({ hands: game.car.hands, speed: speed * 3.6, rpm: game.car.rpm, boost: game.boost, smoking: running ? game.smoking : 0, toking: running ? game.toking : 0, sipping: running ? game.sipping : 0, hold: game.modes.vices ? jay : null, secs: game.hitAge || 0, blinker: !!game.blinker && running, trick: game.trick, dark: !!game.dark, now, dt });
  const ringing = !!game.ring && running;
  $('ring').hidden = !ringing;
  if (ringing) { // waits wide, then closes onto the gold ring
    const left = (game.ringAt - game.hitAge) / RULES.ringLead;
    $('ring-move').setAttribute('r', String(65 + 50 * Math.min(1, left)));
  }
  // where the far edge of the hood now falls in the picture
  grade.uniforms.lip.value = (1 - 0.377 / Math.tan((camera.fov * Math.PI) / 360)) / 2;
  blur.uniforms.lip.value = grade.uniforms.lip.value;
  grade.uniforms.wet.value = wet && !covered && fx.glass ? 1 : 0;
  grade.uniforms.bump.value = shake * cam.shake;
  const tick = Math.floor(now * 0.03); // the recorder takes 30 pictures a second
  grade.uniforms.seed.value = tick % 100;
  grade.uniforms.gop.value = (tick % 15) / 15;
  {
    const pulse = covered ? 0.5 : Math.cos(Math.PI * ((travelled / LAMP_GAP) % 1)) ** 8; // a lamp overhead
    exposure += ((covered ? 0.74 : 0.86 - 0.12 * pulse) - exposure) * Math.min(1, 3 * dt);
    cold += ((covered ? 0 : 1) - cold) * Math.min(1, 0.8 * dt);
    grade.uniforms.gain.value.set(1 - 0.02 * cold, 1, 1 + 0.035 * cold).multiplyScalar(exposure);
    grade.uniforms.lamp.value = pulse;
    const over = ((travelled + LAMP_GAP / 2) % LAMP_GAP) / LAMP_GAP; // 0.5 with a lamp right above
    grade.uniforms.sweep.value.set(over, covered ? 0 : Math.sin(Math.PI * over) ** 2);
    // the next lamp ahead on each side, where it shows on the glass
    camera.updateMatrixWorld();
    const ahead = (travelled % LAMP_GAP) - LAMP_GAP;
    for (const [uniform, side] of [[grade.uniforms.glareA, -1], [grade.uniforms.glareB, 1]]) {
      spot.set(side * 7.45, 8.9, ahead).project(camera);
      const strength = covered || scenery.covers(ahead) || Math.abs(ahead - scenery.bridgeZ) < 5 ? 0 : Math.exp(-(((ahead + 13) / 9) ** 2));
      uniform.value.set((spot.x + 1) / 2, (spot.y + 1) / 2, spot.z < 1 ? strength : 0);
    }
    // the recorder's own clock: today, late at night
    const two = (n) => String(Math.floor(n)).padStart(2, '0');
    if (running) taped += dt;
    const key = `${tick}${running}`;
    if (key !== stamped) {
      stamped = key;
      const d = new Date();
      d.setHours(23, 47, 0, 0);
      d.setTime(d.getTime() + now);
      $('mode').textContent = running ? 'RUSH-CAM  4:3' : 'PLAY \u25B6';
      const gear = running && game.modes.manual ? `  ${game.car.neutral ? 'N' : `G${game.car.gear + 1}`}${game.car.rpm > 7400 && game.car.gear < 5 ? ' \u25B2' : ''}` : ''; // the arrow says shift up
      $('speed').textContent = `${String(Math.round(speed * 3.6)).padStart(3, '0')} KM/H${gear}`;
      const tag = running ? `<span id="dot">\u25CF</span> REC${now < eventUntil ? '\nEVENT LOCK' : ''}` : '--:--';
      if ($('rectag').dataset.tag !== tag) { $('rectag').dataset.tag = tag; $('rectag').innerHTML = tag; }
      const month = d.toLocaleString('en-US', { month: 'short' });
      $('date').textContent = `PM ${two(d.getHours() % 12 || 12)}:${two(d.getMinutes())}\n${month} ${two(d.getDate())}.${d.getFullYear()}`;
      $('timecode').textContent = `${two(taped / 3600)}:${two((taped / 60) % 60)}:${two(taped % 60)}:${two((taped % 1) * 30)}`;
    }
  }

  const hp = $('cells').firstElementChild, percent = Math.ceil(game.health * 100);
  hp.style.transform = `scaleX(${game.health})`;
  hp.style.background = game.health > 0.5 ? '#fff' : game.health > 0.25 ? '#ffb020' : '#ff3b30';
  $('charge').textContent = `${percent}%`;
  $('health').setAttribute('aria-valuenow', percent);
  if (!cam.stutter) { stallEnd = 0; stallAt = Math.max(stallAt, now + 5000); }
  if (!cam.tear) { tearEnd = 0; tearAt = Math.max(tearAt, now + 4000); }
  if (!cam.bitrate) { dropEnd = 0; dropAt = Math.max(dropAt, now + 6000); }
  if (running && cam.stutter && now > stallAt) {
    seen.stutter = true;
    showWorth();
    // mostly a short hitch, sometimes a proper pause
    stallEnd = now + (Math.random() < 0.75 ? rand(90, 200) : rand(300, 550));
    stallAt = stallEnd + (Math.random() < 0.25 ? rand(150, 400) : rand(5000, 13000) / (1 + 0.3 * (game.heat || 0))); // they can come in pairs
    $('stall').firstElementChild.textContent = pick(['\u26A0 CAMERA ERROR: SD CARD SLOW', '\u26A0 RUSH-CAM: FRAMES LOST', '\u26A0 RUSH-CAM: SIGNAL INTERRUPTED']);
    sound.crackle((stallEnd - now) / 1000);
  }
  if (running && cam.tear && now > tearAt) {
    seen.tear = true;
    showWorth();
    tearEnd = now + rand(150, 450);
    tearAt = tearEnd + rand(1500, 5000) / (1 + 0.3 * (game.heat || 0));
  }
  if (running && cam.bitrate && now > dropAt) {
    seen.bitrate = true;
    showWorth();
    dropEnd = now + rand(1800, 3800);
    dropAt = dropEnd + rand(6000, 13000) / (1 + 0.3 * (game.heat || 0));
  }
  // what the player sees while the recorder chokes (the classes clear themselves)
  const stalled = running && now < stallEnd;
  const starved = running && now < dropEnd;
  document.body.classList.toggle('stalled', stalled);
  document.body.classList.toggle('starved', starved);
  if (starved && !stalled) $('stall').firstElementChild.textContent = '\u25BC LOW BITRATE';
  const input = running ? readInput() : {};
  sound.update(game, {
    running, speed, throttle: game.car.throttle, braking: !!input.brake, boosting: !!input.boost && game.boost > 0.02,
    covered, echoing: scenery.covers(0) || Math.abs(scenery.bridgeZ) < 9, weather, stalled, wipe,
  });
  const dead = !running && game.crashed;
  document.body.classList.toggle('dead', dead);
  if (dead && tick !== lastTick) drawStatic(now);
  if (tick !== lastTick && now >= stallEnd) {
    // the tear line wanders from picture to picture; the drop bites at once and recovers slowly
    const line = rand(0.2, 0.75);
    if (now < tearEnd) grade.uniforms.tear.value.set(line, line - rand(0.08, 0.2), rand(0.06, 0.16) * (Math.random() < 0.5 ? -1 : 1));
    else grade.uniforms.tear.value.set(0, 0, 0);
    grade.uniforms.starve.value = 0.55 * Math.min(1, Math.max(0, dropEnd - now) / 500); // hard to see through, never blind
    grade.uniforms.glitch.value = Math.max(0, 1 - (now - stallEnd) / 250);
    lastTick = tick;
    const yaw = mount.cabin.rotation.y + camera.rotation.y;
    grade.uniforms.skew.value = THREE.MathUtils.clamp((yaw - lastYaw) * 30, -3, 3) * 0.009;
    lastYaw = yaw;
    draw();
  }
});

window.dashcamRush = { get state() { return game; }, sound, start, renderer, composer, bloom, scenery, setWet }; // handy for poking at it in the console
