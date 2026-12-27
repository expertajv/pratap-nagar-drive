// What the wheels and bumpers feel: surface height, solid things, the road under you, and route finding.
import { ground, decode, base, roadnet, sample, LIFT, inside, NEAR, merged } from './gen.js';
class Grid { constructor(s) { this.s = s; this.m = new Map(); } key(i, j) { return (i + 4096) * 8192 + j + 4096; } add(x0, z0, x1, z1, o) { const s = this.s; for (let i = Math.floor(Math.min(x0, x1) / s); i <= Math.floor(Math.max(x0, x1) / s); i++) for (let j = Math.floor(Math.min(z0, z1) / s); j <= Math.floor(Math.max(z0, z1) / s); j++) { const k = this.key(i, j); let a = this.m.get(k); if (!a) this.m.set(k, a = []); a.push(o); } } at(x, z) { return this.m.get(this.key(Math.floor(x / this.s), Math.floor(z / this.s))) || NONE; } }
const NONE = [], TOP = [.24, .34, .42, .05];
export class City {
  constructor(map, buildings, paving, trees) {
    this.map = map; const H = this.H = ground(map); this.B = decode(buildings); this.net = roadnet(map); this.half = map.half;
    this.roads = new Grid(24); for (const w of this.net.ways) for (let i = 1; i < w.n; i++) { const h = w.w / 2 + 1, a = i * 2; this.roads.add(Math.min(w.p[a - 2], w.p[a]) - h, Math.min(w.p[a - 1], w.p[a + 1]) - h, Math.max(w.p[a - 2], w.p[a]) + h, Math.max(w.p[a - 1], w.p[a + 1]) + h, [w, i]); }
    this.pave = new Grid(24); for (const r of paving) { const p = r[3].map(v => v / 10), o = { p, n: p.length / 2, h: TOP[r[0]], holes: r.slice(4).map(a => a.map(v => v / 10)) }; let a = 1e9, b = 1e9, c = -1e9, d = -1e9; for (let i = 0; i < p.length; i += 2) { a = Math.min(a, p[i]); c = Math.max(c, p[i]); b = Math.min(b, p[i + 1]); d = Math.max(d, p[i + 1]); } this.pave.add(a, b, c, d, o); }
    for (const r of map.aero) for (let i = 3; i < r.length; i += 2) { const ax = r[i - 2] / 10, az = r[i - 1] / 10, bx = r[i] / 10, bz = r[i + 1] / 10, l = Math.hypot(bx - ax, bz - az) || 1, h = r[0] ? 9 : 22.5, nx = -(bz - az) / l * h, nz = (bx - ax) / l * h, p = [ax + nx, az + nz, bx + nx, bz + nz, bx - nx, bz - nz, ax - nx, az - nz], X = [p[0], p[2], p[4], p[6]], Z = [p[1], p[3], p[5], p[7]]; this.pave.add(Math.min(...X), Math.min(...Z), Math.max(...X), Math.max(...Z), { p, n: 4, h: .07, holes: [] }); }
    this.walls = new Grid(20);
    const seg = (ax, az, bx, bz, y0, y1) => { const x0 = Math.min(ax, bx) - 1.6, x1 = Math.max(ax, bx) + 1.6, z0 = Math.min(az, bz) - 1.6, z1 = Math.max(az, bz) + 1.6; this.walls.add(x0, z0, x1, z1, { ax, az, bx, bz, y0, y1 }); };
    for (const b of this.B) { base(b, H); for (let i = 0; i < b.n; i++) { const j = (i + 1) % b.n; seg(b.p[i * 2], b.p[i * 2 + 1], b.p[j * 2], b.p[j * 2 + 1], b.lo - 1, b.y + b.h); } }
    for (const w of map.walls) { if (w[0] === 3) continue; for (let i = 3; i < w.length; i += 2) { const ax = w[i - 2] / 10, az = w[i - 1] / 10, y = H(ax, az); seg(ax, az, w[i] / 10, w[i + 1] / 10, y - 1, y + 1.4); } }
    for (const w of this.net.ways) if (w.fly) for (let s = 0; s < w.len; s += 8) { const a = sample(w, s, {}), b = sample(w, Math.min(w.len, s + 8), {}); if (a.e < .6 || b.e < .6) continue; const y = H(a.x, a.z) + a.e, k = w.w / 2 + .12; for (const d of [1, -1]) if (!merged(this.net, w, a.x - a.dz * k * d, a.z + a.dx * k * d) && !merged(this.net, w, b.x - b.dz * k * d, b.z + b.dx * k * d)) seg(a.x - a.dz * k * d, a.z + a.dx * k * d, b.x - b.dz * k * d, b.z + b.dx * k * d, a.e < 3.4 ? y - a.e - 1 : y - 1.2, y + 1); }
    this.posts = new Grid(20); const post = (x, z, r) => this.posts.add(x - 1.5, z - 1.5, x + 1.5, z + 1.5, { x, z, r }); for (const t of trees) if (t[2] < 4) post(t[0] / 10, t[1] / 10, .28 * t[3] / 100); for (const l of map.lamps) if (!l[4]) post(l[0] / 10, l[1] / 10, .14); for (const c of map.poles) for (let i = 0; i < c.length; i += 2) post(c[i] / 10, c[i + 1] / 10, .14);
    this.graph();
  }
  // height and road under a point; yref keeps you on the flyover or under it
  surf(x, z, yref, out) {
    const g = this.H(x, z); let y = g, best = 9, R = null, bi = 0, bt = 0, el = -1e9; out.pave = 0;
    for (const o of this.roads.at(x, z)) { const w = o[0], i = o[1], a = i * 2, ax = w.p[a - 2], az = w.p[a - 1], dx = w.p[a] - ax, dz = w.p[a + 1] - az, l2 = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)), d = Math.hypot(x - ax - dx * t, z - az - dz * t); if (d > w.w / 2 + .1) continue; const e = w.e[i - 1] + (w.e[i] - w.e[i - 1]) * t;
      if (e > .02) { const v = g + e + LIFT[w.c]; if (v < yref + .7 && v > el) { el = v; R = w; bi = i; bt = t; best = -1; } } else if (best >= 0 || !R) { const q = w.c + d / w.w; if (q < best) { best = q; if (el < -1e8) { R = w; bi = i; bt = t; } } } }
    if (el > -1e8) y = el; else if (R) y = g + LIFT[R.c]; else for (const p of this.pave.at(x, z)) if (inside(p.p, p.n, x, z) && !p.holes.some(h => inside(h, h.length / 2, x, z))) { y = g + p.h; out.pave = 1; break; }
    out.y = y; out.way = R; out.i = bi; out.t = bt; return out;
  }
  // nearest drivable road (for resets, starts and routes)
  nearest(x, z, maxc = 4, skipFly = true) { let b = null, bd = 1e9; for (let r = 0; r < 14 && !b; r++) for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) { if (Math.max(Math.abs(i), Math.abs(j)) !== r) continue; for (const [w, k] of this.roads.at(x + i * 24, z + j * 24)) { if (w.c > maxc || skipFly && w.fly) continue; const a = k * 2, ax = w.p[a - 2], az = w.p[a - 1], dx = w.p[a] - ax, dz = w.p[a + 1] - az, l2 = dx * dx + dz * dz; if (l2 < .01) continue; const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)), px = ax + dx * t, pz = az + dz * t, d = Math.hypot(x - px, z - pz); if (d < bd) { bd = d; const l = Math.sqrt(l2); b = { w, i: k, s: w.s[k - 1] + l * t, x: px, z: pz, dx: dx / l, dz: dz / l, d }; } } } return b; }
  // push a circle out of walls and posts; returns true when it touched, with the contact normal
  hit(x, z, r, y0, y1, out) {
    let px = 0, pz = 0, n = 0;
    for (const s of this.walls.at(x, z)) { if (s.y1 < y0 + .25 || s.y0 > y1) continue; const dx = s.bx - s.ax, dz = s.bz - s.az, t = Math.max(0, Math.min(1, ((x + px - s.ax) * dx + (z + pz - s.az) * dz) / (dx * dx + dz * dz || 1))), qx = x + px - s.ax - dx * t, qz = z + pz - s.az - dz * t, d = Math.hypot(qx, qz); if (d < r && d > 1e-4) { px += qx / d * (r - d); pz += qz / d * (r - d); n++; } }
    for (const p of this.posts.at(x, z)) { const qx = x + px - p.x, qz = z + pz - p.z, d = Math.hypot(qx, qz), R = r + p.r; if (d < R && d > 1e-4) { px += qx / d * (R - d); pz += qz / d * (R - d); n++; } }
    if (!n) return false; const l = Math.hypot(px, pz); if (l < 1e-6) return false; out.px = px; out.pz = pz; out.nx = px / l; out.nz = pz / l; return true;
  }
  graph() { const A = this.adj = new Map(), pos = this.npos = new Map(), V = [16, 13, 11, 7, 4.5, 3, 0]; const E = (a, b, l, w) => { let q = A.get(a); if (!q) A.set(a, q = []); q.push([b, l, w]); }; for (const w of this.net.ways) { if (w.c > 4) continue; for (let i = 0; i < w.n; i++) { pos.set(w.ids[i], [w.p[i * 2], w.p[i * 2 + 1], w.e[i]]); if (i) { const c = (w.s[i] - w.s[i - 1]) / V[w.c]; E(w.ids[i - 1], w.ids[i], c, w); if (!w.ow) E(w.ids[i], w.ids[i - 1], c, w); } } } }
  route(x0, z0, x1, z1) { // A*, obeying one-way streets. Returns [[x,z],...] or null
    const a = this.nearest(x0, z0, 4, false), b = this.nearest(x1, z1, 4); if (!a || !b) return null; const goal = new Set([b.w.ids[b.i], b.w.ids[b.i - 1]]), D = new Map(), P = new Map(), q = []; const h = id => { const p = this.npos.get(id); return Math.hypot(p[0] - b.x, p[1] - b.z) / 16; };
    const push = (f, id) => { let i = q.length; q.push([f, id]); while (i) { const j = i - 1 >> 1; if (q[j][0] <= q[i][0]) break;[q[j], q[i]] = [q[i], q[j]]; i = j; } }, pop = () => { const r = q[0], l = q.pop(); if (q.length) { q[0] = l; let i = 0; for (; ;) { let c = i * 2 + 1; if (c >= q.length) break; if (c + 1 < q.length && q[c + 1][0] < q[c][0]) c++; if (q[i][0] <= q[c][0]) break;[q[c], q[i]] = [q[i], q[c]]; i = c; } } return r; };
    for (const id of a.w.ow ? [a.w.ids[a.i]] : [a.w.ids[a.i], a.w.ids[a.i - 1]]) { const p = this.npos.get(id), d = Math.hypot(p[0] - x0, p[1] - z0) / 8; D.set(id, d); push(d + h(id), id); }
    const done = new Set(); while (q.length) { const [, id] = pop(); if (done.has(id)) continue; done.add(id); if (goal.has(id)) { const r = [[b.x, b.z, 0]]; for (let c = id; c !== undefined; c = P.get(c)) r.push(this.npos.get(c)); r.reverse(); return r; } for (const [n, c] of this.adj.get(id) || NONE) { const d = D.get(id) + c; if (d < (D.get(n) ?? 1e9)) { D.set(n, d); P.set(n, id); push(d + h(n), n); } } } return null;
  }
}
