import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { World, collide, PR, PH } from './physics.js?v=1';
import { buildLevel, setAniso, tex, canvasTex } from './level.js?v=1';

const $ = (id) => document.getElementById(id);
const QA = location.search.includes('qa');
const isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
const isMobile = isTouch && Math.min(screen.width, screen.height) < 900;

/* ---------- renderer ---------- */
const canvas = $('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', preserveDrawingBuffer: QA });
let pr = Math.min(window.devicePixelRatio || 1, isMobile ? 2 : 2);
renderer.setPixelRatio(pr);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 0.95;
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
setAniso(Math.min(8, renderer.capabilities.getMaxAnisotropy()));

const scene = new THREE.Scene();
const HORIZON = new THREE.Color(0xc4def7);
scene.fog = new THREE.Fog(HORIZON, 90, 420);
const camera = new THREE.PerspectiveCamera(62, 1, 0.1, 900);
{ const pm = new THREE.PMREMGenerator(renderer); scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture; scene.environmentIntensity = 0.32; }

/* ---------- sky ---------- */
const SUN_DIR = new THREE.Vector3(-0.45, 0.62, 0.64).normalize();
{
  const sky = new THREE.Mesh(new THREE.SphereGeometry(600, 48, 24), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { sun: { value: SUN_DIR } },
    vertexShader: `varying vec3 vd; void main(){ vd = normalize(position); vec4 p = modelViewMatrix*vec4(position,1.); gl_Position = projectionMatrix*p; gl_Position.z = gl_Position.w; }`,
    fragmentShader: `varying vec3 vd; uniform vec3 sun;
      void main(){ float h = vd.y; vec3 zen = vec3(0.13,0.38,0.82), mid = vec3(0.33,0.60,0.93), hor = vec3(0.74,0.87,0.99), low = vec3(0.90,0.94,1.0);
        vec3 c = h > 0. ? mix(mix(hor, mid, smoothstep(0.0,0.12,h)), zen, smoothstep(0.12,0.75,h)) : mix(hor, low, smoothstep(0.,-0.3,h));
        float s = max(dot(vd, sun), 0.); c += vec3(1.0,0.85,0.6)*pow(s, 8.)*0.35 + vec3(1.,.95,.85)*pow(s, 400.)*2.5 + vec3(1.,.8,.55)*pow(s,2.)*0.08*(1.-smoothstep(0.,.4,h));
        gl_FragColor = vec4(c,1.); 
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  }));
  sky.renderOrder = -10; sky.frustumCulled = false; scene.add(sky); scene.userData.sky = sky;
}
const hemi = new THREE.HemisphereLight(0xb4d4ff, 0xe8c9ae, 0.55); scene.add(hemi);
const sun = new THREE.DirectionalLight(0xffeccc, 3.1);
sun.castShadow = true; const SM = isMobile ? 1536 : 2048; sun.shadow.mapSize.set(SM, SM);
const SC = sun.shadow.camera; SC.left = -26; SC.right = 26; SC.top = 26; SC.bottom = -26; SC.near = 1; SC.far = 140;
sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.035; sun.shadow.radius = 3;
scene.add(sun); scene.add(sun.target);

/* ---------- clouds ---------- */
function cloudTex(seed) {
  let s = seed * 9301 + 49297; const rnd = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
  return canvasTex(512, 320, (g, w, h) => {
    const puffs = []; for (let i = 0; i < 26; i++) { const t = rnd(); puffs.push([w * (0.15 + 0.7 * t), h * (0.62 - 0.32 * Math.sin(t * Math.PI) * rnd() - 0.05), 40 + 70 * Math.sin(t * Math.PI) * (0.6 + 0.4 * rnd())]); }
    // shadow layer
    for (const [x, y, r] of puffs) { const gr = g.createRadialGradient(x, y + r * 0.25, 0, x, y + r * 0.25, r); gr.addColorStop(0, 'rgba(178,198,228,0.9)'); gr.addColorStop(0.6, 'rgba(190,208,235,0.55)'); gr.addColorStop(1, 'rgba(200,215,240,0)'); g.fillStyle = gr; g.beginPath(); g.arc(x, y + r * 0.25, r, 0, 7); g.fill(); }
    for (const [x, y, r] of puffs) { const gr = g.createRadialGradient(x - r * 0.15, y - r * 0.3, 0, x, y, r * 0.95); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.55, 'rgba(250,252,255,0.85)'); gr.addColorStop(1, 'rgba(240,246,255,0)'); g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); }
  });
}
const cloudTexs = [1, 2, 3, 4].map(cloudTex);
const clouds = [];
{
  let s = 7; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const mk = (x, y, z, sc, op) => { const m = new THREE.SpriteMaterial({ map: cloudTexs[Math.floor(rnd() * 4)], transparent: true, depthWrite: false, opacity: op, fog: true }); const sp = new THREE.Sprite(m); sp.position.set(x, y, z); sp.scale.set(sc, sc * 0.62, 1); scene.add(sp); clouds.push({ sp, vx: (rnd() - .5) * 0.6, base: x }); return sp; };
  // cloud sea carpet: flat soft layers (seen from above) + distant puffs
  const flatG = new THREE.PlaneGeometry(1, 0.62);
  for (let i = 0; i < (isMobile ? 40 : 80); i++) { const a = rnd() * Math.PI * 2, r = Math.sqrt(rnd()) * 170; const m = new THREE.Mesh(flatG, new THREE.MeshBasicMaterial({ map: cloudTexs[Math.floor(rnd() * 4)], transparent: true, depthWrite: false, opacity: 0.95, fog: true })); m.rotation.set(-Math.PI / 2, 0, rnd() * 6.28); const sc = 26 + rnd() * 36; m.scale.set(sc, sc, 1); m.position.set(Math.cos(a) * r, -1.6 + rnd() * 1.2, Math.sin(a) * r); m.renderOrder = -2; scene.add(m); }
  for (let i = 0; i < (isMobile ? 26 : 40); i++) { const a = rnd() * Math.PI * 2, r = 70 + rnd() * 110; mk(Math.cos(a) * r, -2 + rnd() * 4, Math.sin(a) * r, 22 + rnd() * 26, 1); }
  // mid and high clouds around the route, kept away from the climb column
  for (let i = 0; i < (isMobile ? 30 : 60); i++) { const a = rnd() * Math.PI * 2, r = 60 + rnd() * 120; mk(Math.cos(a) * r, 8 + rnd() * 70, Math.sin(a) * r, 18 + rnd() * 34, 0.95); }
  for (let i = 0; i < 14; i++) { const a = rnd() * Math.PI * 2, r = 200 + rnd() * 120; mk(Math.cos(a) * r, 20 + rnd() * 60, Math.sin(a) * r, 70 + rnd() * 60, 0.9); }
}
// soft cloud floor plane (under the sprites)
{
  const t = canvasTex(512, 512, (g, w, h) => { const gr = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.7, 'rgba(244,249,255,.95)'); gr.addColorStop(1, 'rgba(230,240,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, w, h); });
  const m = new THREE.Mesh(new THREE.CircleGeometry(320, 64), new THREE.MeshBasicMaterial({ map: t, color: 0xf4f8ff, transparent: true, depthWrite: false }));
  m.rotation.x = -Math.PI / 2; m.position.y = -2.2; scene.add(m);
}

/* ---------- level ---------- */
await Promise.race([Promise.all([document.fonts.load('700 30px Silk'), document.fonts.load('400 30px Silk'), document.fonts.load('30px Geist')]), new Promise(r => setTimeout(r, 2500))]).catch(() => { });
const world = new World();
const L = buildLevel(scene, world);
const TOP = L.goalPos.y;

/* ---------- player ---------- */
const nullTex = tex('assets/null.png');
const SPR_H = 1.78, SPR_W = SPR_H * 392 / 1096;
const pgeo = new THREE.PlaneGeometry(SPR_W, SPR_H); pgeo.translate(0, SPR_H / 2, 0);
const pmat = new THREE.MeshBasicMaterial({ map: nullTex, transparent: true, alphaTest: 0.35, side: THREE.DoubleSide, fog: true });
const pivot = new THREE.Group(); scene.add(pivot);
const bodyG = new THREE.Group(); pivot.add(bodyG);
const sprite = new THREE.Mesh(pgeo, pmat); bodyG.add(sprite); sprite.renderOrder = 2;
// blob shadow
const blobT = canvasTex(128, 128, (g, w, h) => { const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64); gr.addColorStop(0, 'rgba(0,0,0,.55)'); gr.addColorStop(.6, 'rgba(0,0,0,.25)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(0, 0, w, h); });
const blob = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: blobT, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, fog: false }));
blob.rotation.x = -Math.PI / 2; scene.add(blob); blob.renderOrder = 1;

// dust particles
const dustT = canvasTex(64, 64, (g) => { const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,255,255,.95)'); gr.addColorStop(.5, 'rgba(250,248,240,.6)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); });
const dust = [];
for (let i = 0; i < 48; i++) { const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: dustT, transparent: true, depthWrite: false, opacity: 0 })); sp.visible = false; scene.add(sp); dust.push({ sp, life: 0, max: 1, v: new THREE.Vector3(), s0: 0.3, s1: 1 }); }
let dustI = 0;
function puff(x, y, z, n, power) {
  for (let i = 0; i < n; i++) {
    const d = dust[dustI++ % dust.length]; const a = Math.random() * Math.PI * 2, sp = (0.8 + Math.random() * 1.6) * power;
    d.sp.position.set(x + Math.cos(a) * 0.2, y + 0.08, z + Math.sin(a) * 0.2); d.v.set(Math.cos(a) * sp, 0.4 + Math.random() * 0.8 * power, Math.sin(a) * sp);
    d.life = d.max = 0.35 + Math.random() * 0.3; d.s0 = 0.25 + 0.15 * power; d.s1 = 0.8 + 0.6 * power; d.sp.visible = true;
  }
}

const P = { p: new THREE.Vector3(), v: new THREE.Vector3(), grounded: false, ground: null, coyote: 0, buffer: 0, jumpHeld: false, jumping: false, prev: new THREE.Vector3(), airMaxY: 0, lastGroundY: 0 };
const T = { RUN: 6.6, ACC: 46, DEC: 58, AIRACC: 20, JUMP: 12.3, G: 30, FALLG: 1.3, CUTG: 2.4, TERM: 40, COYOTE: 0.13, BUFFER: 0.15 };
const anim = { sy: 1, svy: 0, face: 1, faceS: 1, phase: 0, lean: 0, bob: 0, tilt: 0, landT: 0, step: 0 };

/* ---------- input ---------- */
const keys = new Set();
const inp = { x: 0, y: 0, jump: false };
let jumpPressed = false;
addEventListener('keydown', (e) => { if (e.repeat) { return; } keys.add(e.code); if (e.code === 'Space' || e.code === 'KeyK') { jumpPressed = true; inp.jump = true; } if (e.code === 'Escape' || e.code === 'KeyP') togglePause(); if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault(); });
addEventListener('keyup', (e) => { keys.delete(e.code); if (e.code === 'Space' || e.code === 'KeyK') inp.jump = false; });
addEventListener('blur', () => { keys.clear(); inp.jump = false; joy.id = null; });
const cam = { yaw: 0, pitch: 0.3, dist: 6.3, curDist: 6.3, tgt: new THREE.Vector3(), lastLook: -10 };
// mouse drag look
let drag = null;
canvas.addEventListener('pointerdown', (e) => { if (e.pointerType === 'mouse') { drag = { x: e.clientX, y: e.clientY }; canvas.setPointerCapture(e.pointerId); } });
addEventListener('pointermove', (e) => { if (drag && e.pointerType === 'mouse') { look(e.clientX - drag.x, e.clientY - drag.y, 0.0052); drag.x = e.clientX; drag.y = e.clientY; } });
addEventListener('pointerup', (e) => { if (e.pointerType === 'mouse') drag = null; });
canvas.addEventListener('wheel', (e) => { cam.dist = Math.max(4, Math.min(12, cam.dist + e.deltaY * 0.005)); }, { passive: true });
function look(dx, dy, k) { cam.yaw -= dx * k; cam.pitch = Math.max(-0.35, Math.min(1.25, cam.pitch + dy * k)); cam.lastLook = now; }
// touch: left half joystick, right half look
const joy = { id: null, ox: 0, oy: 0, x: 0, y: 0 }; const lookT = { id: null, x: 0, y: 0 };
const joyBase = $('joyBase'), joyKnob = $('joyKnob'), btnJump = $('btnJump');
function tstart(e) {
  for (const t of e.changedTouches) {
    if (t.target === btnJump) continue;
    if (t.clientX < innerWidth * 0.45 && joy.id === null) { joy.id = t.identifier; joy.ox = t.clientX; joy.oy = t.clientY; joy.x = joy.y = 0; joyBase.style.left = t.clientX + 'px'; joyBase.style.top = t.clientY + 'px'; joyBase.classList.add('on'); joyKnob.style.transform = ''; }
    else if (lookT.id === null) { lookT.id = t.identifier; lookT.x = t.clientX; lookT.y = t.clientY; }
  }
}
function tmove(e) {
  for (const t of e.changedTouches) {
    if (t.identifier === joy.id) { let dx = t.clientX - joy.ox, dy = t.clientY - joy.oy; const m = Math.hypot(dx, dy), R = 52; if (m > R) { dx *= R / m; dy *= R / m; } joy.x = dx / R; joy.y = dy / R; joyKnob.style.transform = `translate(${dx}px,${dy}px)`; }
    else if (t.identifier === lookT.id) { look(t.clientX - lookT.x, t.clientY - lookT.y, 0.0075); lookT.x = t.clientX; lookT.y = t.clientY; }
  }
  if (state === 'play') e.preventDefault();
}
function tend(e) { for (const t of e.changedTouches) { if (t.identifier === joy.id) { joy.id = null; joy.x = joy.y = 0; joyBase.classList.remove('on'); } if (t.identifier === lookT.id) lookT.id = null; } }
const touchLayer = $('touch');
for (const el of [canvas, touchLayer]) { el.addEventListener('touchstart', tstart, { passive: true }); el.addEventListener('touchmove', tmove, { passive: false }); el.addEventListener('touchend', tend); el.addEventListener('touchcancel', tend); }
btnJump.addEventListener('touchstart', (e) => { e.preventDefault(); jumpPressed = true; inp.jump = true; btnJump.classList.add('down'); }, { passive: false });
btnJump.addEventListener('touchend', (e) => { e.preventDefault(); inp.jump = false; btnJump.classList.remove('down'); }, { passive: false });
btnJump.addEventListener('touchcancel', () => { inp.jump = false; btnJump.classList.remove('down'); });
btnJump.addEventListener('mousedown', () => { jumpPressed = true; inp.jump = true; }); btnJump.addEventListener('mouseup', () => { inp.jump = false; });

/* ---------- audio (tiny synth) ---------- */
let ac = null, soundOn = localStorage.getItem('nou_snd') !== '0';
function blip(f0, f1, dur, vol = 0.08, type = 'square') {
  if (!soundOn) return; try { ac = ac || new (window.AudioContext || window.webkitAudioContext)(); if (ac.state === 'suspended') ac.resume(); const t = ac.currentTime, o = ac.createOscillator(), g = ac.createGain(); o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); o.connect(g).connect(ac.destination); o.start(t); o.stop(t + dur + 0.02); } catch (e) { }
}

/* ---------- state ---------- */
let state = 'title', now = 0, runTime = 0, best = parseFloat(localStorage.getItem('nou_best') || '0'), falls = 0, won = false;
const bestTime = () => parseFloat(localStorage.getItem('nou_bt') || '0');
function spawn() {
  P.p.set(...L.startP); P.prev.copy(P.p); P.v.set(0, 0, 0); P.grounded = true; P.ground = null; P.airMaxY = P.p.y; P.lastGroundY = P.p.y;
  const g = L.objs[1].entryW(); cam.yaw = Math.atan2(P.p.x - g[0], P.p.z - g[2]); cam.pitch = 0.3; cam.tgt.set(P.p.x, P.p.y + 1.35, P.p.z); cam.curDist = cam.dist;
  runTime = 0; falls = 0; won = false;
}
spawn();
function setState(s) {
  state = s;
  $('scrStart').classList.toggle('hidden', s !== 'title'); $('scrPause').classList.toggle('hidden', s !== 'pause'); $('scrWin').classList.toggle('hidden', s !== 'win');
  $('hud').classList.toggle('hidden', s === 'title'); $('touch').classList.toggle('hidden', !(isTouch && s === 'play'));
}
function togglePause() { if (state === 'play') setState('pause'); else if (state === 'pause') setState('play'); }
$('ctlDesk').classList.toggle('hidden', isTouch); $('ctlTouch').classList.toggle('hidden', !isTouch);
$('btnPlay').onclick = () => { blip(440, 880, 0.12); setState('play'); };
$('btnResume').onclick = () => setState('play');
$('btnRestart').onclick = () => { spawn(); setState('play'); };
$('btnAgain').onclick = () => { spawn(); setState('play'); };
$('btnPause').onclick = () => togglePause();
const sndBtn = $('btnSound'); const sndLbl = () => sndBtn.textContent = 'sound: ' + (soundOn ? 'on' : 'off'); sndLbl();
sndBtn.onclick = () => { soundOn = !soundOn; localStorage.setItem('nou_snd', soundOn ? '1' : '0'); sndLbl(); };
let toastT = 0; function toast(msg, dur = 1.6) { const el = $('toast'); el.textContent = msg; el.classList.add('on'); toastT = dur; }

/* ---------- autopilot (QA) ---------- */
const AP = { on: false, i: 0, log: [], stuck: 0, lastProg: 0, fails: 0 };
function autopilot(dt) {
  const R = L.route; if (AP.i >= R.length) return { x: 0, z: 0, jump: false };
  const tg = R[AP.i]; const tp = tg.p;
  const dx = tp[0] - P.p.x, dz = tp[2] - P.p.z, dh = Math.hypot(dx, dz), dy = tp[1] - P.p.y;
  let wx = 0, wz = 0, jump = false;
  if (P.grounded) {
    if (dh < 0.35 && Math.abs(dy) < 0.5) { AP.i++; return autopilot(dt); }
    wx = dx / (dh || 1); wz = dz / (dh || 1);
    let sp = Math.min(1, dh / 1.2 + 0.25);
    if (tg.jump && dy > -0.6) {
      // jump when at the edge of current support or close enough horizontally
      const ahead = world.groundBelow(P.p.x + wx * 0.45, P.p.z + wz * 0.45, P.p.y + 0.05);
      const atEdge = ahead.y < P.p.y - 0.3;
      const blocked = Math.hypot(P.v.x, P.v.z) < 1.0 && AP.moveT > 0.25;
      if (atEdge || blocked || (dh < 2.6 && dy > 0.35)) jump = true;
    } else if (tg.jump && dy <= -0.6) {
      const ahead = world.groundBelow(P.p.x + wx * 0.45, P.p.z + wz * 0.45, P.p.y + 0.05); if (ahead.y < P.p.y - 0.3 && dh < 4.5) jump = true;
    }
    wx *= sp; wz *= sp; AP.moveT = (AP.moveT || 0) + dt;
  } else { AP.moveT = 0;
    // ballistic steering: reach target horizontally when we come down to its height
    const g = T.G * (P.v.y < 0 ? T.FALLG : 1); const vy = P.v.y, h = P.p.y - tp[1];
    const disc = vy * vy + 2 * g * h; let tl = disc > 0 ? (vy + Math.sqrt(disc)) / g : 0.25; tl = Math.max(0.12, tl);
    const wantX = dx / tl, wantZ = dz / tl; const m = Math.hypot(wantX, wantZ), cap = T.RUN;
    const k = m > cap ? cap / m : 1; const ex = wantX * k - P.v.x, ez = wantZ * k - P.v.z;
    const em = Math.hypot(ex, ez); wx = em > 0.05 ? ex / Math.max(em, 1) : 0; wz = em > 0.05 ? ez / Math.max(em, 1) : 0;
    jump = P.v.y > 0;
    if (P.grounded === false && dh < 0.45 && Math.abs(dy) < 0.4) { }
  }
  return { x: wx, z: wz, jump };
}

/* ---------- simulation ---------- */
const FIX = 1 / 120;
let acc = 0;
const camFwd = new THREE.Vector3(), camRight = new THREE.Vector3();
let landedEvt = null;
function stepSim(dt) {
  // input -> world wish
  let ix = 0, iy = 0, jumpHeld = inp.jump;
  if (keys.has('KeyW') || keys.has('ArrowUp')) iy -= 1; if (keys.has('KeyS') || keys.has('ArrowDown')) iy += 1;
  if (keys.has('KeyA') || keys.has('ArrowLeft')) ix -= 1; if (keys.has('KeyD') || keys.has('ArrowRight')) ix += 1;
  if (joy.id !== null) { ix += joy.x; iy += joy.y; }
  let m = Math.hypot(ix, iy); if (m > 1) { ix /= m; iy /= m; m = 1; }
  const sy = Math.sin(cam.yaw), cy = Math.cos(cam.yaw);
  // camera looks toward -z rotated by yaw: forward = (-sin, -cos)
  let wx = ix * cy - iy * sy * 1, wz = -ix * sy - iy * cy;
  wx = ix * cy + iy * sy; wz = -ix * sy + iy * cy;
  if (AP.on) { const a = autopilot(dt); wx = a.x; wz = a.z; if (a.jump && !P.apHeld) jumpPressed = true; P.apHeld = a.jump; jumpHeld = a.jump; m = Math.hypot(wx, wz); }
  if (jumpPressed) { P.buffer = T.BUFFER; jumpPressed = false; }
  // horizontal accel
  const tx = wx * T.RUN, tz = wz * T.RUN;
  const rate = P.grounded ? (m > 0.05 ? T.ACC : T.DEC) : T.AIRACC * (m > 0.05 ? 1 : 0.35);
  let ddx = tx - P.v.x, ddz = tz - P.v.z; const dl = Math.hypot(ddx, ddz), mx = rate * dt;
  if (dl > mx) { ddx *= mx / dl; ddz *= mx / dl; } P.v.x += ddx; P.v.z += ddz;
  // jump
  P.coyote = P.grounded ? T.COYOTE : Math.max(0, P.coyote - dt); P.buffer = Math.max(0, P.buffer - dt);
  if (P.buffer > 0 && P.coyote > 0) {
    P.v.y = T.JUMP; P.grounded = false; P.coyote = 0; P.buffer = 0; P.jumping = true; P.ground = null;
    anim.svy += 7.5; puff(P.p.x, P.p.y, P.p.z, 5, 0.6); blip(320, 640, 0.1, 0.05);
  }
  // gravity
  let g = T.G; if (P.v.y < 0) g *= T.FALLG; else if (P.jumping && !jumpHeld) g *= T.CUTG;
  P.v.y = Math.max(-T.TERM, P.v.y - g * dt);
  if (P.v.y <= 0) P.jumping = false;
  // moving platform carry (spinning CD)
  if (P.grounded && P.ground && P.ground.spin) { const c = P.ground, a = -c.spin * dt, dx = P.p.x - c.x, dz = P.p.z - c.z, ca = Math.cos(a), sa = Math.sin(a); P.p.x = c.x + dx * ca + dz * sa; P.p.z = c.z - dx * sa + dz * ca; }
  const prevY = P.p.y; const impactV = P.v.y;
  P.prev.copy(P.p);
  P.p.addScaledVector(P.v, dt);
  const r = collide(world, P, prevY, dt);
  const wasG = P.grounded;
  P.grounded = !!r.ground; P.ground = r.ground;
  if (!P.grounded) P.airMaxY = Math.max(P.airMaxY, P.p.y);
  if (r.landed && !wasG) {
    const drop = P.airMaxY - P.p.y; landedEvt = { v: -impactV, drop };
    if (drop > 9) { falls++; toast(`fell ${drop.toFixed(0)} m`); }
    P.airMaxY = P.p.y; P.lastGroundY = P.p.y;
  }
  if (P.grounded) P.airMaxY = P.p.y;
  if (state === 'play') runTime += dt;
}

/* ---------- camera ---------- */
const CAM_MIN = 2.6; const fadeSet = new Set(); const fading = new Map();
function applyFades(dt) {
  for (const o of fadeSet) if (!fading.has(o)) { const mats = []; o.g.traverse(m => { if (m.isMesh) { for (const mm of (Array.isArray(m.material) ? m.material : [m.material])) mats.push({ m: mm, t: mm.transparent, o: mm.opacity, d: mm.depthWrite }); } }); fading.set(o, { mats, a: 1 }); }
  for (const [o, f] of fading) {
    const target = fadeSet.has(o) ? 0.28 : 1; f.a += (target - f.a) * (1 - Math.exp(-dt * 10));
    for (const r of f.mats) { r.m.transparent = true; r.m.opacity = r.o * f.a; r.m.depthWrite = f.a > 0.95 ? r.d : false; }
    if (target === 1 && f.a > 0.985) { for (const r of f.mats) { r.m.transparent = r.t; r.m.opacity = r.o; r.m.depthWrite = r.d; } fading.delete(o); }
  }
}
const tmpV = new THREE.Vector3();
function updateCamera(dt, rp) {
  // auto-follow yaw on touch when not looking
  const sp = Math.hypot(P.v.x, P.v.z);
  if (now - cam.lastLook > 1.4 && sp > 2 && P.grounded && !drag) {
    const want = Math.atan2(-P.v.x, -P.v.z); let d = want - cam.yaw; d = Math.atan2(Math.sin(d), Math.cos(d));
    if (Math.abs(d) < 2.4) cam.yaw += d * (1 - Math.exp(-dt * (isTouch ? 0.9 : 0.6))) * Math.min(1, sp / T.RUN);
  }
  const k = 1 - Math.exp(-dt * 12), kv = 1 - Math.exp(-dt * (P.grounded ? 8 : 4.5));
  cam.tgt.x += (rp.x - cam.tgt.x) * k; cam.tgt.z += (rp.z - cam.tgt.z) * k; cam.tgt.y += (rp.y + 1.35 - cam.tgt.y) * kv;
  const cp = Math.cos(cam.pitch), dir = tmpV.set(Math.sin(cam.yaw) * cp, Math.sin(cam.pitch), Math.cos(cam.yaw) * cp);
  let want = cam.dist; fadeSet.clear();
  for (let k = 0; k < 4; k++) {
    const hit = world.ray(cam.tgt.x, cam.tgt.y, cam.tgt.z, dir.x, dir.y, dir.z, cam.dist + 0.4, fadeSet);
    if (hit >= cam.dist + 0.4) break;
    if (hit - 0.4 < CAM_MIN && world.rayHit && world.rayHit.obj) { fadeSet.add(world.rayHit.obj); continue; }
    want = Math.max(CAM_MIN, hit - 0.4); break;
  }
  applyFades(dt);
  cam.curDist += (want - cam.curDist) * (want < cam.curDist ? 1 - Math.exp(-dt * 25) : 1 - Math.exp(-dt * 3));
  camera.position.copy(cam.tgt).addScaledVector(dir, cam.curDist);
  if (camera.position.y < 0.6) camera.position.y = 0.6;
  if (cam.dip) { cam.dip *= Math.exp(-dt * 7); if (cam.dip < 0.002) cam.dip = 0; camera.position.y -= cam.dip; }
  camera.lookAt(cam.tgt);
}

/* ---------- character animation ---------- */
function updateAnim(dt, rp) {
  pivot.position.copy(rp);
  pivot.rotation.y = cam.yaw;
  camRight.set(Math.cos(cam.yaw), 0, -Math.sin(cam.yaw));
  const sp = Math.hypot(P.v.x, P.v.z), sv = P.v.x * camRight.x + P.v.z * camRight.z;
  if (sv > 0.8) anim.face = 1; else if (sv < -0.8) anim.face = -1;
  anim.faceS += (anim.face - anim.faceS) * (1 - Math.exp(-dt * 16));
  const fs = Math.sign(anim.faceS || 1) * Math.max(0.18, Math.abs(anim.faceS));
  // landing squash
  if (landedEvt) { const v = landedEvt.v; anim.svy -= Math.min(9, 1.5 + v * 0.42); const n = Math.min(14, 4 + Math.floor(v * 0.6)); puff(P.p.x, P.p.y, P.p.z, n, Math.min(1.6, 0.5 + v / 14)); if (v > 4) blip(160, 70, 0.09, 0.06, 'triangle'); if (v > 10) cam.dip = Math.min(0.35, (v - 10) * 0.02); landedEvt = null; }
  // spring
  anim.svy += (-(anim.sy - 1) * 240 - anim.svy * 18) * dt; anim.sy += anim.svy * dt; anim.sy = Math.max(0.7, Math.min(1.32, anim.sy));
  let sy = anim.sy, bob = 0, tilt = 0;
  const run = P.grounded ? Math.min(1, sp / T.RUN) : 0;
  if (P.grounded && sp > 0.4) {
    const prevPh = anim.phase; anim.phase += dt * (8 + sp * 1.25);
    bob = Math.abs(Math.sin(anim.phase)) * 0.085 * run; tilt = Math.sin(anim.phase) * 0.055 * run;
    sy *= 1 - 0.035 * run * Math.abs(Math.cos(anim.phase));
    if (Math.floor(prevPh / Math.PI) !== Math.floor(anim.phase / Math.PI) && run > 0.6) { puff(P.p.x, P.p.y, P.p.z, 1, 0.35); }
  } else if (!P.grounded) { sy *= 1 + Math.max(-0.06, Math.min(0.08, P.v.y * 0.006)); anim.phase = 0; }
  // lean into lateral velocity
  const leanT = -Math.max(-1, Math.min(1, sv / T.RUN)) * 0.1; anim.lean += (leanT - anim.lean) * (1 - Math.exp(-dt * 10));
  const sx = 1 / Math.sqrt(sy);
  bodyG.position.y = bob; bodyG.rotation.z = anim.lean + tilt;
  sprite.scale.set(sx * fs, sy, 1);
  // blob shadow
  const gb = world.groundBelow(rp.x, rp.z, rp.y + 0.05); const hgt = rp.y - gb.y;
  blob.position.set(rp.x, gb.y + 0.03, rp.z); const bs = Math.max(0.3, 1.0 - hgt * 0.04) * (0.9 + 0.1 * (2 - sy)); blob.scale.set(bs * 1.1, bs * 0.9, 1); blob.material.opacity = Math.max(0.15, 1 - hgt * 0.035);
  // dust
  for (const d of dust) { if (d.life <= 0) continue; d.life -= dt; const t = 1 - d.life / d.max; d.sp.position.addScaledVector(d.v, dt); d.v.multiplyScalar(1 - dt * 5); d.v.y -= dt * 0.6; const s = d.s0 + (d.s1 - d.s0) * t; d.sp.scale.set(s, s, 1); d.sp.material.opacity = (1 - t) * 0.75; if (d.life <= 0) d.sp.visible = false; }
}

/* ---------- HUD ---------- */
const hNow = $('hNow'), hBest = $('hBest'), hTime = $('hTime'), mFill = $('meterFill'), mDot = $('meterDot'), mBest = $('meterBest');
let hudAcc = 0;
function fmtT(t) { const m = Math.floor(t / 60), s = Math.floor(t % 60); return `${m}:${String(s).padStart(2, '0')}`; }
function updateHud(dt) {
  const h = Math.max(0, P.p.y);
  if (h > best && state === 'play') { best = h; }
  hudAcc += dt; if (hudAcc > 0.1) { hudAcc = 0; hNow.firstChild.nodeValue = h.toFixed(1); hBest.textContent = `best ${best.toFixed(1)} m · goal ${TOP.toFixed(0)} m`; hTime.textContent = fmtT(runTime); localStorage.setItem('nou_best', best.toFixed(2)); }
  const f = Math.min(1, h / TOP); mFill.style.height = (f * 100) + '%'; mDot.style.top = ((1 - f) * 100) + '%'; mBest.style.bottom = (Math.min(1, best / TOP) * 100) + '%';
  if (toastT > 0) { toastT -= dt; if (toastT <= 0) $('toast').classList.remove('on'); }
}

/* ---------- goal ---------- */
function checkGoal() {
  if (won) return; const gp = L.goalPos; const dx = P.p.x - gp.x, dz = P.p.z - gp.z;
  if (P.p.y > gp.y - 0.3 && Math.hypot(dx, dz) < 3.4) {
    won = true; blip(523, 1046, 0.25, 0.08); setTimeout(() => blip(659, 1318, 0.3, 0.07), 140); setTimeout(() => blip(784, 1568, 0.4, 0.07), 280);
    const bt = bestTime(); if (!bt || runTime < bt) localStorage.setItem('nou_bt', runTime.toFixed(2));
    $('winStats').innerHTML = `top reached: <b>${TOP.toFixed(0)} m</b><br>time: <b>${fmtT(runTime)}</b> · falls: <b>${falls}</b><br>best time: <b>${fmtT(bestTime())}</b>`;
    for (let i = 0; i < 4; i++) puff(P.p.x, P.p.y + 0.5, P.p.z, 10, 1.6);
    setTimeout(() => setState('win'), QA ? 0 : 900);
  }
}

/* ---------- main loop ---------- */
function resize() { const w = innerWidth, h = innerHeight; renderer.setSize(w, h, false); camera.aspect = w / h; camera.fov = w < h ? 70 : 60; camera.updateProjectionMatrix(); }
addEventListener('resize', resize); resize();
let last = performance.now(), ftAvg = 16, ftN = 0, frames = 0, qaFt = [];
const rp = new THREE.Vector3();
function frame(t) {
  if (!manualDt) requestAnimationFrame(frame);
  let dt = Math.min(0.1, (t - last) / 1000); last = t; if (manualDt) { if (!manualGo) return; manualGo = false; dt = manualDt; } now += dt; frames++;
  ftAvg += (dt * 1000 - ftAvg) * 0.05; if (QA) qaFt.push(dt * 1000);
  // adaptive resolution
  if (++ftN > 120) { ftN = 0; if (ftAvg > 21 && pr > 1.25) { pr = Math.max(1.25, pr - 0.25); renderer.setPixelRatio(pr); resize(); } }
  const simDt = (state === 'play' || state === 'win') ? dt * (QA_SPEED) : 0;
  acc += simDt; let n = 0;
  while (acc >= FIX && n < 40) { stepSim(FIX); acc -= FIX; n++; if (state === 'play') checkGoal(); }
  if (n >= 40) acc = 0;
  const a = acc / FIX; rp.lerpVectors(P.prev, P.p, Math.min(1, a));
  if (state === 'title') { cam.yaw += dt * 0.08; }
  if (!freeCam) updateCamera(dt, rp); else { camera.position.set(...freeCam[0]); camera.lookAt(...freeCam[1]); } updateAnim(dt, rp); updateHud(dt);
  for (const o of L.objs) if (o.anim) o.anim(now);
  for (const c of clouds) { c.sp.position.x = c.base + Math.sin(now * 0.02 + c.base) * 6 * c.vx; }
  L.halo.material.opacity = 0.09 + 0.05 * Math.sin(now * 2);
  sun.position.copy(cam.tgt).addScaledVector(SUN_DIR, 60); sun.target.position.copy(cam.tgt);
  renderer.render(scene, camera);
}
let QA_SPEED = 1; let freeCam = null; let manualDt = 0, manualGo = false;
requestAnimationFrame((t) => { last = t; frame(t); });
setState('title');
const ld = $('loading'); ld.style.opacity = 0; setTimeout(() => ld.remove(), 450);

/* ---------- QA hooks ---------- */
window.__nou = {
  P, L, world, T, cam, AP, renderer,
  play() { setState('play'); },
  ap(on = true, speed = 1) { AP.on = on; AP.i = 0; QA_SPEED = speed; },
  state: () => state, won: () => won,
  info() { return { renderer: renderer.info.render, mem: renderer.info.memory, pr, ftAvg }; },
  ft() { const a = qaFt; qaFt = []; return a; },
  teleport(i, face = true) { const r = L.route[i]; P.p.set(r.p[0], r.p[1] + 0.05, r.p[2]); P.prev.copy(P.p); P.v.set(0, 0, 0); AP.i = i + 1; cam.tgt.set(P.p.x, P.p.y + 1.35, P.p.z); if (face) { let j = i + 1; while (j < L.route.length - 1 && Math.hypot(L.route[j].p[0] - r.p[0], L.route[j].p[2] - r.p[2]) < 2.5) j++; const n = L.route[Math.min(j, L.route.length - 1)].p; cam.yaw = Math.atan2(r.p[0] - n[0], r.p[2] - n[2]); } },
  manual(dt) { manualDt = dt; }, stepFrame() { manualGo = true; frame(performance.now()); },
  setYaw(y) { cam.yaw = y; }, keys, inp, free(a, b) { freeCam = a ? [a, b] : null; },
};
