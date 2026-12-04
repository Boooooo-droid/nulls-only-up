import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const D2R = Math.PI / 180;
let MAXANISO = 4;
export function setAniso(a) { MAXANISO = a; }
const loader = new THREE.TextureLoader();
const texCache = {};
export function tex(url, srgb = true) {
  if (texCache[url]) return texCache[url];
  const t = loader.load(url); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = MAXANISO; texCache[url] = t; return t;
}
export function canvasTex(w, h, draw, srgb = true) {
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h; const g = cv.getContext('2d'); draw(g, w, h);
  const t = new THREE.CanvasTexture(cv); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = MAXANISO; return t;
}
// draw an image (loaded async) into canvas texture
function imgTex(w, h, url, draw) {
  const t = canvasTex(w, h, (g) => draw(g, null));
  const im = new Image(); im.onload = () => { const g = t.image.getContext('2d'); g.clearRect(0, 0, w, h); draw(g, im); t.needsUpdate = true; }; im.src = url; return t;
}
const std = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0, ...o });
const phys = (color, o = {}) => new THREE.MeshPhysicalMaterial({ color, roughness: 0.3, metalness: 0, ...o });

function rrectShape(w, h, r, rBR = r) {
  const s = new THREE.Shape(), x = -w / 2, y = -h / 2;
  s.moveTo(x + r, y); s.lineTo(x + w - rBR, y); s.quadraticCurveTo(x + w, y, x + w, y + rBR);
  s.lineTo(x + w, y + h - r); s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r); s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y); return s;
}
// extruded slab, front face (z+) uses map spread over w x h
function slab(shape, w, h, depth, bevel, frontMat, sideMat, backMat = sideMat) {
  const geo = new THREE.ExtrudeGeometry(shape, { depth: depth - bevel * 2, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 3, curveSegments: 18 });
  geo.translate(0, 0, -(depth - bevel * 2) / 2);
  // remap cap UVs to 0..1 over w x h
  const uv = geo.attributes.uv, pos = geo.attributes.position;
  for (let i = 0; i < uv.count; i++) { uv.setXY(i, (pos.getX(i) + w / 2) / w, (pos.getY(i) + h / 2) / h); }
  geo.computeVertexNormals();
  const g0 = geo.groups[0], half = g0.count / 2; const rest = geo.groups.slice(1).map(g => ({ start: g.start, count: g.count, materialIndex: 1 }));
  geo.clearGroups(); geo.addGroup(g0.start, half, 2); geo.addGroup(g0.start + half, half, 0); for (const g of rest) geo.addGroup(g.start, g.count, 1);
  return new THREE.Mesh(geo, [frontMat, sideMat, backMat]);
}

class Obj {
  constructor(name, label) { this.name = name; this.label = label; this.g = new THREE.Group(); this.g.name = name; this.lc = []; this.path = []; this.anim = null; }
  add(m, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, shadow = true) {
    m.position.set(x, y, z); m.rotation.set(rx, ry, rz);
    m.traverse(o => { if (o.isMesh) { o.castShadow = shadow; o.receiveShadow = true; } });
    this.g.add(m); return m;
  }
  mesh(geo, mat, x, y, z, rx, ry, rz, shadow) { return this.add(new THREE.Mesh(geo, mat), x, y, z, rx, ry, rz, shadow); }
  box(cx, cy, cz, hx, hy, hz, yaw = 0, o = {}) { this.lc.push({ t: 'box', cx, cy, cz, hx, hy, hz, yaw, ...o }); }
  cyl(cx, cz, y0, y1, r, o = {}) { this.lc.push({ t: 'cyl', cx, cz, y0, y1, r, ...o }); }
  sph(cx, cy, cz, r) { this.lc.push({ t: 'sph', cx, cy, cz, r }); }
  rail(a, b, r, tol = 0.45) { this.lc.push({ t: 'rail', a, b, r, tol }); }
  // entry / exit anchors in local coords
  anchors(entry, exit) { this.entry = entry; this.exit = exit || entry; }
  place(world, x, y, z, yaw) {
    this.pos = new THREE.Vector3(x, y, z); this.yaw = yaw;
    this.g.position.copy(this.pos); this.g.rotation.y = yaw; this.g.updateMatrixWorld(true);
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const W = (lx, ly, lz) => [x + lx * c + lz * s, y + ly, z - lx * s + lz * c];
    this.cols = [];
    for (const k of this.lc) {
      let w;
      if (k.t === 'box') { const [wx, wy, wz] = W(k.cx, k.cy, k.cz), yy = yaw + k.yaw; w = { t: 'box', x: wx, y: wy, z: wz, hx: k.hx, hy: k.hy, hz: k.hz, c: Math.cos(yy), s: Math.sin(yy) }; }
      else if (k.t === 'cyl') { const [wx, , wz] = W(k.cx, 0, k.cz); w = { t: 'cyl', x: wx, z: wz, y0: y + k.y0, y1: y + k.y1, r: k.r, spin: k.spin || 0 }; }
      else if (k.t === 'sph') { const [wx, wy, wz] = W(k.cx, k.cy, k.cz); w = { t: 'sph', x: wx, y: wy, z: wz, r: k.r }; }
      else { const A = W(...k.a), B = W(...k.b); w = { t: 'rail', ax: A[0], ay: A[1], az: A[2], bx: B[0], by: B[1], bz: B[2], r: k.r, tol: k.tol }; }
      if (k.noCam) w.noCam = true;
      w.obj = this; if (world) { world.add(w); } else { addBounds(w); } this.cols.push(w);
    }
    this.W = W;
    this.wpath = this.path.map(q => ({ p: W(q[0], q[1], q[2]), jump: !!q[3] }));
  }
}

/* ---------------- item builders (local origin: main walk surface centre, y=0 is that top) -------------- */

function wordmarkTex(bg, w = 1024, h = 512, scale = 0.62, fg = null) {
  return imgTex(w, h, 'assets/wordmark.png', (g, im) => {
    g.fillStyle = bg; g.fillRect(0, 0, w, h);
    if (im) { const ww = w * scale, hh = ww * im.height / im.width; g.drawImage(im, (w - ww) / 2, (h - hh) / 2, ww, hh); if (fg) { g.globalCompositeOperation = 'source-atop'; } }
  });
}
function pixelText(g, txt, x, y, size, color, align = 'center', font = 'Silk') { g.font = `700 ${size}px ${font}, monospace`; g.fillStyle = color; g.textAlign = align; g.textBaseline = 'middle'; g.fillText(txt, x, y); }

