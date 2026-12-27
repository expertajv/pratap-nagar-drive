// City geometry, with no graphics library: used by the worker (building it) and by the game (height, collisions).
import earcut from '../lib/earcut.js';
export const FAR = 250, NEAR = 250, DET = 125, FLOOR = 3.15;
export const LIFT = [.12, .11, .10, .08, .065, .04, .05]; // road surface above ground, by class
// ---- ground height: same triangles as the drawn mesh, so wheels and roads never float
export function ground(map) {
  const G = Float32Array.from(map.grid, v => v / 100), n = Math.round(Math.sqrt(G.length)), s = map.step, o = (n - 1) * s / 2;
  const H = (x, z) => {
    let a = (x + o) / s, b = (z + o) / s; a = Math.min(n - 1.001, Math.max(0, a)); b = Math.min(n - 1.001, Math.max(0, b));
    const i = a | 0, j = b | 0, u = a - i, v = b - j, k = j * n + i, p = G[k + 1], q = G[k + n];
    if (u + v < 1) { const c = G[k]; return c + u * (p - c) + v * (q - c); } const c = G[k + n + 1]; return c + (1 - u) * (q - c) + (1 - v) * (p - c);
  }; H.n = n; H.o = o; H.s = s; H.G = G; return H;
}
// ---- one hash and one facade rule, mirrored in the shader (materials.js)
export function hash(seed, e, b, f) { let a = Math.imul(seed, 0x9E3779B1) ^ (Math.imul(e, 0x85EBCA6B) + Math.imul(b, 0xC2B2AE35) + Math.imul(f, 0x27D4EB2F)); a ^= a >>> 15; a = Math.imul(a, 0x2C1B3C6D); a ^= a >>> 12; return a >>> 0; }
export function pick(t, e, b, f, nb, seed) {
  const r = hash(seed, e, b, f) & 15;
  if (t === 3) return f === 1 && r < 5 ? 2 : 8;
  if (t === 5) return e === 0 && b === 0 ? 9 : r < 4 ? 2 : 0;
  if (t === 6) return 12;
  if (t === 4) { const k = seed & 3; return k === 0 ? 6 : k === 1 ? 7 : r < 13 ? 10 : 2; }
  if (t === 2 && f === 0 && e === 0) return r < 9 ? 5 : 4;
  if (t === 1) return (e & 1) === 0 ? (r < 6 ? 3 : r < 14 ? 10 : 2) : (r < 8 ? 10 : r < 11 ? 2 : 0);
  if (e === 0) { if (f === 0 && b === nb >> 1) return 9; if (f > 0 && r < 6) return 3; if (r < 12) return 1; return r === 12 ? 11 : 0; }
  return r < 5 ? 1 : r < 8 ? 2 : 0;
}
const PAL = [[236, 221, 192], [240, 232, 214], [226, 196, 160], [222, 178, 150], [238, 214, 160], [214, 222, 200], [204, 216, 224], [232, 190, 176], [246, 243, 234], [212, 190, 158], [226, 208, 178], [196, 138, 112], [240, 224, 204], [230, 226, 216], [218, 200, 170], [205, 170, 140]];
export const paint = seed => PAL[(seed >>> 4) & 15];
export function decode(rows) { // buildings.json -> objects with metre coordinates
  return rows.map((r, id) => { const n = (r.length - 3) / 2, p = new Float32Array(n * 2); let x = 0, z = 0; for (let i = 0; i < n; i++) { x += r[3 + i * 2]; z += r[4 + i * 2]; p[i * 2] = x / 10; p[i * 2 + 1] = z / 10; } let cx = 0, cz = 0; for (let i = 0; i < n; i++) { cx += p[i * 2]; cz += p[i * 2 + 1]; } const o = { id, h: r[0] / 10, t: r[1], seed: r[2], p, n, cx: cx / n, cz: cz / n }; if (o.cx > -1800 && o.cx < -1000 && o.cz < -2700 && Math.hypot(p[4] - p[0], p[5] - p[1]) > 60) { o.t = 4; o.seed &= ~3; } return o; }); // airport terminal: glass
}
// base height of a building: a little below the lowest corner
export function base(b, H) { if (b.y !== undefined) return b.y; let lo = 1e9, hi = -1e9; for (let i = 0; i < b.n; i++) { const h = H(b.p[i * 2], b.p[i * 2 + 1]); lo = Math.min(lo, h); hi = Math.max(hi, h); } b.lo = lo; return b.y = Math.min(hi + .12, lo + .9); }
const floorsOf = b => b.t === 3 ? Math.max(1, Math.round(b.h / 3.5)) : Math.max(1, Math.round(b.h / FLOOR));
const bays = l => Math.max(1, Math.round(l / 3.3));

