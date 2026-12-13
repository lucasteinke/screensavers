// Vögel frei in einem Zoo-Garten mit Teich (HDRI): Stämme, Äste, Wiese, Sonne mit Schatten.
// Die Vögel sind freigestellte Fotos: sitzen, hüpfen, picken, drehen sich, fliegen zu einem neuen Platz.
// flyFace: es gibt ein eigenes Flugfoto (<art>-flug.png) und in welche Richtung der Vogel darauf schaut.
window.SCENE = (() => {
  const catalog = {
    spatz:         { name: 'Spatz',         h: 0.32, face: 1, flyFace: 1 },
    gruenspecht:   { name: 'Grünspecht',    h: 0.5,  face: 1, clings: true, flyFace: -1 },
    blaumeise:     { name: 'Blaumeise',     h: 0.28, face: -1, flyFace: 1 },
    rotkehlchen:   { name: 'Rotkehlchen',   h: 0.3,  face: -1, flyFace: 1 },
    amsel:         { name: 'Amsel',         h: 0.42, face: -1, flyFace: -1 },
    wellensittich: { name: 'Wellensittich', h: 0.4,  face: 1 },
    flamingo:      { name: 'Flamingo',      h: 1.35, face: 1,  groundOnly: true },
    ara:           { name: 'Ara',           h: 0.9,  face: 1, flyFace: 1 },
    tukan:         { name: 'Tukan',         h: 0.55, face: 1, flyFace: -1 },
    pfau:          { name: 'Pfau',          h: 0.95, face: -1, groundOnly: true },
    kakadu:        { name: 'Kakadu',        h: 0.5,  face: -1, flyFace: -1 },
  };
  const W = 3.2, D = 1.6, HGT = 3.4; // halbe Breite, halbe Tiefe, Höhe des Bereichs, in dem die Vögel bleiben
  const TRUNK = new THREE.Vector3(-2.1, 0, -0.5), TR = 0.2;
  let scene, camera, bark, branches = [], birds = [];
  const plane = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0); // Drehpunkt an den Füßen

  function trunkAndBranches() {
    bark = pbr('pine_bark', 1, 3);
    for (const [x, z] of [[TRUNK.x, TRUNK.z], [3.1, -0.3]]) { // zweiter Stamm rechts trägt die Äste dort
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(TR * 0.8, TR * 1.15, HGT + 2, 48, 12), bark);
      trunk.position.set(x, HGT / 2 + 1, z); trunk.castShadow = trunk.receiveShadow = true;
      scene.add(trunk);
    }
    const barkThin = pbr('pine_bark', 6, 0.4);
    const paths = [
      [[-2.0, 2.4, -0.5], [-1.0, 2.55, -0.3], [0.2, 2.5, -0.1], [1.0, 2.7, 0.1]],
      [[-2.0, 1.3, -0.4], [-1.2, 1.4, 0.1], [-0.3, 1.25, 0.4]],
      [[0.3, 1.8, -0.8], [1.2, 1.9, -0.5], [2.4, 1.75, -0.2], [3.1, 1.9, -0.3]],
      [[0.8, 0.9, 0.3], [1.8, 1.0, 0.5], [2.6, 0.9, 0.2], [3.1, 0.95, -0.3]],
    ];
    for (const pts of paths) {
      const curve = new THREE.CatmullRomCurve3(pts.map(p => new THREE.Vector3(...p)));
      const m = new THREE.Mesh(new THREE.TubeGeometry(curve, 64, 0.045, 12), barkThin);
      m.castShadow = m.receiveShadow = true;
      scene.add(m); branches.push(curve);
    }
  }
  function ground() {
    // Wiese, die am Rand ins Rundumfoto ausblendet (sonst sieht man die Kante)
    const c = document.createElement('canvas'); c.width = c.height = 256;
    const cg = c.getContext('2d'), gr = cg.createRadialGradient(128, 128, 50, 128, 128, 128);
    gr.addColorStop(0, '#fff'); gr.addColorStop(1, '#000');
    cg.fillStyle = gr; cg.fillRect(0, 0, 256, 256);
    const g = new THREE.Mesh(new THREE.PlaneGeometry(26, 26).rotateX(-Math.PI / 2),
      pbr('leafy_grass', 9, 9, { alphaMap: new THREE.CanvasTexture(c), transparent: true }));
    g.receiveShadow = true; scene.add(g);
    const bowl = new THREE.Mesh(new THREE.LatheGeometry([[0, 0], [0.22, 0], [0.26, 0.08], [0.24, 0.09], [0.2, 0.02], [0, 0.02]].map(p => new THREE.Vector2(...p)), 48),
      new THREE.MeshPhysicalMaterial({ color: 0xe8e2d6, roughness: 0.25, clearcoat: 1 }));
    bowl.position.set(0.8, 0, 0.9); bowl.castShadow = true; scene.add(bowl);
  }

  function spot(b) {
    const r = b.sp.groundOnly ? 0 : Math.random();
    if (b.sp.clings && r < 0.5) return { state: 'trunk', y: rnd(0.6, HGT - 0.8) };
    if (r < (b.sp.clings ? 0.85 : 0.3)) return { state: 'ground', pos: new THREE.Vector3(rnd(-W + 0.6, W - 0.3), 0, rnd(-D + 0.4, D - 0.4)) };
    const c = pick(branches), u = rnd(0.15, 0.95);
    return { state: 'perch', curve: c, u, pos: c.getPoint(u).add(new THREE.Vector3(0, 0.04, 0)) };
  }
  function trunkPos(y) { // auf der Kamera zugewandten rechten Flanke des Stamms
    const a = 0.55;
    return new THREE.Vector3(TRUNK.x + Math.sin(a) * TR * 0.95, y, TRUNK.z + Math.cos(a) * TR * 0.95);
  }
  function land(b, s) {
    Object.assign(b, s);
    if (s.state === 'trunk') b.pos = trunkPos(s.y);
    b.mesh.material.map = s.state === 'trunk' ? b.texTrunk : b.tex;
    b.mesh.scale.set(b.sp.h * (s.state === 'trunk' ? b.aTrunk : b.a), b.sp.h * (s.state === 'trunk' ? 1.25 : 1), 1);
  }
  function makeBird(key) {
    const sp = catalog[key];
    const b = { sp, a: 1, aTrunk: 1, face: Math.random() < 0.5 ? -1 : 1, timer: rnd(0.5, 3), anim: null };
    b.tex = photo(key, r => { b.a = 1 / r; land(b, b); });
    if (sp.clings) b.texTrunk = photo(key + '-stamm', r => { b.aTrunk = 1 / r; land(b, b); });
    if (sp.flyFace) b.texFly = photo(key + '-flug', r => { b.aFly = 1 / r; });
    const mat = new THREE.MeshStandardMaterial({ map: b.tex, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.85 });
    b.mesh = new THREE.Mesh(plane, mat); b.mesh.castShadow = true;
    scene.add(b.mesh);
    land(b, spot(b));
    return b;
  }
  function act(b) {
    const r = Math.random();
    if (r < 0.14) {
      const s = spot(b), to = s.state === 'trunk' ? trunkPos(s.y) : s.pos, d = to.distanceTo(b.pos);
      b.fly = { from: b.pos.clone(), to, s, t: 0, dur: d / 2.6 + 0.4, h: Math.min(0.9, d * 0.35) };
      b.face = Math.sign(to.x - b.pos.x) || b.face;
      b.state = 'fly';
      b.mesh.material.map = b.texFly || b.tex;
      b.flyA = b.texFly ? b.aFly || 1 : b.a;
      b.flyH = b.texFly ? b.sp.h * 1.5 / Math.max(1, b.flyA) : b.sp.h; // längste Seite des Flugfotos = 1,5 × Sitzhöhe
      return;
    }
    if (r < 0.42) {
      if (b.state === 'trunk') b.y = Math.max(0.5, Math.min(HGT - 0.6, b.y + pick([0.12, 0.12, -0.1]))), b.pos = trunkPos(b.y);
      else if (b.state === 'perch') { b.u = Math.max(0.12, Math.min(0.97, b.u + b.face * rnd(0.02, 0.06))); b.pos = b.curve.getPoint(b.u).add(new THREE.Vector3(0, 0.04, 0)); }
      else b.pos.x = Math.max(-W + 0.4, Math.min(W - 0.3, b.pos.x + b.face * rnd(0.05, 0.18)));
      b.anim = { k: 'hop', t: 0, dur: 0.25 };
    } else if (r < 0.6 && b.state !== 'trunk') b.face = -b.face;
    else b.anim = { k: b.state === 'perch' ? 'look' : 'peck', t: 0, dur: b.state === 'trunk' ? 0.12 : 0.35 };
    b.timer = b.state === 'trunk' && Math.random() < 0.6 ? 0.15 : rnd(0.5, 3);
  }
  function place(b, t) {
    const m = b.mesh;
    let lift = 0, tilt = 0;
    if (b.anim) {
      const k = Math.sin(Math.PI * Math.min(1, b.anim.t / b.anim.dur));
      if (b.anim.k === 'hop') lift = k * 0.08;
      if (b.anim.k === 'peck') tilt = k * (b.sp.groundOnly ? 0.12 : 0.55); // große Vögel nicken nur
      if (b.anim.k === 'look') tilt = -k * 0.12;
    }
    if (b.state === 'fly') { // Flügelschlag: Foto im Takt stauchen, kleine Vögel schlagen schneller
      const flap = Math.sin(t * (b.sp.h < 0.45 ? 30 : 13) + b.timer * 9);
      m.scale.set(b.flyA * b.flyH, b.flyH * (0.8 + 0.2 * flap), 1);
      lift = flap * 0.02 - b.flyH * 0.4; // Flugfoto um die Körpermitte statt um die Füße
      tilt = -Math.cos(Math.PI * b.fly.t) * 0.3; // erst steigen, dann sinken
    }
    m.position.copy(b.pos).y += lift;
    // zur Kamera drehen; zeigt das Foto in die falsche Richtung, die Rückseite (gespiegelt) zeigen
    const yaw = Math.atan2(camera.position.x - m.position.x, camera.position.z - m.position.z);
    const photoFace = b.state === 'fly' && b.texFly ? b.sp.flyFace : b.sp.face;
    const mirror = b.state === 'trunk' ? false : b.face !== photoFace;
    m.rotation.set(0, yaw + (mirror ? Math.PI : 0), -tilt * b.face * (mirror ? -1 : 1));
  }
  return {
    catalog, catalogTitle: 'Vögel', count: 14,
    init(o) {
      ({ scene, camera } = o);
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      envMap('env/chinese_garden.jpg', (env, bg) => { scene.environment = env; scene.background = bg; }, 0.33);
      const sun = new THREE.DirectionalLight(0xfff1dc, 2.6);
      sun.position.set(4, 8, 5); sun.castShadow = true;
      sun.shadow.mapSize.set(2048, 2048);
      Object.assign(sun.shadow.camera, { left: -5, right: 5, top: 5, bottom: -5 });
      sun.shadow.bias = -0.0004;
      scene.add(sun);
      camera.fov = 48; camera.position.set(0, 1.55, 5.4); camera.lookAt(0, 1.4, 0);
      trunkAndBranches(); ground();
      const sel = species();
      birds = Array.from({ length: count() }, (_, i) => makeBird(sel[i % sel.length]));
    },
    update(dt, t) {
      camera.position.x = Math.sin(t * 0.05) * 0.5; camera.lookAt(0, 1.4, 0);
      for (const b of birds) {
        if (b.state === 'fly') {
          const f = b.fly; f.t = Math.min(1, f.t + dt / f.dur);
          b.pos = f.from.clone().lerp(f.to, ease(f.t)); b.pos.y += Math.sin(Math.PI * f.t) * f.h;
          if (f.t >= 1) { land(b, f.s); b.timer = rnd(0.5, 2); }
        } else if ((b.timer -= dt) <= 0) act(b);
        if (b.anim && (b.anim.t += dt) >= b.anim.dur) b.anim = null;
        place(b, t);
      }
    },
  };
})();