// 1. grey disc console (start)
function ps1() {
  const o = new Obj('ps1', 'grey console');
  const grey = std(0xc8c9cf, { roughness: 0.62 }), dark = std(0x8d8f98, { roughness: 0.6 }), darker = std(0x55575f, { roughness: .5 });
  o.mesh(new RoundedBoxGeometry(14, 3, 11, 4, 0.6), grey, 0, -1.5, 0);
  // stepped back lip
  o.mesh(new RoundedBoxGeometry(14.2, 0.8, 11.2, 3, 0.35), dark, 0, -2.6, 0);
  // disc lid
  o.mesh(new THREE.CylinderGeometry(4.4, 4.5, 0.12, 64), std(0xbcbdc4, { roughness: .45 }), -1.6, 0.0, -0.4, 0, 0, 0, false);
  o.mesh(new THREE.TorusGeometry(4.45, 0.08, 8, 64), dark, -1.6, 0.02, -0.4, Math.PI / 2, 0, 0, false);
  o.mesh(new THREE.CylinderGeometry(0.9, 0.9, 0.1, 32), std(0xaeb0b8), -1.6, 0.05, -0.4, 0, 0, 0, false);
  // buttons right side (low so you can walk over them)
  const btn = std(0x9a9ca5, { roughness: .4 });
  o.mesh(new THREE.CylinderGeometry(0.75, 0.75, 0.22, 32), btn, 4.6, 0.05, -2.8, 0, 0, 0, false);
  o.mesh(new THREE.CylinderGeometry(0.55, 0.55, 0.18, 32), btn, 4.6, 0.04, 0.2, 0, 0, 0, false);
  o.mesh(new THREE.CylinderGeometry(0.75, 0.75, 0.22, 32), btn, 4.6, 0.05, 2.8, 0, 0, 0, false);
  o.mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.05, 12), std(0x33dd55, { emissive: 0x22ff55, emissiveIntensity: 2 }), 5.9, 0.02, 1.6, 0, 0, 0, false);
  // front ports
  for (const x of [-4, 4]) { o.mesh(new RoundedBoxGeometry(3, 0.9, 0.3, 2, 0.12), darker, x, -1.6, 5.55); o.mesh(new RoundedBoxGeometry(2.4, 0.35, 0.3, 2, 0.1), darker, x, -0.6, 5.55); }
  // wordmark decal
  const wm = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 0.8), new THREE.MeshStandardMaterial({ map: tex('assets/wordmark.png'), transparent: true, color: 0x5a5c66, roughness: .6, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
  o.add(wm, 4.0, 0.011, 4.3, -Math.PI / 2, 0, 0, false);
  o.box(0, -1.5, 0, 7, 1.5, 5.5);
  o.anchors({ x: 0, y: 0, z: 0, r: 5 });
  return o;
}

// 2. CD jewel case with insert art
function cdCase() {
  const o = new Obj('cdcase', 'CD case');
  const clear = phys(0xffffff, { roughness: 0.08, transparent: true, opacity: 0.55, ior: 1.4 });
  const art = tex('assets/banner.jpg'); const insertM = std(0xffffff, { map: art, roughness: .4 });
  // banner is 3:1, crop centre square
  art.repeat.set(1 / 3, 1); art.offset.set(1 / 3, 0);
  o.mesh(new RoundedBoxGeometry(6, 0.18, 5.4, 2, 0.06), std(0x1b1b20, { roughness: .4 }), 0, -0.55, 0);
  const ins = new THREE.Mesh(new THREE.PlaneGeometry(5.4, 5.0), insertM); o.add(ins, 0.15, -0.3, 0, -Math.PI / 2, 0, 0, false);
  o.mesh(new RoundedBoxGeometry(6.1, 0.5, 5.5, 2, 0.08), clear, 0, -0.25, 0, 0, 0, 0, false);
  o.mesh(new THREE.BoxGeometry(0.35, 0.52, 5.5), std(0x23232a), -2.9, -0.25, 0);
  o.box(0, -0.3, 0, 3.05, 0.3, 2.75);
  o.anchors({ x: 0, y: 0, z: 0, r: 2.7 });
  return o;
}

// 3. grey controller lying flat
function controller() {
  const o = new Obj('controller', 'controller');
  const grey = std(0xb9bac2, { roughness: .55 }), dg = std(0x7b7d86, { roughness: .5 }), btn = std(0x9a9ca6, { roughness: .35 });
  o.mesh(new RoundedBoxGeometry(7.4, 1.4, 3.4, 4, 0.55), grey, 0, -0.7, 0);
  for (const sx of [-1, 1]) {
    const grip = new THREE.Mesh(new THREE.CapsuleGeometry(1.15, 2.6, 8, 20), grey);
    o.add(grip, sx * 2.9, -0.85, 2.1, Math.PI / 2 - 0.0, 0, sx * -0.42); grip.scale.set(1, 1, 0.6);
    o.box(sx * 2.9, -0.85, 2.1, 0.95, 0.7, 2.3, sx * 0.42);
  }
  // dpad
  o.mesh(new RoundedBoxGeometry(1.8, 0.25, 0.55, 2, .1), dg, -2.6, 0.05, -0.1, 0, 0, 0, false);
  o.mesh(new RoundedBoxGeometry(0.55, 0.25, 1.8, 2, .1), dg, -2.6, 0.05, -0.1, 0, 0, 0, false);
  // face buttons
  for (const [x, z] of [[2.6, -0.85], [2.6, 0.65], [1.85, -0.1], [3.35, -0.1]]) o.mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.25, 24), btn, x, 0.05, z, 0, 0, 0, false);
  // sticks
  for (const x of [-1.2, 1.2]) { o.mesh(new THREE.CylinderGeometry(0.62, 0.7, 0.35, 24), std(0x3a3b42, { roughness: .8 }), x, 0.12, 1.3, 0, 0, 0, false); }
  // shoulder buttons
  for (const sx of [-1, 1]) o.mesh(new RoundedBoxGeometry(1.6, 0.7, 0.6, 2, .2), dg, sx * 2.6, -0.7, -1.85);
  // label
  const lab = canvasTex(512, 128, (g, w, h) => { pixelText(g, 'NULLS', w / 2, h / 2 + 4, 70, '#5b5d66', 'center', 'Geist'); });
  o.add(new THREE.Mesh(new THREE.PlaneGeometry(1.8, 0.45), new THREE.MeshStandardMaterial({ map: lab, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 })), 0, 0.012, -0.9, -Math.PI / 2, 0, 0, false);
  // cable hanging from front (decor going down to clouds)
  const pts = [new THREE.Vector3(0, -0.6, -1.7), new THREE.Vector3(0, -1.5, -3.2), new THREE.Vector3(0.6, -3.6, -3.6), new THREE.Vector3(0.2, -6, -3.4)];
  o.mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 32, 0.16, 8), std(0x2a2b30, { roughness: .7 }), 0, 0, 0);
  o.box(0, -0.7, 0, 3.7, 0.7, 1.7);
  o.anchors({ x: 0, y: 0, z: 0, r: 2.2 });
  return o;
}

// 4. white N mug
function mug() {
  const o = new Obj('mug', 'N mug');
  const white = phys(0xf3f1ea, { roughness: .25, clearcoat: .6, clearcoatRoughness: .2 });
  const nTex = canvasTex(1024, 256, (g, w, h) => { g.fillStyle = '#f3f1ea'; g.fillRect(0, 0, w, h); g.fillStyle = '#151518'; g.font = '700 170px Geist, Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('N', w * 0.25, h / 2 + 6); g.fillText('N', w * 0.75, h / 2 + 6); });
  const side = new THREE.Mesh(new THREE.CylinderGeometry(2.4, 2.3, 5, 64, 1, true), phys(0xffffff, { map: nTex, roughness: .25, clearcoat: .6 }));
  o.add(side, 0, -2.5, 0);
  o.mesh(new THREE.TorusGeometry(2.33, 0.09, 10, 64), white, 0, -0.03, 0, Math.PI / 2, 0, 0);
  o.mesh(new THREE.CylinderGeometry(2.3, 2.3, 0.1, 48), std(0x3b2416, { roughness: .15, metalness: 0 }), 0, -0.1, 0, 0, 0, 0, false);
  o.mesh(new THREE.CylinderGeometry(2.3, 2.3, 0.2, 48), white, 0, -4.9, 0);
  const handle = new THREE.Mesh(new THREE.TorusGeometry(1.25, 0.38, 16, 40, Math.PI), white); o.add(handle, 2.3, -2.5, 0, 0, 0, -Math.PI / 2);
  o.cyl(0, 0, -5, 0, 2.4);
  o.box(3.25, -2.5, 0, 0.75, 1.65, 0.4, 0, { noCam: true });
  o.anchors({ x: 0, y: 0, z: 0, r: 2.2 });
  return o;
}

// 5. red mouse with cable (cable becomes a rail to the TV, added in layout)
function mouse() {
  const o = new Obj('mouse', 'red mouse');
  const red = phys(0xd7262c, { roughness: .32, clearcoat: .7, clearcoatRoughness: .25 });
  const body = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 32), red); body.scale.set(1.75, 0.95, 2.7); o.add(body, 0, -0.95, 0.1);
  o.mesh(new THREE.CylinderGeometry(1.8, 1.8, 0.4, 40), std(0x2b2b30), 0, -1.6, 0.1, 0, 0, 0); // base
  o.mesh(new THREE.BoxGeometry(0.06, 0.08, 1.9), std(0x7a0f14), 0, -0.01, 1.15, 0, 0, 0, false);
  o.mesh(new THREE.CylinderGeometry(0.25, 0.25, 0.32, 20), std(0x1c1c20, { roughness: .9 }), 0, 0.02, 1.35, 0, 0, Math.PI / 2, false);
  o.mesh(new THREE.BoxGeometry(2.6, 0.02, 0.02), std(0x7a0f14), 0, -0.25, 0.6, -0.35, 0, 0, false);
  o.box(0, -0.9, 0.1, 1.1, 0.9, 1.8);
  o.anchors({ x: 0, y: 0, z: -0.6, r: 1.1 }, { x: 0, y: 0, z: 1.9, r: 0.2 });
  return o;
}

