// Light baking: work out soft shadows and glow once, at load, and store them on each vertex.
// Writes `color` (how open the spot is) and, if there are lights, `baked` (colored light landing there).
// Plain arithmetic on position/normal arrays, so test.mjs can check it without a browser.

// directions spread evenly over a sphere
const RAYS = Array.from({ length: 48 }, (_, i) => {
  const y = 1 - (2 * (i + 0.5)) / 48, r = Math.sqrt(1 - y * y), a = i * 2.39996;
  return [Math.cos(a) * r, y, Math.sin(a) * r];
});

// which little cubes of space contain some surface
function voxels(shapes, cell, pad) {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const { position } of shapes) {
    for (let i = 0; i < position.length; i++) {
      lo[i % 3] = Math.min(lo[i % 3], position[i]);
      hi[i % 3] = Math.max(hi[i % 3], position[i]);
    }
  }
  const min = lo.map((v) => v - pad), size = hi.map((v, k) => Math.ceil((v - lo[k] + 2 * pad) / cell) + 1);
  const full = new Uint8Array(size[0] * size[1] * size[2]);
  const index = (x, y, z) => {
    const i = Math.floor((x - min[0]) / cell), j = Math.floor((y - min[1]) / cell), k = Math.floor((z - min[2]) / cell);
    return i < 0 || j < 0 || k < 0 || i >= size[0] || j >= size[1] || k >= size[2] ? -1 : i + size[0] * (j + size[1] * k);
  };
  for (const { position: p, index: order } of shapes) {
    const count = order ? order.length : p.length / 3;
    for (let t = 0; t < count; t += 3) {
      const [a, b, c] = [0, 1, 2].map((n) => (order ? order[t + n] : t + n) * 3);
      const longest = Math.max(...[[a, b], [b, c], [c, a]].map(([m, n]) => Math.hypot(p[m] - p[n], p[m + 1] - p[n + 1], p[m + 2] - p[n + 2])));
      const steps = Math.max(1, Math.ceil(longest / (cell * 0.7)));
      for (let i = 0; i <= steps; i++) {
        for (let j = 0; j <= steps - i; j++) {
          const u = i / steps, v = j / steps, w = 1 - u - v;
          const at = index(p[a] * w + p[b] * u + p[c] * v, p[a + 1] * w + p[b + 1] * u + p[c + 1] * v, p[a + 2] * w + p[b + 2] * u + p[c + 2] * v);
          if (at >= 0) full[at] = 1;
        }
      }
    }
  }
  return (x, y, z) => { const at = index(x, y, z); return at >= 0 && full[at] === 1; };
}

/**
 * shapes: [{ position, normal, index? }] in one shared space
 * cell: detail size (m), reach: how far something can shade, ground: treat y <= 0 as solid
 * lights: [{ at: [x,y,z], color: [r,g,b], range }]
 * returns one { color, baked } pair of Float32Arrays per shape
 */
export function bakeArrays(shapes, { cell, reach, strength = 0.8, ground = false, lights = [] }) {
  const solid = voxels(shapes, cell, reach);
  const lift = cell * 1.8; // start clear of the surface's own cube
  const hit = (x, y, z, dx, dy, dz, far) => {
    for (let t = lift; t < far; t += cell) {
      const py = y + dy * t;
      if ((ground && py <= 0) || solid(x + dx * t, py, z + dz * t)) return t;
    }
    return 0;
  };
  const done = new Map(); // triangles share corners, so work each spot out once

  return shapes.map(({ position, normal }) => {
    const color = new Float32Array(position.length), baked = new Float32Array(position.length);
    for (let i = 0; i < position.length; i += 3) {
      const x = position[i], y = position[i + 1], z = position[i + 2];
      const nx = normal[i], ny = normal[i + 1], nz = normal[i + 2];
      const key = `${Math.round(x * 500)},${Math.round(y * 500)},${Math.round(z * 500)},${Math.round(nx * 4)},${Math.round(ny * 4)},${Math.round(nz * 4)}`;
      let spot = done.get(key);
      if (!spot) {
        let blocked = 0, total = 0;
        for (const [dx, dy, dz] of RAYS) {
          const facing = dx * nx + dy * ny + dz * nz;
          if (facing < 0.35) continue; // skimming rays only ever hit the surface itself
          total += facing;
          const t = hit(x, y, z, dx, dy, dz, reach);
          if (t) blocked += facing * (1 - t / reach);
        }
        const open = 1 - strength * (total ? blocked / total : 0);
        const glow = [0, 0, 0];
        for (const light of lights) {
          const dx = light.at[0] - x, dy = light.at[1] - y, dz = light.at[2] - z;
          const d = Math.hypot(dx, dy, dz);
          if (d >= light.range || d === 0) continue;
          const facing = (dx * nx + dy * ny + dz * nz) / d;
          if (facing < -0.2 || hit(x, y, z, dx / d, dy / d, dz / d, d - cell * 2)) continue;
          const power = (0.3 + 0.7 * Math.max(0, facing)) * (1 - d / light.range) ** 2;
          for (let k = 0; k < 3; k++) glow[k] += light.color[k] * power;
        }
        spot = [open, ...glow];
        done.set(key, spot);
      }
      color.fill(spot[0], i, i + 3);
      baked[i] = spot[1]; baked[i + 1] = spot[2]; baked[i + 2] = spot[3];
    }
    return { color, baked };
  });
}

// same thing for three.js geometries (needs position and normal)
export function bakeGeometries(geometries, options) {
  const shapes = geometries.map((g) => ({ position: g.attributes.position.array, normal: g.attributes.normal.array, index: g.index?.array }));
  bakeArrays(shapes, options).forEach(({ color, baked }, i) => {
    const Attribute = geometries[i].attributes.position.constructor;
    geometries[i].setAttribute('color', new Attribute(color, 3));
    geometries[i].setAttribute('baked', new Attribute(baked, 3));
  });
}
