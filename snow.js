// Falling snow. It all moves on the graphics chip; flakes glitter warm where they pass a street lamp.
import * as THREE from 'three';

const FLAKES = 9000, HALO = 2400; // fine snow everywhere, and a glittering cloud at every lamp

export function createSnow(scene, tunnelZ) {
  const start = new Float32Array((FLAKES + HALO) * 3).map((_, i) => Math.random() * [40, 14, 64][i % 3]);
  // the last ones never stray from a lamp: a negative height marks them
  for (let i = FLAKES; i < FLAKES + HALO; i++) start[i * 3 + 1] = -0.001 - Math.random() * 14;
  const material = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { time: { value: 0 }, travel: { value: 0 }, size: { value: 500 }, bridgeZ: { value: 0 }, tunnelZ },
    vertexShader: `
      uniform float time, travel, size, tunnelZ, bridgeZ;
      varying vec4 flake;
      void main() {
        float own = fract(position.x * 7.31 + position.z * 3.17); // each flake falls and sways its own way
        vec3 p = vec3(
          mod(position.x + time * 0.5 + sin(time * 0.9 + own * 6.3) * 0.5, 40.0) - 20.0,
          mod(position.y - time * (0.9 + own), 14.0),
          mod(position.z + travel, 64.0) - 58.0);
        if (position.y < 0.0) { // swirling under one of the lamps
          float side = position.x < 20.0 ? -7.45 : 7.45;
          float lampZ = mod(travel, 40.0) - 40.0 - 40.0 * floor(position.z / 32.0); // the next lamp ahead, or the one after
          float r = pow(fract(own * 13.7), 1.6) * 3.4, a = fract(own * 41.3) * 6.283 + time * (own - 0.5);
          float fall = mod(-position.y - time * (0.5 + own * 0.8), 6.0);
          p = vec3(side + cos(a) * r, 9.6 - fall, lampZ + sin(a) * r);
        }
        // the lamps stand every 40 m on both sides, 9 m up
        float along = mod(p.z - travel + 20.0, 40.0) - 20.0;
        vec3 lamp = vec3(abs(p.x) - 7.45, p.y - 8.6, along);
        float gone = step(abs(p.z - along - bridgeZ), 5.0); // the overpass has no lamp under it
        float lit = exp(-dot(lamp, lamp) / 9.0) * (1.0 - gone);
        float inside = step(p.z, tunnelZ + 6.0) * step(tunnelZ - 326.0, p.z);
        vec4 view = modelViewMatrix * vec4(p, 1.0);
        float far = 1.0 - smoothstep(25.0, 55.0, -view.z);
        flake = vec4(mix(vec3(0.78, 0.79, 0.86), vec3(1.7, 1.35, 0.95), lit), (0.5 + 0.5 * lit) * (0.8 + 0.2 * sin(time * 9.0 + own * 40.0)) * far * (1.0 - inside) * (1.0 - gone * step(position.y, 0.0)));
        gl_Position = projectionMatrix * view;
        gl_PointSize = clamp(size * (0.018 + 0.022 * own) / -view.z, 1.0, 4.5);
      }`,
    fragmentShader: `
      varying vec4 flake;
      void main() {
        float round = 1.0 - smoothstep(0.25, 0.5, length(gl_PointCoord - 0.5));
        gl_FragColor = vec4(flake.rgb, flake.a * round);
      }`,
  });
  const points = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(start, 3)), material);
  points.frustumCulled = false;
  scene.add(points);
  return {
    points,
    update(now, travelled, bridgeZ) {
      material.uniforms.bridgeZ.value = bridgeZ;
      material.uniforms.time.value = now / 1000;
      material.uniforms.travel.value = travelled % 320; // 320 is a whole number of both the flake box and the lamp gap
      material.uniforms.size.value = innerHeight * 0.55;
    },
  };
}