// 6. CRT TV with nulls screen
function tv() {
  const o = new Obj('tv', 'CRT TV');
  const shell = std(0x1e1d22, { roughness: .45 }), shell2 = std(0x2a2930, { roughness: .5 });
  o.mesh(new RoundedBoxGeometry(8, 6.4, 3.2, 4, 0.5), shell, 0, -3.2, 1.9);
  const bg = new THREE.CylinderGeometry(2.3, 3.6, 2.8, 4, 1); bg.rotateY(Math.PI / 4); bg.rotateX(-Math.PI / 2); bg.scale(1.2, 1, 1);
  o.mesh(bg, shell2, 0, -3.3, -1.1);
  const scr = wordmarkTex('#1fbd3b', 1024, 768, 0.55);
  const screenM = new THREE.MeshStandardMaterial({ map: scr, emissive: 0xffffff, emissiveMap: scr, emissiveIntensity: 0.9, roughness: .15 });
  o.mesh(new THREE.PlaneGeometry(6.2, 4.6), screenM, 0, -2.9, 3.515, 0, 0, 0, false);
  const bez = std(0x111114, { roughness: .35 });
  for (const [x, y, w, h] of [[0, -0.45, 6.8, 0.3], [0, -5.35, 6.8, 0.3], [-3.25, -2.9, 0.3, 5.2], [3.25, -2.9, 0.3, 5.2]]) o.mesh(new THREE.BoxGeometry(w, h, 0.12), bez, x, y, 3.53, 0, 0, 0, false);
  
  for (const y of [-5.9]) for (const x of [2.4, 3.0]) o.mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.2, 16), std(0x777780, { metalness: .6, roughness: .3 }), x, y, 3.5, Math.PI / 2, 0, 0, false);
  o.mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.1, 12), std(0xff3030, { emissive: 0xff2020, emissiveIntensity: 3 }), -3.2, -5.9, 3.52, Math.PI / 2, 0, 0, false);
  // feet
  for (const x of [-2.8, 2.8]) o.mesh(new RoundedBoxGeometry(1.4, 0.5, 2.8, 2, .15), shell2, x, -6.6, 1.2);
  o.box(0, -3.2, 1.9, 4, 3.2, 1.6);
  o.box(0, -3.3, -1.1, 2.6, 2.1, 1.4);
  o.anchors({ x: 0, y: 0, z: 3.62, r: 0.05 }, { x: 0, y: 0, z: 1.9, r: 4.2 });
  return o;
}

// 7. lava lamp
function lavaLamp() {
  const o = new Obj('lavalamp', 'lava lamp');
  const metal = std(0x3a2a52, { metalness: .7, roughness: .3 });
  o.mesh(new THREE.CylinderGeometry(1.0, 1.25, 1.0, 40), metal, 0, -0.5, 0);
  const glassM = phys(0xff6a1a, { roughness: .15, transparent: true, opacity: .88, emissive: 0xff4a12, emissiveIntensity: 0.9 });
  o.mesh(new THREE.CylinderGeometry(1.0, 1.55, 4.2, 40), glassM, 0, -3.1, 0, 0, 0, 0, false);
  o.mesh(new THREE.CylinderGeometry(1.55, 2.2, 2.6, 40), metal, 0, -6.5, 0);
  o.mesh(new THREE.CylinderGeometry(2.2, 2.2, 0.15, 40), std(0x24183a, { metalness: .5 }), 0, -7.85, 0);
  const blobM = std(0xffd23a, { emissive: 0xffb020, emissiveIntensity: 1.6, roughness: .3 });
  const blobs = [];
  for (let i = 0; i < 5; i++) { const b = new THREE.Mesh(new THREE.SphereGeometry(0.42 + (i % 3) * 0.12, 20, 14), blobM); o.add(b, 0, -3, 0, 0, 0, 0, false); blobs.push({ m: b, ph: i * 1.7, sp: 0.25 + i * 0.07, a: i * 1.3 }); }
  const light = new THREE.PointLight(0xff7a2a, 30, 14, 2); o.g.add(light); light.position.set(0, -3, 0);
  o.anim = (t) => { for (const b of blobs) { const k = (Math.sin(t * b.sp + b.ph) + 1) / 2, y = -5 + k * 3.8, rr = 1.0 + (1 - k) * 0.5 - 0.65; b.m.position.set(Math.cos(b.a + t * .2) * rr * .5, y, Math.sin(b.a + t * .2) * rr * .5); b.m.scale.set(1, 1 + 0.25 * Math.sin(t * 1.3 + b.ph), 1); } };
  o.cyl(0, 0, -1.0, 0, 1.1);
  o.cyl(0, 0, -5.2, -1.0, 1.35);
  o.cyl(0, 0, -7.9, -5.2, 2.1);
  o.anchors({ x: 0, y: 0, z: 0, r: 0.8 });
  return o;
}

// 8. bookshelf with game cases as stairs (local x is the stair axis)
function bookshelf() {
  const o = new Obj('bookshelf', 'game shelf'); o.usePath = true;
  const wood = std(0x5a3424, { roughness: .75 }), wood2 = std(0x6d4130, { roughness: .7 });
  o.mesh(new RoundedBoxGeometry(11, 0.6, 3.2, 2, 0.12), wood, 0, -0.3, 0);
  o.mesh(new RoundedBoxGeometry(11, 5.8, 0.4, 2, 0.12), wood2, 0, 2.3, -1.4);
  o.mesh(new RoundedBoxGeometry(11, 0.4, 2.6, 2, 0.1), wood, 0, -1.6, -0.2);
  for (const x of [-5.1, 5.1]) o.mesh(new RoundedBoxGeometry(0.5, 1.8, 3.0, 2, 0.1), wood, x, -1.2, 0);
  o.box(0, -0.3, 0, 5.5, 0.3, 1.6);
  o.box(0, 2.3, -1.4, 5.5, 2.9, 0.2);
  o.box(0, -1.4, 0, 5.5, 0.6, 1.5);
  const titles = ['PRESS START', 'SELECT PLAYER', 'MEMORY CARD', 'FIVE MORE MINUTES', "DON'T TURN OFF", 'RESUME GAME', 'WORLD FOUND', 'WORTH KEEPING', 'NULLS'];
  const cols = ['#e8262b', '#1f6feb', '#ffd23a', '#7c3aed', '#16a34a', '#ec4899', '#0ea5e9', '#f97316', '#111114'];
  const hs = [1.25, 1.25, 1.25, 2.5, 2.5, 2.5, 3.75, 3.75, 3.75];
  let x = -3.0;
  for (let i = 0; i < 9; i++) {
    const w = 0.92, h = hs[i];
    const sp = canvasTex(128, 512, (g, W, H) => { g.fillStyle = cols[i]; g.fillRect(0, 0, W, H); g.fillStyle = 'rgba(255,255,255,.18)'; g.fillRect(0, 0, W, 24); g.save(); g.translate(W / 2, H / 2); g.rotate(-Math.PI / 2); pixelText(g, titles[i], 0, 0, 30, i === 2 ? '#222' : '#fff'); g.restore(); });
    const side = std(cols[i], { roughness: .45 });
    const mats = [side, side, std(0xeeeeee, { roughness: .5 }), side, std(0xffffff, { map: sp, roughness: .45 }), side];
    o.mesh(new THREE.BoxGeometry(w - 0.05, h, 2.5), mats, x + w / 2, h / 2, -0.05);
    o.box(x + w / 2, h / 2, -0.05, (w - 0.05) / 2, h / 2, 1.25);
    x += w;
  }
  // path: land at low end, climb to the tall end
  o.path = [[-4.3, 0, 0.6], [-2.1, 1.25, 0.2, 1], [-1.4, 1.25, 0.2], [0.7, 2.5, 0.2, 1], [1.4, 2.5, 0.2], [3.4, 3.75, 0.2, 1], [4.2, 3.75, 0.2]];
  o.anchors({ x: -4.4, y: 0, z: 0.8, r: 0.9 }, { x: 4.6, y: 3.75, z: 0.0, r: 0.45 });
  return o;
}

