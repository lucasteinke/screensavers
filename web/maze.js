// Labyrinth: jedes neue Labyrinth spielt in einer anderen Umgebung (Kerker, Waldruine, Wüstentempel,
// Kristallhöhle). Eigene Level aus Bausteinen: Gänge, Räume mit Säulen, Tore, die sich beim Näherkommen
// öffnen, drinnen eine Treppe auf eine zweite Ebene, draußen ein Bach mit Brücken, ein Teich, Bäume.
// Der Läufer hält die rechte Hand an der Wand, bis er die goldene Kugel erreicht.
window.SCENE = (() => {
  const C = 2, WALL_H = 2.6, EYE = 1.55, STEP_H = 0.9, DOOR_H = 2.15;
  const DX = [1, 0, -1, 0], DZ = [0, 1, 0, -1]; // 0 Ost, 1 Süd, 2 West, 3 Nord
  const OPEN = 0, WALL = 1, PILLAR = 2, WATER = 3; // Zellarten; alles außer OPEN versperrt den Weg
  // Mauern und Böden haben echtes Relief (letzter Wert von pbr = Höhe in Metern).
  // dirt: Farbe und Stärke des Schmutzes (Flecken, Schlieren, dunkler Mauerfuß).
  // sky: unter freiem Himmel (Sonne mit Schatten, Mauern verschieden hoch, Bach, Teich, Bäume);
  // sonst drinnen (Decke, Treppe, Staub). prop: was an den Wänden leuchtet.
  const THEMES = [
    { name: 'Kerker', wall: () => pbr('rock_wall_08', 1, WALL_H / C, {}, 0.12), floor: () => pbr('cobblestone_floor_01', 1, 1, {}, 0.07), ceil: () => pbr('concrete_floor_02'),
      fog: [0x030303, 0.075], lamp: 14, hemi: 0.1, prop: 'torch', glow: 0xff8a2a, gates: ['port', 'door'], dirt: [0x1c150e, 0.85] },
    { name: 'Waldruine', wall: () => pbr('mossy_stone_wall', 1, WALL_H / C, {}, 0.14), floor: () => pbr('leafy_grass', 1, 1, {}, 0.08),
      sky: 'env/kloofendal_48d_partly_cloudy_puresky.jpg', fog: [0xbfd0e0, 0.02], sun: [0xfff2dd, 3.2, [6, 10, 4]], hemi: 1.8,
      gates: ['door'], ivy: 0.22, leaf: 0xd8e8c8, trees: 34, tint: 0xb4d8a0, green: 0.3, dirt: [0x2c3a1e, 0.8] },
    // town: staubige, zerschossene Wüstenstadt: ein- und zweistöckige Putzmauern mit Fenstern und Einschüssen,
    // Planen über den Gassen, trockener Graben statt Bach, Hof mit abgedecktem Auto statt Teich
    { name: 'Wüstenstadt', wall: () => pbr('damaged_plaster', 1, WALL_H / C, {}, 0.07), floor: () => pbr('dirt_floor', 1, 1, {}, 0.06),
      sky: 'env/kloofendal_28d_misty_puresky.jpg', fog: [0xcdb894, 0.04], sun: [0xfff0d2, 3.4, [5, 9, 3]], hemi: 1.5, town: true,
      gates: ['door'], leaf: 0xc9b070, trees: 8, green: 0.03, dirt: [0x4a3826, 0.7] },
    { name: 'Kristallhöhle', wall: () => pbr('rock_wall_10', 1, WALL_H / C, {}, 0.22), floor: () => pbr('rock_06', 1, 1, {}, 0.1), ceil: () => pbr('rock_wall_10'),
      fog: [0x02040a, 0.07], lamp: 9, hemi: 0.06, prop: 'crystal', glow: 0x39d8ff, dirt: [0x0e0c0a, 0.8] },
  ];
  // fotogescannte 3D-Modelle (Poly Haven); size = größte Ausdehnung in Metern
  const KIT = {
    rock: { model: 'rock_09' }, rocks: { model: 'rock_moss_set_01' }, fern: { model: 'fern_02' }, shrub: { model: 'shrub_03' },
    quiver: { model: 'quiver_tree_02' }, barrels: { model: 'wooden_barrels_01' }, crate: { model: 'wooden_crate_02' },
    chest: { model: 'treasure_chest' }, statue: { model: 'gothic_statue' }, vase: { model: 'ceramic_vase_03' },
    barrier: { model: 'concrete_road_barrier_02' }, tyre: { model: 'old_tyre' }, drum: { model: 'barrel_03' }, jerrycan: { model: 'metal_jerrycan_green' },
    mcrate: { model: 'old_military_crate' }, ammo: { model: 'ammo_box' }, car: { model: 'covered_car' }, aircon: { model: 'exterior_aircon_unit' },
    bag: { model: 'cement_bag' }, chair: { model: 'plastic_monobloc_chair_01' },
  };
  let scene, camera, level, grid, hgt, S, K, R, rooms, pond, px, pz, ang, dir, queue, act, busy, goal, steps, walkPhase = 0;
  let theme, themeIdx = P.has('theme') ? +P.get('theme') : irnd(THEMES.length); // #theme=0..3 legt die erste Umgebung fest
  let lamp, hemi, sun, glows = [], props = [], gates = [], dust, shared, leafCards, loading = false;
  const cell = (x, z) => x < 0 || z < 0 || x >= S || z >= S ? WALL : grid[z * S + x];
  const set = (x, z, v) => { grid[z * S + x] = v; };
  const open = d => cell(Math.round(px) + DX[d], Math.round(pz) + DZ[d]) === OPEN;
  // Bodenhöhe an der Welt-x-Stelle: hinter der Treppenspalte K liegt alles STEP_H höher
  const fy = wx => K ? THREE.MathUtils.clamp(wx / C - (K - 0.5), 0, 1) * STEP_H : 0;

  // ---------------------------------------------------------------- Level entwerfen
  function generate() {
    const n = 7 + irnd(4); S = 2 * n + 1;
    grid = new Array(S * S).fill(WALL);
    const stack = [[1, 1]]; set(1, 1, OPEN);
    const inside = (x, z) => x > 0 && z > 0 && x < S - 1 && z < S - 1;
    while (stack.length) { // Gänge mit Rücksprung-Suche
      const [x, z] = stack[stack.length - 1];
      const ns = [0, 1, 2, 3].filter(d => inside(x + DX[d] * 2, z + DZ[d] * 2) && cell(x + DX[d] * 2, z + DZ[d] * 2) === WALL);
      if (!ns.length) { stack.pop(); continue; }
      const d = pick(ns);
      set(x + DX[d], z + DZ[d], OPEN); set(x + DX[d] * 2, z + DZ[d] * 2, OPEN);
      stack.push([x + DX[d] * 2, z + DZ[d] * 2]);
    }
    const line = 4 + 2 * irnd((S - 7) / 2); // gerade Spalte/Zeile, also eine Mauerlinie
    K = theme.sky ? 0 : line; R = theme.sky ? line : 0;
    for (let i = 0; i < 2; i++) { // ein, zwei zusätzliche Übergänge (Treppen bzw. Brücken)
      const o = 1 + 2 * irnd(n);
      if (K) set(K, o, OPEN); else set(o, R, OPEN);
    }
    if (R) for (let x = 0; x < S; x++) if (cell(x, R) === WALL) set(x, R, WATER); // der Bach ersetzt die Mauerzeile
    rooms = []; pond = null;
    for (let t = 0; t < 40 && rooms.length < 4; t++) { // Räume: 3 oder 5 Zellen breit, Ecken auf ungeraden Koordinaten
      const w = pick([3, 5, 5]), d = pick([3, 5]);
      const x0 = 1 + 2 * irnd((S - w) / 2), z0 = 1 + 2 * irnd((S - d) / 2), x1 = x0 + w - 1, z1 = z0 + d - 1;
      if (x1 > S - 2 || z1 > S - 2 || (x0 === 1 && z0 === 1)) continue;
      if ((K && K >= x0 - 1 && K <= x1 + 1) || (R && R >= z0 - 1 && R <= z1 + 1)) continue;
      if (rooms.some(r => x0 <= r.x1 + 2 && x1 >= r.x0 - 2 && z0 <= r.z1 + 2 && z1 >= r.z0 - 2)) continue;
      for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) set(x, z, OPEN);
      const room = { x0, x1, z0, z1 };
      if (theme.sky && !pond && w === 5 && d === 5) { // Teich in der Mitte, man läuft außen herum
        pond = room;
        for (let z = z0 + 1; z < z1; z++) for (let x = x0 + 1; x < x1; x++) set(x, z, WATER);
      } else for (let z = z0 + 1; z < z1; z += 2) for (let x = x0 + 1; x < x1; x += 2) set(x, z, PILLAR);
      rooms.push(room);
    }
  }

  // ---------------------------------------------------------------- Bauteile
  function makeShared() { // einmalig: Blätter, Wasserwellen, Flamme, Holz, Eisen
    const lc = document.createElement('canvas'); lc.width = lc.height = 256;
    const lg = lc.getContext('2d');
    for (let i = 0; i < 90; i++) {
      lg.save(); lg.translate(rnd(16, 240), rnd(16, 240)); lg.rotate(rnd(0, 6.3));
      const gr = lg.createLinearGradient(-20, 0, 20, 0), hue = rnd(85, 125), l = rnd(20, 42);
      gr.addColorStop(0, `hsl(${hue},55%,${l}%)`); gr.addColorStop(1, `hsl(${hue + 10},50%,${l + 12}%)`);
      lg.fillStyle = gr; lg.beginPath(); lg.ellipse(0, 0, 20, 9, 0, 0, 7); lg.fill();
      lg.strokeStyle = `hsla(${hue},40%,${l + 22}%,0.7)`; lg.lineWidth = 1; lg.beginPath(); lg.moveTo(-18, 0); lg.lineTo(18, 0); lg.stroke();
      lg.restore();
    }
    const leafTex = new THREE.CanvasTexture(lc); leafTex.colorSpace = THREE.SRGBColorSpace;
    const ic = document.createElement('canvas'); ic.width = ic.height = 512; // Efeu: Ranken, die von oben herabhängen
    const ig = ic.getContext('2d');
    for (let sx = 8; sx < 512; sx += rnd(9, 26)) {
      const len = rnd(120, 500);
      for (let y = 0; y < len; y += rnd(3, 6)) {
        ig.save(); ig.translate(sx + Math.sin(y * 0.03 + sx) * 10 + rnd(-8, 8), y); ig.rotate(rnd(0, 6.3));
        ig.fillStyle = `hsl(${rnd(88, 122)},${rnd(35, 55)}%,${rnd(10, 26)}%)`; ig.beginPath(); ig.ellipse(0, 0, rnd(5, 9), rnd(3, 6), 0, 0, 7); ig.fill();
        ig.restore();
      }
    }
    const ivyTex = new THREE.CanvasTexture(ic); ivyTex.colorSpace = THREE.SRGBColorSpace;
    const N = 128, wc = document.createElement('canvas'); wc.width = wc.height = N; // kachelbare Wellen als Normalenkarte
    const wg = wc.getContext('2d'), img = wg.createImageData(N, N), T = 2 * Math.PI / N;
    const hAt = (x, y) => Math.sin(x * T * 3 + y * T * 2) + Math.sin(x * T * 5 - y * T * 4) * 0.6 + Math.sin(y * T * 7 + x * T) * 0.4;
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const dx = hAt(x + 1, y) - hAt(x - 1, y), dy = hAt(x, y + 1) - hAt(x, y - 1);
      img.data.set([128 - dx * 90, 128 - dy * 90, 255, 255], (y * N + x) * 4);
    }
    wg.putImageData(img, 0, 0);
    const ripple = new THREE.CanvasTexture(wc); ripple.wrapS = ripple.wrapT = THREE.RepeatWrapping;
    const fc = document.createElement('canvas'); fc.width = fc.height = 128;
    const fg = fc.getContext('2d'), gr = fg.createRadialGradient(64, 76, 2, 64, 64, 62);
    gr.addColorStop(0, '#fff8e0'); gr.addColorStop(0.18, '#ffc860'); gr.addColorStop(0.45, 'rgba(255,110,20,0.45)'); gr.addColorStop(1, 'rgba(255,60,0,0)');
    fg.fillStyle = gr; fg.fillRect(0, 0, 128, 128);
    const sc = document.createElement('canvas'); sc.width = 4; sc.height = 64; // Saum: zur Mauer hin dunkel
    const sg = sc.getContext('2d'), sgr = sg.createLinearGradient(0, 0, 0, 64);
    sgr.addColorStop(0, 'rgba(0,0,0,0.5)'); sgr.addColorStop(1, 'rgba(0,0,0,0)');
    sg.fillStyle = sgr; sg.fillRect(0, 0, 4, 64);
    const bc = document.createElement('canvas'); bc.width = bc.height = 128; // Fleck: viele weiche Kleckse
    const bg = bc.getContext('2d');
    for (let i = 0; i < 40; i++) {
      const a = rnd(0, 6.3), r = rnd(0, 34), x = 64 + Math.cos(a) * r, y = 64 + Math.sin(a) * r, q = rnd(8, 24), g = bg.createRadialGradient(x, y, 0, x, y, q);
      g.addColorStop(0, 'rgba(0,0,0,0.3)'); g.addColorStop(1, 'rgba(0,0,0,0)');
      bg.fillStyle = g; bg.fillRect(0, 0, 128, 128);
    }
    const cc = document.createElement('canvas'); cc.width = cc.height = 256; // Spinnweben: Fäden aus der Ecke oben links
    const cg = cc.getContext('2d');
    cg.strokeStyle = 'rgba(235,235,225,0.55)'; cg.lineWidth = 1;
    const rays = Array.from({ length: 9 }, (_, i) => i / 8 * Math.PI / 2);
    for (const a of rays) { cg.beginPath(); cg.moveTo(0, 0); cg.lineTo(Math.cos(a) * 250, Math.sin(a) * 250); cg.stroke(); }
    for (let r = 30; r < 250; r += rnd(14, 26)) for (let i = 0; i < 8; i++) { // durchhängende Querfäden
      const a0 = rays[i], a1 = rays[i + 1], am = (a0 + a1) / 2;
      cg.beginPath(); cg.moveTo(Math.cos(a0) * r, Math.sin(a0) * r); cg.quadraticCurveTo(Math.cos(am) * r * 0.9, Math.sin(am) * r * 0.9, Math.cos(a1) * r, Math.sin(a1) * r); cg.stroke();
    }
    const hc = document.createElement('canvas'); hc.width = hc.height = 256; // Einschüsse: dunkles Loch, heller ausgeplatzter Putz
    const hg = hc.getContext('2d');
    for (let i = 0; i < 11; i++) {
      const x = rnd(40, 216), y = rnd(40, 216), r = rnd(3, 8);
      hg.fillStyle = 'rgba(176,164,144,0.6)'; hg.beginPath();
      for (let a = 0; a < 6.3; a += 0.4) hg.lineTo(x + Math.cos(a) * r * rnd(1.3, 2.3), y + Math.sin(a) * r * rnd(1.3, 2.3));
      hg.fill();
      const g = hg.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, 'rgba(10,8,6,1)'); g.addColorStop(0.7, 'rgba(25,20,15,0.95)'); g.addColorStop(1, 'rgba(60,50,40,0)');
      hg.fillStyle = g; hg.beginPath(); hg.arc(x, y, r, 0, 7); hg.fill();
    }
    const nc = document.createElement('canvas'); nc.width = 128; nc.height = 176; // Fenster: dunkle Öffnung, Rahmen, Gitter
    const ng = nc.getContext('2d');
    ng.fillStyle = '#6a5e4c'; ng.fillRect(0, 0, 128, 176);
    const ngr = ng.createLinearGradient(0, 0, 0, 176); ngr.addColorStop(0, '#050505'); ngr.addColorStop(1, '#1c1814');
    ng.fillStyle = ngr; ng.fillRect(9, 9, 110, 150);
    ng.fillStyle = '#857660'; ng.fillRect(0, 160, 128, 16); // Sims
    ng.strokeStyle = '#2b2622'; ng.lineWidth = 3;
    for (let x = 27; x < 119; x += 18) { ng.beginPath(); ng.moveTo(x, 9); ng.lineTo(x, 159); ng.stroke(); }
    for (const y of [50, 110]) { ng.beginPath(); ng.moveTo(9, y); ng.lineTo(119, y); ng.stroke(); }
    const winTex = new THREE.CanvasTexture(nc); winTex.colorSpace = THREE.SRGBColorSpace;
    shared = {
      ripple,
      holes: new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(hc), transparent: true, depthWrite: false, color: 0xb0a590 }),
      window: new THREE.MeshStandardMaterial({ map: winTex, roughness: 0.9 }),
      tarps: [0x6f7d5c, 0x8a5a3a, 0x5d6f8c, 0xb5a584, 0x7a3b34].map(c => new THREE.MeshStandardMaterial({ color: c, roughness: 1, side: THREE.DoubleSide })),
      stain: new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(bc), transparent: true, depthWrite: false }),
      web: new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(cc), transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: true }),
      litter: new THREE.MeshStandardMaterial({ map: leafTex, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.9, color: 0x9a7038 }),
      skirt: new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(sc), transparent: true, depthWrite: false }),
      leaf: new THREE.MeshStandardMaterial({ map: leafTex, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.85 }),
      ivy: new THREE.MeshStandardMaterial({ map: ivyTex, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.9 }),
      water: new THREE.MeshStandardMaterial({ color: 0x18383a, metalness: 0.9, roughness: 0.07, normalMap: ripple, normalScale: new THREE.Vector2(0.3, 0.3), transparent: true, opacity: 0.93 }),
      flame: new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(fc), blending: THREE.AdditiveBlending, depthWrite: false, fog: false }),
      wood: pbr('weathered_brown_planks'), bark: pbr('pine_bark', 1, 2), 
      iron: new THREE.MeshStandardMaterial({ color: 0x24262a, metalness: 0.9, roughness: 0.5 }),
      dark: new THREE.MeshStandardMaterial({ color: 0x2a1a10, roughness: 0.9 }),
      gold: new THREE.MeshStandardMaterial({ color: 0xc9a23c, metalness: 1, roughness: 0.3 }),
    };
  }
  // Schmutz im Shader: fleckiges Rauschen über alles, an Mauern dazu Schlieren von oben und ein dunkler Fuß.
  function grime(mat, color, amount, wall) {
    mat.aoMapIntensity = 1.6;
    mat.customProgramCacheKey = () => 'grime' + wall;
    mat.onBeforeCompile = sh => {
      sh.uniforms.uDirt = { value: new THREE.Color(color) }; sh.uniforms.uAmt = { value: amount };
      sh.vertexShader = 'varying vec3 vGw;\n' + sh.vertexShader.replace('#include <displacementmap_vertex>', `#include <displacementmap_vertex>
        vec4 gw = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          gw = instanceMatrix * gw;
        #endif
        vGw = (modelMatrix * gw).xyz;`);
      sh.fragmentShader = `varying vec3 vGw; uniform vec3 uDirt; uniform float uAmt;
        float gh(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float gn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(gh(i), gh(i + vec2(1, 0)), f.x), mix(gh(i + vec2(0, 1)), gh(i + vec2(1, 1)), f.x), f.y); }
        ` + sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
        vec2 gp = ${wall ? 'vec2(vGw.x + vGw.z, vGw.y)' : 'vGw.xz'};
        float blot = gn(gp * 0.7) * 0.45 + gn(gp * 2.3 + 7.0) * 0.27 + gn(gp * 9.0) * 0.16 + gn(gp * 31.0) * 0.12; // große bis feine Flecken
        float d = smoothstep(0.42, 0.66, blot);
        ${wall ? `d = max(d, gn(vec2(gp.x * 3.0, gp.y * 0.25)) * smoothstep(0.2, 2.4, vGw.y) * 0.9); // Schlieren von oben
        d = max(d, (1.0 - smoothstep(0.0, 0.9, vGw.y)) * (0.6 + 0.4 * gn(gp * 4.0)));                       // Spritzwasser am Fuß` : ''}
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * uDirt * 2.0, clamp(d * uAmt, 0.0, 1.0));`);
    };
    return mat;
  }
  // Viele gleiche Teile als Instanzen, nach Feldern von 8 m gruppiert: Gruppen außerhalb des Blickfelds
  // oder hinter dem Nebel fallen ganz weg (eine einzige Gruppe würde immer komplett gezeichnet).
  function many(geo, mat, list, shadow) {
    const groups = {};
    for (const m of list) (groups[Math.floor(m.elements[12] / 8) + ',' + Math.floor(m.elements[14] / 8)] ||= []).push(m);
    for (const g of Object.values(groups)) {
      const im = new THREE.InstancedMesh(geo, mat, g.length);
      g.forEach((m, i) => im.setMatrixAt(i, m)); im.castShadow = !!shadow; im.receiveShadow = true; level.add(im);
    }
  }
  function mesh(geo, mat, x, y, z, parent = level) {
    const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; parent.add(m); return m;
  }
  // Fläche w × h, deren Textur einmal je Zelle kachelt
  function tiled(w, h) {
    const g = new THREE.PlaneGeometry(w, h), uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * w / C, uv.getY(i) * h / C);
    return g;
  }
  function slab(x0, x1, z0, z1, y, mat, down) { // waagerechte Platte
    const m = mesh(tiled(x1 - x0, z1 - z0), mat, (x0 + x1) / 2, y, (z0 + z1) / 2);
    m.rotation.x = down ? Math.PI / 2 : -Math.PI / 2; m.castShadow = false;
  }
  function rock(x, y, z, size) { // fotogescannter Stein; im Wald bemooste aus einem Set
    const forest = theme.name === 'Waldruine';
    place(level, forest ? KIT.rocks.model : KIT.rock.model, x, y - size * 0.15, z, size * 2.2, forest ? irnd(6) : undefined).rotation.y = rnd(0, 6.3);
  }
  // Baum: in der Wüste ein gescannter Köcherbaum, sonst Stamm mit Rinde und Krone aus Blattkarten
  function tree(x, z, scale) {
    if (theme.town) { place(level, KIT.quiver.model, x, 0, z, rnd(3.5, 5.5) * scale).rotation.y = rnd(0, 6.3); return; } // Köcherbaum
    const h = rnd(3.2, 5) * scale, o = new THREE.Object3D();
    mesh(new THREE.CylinderGeometry(0.13 * scale, 0.26 * scale, h, 12), shared.bark, x, h / 2, z);
    for (let i = 0; i < 46; i++) {
      const a = rnd(0, 6.283), b = Math.acos(rnd(-1, 1)), r = rnd(0.3, 1.9) * scale;
      o.position.set(x + Math.sin(b) * Math.cos(a) * r, h + Math.cos(b) * r * 0.7 + 0.2, z + Math.sin(b) * Math.sin(a) * r);
      o.rotation.set(rnd(0, 3), rnd(0, 3), rnd(0, 3)); o.scale.setScalar(rnd(1.1, 2) * scale); o.updateMatrix();
      leafCards.push(o.matrix.clone());
    }
  }

  function buildShell() { // Mauern, Säulen, Böden, Decke, Treppe, Bach, Teich
    const walls = [], m4 = new THREE.Matrix4();
    hgt = new Float32Array(S * S);
    for (let z = 0; z < S; z++) for (let x = 0; x < S; x++) if (cell(x, z) === WALL) {
      hgt[z * S + x] = theme.town ? WALL_H * (Math.random() < 0.45 ? 2 : 1) // Stadt: ein oder zwei Stockwerke
        : theme.sky ? WALL_H * rnd(0.85, 1.5) : WALL_H + (K && x >= K ? STEP_H : 0); // Ruine: verschieden hoch
      walls.push([x, z]);
    }
    // Kern jeder Mauer: schlichter Quader, etwas kleiner als die Zelle. Davor sitzen die Relief-Flächen.
    const inst = new THREE.InstancedMesh(new THREE.BoxGeometry(C - 0.3, 1, C - 0.3), theme.mats.wallFlat, walls.length);
    inst.castShadow = inst.receiveShadow = true;
    walls.forEach(([x, z], i) => { const h = hgt[z * S + x]; inst.setMatrixAt(i, m4.makeScale(1, h, 1).setPosition(x * C, h / 2, z * C)); });
    level.add(inst);
    const faces = [], tiles = [], skirts = [], o = new THREE.Object3D(), deco = { holes: [], windows: [] }, q = new THREE.Object3D();
    const townFace = (x, z, d, story, reachable) => { // Einschüsse, Fenster, Klimageräte an der Fassade
      const yaw = Math.atan2(DX[d], DZ[d]), at = (side, y, out) => q.position.set(x * C + DX[d] * (C / 2 + out) + DZ[d] * side, y, z * C + DZ[d] * (C / 2 + out) + DX[d] * side);
      q.rotation.set(0, yaw, 0);
      if (Math.random() < 0.3) { at(rnd(-0.3, 0.3), story * WALL_H + rnd(0.9, 1.9), 0.06); q.rotation.z = rnd(0, 6.3); q.scale.setScalar(rnd(1, 1.7)); q.updateMatrix(); deco.holes.push(q.matrix.clone()); q.rotation.z = 0; }
      if (story === 1 && Math.random() < 0.55) { at(rnd(-0.25, 0.25), WALL_H + 1.35, 0.07); q.scale.set(1, 1, 1); q.updateMatrix(); deco.windows.push(q.matrix.clone()); }
      else if (story === 1 && reachable && Math.random() < 0.25) place(level, KIT.aircon.model, x * C + DX[d] * (C / 2 + 0.2), WALL_H + 0.25, z * C + DZ[d] * (C / 2 + 0.2), 0.95).rotation.y = yaw;
    };
    for (let z = 0; z < S; z++) for (let x = 0; x < S; x++) {
      const c = cell(x, z);
      if (c === WALL) { // sichtbare Seiten: fein unterteilte Fläche, die Steine treten wirklich hervor
        for (let d = 0; d < 4; d++) {
          const nx = x + DX[d], nz = z + DZ[d];
          if (nx < 0 || nz < 0 || nx >= S || nz >= S) continue;
          // je Stockwerk eine Fläche (so bleibt die Textur unverzerrt); oben auch dort, wo der Nachbar niedriger ist
          const h = hgt[z * S + x], nh = cell(nx, nz) === WALL ? hgt[nz * S + nx] : 0, stories = theme.town ? Math.round(h / WALL_H) : 1;
          o.rotation.set(0, Math.atan2(DX[d], DZ[d]), 0); o.scale.set(1, h / stories, 1);
          for (let st = 0; st < stories; st++) if (st * WALL_H >= nh - 0.01) {
            o.position.set(x * C + DX[d] * C / 2, st * h / stories, z * C + DZ[d] * C / 2); o.updateMatrix();
            faces.push(o.matrix.clone());
            if (theme.town) townFace(x, z, d, st, cell(nx, nz) === OPEN);
          }
          if (cell(nx, nz) !== OPEN) continue;
          o.position.set(x * C + DX[d] * (C / 2 + 0.4), fy(nx * C) + 0.09, z * C + DZ[d] * (C / 2 + 0.4)); o.rotation.set(0, Math.atan2(DX[d], DZ[d]), 0); o.scale.set(1, 1, 1); o.updateMatrix();
          skirts.push(o.matrix.clone());
        }
      } else if ((c !== WATER || theme.town) && x !== K && z !== R) { // Boden mit Relief
        o.position.set(x * C, fy(x * C), z * C); o.rotation.set(0, 0, 0); o.scale.set(1, 1, 1); o.updateMatrix();
        tiles.push(o.matrix.clone());
      }
    }
    many(new THREE.PlaneGeometry(C, 1, 28, 36).translate(0, 0.5, 0), theme.mats.wall, faces, true);
    many(new THREE.PlaneGeometry(C, C, 22, 22).rotateX(-Math.PI / 2), theme.mats.floor, tiles, false);
    many(new THREE.PlaneGeometry(C, 0.8).rotateX(-Math.PI / 2), shared.skirt, skirts, false); // dunkler Saum am Mauerfuß
    if (deco.holes.length) many(new THREE.PlaneGeometry(1, 1), shared.holes, deco.holes, false);
    if (deco.windows.length) many(new THREE.PlaneGeometry(0.95, 1.3), shared.window, deco.windows, false);
    if (theme.sky && !theme.town) { // Mauerkronen: lose Blöcke, damit die Ruine nicht wie abgeschnitten endet
      const blocks = [];
      for (const [x, z] of walls) for (let i = 0; i < 3; i++) {
        const sz = rnd(0.35, 0.8);
        o.position.set(x * C + rnd(-0.55, 0.55), hgt[z * S + x] + sz * 0.3, z * C + rnd(-0.55, 0.55)); o.rotation.set(rnd(-0.15, 0.15), rnd(0, 3), rnd(-0.15, 0.15)); o.scale.set(sz * rnd(1, 1.6), sz, sz); o.updateMatrix();
        blocks.push(o.matrix.clone());
      }
      many(new THREE.BoxGeometry(1, 1, 1), theme.mats.wallFlat, blocks, true);
    }
    for (let z = 0; z < S; z++) for (let x = 0; x < S; x++) if (cell(x, z) === PILLAR) {
      if (theme.town) { place(level, KIT.drum.model, x * C, 0, z * C, 0.9).rotation.y = rnd(0, 6.3); place(level, KIT.tyre.model, x * C + 0.6, 0, z * C + rnd(-0.3, 0.3), 0.7); continue; } // Stadt: Ölfass statt Säule
      if (theme.sky && Math.random() < 0.5) { tree(x * C, z * C, 1); continue; } // Lichtung: Baum statt Säule
      const y0 = fy(x * C), top = theme.sky ? rnd(1.2, 3.4) : WALL_H + (K ? STEP_H : 0) - y0;
      mesh(new THREE.CylinderGeometry(0.3, 0.34, top, 40, 48, true), theme.mats.wall, x * C, y0 + top / 2, z * C); // mit Relief
      mesh(new THREE.BoxGeometry(0.95, 0.25, 0.95), theme.mats.wallFlat, x * C, y0 + 0.125, z * C);
      if (!theme.sky) mesh(new THREE.BoxGeometry(0.95, 0.25, 0.95), theme.mats.wallFlat, x * C, y0 + top - 0.125, z * C);
    }
    const lo = -S * C, hi = 2 * S * C; // weit über das Labyrinth hinaus: kein Rand über den Mauern
    const xs = K ? [[lo, (K + 0.5) * C, 0], [(K + 0.5) * C, hi, STEP_H]] : [[lo, hi, 0]];
    const zs = R ? [[lo, (R - 0.5) * C], [(R + 0.5) * C, hi]] : [[lo, hi]];
    for (const [x0, x1, y] of xs) for (const [z0, z1] of zs) slab(x0, x1, z0, z1, y - 0.04, theme.mats.floorFlat); // darüber liegen die Relief-Platten
    if (theme.mats.ceil) { // Decke, hinter der Treppe eine Stufe höher
      const e = (K - 0.5) * C;
      slab(lo, K ? e : hi, lo, hi, WALL_H, theme.mats.ceil, true);
      if (K) {
        slab(e, hi, lo, hi, WALL_H + STEP_H, theme.mats.ceil, true);
        mesh(tiled(hi - lo, STEP_H), theme.mats.ceil, e, WALL_H + STEP_H / 2, (lo + hi) / 2).rotation.y = Math.PI / 2;
      }
    }
    if (K) for (let z = 1; z < S; z += 2) if (cell(K, z) === OPEN) for (let i = 0; i < 5; i++) { // Treppe: fünf Stufen
      const h = (i + 1) * STEP_H / 5, x0 = (K - 0.5) * C + i * C / 5, x1 = (K + 0.5) * C;
      mesh(new THREE.BoxGeometry(x1 - x0, h, C), theme.mats.floorFlat, (x0 + x1) / 2, h / 2, z * C);
    }
    if (R) { // Bach: Rinne mit Wasser, an den Durchgängen Holzbrücken
      const z0 = (R - 0.5) * C, z1 = (R + 0.5) * C;
      if (!theme.town) slab(lo, hi, z0, z1, -0.3, shared.water); // Stadt: trockener Graben
      slab(lo, hi, z0, z1, -0.75, theme.mats.floorFlat);
      for (const [z, rot] of [[z0, 0], [z1, Math.PI]]) mesh(tiled(hi - lo, 0.8), theme.mats.floorFlat, (lo + hi) / 2, -0.4, z).rotation.y = rot; // Ufer
      for (let x = 1; x < S; x += 2) if (cell(x, R) === OPEN) {
        mesh(new THREE.BoxGeometry(C - 0.5, 0.1, C + 0.2), shared.wood, x * C, -0.03, R * C);
        for (const s of [-1, 1]) {
          mesh(new THREE.BoxGeometry(0.07, 0.07, C), shared.wood, x * C + s * (C / 2 - 0.3), 0.9, R * C);
          for (const o of [-0.9, 0, 0.9]) mesh(new THREE.BoxGeometry(0.08, 0.95, 0.08), shared.wood, x * C + s * (C / 2 - 0.3), 0.45, R * C + o);
        }
      }
    }
    if (pond && theme.town) { // Hof: abgedecktes Auto, Betonsperren, Säcke
      const cx = (pond.x0 + 2) * C, cz = (pond.z0 + 2) * C;
      place(level, KIT.car.model, cx, 0, cz, 4.3).rotation.y = rnd(0, 6.3);
      for (const [dx, dz, r] of [[-2.2, 2.3, 0.2], [0.4, 2.5, -0.1], [2.4, -2.2, 1.4]]) place(level, KIT.barrier.model, cx + dx, 0, cz + dz, 2).rotation.y = r;
      for (let i = 0; i < 7; i++) place(level, KIT.bag.model, cx - 2.3 + (i % 3) * 0.55 + (i > 2 ? 0.27 : 0), i > 5 ? 0.36 : i > 2 ? 0.18 : 0, cz - 2.4, 0.6).rotation.y = Math.PI / 2 + rnd(-0.15, 0.15);
    } else if (pond) { // Teich mit Steinrand
      const cx = (pond.x0 + 2) * C, cz = (pond.z0 + 2) * C, r = 1.5 * C - 0.25;
      const w = mesh(new THREE.CircleGeometry(r, 48), shared.water, cx, 0.04, cz); w.rotation.x = -Math.PI / 2; w.castShadow = false;
      for (let i = 0; i < 26; i++) { const a = i / 26 * 6.283 + rnd(-0.08, 0.08); rock(cx + Math.cos(a) * r, 0, cz + Math.sin(a) * r, rnd(0.22, 0.42)); }
    }
  }

  function nature() { // Bäume rund ums Labyrinth, Felsen, Efeu an den Mauern
    const far = (S - 1) * C;
    for (let i = 0; i < (theme.trees || 0); i++) {
      const side = irnd(4), along = rnd(-8, far + 8), out = rnd(2.5, 16);
      const [x, z] = side === 0 ? [along, -out] : side === 1 ? [along, far + out] : side === 2 ? [-out, along] : [far + out, along];
      if (R && Math.abs(z - R * C) < C) continue; // nicht in den Bach
      tree(x, z, rnd(0.9, 1.5));
      if (Math.random() < 0.4) rock(x + rnd(-3, 3), 0, z + rnd(-3, 3), rnd(0.4, 1.1));
    }
    if (theme.sky) for (let z = 1; z < S - 1; z++) for (let x = 1; x < S - 1; x++) if (cell(x, z) === OPEN && z !== R) // Farne und Kräuter am Mauerfuß
      for (let d = 0; d < 4; d++) if (cell(x + DX[d], z + DZ[d]) === WALL && Math.random() < theme.green) {
        const side = rnd(-0.7, 0.7), kit = Math.random() < 0.6 ? KIT.fern : KIT.shrub;
        place(level, kit.model, x * C + DX[d] * 0.78 + DZ[d] * side, 0, z * C + DZ[d] * 0.78 + DX[d] * side, rnd(0.6, 1), irnd(4)).rotation.y = rnd(0, 6.3);
      }
    shared.leaf.color.set(theme.leaf || 0x8a9a7a);
    if (leafCards.length) {
      const inst = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), shared.leaf, leafCards.length);
      leafCards.forEach((m, i) => inst.setMatrixAt(i, m));
      inst.castShadow = true; level.add(inst);
    }
    const hang = [];
    if (theme.ivy) for (let z = 1; z < S - 1; z++) for (let x = 1; x < S - 1; x++) if (cell(x, z) === OPEN)
      for (let d = 0; d < 4; d++) if (cell(x + DX[d], z + DZ[d]) === WALL && Math.random() < theme.ivy) hang.push([x, z, d]);
    if (!hang.length) return;
    const o = new THREE.Object3D(), inst = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).translate(0, -0.5, 0), shared.ivy, hang.length);
    hang.forEach(([x, z, d], i) => { // hängt von der Mauerkrone herab
      const top = Math.min(hgt[(z + DZ[d]) * S + x + DX[d]], theme.sky ? 9 : WALL_H + fy(x * C));
      o.position.set(x * C + DX[d] * (C / 2 - 0.09), top, z * C + DZ[d] * (C / 2 - 0.09)); // knapp vor dem Relief
      o.rotation.set(0, Math.atan2(-DX[d], -DZ[d]), 0); o.scale.set(rnd(1.5, 2), rnd(1.4, 2.4), 1); o.updateMatrix();
      inst.setMatrixAt(i, o.matrix);
    });
    level.add(inst);
  }

  function addGates() { // Fallgitter und Holztüren in engen Durchgängen; öffnen sich, wenn man näher kommt
    gates = [];
    const spots = [];
    for (let z = 1; z < S - 1; z++) for (let x = 1; x < S - 1; x++) {
      if (cell(x, z) !== OPEN || (x + z) % 2 === 0 || x === K || z === R || x + z < 6) continue;
      const ax = x % 2 === 0 ? 0 : 1, az = 1 - ax; // Durchgang in x-Richtung: die Mauern stehen bei z±1
      if (cell(x + ax, z + az) === WALL && cell(x - ax, z - az) === WALL) spots.push([x, z, az === 1]);
    }
    for (let n = 0; n < 5 && spots.length && theme.gates; n++) {
      const [x, z, alongX] = spots.splice(irnd(spots.length), 1)[0];
      if (gates.some(g => Math.abs(g.x - x) + Math.abs(g.z - z) < 5)) continue;
      const g = new THREE.Group(), kind = pick(theme.gates), move = [];
      g.position.set(x * C, fy(x * C), z * C); g.rotation.y = alongX ? Math.PI / 2 : 0; // lokal steht das Tor quer zur z-Achse
      mesh(new THREE.BoxGeometry(C, 0.45, 0.6), theme.mats.wallFlat, 0, DOOR_H + 0.225, 0, g); // Sturz
      if (kind === 'port') {
        const grate = new THREE.Group(); g.add(grate);
        for (let i = -4; i <= 4; i++) mesh(new THREE.CylinderGeometry(0.028, 0.028, DOOR_H, 8), shared.iron, i * 0.21, DOOR_H / 2, 0, grate);
        for (const y of [0.35, 1.1, 1.85]) mesh(new THREE.BoxGeometry(C - 0.1, 0.06, 0.03), shared.iron, 0, y, 0, grate);
        move.push(grate);
      } else for (const s of [-1, 1]) { // zwei Flügel, Angel an der Mauer
        const hinge = new THREE.Group(); hinge.position.x = s * (C / 2 - 0.02); g.add(hinge);
        const leaf = mesh(new THREE.BoxGeometry(C / 2 - 0.04, DOOR_H, 0.07), shared.wood, -s * (C / 4 - 0.01), DOOR_H / 2, 0, hinge);
        for (const y of [0.4, 1.7]) mesh(new THREE.BoxGeometry(C / 2 - 0.1, 0.07, 0.09), shared.iron, 0, y - DOOR_H / 2, 0, leaf);
        hinge.userData.s = s; move.push(hinge);
      }
      level.add(g); gates.push({ x, z, alongX, kind, move, k: 0, side: 1 });
    }
  }

  function deadEnd(bx, y0, bz, d) { // etwas an die Rückwand einer Sackgasse stellen
    const sx = DZ[d] ? 1 : 0, sz = DX[d] ? 1 : 0; // seitwärts an der Rückwand entlang
    const what = theme.name === 'Kristallhöhle' ? 'rock' : theme.town ? pick(['mcrate', 'drums', 'tyres', 'barrier', 'bags', 'chair']) : pick(theme.sky ? ['urn', 'rock', 'crates', 'obelisk', 'statue'] : ['urn', 'crates', 'barrels', 'chest', 'statue']);
    if (what === 'rock') rock(bx, y0, bz, rnd(0.4, 0.6));
    const yaw0 = Math.atan2(-DX[d], -DZ[d]);
    if (what === 'mcrate') { place(level, KIT.mcrate.model, bx, y0, bz, 1.3).rotation.y = yaw0 + rnd(-0.3, 0.3); place(level, KIT.ammo.model, bx + 0.5 * sx - DX[d] * 0.5, y0, bz + 0.5 * sz - DZ[d] * 0.5, 0.4).rotation.y = rnd(0, 6.3); }
    if (what === 'drums') { for (const o2 of [-0.4, 0.3]) place(level, KIT.drum.model, bx + o2 * sx, y0, bz + o2 * sz, 0.9).rotation.y = rnd(0, 6.3); place(level, KIT.jerrycan.model, bx + 0.75 * sx - DX[d] * 0.3, y0, bz + 0.75 * sz - DZ[d] * 0.3, 0.47).rotation.y = rnd(0, 6.3); }
    if (what === 'tyres') for (const o2 of [-0.5, 0, 0.45]) place(level, KIT.tyre.model, bx + o2 * sx + DX[d] * 0.25, y0, bz + o2 * sz + DZ[d] * 0.25, rnd(0.62, 0.75)).rotation.y = yaw0 + rnd(-0.25, 0.25); // an die Wand gelehnt
    if (what === 'barrier') place(level, KIT.barrier.model, bx - DX[d] * 0.2, y0, bz - DZ[d] * 0.2, 1.9).rotation.y = yaw0 + rnd(-0.2, 0.2);
    if (what === 'bags') for (let i = 0; i < 5; i++) place(level, KIT.bag.model, bx + ((i % 3) - 1 + (i > 2 ? 0.5 : 0)) * 0.55 * sx, y0 + (i > 2 ? 0.18 : 0), bz + ((i % 3) - 1 + (i > 2 ? 0.5 : 0)) * 0.55 * sz, 0.6).rotation.y = yaw0 + Math.PI / 2 + rnd(-0.15, 0.15);
    if (what === 'chair') place(level, KIT.chair.model, bx - DX[d] * 0.15, y0, bz - DZ[d] * 0.15, 0.85).rotation.y = yaw0 + rnd(-0.6, 0.6);
    const back = Math.atan2(-DX[d], -DZ[d]); // Blick zum Eingang
    if (what === 'crates') place(level, KIT.crate.model, bx, y0, bz, 1.1).rotation.y = back + rnd(-0.3, 0.3);
    if (what === 'chest') place(level, KIT.chest.model, bx, y0, bz, 1).rotation.y = back + rnd(-0.2, 0.2);
    if (what === 'barrels') for (const [o, part] of [[-0.36, 0], [0.36, 1]]) place(level, KIT.barrels.model, bx + o * sx, y0, bz + o * sz, 0.95, part).rotation.y = rnd(0, 6.3);
    if (what === 'statue') place(level, KIT.statue.model, bx, y0, bz, 1.85).rotation.y = back;
    if (what === 'urn' || what === 'obelisk') {
      mesh(new THREE.BoxGeometry(0.55, 0.5, 0.55), theme.mats.wallFlat, bx, y0 + 0.25, bz); // Sockel
      if (what === 'urn') place(level, KIT.vase.model, bx, y0 + 0.5, bz, 0.7);
      else { mesh(new THREE.CylinderGeometry(0.07, 0.2, 1.3, 4), theme.mats.wallFlat, bx, y0 + 1.15, bz); mesh(new THREE.SphereGeometry(0.13, 16, 12), shared.gold, bx, y0 + 1.93, bz); }
    }
  }
  function addProps() { // Fackeln/Kristalle an den Wänden; in Sackgassen Kisten, Fässer, Urnen, Felsen
    props = [];
    for (let z = 1; z < S; z += 2) for (let x = 1; x < S; x += 2) {
      if (cell(x, z) !== OPEN) continue;
      const wallsAt = [0, 1, 2, 3].filter(d => cell(x + DX[d], z + DZ[d]) === WALL), y0 = fy(x * C);
      if (wallsAt.length === 3 && x + z > 2 && !(x === S - 2 && z === S - 2)) {
        const d = wallsAt.find(d => !wallsAt.includes((d + 2) % 4)); // die Wand gegenüber dem Eingang
        deadEnd(x * C + DX[d] * 0.55, y0, z * C + DZ[d] * 0.55, d);
        continue;
      }
      if (!theme.prop || !wallsAt.length || Math.random() > 0.3) continue;
      const d = pick(wallsAt), g = new THREE.Group();
      if (theme.prop === 'torch') {
        g.position.set(x * C + DX[d] * 0.9, y0 + 1.6, z * C + DZ[d] * 0.9);
        mesh(new THREE.CylinderGeometry(0.025, 0.035, 0.45, 8), shared.dark, 0, 0, 0, g).rotation.set(DZ[d] * -0.35, 0, DX[d] * 0.35);
        const flame = new THREE.Sprite(shared.flame); // weicher Lichtfleck
        flame.position.set(-DX[d] * 0.08, 0.34, -DZ[d] * 0.08); g.add(flame);
        g.userData = { flame, light: flame.position.clone().add(g.position), ph: rnd(0, 9) };
      } else { // Kristallgruppe am Wandfuß
        g.position.set(x * C + DX[d] * 0.75, y0, z * C + DZ[d] * 0.75);
        const mat = new THREE.MeshPhysicalMaterial({ color: theme.glow, emissive: theme.glow, emissiveIntensity: 3.2, roughness: 0.15, transmission: 0.4, thickness: 0.3 });
        for (let i = 0; i < 4; i++) {
          const h = rnd(0.25, 0.75), c = new THREE.Mesh(new THREE.ConeGeometry(h * 0.16, h, 5), mat);
          c.position.set(rnd(-0.2, 0.2), h * 0.45, rnd(-0.2, 0.2)); c.rotation.set(rnd(-0.4, 0.4), rnd(0, 3), rnd(-0.4, 0.4));
          g.add(c);
        }
        g.userData = { light: g.position.clone().setY(y0 + 0.5), ph: rnd(0, 9) };
      }
      level.add(g); props.push(g);
    }
  }

  function dirt() { // Flecken, Pfützen, Geröll, Bretter, Laub, Spinnweben
    const o = new THREE.Object3D(), stains = [], puddles = [], webs = [], leaves = [], pebbles = [];
    const push = list => { o.updateMatrix(); list.push(o.matrix.clone()); };
    for (let z = 1; z < S - 1; z++) for (let x = 1; x < S - 1; x++) {
      if (cell(x, z) !== OPEN || x === K || z === R) continue;
      const wx = x * C, wz = z * C, y0 = fy(wx), wallsAt = [0, 1, 2, 3].filter(d => cell(x + DX[d], z + DZ[d]) === WALL);
      for (let i = 0; i < 2; i++) if (Math.random() < 0.6) {
        const sz = rnd(1, 2.8);
        o.position.set(wx + rnd(-0.8, 0.8), y0 + 0.1, wz + rnd(-0.8, 0.8)); o.rotation.set(-Math.PI / 2, 0, rnd(0, 6.3)); o.scale.set(sz, sz * rnd(0.6, 1), 1); push(stains);
      }
      if (!theme.sky && Math.random() < 0.12) { // Pfütze: die höheren Steine schauen heraus
        o.position.set(wx + rnd(-0.4, 0.4), y0 + 0.004, wz + rnd(-0.4, 0.4)); o.rotation.set(-Math.PI / 2, 0, rnd(0, 6.3)); o.scale.set(rnd(0.5, 0.95), rnd(0.35, 0.7), 1); push(puddles);
      }
      for (const d of wallsAt) { // Geröll und Bretter am Mauerfuß
        const at = side => [wx + DX[d] * 0.8 + DZ[d] * side, y0, wz + DZ[d] * 0.8 + DX[d] * side];
        if (Math.random() < 0.45) for (let i = 0, n = 1 + irnd(4); i < n; i++) {
          const q = rnd(0.04, 0.16);
          o.position.set(...at(rnd(-0.9, 0.9))); o.position.y += q * 0.4; o.rotation.set(rnd(0, 3), rnd(0, 3), rnd(0, 3)); o.scale.set(q * rnd(1, 1.7), q * rnd(0.5, 0.9), q); push(pebbles);
        }
        if (!theme.sky && theme.prop === 'torch' && Math.random() < 0.07) { // zerbrochenes Fass
          const g = place(level, KIT.barrels.model, ...at(rnd(-0.5, 0.5)), rnd(0.5, 0.9), 2 + irnd(17)); g.rotation.y = rnd(0, 6.3);
        }
        const d2 = (d + 1) % 4;
        if (!theme.sky && wallsAt.includes(d2) && Math.random() < 0.45) { // Spinnwebe in der Ecke unter der Decke
          const top = WALL_H + y0 - 0.02, k = C / 2 - 0.05;
          o.position.set(wx + (DX[d] + DX[d2]) * k, top, wz + (DZ[d] + DZ[d2]) * k);
          o.rotation.set(0, Math.atan2(-(DX[d] + DX[d2]), -(DZ[d] + DZ[d2])), 0); o.scale.setScalar(rnd(0.7, 1.3)); push(webs);
        }
      }
      if (theme.name === 'Waldruine') for (let i = 0, n = irnd(5); i < n; i++) { // Laub am Boden
        o.position.set(wx + rnd(-0.95, 0.95), y0 + 0.07, wz + rnd(-0.95, 0.95)); o.rotation.set(-Math.PI / 2 + rnd(-0.2, 0.2), 0, rnd(0, 6.3)); o.scale.setScalar(rnd(0.3, 0.7)); push(leaves);
      }
    }
    if (theme.town) for (let z = 1; z < S - 1; z++) for (let x = 1; x < S - 1; x++) { // Planen quer über enge Gassen
      if (cell(x, z) !== OPEN || (x + z) % 2 === 0 || z === R || Math.random() > 0.3) continue;
      const ax = x % 2 === 0 ? 0 : 1, az = 1 - ax;
      if (cell(x + ax, z + az) !== WALL || cell(x - ax, z - az) !== WALL) continue;
      const g = new THREE.PlaneGeometry(C + 0.2, rnd(1.3, 1.9), 14, 1).rotateX(-Math.PI / 2), p = g.attributes.position;
      for (let i = 0; i < p.count; i++) p.setY(i, -Math.sin((p.getX(i) / (C + 0.2) + 0.5) * Math.PI) * 0.28 + p.getZ(i) * 0.12); // hängt durch, leicht schräg
      g.computeVertexNormals();
      const t = mesh(g, pick(shared.tarps), x * C, rnd(2.5, 2.62), z * C); t.rotation.y = az ? Math.PI / 2 : 0; // spannt von Mauer zu Mauer
    }
    many(new THREE.PlaneGeometry(1, 1), shared.stain, stains);
    if (puddles.length) many(new THREE.CircleGeometry(1, 28), shared.water, puddles);
    // Netz hängt als Dreieck quer in der Ecke: oben an der Decke, Spitze in der Ecke
    if (webs.length) many(new THREE.PlaneGeometry(1.1, 1.1).translate(0, -0.55, 0.35), shared.web, webs);
    if (leaves.length) many(new THREE.PlaneGeometry(1, 1), shared.litter, leaves);
    // Steinchen: grobe Körper mit dem Material des gescannten Felsens (die Scans wären hundertfach zu schwer)
    if (pebbles.length) many(new THREE.IcosahedronGeometry(1, 1), modelParts(KIT.rock.model)[0].material, pebbles);
  }
  function applyTheme() {
    theme = THEMES[themeIdx++ % THEMES.length];
    if (!theme.mats) {
      const m = theme.mats = { wall: theme.wall(), floor: theme.floor(), ceil: theme.ceil?.() };
      if (theme.tint) m.floor.color.set(theme.tint); // Wiese grüner
      // ohne Relief für grobe Körper (Quader, Platten): dort risse es die Kanten auf
      m.wallFlat = m.wall.clone(); m.wallFlat.displacementMap = null;
      m.floorFlat = m.floor.clone(); m.floorFlat.displacementMap = null;
      for (const k of ['wall', 'wallFlat']) grime(m[k], ...theme.dirt, true);
      for (const k of ['floor', 'floorFlat', 'ceil']) if (m[k]) grime(m[k], ...theme.dirt, false);
    }
    scene.fog = new THREE.FogExp2(...theme.fog);
    camera.far = Math.min(400, 3.2 / theme.fog[1]); camera.updateProjectionMatrix(); // dahinter verschluckt der Nebel ohnehin alles
    scene.background = theme.bg || new THREE.Color(theme.fog[0]);
    scene.environment = theme.env || null;
    const th = theme;
    if (th.sky && !th.bg) envMap(th.sky, (env, bg) => { th.env = env; th.bg = bg; if (theme === th) { scene.environment = env; scene.background = bg; } });
    lamp.intensity = theme.lamp || 0;
    hemi.intensity = theme.hemi; hemi.groundColor.set(theme.sky ? 0x9a9a88 : 0x302418); // draußen hellt der Boden die Schattenseiten auf
    sun.visible = !!theme.sun;
    if (theme.sun) { sun.color.set(theme.sun[0]); sun.intensity = theme.sun[1]; sun.userData.off = new THREE.Vector3(...theme.sun[2]).multiplyScalar(3); }
    for (const g of glows) g.color.set(theme.glow || 0); // Lichter wandern zu den nächsten Fackeln/Kristallen
    dust.visible = !theme.sky || !!theme.town; // drinnen Staub im Licht, in der Stadt Flugsand
    dust.material.color.set(theme.town ? 0x8a7858 : 0xffe2b0); dust.material.opacity = theme.town ? 0.5 : 0.16;
    dust.material.size = theme.town ? 0.05 : 0.03; dust.geometry.setDrawRange(0, theme.town ? 350 : 90); // drinnen nur ein Hauch
    dust.material.blending = theme.town ? THREE.NormalBlending : THREE.AdditiveBlending;
  }
  function build() {
    if (level) scene.remove(level);
    applyTheme(); generate();
    level = new THREE.Group(); scene.add(level);
    leafCards = [];
    buildShell(); addGates(); addProps(); nature(); dirt();
    const gx = (S - 2) * C;
    goal = new THREE.Mesh(new THREE.IcosahedronGeometry(0.28, 2), new THREE.MeshStandardMaterial({ color: 0xffcc55, emissive: 0xffaa22, emissiveIntensity: 2.5, metalness: 1, roughness: 0.2 }));
    goal.position.set(gx, fy(gx) + EYE, gx); goal.userData.y = fy(gx) + EYE;
    goal.add(new THREE.PointLight(0xffb040, 12, 8, 2));
    level.add(goal);
    px = 1; pz = 1; dir = cell(2, 1) === OPEN ? 0 : 1; ang = dir * Math.PI / 2;
    queue = []; act = null; busy = false; steps = 0;
  }
  function decide() { // rechte Hand an der Wand
    const right = (dir + 1) % 4, left = (dir + 3) % 4;
    if (open(right)) queue.push({ turn: 1 }, { move: 1 });
    else if (open(dir)) queue.push({ move: 1 });
    else if (open(left)) queue.push({ turn: -1 }, { move: 1 });
    else queue.push({ turn: 1 }, { turn: 1 }, { move: 1 });
  }
  // nächstes Level; lädt es Texturen nach, blendet erst der Rahmen wieder ein, wenn alles da ist
  const next = () => { busy = true; fade(true, () => { loading = false; build(); if (!loading) fade(false); }); };

  return {
    bloom: 0.8, models: Object.values(KIT).map(k => k.model),
    // Prüfung: erreicht der Läufer in n Zufalls-Leveln das Ziel? Gibt die Zahl der Fehlschläge zurück.
    selftest(n) {
      let bad = 0;
      for (let i = 0; i < n; i++) {
        theme = THEMES[i % THEMES.length]; generate();
        px = 1; pz = 1; dir = cell(2, 1) === OPEN ? 0 : 1;
        let k = 0, done = false;
        for (; k < 6 * S * S && !done; k++) {
          queue = []; decide();
          for (const a of queue) { if (a.turn) dir = (dir + a.turn + 4) % 4; else { px += DX[dir]; pz += DZ[dir]; } done ||= px === S - 2 && pz === S - 2; }
        }
        if (!done) bad++;
      }
      return bad;
    },
    init(o) {
      ({ scene, camera } = o);
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      THREE.DefaultLoadingManager.onStart = () => { loading = true; };
      lamp = new THREE.PointLight(0xffd6a0, 0, 16, 1.6); lamp.position.set(0.25, 0.15, 0.1);
      camera.add(lamp); scene.add(camera);
      hemi = new THREE.HemisphereLight(0x8aa0c0, 0x302418, 0.1); scene.add(hemi);
      sun = new THREE.DirectionalLight(0xffffff, 3); sun.castShadow = true;
      sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0005;
      Object.assign(sun.shadow.camera, { left: -18, right: 18, top: 18, bottom: -18, far: 90 });
      scene.add(sun, sun.target);
      for (let i = 0; i < 6; i++) { const g = new THREE.PointLight(0xffffff, 0, 10, 1.8); glows.push(g); scene.add(g); }
      // Staub im Licht: Punkte in einem Kasten, der mit der Kamera mitwandert
      const n = 350, pos = new Float32Array(n * 3), base = Array.from({ length: n }, () => [rnd(0, 8), rnd(0, 2.6), rnd(0, 8), rnd(0, 9)]);
      const dg = new THREE.BufferGeometry(); dg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      dust = new THREE.Points(dg, new THREE.PointsMaterial({ color: 0xffe2b0, size: 0.05, transparent: true, opacity: 0.4, blending: THREE.AdditiveBlending, depthWrite: false }));
      dust.frustumCulled = false; dust.userData = { base, pos }; scene.add(dust);
      makeShared();
      dust.material.map = shared.flame.map; // weiche Punkte statt Quadrate
      camera.fov = 70;
      build();
    },
    update(dt, t) {
      if (goal) { goal.rotation.y += dt; goal.rotation.x += dt * 0.6; goal.position.y = goal.userData.y + Math.sin(t * 2) * 0.08; }
      if (!busy && !act) {
        // shortcut: findet der Läufer das Ziel nicht (sollte nicht vorkommen), nach vielen Schritten neues Labyrinth
        if ((Math.round(px) === S - 2 && Math.round(pz) === S - 2) || steps > 6 * S * S) next();
        else {
          if (!queue.length) decide();
          const a = queue.shift(); steps++;
          act = a.turn ? { t: 0, dur: 0.55, a0: ang, a1: ang + a.turn * Math.PI / 2, turn: a.turn }
                       : { t: 0, dur: 0.75, x0: px, z0: pz, x1: px + DX[dir], z1: pz + DZ[dir] };
        }
      }
      if (act) {
        act.t = Math.min(1, act.t + dt / act.dur);
        const e = act.turn ? ease(act.t) : act.t; // gehen ohne Stocken an jeder Zelle
        if (act.turn) ang = lerp(act.a0, act.a1, e);
        else { px = lerp(act.x0, act.x1, e); pz = lerp(act.z0, act.z1, e); walkPhase += dt * 9; }
        if (act.t >= 1) { if (act.turn) dir = (dir + act.turn + 4) % 4; act = null; }
      }
      camera.position.set(px * C, fy(px * C) + EYE + Math.sin(walkPhase) * 0.025, pz * C);
      camera.rotation.set(0, -ang - Math.PI / 2, 0);
      if (sun.visible) { sun.target.position.copy(camera.position); sun.position.copy(camera.position).add(sun.userData.off); }
      // die sechs Lichter an die nächsten Fackeln/Kristalle hängen, Fackeln flackern
      props.sort((a, b) => a.userData.light.distanceToSquared(camera.position) - b.userData.light.distanceToSquared(camera.position));
      glows.forEach((g, i) => {
        const p = props[i];
        // mit der Entfernung weich einblenden: so springt kein Licht an, wenn es von einer Quelle zur nächsten wechselt
        const near = p ? THREE.MathUtils.smoothstep(16 - p.userData.light.distanceTo(camera.position), 0, 7) : 0;
        g.intensity = near && near * (theme.prop === 'torch' ? 7 + Math.sin(t * 11 + p.userData.ph) * 1.5 + Math.sin(t * 23 + p.userData.ph) : 5 + Math.sin(t * 1.5 + p.userData.ph));
        if (p) g.position.copy(p.userData.light);
      });
      for (const p of props) if (p.userData.flame) p.userData.flame.scale.set(0.42 + Math.sin(t * 13 + p.userData.ph) * 0.04, 0.6 + Math.sin(t * 17 + p.userData.ph) * 0.1, 1);
      for (const g of gates) { // Tore: auf, solange man näher als gut zwei Zellen ist
        const dx = px - g.x, dz = pz - g.z, near = Math.hypot(dx, dz) < 2.4;
        if (near && g.k < 0.02) g.side = (g.alongX ? dx : dz) > 0 ? -1 : 1; // Türen schwingen vom Läufer weg
        g.k = THREE.MathUtils.clamp(g.k + (near ? dt : -dt) * 1.5, 0, 1);
        const e = ease(g.k);
        for (const m of g.move) if (g.kind === 'port') m.position.y = e * (DOOR_H - 0.1); else m.rotation.y = e * 1.5 * m.userData.s * g.side * (g.alongX ? 1 : -1);
      }
      shared.ripple.offset.set(t * 0.03, t * 0.012);
      if (dust.visible) {
        const { base, pos } = dust.userData, c = camera.position;
        base.forEach((b, i) => { // um die Kamera herum umbrechen
          const x = b[0] + Math.sin(t * 0.2 + b[3]) * 0.3, y = b[1] + t * 0.02, z = b[2] + Math.cos(t * 0.17 + b[3]) * 0.3;
          pos[i * 3] = c.x + ((x - c.x) % 8 + 8) % 8 - 4; pos[i * 3 + 1] = c.y - EYE + (y % 2.6); pos[i * 3 + 2] = c.z + ((z - c.z) % 8 + 8) % 8 - 4;
        });
        dust.geometry.attributes.position.needsUpdate = true;
      }
    },
  };
})();
