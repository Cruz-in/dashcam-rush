// The passenger: waits at the pumps, walks to the car and gets in, gets out again at the other end.
import * as THREE from 'three';
import { RULES } from './gimmicks.js';

export function createPerson(scene) {
  const body = new THREE.Group();
  const paint = (color) => new THREE.MeshBasicMaterial({ color }); // lit by the station's canopy
  const coat = paint(0x8a5a22), legs = paint(0x1d2230), skin = paint(0xb5805c), hair = paint(0x1a1210);
  const part = (geometry, material, x, y, parent = body) => {
    const m = new THREE.Mesh(geometry, material);
    m.position.set(x, y, 0);
    parent.add(m);
    return m;
  };
  const limb = (x, y, long, thick, material) => { // swings from its top end
    const joint = new THREE.Group();
    joint.position.set(x, y, 0);
    part(new THREE.CapsuleGeometry(thick, long, 3, 8).translate(0, -long / 2, 0), material, 0, 0, joint);
    body.add(joint);
    return joint;
  };
  part(new THREE.CapsuleGeometry(0.21, 0.42, 4, 10), coat, 0, 1.2);
  part(new THREE.SphereGeometry(0.14, 12, 10), skin, 0, 1.7);
  part(new THREE.SphereGeometry(0.15, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), hair, 0, 1.73);
  const left = limb(-0.12, 0.9, 0.74, 0.09, legs), right = limb(0.12, 0.9, 0.74, 0.09, legs);
  const armL = limb(-0.3, 1.42, 0.55, 0.065, coat), armR = limb(0.3, 1.42, 0.55, 0.065, coat);
  body.visible = false;
  scene.add(body);
  let spot = null; // where they were left, carried off with the station

  return {
    update(game, now) {
      const { fare, stop } = game, stage = fare?.stage;
      let x, z, walking = false, waving = false;
      if (stage === 'pickup' && stop) {
        [x, z, waving] = [stop.side * 13.6, stop.z - 6, true];
      } else if ((stage === 'boarding' || stage === 'alighting') && stop) {
        const done = 1 - Math.max(0, fare.boarding) / RULES.boardTime;
        const t = Math.min(1, done / 0.85), toCar = stage === 'boarding' ? t : 1 - t;
        // between a spot up by the pumps and the passenger door, on your right
        const fromX = game.x + stop.side * 3.5, // the pumps' side, crossing in front of you if need be
           fromZ = -9, doorX = game.x + 1.5, doorZ = -3.2;
        [x, z] = [fromX + (doorX - fromX) * toCar, fromZ + (doorZ - fromZ) * toCar];
        walking = t < 1;
        waving = !walking && stage === 'alighting';
        if (stage === 'alighting') spot = { x, ahead: z - stop.z };
        if (stage === 'boarding' && !walking) { body.visible = false; return; } // in the car
      } else if (spot && stop) {
        [x, z, waving] = [spot.x, stop.z + spot.ahead, true];
      } else {
        spot = null;
        body.visible = false;
        return;
      }
      body.visible = z < 4;
      const step = walking ? Math.sin(now * 0.009) : 0;
      body.position.set(x, walking ? Math.abs(step) * 0.05 : 0, z);
      left.rotation.x = step * 0.7;
      right.rotation.x = -step * 0.7;
      armL.rotation.set(-step * 0.5, 0, -0.08);
      armR.rotation.set(step * 0.5, 0, waving ? 2.5 + Math.sin(now * 0.008) * 0.35 : 0.08);
    },
  };
}