// 9. red memory card standing upright (balance beam on its top edge), local x = long axis
function memCard(color, name, label) {
  const o = new Obj(name, label); o.usePath = true;
  const w = 5.2, h = 6.95, d = 0.8;
  const shape = new THREE.Shape(); const x = -w / 2, y = -h / 2, r = 0.35;
  shape.moveTo(x + r, y); shape.lineTo(x + w - r, y); shape.quadraticCurveTo(x + w, y, x + w, y + r); shape.lineTo(x + w, y + h - 1.0); shape.lineTo(x + w - 0.5, y + h); shape.lineTo(x + 0.5, y + h); shape.lineTo(x, y + h - 1.0); shape.lineTo(x, y + r); shape.quadraticCurveTo(x, y, x + r, y);
  const t = tex(`assets/card_${color}.png`);
  const face = new THREE.MeshStandardMaterial({ map: t, roughness: .45, alphaTest: 0.02 });
  const sideM = std(color === 'red' ? 0xa5141c : 0xd9a600, { roughness: .5 });
  const backTex = canvasTex(256, 342, (g, W, H) => { g.fillStyle = color === 'red' ? '#b3141d' : '#e6b100'; g.fillRect(0, 0, W, H); g.fillStyle = 'rgba(0,0,0,.18)'; for (let i = 0; i < 5; i++) g.fillRect(40, 60 + i * 44, W - 80, 14); pixelText(g, 'SLOT 12', W / 2, H - 50, 26, 'rgba(0,0,0,.45)'); });
  const m = slab(shape, w, h, d, 0.06, face, sideM, std(0xffffff, { map: backTex, roughness: .5 })); o.add(m, 0, -h / 2, 0);
  // backing so transparent PNG corners don't show holes
  const back = slab(shape, w * 0.985, h * 0.985, d * 0.8, 0, sideM, sideM); o.add(back, 0, -h / 2, 0);
  o.box(0, -h / 2, 0, w / 2, h / 2, d / 2);
  o.anchors({ x: -1.6, y: 0, z: 0, r: 0.2 }, { x: 1.9, y: 0, z: 0, r: 0.2 });
  o.path = [[-1.8, 0, 0], [1.9, 0, 0]];
  o.cardH = h;
  return o;
}

// 10. MP3 player upright (local x long axis), earbud cable goes to headphones
function mp3() {
  const o = new Obj('mp3', 'MP3 player'); o.usePath = true;
  const white = phys(0xf5f5f2, { roughness: .2, clearcoat: 1, clearcoatRoughness: .1 });
  o.mesh(new RoundedBoxGeometry(3.4, 5.6, 0.8, 4, 0.3), white, 0, -2.8, 0);
  o.mesh(new RoundedBoxGeometry(3.3, 5.5, 0.6, 3, 0.25), std(0xb8bcc4, { metalness: .9, roughness: .25 }), 0, -2.8, -0.15);
  const scr = canvasTex(512, 384, (g, w, h) => { g.fillStyle = '#c9d7e3'; g.fillRect(0, 0, w, h); g.fillStyle = '#2b3a4a'; g.fillRect(0, 0, w, 52); pixelText(g, 'NOW PLAYING', w / 2, 28, 26, '#e8eef4'); pixelText(g, 'menu-loop', w / 2, 150, 44, '#1a2633'); pixelText(g, 'nulls', w / 2, 220, 34, '#3c5063'); g.fillStyle = '#2b3a4a'; g.fillRect(40, 300, w - 80, 14); g.fillStyle = '#e8262b'; g.fillRect(40, 300, (w - 80) * 0.42, 14); });
  o.add(new THREE.Mesh(new THREE.PlaneGeometry(2.6, 1.95), new THREE.MeshStandardMaterial({ map: scr, emissive: 0xffffff, emissiveMap: scr, emissiveIntensity: .35, roughness: .1 })), 0, -1.55, 0.405, 0, 0, 0, false);
  o.mesh(new THREE.CylinderGeometry(1.15, 1.15, 0.05, 48), std(0xe9e9ea, { roughness: .5 }), 0, -4.05, 0.4, Math.PI / 2, 0, 0, false);
  o.mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.07, 32), phys(0xf8f8f6, { clearcoat: 1, roughness: .15 }), 0, -4.05, 0.41, Math.PI / 2, 0, 0, false);
  // jack
  o.mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.3, 12), std(0xdddddd, { metalness: .8, roughness: .2 }), 1.55, 0.05, 0, 0, 0, 0, false);
  o.box(0, -2.8, 0, 1.7, 2.8, 0.4);
  o.anchors({ x: -1.2, y: 0, z: 0, r: 0.2 }, { x: 1.55, y: 0, z: 0, r: 0.05 });
  o.path = [[-1.3, 0, 0], [1.25, 0, 0]];
  return o;
}

// 11. red headphones lying flat: cup A at origin, cup B at local z=+7, band arcs to +x
function headphones() {
  const o = new Obj('headphones', 'headphones'); o.usePath = true;
  const red = phys(0xd8232a, { roughness: .35, clearcoat: .5 }), black = std(0x1a1a1e, { roughness: .9 });
  const R = 3.5;
  for (const z of [0, 2 * R]) {
    o.mesh(new THREE.CylinderGeometry(1.8, 1.8, 1.1, 48), red, 0, -0.85, z);
    o.mesh(new THREE.TorusGeometry(1.45, 0.38, 14, 40), black, 0, -0.1, z, Math.PI / 2, 0, 0, false);
    o.mesh(new THREE.CylinderGeometry(1.2, 1.2, 0.1, 40), std(0x2a2a30, { roughness: 1 }), 0, -0.25, z, 0, 0, 0, false);
    o.cyl(0, z, -1.4, 0, 1.8);
  }
  // band: half torus in XZ plane centred at (0,0,R), top at y=0
  const band = new THREE.Mesh(new THREE.TorusGeometry(R, 0.45, 16, 64, Math.PI), red);
  o.add(band, 0, -0.75, R, -Math.PI / 2, 0, -Math.PI / 2);
  const N = 12; let prev = null;
  for (let i = 0; i <= N; i++) { const a = -Math.PI / 2 + Math.PI * i / N; const p = [Math.cos(a) * R + 0, -0.75, R + Math.sin(a) * R]; if (prev) o.rail(prev, p, 0.45, 0.4); prev = p; }
  // fix: band arc from cup A (z=0) bulging +x to cup B (z=2R)
  o.path = [[0, 0, 0]]; for (let i = 1; i < N; i++) { const a = -Math.PI / 2 + Math.PI * i / N; o.path.push([Math.cos(a) * R, -0.3, R + Math.sin(a) * R]); } o.path.push([0, 0, 2 * R]);
  o.anchors({ x: 0, y: 0, z: 0, r: 1.5 }, { x: 0, y: 0, z: 2 * R, r: 1.5 });
  return o;
}

// 12. PSP-like handheld lying flat (local x long axis)
function psp() {
  const o = new Obj('psp', 'PSP');
  const black = phys(0x141418, { roughness: .18, clearcoat: 1, clearcoatRoughness: .08 });
  o.mesh(new RoundedBoxGeometry(8.4, 0.9, 3.6, 4, 0.42), black, 0, -0.45, 0);
  const scr = canvasTex(1024, 576, (g, w, h) => { const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#2a0b10'); gr.addColorStop(1, '#090306'); g.fillStyle = gr; g.fillRect(0, 0, w, h); pixelText(g, 'RESUME GAME', w / 2, h / 2 - 30, 92, '#ff4d4d'); pixelText(g, '> yes        no', w / 2, h / 2 + 80, 52, '#f4f1e6'); });
  o.add(new THREE.Mesh(new THREE.PlaneGeometry(4.6, 2.6), new THREE.MeshStandardMaterial({ map: scr, emissive: 0xffffff, emissiveMap: scr, emissiveIntensity: .8, roughness: .05 })), 0, 0.012, 0, -Math.PI / 2, 0, 0, false);
  const g2 = std(0x2c2c33, { roughness: .4 });
  o.mesh(new RoundedBoxGeometry(1.2, 0.16, 0.38, 2, .08), g2, -3.3, 0.04, -0.4, 0, 0, 0, false);
  o.mesh(new RoundedBoxGeometry(0.38, 0.16, 1.2, 2, .08), g2, -3.3, 0.04, -0.4, 0, 0, 0, false);
  o.mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.14, 24), std(0x55555e), -3.3, 0.04, 1.05, 0, 0, 0, false);
  for (const [x, z] of [[3.3, -0.95], [3.3, 0.15], [2.75, -0.4], [3.85, -0.4]]) o.mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.14, 20), g2, x, 0.04, z, 0, 0, 0, false);
  o.box(0, -0.45, 0, 4.2, 0.45, 1.8);
  o.anchors({ x: -3.0, y: 0, z: 0, r: 1.2 }, { x: 3.0, y: 0, z: 0, r: 1.2 });
  o.path = [[-3.0, 0, 0.2], [2.8, 0, 0.2]];
  return o;
}

