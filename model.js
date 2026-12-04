// Procedural 3D Null (official base look: black body/head, cream tee, navy jeans, cream sneakers)
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

export const SUN = { dir: new THREE.Vector3(-0.45, 0.62, 0.64).normalize() };
const celV = `varying vec3 vN; varying vec3 vW; varying vec2 vUv;
#include <common>
#include <skinning_pars_vertex>
void main(){ vUv = uv; vec3 objectNormal = normal; vec3 transformed = position;
  vN = normalize(mat3(modelMatrix) * objectNormal); vec4 w = modelMatrix * vec4(transformed,1.); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;
const celF = `uniform vec3 base; uniform vec3 shade; uniform vec3 rim; uniform vec3 sun; uniform float rimK; uniform sampler2D map; uniform float useMap; uniform float opacity;
varying vec3 vN; varying vec3 vW; varying vec2 vUv;
void main(){ vec3 n = normalize(vN); if(!gl_FrontFacing) n = -n; float d = dot(n, sun);
  float l = smoothstep(-0.05, 0.12, d);
  vec3 c = mix(shade, base, l);
  vec3 V = normalize(cameraPosition - vW); float r = pow(1. - max(dot(n, V), 0.), 3.);
  c += rim * r * rimK;
  float a = opacity;
  if (useMap > 0.5) { vec4 t = texture2D(map, vUv); if (t.a < 0.45) discard; c = t.rgb; a = 1.; }
  gl_FragColor = vec4(c, a);
  #include <colorspace_fragment>
}`;
const toLin = (hex) => new THREE.Color(hex); // Color() converts sRGB hex to linear working space
function cel(baseHex, shadeHex, rimHex = 0x000000, rimK = 0) {
  return new THREE.ShaderMaterial({ vertexShader: celV, fragmentShader: celF, toneMapped: false,
    uniforms: { base: { value: toLin(baseHex) }, shade: { value: toLin(shadeHex) }, rim: { value: toLin(rimHex) }, rimK: { value: rimK }, sun: { value: SUN.dir }, map: { value: null }, useMap: { value: 0 }, opacity: { value: 1 } } });
}
const outlineMat = new THREE.ShaderMaterial({ side: THREE.BackSide, toneMapped: false,
  uniforms: { thick: { value: 0.0085 } },
  vertexShader: `uniform float thick; void main(){ vec3 p = position + normalize(normal) * thick; gl_Position = projectionMatrix * modelViewMatrix * vec4(p,1.); }`,
  fragmentShader: `void main(){ gl_FragColor = vec4(0.0,0.0,0.0,1.); }` });

export const MATS = {
  black: cel(0x0b0b0e, 0x020203, 0x2a2d38, 0.55),
  tee: cel(0xeed3b6, 0xbfa38c),
  teeIn: cel(0xb79b84, 0x8e7564),
  jeans: cel(0x36435f, 0x222840, 0x4f5f88, 0.35),
  shoe: cel(0xe6cdb4, 0xb39a85),
  sole: cel(0x2a3150, 0x1a1f36),
  lace: cel(0x9c8672, 0x7a6655),
};

function part(parent, geo, mat, x = 0, y = 0, z = 0, outline = true) {
  const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; parent.add(m);
  if (outline) { const o = new THREE.Mesh(geo, outlineMat); m.add(o); }
  return m;
}
const joint = (parent, x, y, z) => { const g = new THREE.Group(); g.position.set(x, y, z); parent.add(g); return g; };

// tapered cylinder along -y from the joint (length L)
function limbGeo(r0, r1, L, seg = 20) { const g = new THREE.CylinderGeometry(r0, r1, L, seg, 4); g.translate(0, -L / 2, 0); return g; }
function capsGeo(r, L, seg = 16) { const g = new THREE.CapsuleGeometry(r, L, 6, seg); g.translate(0, -L / 2, 0); return g; }

let eyeTex = null;
function eyeTexture() {
  if (eyeTex) return eyeTex;
  const cv = document.createElement('canvas'); cv.width = 512; cv.height = 256; const g = cv.getContext('2d');
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  const im = new Image(); im.onload = () => {
    // map: u 0..1 <- x [-0.2, 0.2]; v 0..1 <- y [-0.22, 0.0] (relative to cranium centre)
    const ex = 0.078, ey = -0.104, ew = 0.132, eh = 0.124; // eye centre (right side of face = +x) & size, metres
    const U = (x) => (x + 0.2) / 0.4 * 512, Vv = (y) => (1 - (y + 0.22) / 0.22) * 256;
    const w = ew / 0.4 * 512, h = eh / 0.22 * 256;
    // character's right eye (viewer's left from the front, -x): original orientation
    g.drawImage(im, U(-ex) - w / 2, Vv(ey) - h / 2, w, h);
    // character's left eye (+x): mirrored
    g.save(); g.translate(U(ex), Vv(ey)); g.scale(-1, 1); g.drawImage(im, -w / 2, -h / 2, w, h); g.restore();
    t.needsUpdate = true;
  }; im.src = 'assets/eye.png';
  return (eyeTex = t);
}

function earShape(w, h, lean) {
  const s = new THREE.Shape(); s.moveTo(-w / 2, 0); s.quadraticCurveTo(-w * 0.2 + lean * 0.3, h * 0.55, lean, h); s.quadraticCurveTo(w * 0.28 + lean * 0.2, h * 0.5, w / 2, 0); s.lineTo(-w / 2, 0); return s;
}
function earGeo(w, h, lean, depth) {
  const g = new THREE.ExtrudeGeometry(earShape(w, h, lean), { depth, bevelEnabled: true, bevelThickness: depth * 0.6, bevelSize: Math.min(w, depth) * 0.35, bevelSegments: 4, curveSegments: 14 });
  g.translate(0, 0, -depth / 2); g.computeVertexNormals(); return g;
}

export function createNull() {
  const root = new THREE.Group(); root.name = 'null3d';
  const body = joint(root, 0, 0, 0); // squash pivot at feet
  const hips = joint(body, 0, 0.76, 0);
  // jeans pelvis
  const pelv = part(hips, new THREE.CylinderGeometry(0.15, 0.165, 0.16, 24, 1), MATS.jeans, 0, -0.03, 0); pelv.scale.z = 0.74;
  // spine / torso
  const spine = joint(hips, 0, 0.0, 0);
  const prof = [[0.0, 1.235], [0.07, 1.236], [0.118, 1.226], [0.146, 1.2], [0.153, 1.15], [0.152, 1.05], [0.156, 0.9], [0.166, 0.76], [0.17, 0.715], [0.164, 0.7], [0.0, 0.7]].map(([r, y]) => new THREE.Vector2(r, y - 0.76)).reverse();
  const teeG = new THREE.LatheGeometry(prof, 32); const tee = part(spine, teeG, MATS.tee, 0, 0, 0); tee.scale.z = 0.72;
  // collar ring
  const col = new THREE.Mesh(new THREE.TorusGeometry(0.052, 0.011, 8, 24), MATS.tee); col.rotation.x = Math.PI / 2; col.position.set(0, 1.233 - 0.76, 0.003); col.scale.set(1, 0.85, 1); spine.add(col);
  // neck
  const neckJ = joint(spine, 0, 1.225 - 0.76, 0);
  part(neckJ, new THREE.CylinderGeometry(0.034, 0.038, 0.1, 16), MATS.black, 0, 0.04, 0, false);
  // head
  const head = joint(neckJ, 0, 0.035, 0); head.scale.set(1.13, 1.08, 1.1);
  const HC = new THREE.Vector3(0, 0.18, 0.0); // cranium centre rel. head joint
  const cranG = new THREE.SphereGeometry(1, 48, 32);
  // shape the cranium: flatter chin, wider cheeks
  { const p = cranG.attributes.position; for (let i = 0; i < p.count; i++) { let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      if (y < 0) { const r = Math.sqrt(Math.max(1e-6, 1 - y * y)), r2 = Math.pow(Math.max(0, 1 - Math.pow(-y, 3.2)), 1 / 3.2), k = r > 1e-3 ? r2 / r : 1; x *= k; z *= k; y = -Math.pow(-y, 1.0); }
      const cheek = 1 + 0.12 * Math.exp(-((y + 0.5) ** 2) / 0.06); x *= cheek;
      const front = z > 0 ? 1 - 0.1 * z * z : 1; p.setXYZ(i, x * 0.186, y * 0.184, z * 0.168 * front); } cranG.computeVertexNormals(); }
  const cran = part(head, cranG, MATS.black, HC.x, HC.y, HC.z);
  // face decal (eyes): clone of cranium, slightly inflated, planar UVs on the front
  { const fg = cranG.clone(); const p = fg.attributes.position, uv = fg.attributes.uv, n = fg.attributes.normal;
    for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i); p.setXYZ(i, x * 1.006 + n.getX(i) * 0.0015, y * 1.006, z * 1.006 + n.getZ(i) * 0.0015); uv.setXY(i, z > 0.02 ? (x + 0.2) / 0.4 : -1, z > 0.02 ? (y + 0.22) / 0.22 : -1); }
    const fm = cel(0xffffff, 0xffffff); fm.uniforms.map.value = eyeTexture(); fm.uniforms.useMap.value = 1; fm.transparent = false;
    const face = new THREE.Mesh(fg, fm); face.position.copy(HC); head.add(face);
    eyeTexture().wrapS = eyeTexture().wrapT = THREE.ClampToEdgeWrapping; }
  // ears: thick-based pointed cones that grow out of the cranium, leaning outward
  for (const s of [-1, 1]) {
    const g = new THREE.ConeGeometry(0.105, 0.26, 32, 6); g.translate(0, 0.13, 0);
    { const p = g.attributes.position; for (let i = 0; i < p.count; i++) { const y = p.getY(i) / 0.26; const bend = s * 0.03 * y * y; p.setX(i, p.getX(i) + bend); p.setZ(i, p.getZ(i) * 0.5); } g.computeVertexNormals(); }
    const e = part(head, g, MATS.black, s * 0.092, HC.y + 0.085, -0.015);
    e.rotation.set(-0.06, 0, -s * 0.36);
  }
  // cheek spikes (fur points at the lower sides)
  for (const s of [-1, 1]) {
    const g = new THREE.ConeGeometry(0.06, 0.15, 24, 3); g.translate(0, 0.075, 0); g.scale(1, 1, 0.5); g.computeVertexNormals();
    const c = part(head, g, MATS.black, s * 0.16, HC.y - 0.085, -0.005);
    c.rotation.set(0, 0, -s * (Math.PI / 2 + 0.28));
  }
  // arms
  const arms = [];
  for (const s of [-1, 1]) {
    const sh = joint(spine, s * 0.158, 1.168 - 0.76, 0);
    const sleeve = part(sh, limbGeo(0.074, 0.084, 0.2, 20), MATS.tee, 0, 0.03, 0); sleeve.rotation.z = 0;
    const sleeveIn = new THREE.Mesh(new THREE.CircleGeometry(0.074, 20), MATS.teeIn); sleeveIn.rotation.x = Math.PI / 2; sleeveIn.position.y = -0.169; sleeve.add(sleeveIn);
    const up = part(sh, capsGeo(0.034, 0.2), MATS.black, 0, -0.02, 0, false);
    const el = joint(sh, 0, -0.245, 0);
    part(el, capsGeo(0.032, 0.19), MATS.black, 0, 0, 0, false);
    const wr = joint(el, 0, -0.205, 0);
    const handG = new THREE.SphereGeometry(1, 20, 14); handG.scale(0.046, 0.066, 0.034); handG.translate(0, -0.05, 0.004);
    part(wr, handG, MATS.black, 0, 0, 0, false);
    const th = new THREE.Mesh(capsGeo(0.012, 0.035, 8), MATS.black); th.position.set(-s * 0.0, -0.025, 0.028); th.rotation.x = -0.6; wr.add(th);
    arms.push({ sh, el, wr, s });
  }
  // legs: wide baggy jeans + sneakers
  const legs = [];
  for (const s of [-1, 1]) {
    const hp = joint(hips, s * 0.085, -0.04, 0);
    part(hp, limbGeo(0.104, 0.115, 0.32, 24), MATS.jeans, 0, 0, 0);
    const kn = joint(hp, 0, -0.31, 0);
    const shin = part(kn, limbGeo(0.114, 0.142, 0.3, 24), MATS.jeans, 0, 0.01, 0);
    // hem fold
    const hem = part(kn, new THREE.TorusGeometry(0.14, 0.013, 8, 28), MATS.jeans, 0, -0.29, 0, false); hem.rotation.x = Math.PI / 2;
    for (const [y, r] of [[-0.2, 0.133], [-0.245, 0.138]]) { const f = new THREE.Mesh(new THREE.TorusGeometry(r, 0.01, 6, 28), MATS.jeans); f.rotation.set(Math.PI / 2 + 0.08 * s, 0.05, 0); f.position.y = y; kn.add(f); }
    const an = joint(kn, 0, -0.335, 0);
    const shoe = part(an, new RoundedBoxGeometry(0.165, 0.125, 0.33, 3, 0.055), MATS.shoe, 0, -0.022, 0.055);
    const sole = part(an, new RoundedBoxGeometry(0.172, 0.032, 0.34, 2, 0.013), MATS.sole, 0, -0.08, 0.055);
    for (let k = 0; k < 3; k++) { const l = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.008, 0.012), MATS.lace); l.position.set(0, 0.026 - k * 0.006, 0.035 + k * 0.035); l.rotation.x = -0.35; an.add(l); }
    legs.push({ hp, kn, an, s });
  }
  root.traverse(o => { if (o.isMesh && o.material === outlineMat) o.castShadow = false; });

  // ---------- procedural animation with blended poses ----------
  const st = { w: { idle: 1, run: 0, rise: 0, fall: 0 }, ph: 0, t: 0, land: 0 };
  const P = () => ({ hipsY: 0, hipsRx: 0, hipsRy: 0, spineRx: 0, headRx: 0, headRz: 0, sh: [[0, 0], [0, 0]], el: [0, 0], hp: [0, 0], kn: [0, 0], an: [0, 0], breath: 0 });
  const add = (a, b, k) => { for (const key of ['hipsY', 'hipsRx', 'hipsRy', 'spineRx', 'headRx', 'headRz', 'breath']) a[key] += b[key] * k; for (let i = 0; i < 2; i++) { a.sh[i][0] += b.sh[i][0] * k; a.sh[i][1] += b.sh[i][1] * k; a.el[i] += b.el[i] * k; a.hp[i] += b.hp[i] * k; a.kn[i] += b.kn[i] * k; a.an[i] += b.an[i] * k; } };
  function poseIdle(t) { const p = P(); const b = Math.sin(t * 2.2); p.breath = b; p.hipsY = -0.004 + b * 0.002; p.spineRx = 0.02 + b * 0.012; p.headRx = -0.03 - b * 0.015; p.headRz = Math.sin(t * 0.7) * 0.025;
    for (let i = 0; i < 2; i++) { const s = i ? 1 : -1; p.sh[i] = [0.04 + b * 0.02, s * (0.13 + b * 0.015)]; p.el[i] = -0.18; p.hp[i] = 0; p.kn[i] = 0.03; p.an[i] = -0.03; } return p; }
  function poseRun(ph, k) { const p = P(); const sn = Math.sin(ph), cs = Math.cos(ph);
    p.hipsY = -0.035 + Math.abs(Math.cos(ph)) * 0.05 * k; p.hipsRy = sn * 0.16; p.spineRx = 0.2; p.headRx = -0.14; p.hipsRx = 0.04;
    for (let i = 0; i < 2; i++) { const s = i ? 1 : -1, q = i ? -1 : 1; // legs opposite
      const swing = sn * q; p.hp[i] = -swing * 0.62; p.kn[i] = 0.25 + Math.max(0, Math.sin(ph * 1 * q + 1.2 * q)) * 1.0 * q * q; p.an[i] = 0.1 + swing * 0.25;
      p.sh[i] = [swing * 0.85, s * 0.16]; p.el[i] = -0.95 - Math.max(0, -swing) * 0.35; }
    return p; }
  function poseRise() { const p = P(); p.hipsY = 0.0; p.spineRx = 0.08; p.headRx = -0.18;
    p.hp = [-0.85, 0.25]; p.kn = [1.25, 0.55]; p.an = [0.35, 0.2]; p.sh = [[-2.3, -0.35], [-2.2, 0.35]]; p.el = [-0.35, -0.35]; return p; }
  function poseFall(t) { const p = P(); const w = Math.sin(t * 9) * 0.18; p.spineRx = -0.05; p.headRx = 0.12;
    p.hp = [-0.25, 0.15]; p.kn = [0.5, 0.35]; p.an = [0.25, 0.3]; p.sh = [[-0.6 + w, -1.15], [-0.6 - w, 1.15]]; p.el = [-0.5, -0.5]; return p; }

  function update(dt, s) {
    // s: { grounded, speed, vy, runK, land (0..1 squash amount) }
    st.t += dt;
    const target = { idle: 0, run: 0, rise: 0, fall: 0 };
    if (s.grounded) { const k = Math.min(1, s.speed / 2.2); target.run = k; target.idle = 1 - k; }
    else if (s.vy > 1.5) target.rise = 1; else if (s.vy < -2) target.fall = 1; else { target.rise = 0.5; target.fall = 0.5; }
    const r = 1 - Math.exp(-dt * (s.grounded ? 14 : 9));
    let sum = 0; for (const k in st.w) { st.w[k] += (target[k] - st.w[k]) * r; sum += st.w[k]; } for (const k in st.w) st.w[k] /= sum || 1;
    if (s.grounded && s.speed > 0.2) st.ph += dt * (6.5 + s.speed * 1.15);
    const pose = P();
    add(pose, poseIdle(st.t), st.w.idle); add(pose, poseRun(st.ph, Math.min(1, s.speed / 6.6)), st.w.run); add(pose, poseRise(), st.w.rise); add(pose, poseFall(st.t), st.w.fall);
    // landing: bend knees, drop hips, arms forward
    const L = s.land || 0; pose.hipsY -= L * 0.12; pose.spineRx += L * 0.35; pose.headRx -= L * 0.2;
    for (let i = 0; i < 2; i++) { pose.hp[i] -= L * 0.6; pose.kn[i] += L * 1.15; pose.an[i] -= L * 0.55; pose.sh[i][0] -= L * 0.5; }
    // apply
    hips.position.y = 0.76 + pose.hipsY; hips.rotation.set(pose.hipsRx, pose.hipsRy, 0);
    spine.rotation.set(pose.spineRx, -pose.hipsRy * 0.6, 0);
    tee.scale.set(1 + pose.breath * 0.006, 1 + pose.breath * 0.008, 0.72 * (1 + pose.breath * 0.01));
    head.rotation.set(pose.headRx - pose.spineRx * 0.6, pose.hipsRy * 0.3, pose.headRz);
    for (let i = 0; i < 2; i++) { const a = arms[i]; a.sh.rotation.set(pose.sh[i][0], 0, pose.sh[i][1]); a.el.rotation.set(pose.el[i], 0, 0);
      const l = legs[i]; l.hp.rotation.set(pose.hp[i], 0, (i ? 1 : -1) * 0.08); l.an.rotation.z = -(i ? 1 : -1) * 0.08; l.kn.rotation.set(pose.kn[i], 0, 0); l.an.rotation.x = pose.an[i]; }
  }
  update(0.016, { grounded: true, speed: 0, vy: 0 });
  return { root, body, update, head, st };
}
