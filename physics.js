// Collision world: yaw-boxes, vertical cylinders, spheres, rails (walk-only cables).
export const PR = 0.32, PH = 1.65, STEP = 0.42, SUPPORT = 0.33;
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;

export class World {
  constructor() { this.cols = []; this.floorY = 0; this.bound = 95; }
  add(c) {
    // compute world AABB for broadphase
    if (c.t === 'box') {
      const ex = Math.abs(c.c) * c.hx + Math.abs(c.s) * c.hz, ez = Math.abs(c.s) * c.hx + Math.abs(c.c) * c.hz;
      c.min = [c.x - ex, c.y - c.hy, c.z - ez]; c.max = [c.x + ex, c.y + c.hy, c.z + ez];
    } else if (c.t === 'cyl') {
      c.min = [c.x - c.r, c.y0, c.z - c.r]; c.max = [c.x + c.r, c.y1, c.z + c.r];
    } else if (c.t === 'sph') {
      c.min = [c.x - c.r, c.y - c.r, c.z - c.r]; c.max = [c.x + c.r, c.y + c.r, c.z + c.r];
    } else if (c.t === 'rail') {
      const r = c.r + 0.5;
      c.min = [Math.min(c.ax, c.bx) - r, Math.min(c.ay, c.by) - c.r, Math.min(c.az, c.bz) - r];
      c.max = [Math.max(c.ax, c.bx) + r, Math.max(c.ay, c.by) + c.r, Math.max(c.az, c.bz) + r];
    }
    this.cols.push(c); return c;
  }
  near(x0, y0, z0, x1, y1, z1, out) {
    out.length = 0;
    for (const c of this.cols) {
      if (c.max[0] < x0 || c.min[0] > x1 || c.max[1] < y0 || c.min[1] > y1 || c.max[2] < z0 || c.min[2] > z1) continue;
      out.push(c);
    }
    return out;
  }
  // highest walkable surface at (x,z) at or below y (for blob shadow / tests)
  groundBelow(x, z, y) {
    let best = this.floorY, bc = null;
    for (const c of this.cols) {
      if (c.min[0] > x + .01 || c.max[0] < x - .01 || c.min[2] > z + .01 || c.max[2] < z - .01) continue;
      const t = surfaceAt(c, x, z, 0.0);
      if (t !== null && t <= y + 0.05 && t > best) { best = t; bc = c; }
    }
    return { y: best, c: bc };
  }
  // ray cast for camera (returns distance or Infinity); ignores rails
  ray(ox, oy, oz, dx, dy, dz, maxT, ignore) {
    let best = maxT; this.rayHit = null;
    for (const c of this.cols) {
      if (c.t === 'rail' || c.noCam || (ignore && ignore.has(c.obj))) continue;
      let t = Infinity;
      if (c.t === 'box') t = rayBox(c, ox, oy, oz, dx, dy, dz);
      else if (c.t === 'cyl') t = rayCyl(c, ox, oy, oz, dx, dy, dz);
      else if (c.t === 'sph') t = raySph(c, ox, oy, oz, dx, dy, dz);
      if (t < best) { best = t; this.rayHit = c; }
    }
    return best;
  }
}

// local coords helpers (matches three.js rotation.y)
function toLocal(c, x, z) { const dx = x - c.x, dz = z - c.z; return [dx * c.c - dz * c.s, dx * c.s + dz * c.c]; }
function toWorldDir(c, lx, lz) { return [lx * c.c + lz * c.s, -lx * c.s + lz * c.c]; }

export function surfaceAt(c, x, z, margin) {
  if (c.t === 'box') { const [lx, lz] = toLocal(c, x, z); return (Math.abs(lx) <= c.hx + margin && Math.abs(lz) <= c.hz + margin) ? c.y + c.hy : null; }
  if (c.t === 'cyl') { const dx = x - c.x, dz = z - c.z; return dx * dx + dz * dz <= (c.r + margin) ** 2 ? c.y1 : null; }
  if (c.t === 'sph') { const dx = x - c.x, dz = z - c.z, d2 = dx * dx + dz * dz, lim = c.r * 0.72; return d2 <= lim * lim ? c.y + Math.sqrt(c.r * c.r - d2) : null; }
  if (c.t === 'rail') { const q = railProj(c, x, z); return q.d <= c.r + c.tol + margin ? q.y + c.r : null; }
  return null;
}
function railProj(c, x, z) {
  const ex = c.bx - c.ax, ez = c.bz - c.az, L2 = ex * ex + ez * ez;
  let t = L2 > 0 ? ((x - c.ax) * ex + (z - c.az) * ez) / L2 : 0; t = clamp(t, 0, 1);
  const px = c.ax + ex * t, pz = c.az + ez * t;
  return { t, d: Math.hypot(x - px, z - pz), y: c.ay + (c.by - c.ay) * t };
}