// 13. NULLBOY (official red handheld art) standing tower; origin at its BASE centre; front +z
export const NB = { W: 11.2, H: 16, D: 3.6 };
let NB_TWIST = 0.7; export function setTwist(v) { NB_TWIST = v; }
function nullboy() {
  const o = new Obj('nullboy', 'NULLBOY');
  const { W, H, D } = NB;
  const shape = rrectShape(W, H, 0.45, 2.4);
  const front = new THREE.MeshPhysicalMaterial({ map: tex('assets/nullboy.png'), roughness: .35, clearcoat: .6, clearcoatRoughness: .2 });
  const side = phys(0x9c1219, { roughness: .35, clearcoat: .5, transmission: 0 });
  // texture spans the whole png; body occupies px 110..940 x 44..1450 approx -> stretch via repeat/offset
  const t = front.map; const bx0 = 110 / 1052, bx1 = 942 / 1052, by0 = 1 - 1450 / 1495, by1 = 1 - 44 / 1495;
  t.repeat.set(bx1 - bx0, by1 - by0); t.offset.set(bx0, by0);
  const body = slab(shape, W, H, D, 0.25, front, side); o.add(body, 0, H / 2, 0);
  // back face plate
  const backM = phys(0xb3171f, { roughness: .4, clearcoat: .4 });
  o.mesh(new THREE.ShapeGeometry(rrectShape(W - 1, H - 1, 0.4, 2)), backM, 0, H / 2, -D / 2 - 0.251, 0, Math.PI, 0, false);
  // screen with official white-Null image
  const scrM = new THREE.MeshStandardMaterial({ map: tex('assets/screen_null.jpg'), emissive: 0xffffff, emissiveMap: tex('assets/screen_null.jpg'), emissiveIntensity: 0.55, roughness: .1 });
  const nx = (px) => (px / 1052 - bx0) / (bx1 - bx0) * W - W / 2, ny = (py) => (1 - (py / 1495 - (1 - by1)) / (by1 - by0)) * H;
  const sx0 = nx(262), sx1 = nx(795), sy0 = ny(218), sy1 = ny(690);
  o.mesh(new THREE.PlaneGeometry(sx1 - sx0, sy0 - sy1), scrM, (sx0 + sx1) / 2, (sy0 + sy1) / 2, D / 2 + 0.01, 0, 0, 0, false);
  const cream = std(0xe6d6b8, { roughness: .45 });
  const P = (px, py) => [nx(px), ny(py)];
  // ledges (protrude from face) — tuned to the art positions
  const z0 = D / 2, pr = 1.4;
  const [selX, selY] = P(438, 1210), [staX, staY] = P(580, 1180);
  for (const [x, y] of [[selX, selY], [staX, staY]]) {
    o.mesh(new THREE.CapsuleGeometry(0.36, 1.0, 6, 16), cream, x, y, z0 + pr / 2, Math.PI / 2, 0, Math.PI / 2);
    o.mesh(new THREE.BoxGeometry(1.0, 0.72, pr), cream, x, y, z0 + pr / 2);
    o.box(x, y, z0 + pr / 2, 0.86, 0.36, pr / 2);
  }
  const [dX, dY] = P(300, 976);
  o.mesh(new RoundedBoxGeometry(2.8, 0.95, pr, 2, .15), cream, dX, dY, z0 + pr / 2);
  o.mesh(new RoundedBoxGeometry(0.95, 2.8, pr, 2, .15), cream, dX, dY, z0 + pr / 2);
  o.box(dX, dY, z0 + pr / 2, 1.4, 0.475, pr / 2); o.box(dX, dY, z0 + pr / 2, 0.475, 1.4, pr / 2);
  const [bX, bY] = P(698, 1002), [aX, aY] = P(830, 930);
  for (const [x, y] of [[bX, bY], [aX, aY]]) { o.mesh(new THREE.CylinderGeometry(0.85, 0.85, pr, 32), cream, x, y, z0 + pr / 2, Math.PI / 2, 0, 0); o.box(x, y, z0 + pr / 2, 0.85, 0.85, pr / 2); }
  // top slot
  o.mesh(new RoundedBoxGeometry(6, 0.5, 1.8, 2, .15), std(0x5a0b10, { roughness: .6 }), 0, H + 0.0, 0, 0, 0, 0, false);
  o.box(0, H / 2, 0, W / 2, H / 2, D / 2);
  o.ledges = { sel: [selX, selY + 0.36, z0 + 0.8], sta: [staX, staY + 0.36, z0 + 0.8], b: [bX, bY + 0.85, z0 + 0.8], a: [aX, aY + 0.85, z0 + 0.8], dpad: [dX, dY + 0.475, z0 + 0.8] };
  return o;
}

// 14. bomb (nulls logo mascot)
function bomb() {
  const o = new Obj('bomb', 'bomb');
  const r = 1.7;
  const face = canvasTex(1024, 512, (g, w, h) => { g.fillStyle = '#f6f7fb'; g.fillRect(0, 0, w, h); g.fillStyle = '#2d3a8c'; for (const ex of [w * 0.25 - 70, w * 0.25 + 70]) { g.beginPath(); g.ellipse(ex, h * 0.55, 34, 38, 0, 0, Math.PI); g.fill(); } });
  const m = new THREE.Mesh(new THREE.SphereGeometry(r, 48, 32), phys(0xffffff, { map: face, roughness: .35, clearcoat: .4 }));
  o.add(m, 0, -r, 0);
  // fuse cap and fuse off to the back so the top stays walkable
  o.mesh(new THREE.CylinderGeometry(0.42, 0.5, 0.5, 24), std(0xdfe2ea), -r * 0.7, -r + r * 0.72, 0, 0, 0, 0.8);
  const fuse = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(-r * 0.82, -r + r * 0.82, 0), new THREE.Vector3(-r * 1.12, -r + 1.0 * r, 0), new THREE.Vector3(-r * 1.2, -r + 1.25 * r, 0.2)]), 16, 0.08, 8), std(0x3b3b40));
  o.add(fuse);
  const spark = new THREE.Mesh(new THREE.IcosahedronGeometry(0.22, 0), new THREE.MeshBasicMaterial({ color: 0xffb020 })); o.add(spark, -r * 1.2, -r + 1.25 * r, 0.2, 0, 0, 0, false);
  o.anim = (t) => { const s = 1 + 0.35 * Math.sin(t * 18); spark.scale.setScalar(s); spark.rotation.y = t * 4; };
  o.sph(0, -r, 0, r);
  o.anchors({ x: 0, y: 0, z: 0, r: 0.9 });
  return o;
}

