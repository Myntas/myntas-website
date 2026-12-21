// /join landing: the tokenization story on a loop, with no scrolling. The glass token spins and becomes the palazzo,
// the palazzo is split into 55 small tokens, they come back together as the palazzo, and it folds back into the token.
// Same token, glass, lights, skyline and palazzo as the home 3D stage (scene.js); the palazzo code is a copy of the
// one there (keep both in step). mountStage(canvas) returns { pause, resume } so the page can stop it while the
// form or the video is open.
import * as THREE from 'three';
import { SVGLoader } from '/assets/vendor/three/addons/SVGLoader.js';
import { RoomEnvironment } from '/assets/vendor/three/addons/RoomEnvironment.js';
import { mergeGeometries } from '/assets/vendor/three/addons/BufferGeometryUtils.js';

const wait = ms => new Promise(r => setTimeout(r, ms));
const timeout = (p, ms, fallback) => Promise.race([p, wait(ms).then(() => fallback)]);

// area(): the free band of the screen, in canvas pixels ({ top, bottom }), where the story should sit
export async function mountStage(canvas, area) {
  let renderer = null;
  for (let i = 0; i < 3 && !renderer; i++) {
    try { renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true }); } catch (e) { await wait(700); }
  }
  if (!renderer) throw new Error('no WebGL');
  const [skyImg, svgText] = await Promise.all([
    (async () => { const img = new Image(); img.src = '/assets/img/skyline.jpg'; try { await timeout(img.decode(), 6000); } catch (e) { /* no skyline */ } return img; })(),
    timeout(fetch('/assets/img/logo.svg').then(r => r.text()), 6000, null)
  ]);
  if (!svgText) throw new Error('no logo');

  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.setClearColor(0xf7f1e5, 1);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xf7f1e5);
  const envMap = () => new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = envMap();
  const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 100);
  camera.position.set(0, 0, 8);

  // skyline backdrop, as on the home: opaque, so the glass has something to show through
  const skyTex = new THREE.Texture(skyImg);
  skyTex.colorSpace = THREE.SRGBColorSpace; skyTex.needsUpdate = true;
  const sky = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: skyTex, toneMapped: false }));
  const SKY_Z = -3;
  sky.position.z = SKY_Z; scene.add(sky);

  const key = new THREE.DirectionalLight(0xfff0d2, 2.8); key.position.set(3, 4, 5); scene.add(key);
  const fill = new THREE.DirectionalLight(0xffe6b8, 1.0); fill.position.set(-2, 0.5, 8); scene.add(fill);
  scene.add(new THREE.HemisphereLight(0xfff8ec, 0x6b5434, 0.6));
  const rim = new THREE.DirectionalLight(0xffffff, 0.8); rim.position.set(-5, 3, -4); scene.add(rim);

  // the token: the logo mark extruded, in frosted gold glass
  const shapes = [];
  for (const p of new SVGLoader().parse(svgText).paths) shapes.push(...SVGLoader.createShapes(p));
  const box2 = new THREE.Box2();
  shapes.forEach(sh => sh.getPoints().forEach(pt => box2.expandByPoint(pt)));
  const cx = (box2.min.x + box2.max.x) / 2, cy = (box2.min.y + box2.max.y) / 2, s = (2 * 0.9) / (box2.max.x - box2.min.x);
  function tokenGeo(hi) {
    const depth = 0.16 / s;
    const opts = hi
      ? { depth, curveSegments: 16, bevelEnabled: true, bevelThickness: 0.02 / s, bevelSize: 0.008 / s, bevelSegments: 4 }
      : { depth, curveSegments: 4, bevelEnabled: true, bevelThickness: 0.02 / s, bevelSize: 0.008 / s, bevelSegments: 1 };
    const g = mergeGeometries(shapes.map(sh => new THREE.ExtrudeGeometry(sh, opts)), false);
    g.deleteAttribute('uv'); g.translate(-cx, -cy, -depth / 2); g.scale(s, s, s); g.rotateX(Math.PI); g.computeVertexNormals();
    return g;
  }
  const glass = new THREE.MeshPhysicalMaterial({ color: 0xfffaf0, metalness: 0, roughness: 0.24, transmission: 1, thickness: 0.9, ior: 1.5,
    attenuationColor: 0xc9a053, attenuationDistance: 1.6, specularIntensity: 0.8, envMapIntensity: 1.3 });
  const coin = new THREE.Mesh(tokenGeo(true), glass);

  // the palazzo (copy of scene.js): 5 floors x 11 modules = 55 pieces
  const N = 55;
  const mat = (color, roughness, metalness, toneMapped = true) => new THREE.MeshStandardMaterial({ color, roughness, metalness, toneMapped });
  const mStone = mat(0xbcb29d, 0.85, 0.02, false), mBand = mat(0xac9f85, 0.85, 0.02, false);
  const mDark = mat(0x4a3820, 0.45, 0.02), mGold = mat(0xb79144, 0.45, 0.3), mBalcony = mat(0x725920, 0.6, 0.2);
  const pieces = [];
  {
    const PIER = 0.13, BAY = 0.27, FL = 0.36, D = 0.42, FW = 6 * PIER + 5 * BAY, FH = 5 * FL, BS = 0.85;
    const box = (w, h, d, m, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(x, y, z); return o; };
    const wall = (w, hole) => {
      const sh = new THREE.Shape();
      sh.moveTo(-w / 2, -FL / 2); sh.lineTo(w / 2, -FL / 2); sh.lineTo(w / 2, FL / 2); sh.lineTo(-w / 2, FL / 2); sh.lineTo(-w / 2, -FL / 2);
      sh.holes.push(hole);
      const g = new THREE.ExtrudeGeometry(sh, { depth: D, bevelEnabled: false, curveSegments: 14 });
      g.translate(0, 0, -D / 2);
      return new THREE.Mesh(g, mStone);
    };
    for (let r = 0; r < 5; r++) {
      let x = -FW / 2;
      for (let c = 0; c < 11; c++) {
        const pier = c % 2 === 0, w = pier ? PIER : BAY, g = new THREE.Group();
        if (pier) g.add(box(w, FL, D, mStone));
        else if (r === 0) {
          const ar = 0.08, yb = -FL / 2 + 0.05, yt = yb + 0.17, hole = new THREE.Path();
          hole.moveTo(-ar, yb); hole.lineTo(ar, yb); hole.lineTo(ar, yt); hole.absarc(0, yt, ar, 0, Math.PI, false); hole.lineTo(-ar, yb);
          g.add(wall(w, hole), box(0.16, 0.25, 0.02, mDark, 0, yb + 0.125, D / 2 - 0.07), box(0.03, 0.035, 0.02, mGold, 0, yt + ar + 0.012, D / 2 + 0.008));
        } else {
          const ww = 0.14, wh = 0.2, wy = 0.015, hole = new THREE.Path();
          hole.moveTo(-ww / 2, wy - wh / 2); hole.lineTo(ww / 2, wy - wh / 2); hole.lineTo(ww / 2, wy + wh / 2); hole.lineTo(-ww / 2, wy + wh / 2); hole.lineTo(-ww / 2, wy - wh / 2);
          g.add(wall(w, hole), box(ww, wh, 0.02, mDark, 0, wy, D / 2 - 0.06), box(0.17, 0.016, 0.02, mBand, 0, wy + wh / 2 + 0.008, D / 2 + 0.01));
          for (const sx of [-1, 1]) g.add(box(0.042, wh, 0.018, mGold, sx * (ww / 2 + 0.025), wy, D / 2 + 0.009));
          g.add(r === 1 ? box(0.21, 0.022, 0.09, mBalcony, 0, wy - wh / 2 - 0.011, D / 2 + 0.045) : box(0.17, 0.018, 0.03, mBand, 0, wy - wh / 2 - 0.009, D / 2 + 0.015));
        }
        g.add(r === 0 ? box(w, 0.05, D + 0.03, mBand, 0, -FL / 2 + 0.025) : box(w, 0.022, D + 0.025, mBand, 0, -FL / 2 + 0.011));
        if (r === 4) { const ext = c === 0 || c === 10 ? 0.05 : 0; g.add(box(w + ext, 0.1, D + 0.1, mGold, c === 0 ? -ext / 2 : ext / 2, FL / 2 + 0.05)); }
        g.visible = false;
        pieces.push({ g, row: r, col: c, home: new THREE.Vector3(x + w / 2, -FH / 2 + r * FL + FL / 2 - 0.05, 0).multiplyScalar(BS), scale: BS });
        x += w;
      }
    }
  }
  const tokens = new THREE.InstancedMesh(tokenGeo(false), glass, N);
  tokens.frustumCulled = false;
  const GOLD_ANGLE = Math.PI * (3 - Math.sqrt(5)), spread = [];
  for (let i = 0; i < N; i++) { const r = 0.25 * Math.sqrt(i + 0.6), a = i * GOLD_ANGLE; spread.push(new THREE.Vector3(Math.cos(a) * r, Math.sin(a) * r, Math.sin(i * 1.7) * 0.25)); }
  const stage = new THREE.Group();
  stage.add(coin, tokens, ...pieces.map(p => p.g));
  scene.add(stage);

  // fit: the story (about 2.3 units wide, 2.1 high) fills the free band between the logo and the buttons, on any screen
  let W = 0, H = 0, narrow = false;
  function resize() {
    W = canvas.clientWidth; H = canvas.clientHeight;
    if (!W || !H) return;
    renderer.setSize(W, H, false);
    camera.aspect = W / H; camera.updateProjectionMatrix();
    const halfH = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.position.z, halfW = halfH * camera.aspect;
    narrow = W < 700;
    const a = (area && area()) || { top: H * 0.1, bottom: H * 0.6 }, px = (2 * halfH) / H; // world units per pixel
    const fit = Math.min((2 * halfW * 0.84) / 2.3, ((a.bottom - a.top) * px * 0.92) / 2.1);
    stage.scale.setScalar(Math.max(fit, 0.05));
    stage.position.y = halfH - ((a.top + a.bottom) / 2) * px; // centred in the free band
    const visH = 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * (camera.position.z - SKY_Z), visW = visH * camera.aspect;
    let w = visW * 1.04, h = w / (16 / 9);
    if (h < visH * 1.12) { h = visH * 1.12; w = h * (16 / 9); }
    sky.scale.set(w, h, 1); sky.position.y = -visH / 2 + h / 2;
  }
  resize();
  const ro = new ResizeObserver(resize); ro.observe(canvas);
  document.fonts?.ready.then(resize); // the buttons' height changes once the font is in

  // the loop, in seconds: the token becomes the property, the property is split into tokens (the tokenization),
  // the tokens come back together as the property, and the property folds back into the token
  const L = 19.5;
  const clamp01 = v => Math.min(1, Math.max(0, v));
  const ease = x => { x = clamp01(x); return x * x * (3 - 2 * x); };
  const ramp = (t, a, b) => ease((t - a) / (b - a));
  const m4 = new THREE.Matrix4(), q4 = new THREE.Quaternion(), e4 = new THREE.Euler(), sc4 = new THREE.Vector3(), tmp = new THREE.Vector3();
  const ZERO = new THREE.Matrix4().makeScale(0, 0, 0), ORIGIN = new THREE.Vector3();
  const SP = 0.55; // the cloud of 55 tokens stays inside the same band as the token and the palazzo
  const t0 = performance.now();
  let running = true, raf = 0, lost = false, first = true;

  function draw(now) {
    const time = (now - t0) / 1000, t = time % L;
    const form = ramp(t, 3.4, 6.2);       // token -> property
    const frac = ramp(t, 8.0, 10.2);      // property -> 55 tokens
    const regroup = ramp(t, 11.8, 14.0);  // tokens -> property
    const collapse = ramp(t, 15.6, 17.8); // property -> token
    const cs = t < 11 ? 1 - ramp(t, 3.3, 4.8) : ramp(t, 16.6, 18.0);
    coin.visible = cs > 0.002;
    coin.scale.setScalar(Math.max(cs, 0.0001));
    coin.position.set(0, Math.sin(time * 0.7) * 0.04, 0);
    coin.rotation.set(0.14 + Math.sin(time * 0.4) * 0.05, time * 1.5, 0); // always spinning
    const building = t < 8 ? form : t < 15.6 ? 1 : 1 - collapse;
    stage.rotation.y = Math.sin(time * 0.3) * 0.3 * building;
    let anyToken = false;
    for (let i = 0; i < N; i++) {
      const pc = pieces[i], spot = tmp.copy(spread[i]).multiplyScalar(SP);
      let k = 0, ts = 0;
      const pos = pc.g.position;
      if (t < 7.5) { // the property grows out of the token, floor by floor
        k = ease(form * 1.9 - pc.row * 0.15); pos.lerpVectors(ORIGIN, pc.home, k);
      } else if (t < 11) { // each piece becomes a token and drifts out, the top first
        const u = ease(frac * 1.7 - (4 - pc.row) * 0.12 - (pc.col / 10) * 0.08);
        k = 1 - u; pos.copy(pc.home); ts = 0.125 * u; spot.lerpVectors(pc.home, spot, u);
      } else if (t < 15) { // the tokens fly back to their place and turn into the property again
        const u = ease(regroup * 1.9 - pc.row * 0.15);
        k = u; pos.copy(pc.home); ts = 0.125 * (1 - u); spot.lerp(pc.home, u);
      } else { // the property folds back into the token
        const u = ease(collapse * 1.6 - ((4 - pc.row) * 11 + pc.col) / N * 0.6);
        k = 1 - u; pos.lerpVectors(pc.home, ORIGIN, u);
      }
      pc.g.visible = k > 0.002;
      if (pc.g.visible) { pc.g.rotation.set(0, (1 - k) * 1.2, 0); pc.g.scale.setScalar(pc.scale * k); }
      if (ts < 0.002) { tokens.setMatrixAt(i, ZERO); continue; }
      anyToken = true;
      e4.set(0.2, time * 1.3 + i * 0.61, 0); q4.setFromEuler(e4); sc4.setScalar(ts);
      m4.compose(spot, q4, sc4); tokens.setMatrixAt(i, m4);
    }
    tokens.visible = anyToken;
    tokens.instanceMatrix.needsUpdate = true;
    renderer.render(scene, camera);
    if (first) { first = false; canvas.classList.add('ready'); }
  }
  function frame(now) {
    if (!running) return;
    if (!lost) { try { draw(now); } catch (e) { console.error(e); } }
    raf = requestAnimationFrame(frame);
  }
  canvas.addEventListener('webglcontextlost', () => { lost = true; });
  canvas.addEventListener('webglcontextrestored', () => { scene.environment = envMap(); skyTex.needsUpdate = true; lost = false; });
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) draw(t0); // reduced motion: one still frame of the token
  else raf = requestAnimationFrame(frame);
  return {
    pause() { running = false; cancelAnimationFrame(raf); },
    resume() { if (running || matchMedia('(prefers-reduced-motion: reduce)').matches) return; running = true; raf = requestAnimationFrame(frame); }
  };
}