function rayBox(c, ox, oy, oz, dx, dy, dz) {
  const [lox, loz] = toLocal(c, ox, oz);
  const ldx = dx * c.c - dz * c.s, ldz = dx * c.s + dz * c.c;
  const o = [lox, oy - c.y, loz], d = [ldx, dy, ldz], h = [c.hx, c.hy, c.hz];
  let t0 = -Infinity, t1 = Infinity;
  for (let i = 0; i < 3; i++) {
    if (Math.abs(d[i]) < 1e-9) { if (o[i] < -h[i] || o[i] > h[i]) return Infinity; continue; }
    let a = (-h[i] - o[i]) / d[i], b = (h[i] - o[i]) / d[i]; if (a > b) [a, b] = [b, a];
    if (a > t0) t0 = a; if (b < t1) t1 = b; if (t0 > t1) return Infinity;
  }
  return t0 >= 0 ? t0 : (t1 >= 0 ? 0 : Infinity);
}
function rayCyl(c, ox, oy, oz, dx, dy, dz) {
  const fx = ox - c.x, fz = oz - c.z, a = dx * dx + dz * dz;
  let best = Infinity;
  if (a > 1e-9) {
    const b = 2 * (fx * dx + fz * dz), cc = fx * fx + fz * fz - c.r * c.r, disc = b * b - 4 * a * cc;
    if (disc >= 0) { const s = Math.sqrt(disc); for (const t of [(-b - s) / (2 * a), (-b + s) / (2 * a)]) { if (t >= 0) { const y = oy + dy * t; if (y >= c.y0 && y <= c.y1) { best = Math.min(best, t); break; } } } }
  }
  for (const py of [c.y0, c.y1]) { if (Math.abs(dy) > 1e-9) { const t = (py - oy) / dy; if (t >= 0) { const x = fx + dx * t, z = fz + dz * t; if (x * x + z * z <= c.r * c.r) best = Math.min(best, t); } } }
  return best;
}
function raySph(c, ox, oy, oz, dx, dy, dz) {
  const fx = ox - c.x, fy = oy - c.y, fz = oz - c.z, b = fx * dx + fy * dy + fz * dz, cc = fx * fx + fy * fy + fz * fz - c.r * c.r, disc = b * b - cc;
  if (disc < 0) return Infinity; const t = -b - Math.sqrt(disc); return t >= 0 ? t : Infinity;
}