// 15. spinning nulls CD
function cd() {
  const o = new Obj('cd', 'nulls CD');
  const label = imgTex(1024, 1024, 'assets/wordmark.png', (g, im) => {
    const w = 1024, c = w / 2; g.clearRect(0, 0, w, w);
    g.fillStyle = '#e9ece6'; g.beginPath(); g.arc(c, c, c - 1, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#5b2333'; g.fillRect(0, c + 40, w, c); // bottom band like the official disc
    g.globalCompositeOperation = 'destination-in'; g.beginPath(); g.arc(c, c, c - 1, 0, Math.PI * 2); g.fill(); g.globalCompositeOperation = 'source-over';
    if (im) { g.filter = 'invert(1)'; const ww = 420, hh = ww * im.height / im.width; g.drawImage(im, c - ww / 2 + 120, c - 330, ww, hh); g.filter = 'none'; }
    g.fillStyle = '#c7ccd2'; g.beginPath(); g.arc(c, c, 150, 0, Math.PI * 2); g.fill(); g.globalCompositeOperation = 'destination-out'; g.beginPath(); g.arc(c, c, 70, 0, Math.PI * 2); g.fill();
  });
  const R = 3.2;
  const top = new THREE.MeshStandardMaterial({ map: label, roughness: .35, metalness: .1 });
  const bottom = new THREE.MeshPhysicalMaterial({ color: 0xdfe6ee, metalness: 1, roughness: .12, iridescence: 1, iridescenceIOR: 1.6, iridescenceThicknessRange: [200, 600] });
  const geo = new THREE.CylinderGeometry(R, R, 0.22, 96, 1);
  const disc = new THREE.Mesh(geo, [bottom, top, bottom]);
  const spin = new THREE.Group(); spin.add(disc); disc.position.y = -0.11; disc.castShadow = disc.receiveShadow = true;
  // top cap UVs: cylinder top cap uv is already circular 0..1
  o.g.add(spin);
  o.mesh(new THREE.CylinderGeometry(0.55, 0.55, 0.26, 32, 1, true), std(0x9aa3ad, { metalness: .8, roughness: .3, side: THREE.DoubleSide }), 0, -0.11, 0, 0, 0, 0, false);
  o.spinRate = 0.55;
  o.anim = (t) => { spin.rotation.y = -t * o.spinRate; };
  o.cyl(0, 0, -0.22, 0, R, { spin: 0.55 });
  o.anchors({ x: 0, y: 0, z: 0, r: 2.4 });
  return o;
}

// 16. hanging pothos pot (from the lava-lamp room)
function plant() {
  const o = new Obj('plant', 'pothos pot');
  const pot = std(0xc4673d, { roughness: .8 });
  o.mesh(new THREE.CylinderGeometry(1.95, 1.5, 2.6, 40), pot, 0, -1.4, 0);
  o.mesh(new THREE.TorusGeometry(1.95, 0.16, 10, 48), std(0xb05a33, { roughness: .8 }), 0, -0.1, 0, Math.PI / 2, 0, 0);
  o.mesh(new THREE.CylinderGeometry(1.85, 1.85, 0.1, 40), std(0x3a2518, { roughness: 1 }), 0, -0.12, 0, 0, 0, 0, false);
  // heart leaves hanging outside the rim
  const leafShape = new THREE.Shape(); leafShape.moveTo(0, 0); leafShape.bezierCurveTo(0.45, 0.25, 0.55, 0.75, 0, 1.05); leafShape.bezierCurveTo(-0.55, 0.75, -0.45, 0.25, 0, 0);
  const leafG = new THREE.ShapeGeometry(leafShape, 8); const leafM = std(0x3f9b3a, { roughness: .55, side: THREE.DoubleSide }), leafM2 = std(0x6cc04a, { roughness: .55, side: THREE.DoubleSide });
  for (let k = 0; k < 7; k++) {
    const a = k / 7 * Math.PI * 2 + 0.3, len = 3 + (k % 3);
    for (let j = 0; j < len; j++) { const rr = 2.15 + j * 0.06, y = -0.4 - j * 0.75; const l = new THREE.Mesh(leafG, j % 2 ? leafM : leafM2); o.add(l, Math.cos(a) * rr, y, Math.sin(a) * rr, 0.4, -a + Math.PI / 2, Math.PI + (j % 2 ? .5 : -.5), true); }
    o.mesh(new THREE.CylinderGeometry(0.03, 0.03, len * 0.75, 4), std(0x2e6b2a), Math.cos(a) * 2.05, -0.3 - len * 0.37, Math.sin(a) * 2.05, 0, 0, 0, false);
  }
  // small leaf tuft on soil (flat)
  for (let k = 0; k < 4; k++) { const l = new THREE.Mesh(leafG, leafM2); o.add(l, Math.cos(k * 1.6) * 1.2, -0.06, Math.sin(k * 1.6) * 1.2, -Math.PI / 2, 0, k * 1.6, false); }
  // hanger strings
  for (let k = 0; k < 3; k++) { const a = k / 3 * Math.PI * 2; const p0 = new THREE.Vector3(Math.cos(a) * 1.9, -0.1, Math.sin(a) * 1.9), p1 = new THREE.Vector3(0, 3.4, 0); const s = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, p0.distanceTo(p1), 4), std(0xe8e0d0)); s.position.copy(p0).add(p1).multiplyScalar(.5); s.lookAt(p1); s.rotateX(Math.PI / 2); s.castShadow = true; o.g.add(s); }
  o.mesh(new THREE.TorusGeometry(0.28, 0.06, 8, 20), std(0xb8b0a0, { metalness: .6, roughness: .3 }), 0, 3.6, 0, 0, 0, 0);
  o.cyl(0, 0, -2.7, 0, 1.95);
  o.anchors({ x: 0, y: 0, z: 0, r: 1.4 });
  return o;
}

// 17. clear purple handheld (from "worth keeping") lying flat, local x long axis
function clearHandheld() {
  const o = new Obj('clearhh', 'clear handheld');
  const shell = phys(0x9b6bff, { roughness: .18, transparent: true, opacity: .62, ior: 1.45, clearcoat: 1 });
  o.mesh(new RoundedBoxGeometry(8.2, 1.0, 5.4, 4, 0.5), shell, 0, -0.5, 0, 0, 0, 0, false);
  const pcb = std(0x1f6b45, { roughness: .6 }); o.mesh(new THREE.BoxGeometry(7.2, 0.08, 4.5), pcb, 0, -0.78, 0, 0, 0, 0, false);
  const chip = std(0x111114, { roughness: .4 });
  for (const [x, z, w, d] of [[-1.2, 1.2, 1.6, 1.0], [1.6, 1.3, 1.0, 1.0], [0.4, -1.4, 2.0, 0.7], [-2.6, -1.3, 0.8, 0.8]]) o.mesh(new THREE.BoxGeometry(w, 0.2, d), chip, x, -0.68, z, 0, 0, 0, false);
  for (let i = 0; i < 14; i++) o.mesh(new THREE.BoxGeometry(0.05, 0.02, 2.8), std(0xd4a24a, { metalness: .8, roughness: .3 }), -3 + i * 0.45, -0.73, -0.2, 0, 0, 0, false);
  const scr = canvasTex(512, 384, (g, w, h) => { g.fillStyle = '#9bbc0f'; g.fillRect(0, 0, w, h); pixelText(g, 'WORLD FOUND', w / 2, h / 2, 54, '#0f380f'); });
  o.add(new THREE.Mesh(new THREE.PlaneGeometry(3.2, 2.3), new THREE.MeshStandardMaterial({ map: scr, emissive: 0xffffff, emissiveMap: scr, emissiveIntensity: .35 })), -0.6, 0.012, -0.2, -Math.PI / 2, 0, 0, false);
  o.mesh(new RoundedBoxGeometry(3.7, 0.06, 2.8, 2, .1), std(0x222226), -0.6, -0.01, -0.2, 0, 0, 0, false);
  const b = std(0xf1f1f4, { roughness: .3 });
  for (const [x, z] of [[2.7, -0.9], [3.4, -0.2]]) o.mesh(new THREE.CylinderGeometry(0.38, 0.38, 0.12, 24), b, x, 0.03, z, 0, 0, 0, false);
  o.box(0, -0.5, 0, 4.1, 0.5, 2.7);
  o.anchors({ x: 2.6, y: 0, z: 0, r: 1.4 }, { x: -3.0, y: 0, z: 0, r: 1.0 });
  o.path = [[2.4, 0, 0.6], [-3.0, 0, 0.6]];
  return o;
}

// 18. clear teal pager
function pager() {
  const o = new Obj('pager', 'clear pager');
  const shell = phys(0x2fd6c3, { roughness: .15, transparent: true, opacity: .66, clearcoat: 1 });
  o.mesh(new RoundedBoxGeometry(4.4, 1.3, 2.8, 4, 0.45), shell, 0, -0.65, 0, 0, 0, 0, false);
  o.mesh(new THREE.BoxGeometry(3.8, 0.08, 2.3), std(0x163d5c), 0, -1.0, 0, 0, 0, 0, false);
  const scr = canvasTex(512, 192, (g, w, h) => { g.fillStyle = '#b6d38a'; g.fillRect(0, 0, w, h); pixelText(g, 'PRESS START', w / 2, h / 2, 58, '#1d2a12'); });
  o.add(new THREE.Mesh(new THREE.PlaneGeometry(3.0, 1.1), new THREE.MeshStandardMaterial({ map: scr, emissive: 0xffffff, emissiveMap: scr, emissiveIntensity: .3 })), 0, 0.012, -0.35, -Math.PI / 2, 0, 0, false);
  o.mesh(new THREE.BoxGeometry(3.3, 0.04, 1.4), std(0x1a1a1e), 0, -0.005, -0.35, 0, 0, 0, false);
  for (const x of [-1, 0, 1]) o.mesh(new RoundedBoxGeometry(0.7, 0.14, 0.45, 2, .08), std(0xf4f1e6), x, 0.04, 0.85, 0, 0, 0, false);
  o.mesh(new THREE.TorusGeometry(0.5, 0.12, 8, 24), std(0x222226), 2.4, -0.65, 0, 0, Math.PI / 2, 0);
  o.box(0, -0.65, 0, 2.2, 0.65, 1.4);
  o.box(2.4, -0.65, 0, 0.18, 0.62, 0.62, 0, { noCam: true });
  o.anchors({ x: 0, y: 0, z: 0, r: 1.4 });
  return o;
}

