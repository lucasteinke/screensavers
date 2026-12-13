// Rohre: lackierte Metallrohre wachsen durch ein 3D-Raster, Spiegelungen aus einer Werkstatt-HDRI.
window.SCENE = (() => {
  const DIRS = [[1,0,0],[-1,0,0],[0,1,0],[0,-1,0],[0,0,1],[0,0,-1]].map(d => new THREE.Vector3(...d));
  const COLORS = [0xb3121f, 0x1d7a35, 0x1c46b0, 0xd9a300, 0x7d2a99, 0x0f8f8f, 0xd2600e, 0xc9c9c9];
  const R = 0.27, SPEED = 9, LIMIT = 650, MAXPIPES = 8;
  const mats = COLORS.map(c => new THREE.MeshPhysicalMaterial({ color: c, metalness: 0.35, roughness: 0.2, clearcoat: 1, clearcoatRoughness: 0.04, envMapIntensity: 1.5 }));
  const tube = new THREE.CylinderGeometry(R, R, 1, 32, 1, true).translate(0, 0.5, 0).rotateX(Math.PI / 2); // entlang +z, Länge 1
  const ball = new THREE.SphereGeometry(R * 1.4, 40, 20);
  const cap = new THREE.SphereGeometry(R, 32, 16);
  let scene, camera, group, N, occ, cur, segs, pipes, busy;
  const key = p => `${p.x},${p.y},${p.z}`;
  const free = p => p.x >= 0 && p.y >= 0 && p.z >= 0 && p.x < N.x && p.y < N.y && p.z < N.z && !occ.has(key(p));
  const world = p => new THREE.Vector3(p.x - (N.x - 1) / 2, p.y - (N.y - 1) / 2, p.z - (N.z - 1) / 2);

  function add(geo, mat, at) { const m = new THREE.Mesh(geo, mat); m.position.copy(world(at)); group.add(m); return m; }
  function reset() {
    if (group) scene.remove(group);
    group = new THREE.Group(); scene.add(group);
    N = new THREE.Vector3(Math.round(11 * camera.aspect), 11, 9);
    occ = new Set(); cur = null; segs = 0; pipes = 0; busy = false;
  }
  function newPipe() {
    for (let i = 0; i < 80; i++) {
      const p = new THREE.Vector3(irnd(N.x), irnd(N.y), irnd(N.z));
      if (!free(p)) continue;
      occ.add(key(p)); pipes++;
      cur = { p, dir: pick(DIRS), mat: pick(mats), mesh: null, t: 1 };
      add(cap, cur.mat, p);
      return true;
    }
    return false;
  }
  function step() {
    const opts = DIRS.filter(d => free(cur.p.clone().add(d)));
    if (!opts.length || segs > LIMIT) { add(cap, cur.mat, cur.p); cur = null; return; }
    const d = opts.includes(cur.dir) && Math.random() < 0.7 ? cur.dir : pick(opts);
    if (d !== cur.dir) add(ball, cur.mat, cur.p);
    cur.dir = d;
    const to = cur.p.clone().add(d);
    occ.add(key(to)); segs++;
    cur.mesh = add(tube, cur.mat, cur.p);
    cur.mesh.lookAt(world(to));
    cur.mesh.scale.z = 0.001;
    cur.to = to; cur.t = 0;
  }
  return {
    init(o) {
      ({ scene, camera } = o);
      scene.background = new THREE.Color(0x000000);
      envMap('env/industrial_workshop_foundry.jpg', env => { scene.environment = env; });
      const key = new THREE.DirectionalLight(0xfff4e6, 3); key.position.set(6, 9, 8); scene.add(key);
      const fill = new THREE.DirectionalLight(0xbcd4ff, 1.2); fill.position.set(-8, -3, 5); scene.add(fill);
      scene.add(new THREE.AmbientLight(0xffffff, 0.15));
      camera.fov = 50; camera.position.set(0, 0, 17);
      reset();
    },
    resize() { if (!segs) reset(); },
    update(dt, t) {
      camera.position.set(Math.sin(t * 0.05) * 4, Math.sin(t * 0.037) * 2, 17);
      camera.lookAt(0, 0, 0);
      if (busy) return;
      if (!cur && (pipes >= MAXPIPES || segs > LIMIT || !newPipe())) {
        busy = true; fade(true, () => { reset(); fade(false); });
        return;
      }
      cur.t += dt * SPEED;
      while (cur && cur.t >= 1) {
        if (cur.mesh) { cur.mesh.scale.z = 1; cur.p = cur.to; }
        const rest = cur.mesh ? cur.t - 1 : 0;
        step();
        if (cur) cur.t = rest;
      }
      if (cur) cur.mesh.scale.z = Math.max(0.001, cur.t);
    },
  };
})();