// ---- growing buffers
class Grow { constructor(T, n = 4096) { this.a = new T(n); this.n = 0; } need(k) { if (this.n + k > this.a.length) { const b = new this.a.constructor(Math.max(this.a.length * 2, this.n + k)); b.set(this.a); this.a = b; } } out() { return this.a.slice(0, this.n); } }
export class Mesh { // spec: extra attributes {name:[Type,size]}
  constructor(spec) { this.spec = { p: [Float32Array, 3], n: [Int8Array, 4], ...spec }; this.b = {}; for (const k in this.spec) this.b[k] = new Grow(this.spec[k][0]); this.i = new Grow(Uint32Array); this.v = 0; }
  vert(x, y, z, nx, ny, nz, ...ex) { const P = this.b.p; P.need(3); P.a[P.n++] = x; P.a[P.n++] = y; P.a[P.n++] = z; const N = this.b.n; N.need(4); N.a[N.n++] = nx * 127; N.a[N.n++] = ny * 127; N.a[N.n++] = nz * 127; N.a[N.n++] = 0; let k = 0; for (const s in this.spec) { if (s === 'p' || s === 'n') continue; const g = this.b[s], e = ex[k++]; g.need(e.length); for (let j = 0; j < e.length; j++) g.a[g.n++] = e[j]; } return this.v++; }
  tri(a, b, c) { this.i.need(3); const I = this.i; I.a[I.n++] = a; I.a[I.n++] = b; I.a[I.n++] = c; }
  quad(a, b, c, d) { this.tri(a, b, c); this.tri(a, c, d); }
  out() { if (!this.v) return null; const o = { index: this.i.out(), attr: {}, v: this.v }; let lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; const P = this.b.p.a; for (let i = 0; i < this.v * 3; i += 3) for (let k = 0; k < 3; k++) { const q = P[i + k]; if (q < lo[k]) lo[k] = q; if (q > hi[k]) hi[k] = q; } o.lo = lo; o.hi = hi; for (const s in this.spec) o.attr[s] = [this.b[s].out(), this.spec[s][1]]; return o; }
}
export const transfers = o => o ? [o.index.buffer, ...Object.values(o.attr).map(a => a[0].buffer)] : [];
const PROP = { c: [Uint8Array, 4] };
export const prop = () => new Mesh(PROP);
// box turned to (ux,uz); c = [r,g,b,a]; a: 255 plain, 200 metal, 120 glowing at night
export function obox(m, x, y, z, ux, uz, hx, hy, hz, c, bottom = true) {
  const wx = -uz, wz = ux, F = (nx, ny, nz, q) => { const s = q.map(([a, b, d]) => m.vert(x + ux * a * hx + wx * d * hz, y + b * hy, z + uz * a * hx + wz * d * hz, nx, ny, nz, c)); m.quad(...s); };
  F(ux, 0, uz, [[1, -1, 1], [1, 1, 1], [1, 1, -1], [1, -1, -1]].reverse()); F(-ux, 0, -uz, [[-1, -1, -1], [-1, 1, -1], [-1, 1, 1], [-1, -1, 1]].reverse());
  F(wx, 0, wz, [[-1, -1, 1], [-1, 1, 1], [1, 1, 1], [1, -1, 1]].reverse()); F(-wx, 0, -wz, [[1, -1, -1], [1, 1, -1], [-1, 1, -1], [-1, -1, -1]].reverse());
  F(0, 1, 0, [[-1, 1, 1], [-1, 1, -1], [1, 1, -1], [1, 1, 1]].reverse()); if (bottom) F(0, -1, 0, [[-1, -1, -1], [-1, -1, 1], [1, -1, 1], [1, -1, -1]].reverse());
}
export function tube(m, x, y0, y1, z, r0, r1, c, k = 8, cap = true) { const s = []; for (let i = 0; i <= k; i++) { const a = i / k * 6.2832, u = Math.cos(a), w = Math.sin(a); s.push(m.vert(x + u * r0, y0, z + w * r0, u, 0, w, c), m.vert(x + u * r1, y1, z + w * r1, u, 0, w, c)); } for (let i = 0; i < k; i++) m.quad(s[i * 2], s[i * 2 + 1], s[i * 2 + 3], s[i * 2 + 2]); if (cap) { const o = m.vert(x, y1, z, 0, 1, 0, c); let q; for (let i = 0; i <= k; i++) { const a = i / k * 6.2832, v = m.vert(x + Math.cos(a) * r1, y1, z + Math.sin(a) * r1, 0, 1, 0, c); if (i) m.tri(o, v, q); q = v; } } }
function flat(m, rings, y, ex) { // horizontal polygon with holes
  const f = [], ho = []; rings.forEach((r, i) => { if (i) ho.push(f.length / 2); for (const v of r) f.push(v); });
  const t = earcut(f, ho), id = []; for (let i = 0; i < f.length; i += 2) id.push(m.vert(f[i], y(f[i], f[i + 1]), f[i + 1], 0, 1, 0, ...ex(f[i], f[i + 1])));
  for (let i = 0; i < t.length; i += 3) { const [a, b, c] = [t[i], t[i + 1], t[i + 2]], k = (f[b * 2 + 1] - f[a * 2 + 1]) * (f[c * 2] - f[a * 2]) - (f[b * 2] - f[a * 2]) * (f[c * 2 + 1] - f[a * 2 + 1]); k > 0 ? m.tri(id[a], id[b], id[c]) : m.tri(id[a], id[c], id[b]); }
}
// ---- whole-city shells (always drawn)
export function shells(list, H) {
  const m = new Mesh({ u: [Float32Array, 2], b: [Uint8Array, 4], c: [Uint8Array, 4] });
  for (const b of list) {
    const y = base(b, H), F = floorsOf(b), c = paint(b.seed), col = b.t === 3 ? ((b.seed & 3) ? [206, 208, 206] : [150, 176, 196]) : b.t === 6 ? [244, 226, 204] : b.t === 5 ? [184, 158, 132] : c, C = [...col, F], top = y + b.h, y0 = b.lo - .5, k = (y0 - y) / (b.h / F);
    for (let i = 0; i < b.n; i++) { const j = (i + 1) % b.n, ax = b.p[i * 2], az = b.p[i * 2 + 1], bx = b.p[j * 2], bz = b.p[j * 2 + 1], l = Math.hypot(bx - ax, bz - az); if (l < .05) continue; const nx = (bz - az) / l, nz = -(bx - ax) / l, nb = l < 1.7 ? 0 : bays(l), B = [b.seed & 255, b.seed >> 8, b.t, Math.min(14, i) * 16 + Math.min(15, nb)], w = nb || .02; const a = m.vert(ax, y0, az, nx, 0, nz, [0, k], B, C), d = m.vert(bx, y0, bz, nx, 0, nz, [w, k], B, C), e = m.vert(bx, top, bz, nx, 0, nz, [w, F], B, C), g = m.vert(ax, top, az, nx, 0, nz, [0, F], B, C); m.tri(a, e, d); m.tri(a, g, e); }
    flat(m, [b.p], () => top, (x, z) => [[x / 3, z / 3], [b.seed & 255, b.seed >> 8, b.t, 255], C]);
  } return m.out();
}
const inside = (p, n, x, z) => { let c = false; for (let i = 0, j = n - 1; i < n; j = i++) { const a = p[i * 2 + 1], b = p[j * 2 + 1]; if (a > z !== b > z && x < (p[j * 2] - p[i * 2]) * (z - a) / (b - a) + p[i * 2]) c = !c; } return c; };
export { inside };
// ---- close-up building parts: parapets, sunshades, balconies, tanks, stairs, signs
export function details(list, H, signs) {
  const m = prop(), S = new Mesh({ u: [Float32Array, 2] }), txt = [], G = [150, 146, 140, 255], W = [235, 230, 220, 255], T = [26, 27, 30, 255], ST = [96, 98, 102, 200];
  for (const b of list) {
    const y = base(b, H), F = floorsOf(b), fh = b.h / F, top = y + b.h, p = b.p, c = [...paint(b.seed), 255], r = hash(b.seed, 9, 9, 9), trim = (r & 3) ? W : [Math.min(255, c[0] * .72), c[1] * .62, c[2] * .56, 255], ss = signs.get(b.id) || [];
    for (let i = 0; i < b.n; i++) {
      const j = (i + 1) % b.n, ax = p[i * 2], az = p[i * 2 + 1], dx = p[j * 2] - ax, dz = p[j * 2 + 1] - az, l = Math.hypot(dx, dz); if (l < .4) continue; const ux = dx / l, uz = dz / l, nx = uz, nz = -ux, at = (s, o) => [ax + ux * s + nx * o, az + uz * s + nz * o];
      if (b.t !== 3 && b.t !== 6) { const ph = b.t === 5 ? .15 : .5 + (r >> 4 & 3) * .08, [x, z] = at(l / 2, -.06); obox(m, x, top + ph, z, ux, uz, l / 2 + .05, ph, .09, c, false); const [x2, z2] = at(l / 2, .03); if (b.t !== 5) obox(m, x2, top + .04, z2, ux, uz, l / 2 + .05, .1, .1, trim); }
      else if (b.t === 3) { const [x, z] = at(l / 2, .02); obox(m, x, top + .1, z, ux, uz, l / 2, .2, .1, [110, 122, 134, 200]); }
      if (l < 1.7 || b.t === 3 || b.t === 6) continue; const nb = bays(l), w = l / nb;
      for (let f = 0; f < F; f++) for (let q = 0; q < nb; q++) {
        const L = pick(b.t, Math.min(14, i), q, f, Math.min(15, nb), b.seed), s = (q + .5) * w, fy = y + f * fh;
        if (L === 1 || L === 10 || L === 11) { const [x, z] = at(s, .22); obox(m, x, fy + fh * .775, z, ux, uz, w * .29, .04, .24, trim); if (L === 10 && (hash(b.seed, i, q, f) >> 6 & 3) === 0) { const [a, d] = at(s + w * .12, .16); obox(m, a, fy + fh * .2, d, ux, uz, .4, .28, .16, [222, 222, 216, 255]); } }
        else if (L === 3 && f > 0) { const [x, z] = at(s, .45); obox(m, x, fy + .02, z, ux, uz, w / 2, .07, .46, trim); const [x1, z1] = at(s, .87); if (r >> 6 & 1) { obox(m, x1, fy + .5, z1, ux, uz, w / 2, .42, .04, c); } else { obox(m, x1, fy + .98, z1, ux, uz, w / 2, .03, .03, ST); obox(m, x1, fy + .55, z1, ux, uz, w / 2, .015, .015, ST); for (let e = 0; e <= 6; e++) { const [a, d] = at(s - w / 2 + e * w / 6, .87); obox(m, a, fy + .5, d, ux, uz, .012, .46, .012, ST, false); } } for (const e of [-1, 1]) { const [a, d] = at(s + e * (w / 2 - .03), .45); obox(m, a, fy + .5, d, ux, uz, .03, .42, .42, r >> 6 & 1 ? c : ST); } const [a, d] = at(s, .4); obox(m, a, fy + fh - .1, d, ux, uz, w / 2, .05, .42, trim); }
        else if (L === 9 && f === 0) { const [x, z] = at(s, .5); obox(m, x, y + .04, z, ux, uz, w * .36, .13, .5, G, false); const [a, d] = at(s, .4); obox(m, a, y + fh * .82, d, ux, uz, w * .4, .05, .42, trim); }
      }
      if (i === 0 && b.t === 2) { const [x, z] = at(l / 2, .55); obox(m, x, y + fh * .97, z, ux, uz, l / 2, .05, .56, G); const [a, d] = at(l / 2, .5); obox(m, a, y + .03, d, ux, uz, l / 2, .12, .5, G, false); }
      if (i === 0) {
        const pad = .15, big = b.t === 1 || b.t === 4 && F > 2; ss.forEach((q, k) => { const n = ss.length, up = b.t === 2 ? k >= 2 && F > 1 : k > 0, per = b.t === 2 ? Math.min(n, 2) : 1, row = b.t === 2 ? k >> 1 : k, wd = Math.min(big ? 9 : 6.5, l / per - pad), hh = Math.min(wd * .125, big ? .9 : .5), s = per === 2 ? l * (k % 2 ? .75 : .25) : l / 2, yy = big && row === 0 ? top - 1 : y + fh * (1 + (F > 1 ? Math.min(row, F - 1) : 0)) + (b.t === 2 ? .02 : -.35); board(S, txt, at(s, b.t === 2 && row === 0 ? 1.13 : .16), yy, ux, uz, wd / 2, hh, q[0], q[1]); });
        if (b.t === 2 && !ss.length) board(S, txt, at(l / 2, 1.13), y + fh, ux, uz, Math.min(l / 2 - .1, 3), .36, '', 20 + (r % 16));
      }
    }
    if (b.t === 0 || b.t === 1 || b.t === 2 || b.t === 4) {
      const spots = []; for (let k = 0; k < 6 && spots.length < 3; k++) { const f = .25 + (hash(b.seed, k, 3, 1) % 50) / 100, i = hash(b.seed, k, 5, 2) % b.n, x = b.cx + (p[i * 2] - b.cx) * f, z = b.cz + (p[i * 2 + 1] - b.cz) * f; if (inside(p, b.n, x, z)) spots.push([x, z]); }
      const dx = p[2] - p[0], dz = p[3] - p[1], l = Math.hypot(dx, dz) || 1, ux = dx / l, uz = dz / l;
      if (spots[0] && b.n >= 4) { const [x, z] = spots[0]; if (l > 5) obox(m, x, top + 1.2, z, ux, uz, 1.3, 1.25, 1.5, c, false); const by = l > 5 ? top + 2.45 : top; obox(m, x, by + .06, z, ux, uz, 1.45, .06, 1.65, trim); tube(m, x + .2, by + .1, by + 1.15, z, .52, .5, r & 1 ? T : [226, 226, 222, 255], 9); tube(m, x + .2, by + 1.15, by + 1.35, z, .5, .16, r & 1 ? T : [226, 226, 222, 255], 9); }
      if (spots[1] && (r & 7) < 3) { const [x, z] = spots[1]; obox(m, x, top + .55, z, ux, uz, .9, .03, .55, [28, 44, 84, 200]); obox(m, x, top + .28, z, ux, uz, .5, .28, .04, ST); }
      if (spots[2] && (r >> 3 & 7) < 3) { const [x, z] = spots[2]; tube(m, x, top, top + 2.4, z, .02, .02, ST, 4); obox(m, x, top + 2, z, ux, uz, .4, .02, .02, ST); }
    }
    if (b.t < 3 || b.t === 4) { // drain pipe, meter box, pots by the door, washing line
      const dx = p[2] - p[0], dz = p[3] - p[1], l = Math.hypot(dx, dz) || 1, ux = dx / l, uz = dz / l, nx = uz, nz = -ux, at = (s, o) => [p[0] + ux * s + nx * o, p[1] + uz * s + nz * o]; if (l > 3) { const [x, z] = at(.25, .07); obox(m, x, y + b.h / 2, z, ux, uz, .045, b.h / 2, .045, r & 32 ? [168, 164, 156, 255] : [120, 84, 62, 255], false); const [a, c2] = at(.75, .07); obox(m, a, y + 1.5, c2, ux, uz, .17, .24, .07, [92, 100, 106, 200]); if (b.t === 0) for (let k = 0; k < (r >> 9 & 3); k++) { const [q, w] = at(l * .5 + (k % 2 ? 1 : -1) * (l * .22 + k * .2), .32); tube(m, q, y, y + .26, w, .11, .15, [168, 88, 58, 255], 7, false); tube(m, q, y + .24, y + .62, w, .1, .24, [58, 98, 42, 255], 6); } }
      if (b.t === 0 && (r >> 12 & 3) === 0 && l > 6 && b.n >= 4) { const f = .45, A = [b.cx + (p[0] - b.cx) * f, b.cz + (p[1] - b.cz) * f], Q = [b.cx + (p[2] - b.cx) * f, b.cz + (p[3] - b.cz) * f], L = Math.hypot(Q[0] - A[0], Q[1] - A[1]); for (const [x, z] of [A, Q]) tube(m, x, top, top + 1.9, z, .025, .025, ST, 5); obox(m, (A[0] + Q[0]) / 2, top + 1.85, (A[1] + Q[1]) / 2, ux, uz, L / 2, .008, .008, ST); const CL = [[196, 62, 48, 255], [232, 226, 212, 255], [58, 108, 150, 255], [226, 168, 52, 255], [120, 60, 120, 255]]; for (let k = 0; k < 4; k++) { const t = .18 + k * .2, h = .3 + (hash(b.seed, k, 8, 8) & 7) * .05; obox(m, A[0] + (Q[0] - A[0]) * t, top + 1.84 - h, A[1] + (Q[1] - A[1]) * t, ux, uz, Math.min(.42, L * .08), h, .012, CL[hash(b.seed, k, 8, 7) % 5]); } }
      if ((r >> 15 & 3) === 0) { const x = b.cx + (p[0] - b.cx) * .8, z = b.cz + (p[1] - b.cz) * .8; tube(m, x, top, top + .9, z, .03, .03, ST, 5); tube(m, x, top + .85, top + 1.0, z, .08, .42, [206, 208, 210, 200], 10, false); }
    }
    if (b.t === 6) shikhar(m, b, top);
  } return { mesh: m.out(), signs: S.out(), txt };
}
export function board(S, txt, [x, z], y, ux, uz, hw, hh, t, k) { const nx = uz, nz = -ux, i = txt.length; txt.push([t, k]); const v = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => S.vert(x + ux * a * hw, y + b * hh, z + uz * a * hw, nx, 0, nz, [a > 0 ? 0 : 1, i + (b + 1) / 2])); S.quad(v[0], v[3], v[2], v[1]); }
function shikhar(m, b, top) { const R = Math.min(3.2, Math.sqrt(Math.abs(area(b))) * .3), O = [236, 152, 70, 255], C = [246, 232, 212, 255], n = 9; let y = top; for (let i = 0; i < n; i++) { const a = i / n, w = R * Math.pow(1 - a * .86, .8), h = R * 2.4 / n; obox(m, b.cx, y + h / 2, b.cz, 1, 0, w, h * .42, w, i % 2 ? C : O); obox(m, b.cx, y + h / 2, b.cz, .7071, .7071, w * .86, h * .5, w * .86, C); y += h; } tube(m, b.cx, y, y + .5, b.cz, .5, .3, [214, 160, 50, 200]); tube(m, b.cx, y + .5, y + 3, b.cz, .03, .03, [120, 90, 40, 200], 5); obox(m, b.cx + .55, y + 2.6, b.cz, 1, 0, .5, .3, .01, [240, 110, 20, 255]); }
const area = b => { let s = 0; for (let i = 0; i < b.n; i++) { const j = (i + 1) % b.n; s += b.p[i * 2] * b.p[j * 2 + 1] - b.p[j * 2] * b.p[i * 2 + 1]; } return s / 2; };
// ---- roads
export function roadnet(map) { // points with height, node use, arc lengths; shared by drawing, traffic, GPS
  const N = map.nodes, el = new Map(map.elev), use = new Map();
  const ways = map.ways.map((w, id) => { const ids = w.slice(6), n = ids.length, p = new Float32Array(n * 2), e = new Float32Array(n), s = new Float32Array(n); ids.forEach((q, i) => { p[i * 2] = N[q * 2] / 10; p[i * 2 + 1] = N[q * 2 + 1] / 10; e[i] = (el.get(q) || 0) / 100; if (i) s[i] = s[i - 1] + Math.hypot(p[i * 2] - p[i * 2 - 2], p[i * 2 + 1] - p[i * 2 - 1]); }); const o = { id, c: w[0], w: w[1] / 10, ow: w[2], br: w[3], fly: w[4], name: w[5], ids, n, p, e, s, len: s[n - 1] }; ids.forEach((q, i) => { let u = use.get(q); if (!u) use.set(q, u = []); u.push([o, i]); }); return o; });
  return { ways, use };
}
export const sample = (w, s, out) => { s = Math.max(0, Math.min(w.len, s)); let i = 1; while (i < w.n - 1 && w.s[i] < s) i++; const l = w.s[i] - w.s[i - 1] || 1, t = (s - w.s[i - 1]) / l, a = i * 2; out.x = w.p[a - 2] + (w.p[a] - w.p[a - 2]) * t; out.z = w.p[a - 1] + (w.p[a + 1] - w.p[a - 1]) * t; out.e = w.e[i - 1] + (w.e[i] - w.e[i - 1]) * t; out.dx = (w.p[a] - w.p[a - 2]) / l; out.dz = (w.p[a + 1] - w.p[a - 1]) / l; return out; };
// true where a flyover's edge lies on its twin's deck (they merge at the ramps): no parapet there
export function merged(net, w, x, z) { for (const o of net.ways) { if (!o.fly || o === w) continue; for (let i = 1; i < o.n; i++) { const a = i * 2, ax = o.p[a - 2], az = o.p[a - 1], dx = o.p[a] - ax, dz = o.p[a + 1] - az, l = dx * dx + dz * dz; if (l < .01) continue; const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l)); if (Math.hypot(x - ax - dx * t, z - az - dz * t) < o.w / 2 + .3 && !(t === 0 && i === 1) && !(t === 1 && i === o.n - 1)) return true; } } return false; }
const ROAD = { u: [Float32Array, 2], r: [Uint8Array, 4] }; // u = along, across (m); r = half width*10, class, marking kind, one-way
export function roads(net, H, tiles) {
  const T = (x, z) => tiles(x, z), arm = q => net.use.get(q);
  for (const w of net.ways) {
    // junctions along the way: no paint near them, zebra stripes just before the big ones
    const J = []; w.ids.forEach((q, i) => { const u = arm(q); let R = 0, big = 0; for (const [o] of u) if (o !== w && o.c < 6 && o.fly === w.fly) { const cont = u.length === 2 && (i === 0 || i === w.n - 1) && (o.ids[0] === q || o.ids[o.n - 1] === q) && Math.abs(o.c - w.c) < 2; if (!cont) { R = Math.max(R, o.w / 2 + 1); big = Math.max(big, o.c <= 3 ? 1 : 0); } } if (R) J.push([w.s[i], R, big]); });
    const cut = new Set([0, w.len]); for (let i = 0; i < w.n; i++) cut.add(w.s[i]); for (const [s, R, big] of J) for (const d of [R, R + (big && w.c <= 2 ? 3 : 0)]) { if (s - d > 0) cut.add(s - d); if (s + d < w.len) cut.add(s + d); }
    let st = [...cut].sort((a, b) => a - b).filter((v, i, a) => !i || v - a[i - 1] > .02); const S = [st[0]]; for (let i = 1; i < st.length; i++) { const d = st[i] - st[i - 1], k = Math.ceil(d / 11); for (let j = 1; j <= k; j++) S.push(st[i - 1] + d * j / k); }
    // side offsets, mitred at bends
    const hw = w.w / 2, P = S.map(s => { const a = sample(w, s - .05, {}), b = sample(w, s + .05, {}), o = sample(w, s, {}); let x = a.dx + b.dx, z = a.dz + b.dz, l = Math.hypot(x, z); if (l < .2) { x = b.dx; z = b.dz; l = 1; } x /= l; z /= l; const k = Math.min(1.6, 1 / Math.max(.4, x * b.dx + z * b.dz)); return { ...o, nx: -z * k, nz: x * k }; });
    const y = (x, z, e, c) => (e > .02 ? e + H(c.x, c.z) : H(x, z)) + LIFT[w.c];
    for (let i = 1; i < S.length; i++) {
      const a = P[i - 1], b = P[i], mid = (S[i] + S[i - 1]) / 2; let k = w.c <= 2 ? 1 : 0; for (const [s, R, big] of J) { const d = Math.abs(mid - s); if (d < R) k = 3; else if (d < R + 3 && big && w.c <= 2 && k === 1) k = 2; }
      const m = T((a.x + b.x) / 2, (a.z + b.z) / 2).road, r = [hw * 10, w.c, k, w.ow], q = (o, sd, s) => { const x = o.x + o.nx * hw * sd, z = o.z + o.nz * hw * sd; return m.vert(x, y(x, z, o.e, o), z, 0, 1, 0, [s, sd * hw], r); };
      const mm = (o, s) => m.vert(o.x, y(o.x, o.z, o.e, o), o.z, 0, 1, 0, [s, 0], r), A = q(a, -1, S[i - 1]), B = q(a, 1, S[i - 1]), C = q(b, 1, S[i]), D = q(b, -1, S[i]), E = mm(a, S[i - 1]), F = mm(b, S[i]);
      m.quad(A, E, F, D); m.quad(E, B, C, F);
      if (w.fly && (a.e > .15 || b.e > .15)) deck(T((a.x + b.x) / 2, (a.z + b.z) / 2).prop, a, b, hw, H, w, S[i - 1], S[i], net);
    }
    for (const e of [0, S.length - 1]) if (w.c < 6 && !w.fly) { const o = P[e], m = T(o.x, o.z).road, r = [hw * 10, w.c, 3, 0], c = m.vert(o.x, y(o.x, o.z, 0, o), o.z, 0, 1, 0, [0, 0], r); let v0; for (let i = 0; i <= 14; i++) { const a = i / 14 * 6.2832, x = o.x + Math.cos(a) * hw, z = o.z + Math.sin(a) * hw, v = m.vert(x, y(x, z, 0, o), z, 0, 1, 0, [0, hw], r); if (i) m.tri(c, v, v0); v0 = v; } }
  }
}
function deck(m, a, b, hw, H, w, s0, s1, net) { // flyover sides, ramps and piers
  const C = [186, 182, 174, 255], D = [150, 147, 141, 255], ga = H(a.x, a.z), gb = H(b.x, b.z);
  for (const sd of [-1, 1]) {
    const k = hw + .25, ax = a.x + a.nx * k * sd, az = a.z + a.nz * k * sd, bx = b.x + b.nx * k * sd, bz = b.z + b.nz * k * sd; if (merged(net, w, ax, az) || merged(net, w, bx, bz)) continue; const l = Math.hypot(bx - ax, bz - az) || 1, nx = -(bz - az) / l * sd, nz = (bx - ax) / l * sd, ix = -nx * .25, iz = -nz * .25;
    const T0 = ga + a.e + (a.e < .6 ? .14 : 1), T1 = gb + b.e + (b.e < .6 ? .14 : 1), B0 = a.e < 3.4 ? ga - .3 : ga + a.e - 1.3, B1 = b.e < 3.4 ? gb - .3 : gb + b.e - 1.3, Q = (p, n, c) => { const v = p.map(q => m.vert(...q, ...n, c)), e1 = [0, 1, 2].map(i => p[1][i] - p[0][i]), e2 = [0, 1, 2].map(i => p[2][i] - p[0][i]), cr = (e1[1] * e2[2] - e1[2] * e2[1]) * n[0] + (e1[2] * e2[0] - e1[0] * e2[2]) * n[1] + (e1[0] * e2[1] - e1[1] * e2[0]) * n[2]; cr > 0 ? m.quad(...v) : m.quad(v[3], v[2], v[1], v[0]); };
    Q([[ax, B0, az], [bx, B1, bz], [bx, T1, bz], [ax, T0, az]], [nx, 0, nz], C); Q([[ax + ix, ga + a.e - .1, az + iz], [bx + ix, gb + b.e - .1, bz + iz], [bx + ix, T1, bz + iz], [ax + ix, T0, az + iz]], [-nx, 0, -nz], C); Q([[ax, T0, az], [bx, T1, bz], [bx + ix, T1, bz + iz], [ax + ix, T0, az + iz]], [0, 1, 0], Math.floor(s0 / 4) % 2 ? [240, 190, 40, 255] : [40, 40, 42, 255]);
  }
  if (a.e >= 3.4 && b.e >= 3.4) { const p = [[a.x - a.nx * hw, ga + a.e - 1.2, a.z - a.nz * hw], [a.x + a.nx * hw, ga + a.e - 1.2, a.z + a.nz * hw], [b.x + b.nx * hw, gb + b.e - 1.2, b.z + b.nz * hw], [b.x - b.nx * hw, gb + b.e - 1.2, b.z - b.nz * hw]], v = p.map(q => m.vert(...q, 0, -1, 0, D)); m.quad(...v); m.quad(v[3], v[2], v[1], v[0]);
    if (Math.floor(s0 / 26) !== Math.floor(s1 / 26)) { const l = Math.hypot(b.x - a.x, b.z - a.z) || 1, ux = (b.x - a.x) / l, uz = (b.z - a.z) / l; obox(m, a.x, ga + a.e - 1.55, a.z, ux, uz, .8, .45, hw * .92, C); tube(m, a.x, ga - .4, ga + a.e - 1.9, a.z, 1, 1, C, 14, false); } }
}
// ---- footpaths, medians, islands, apron
export function paving(rows, H, tiles) {
  const TOP = [.24, .34, .42, .05];
  for (const r of rows) { const k = r[0], rings = r.slice(3).map(a => a.map(v => v / 10)); if (rings[0].length < 6) continue; const m = tiles(r[1] * NEAR + 125, r[2] * NEAR + 125).pave, t = TOP[k], K = [k, 0, 0, 0]; flat(m, rings, (x, z) => H(x, z) + t, (x, z) => [[x, z], K]);
    if (k < 3) for (const g of rings) { let s = 0, ar = 0, n = g.length / 2; for (let i = 0; i < n; i++) { const j = (i + 1) % n; ar += g[i * 2] * g[j * 2 + 1] - g[j * 2] * g[i * 2 + 1]; } const sg = (g === rings[0] ? 1 : -1) * Math.sign(ar); for (let i = 0; i < n; i++) { const j = (i + 1) % n, ax = g[i * 2], az = g[i * 2 + 1], bx = g[j * 2], bz = g[j * 2 + 1], l = Math.hypot(bx - ax, bz - az); if (l < .02) continue; const nx = (bz - az) / l * sg, nz = -(bx - ax) / l * sg, S = [10 + k, 0, 0, 0], a = m.vert(ax, H(ax, az) - .05, az, nx, 0, nz, [s, 0], S), b = m.vert(bx, H(bx, bz) - .05, bz, nx, 0, nz, [s + l, 0], S), c = m.vert(bx, H(bx, bz) + t, bz, nx, 0, nz, [s + l, 1], S), d = m.vert(ax, H(ax, az) + t, az, nx, 0, nz, [s, 1], S); sg > 0 ? (m.tri(a, c, b), m.tri(a, d, c)) : (m.tri(a, b, c), m.tri(a, c, d)); s += l; } } }
}
export function groundTile(x0, z0, H, size) { const m = new Mesh({}), k = size / 50, id = []; for (let j = 0; j <= k; j++) for (let i = 0; i <= k; i++) { const x = x0 + i * 50, z = z0 + j * 50, e = 25, nx = (H(x - e, z) - H(x + e, z)) / 50, nz = (H(x, z - e) - H(x, z + e)) / 50, l = Math.hypot(nx, 1, nz); id.push(m.vert(x, H(x, z), z, nx / l, 1 / l, nz / l)); } for (let j = 0; j < k; j++) for (let i = 0; i < k; i++) { const a = j * (k + 1) + i, b = a + 1, c = a + k + 1, d = c + 1; m.tri(id[a], id[c], id[b]); m.tri(id[b], id[c], id[d]); } return m.out(); }
// ---- walls along lines: river sides and parapets, airport wall, park railings, rail track, runway
export function linework(map, H, tiles) {
  for (const w of map.walls) { const k = w[0], n = (w.length - 1) / 2; for (let i = 1; i < n; i++) { const ax = w[i * 2 - 1] / 10, az = w[i * 2] / 10, bx = w[i * 2 + 1] / 10, bz = w[i * 2 + 2] / 10, l = Math.hypot(bx - ax, bz - az); if (l < .05) continue; const ux = (bx - ax) / l, uz = (bz - az) / l, x = (ax + bx) / 2, z = (az + bz) / 2, y = H(x, z), m = tiles(x, z).prop;
    if (k === 0) { obox(m, x, y + .4, z, ux, uz, l / 2 + .1, .55, .16, [198, 194, 184, 255], false); obox(m, x, y + .99, z, ux, uz, l / 2 + .1, .05, .22, [176, 120, 92, 255], false); }
    else if (k === 3) obox(m, x, y - 2.1, z, ux, uz, l / 2 + .05, 2.12, .12, [158, 154, 146, 255], false);
    else if (k === 1) { obox(m, x, y + 1.2, z, ux, uz, l / 2, 1.4, .12, [214, 204, 186, 255], false); obox(m, ax, y + 1.35, az, ux, uz, .2, 1.55, .2, [186, 120, 96, 255], false); obox(m, x, y + 2.95, z, ux, uz, l / 2, .02, .12, [120, 122, 126, 200]); }
    else { obox(m, x, y + .2, z, ux, uz, l / 2, .28, .1, [200, 150, 124, 255], false); obox(m, x, y + 1.2, z, ux, uz, l / 2, .025, .025, [44, 84, 62, 200]); obox(m, x, y + .62, z, ux, uz, l / 2, .02, .02, [44, 84, 62, 200]); const c = Math.ceil(l / .45); for (let j = 0; j < c; j++) obox(m, ax + ux * j * l / c, y + .86, az + uz * j * l / c, ux, uz, .013, .38, .013, [44, 84, 62, 200], false); } } }
  // gates mapped in OpenStreetMap: two pillars, leaves standing open
  for (const g of map.gates || []) { const x = g[0] / 10, z = g[1] / 10, a = g[2] / 100, h = g[3] / 10, dx = Math.sin(a), dz = Math.cos(a), nx = -dz, nz = dx, m = tiles(x, z).prop, big = h > 3.5, P = big ? [206, 150, 118, 255] : [222, 208, 184, 255], I = (g[0] & 3) ? [38, 44, 52, 200] : [120, 40, 34, 200]; for (const s of [-1, 1]) { const px = x + nx * h * s, pz = z + nz * h * s, y = H(px, pz), t = big ? 1.5 : 1.15; obox(m, px, y + t - .2, pz, dx, dz, .24, t + .2, .24, P, false); obox(m, px, y + t * 2 + .06, pz, dx, dz, .31, .06, .31, [238, 232, 220, 255]); tube(m, px, y + t * 2 + .12, y + t * 2 + .4, pz, .13, .1, [250, 236, 200, 120], 8); const L = Math.min(2.6, h * .92), cx = px + dx * (L / 2 + .25), cz = pz + dz * (L / 2 + .25), b = t * .82; for (const e of [.12, b, b * 1.88]) obox(m, cx, y + e, cz, dx, dz, L / 2, .035, .03, I); for (let i = 0; i <= L / .16; i++) obox(m, px + dx * (.25 + i * .16), y + b, pz + dz * (.25 + i * .16), dx, dz, .011, b * .9, .011, I, false); } }
  for (const r of map.rail) { const n = r.length / 2; for (let i = 1; i < n; i++) { const ax = r[i * 2 - 2] / 10, az = r[i * 2 - 1] / 10, bx = r[i * 2] / 10, bz = r[i * 2 + 1] / 10, l = Math.hypot(bx - ax, bz - az), x = (ax + bx) / 2, z = (az + bz) / 2; if (l < .1 || Math.abs(x) > 3000 || Math.abs(z) > 3000) continue; const ux = (bx - ax) / l, uz = (bz - az) / l, y = H(x, z), m = tiles(x, z).prop; obox(m, x, y, z, ux, uz, l / 2 + .1, .1, 1.6, [126, 112, 98, 255], false); for (const s of [-.84, .84]) obox(m, x - uz * s, y + .2, z + ux * s, ux, uz, l / 2, .07, .035, [150, 118, 96, 200], false); for (let j = 0; j < l / .9; j++) obox(m, ax + ux * j * .9, y + .12, az + uz * j * .9, ux, uz, .13, .05, 1.35, [168, 162, 152, 255], false); } }
  const hw = [22.5, 9], W = [225, 225, 220, 255], Y = [230, 180, 40, 255]; for (const r of map.aero) { const k = r[0], n = (r.length - 1) / 2; for (let i = 1; i < n; i++) { const ax = r[i * 2 - 1] / 10, az = r[i * 2] / 10, bx = r[i * 2 + 1] / 10, bz = r[i * 2 + 2] / 10, l = Math.hypot(bx - ax, bz - az), x = (ax + bx) / 2, z = (az + bz) / 2; if (l < .1 || Math.abs(x) > 3000 || Math.abs(z) > 3000) continue; const ux = (bx - ax) / l, uz = (bz - az) / l, m = tiles(x, z).prop, nx = -uz, nz = ux, Q = (o, h, y, c, a = 0, b = l) => { const v = [[a, -h], [b, -h], [b, h], [a, h]].map(([s, t]) => { const px = ax + ux * s + nx * (o + t), pz = az + uz * s + nz * (o + t); return m.vert(px, H(px, pz) + y, pz, 0, 1, 0, c); }); m.quad(v[3], v[2], v[1], v[0]); }; Q(0, hw[k], k ? .05 : .07, k ? [88, 88, 88, 255] : [70, 71, 73, 255], -.5, l + .5); if (!k) { Q(0, .45, .1, W, 0, l * .55); for (const s of [-21, 21]) Q(s, .45, .1, W); } else Q(0, .12, .1, Y); } }
}
export function water(map, H, tiles) { const m = new Mesh({}); for (const r of map.river) flat(m, r.map(a => a.map(v => v / 10)), (x, z) => H(x, z) - 3.1, () => []); return m.out(); }
export function wires(map, H, tiles) { for (const c of map.poles) for (let i = 2; i < c.length; i += 2) { const ax = c[i - 2] / 10, az = c[i - 1] / 10, bx = c[i] / 10, bz = c[i + 1] / 10, l = Math.hypot(bx - ax, bz - az); if (l > 60 || l < 5) continue; const ux = (bx - ax) / l, uz = (bz - az) / l, W = tiles((ax + bx) / 2, (az + bz) / 2).wire; for (const [o, h] of [[-.55, 7.7], [0, 7.95], [.55, 7.7], [.1, 6.3]]) { let q; for (let k = 0; k <= 5; k++) { const t = k / 5, x = ax + (bx - ax) * t - uz * o, z = az + (bz - az) * t + ux * o, y = H(ax, az) * (1 - t) + H(bx, bz) * t + h - 4 * t * (1 - t) * l * (h < 7 ? .028 : .016), v = [x, y, z]; if (q) W.push(...q, ...v); q = v; } } } }