// 19. red soda can
function can() {
  const o = new Obj('can', 'soda can');
  const lab = imgTex(1024, 512, 'assets/wordmark.png', (g, im) => { const w = 1024, h = 512; const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#c1121b'); gr.addColorStop(1, '#e8262b'); g.fillStyle = gr; g.fillRect(0, 0, w, h); g.fillStyle = 'rgba(255,255,255,.9)'; g.fillRect(0, h * 0.78, w, 10); if (im) { for (const cx of [w * 0.25, w * 0.75]) { const ww = 360, hh = ww * im.height / im.width; g.drawImage(im, cx - ww / 2, h * 0.45 - hh / 2, ww, hh); } } });
  const side = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 1.6, 4.6, 64, 1, true), new THREE.MeshPhysicalMaterial({ map: lab, metalness: .55, roughness: .28, clearcoat: .8 }));
  o.add(side, 0, -2.6, 0);
  const alu = std(0xd8dbe0, { metalness: .9, roughness: .25 });
  o.mesh(new THREE.CylinderGeometry(1.35, 1.6, 0.3, 64), alu, 0, -0.15, 0);
  o.mesh(new THREE.TorusGeometry(1.36, 0.08, 10, 64), alu, 0, 0.0, 0, Math.PI / 2, 0, 0, false);
  o.mesh(new THREE.CylinderGeometry(1.6, 1.35, 0.3, 64), alu, 0, -5.05, 0);
  const tab = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.09, 8, 20), alu); tab.scale.set(1, 1.6, 1); o.add(tab, 0, 0.02, 0.35, Math.PI / 2, 0, 0, false);
  o.cyl(0, 0, -5.2, 0, 1.6);
  o.anchors({ x: 0, y: 0, z: 0, r: 1.25 });
  return o;
}

