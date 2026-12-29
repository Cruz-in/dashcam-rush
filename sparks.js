// Sparks off a rubbed door or a barrier: short bright streaks that arc, bounce once and die.
import * as THREE from 'three';

const COUNT = 260;

export function createSparks(scene) {
  const at = new Float32Array(COUNT * 3), vel = new Float32Array(COUNT * 3), life = new Float32Array(COUNT);
  const ends = new Float32Array(COUNT * 6).fill(-10);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(ends, 3).setUsage(THREE.DynamicDrawUsage));
  const lines = new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({
    color: new THREE.Color(5, 2.4, 0.5), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
  }));
  lines.frustumCulled = false;
  scene.add(lines);
  const rand = (a, b) => a + Math.random() * (b - a);
  let next = 0, alive = 0;
  return {
    burst(x, y, z, speed, count) {
      for (let i = 0; i < count; i++) {
        const n = next++ % COUNT;
        at.set([x, y + rand(-0.15, 0.15), z + rand(-0.5, 0.5)], n * 3);
        vel.set([rand(-2.5, 2.5), rand(0, 4), rand(0.05, 0.3) * speed], n * 3); // left behind, so towards the camera
        life[n] = rand(0.15, 0.5);
      }
      alive = 0.5;
    },
    update(dt) {
      if (alive <= 0) return;
      alive -= dt;
      for (let n = 0; n < COUNT; n++) {
        const i = n * 3;
        life[n] -= dt;
        if (life[n] <= 0) { ends.fill(-10, n * 6, n * 6 + 6); continue; }
        vel[i + 1] -= 12 * dt;
        for (let k = 0; k < 3; k++) at[i + k] += vel[i + k] * dt;
        if (at[i + 1] < 0.02) { at[i + 1] = 0.02; vel[i + 1] *= -0.4; }
        for (let k = 0; k < 3; k++) {
          ends[n * 6 + k] = at[i + k];
          ends[n * 6 + 3 + k] = at[i + k] - vel[i + k] * 0.025;
        }
      }
      geometry.attributes.position.needsUpdate = true;
    },
  };
}
