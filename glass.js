// Snow and rain on the glass. Flakes and drops land, then the wind drives them up the windshield, faster the faster you go.
// A few bigger ones stick to the camera itself and melt. In snow or rain the wipers sweep the glass.
import * as THREE from 'three';
import { windOnGlass, wiperSweep } from './logic.js';

const DEPTH = 0.31, ON_GLASS = 150, ON_LENS = 7;
// wipers, in half-screen-heights from the middle of the picture: parked they lie under the bottom edge.
// Drawn well over life size, so the windshield reads as a big one.
const PIVOTS = [-1.4, 0.05], PIVOT_Y = -1.13, REACH = 1.9, PARKED = 0.01, FAR = 1.8;
const WIPE = { snow: { time: 1.8, rest: 1.6 }, rain: { time: 1.35, rest: 0.15 } };

export function createGlass(camera) {
  // layer 1 is drawn after the motion blur, so the glass stays sharp
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const g = canvas.getContext('2d');
  // a clump, not a dot: a soft heart with crumbs round it
  for (let i = 0; i < 26; i++) {
    const a = Math.random() * 6.3, r = i ? 3 + Math.random() * 18 : 0, x = 32 + Math.cos(a) * r, y = 32 + Math.sin(a) * r;
    const s = g.createRadialGradient(x, y, 0, x, y, i ? 7 : 17);
    s.addColorStop(0, `rgba(240,246,255,${i ? 0.6 : 0.9})`); s.addColorStop(1, 'rgba(240,246,255,0)');
    g.fillStyle = s; g.fillRect(0, 0, 64, 64);
  }
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;

  // a raindrop: a lens, dark round the top, catching the light along the bottom
  const bead = document.createElement('canvas');
  bead.width = bead.height = 64;
  const b = bead.getContext('2d');
  const body = b.createRadialGradient(32, 26, 4, 32, 32, 28);
  body.addColorStop(0, 'rgba(150,165,200,0.12)'); body.addColorStop(0.75, 'rgba(20,24,40,0.55)'); body.addColorStop(0.9, 'rgba(200,215,245,0.6)'); body.addColorStop(1, 'rgba(200,215,245,0)');
  b.fillStyle = body; b.fillRect(0, 0, 64, 64);
  const spot = b.createRadialGradient(36, 45, 0, 36, 45, 11);
  spot.addColorStop(0, 'rgba(255,240,215,0.95)'); spot.addColorStop(1, 'rgba(255,240,215,0)');
  b.fillStyle = spot; b.fillRect(0, 0, 64, 64);
  const dropMap = new THREE.CanvasTexture(bead);
  dropMap.colorSpace = THREE.SRGBColorSpace;

  const layer = (count, opacity, order) => {
    const mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map, opacity, transparent: true, depthTest: false, depthWrite: false, fog: false }), count);
    mesh.frustumCulled = false;
    mesh.renderOrder = order;
    mesh.layers.set(1);
    camera.add(mesh);
    return mesh;
  };
  const glass = layer(ON_GLASS, 0.55, 9); // on the windshield
  const near = layer(ON_LENS, 0.4, 12);  // on the lens
  // two thin black arms with rubber blades, and a glint along each
  const bar = (color, from, to, thick, up = 0) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(to - from, thick), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.93, depthTest: false, depthWrite: false, fog: false }));
    m.position.set((from + to) / 2, up, 0);
    m.renderOrder = 10;
    m.layers.set(1);
    return m;
  };
  const wipers = PIVOTS.map(() => {
    const arm = new THREE.Group();
    arm.add(bar(0x0b0c10, 0, REACH * 0.72, 0.048), bar(0x07080a, REACH * 0.25, REACH, 0.085, -0.036), bar(0x6a7288, REACH * 0.25, REACH, 0.01, 0.008));
    camera.add(arm);
    return arm;
  });
  let wiped = 0, angle = PARKED, resting = 0;
  const dummy = new THREE.Object3D();
  // x, y are shares of half the screen: -1 to 1
  const flakes = Array.from({ length: ON_GLASS + ON_LENS }, () => ({ x: 0, y: 0, size: 0, age: 0, life: 0, spin: 0 }));
  let due = 0, lensDue = 1.5, next = 0, nextLens = 0;

  const land = (f, size, life, x, y) => Object.assign(f, { x, y, size, life, age: 0, spin: Math.random() * 6.3 });

  return {
    // the windshield (snow and wipers), and the flakes stuck to the camera: your own eyes have none
    show(windshield, lens) {
      for (const o of [glass, ...wipers]) o.visible = windshield;
      near.visible = windshield && lens;
    },
    clear() { for (const f of flakes) f.life = 0; },
    // returns how far through a wipe the blades are (0 = parked)
    update(dt, speed, falling, turn, weather) {
      const rain = weather === 'rain', map2 = rain ? dropMap : map;
      if (weather !== 'clear' && glass.material.map !== map2) { // snow does not turn into water where it sits
        for (const f of flakes) f.life = 0;
        glass.material.map = near.material.map = map2;
        glass.material.opacity = rain ? 0.85 : 0.55;
      }
      // a wipe runs to the end once started; in snow there is a pause between them
      const mode = WIPE[weather];
      if (wiped > 0 || (mode && (resting -= dt) <= 0)) {
        wiped += dt / (mode || WIPE.snow).time;
        if (wiped >= 1) { wiped = 0; resting = mode ? mode.rest : 0; }
      }
      const before = angle;
      angle = PARKED + (FAR - PARKED) * wiperSweep(wiped);
      const wind = windOnGlass(speed);
      if (falling && weather !== 'clear') {
        due += dt * (rain ? 40 + speed : 14 + speed * 0.7); // you run into more of it the faster you go
        for (; due >= 1; due--) {
          land(flakes[next++ % ON_GLASS], rain ? 0.008 + Math.random() ** 2 * 0.022 : 0.007 + Math.random() ** 3 * 0.024, 1.2 + Math.random() * 2.5, Math.random() * 2 - 1, Math.random() * 1.4 - 0.75);
        }
        lensDue -= dt;
        if (lensDue <= 0) {
          lensDue = 1.5 + Math.random() * 3;
          const side = Math.random() < 0.5 ? -1 : 1; // never in the middle of the road
          land(flakes[ON_GLASS + (nextLens++ % ON_LENS)], 0.06 + Math.random() * 0.07, 2.5 + Math.random() * 2, side * (0.35 + Math.random() * 0.6), Math.random() * 1.8 - 0.9);
        }
      }
      const tall = 2 * DEPTH * Math.tan((camera.fov * Math.PI) / 360), wide = tall * camera.aspect;
      wipers.forEach((arm, i) => {
        arm.position.set((PIVOTS[i] * tall) / 2, (PIVOT_Y * tall) / 2, -DEPTH);
        arm.rotation.z = angle;
        arm.scale.set(tall / 2, tall / 2, 1);
      });
      const low = Math.min(before, angle), high = Math.max(before, angle);
      flakes.forEach((f, i) => {
        const onLens = i >= ON_GLASS;
        // the blade takes the snow off the glass as it passes (not off the lens, which is inside)
        if (!onLens && f.age < f.life && high > low) {
          for (const px of PIVOTS) {
            const dx = f.x * camera.aspect - px, dy = f.y - PIVOT_Y, r = Math.hypot(dx, dy), a = Math.atan2(dy, dx);
            if (r > REACH * 0.25 && r < REACH && a >= low && a <= high) f.life = 0;
          }
        }
        let size = 0, stretch = 1, lean = 0;
        if (f.age < f.life) {
          f.age += dt;
          // it sticks for a moment, then the wind gets hold of it; the big ones on the lens barely move
          const held = Math.min(1, Math.max(0, (f.age - 0.15 - f.size * 4) * 3));
          const vy = (onLens ? wind * 0.04 - 0.012 : wind - 0.025) * held; // standing still, it slides down
          const vx = (onLens ? 0 : f.x * Math.max(0, vy) * 0.3 - turn * 0.5 * held);
          f.x += vx * dt;
          f.y += vy * dt;
          const melt = Math.min(1, (f.life - f.age) / 0.6), splat = Math.min(1, f.age / 0.08);
          size = Math.max(0, f.size * melt * (1.6 - 0.6 * splat));
          stretch = 1 + Math.min(3, Math.abs(vy) * 4); // smeared along the way it runs
          lean = Math.atan2(-vx * camera.aspect, vy || 1e-6);
          if (Math.abs(f.y) > 1.15 || Math.abs(f.x) > 1.15) f.life = 0;
        }
        const mesh = onLens ? near : glass;
        dummy.position.set((f.x * wide) / 2, (f.y * tall) / 2, -DEPTH);
        dummy.rotation.set(0, 0, stretch > 1.2 ? lean : rain ? 0 : f.spin);
        dummy.scale.set(size * tall, size * tall * stretch, 1);
        dummy.updateMatrix();
        mesh.setMatrixAt(onLens ? i - ON_GLASS : i, dummy.matrix);
      });
      glass.instanceMatrix.needsUpdate = near.instanceMatrix.needsUpdate = true;
      return wiped;
    },
  };
}
