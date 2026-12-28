// 3D floor. View = {init, floor, mode, paint, focus, zoom, turn, fit, theme, scan}. The loop runs only while something is moving.
const View = (() => {
  const $ = id => document.getElementById(id), T = THREE;
  const V = {ok: false, f: 'n1', plan: false, names: () => '', marks: new Set(), link: null, onHover() {}};
  const FOV = 30, PICK = '#FFC21A', still = matchMedia('(prefers-reduced-motion:reduce)').matches;
  let R, S, C, G, P, hemi, sun, fill, seats = null, ring, lab, ctx, W = 1, H = 1, look = () => ({}), hover = null;
  let cam = {th: -.42, ph: .8, d: 60, x: 0, z: 0}, goal = {...cam}, fly = null, running = false, last = 0, pulse = 0, scan = false, slow = 0;

  // ---------- colour
  const dark = () => { const t = document.documentElement.dataset.theme; return t ? t === 'dark' : matchMedia('(prefers-color-scheme:dark)').matches };
  const LIGHT = {fade: '#efe9fb', slab: '#ffffff', edge: '#7a2bf0', floor: '#fbf7ff', wall: '#8b6fd6', cap: '#c9b8f5', glass: '#35d3ea', frame: '#ffffff', oak: '#efc892', metal: '#c7bfdb',
    monitor: '#4a3d73', screen: '#7be7f7', chair: '#a08fd6', pot: '#ff7d5c', leaf: ['#1fa463', '#3cc47c', '#79d98c'], ink: '#1d1430', halo: '#ffffff', shade: .2,
    zone: ['#d9c2ff', '#ffc9d3', '#b9ecf5', '#ffe0a3', '#c4efcf', '#c3ccff'], meet: ['#ff9fb0', '#8fdcf0', '#ffd166', '#b79bff', '#8fe0b5'], cabin: '#f0c9a0', lobby: '#ffe9c7', cafe: '#ffb37a', play: '#8adf9f', tennis: '#7cc4ff',
    core: '#b7a3ea', lift: '#9fb3e8', loo: '#f0a9cf', stair: '#c6b5f2', tech: '#93a4c9'};
  const NIGHT = {fade: '#1d1530', slab: '#2b2044', edge: '#8c3dff', floor: '#33274f', wall: '#6c51b8', cap: '#8d74d6', glass: '#2fd6ef', frame: '#cbbdf0', oak: '#d9a869', metal: '#8478a8',
    monitor: '#120c20', screen: '#8ff2ff', chair: '#9384c4', pot: '#ff7d5c', leaf: ['#1c8f57', '#2fb56e', '#5cc97c'], ink: '#fbf8ff', halo: '#1b1330', shade: .45,
    zone: ['#5a3a94', '#843a58', '#23697c', '#7c5a26', '#2f6b4c', '#3d4a9c'], meet: ['#a34258', '#267f97', '#987020', '#5f43ab', '#2f8259'], cabin: '#7d5a3a', lobby: '#5d4a3a', cafe: '#a35a30', play: '#2f7a4a', tennis: '#2f669c',
    core: '#5b478f', lift: '#4a5a96', loo: '#8a4470', stair: '#665199', tech: '#45537a'};
  const SKIN = ['#8d5a3a', '#a86f4a', '#c68a5f', '#b97b52', '#dba377'], HAIR = ['#1d1420', '#2b1c1a', '#3b2620', '#17131c'];
  const c3 = h => new T.Color(h);

  // ---------- geometry: static parts are baked into one mesh with vertex colours, seats are instanced
  const box = (w, h, d) => new T.BoxGeometry(w, h, d), cyl = (a, b, h, n = 12) => new T.CylinderGeometry(a, b, h, n), ball = (r, a = 12, b = 9) => new T.SphereGeometry(r, a, b);
  function plate(w, d, r, h) { // rounded slab, bottom at y 0
    const s = new T.Shape(), x = w / 2, y = d / 2; r = Math.min(r, x, y);
    s.moveTo(-x + r, -y); s.lineTo(x - r, -y); s.absarc(x - r, -y + r, r, -Math.PI / 2, 0); s.lineTo(x, y - r); s.absarc(x - r, y - r, r, 0, Math.PI / 2);
    s.lineTo(-x + r, y); s.absarc(-x + r, y - r, r, Math.PI / 2, Math.PI); s.lineTo(-x, -y + r); s.absarc(-x + r, -y + r, r, Math.PI, Math.PI * 1.5);
    const g = new T.ExtrudeGeometry(s, {depth: h, bevelEnabled: false, curveSegments: 5}); g.rotateX(-Math.PI / 2); return g;
  }
  function fuse(parts) { // [geometry, x, y, z, {ry, rx, s:[x,y,z], c}] into one geometry
    const pos = [], nor = [], colr = []; let tinted = false;
    for (const [g0, x = 0, y = 0, z = 0, o = {}] of parts) {
      const g = g0.index ? g0.toNonIndexed() : g0, m = new T.Matrix4().compose(new T.Vector3(x, y, z), new T.Quaternion().setFromEuler(new T.Euler(o.rx || 0, o.ry || 0, 0, 'YXZ')), new T.Vector3(...(o.s || [1, 1, 1])));
      g.applyMatrix4(m); const a = g.attributes.position.array, b = g.attributes.normal.array, c = o.c ? c3(o.c) : null;
      if (c) tinted = true;
      for (let i = 0; i < a.length; i++) { pos.push(a[i]); nor.push(b[i]) }
      for (let i = 0; i < a.length / 3; i++) c ? colr.push(c.r, c.g, c.b) : colr.push(1, 1, 1);
      g0.dispose(); g.dispose();
    }
    const out = new T.BufferGeometry(); out.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); out.setAttribute('normal', new T.Float32BufferAttribute(nor, 3));
    if (tinted) out.setAttribute('color', new T.Float32BufferAttribute(colr, 3)); return out;
  }
  const hash = n => { const s = Math.sin(n * 127.1) * 43758.5453; return s - Math.floor(s) };

  function furnish(F) {
    const A = [], glass = [], add = (g, c, x, y, z, o) => A.push([g, x, y, z, {...o, c}]);
    const chairAt = (x, z, ry, c) => { add(box(.42, .08, .42), c, x, .42, z, {ry}); add(box(.42, .42, .07), c, x - Math.sin(ry) * .2, .68, z - Math.cos(ry) * .2, {ry}); add(cyl(.04, .16, .4, 6), P.metal, x, .2, z) };
    const plant = (x, z, s = 1) => { add(cyl(.27 * s, .2 * s, .42 * s, 10), P.pot, x, .21 * s, z); [[0, .92, 0, .34], [.2, .7, .08, .25], [-.18, .74, -.1, .26], [.02, .66, .2, .22]].forEach(([a, b, c, r], i) => add(ball(r * s, 9, 7), P.leaf[i % 3], x + a * s, b * s, z + c * s)) };
    const sofa = (x, z, w, ry, c) => { const f = Math.sin(ry), g = Math.cos(ry); add(plate(w, .8, .16, .4), c, x, 0, z, {ry}); add(plate(w, .24, .1, .78), c, x - f * .34, 0, z - g * .34, {ry}); add(plate(w * .86, .5, .08, .1), '#ffffff', x + f * .08, .4, z + g * .08, {ry}) };
    add(plate(F.W + 1.5, F.D + 1.5, .7, .34), P.edge, 0, -.62, 0); add(plate(F.W + 1.1, F.D + 1.1, .55, .28), P.slab, 0, -.28, 0); add(box(F.W, .01, F.D), P.floor, 0, .002, 0);
    // zone carpets: one rounded rug under every straight stretch of desks
    const runs = {}; for (const a of LIST) if (a.f === V.f) (runs[a.run] ??= []).push(a);
    for (const r of Object.values(runs)) {
      let part = [r[0]]; const lay = () => {
        const a = part[0], b = part[part.length - 1], zi = +a.zone.slice(-1) - 1, len = Math.hypot(b.x - a.x, b.z - a.z);
        add(plate(len + 1.7, 2.3, .4, .02), P.zone[(zi + 6) % 6], (a.x + b.x) / 2 + a.dx * .1, .012 + zi * .0012, (a.z + b.z) / 2 + a.dz * .1, {ry: Math.atan2(a.dx, a.dz)});
      };
      for (let i = 1; i < r.length; i++) { const a = r[i - 1], b = r[i]; if (Math.hypot(a.x - b.x, a.z - b.z) > 2.4 || a.zone !== b.zone) { lay(); part = [] } part.push(b) } lay();
    }
    // outer walls: low parapet, window band, mullions
    for (const [w, d, x, z] of [[F.W + .3, .2, 0, -F.D / 2], [F.W + .3, .2, 0, F.D / 2], [.2, F.D, -F.W / 2, 0], [.2, F.D, F.W / 2, 0]]) {
      add(box(w, .42, d), P.wall, x, .21, z); add(box(w, .06, d + .02), P.cap, x, 1.17, z); glass.push([box(w, .72, d * .4), x, .78, z]);
      const n = Math.round(Math.max(w, d) / 3); for (let i = 0; i <= n; i++) add(box(.12, 1.18, .12), P.cap, w > d ? x - w / 2 + w * i / n : x, .59, w > d ? z : z - d / 2 + d * i / n);
    }
    let mi = 0;
    for (const [x0, y0, x1, y1, name, kind] of F.rooms) {
      const [a, b] = F.m(x0, y0), [c, d] = F.m(x1, y1), w = c - a, l = d - b, x = (a + c) / 2, z = (b + d) / 2, long = w >= l;
      if (kind === 'core') {
        const tone = /Stairs/.test(name) ? P.stair : /Lift/.test(name) ? P.lift : /Gents|Ladies/.test(name) ? P.loo : /Elec|Server/.test(name) ? P.tech : P.core;
        if (/Stairs/.test(name)) { const n = 9; add(box(w, .06, l), tone, x, .03, z); for (let i = 0; i < n; i++) { const t = (i + .5) / n, h = .14 + i * .14; long ? add(box(w / n, h, l * .8), i % 2 ? P.cap : tone, a + w * t, h / 2, z) : add(box(w * .8, h, l / n), i % 2 ? P.cap : tone, x, h / 2, b + l * t) }
          for (const s of [-1, 1]) long ? add(box(w, 1.3, .1), tone, x, .65, z + s * l / 2) : add(box(.1, 1.3, l), tone, x + s * w / 2, .65, z); continue }
        add(box(w - .04, 1.3, l - .04), tone, x, .65, z); add(plate(w - .3, l - .3, .12, .05), P.cap, x, 1.3, z);
        if (/Lift/.test(name)) { const n = Math.max(1, Math.round(w / 2)); for (let i = 0; i < n; i++) for (const s of [-1, 1]) for (const q of [-.3, .3]) add(box(.56, 1, .05), P.metal, a + w * (i + .5) / n + q, .52, z + s * l / 2) }
        continue;
      }
      if (kind === 'open') {
        const tone = /Cafe/.test(name) ? P.cafe : /Recre/.test(name) ? P.play : /tennis/.test(name) ? P.tennis : /Lobby/.test(name) ? P.lobby : null;
        if (tone) add(plate(w - .2, l - .2, .35, .016), tone, x, .008, z);
        if (/Cafe/.test(name)) { add(plate(w * .8, .6, .1, .95), P.edge, x, 0, b + .75); add(plate(w * .84, .7, .1, .06), P.oak, x, .95, b + .75); const n = Math.max(2, Math.floor(w / 2)); for (let i = 0; i < n; i++) { const tx = a + w * (i + .5) / n, tz = b + l * .68; add(cyl(.42, .42, .05, 18), P.slab, tx, .74, tz); add(cyl(.04, .2, .72, 8), P.metal, tx, .36, tz); [0, 1, 2].forEach(k => { const t = k * 2.1 + i; add(cyl(.18, .16, .45, 10), P.meet[(k + i) % 5], tx + Math.cos(t) * .72, .22, tz + Math.sin(t) * .72) }) } }
        else if (/Recre/.test(name)) { sofa(x, b + .8, w * .5, 0, '#ff5c7f'); sofa(a + 1, z + .3, 1.8, Math.PI / 2, '#ffc21a'); add(cyl(.5, .5, .32, 20), P.oak, x, .18, z + .1); [[.9, .9], [1.7, .2], [-.4, 1.4]].forEach(([p, q], i) => add(ball(.42, 12, 8), ['#11cae6', '#9900e6', '#ff8a3d'][i], x + p, .24, z + q, {s: [1, .65, 1]})) }
        else if (/tennis/.test(name)) { add(box(2.7, .06, 1.35), '#1463c9', x, .74, z); add(box(2.7, .065, .04), '#ffffff', x, .741, z); add(box(.03, .18, 1.4), '#ffffff', x, .86, z); for (const p of [-1, 1]) add(box(.1, .72, 1), P.monitor, x + p, .36, z) }
        else if (/Lobby/.test(name)) { add(cyl(1.9, 1.9, .03, 36), P.meet[3], x, .03, z); add(cyl(1.25, 1.25, .03, 36), P.meet[0], x, .045, z); sofa(x - 1.5, z, 1.9, Math.PI / 2, '#11cae6'); sofa(x + 1.5, z, 1.9, -Math.PI / 2, '#ff5c7f'); add(cyl(.45, .45, .34, 20), P.oak, x, .2, z); plant(x - 1.3, z - 2, 1.7); plant(x + 1.3, z + 2, 1.7); add(plate(2.4, .7, .3, 1), P.edge, x, 0, d - .9); add(plate(2.6, .85, .35, .06), P.oak, x, 1, d - .9) }
        continue;
      }
      const tone = kind === 'cabin' ? P.cabin : P.meet[mi++ % 5]; add(box(w, .016, l), tone, x, .012, z);
      for (const [ww, dd, xx, zz] of [[w, .07, x, b], [w, .07, x, d], [.07, l, a, z], [.07, l, c, z]]) { glass.push([box(ww, 1.15, dd), xx, .575, zz]); add(box(ww + .04, .05, dd + .03), P.cap, xx, 1.17, zz) }
      if (kind === 'cabin') { add(plate(1.5, .7, .08, .06), P.oak, x, .72, z); add(box(1.2, .7, .05), P.metal, x, .36, z); chairAt(x, z - .65, 0, P.chair); chairAt(x, z + .7, Math.PI, '#ff8a3d'); if (w > 2.6) plant(c - .5, b + .5, .8) }
      else if (w > 2.2 && l > 1.6) { const tw = long ? w * .56 : Math.min(1.1, w * .4), tl = long ? Math.min(1.2, l * .36) : l * .56, span = long ? tw : tl, n = Math.max(1, Math.floor(span / .75)), hue = ['#11cae6', '#ff5c7f', '#9900e6', '#ffb400', '#1fa463'][mi % 5];
        add(plate(tw, tl, .28, .07), P.slab, x, .71, z); add(box(tw * .45, .7, tl * .3), P.metal, x, .35, z);
        for (let i = 0; i < n; i++) { const t = (i + .5) / n * span - span / 2; for (const s of [-1, 1]) long ? chairAt(x + t, z + s * (tl / 2 + .32), s > 0 ? Math.PI : 0, hue) : chairAt(x + s * (tw / 2 + .32), z + t, s > 0 ? -Math.PI / 2 : Math.PI / 2, hue) }
        long ? add(box(.06, .55, Math.min(1.4, l * .5)), P.monitor, a + .1, .85, z) : add(box(Math.min(1.4, w * .5), .55, .06), P.monitor, x, .85, b + .1) }
      else add(cyl(.32, .32, .06, 16), P.slab, x, .72, z), add(cyl(.05, .18, .7, 8), P.metal, x, .35, z);
    }
    for (const [x, y] of F.pillars) { const [a, b] = F.m(x, y); add(plate(.72, .72, .12, 1.55), P.cap, a, 0, b); add(plate(.8, .8, .14, .1), P.wall, a, 0, b) }
    for (const [x, y] of F.plants) { const [a, b] = F.m(x, y); plant(a, b, .82) }
    const solid = new T.Mesh(fuse(A), new T.MeshLambertMaterial({vertexColors: true})); solid.castShadow = solid.receiveShadow = true;
    const clear = new T.Mesh(fuse(glass), new T.MeshLambertMaterial({color: P.glass, transparent: true, opacity: .26, depthWrite: false})); clear.renderOrder = 2;
    const ground = new T.Mesh(new T.PlaneGeometry(160, 160), new T.ShadowMaterial({color: '#2a0a55', opacity: P.shade})); ground.rotation.x = -Math.PI / 2; ground.position.y = -.63; ground.receiveShadow = true;
    G.add(solid, clear, ground);
  }

  function build(enter) {
    if (G) { S.remove(G); G.traverse(o => { o.geometry && o.geometry.dispose(); o.material && o.material.dispose(); o.isInstancedMesh && o.dispose() }) }
    const old = seats && seats.f === V.f ? seats : null;
    G = new T.Group(); S.add(G); P = dark() ? NIGHT : LIGHT; const F = FLOORS[V.f];
    hemi.color.set(dark() ? '#b9a8ff' : '#ffffff'); hemi.groundColor.set(dark() ? '#3a2470' : '#e6d3ff'); hemi.intensity = dark() ? .62 : .7; sun.color.set(dark() ? '#ffd9b8' : '#fff3dc'); sun.intensity = dark() ? .5 : .44; fill.intensity = dark() ? .22 : .1;
    furnish(F);
    const L = LIST.filter(a => a.f === V.f), n = L.length;
    const mk = (parts, mat) => { const m = new T.InstancedMesh(fuse(parts), new (mat || T.MeshLambertMaterial)({color: 0xffffff}), n); m.castShadow = m.receiveShadow = !mat; m.frustumCulled = false; G.add(m); return m };
    // every part is modelled around the chair, facing +z
    const M = {
      desk: mk([[plate(1.03, .62, .07, .05), 0, .71, .42]]),
      frame: mk([[box(.05, .7, .5), -.46, .35, .42], [box(.05, .7, .5), .46, .35, .42], [box(.9, .28, .03), 0, .54, .68], [box(.36, .02, .13), 0, .77, .3], [cyl(.03, .03, .16, 6), 0, .83, .58], [box(.2, .02, .14), 0, .77, .57]]),
      monitor: mk([[box(.56, .34, .035), 0, 1.03, .58]]),
      screen: mk([[box(.5, .28, .01), 0, 1.03, .558]], T.MeshBasicMaterial),
      mug: mk([[cyl(.04, .035, .09, 8), .36, .81, .3]]),
      chair: mk([[plate(.48, .46, .12, .09), 0, .4, 0], [plate(.42, .07, .03, .36), 0, .5, -.24], [cyl(.035, .035, .3, 6), 0, .25, 0], [cyl(.05, .24, .08, 10), 0, .05, 0]]),
      body: mk([[cyl(.155, .13, .46, 12), 0, .74, .01, {s: [1.15, 1, .8]}], [ball(.155, 12, 6), 0, .96, .01, {s: [1.15, .5, .8]}], [cyl(.045, .05, .34, 7), -.19, .84, .14, {rx: 1.05}], [cyl(.045, .05, .34, 7), .19, .84, .14, {rx: 1.05}]]),
      skin: mk([[ball(.142, 14, 10), 0, 1.2, .03], [cyl(.05, .055, .1, 8), 0, 1.05, .02], [ball(.05, 7, 5), -.19, .77, .3], [ball(.05, 7, 5), .19, .77, .3]]),
      hair: mk([[new T.SphereGeometry(.158, 14, 8, 0, Math.PI * 2, 0, Math.PI * .52), 0, 1.215, .012, {rx: -.42}]])
    };
    ring = new T.InstancedMesh(fuse([[new T.RingGeometry(.54, .66, 32).rotateX(-Math.PI / 2)]]), new T.MeshBasicMaterial({color: PICK, transparent: true, opacity: .95, depthWrite: false}), n); ring.frustumCulled = false; ring.renderOrder = 1; G.add(ring);
    seats = {f: V.f, L, M, at: new Map(L.map((a, i) => [a.k, i])), tint: new Float32Array(n * 9), want: new Float32Array(n * 9), dim: new Float32Array(n), dimTo: new Float32Array(n),
      man: new Float32Array(n), manTo: new Float32Array(n), wait: new Float32Array(n), lift: new Float32Array(n), grow: new Float32Array(n), growWait: new Float32Array(n), vac: [], fresh: true, moving: true};
    L.forEach((a, i) => { const s = (a.x / F.W + .5) * .55 + (a.z / F.D + .5) * .25; seats.grow[i] = enter && !still ? 0 : 1; seats.growWait[i] = s; if (old) seats.man[i] = old.man[i] });
    colour(); if (hover && !seats.at.has(hover)) hover = null; if (still) settle();
  }

  // ---------- seat state: targets are set here and eased in the loop
  function colour() {
    if (!seats) return; const s = seats, put = (i, o, h) => { const c = c3(h); s.want[i * 9 + o] = c.r; s.want[i * 9 + o + 1] = c.g; s.want[i * 9 + o + 2] = c.b }; let changed = 0;
    s.L.forEach((a, i) => { const o = look(a.k) || {}, m = o.person ? 1 : 0; put(i, 0, o.person || P.chair); put(i, 3, o.chair || P.chair); put(i, 6, o.desk || P.oak); s.dimTo[i] = o.dim ? 1 : 0; s.vac[i] = !!o.vac; if (m !== s.manTo[i]) { s.manTo[i] = m; changed++; s.wait[i] = 0 } });
    if (changed > 12) s.L.forEach((a, i) => s.wait[i] = Math.max(0, s.growWait[i] * .9));
    if (s.fresh) { s.tint.set(s.want); s.dim.set(s.dimTo); s.fresh = false }
    s.moving = true; pulse = 2.2; if (still) settle(); wake();
  }
  function settle() { const s = seats; s.tint.set(s.want); s.dim.set(s.dimTo); s.man.set(s.manTo); s.grow.fill(1); s.wait.fill(0); s.moving = true }
  const m4 = new T.Matrix4(), q = new T.Quaternion(), UP = new T.Vector3(0, 1, 0), v1 = new T.Vector3(), v2 = new T.Vector3(), col = new T.Color(), fadeC = new T.Color();
  const back = u => { const c = 1.5, x = u - 1; return 1 + (c + 1) * x * x * x + c * x * x };
  function seatStep(dt, now) {
    const s = seats, k = still ? 1 : 1 - Math.exp(-dt * 8), n = s.L.length; let busy = scan && !still; fadeC.set(P.fade); const lit = dark() ? .3 : 0;
    for (let i = 0; i < n * 9; i++) { const d = s.want[i] - s.tint[i]; if (Math.abs(d) > .004) { s.tint[i] += d * k; busy = true } else s.tint[i] = s.want[i] }
    for (let i = 0; i < n; i++) {
      const a = s.L[i];
      let d = s.dimTo[i] - s.dim[i]; if (Math.abs(d) > .005) { s.dim[i] += d * k; busy = true } else s.dim[i] = s.dimTo[i];
      if (s.grow[i] < 1) { busy = true; if ((s.growWait[i] -= dt) <= 0) s.grow[i] = Math.min(1, s.grow[i] + dt / .42) }
      if (s.man[i] !== s.manTo[i]) { busy = true; if (s.grow[i] > .6 && (s.wait[i] -= dt) <= 0) { const g = dt / .36; s.man[i] = s.manTo[i] ? Math.min(1, s.man[i] + g) : Math.max(0, s.man[i] - g) } }
      const up = scan && !still && s.vac[i] ? Math.max(0, Math.sin(now * .006 - (a.x + a.z) * .32)) * .34 : a.k === hover ? .16 : 0; d = up - s.lift[i];
      if (Math.abs(d) > .002) { s.lift[i] += still ? d : d * (1 - Math.exp(-dt * 16)); busy = true } else s.lift[i] = up;
      q.setFromAxisAngle(UP, Math.atan2(a.dx, a.dz)); const g = s.grow[i] >= 1 ? 1 : Math.max(.001, back(s.grow[i])), man = s.man[i] >= 1 ? 1 : s.man[i] <= 0 ? 0 : Math.max(0, back(s.man[i])), y = s.lift[i];
      m4.compose(v1.set(a.x, 0, a.z), q, v2.set(g, g, g)); for (const p of ['desk', 'frame', 'monitor', 'screen']) s.M[p].setMatrixAt(i, m4);
      m4.compose(v1.set(a.x, y, a.z), q, v2.set(g, g, g)); s.M.chair.setMatrixAt(i, m4);
      const z = g * man; m4.compose(v1.set(a.x, y + (1 - man) * .5, a.z), q, v2.set(z, z, z)); for (const p of ['body', 'skin', 'hair']) s.M[p].setMatrixAt(i, m4);
      m4.compose(v1.set(a.x, 0, a.z), q, v2.set(z, z, z)); s.M.mug.setMatrixAt(i, m4);
      const D = s.dim[i] * .8, T3 = (p, r, gg, b) => s.M[p].setColorAt(i, col.setRGB(r, gg, b).lerp(fadeC, D)), H3 = (p, h) => s.M[p].setColorAt(i, col.set(h).lerp(fadeC, D)), t = s.tint, j = i * 9, h1 = hash(a.no + (a.f === 'n2' ? 400 : 0)), h2 = hash(a.no * 3 + 7);
      const v = 1 + (h1 - .5) * .22; T3('body', ...[0, 1, 2].map(e => { const w = Math.min(1, t[j + e] * v); return w + (1 - w) * lit })); T3('chair', t[j + 3], t[j + 4], t[j + 5]); T3('desk', t[j + 6], t[j + 7], t[j + 8]);
      H3('frame', P.frame); H3('monitor', P.monitor); H3('screen', s.man[i] > .5 ? [P.screen, '#ffd98a', '#d6b8ff', P.screen][h2 * 4 | 0] : P.monitor); H3('mug', P.meet[h1 * 5 | 0]); H3('skin', SKIN[h1 * 5 | 0]); H3('hair', HAIR[h2 * 4 | 0]);
    }
    for (const p in s.M) { s.M[p].instanceMatrix.needsUpdate = true; s.M[p].instanceColor.needsUpdate = true }
    R.shadowMap.needsUpdate = true; s.moving = busy;
  }
  function rings(now) {
    const s = seats, w = pulse > 0 && !still ? Math.sin(now * .007) * .1 : 0;
    s.L.forEach((a, i) => { const on = V.marks.has(a.k) || a.k === V.link, k = on ? 1 + w : a.k === hover ? .9 : 0; ring.setMatrixAt(i, m4.compose(v1.set(a.x + a.dx * .12, .035, a.z + a.dz * .12), q.identity(), v2.set(k, 1, k))) }); ring.instanceMatrix.needsUpdate = true;
  }

  // ---------- camera
  const aim = (c = cam) => { const s = Math.sin(c.ph); C.position.set(c.x + c.d * s * Math.sin(c.th), c.d * Math.cos(c.ph), c.z + c.d * s * Math.cos(c.th)); C.lookAt(c.x, 0, c.z); C.updateMatrixWorld() };
  const p3 = new T.Vector3(), scr = (x, y, z) => { p3.set(x, y, z); const d = p3.distanceTo(C.position); p3.project(C); return p3.z < 1 ? [(p3.x + 1) / 2 * W, (1 - p3.y) / 2 * H, H / 2 / Math.tan(FOV * Math.PI / 360) / d] : null };
  const near = th => th + Math.round((cam.th - th) / (Math.PI * 2)) * Math.PI * 2;
  function go(to, ms = 900) {
    const from = {...cam}, end = {...cam, ...to}; if (still || document.hidden) ms = 0; Object.assign(goal, end);
    if (!ms) { fly = null; Object.assign(cam, end) } else fly = {from, end, t: 0, ms, hop: Math.min(.22, Math.hypot(end.x - from.x, end.z - from.z) / 140)}; wake();
  }
  function fitCam() { // smallest distance at which the whole floor is inside the frame
    const F = FLOORS[V.f], tall = W / H < .95, th = V.plan ? (tall ? Math.PI / 2 : 0) : (tall ? Math.PI / 2 - .25 : -.42), ph = V.plan ? .001 : tall ? .62 : .8, c = {th, ph, d: 60, x: 0, z: 0};
    const span = () => { aim(c); let a = 9, b = -9, l = 9, r = -9; for (const x of [-1, 1]) for (const z of [-1, 1]) for (const y of [-.5, 1.2]) { p3.set(x * (F.W / 2 + .8), y, z * (F.D / 2 + .8)).project(C); a = Math.min(a, p3.y); b = Math.max(b, p3.y); l = Math.min(l, p3.x); r = Math.max(r, p3.x) } return [a, b, l, r] };
    const padY = Math.min(.3, 66 / H), lim = 1 - 14 / W * 2;
    for (let i = 0; i < 14; i++) { const [a, b, l, r] = span(), k = Math.max((r - l) / 2 / lim, (b - a) / 2 / (1 - padY * 1.5)); c.d *= k; const h = Math.tan(FOV * Math.PI / 360) * c.d, my = (a + b) / 2 * h / Math.max(.35, Math.cos(ph)), mx = (l + r) / 2 * h * W / H; c.x += Math.cos(th) * mx - Math.sin(th) * my; c.z -= Math.sin(th) * mx + Math.cos(th) * my } return c;
  }
  const ray = new T.Raycaster();
  function ground(x, y, h = 0, c = cam) { aim(c); ray.setFromCamera({x: x / W * 2 - 1, y: 1 - y / H * 2}, C); const o = ray.ray.origin, d = ray.ray.direction, t = (h - o.y) / d.y; return t > 0 ? [o.x + d.x * t, o.z + d.z * t] : null }
  function at(x, y, r) { let b = null, m = r; for (const h of [.45, 1]) { const g = ground(x, y, h); if (g) for (const a of seats.L) { const e = Math.hypot(g[0] - a.x - a.dx * .15, g[1] - a.z - a.dz * .15); if (e < m) { m = e; b = a.k } } } return b }
  const clamp = () => { const F = FLOORS[V.f]; goal.x = Math.max(-F.W / 2, Math.min(F.W / 2, goal.x)); goal.z = Math.max(-F.D / 2, Math.min(F.D / 2, goal.z)) };
  const hold = () => { if (fly) { fly = null; Object.assign(goal, cam) } }, tilt = () => { goal.ph = Math.max(.1, Math.min(1.3, goal.ph)) };
  function zoomAt(k, x = W / 2, y = H / 2) { hold(); const a = ground(x, y, 0, goal); goal.d = Math.min(150, Math.max(5, goal.d * k)); const b = ground(x, y, 0, goal); if (a && b) { goal.x += a[0] - b[0]; goal.z += a[1] - b[1]; clamp() } wake() }
  function pan(dx, dy, x, y) { hold(); const a = ground(x - dx, y - dy, 0, goal), b = ground(x, y, 0, goal); if (a && b) { goal.x += a[0] - b[0]; goal.z += a[1] - b[1]; clamp() } wake() }

  // ---------- loop
  function wake() { if (!running && V.ok) { running = true; last = 0; requestAnimationFrame(loop) } }
  function loop(now) {
    const raw = last ? (now - last) / 1000 : 1 / 60, dt = Math.min(.05, raw); let more = false; last = now;
    if (raw > .045) { if (++slow === 20 && R.getPixelRatio() > 1) R.setPixelRatio(1), R.setSize(W, H, false) } else slow = Math.max(0, slow - 1); // weak graphics: draw fewer pixels
    if (fly) { fly.t += Math.min(.1, raw) * 1000; const u = Math.min(1, fly.t / fly.ms), e = u < .5 ? 4 * u * u * u : 1 - Math.pow(2 - 2 * u, 3) / 2; for (const k in fly.end) cam[k] = fly.from[k] + (fly.end[k] - fly.from[k]) * e; cam.d *= 1 + fly.hop * Math.sin(Math.PI * e); if (u >= 1) { Object.assign(cam, fly.end); fly = null } more = true }
    else { const e = still ? 1 : 1 - Math.exp(-dt * 14); for (const k in goal) { const d = goal[k] - cam[k]; if (Math.abs(d) > (k === 'd' || k === 'x' || k === 'z' ? .004 : .0004)) { cam[k] += d * e; more = true } else cam[k] = goal[k] } }
    if (seats.moving) seatStep(dt, now); if (pulse > 0) { pulse -= dt; more ||= V.marks.size > 0 }
    rings(now); draw(); if (more || seats.moving || scan && !still) requestAnimationFrame(loop); else running = false;
  }
  function fitText(t, w) { if (ctx.measureText(t).width <= w) return t; while (t.length > 1 && ctx.measureText(t + '…').width > w) t = t.slice(0, -1); return t + '…' }
  function draw() {
    aim(); R.render(S, C); const r = lab.width / W; ctx.setTransform(r, 0, 0, r, 0, 0); ctx.clearRect(0, 0, W, H); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
    const say = (t, x, y) => { ctx.lineWidth = 4; ctx.strokeStyle = P.halo; ctx.strokeText(t, x, y); ctx.fillStyle = P.ink; ctx.fillText(t, x, y) }, F = FLOORS[V.f], used = [];
    const free = (x, y, w, h) => used.every(b => Math.abs(b[0] - x) > (b[2] + w) / 2 || Math.abs(b[1] - y) > (b[3] + h) / 2);
    ctx.font = '600 13px Inter,sans-serif';
    for (const [x0, y0, x1, y1, t, , no] of F.rooms) { if (!t) continue; const a = F.m(x0, y0), b = F.m(x1, y1), p = scr((a[0] + b[0]) / 2, 1.35, (a[1] + b[1]) / 2); if (!p) continue;
      const wide = Math.max((b[0] - a[0]) * Math.abs(Math.cos(cam.th)), (b[1] - a[1]) * Math.abs(Math.sin(cam.th))) * p[2], full = no ? t + ' ' + no : t, s = [full, no || '', t].find(s => s && ctx.measureText(s).width < wide * 1.02); if (!s) continue; const w = ctx.measureText(s).width; if (free(p[0], p[1], w, 15)) { used.push([p[0], p[1], w, 15]); say(s, p[0], p[1]) } }
    const tag = [];
    for (const a of seats.L) { const mark = V.marks.has(a.k), p = scr(a.x + (mark ? 0 : a.dx * .3), mark ? 1.75 : V.plan ? .8 : 1.1, a.z + (mark ? 0 : a.dz * .3)); if (!p || p[0] < -40 || p[0] > W + 40 || p[1] < -20 || p[1] > H + 20) continue;
      if (mark) { tag.push([a, p]); continue } const w = p[2] * 1.02; if (w < 30 || a.k === hover) continue; const nm = V.names(a.k); ctx.font = (w > 62 ? '600 13px' : '600 12px') + ' Inter,sans-serif'; say(w > 46 && nm ? fitText(nm.split(' ')[0], w - 4) : '' + a.no, p[0], p[1] + (V.plan ? 0 : p[2] * .1)) }
    if (V.link && hover && hover !== V.link && SEATS[V.link].f === V.f) { const a = SEATS[V.link], b = SEATS[hover], p = scr(a.x, 1.1, a.z), o = scr(b.x, 1.1, b.z); if (p && o) { const lift = Math.min(150, Math.hypot(p[0] - o[0], p[1] - o[1]) * .4 + 24); ctx.beginPath(); ctx.moveTo(p[0], p[1]); ctx.quadraticCurveTo((p[0] + o[0]) / 2, Math.min(p[1], o[1]) - lift, o[0], o[1]); ctx.lineWidth = 7; ctx.strokeStyle = P.halo; ctx.stroke(); ctx.lineWidth = 4; ctx.strokeStyle = PICK; ctx.stroke(); ctx.beginPath(); ctx.arc(o[0], o[1], 7, 0, 7); ctx.fillStyle = PICK; ctx.fill() } }
    ctx.font = '600 13px Inter,sans-serif'; const few = tag.length <= 14;
    for (const [a, p] of tag) { const nm = V.names(a.k), s = few ? a.no + (nm ? '  ' + nm : '') : '' + a.no, w = ctx.measureText(s).width + 16, h = 24, x = Math.min(Math.max(p[0], w / 2 + 4), W - w / 2 - 4), y = p[1] - 20;
      const foot = scr(a.x, .95, a.z) || p; ctx.beginPath(); ctx.moveTo(foot[0], foot[1]); ctx.lineTo(p[0], y); ctx.lineWidth = 2.5; ctx.strokeStyle = PICK; ctx.stroke();
      ctx.beginPath(); ctx.moveTo(x - w / 2 + 9, y - h / 2); ctx.arcTo(x + w / 2, y - h / 2, x + w / 2, y + h / 2, 9); ctx.arcTo(x + w / 2, y + h / 2, x - w / 2, y + h / 2, 9); ctx.arcTo(x - w / 2, y + h / 2, x - w / 2, y - h / 2, 9); ctx.arcTo(x - w / 2, y - h / 2, x + w / 2, y - h / 2, 9); ctx.fillStyle = PICK; ctx.fill(); ctx.fillStyle = '#1d1430'; ctx.fillText(s, x, y + 1) }
  }

  // ---------- pointer and keyboard
  function setHover(k, x, y) { if (k !== hover) { hover = k; $('stage').style.cursor = k ? 'pointer' : ''; seats.moving = true; wake() } V.onHover(k, x, y) }
  function pointers() {
    const el = $('stage'), pt = new Map(); let moved = 0, btn = 0; const pos = e => { const r = el.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top] };
    el.addEventListener('contextmenu', e => e.preventDefault());
    el.addEventListener('pointerdown', e => { hold(); try { el.setPointerCapture(e.pointerId) } catch (_) {} if (!pt.size) { moved = 0; btn = e.button } else moved = 99; pt.set(e.pointerId, pos(e)) });
    el.addEventListener('pointermove', e => {
      const p = pos(e), o = pt.get(e.pointerId); if (!o) { if (e.pointerType === 'mouse') setHover(at(p[0], p[1], .75), p[0], p[1]); return }
      const dx = p[0] - o[0], dy = p[1] - o[1]; moved += Math.abs(dx) + Math.abs(dy); if (moved < 6) return pt.set(e.pointerId, p), 0; if (hover) setHover(null); el.classList.add('drag');
      if (pt.size === 2) { const b = [...pt].find(([i]) => i !== e.pointerId)[1], d0 = Math.hypot(o[0] - b[0], o[1] - b[1]), d1 = Math.hypot(p[0] - b[0], p[1] - b[1]), mx = (p[0] + b[0]) / 2, my = (p[1] + b[1]) / 2; pan(dx / 2, dy / 2, mx, my); if (d1 > 8) zoomAt(d0 / d1, mx, my) }
      else if (V.plan || btn === 2 || btn === 1 || e.shiftKey) pan(dx, dy, p[0], p[1]); else { goal.th -= dx * .006; goal.ph -= dy * .005; tilt() }
      pt.set(e.pointerId, p); wake() });
    const up = e => { if (!pt.delete(e.pointerId)) return; if (!pt.size) el.classList.remove('drag'); if (e.type === 'pointerup' && moved < 6 && btn === 0) { const p = pos(e); aim(); const px = scr(cam.x, 0, cam.z); V.onPick(at(p[0], p[1], e.pointerType === 'mouse' ? .8 : Math.max(.8, 18 / (px ? px[2] : 20))), e.shiftKey || e.ctrlKey || e.metaKey) } };
    el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up); el.addEventListener('pointerleave', () => setHover(null));
    el.addEventListener('dblclick', e => { const p = pos(e), k = at(p[0], p[1], .9), g = ground(p[0], p[1]); if (k) V.focus([k]); else if (g) { const F = FLOORS[V.f]; go({x: Math.max(-F.W / 2, Math.min(F.W / 2, g[0])), z: Math.max(-F.D / 2, Math.min(F.D / 2, g[1])), d: Math.max(12, cam.d * .55)}) } });
    el.addEventListener('wheel', e => { e.preventDefault(); const p = pos(e); if (hover) setHover(null); zoomAt(Math.exp(Math.max(-60, Math.min(60, e.deltaY)) * .0045), p[0], p[1]) }, {passive: false});
    el.addEventListener('keydown', e => { const A = {ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1]}[e.key]; if (A) { e.preventDefault(); if (V.plan || e.shiftKey) pan(-A[0] * 50, -A[1] * 50, W / 2, H / 2); else { hold(); goal.th += A[0] * .2; goal.ph += A[1] * .12; tilt(); wake() } } else if (e.key === '+' || e.key === '=') zoomAt(.8); else if (e.key === '-') zoomAt(1.25); else if (e.key === '0') V.fit() });
  }

  V.init = () => {
    lab = $('lab'); ctx = lab.getContext('2d'); R = new T.WebGLRenderer({canvas: $('gl'), antialias: true, alpha: true}); R.setClearColor(0, 0); R.setPixelRatio(Math.min(2, devicePixelRatio || 1)); R.shadowMap.enabled = true; R.shadowMap.type = T.PCFSoftShadowMap; R.shadowMap.autoUpdate = false;
    S = new T.Scene(); C = new T.PerspectiveCamera(FOV, 1, .5, 500); hemi = new T.HemisphereLight(0xffffff, 0xe6d3ff, .7); sun = new T.DirectionalLight(0xffffff, .44); fill = new T.DirectionalLight('#6fe3ff', .1); fill.position.set(30, 14, -20);
    sun.position.set(-20, 36, 18); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); Object.assign(sun.shadow.camera, {left: -34, right: 34, top: 28, bottom: -28, near: 5, far: 110}); sun.shadow.radius = 3; sun.shadow.normalBias = .03; S.add(hemi, sun, fill);
    let first = true; const size = () => { const r = $('stage').getBoundingClientRect(); if (!r.width || !r.height) return; const flip = (W / H < .95) !== (r.width / r.height < .95), snug = Math.abs(goal.d - fitCam().d) < .5; W = r.width; H = r.height; const k = Math.min(2, devicePixelRatio || 1); R.setSize(W, H, false); lab.width = W * k; lab.height = H * k; C.aspect = W / H; C.updateProjectionMatrix(); if (first || flip || snug) { first = false; fly = null; Object.assign(cam, fitCam()); Object.assign(goal, cam) } if (V.ok && seats) { if (R.shadowMap) R.shadowMap.needsUpdate = true; aim(); wake() } };
    size(); build(true); pointers(); V.ok = true; const ro = new ResizeObserver(size); ro.observe($('stage')); if (document.fonts) document.fonts.ready.then(wake); intro(); wake();
  };
  const intro = () => { const c = fitCam(); if (still || document.hidden) { fly = null; Object.assign(cam, c); Object.assign(goal, c); return } Object.assign(cam, c, V.plan ? {d: c.d * 1.12} : {th: c.th - .55, ph: Math.min(1.2, c.ph + .22), d: c.d * 1.18}); go(c, 1300) };
  V.floor = f => { V.f = f; hover = null; V.onHover(null); build(true); intro() };
  V.mode = p => { V.plan = p; const c = fitCam(); c.th = near(c.th); go(c) };
  V.paint = fn => { look = fn; colour() }; V.redraw = wake; V.theme = () => { build(false); wake() }; V.scan = b => { scan = b; seats && (seats.moving = true); wake() };
  V.project = (x, y, z) => { aim(); return scr(x, y, z) };
  V.fit = () => { const c = fitCam(); c.th = near(c.th); go(c) }; V.zoom = k => go({...goal, d: Math.min(150, Math.max(5, goal.d * k))}, 320); V.turn = () => go({...goal, th: goal.th + Math.PI / 2}, 800);
  V.focus = ks => { const L = ks.map(k => SEATS[k]).filter(a => a && a.f === V.f); if (!L.length) return; const x = L.map(a => a.x), z = L.map(a => a.z), r = Math.max(Math.max(...x) - Math.min(...x), Math.max(...z) - Math.min(...z)), f = fitCam(); go({x: (Math.max(...x) + Math.min(...x)) / 2, z: (Math.max(...z) + Math.min(...z)) / 2, d: Math.min(f.d, Math.max(15, r * 2.4 + 9) / Math.min(1, W / H)), ...(V.plan ? {} : {ph: Math.min(goal.ph, .85)})}, 1000) };
  return V;
})();
