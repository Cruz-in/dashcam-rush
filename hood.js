// What the dashcam sees of your own car: the hood and wipers, out past the windshield.
import * as THREE from 'three';
import { TessellateModifier } from 'three/addons/modifiers/TessellateModifier.js';
import { bakeGeometries } from './bake.js';

export function createHood(paint) {
  const cabin = new THREE.Group(); // follows the car
  const lean = new THREE.Group();  // pitches and rolls with it; the camera is mounted here
  cabin.add(lean);
  const body = new THREE.Group(); // the hood alone, which also heaves against the camera
  lean.add(body);

  // the lamps passing overhead, seen again in the glossy paint
  const canvas = document.createElement('canvas');
  canvas.width = 128; canvas.height = 256;
  const g2 = canvas.getContext('2d');
  g2.fillStyle = '#000'; g2.fillRect(0, 0, 128, 256);
  for (const [x, y, rx, ry, color] of [[92, 70, 16, 46, '255,150,60'], [34, 190, 11, 34, '255,170,90'], [64, 140, 60, 5, '150,160,220']]) {
    g2.save(); g2.translate(x, y); g2.scale(rx / ry, 1);
    const spot = g2.createRadialGradient(0, 0, 0, 0, 0, ry);
    spot.addColorStop(0, `rgba(${color},0.3)`); spot.addColorStop(1, `rgba(${color},0)`);
    g2.fillStyle = spot; g2.fillRect(-ry * 6, -ry, ry * 12, ry * 2);
    g2.restore();
  }
  const glints = new THREE.CanvasTexture(canvas);
  glints.wrapT = THREE.RepeatWrapping;

  const shape = new THREE.PlaneGeometry(1.84, 0.75, 56, 16).rotateX(-Math.PI / 2);
  const p = shape.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i) / 0.92, far = 0.5 - p.getZ(i) / 0.75; // 0 at the windshield, 1 at the nose
    const crease = 0.022 * Math.exp(-(((Math.abs(x) - 0.55) / 0.07) ** 2));
    p.setY(i, 0.83 - far * far * 0.13 - x * x * x * x * 0.05 + crease);
    p.setX(i, x * (2.6 - 0.5 * far)); // wide enough for the lens at full stretch // fills the foot of the picture from edge to edge
  }
  shape.computeVertexNormals();
  shape.translate(0, 0, -1.1);
  const parts = [[shape, paint]];
  // soft shadows are worked out once, on finer triangles
  const tessellate = new TessellateModifier(0.07, 8);
  const geometries = parts.map(([geometry]) => tessellate.modify(geometry));
  bakeGeometries(geometries, { cell: 0.03, reach: 0.2, strength: 0.5 });
  paint.vertexColors = true;
  geometries.forEach((geometry, i) => body.add(new THREE.Mesh(geometry, parts[i][1])));

  const shine = new THREE.Mesh(shape.clone(), new THREE.MeshBasicMaterial({ map: glints, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
  shine.position.y = 0.002;
  body.add(shine);

  return {
    cabin,
    lean,
    update(game) {
      const c = game.car;
      const turn = c.yaw * 0.8;
      cabin.position.set(game.x - 1.4 * Math.sin(turn), 0, -1.4 * (1 - Math.cos(turn))); // pivot on the front axle
      cabin.rotation.y = -turn;
      // nose dives on the brakes, sits back on the gas (the gas pushes less hard, so it counts double)
      const dive = Math.max(-18, Math.min(18, c.pitch > 0 ? c.pitch * 2 : c.pitch));
      lean.rotation.set(dive * 0.0046, 0, c.roll * 0.0031);
      body.position.y = dive * 0.0042;
      glints.offset.y = (game.dist / 40) % 1; // one lamp every 40 m, like the road
    },
  };
}