/* ---------------- layout helpers ---------------- */
const PH_CLEAR = 2.1;
function addBounds(c) {
  if (c.t === 'box') { const ex = Math.abs(c.c) * c.hx + Math.abs(c.s) * c.hz, ez = Math.abs(c.s) * c.hx + Math.abs(c.c) * c.hz; c.min = [c.x - ex, c.y - c.hy, c.z - ez]; c.max = [c.x + ex, c.y + c.hy, c.z + ez]; }
  else if (c.t === 'cyl') { c.min = [c.x - c.r, c.y0, c.z - c.r]; c.max = [c.x + c.r, c.y1, c.z + c.r]; }
  else if (c.t === 'sph') { c.min = [c.x - c.r, c.y - c.r, c.z - c.r]; c.max = [c.x + c.r, c.y + c.r, c.z + c.r]; }
  else { c.min = [Math.min(c.ax, c.bx) - c.r, Math.min(c.ay, c.by) - c.r, Math.min(c.az, c.bz) - c.r]; c.max = [Math.max(c.ax, c.bx) + c.r, Math.max(c.ay, c.by) + c.r, Math.max(c.az, c.bz) + c.r]; }
}
export function poly(c) {
  if (c.t === 'box') { const P = []; for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { const lx = sx * c.hx, lz = sz * c.hz; P.push([c.x + lx * c.c + lz * c.s, c.z - lx * c.s + lz * c.c]); } return P; }
  if (c.t === 'rail') { const P = []; const ex = c.bx - c.ax, ez = c.bz - c.az, L = Math.hypot(ex, ez) || 1, nx = -ez / L * c.r, nz = ex / L * c.r; return [[c.ax + nx, c.az + nz], [c.bx + nx, c.bz + nz], [c.bx - nx, c.bz - nz], [c.ax - nx, c.az - nz]]; }
  const r = c.r, P = []; for (let i = 0; i < 20; i++) { const a = i / 20 * Math.PI * 2; P.push([c.x + Math.cos(a) * r, c.z + Math.sin(a) * r]); } return P;
}
function segD(p, a, b) { const ex = b[0] - a[0], ez = b[1] - a[1], L2 = ex * ex + ez * ez; let t = L2 ? ((p[0] - a[0]) * ex + (p[1] - a[1]) * ez) / L2 : 0; t = Math.max(0, Math.min(1, t)); return Math.hypot(p[0] - a[0] - ex * t, p[1] - a[1] - ez * t); }
function inPoly(p, P) { let ins = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const a = P[i], b = P[j]; if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]) ins = !ins; } return ins; }
export function polyDist(A, B) { for (const p of A) if (inPoly(p, B)) return 0; for (const p of B) if (inPoly(p, A)) return 0; let d = Infinity; for (const p of A) for (let i = 0; i < B.length; i++) d = Math.min(d, segD(p, B[i], B[(i + 1) % B.length])); for (const p of B) for (let i = 0; i < A.length; i++) d = Math.min(d, segD(p, A[i], A[(i + 1) % A.length])); return d; }
// min horizontal distance between two objects' colliders whose vertical spans come within `vclear`
export function footDist(a, b, vclear) {
  let d = Infinity;
  for (const ca of a.cols) for (const cb of b.cols) {
    if (ca.min[1] > cb.max[1] + vclear || cb.min[1] > ca.max[1] + vclear) continue;
    d = Math.min(d, polyDist(poly(ca), poly(cb)));
  }
  return d;
}
/* ---------------- layout ---------------- */
export function buildLevel(scene, world) {
  const objs = [], seq = [];
  const add = (o) => { objs.push(o); scene.add(o.g); if (o.name !== 'nullboy' && o.name !== 'cardyellow' && o.name !== 'ps1') seq.push(o); return o; };
  const ahead = (a) => [Math.sin(a), Math.cos(a)];
  // place o so its entry anchor sits `gap` beyond prev's exit anchor along heading a, rise above prev's exit
  let cur = null, heading = 0;
  function chain(o, turnDeg, gap, rise, yawMode = 'z', exact = false) {
    heading += turnDeg * D2R;
    const [dx, dz] = ahead(heading);
    const ex = cur.exitW(); // world exit point
    const yaw = yawMode === 'x' ? heading - Math.PI / 2 : yawMode === 'back' ? heading + Math.PI : heading;
    const c = Math.cos(yaw), s = Math.sin(yaw), ox = o.entry.x * c + o.entry.z * s, oz = -o.entry.x * s + o.entry.z * c;
    let dist = cur.exit.r + gap + o.entry.r; const ty = ex[1] + rise;
    for (let it = 0; it < 60; it++) {
      const tx = ex[0] + dx * dist, tz = ex[2] + dz * dist;
      o.place(null, tx - ox, ty - o.entry.y, tz - oz, yaw);
      if (exact) break;
      const d = footDist(cur, o, PH_CLEAR); if (d >= gap - 0.05) break; dist += Math.max(0.1, gap - d);
    }
    o.place(world, o.pos.x, o.pos.y, o.pos.z, yaw);
    add(o); cur = o; return o;
  }
  Obj.prototype.exitW = function () { return this.W(this.exit.x, this.exit.y, this.exit.z); };
  Obj.prototype.entryW = function () { return this.W(this.entry.x, this.entry.y, this.entry.z); };

  const start = ps1(); start.place(world, -6, 2.0, 30, 0.35); add(start); cur = start; heading = 2.2;
  chain(cdCase(), 0, 1.6, 1.5);
  chain(controller(), 25, 1.5, 1.5, 'back');
  chain(mug(), 28, 1.5, 1.5);
  const ms = chain(mouse(), 28, 1.4, 1.5);
  // TV reached by walking up the mouse cable
  const cableLen = 7.0;
  const tvo = tv();
  chain(tvo, 8, cableLen, 3.0, 'back', true);
  { const A = ms.exitW(), B = tvo.entryW(); const a = [A[0], A[1] - 0.18, A[2]], b = [B[0], B[1] - 0.18, B[2]];
    const cab = new Obj('mousecable', 'mouse cable'); cab.rail([0, 0, 0], [b[0] - a[0], b[1] - a[1], b[2] - a[2]], 0.18, 0.42); cab.place(world, a[0], a[1], a[2], 0); cabMesh(cab, a, b); add(cab); cab.isCable = true; seq.splice(seq.length - 2, 0, seq.pop()); }
  cur = tvo;
  chain(lavaLamp(), 80, 1.6, 1.5);
  chain(bookshelf(), 32, 1.5, 1.2, 'x');
  chain(memCard('red', 'cardred', 'memory card'), 10, 1.5, 1.35, 'x');
  const mp = chain(mp3(), 22, 1.5, 1.4, 'x');
  const hp = headphones();
  chain(hp, 25, 5.6, 1.6, 'z', true);
  { const A = mp.exitW(), B = hp.entryW(); const a = [A[0], A[1] - 0.1, A[2]], b = [B[0] - 0, B[1] - 0.12, B[2]];
    // earbud cable: walk-on rail from the jack to the cup rim
    const dx = B[0] - A[0], dz = B[2] - A[2], L = Math.hypot(dx, dz); const bb = [A[0] + dx * (L - 1.4) / L, B[1] - 0.12, A[2] + dz * (L - 1.4) / L];
    const cab = new Obj('earbudcable', 'earbud cable'); cab.rail([0, 0, 0], [bb[0] - a[0], bb[1] - a[1], bb[2] - a[2]], 0.12, 0.45); cab.place(world, a[0], a[1], a[2], 0); cabMesh(cab, a, bb, 0.12, 0xf2f2f2); add(cab); cab.isCable = true; seq.splice(seq.length - 2, 0, seq.pop()); }
  cur = hp; heading += 0; // headphones exit along its own +z
  chain(psp(), 28, 1.6, 1.4, 'x');
  // NULLBOY tower: select ledge sits ahead of the PSP
  heading += 18 * D2R;
  const nb = nullboy();
  {
    const [dx, dz] = ahead(heading); const ex = cur.exitW();
    const yaw = heading + Math.PI + NB_TWIST; const L = nb.ledges.sel;
    const target = [ex[0] + dx * (cur.exit.r + 1.6 + 0.4), ex[1] + 1.45, ex[2] + dz * (cur.exit.r + 1.6 + 0.4)];
    const c = Math.cos(yaw), s = Math.sin(yaw), ox = L[0] * c + L[2] * s, oz = -L[0] * s + L[2] * c;
    nb.place(world, target[0] - ox, target[1] - L[1], target[2] - oz, yaw); add(nb);
  }
  const NBo = nb; const base = nb.pos, yaw = nb.yaw, c = Math.cos(yaw), s = Math.sin(yaw);
  const NW = (lx, ly, lz) => [base.x + lx * c + lz * s, base.y + ly, base.z - lx * s + lz * c];
  const placeLocal = (o, lx, top, lz, lyaw = 0) => { const p = NW(lx, top, lz); o.place(world, p[0], p[1], p[2], yaw + lyaw); add(o); return o; };
  const L = nb.ledges;
  seq.push({ pt: NW(...L.sel) }, { pt: NW(...L.sta) });
  const bm = placeLocal(bomb(), (L.sta[0] + L.b[0]) / 2 + 0.2, (L.sta[1] + L.b[1]) / 2 + 0.3, NB.D / 2 + 3.6);
  seq.push({ pt: NW(...L.b) }, { pt: NW(...L.a) });
  const cdo = placeLocal(cd(), NB.W / 2 + 4.0, L.a[1] + 1.45, 3.0);
  placeLocal(plant(), NB.W / 2 + 4.3, cdo.pos.y - base.y + 1.5, -3.6);
  placeLocal(clearHandheld(), 4.4, cdo.pos.y - base.y + 3.0, -NB.D / 2 - 5.1, 0);
  placeLocal(pager(), -3.4, cdo.pos.y - base.y + 4.5, -NB.D / 2 - 5.6, 0.5);
  placeLocal(can(), -NB.W / 2 - 2.6, NB.H - 1.6, -3.9);
  seq.push({ pt: NW(-NB.W / 2 + 1.0, NB.H, -0.9) });
  // goal: yellow DO NOT ERASE card plugged in the top slot
  const goal = memCard('yellow', 'cardyellow', 'DO NOT ERASE card');
  goal.lc = []; goal.box(0, -goal.cardH / 2, 0, 2.6, goal.cardH / 2, 0.4);
  { const p = NW(0, NB.H + goal.cardH - 1.0, 0); goal.place(world, p[0], p[1], p[2], yaw); add(goal); }
  const halo = new THREE.Mesh(new THREE.CylinderGeometry(3.6, 3.6, 40, 48, 1, true), new THREE.MeshBasicMaterial({ color: 0xffe066, transparent: true, opacity: 0.12, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }));
  { const p = NW(0, NB.H + 20, 0); halo.position.set(p[0], p[1], p[2]); scene.add(halo); }
  const goalPos = new THREE.Vector3(...NW(0, NB.H, 0));

  // ---------- route for QA autopilot ----------
  const startP = start.W(-3.5, 0, -2.5);
  const route = [];
  const pushP = (p, jump) => route.push({ p: [p[0], p[1], p[2]], jump });
  const tops = (o) => { const ey = o.entryW()[1]; return o.cols.filter(c => (c.t === 'box' && Math.abs(c.y + c.hy - ey) < 0.35) || (c.t === 'cyl' && Math.abs(c.y1 - ey) < 0.35) || c.t === 'sph'); };
  const closestOn = (c, x, z, inset = 0.55) => {
    if (c.t === 'box') { const dx = x - c.x, dz = z - c.z; let lx = dx * c.c - dz * c.s, lz = dx * c.s + dz * c.c; const ix = Math.max(0, c.hx - inset), iz = Math.max(0, c.hz - inset); lx = Math.max(-ix, Math.min(ix, lx)); lz = Math.max(-iz, Math.min(iz, lz)); return [c.x + lx * c.c + lz * c.s, c.y + c.hy, c.z - lx * c.s + lz * c.c]; }
    if (c.t === 'cyl') { const dx = x - c.x, dz = z - c.z, d = Math.hypot(dx, dz), R = Math.max(0, c.r - inset); const k = d > R ? R / d : 1; return [c.x + dx * k, c.y1, c.z + dz * k]; }
    return [c.x, c.y + c.r, c.z];
  };
  const closestObj = (o, x, z) => { let best = null, bd = Infinity; for (const c of tops(o)) { const q = closestOn(c, x, z); const d = Math.hypot(q[0] - x, q[2] - z); if (d < bd) { bd = d; best = q; } } return best; };
  let prevPt = startP; pushP(startP, false);
  const seqIdx = seq.map(x => x);
  for (let i = 0; i < seqIdx.length; i++) {
    const it = seqIdx[i], nx = seqIdx[i + 1];
    const afterCable = i > 0 && seqIdx[i - 1].isCable;
    if (it.pt) { pushP(it.pt, true); prevPt = it.pt; continue; }
    if (it.isCable) { const cc = it.cols[0]; pushP([cc.ax, cc.ay + cc.r, cc.az], false); pushP([cc.bx, cc.by + cc.r, cc.bz], false); prevPt = [cc.bx, cc.by + cc.r, cc.bz]; continue; }
    if (it.usePath) { it.wpath.forEach((q, k) => pushP(q.p, k === 0 ? !afterCable : q.jump)); prevPt = it.wpath[it.wpath.length - 1].p; continue; }
    const Lp = closestObj(it, prevPt[0], prevPt[2]); pushP(Lp, !afterCable); prevPt = Lp;
    if (nx) {
      let tgt = nx.pt ? nx.pt : nx.isCable ? [nx.cols[0].ax, 0, nx.cols[0].az] : nx.entryW();
      if (nx.isCable) { pushP([tgt[0], Lp[1], tgt[2]], false); prevPt = tgt; continue; }
      const Tp = closestObj(it, tgt[0], tgt[2]); if (Math.hypot(Tp[0] - Lp[0], Tp[2] - Lp[2]) > 0.6) { pushP(Tp, false); prevPt = Tp; }
    }
  }
  pushP(NW(-1.6, NB.H, 1.0), false);
  return { objs, start, startP, goalPos, goal, route, nb: NBo, halo };
}

function cabMesh(o, a, b, r = 0.18, color = 0x1d1d22) {
  const A = new THREE.Vector3(0, 0, 0), B = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const mid = A.clone().add(B).multiplyScalar(0.5);
  const curve = new THREE.CatmullRomCurve3([A, A.clone().lerp(B, 0.33), A.clone().lerp(B, 0.66), B]);
  const m = new THREE.Mesh(new THREE.TubeGeometry(curve, 40, r, 10), std(color, { roughness: .6 }));
  m.castShadow = true; m.receiveShadow = true; o.g.add(m);
  // plugs
  const plug = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.8, r * 1.8, 0.6, 16), std(0x888890, { metalness: .7, roughness: .3 }));
  plug.position.copy(B); plug.castShadow = true; o.g.add(plug);
}
