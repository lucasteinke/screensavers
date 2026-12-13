// Aquarium als fremdes Riff: Sandboden und gescannte Felsen mit Lichtnetz (Kaustik), Tangwald, leuchtende
// Pflanzen und Röhren, Lichtstrahlen, Schwebeteilchen, Blasen, oben die schimmernde Wasseroberfläche.
// Die Fische sind freigestellte Fotos, die sich im Shader biegen (Schwanzschlag, beim Aal die ganze Welle).
window.SCENE = (() => {
  const catalog = {
    goldfisch:   { name: 'Goldfisch',   len: 1.2,  face: -1, speed: 0.9, amp: 0.05 },
    clownfisch:  { name: 'Clownfisch',  len: 0.8,  face: 1,  speed: 1.0, amp: 0.05 },
    neonsalmler: { name: 'Neonsalmler', len: 0.38, face: 1,  speed: 1.5, amp: 0.06 },
    skalar:      { name: 'Skalar',      len: 1.0,  face: 1,  speed: 0.55, amp: 0.03 },
    kugelfisch:  { name: 'Kugelfisch',  len: 1.0,  face: -1, speed: 0.45, amp: 0.03 },
    aal:         { name: 'Aal',         len: 3.0,  face: -1, speed: 0.55, amp: 0.5, eel: true },
  };
  const X = 10, TOP = 7.5, ZMIN = -5, ZMAX = 2.5;
  const U = { uTime: { value: 0 } };
  const ROCKS = { model: 'rock_moss_set_01' }; // fotogescannte Felsen (Poly Haven)
  const GLOW = [0x2ff3e0, 0xff4fd8, 0x9dff4a, 0x4a8cff]; // Leuchtfarben der Pflanzen
  let scene, camera, fish = [], bubbles, rays = [], glowMats = [], snow, surface;

  const CAUSTIC = `
    float caustic(vec2 uv, float time) {
      vec2 p = mod(uv * 6.28318, 6.28318) - 250.0, i = p;
      float c = 1.0;
      for (int n = 0; n < 5; n++) {
        float t = time * (1.0 - 3.5 / float(n + 1));
        i = p + vec2(cos(t - i.x) + sin(t + i.y), sin(t - i.y) + cos(t + i.x));
        c += 1.0 / length(vec2(p.x / (sin(i.x + t) / 0.005), p.y / (cos(i.y + t) / 0.005)));
      }
      c = 1.17 - pow(c / 5.0, 1.4);
      return pow(abs(c), 8.0);
    }`;
  function withCaustics(mat) { // Lichtnetz auf allem, was nach oben zeigt
    mat.customProgramCacheKey = () => 'caustic';
    mat.onBeforeCompile = sh => {
      sh.uniforms.uTime = U.uTime;
      sh.vertexShader = 'varying vec3 vWp; varying float vUp;\n' + sh.vertexShader.replace('#include <worldpos_vertex>',
        '#include <worldpos_vertex>\n vWp = (modelMatrix * vec4(transformed, 1.0)).xyz; vUp = normalize(mat3(modelMatrix) * objectNormal).y;');
      sh.fragmentShader = 'uniform float uTime; varying vec3 vWp; varying float vUp;\n' + CAUSTIC + '\n' + sh.fragmentShader.replace('#include <emissivemap_fragment>',
        '#include <emissivemap_fragment>\n totalEmissiveRadiance += vec3(0.55, 0.8, 1.0) * caustic(vWp.xz * 0.18, uTime * 0.5) * 0.45 * clamp(vUp, 0.0, 1.0) * smoothstep(-6.0, 1.0, vWp.z);');
    };
    return mat;
  }
  const noise = (x, z) => Math.sin(x * 0.7) * Math.cos(z * 0.9) * 0.18 + Math.sin(x * 2.1 + z * 1.3) * 0.05;

  function floor() {
    const g = new THREE.PlaneGeometry(40, 20, 160, 80).rotateX(-Math.PI / 2);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) p.setY(i, noise(p.getX(i), p.getZ(i)) - Math.min(0, p.getZ(i)) * 0.12);
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, withCaustics(pbr('coast_sand_01', 8, 4)));
    m.position.z = -4; scene.add(m);
  }
  function rocks() { // große Brocken hinten als Kulisse, kleinere vorn
    withCaustics(modelParts(ROCKS.model)[0].material);
    for (let k = 0; k < 16; k++) {
      const back = k < 7, sz = back ? rnd(3.5, 7) : rnd(0.8, 2.4);
      const r = place(scene, ROCKS.model, rnd(-X - 2, X + 2), -sz * 0.12, back ? rnd(ZMIN - 5, ZMIN - 1) : rnd(ZMIN, 1), sz, irnd(6));
      r.rotation.y = rnd(0, 6.3); if (back) r.scale.y *= rnd(1.2, 2.2); // hinten zu Säulen gestreckt
    }
  }
  // Leuchtpflanzen: gebogener Stiel mit glühender Kugel, und Bündel offener Röhren, die innen glimmen
  function glowFlora() {
    glowMats = GLOW.map(c => new THREE.MeshStandardMaterial({ color: 0x101418, emissive: c, emissiveIntensity: 2.5, roughness: 0.4 }));
    const stem = new THREE.MeshStandardMaterial({ color: 0x24483c, roughness: 0.7 });
    for (let i = 0; i < 26; i++) {
      const x = rnd(-X, X), z = rnd(ZMIN, 1.5), h = rnd(0.5, 1.9), lean = rnd(-0.4, 0.4), mat = glowMats[i % GLOW.length];
      const curve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(x, -0.1, z), new THREE.Vector3(x + lean * 0.3, h * 0.7, z), new THREE.Vector3(x + lean, h, z));
      scene.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 12, 0.025, 6), stem));
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(rnd(0.07, 0.16), 16, 12), mat); bulb.position.set(x + lean, h, z); bulb.scale.y = 1.3; scene.add(bulb);
    }
    const tubeGeo = new THREE.CylinderGeometry(0.11, 0.07, 1, 12, 1, true).translate(0, 0.5, 0);
    for (let c = 0; c < 7; c++) {
      const cx = rnd(-X, X), cz = rnd(ZMIN, 1), mat = glowMats[c % GLOW.length];
      const shell = new THREE.MeshStandardMaterial({ color: 0x3a2f4a, emissive: mat.emissive, emissiveIntensity: 0.25, roughness: 0.6, side: THREE.DoubleSide });
      for (let i = 0; i < 6; i++) {
        const t = new THREE.Mesh(tubeGeo, shell), h = rnd(0.4, 1.3);
        t.position.set(cx + rnd(-0.35, 0.35), -0.05, cz + rnd(-0.35, 0.35)); t.scale.set(rnd(0.7, 1.4), h, rnd(0.7, 1.4)); t.rotation.set(rnd(-0.2, 0.2), 0, rnd(-0.2, 0.2));
        const core = new THREE.Mesh(new THREE.CircleGeometry(0.09, 12).rotateX(-Math.PI / 2), mat); core.position.y = 0.9; t.add(core); // Glut im Inneren
        scene.add(t);
      }
      const l = new THREE.PointLight(mat.emissive, 3, 6, 1.6); l.position.set(cx, 0.9, cz); scene.add(l); // färbt Sand und Felsen ringsum
    }
  }
  function backdrop() { // Tiefe: oben helles Türkis, unten fast schwarz; darüber die Wasseroberfläche von unten
    const c = document.createElement('canvas'); c.width = 4; c.height = 256;
    const g = c.getContext('2d'), gr = g.createLinearGradient(0, 0, 0, 256);
    gr.addColorStop(0, '#2fb7cf'); gr.addColorStop(0.35, '#0b5f86'); gr.addColorStop(0.75, '#062c4a'); gr.addColorStop(1, '#020d18');
    g.fillStyle = gr; g.fillRect(0, 0, 4, 256);
    const bg = new THREE.CanvasTexture(c); bg.colorSpace = THREE.SRGBColorSpace; scene.background = bg;
    const sc = document.createElement('canvas'); sc.width = sc.height = 256;
    const sg = sc.getContext('2d');
    for (let i = 0; i < 70; i++) {
      const x = rnd(0, 256), y = rnd(0, 256), r = rnd(10, 34), q = sg.createRadialGradient(x, y, 0, x, y, r);
      q.addColorStop(0, 'rgba(255,255,255,0.5)'); q.addColorStop(1, 'rgba(255,255,255,0)');
      for (const [ox, oy] of [[0, 0], [256, 0], [-256, 0], [0, 256], [0, -256]]) { sg.setTransform(1, 0, 0, 1, ox, oy); sg.fillStyle = q; sg.fillRect(x - r, y - r, 2 * r, 2 * r); } // kachelbar
    }
    const st = new THREE.CanvasTexture(sc); st.wrapS = st.wrapT = THREE.RepeatWrapping; st.repeat.set(10, 5);
    surface = new THREE.Mesh(new THREE.PlaneGeometry(80, 40).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ map: st, color: 0x9fe8ff, transparent: true, opacity: 0.4, blending: THREE.AdditiveBlending, depthWrite: false })); // Nebel lässt sie nach hinten auslaufen
    surface.position.set(0, TOP + 3, -8); scene.add(surface);
  }
  function marineSnow() { // Schwebeteilchen treiben langsam durchs Bild
    const n = 500, pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) pos.set([rnd(-X - 3, X + 3), rnd(0, TOP + 2), rnd(ZMIN - 4, 8)], i * 3);
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    snow = new THREE.Points(geo, new THREE.PointsMaterial({ color: 0xbfe9ff, size: 0.035, transparent: true, opacity: 0.45, depthWrite: false }));
    scene.add(snow);
  }
  function plants() {
    const mat = new THREE.MeshStandardMaterial({ color: 0x3f7a2a, roughness: 0.55, side: THREE.DoubleSide });
    mat.onBeforeCompile = sh => {
      sh.uniforms.uTime = U.uTime;
      sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
        float k = uv.y * uv.y, ph = modelMatrix[3].x * 1.7 + modelMatrix[3].z * 2.3;
        transformed.x *= 1.0 - uv.y * 0.75;
        transformed.x += sin(uTime * 0.9 + ph + uv.y * 2.0) * 0.45 * k;
        transformed.z += cos(uTime * 0.7 + ph) * 0.25 * k;`);
    };
    for (let c = 0; c < 16; c++) { // Tangwald: hinten hoch und dicht, vorn niedrig
      const cx = rnd(-X - 1, X + 1), cz = rnd(ZMIN - 2, -0.5), tall = cz < ZMIN + 2 ? 1.6 : 1;
      for (let b = 0; b < 9; b++) {
        const h = rnd(1.5, 5.5) * tall, g = new THREE.PlaneGeometry(rnd(0.18, 0.4), h, 1, 20).translate(0, h / 2, 0);
        const m = new THREE.Mesh(g, mat.clone());
        m.material.onBeforeCompile = mat.onBeforeCompile;
        m.material.color.setHSL(rnd(0.2, 0.45), rnd(0.4, 0.7), rnd(0.14, 0.3)); // oliv bis blaugrün
        m.position.set(cx + rnd(-0.6, 0.6), -0.1, cz + rnd(-0.6, 0.6));
        m.rotation.y = rnd(0, Math.PI);
        scene.add(m);
      }
    }
  }
  function lightRays() {
    const c = document.createElement('canvas'); c.width = 64; c.height = 256;
    const g = c.getContext('2d'), gr = g.createLinearGradient(0, 0, 0, 256);
    gr.addColorStop(0, 'rgba(255,255,255,0.9)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 64, 256);
    const mask = g.createLinearGradient(0, 0, 64, 0);
    mask.addColorStop(0, 'rgba(0,0,0,1)'); mask.addColorStop(0.5, 'rgba(0,0,0,0)'); mask.addColorStop(1, 'rgba(0,0,0,1)');
    g.globalCompositeOperation = 'destination-out'; g.fillStyle = mask; g.fillRect(0, 0, 64, 256);
    const t = new THREE.CanvasTexture(c);
    for (let i = 0; i < 12; i++) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(rnd(0.8, 3.2), 16),
        new THREE.MeshBasicMaterial({ map: t, color: 0xbfeaff, transparent: true, opacity: 0.12, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
      m.position.set(rnd(-X, X), TOP - 6, rnd(ZMIN, 0));
      m.rotation.z = -0.3; m.userData.ph = rnd(0, 9);
      rays.push(m); scene.add(m);
    }
  }
  function makeBubbles() {
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const g = c.getContext('2d');
    const gr = g.createRadialGradient(32, 32, 20, 32, 32, 31);
    gr.addColorStop(0, 'rgba(255,255,255,0.05)'); gr.addColorStop(0.8, 'rgba(255,255,255,0.35)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.beginPath(); g.arc(32, 32, 31, 0, 7); g.fill();
    g.fillStyle = 'rgba(255,255,255,0.9)'; g.beginPath(); g.arc(22, 22, 5, 0, 7); g.fill();
    const n = 160, pos = new Float32Array(n * 3), geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const src = [new THREE.Vector3(X * 0.6, 0, -2.5), new THREE.Vector3(-X * 0.7, 0, -3.5)];
    const data = Array.from({ length: n }, (_, i) => ({ s: src[i % 2], y: rnd(0, TOP), v: rnd(0.8, 1.6), ph: rnd(0, 9) }));
    bubbles = { pts: new THREE.Points(geo, new THREE.PointsMaterial({ map: new THREE.CanvasTexture(c), size: 0.12, transparent: true, depthWrite: false })), data, pos };
    scene.add(bubbles.pts);
  }
  function makeFish(keyName) {
    const sp = catalog[keyName];
    const geo = new THREE.PlaneGeometry(1, 1, sp.eel ? 64 : 24, 1);
    const f = { sp, uPh: { value: rnd(0, 9) }, x: rnd(-X, X), y: 0, z: rnd(ZMIN + 0.5, ZMAX), dir: Math.random() < 0.5 ? -1 : 1, v: sp.speed * rnd(0.8, 1.2), w: 0, vy: 0, vz: 0, sp0: 1 };
    const mat = new THREE.MeshStandardMaterial({ map: photo(keyName, a => mesh.scale.set(sp.len * 1.5, sp.len * 1.5 * a, 1)), transparent: true, alphaTest: 0.35, side: THREE.DoubleSide, roughness: 0.65, emissive: 0xffffff, emissiveIntensity: 0.3 });
    mat.emissiveMap = mat.map; // Fotos sind schon beleuchtet, sonst saufen sie im Blau ab
    mat.customProgramCacheKey = () => keyName; // sonst teilen sich alle Arten das Programm der ersten (three.js erkennt den Unterschied nicht)
    mat.onBeforeCompile = sh => {
      sh.uniforms.uTime = U.uTime; sh.uniforms.uPh = f.uPh;
      sh.vertexShader = 'uniform float uTime, uPh;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
        float s = clamp(0.5 - position.x * ${sp.face.toFixed(1)}, 0.0, 1.0); // 0 Kopf, 1 Schwanz
        ${sp.eel
          ? `transformed.y += sin(uTime * 3.2 + uPh - s * 10.0) * ${sp.amp} * (0.25 + s);`
          : `float w = sin(uTime * 5.0 + uPh - s * 2.6);
             transformed.z += w * 0.22 * s * s; transformed.y += w * ${sp.amp} * s * s;`}`);
    };
    const mesh = new THREE.Mesh(geo, mat);
    f.mesh = mesh; f.y = sp.eel ? rnd(0.3, 0.9) : rnd(1, TOP - 1); f.ty = f.y; f.tz = f.z;
    mesh.rotation.y = f.dir === sp.face ? 0 : Math.PI;
    scene.add(mesh);
    return f;
  }
  return {
    catalog, catalogTitle: 'Fische', count: 14, bloom: 0.9, models: [ROCKS.model],
    init(o) {
      ({ scene, camera } = o);
      scene.fog = new THREE.FogExp2(0x0a4a6a, 0.04);
      camera.fov = 50; camera.position.set(0, 3.2, 11); camera.lookAt(0, 3.4, -1);
      const sun = new THREE.DirectionalLight(0xbfeaff, 1.8); sun.position.set(2, 10, 3); scene.add(sun);
      scene.add(new THREE.HemisphereLight(0x58b8e8, 0x10202a, 1.1));
      backdrop(); floor(); rocks(); plants(); glowFlora(); lightRays(); marineSnow(); makeBubbles();
      const sel = species();
      fish = Array.from({ length: count() }, (_, i) => makeFish(sel[i % sel.length]));
    },
    update(dt, t) {
      U.uTime.value = t;
      camera.position.x = Math.sin(t * 0.04) * 1.2; camera.lookAt(0, 3.4, -1);
      for (const r of rays) { r.material.opacity = 0.07 + Math.sin(t * 0.4 + r.userData.ph) * 0.05; r.position.x += Math.sin(t * 0.13 + r.userData.ph) * dt * 0.15; }
      glowMats.forEach((m, i) => { m.emissiveIntensity = 2.4 + Math.sin(t * 0.9 + i * 1.7) * 1.1; }); // Leuchten atmet
      surface.material.map.offset.set(t * 0.012, t * 0.02);
      const sp = snow.geometry.attributes.position;
      for (let i = 0; i < sp.count; i++) { // sinken und driften, unten wieder oben einsetzen
        let y = sp.getY(i) - dt * 0.05; if (y < 0) y = TOP + 2;
        sp.setXYZ(i, sp.getX(i) + Math.sin(t * 0.2 + i) * dt * 0.03, y, sp.getZ(i));
      }
      sp.needsUpdate = true;
      const { data, pos, pts } = bubbles;
      data.forEach((b, i) => {
        b.y += b.v * dt; if (b.y > TOP) b.y = 0;
        pos.set([b.s.x + Math.sin(t * 3 + b.ph) * 0.06 + Math.sin(b.ph) * 0.15, b.y, b.s.z + Math.cos(b.ph) * 0.15], i * 3);
      });
      pts.geometry.attributes.position.needsUpdate = true;
      for (const f of fish) {
        const sp = f.sp, m = f.mesh;
        if ((f.dir > 0 && f.x > X + 1) || (f.dir < 0 && f.x < -X - 1) || Math.random() < dt * 0.03) f.dir = -f.dir;
        if (Math.random() < dt * 0.2) { f.ty = sp.eel ? rnd(0.3, 0.9) : rnd(0.8, TOP - 1); f.tz = rnd(ZMIN + 0.5, ZMAX); }
        const target = f.dir === sp.face ? 0 : Math.PI;            // Drehung um die Hochachse = Wenden
        // gedämpfte Federn statt fester Schritte: Wende, Steigen und Tempo setzen weich ein und laufen weich aus
        f.w += ((target - m.rotation.y) * 5 - f.w * 4.5) * dt; m.rotation.y += f.w * dt;
        f.vy += ((f.ty - f.y) * 0.5 - f.vy * 1.4) * dt; f.vz += ((f.tz - f.z) * 0.3 - f.vz * 1.1) * dt;
        f.sp0 += ((0.75 + 0.35 * Math.sin(t * 0.3 + f.uPh.value)) - f.sp0) * dt; // mal schneller, mal gemächlich
        const ahead = Math.cos(m.rotation.y) * sp.face;             // +1/-1 voll in Fahrt, 0 mitten in der Wende
        f.x += ahead * f.v * f.sp0 * dt; f.y += f.vy * dt; f.z += f.vz * dt;
        m.position.set(f.x, f.y + Math.sin(t * 0.8 + f.uPh.value) * 0.05, f.z);
        m.rotation.z = THREE.MathUtils.clamp(f.vy * 0.5, -0.25, 0.25) * ahead;                       // Nase folgt dem Steigen
      }
    },
  };
})();
