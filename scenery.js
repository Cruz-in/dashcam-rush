// Big roadside pieces that come and go: tunnels, overpasses, sound walls.
import * as THREE from 'three';

const TUNNEL = 320, TUNNEL_EVERY = 1500, BRIDGE_EVERY = 540, WALL_LONG = 240, WALL_EVERY = 760, STATION_EVERY = 900;

export function createScenery(scene, texture) {
  const panels = texture(256, 256, (g) => {
    g.fillStyle = '#c9ad7c'; g.fillRect(0, 0, 256, 256);
    g.fillStyle = '#a88c5e';
    for (let y = 0; y < 256; y += 42) g.fillRect(0, y, 256, 3);
    g.fillRect(0, 0, 4, 256);
    g.fillStyle = '#8d744c'; g.fillRect(0, 200, 256, 56);
    // baked light: bright under the cornice lamps, shaded at the floor
    const fall = g.createLinearGradient(0, 0, 0, 256);
    fall.addColorStop(0, 'rgba(255,238,190,.45)'); fall.addColorStop(0.35, 'rgba(255,238,190,0)');
    fall.addColorStop(0.7, 'rgba(30,18,5,0)'); fall.addColorStop(1, 'rgba(30,18,5,.55)');
    g.fillStyle = fall; g.fillRect(0, 0, 256, 256);
  });
  const ribs = texture(128, 128, (g) => {
    g.fillStyle = '#4a4740'; g.fillRect(0, 0, 128, 128);
    g.fillStyle = '#36342f';
    for (let x = 0; x < 128; x += 16) g.fillRect(x, 0, 6, 128);
  });
  // baked light on the roof: a warm pool around each of the two rows of lamps, every 8 m
  const roofLight = texture(256, 144, (g) => {
    g.fillStyle = '#5c4d34'; g.fillRect(0, 0, 256, 144);
    for (const x of [-3.7, 3.7]) {
      const px = 128 + (x / 14.2) * 256;
      const pool = g.createRadialGradient(px, 72, 4, px, 72, 66);
      pool.addColorStop(0, 'rgba(255,226,160,.85)'); pool.addColorStop(1, 'rgba(255,226,160,0)');
      g.fillStyle = pool; g.fillRect(0, 0, 256, 144);
    }
  });
  const tiled = (map, x, y) => { const t = map.clone(); t.repeat.set(x, y); return t; };
  const concrete = new THREE.MeshStandardMaterial({ color: 0x57544e, roughness: 0.9 });
  const warm = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffdf9e).multiplyScalar(3) });

  const add = (group, w, h, material, x, y, z, rx = 0, ry = 0, rz = 0) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), material);
    m.position.set(x, y, z);
    m.rotation.set(rx, ry, rz);
    group.add(m);
    return m;
  };
  const box = (group, w, h, d, material, x, y, z) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
    m.position.set(x, y, z);
    group.add(m);
    return m;
  };

  // tunnel: group.z is the entrance, it runs back to z - TUNNEL
  const tunnel = new THREE.Group();
  const lining = new THREE.MeshBasicMaterial({ map: tiled(panels, TUNNEL / 6, 1), color: 0xcdbd9c, side: THREE.DoubleSide });
  const ceiling = new THREE.MeshBasicMaterial({ color: 0x6d5c3e, side: THREE.DoubleSide });
  const mid = -TUNNEL / 2;
  for (const s of [-1, 1]) {
    add(tunnel, TUNNEL, 5.4, lining, s * 10.1, 2.7, mid, 0, -s * Math.PI / 2);
    const slope = add(tunnel, 3.32, TUNNEL, ceiling, s * 8.6, 6.1, mid);
    slope.rotation.set(Math.PI / 2, 0, -s * 0.437, 'ZXY'); // closes the corner between wall and roof
    box(tunnel, 0.22, 0.12, TUNNEL, warm, s * 8.2, 6.1, mid);
    box(tunnel, 1.6, 7.6, 1.2, concrete, s * 11.2, 3.8, 0);
    // fill the corner of the entrance so you cannot see past the roof
    const corner = [[10.1, 0], [10.4, 0], [10.4, 7], [7.1, 7], [7.1, 6.8], [10.1, 5.4]];
    tunnel.add(new THREE.Mesh(new THREE.ShapeGeometry(new THREE.Shape(corner.map(([x, y]) => new THREE.Vector2(s * x, y)))), concrete));
  }
  add(tunnel, 14.2, TUNNEL, new THREE.MeshBasicMaterial({ map: tiled(roofLight, 1, TUNNEL / 8), side: THREE.DoubleSide }), 0, 6.8, mid, Math.PI / 2);
  box(tunnel, 24, 2.8, 1.2, concrete, 0, 8.2, 0);
  const lamps = new THREE.InstancedMesh(new THREE.BoxGeometry(0.5, 0.08, 1.6), warm, Math.floor(TUNNEL / 8) * 2);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < lamps.count; i++) {
    dummy.position.set(i % 2 ? 3.7 : -3.7, 6.74, -4 - Math.floor(i / 2) * 8);
    dummy.updateMatrix();
    lamps.setMatrixAt(i, dummy.matrix);
  }
  lamps.frustumCulled = false;
  tunnel.add(lamps);
  tunnel.position.z = -420;

  // overpass
  const bridge = new THREE.Group();
  box(bridge, 40, 1.3, 9, concrete, 0, 7.4, 0);
  box(bridge, 40, 0.9, 0.3, concrete, 0, 8.5, 4.4);
  for (const x of [-11.4, 11.4]) box(bridge, 1.1, 6.8, 2.4, concrete, x, 3.4, 0);
  for (const x of [-5.5, 5.5]) box(bridge, 2.2, 0.1, 0.5, warm, x, 6.68, 0);
  bridge.position.z = -200;

  // sound walls
  const walls = new THREE.Group();
  const ribbed = new THREE.MeshStandardMaterial({ map: tiled(ribs, WALL_LONG / 4, 1), roughness: 0.95, side: THREE.DoubleSide });
  for (const s of [-1, 1]) add(walls, WALL_LONG, 4.6, ribbed, s * 11.4, 2.3, -WALL_LONG / 2, 0, -s * Math.PI / 2);
  walls.position.z = -40;

  // a gas station past the wall: tall price sign and a lit canopy
  const station = new THREE.Group();
  const price = texture(256, 448, (g) => {
    g.fillStyle = '#10131c'; g.fillRect(0, 0, 256, 448);
    g.fillStyle = '#b3261e'; g.fillRect(8, 8, 240, 150);
    g.fillStyle = '#fff'; g.textAlign = 'center'; g.font = 'bold 46px system-ui';
    g.fillText('NIGHTOWL', 128, 80); g.fillText('24H', 128, 134);
    g.font = '30px ui-monospace, Consolas, monospace'; g.fillText('REGULAR', 128, 205); g.fillText('DIESEL', 128, 335);
    g.font = 'bold 80px ui-monospace, Consolas, monospace';
    g.fillStyle = '#ff3b30'; g.fillText('3.33', 128, 285);
    g.fillStyle = '#35ff7a'; g.fillText('3.82', 128, 415);
  });
  add(station, 3.2, 5.6, new THREE.MeshBasicMaterial({ map: price, color: new THREE.Color(1.5, 1.5, 1.5) }), 13.4, 9, 0);
  box(station, 0.3, 6.4, 0.3, concrete, 13.4, 3.1, -0.1);
  const red = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xb3261e).multiplyScalar(1.3) });
  const white = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xdfeaff).multiplyScalar(2) });
  box(station, 9, 0.7, 13, red, 19, 6.3, -12);
  for (const z of [-7.5, -12, -16.5]) box(station, 7, 0.06, 1.2, white, 19, 5.92, z);
  for (const z of [-7, -17]) box(station, 0.35, 6, 0.35, concrete, 19, 3, z);
  station.position.z = -150;

  scene.add(tunnel, bridge, walls, station);

  const travel = (group, scroll, dt, length, every) => {
    group.position.z += scroll * dt;
    if (group.position.z - length > 150) group.position.z -= every;
  };

  return {
    update(scroll, dt) {
      travel(tunnel, scroll, dt, TUNNEL, TUNNEL_EVERY);
      travel(bridge, scroll, dt, 0, BRIDGE_EVERY);
      travel(walls, scroll, dt, WALL_LONG, WALL_EVERY);
      travel(station, scroll, dt, 20, STATION_EVERY);
      station.visible = !this.covers(station.position.z) && !this.covers(station.position.z - 18);
      bridge.visible = !this.covers(bridge.position.z);
    },
    get z() { return tunnel.position.z; },
    get bridgeZ() { return bridge.position.z; },
    // is this spot along the road inside the tunnel?
    covers: (z) => z < tunnel.position.z + 6 && z > tunnel.position.z - TUNNEL - 6,
  };
}