const tmp = [];
// Player body: p feet position {x,y,z}, v velocity. Returns contact info.
export function collide(world, P, prevY, dt) {
  const p = P.p, v = P.v;
  world.near(p.x - 1.5, p.y - 1.5, p.z - 1.5, p.x + 1.5, p.y + PH + 1.5, p.z + 1.5, tmp);
  let ground = null, gy = -Infinity, landed = false;
  const wasG = P.grounded;
  // horizontal wall resolution first (2 passes), then vertical support
  for (let pass = 0; pass < 2; pass++) {
    for (const c of tmp) {
      if (c.t === 'rail') continue;
      if (c.t === 'box') {
        const top = c.y + c.hy, bot = c.y - c.hy;
        if (p.y >= top - 1e-4 || p.y + PH <= bot) continue;
        const [lx, lz] = toLocal(c, p.x, p.z);
        const qx = clamp(lx, -c.hx, c.hx), qz = clamp(lz, -c.hz, c.hz), ddx = lx - qx, ddz = lz - qz, d2 = ddx * ddx + ddz * ddz;
        if (d2 >= PR * PR) continue;
        const sup = Math.abs(lx) <= c.hx + SUPPORT && Math.abs(lz) <= c.hz + SUPPORT;
        // landing / step-up handled in vertical phase
        if (sup && (prevY >= top - 0.06 || (wasG && top - p.y <= STEP))) continue;
        if (prevY + PH <= bot + 0.06 && v.y > 0) { p.y = bot - PH; v.y = 0; continue; }
        let nx, nz, pen;
        if (d2 > 1e-10) { const d = Math.sqrt(d2); nx = ddx / d; nz = ddz / d; pen = PR - d; }
        else { const px = c.hx - Math.abs(lx), pz = c.hz - Math.abs(lz); if (px < pz) { nx = Math.sign(lx) || 1; nz = 0; pen = px + PR; } else { nx = 0; nz = Math.sign(lz) || 1; pen = pz + PR; } }
        const [wx, wz] = toWorldDir(c, nx, nz);
        p.x += wx * pen; p.z += wz * pen;
        const vn = v.x * wx + v.z * wz; if (vn < 0) { v.x -= wx * vn; v.z -= wz * vn; }
      } else if (c.t === 'cyl') {
        if (p.y >= c.y1 - 1e-4 || p.y + PH <= c.y0) continue;
        const dx = p.x - c.x, dz = p.z - c.z, d = Math.hypot(dx, dz);
        if (d >= c.r + PR) continue;
        const sup = d <= c.r + SUPPORT;
        if (sup && (prevY >= c.y1 - 0.06 || (wasG && c.y1 - p.y <= STEP))) continue;
        if (prevY + PH <= c.y0 + 0.06 && v.y > 0) { p.y = c.y0 - PH; v.y = 0; continue; }
        const nx = d > 1e-6 ? dx / d : 1, nz = d > 1e-6 ? dz / d : 0, pen = c.r + PR - d;
        p.x += nx * pen; p.z += nz * pen;
        const vn = v.x * nx + v.z * nz; if (vn < 0) { v.x -= nx * vn; v.z -= nz * vn; }
      } else if (c.t === 'sph') {
        const dx = p.x - c.x, dz = p.z - c.z, d = Math.hypot(dx, dz);
        if (d >= c.r + PR) continue;
        const hy = clamp(c.y, p.y, p.y + PH), dyy = hy - c.y;
        if (Math.abs(dyy) >= c.r) continue;
        const rr = Math.sqrt(c.r * c.r - dyy * dyy);
        if (d >= rr + PR * 0.6) continue;
        const lim = c.r * 0.72;
        if (d <= lim) { const top = c.y + Math.sqrt(c.r * c.r - d * d); if (prevY >= top - 0.12 || (wasG && top - p.y <= STEP)) continue; }
        if (prevY + PH <= c.y - c.r * 0.6 && v.y > 0) { v.y = 0; p.y = Math.min(p.y, c.y - c.r - PH + 0.3); continue; }
        const nx = d > 1e-6 ? dx / d : 1, nz = d > 1e-6 ? dz / d : 0, pen = rr + PR * 0.6 - d;
        p.x += nx * pen; p.z += nz * pen;
        const vn = v.x * nx + v.z * nz; if (vn < 0) { v.x -= nx * vn; v.z -= nz * vn; }
      }
    }
  }
  // vertical: find support
  for (const c of tmp) {
    const top = surfaceAt(c, p.x, p.z, c.t === 'rail' ? 0 : SUPPORT);
    if (top === null) continue;
    if (c.t === 'box' && p.y + PH <= c.y - c.hy) continue;
    if (c.t === 'cyl' && p.y + PH <= c.y0) continue;
    const crossing = p.y <= top + 1e-4 && prevY >= top - (c.t === 'rail' ? 0.4 : 0.06) && v.y <= 0.01;
    const stepUp = wasG && v.y <= 0.01 && p.y < top && top - p.y <= STEP;
    const snap = wasG && v.y <= 0.01 && p.y > top && p.y - top <= 0.32;
    if ((crossing || stepUp || snap) && top > gy) { gy = top; ground = c; }
  }
  if (p.y <= world.floorY && v.y <= 0.01) { if (world.floorY > gy) { gy = world.floorY; ground = { t: 'floor' }; } }
  if (ground) { if (!wasG) landed = true; p.y = gy; if (v.y < 0) v.y = 0; }
  // world bound
  const r = Math.hypot(p.x, p.z); if (r > world.bound) { p.x *= world.bound / r; p.z *= world.bound / r; }
  return { ground, landed };
}
