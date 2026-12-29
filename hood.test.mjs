// run: node hood.test.mjs  -- no road may show under the hood, and lip must sit on the hood's far edge
import assert from 'node:assert';
import { readFileSync } from 'node:fs';

const read = (f) => readFileSync(new URL(f, import.meta.url), 'utf8');
// hood.js needs three.js from the browser, so lift out just the numbers and the surface
const source = read('./hood.js');
const code = source.slice(source.indexOf('const NEAR'), source.indexOf('export function createHood'));
const { NEAR, NOSE, hoodPoint } = new Function(`${code}; return { NEAR, NOSE, hoodPoint };`)();

const CAM = [0, 1.32, -0.3], PITCH = -0.07;
// the surface carried on past its edges, so a ray slipping under an edge counts as a miss
const height = (x, z) => hoodPoint(x / hoodPoint(1, z)[0], z)[1];

// a ray through the picture's bottom edge must meet the hood, in front of the lens's near plane
function covered(u, fov, aspect, yaw, roll, camY, lift) {
  const ox = u - 0.5, oy = -0.5, k = 0.93 + 0.2 * (ox * ox + oy * oy); // the grade shader's lens
  const tan = Math.tan((fov * Math.PI) / 360);
  const x = 2 * ox * k * tan * aspect, y = 2 * oy * k * tan;
  // camera: Euler YXZ
  const x1 = x * Math.cos(roll) - y * Math.sin(roll), y1 = x * Math.sin(roll) + y * Math.cos(roll);
  const y2 = y1 * Math.cos(PITCH) + Math.sin(PITCH), z2 = y1 * Math.sin(PITCH) - Math.cos(PITCH);
  const dx = x1 * Math.cos(yaw) + z2 * Math.sin(yaw), dz = -x1 * Math.sin(yaw) + z2 * Math.cos(yaw);
  // t is the depth in front of the camera; find where the ray drops through the surface
  for (let t = 0.1; t < 2; t += 0.002) {
    const px = CAM[0] + dx * t, py = camY + y2 * t, pz = CAM[2] + dz * t;
    if (py <= height(px, pz) + lift) return pz <= NEAR && pz >= NOSE && Math.abs(px) <= hoodPoint(1, pz)[0]; // where it meets the surface, is there hood?
  }
  return false;
}

// body lift is dive * 0.0042, dive in -18..18; camera buzz and roll at full shake; yaw up to a full drift (1.4 * 0.32)
let rays = 0;
for (let fov = 76; fov <= 104; fov += 2)
  for (const aspect of [1, 1.17, 1.34])
    for (const yaw of [-0.448, -0.2, 0, 0.2, 0.448])
      for (const roll of [-0.0045, 0.0045])
        for (const camY of [1.32 - 0.0073, 1.32 + 0.0073])
          for (const lift of [-18 * 0.0042, 0, 18 * 0.0042])
            for (let u = 0; u <= 1; u += 0.05, rays++)
              assert(covered(u, fov, aspect, yaw, roll, camY, lift), `road under the hood: fov ${fov}, aspect ${aspect}, yaw ${yaw}, lift ${lift}, u ${u.toFixed(2)}`);

// lip = (1 - N / tan(fov / 2)) / 2, N being the far edge's place in the picture
const N = Number(read('./game.js').match(/1 - ([\d.]+) \/ Math\.tan/)[1]);
const [, y, z] = hoodPoint(0, NOSE);
const want = Math.tan(Math.atan((CAM[1] - y) / (CAM[2] - z)) + PITCH);
assert(Math.abs(N - want) < 0.002, `lip should use ${want.toFixed(3)}, not ${N}`);
console.log(`hood ok: ${rays} rays, far edge ${want.toFixed(4)}`);
