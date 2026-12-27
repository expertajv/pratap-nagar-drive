// Builds the city off the main thread. in: {start} or {near:[tx,tz]}  out: {far}, {ready}, {near}
import * as G from './gen.js';
let H, B, near = new Map(), signs = new Map();
const get = f => fetch(new URL('../data/' + f, import.meta.url)).then(r => { if (!r.ok) throw Error(f + ' ' + r.status); return r.json(); });
onmessage = async ({ data }) => {
  try {
    if (data.near) { const [x, z] = data.near, o = G.details(near.get(x + ',' + z) || [], H, signs); postMessage({ near: { x, z, ...o } }, [...G.transfers(o.mesh), ...G.transfers(o.signs)]); return; }
    const [map, bl, sg, pv] = await Promise.all(['map.json', 'buildings.json', 'signs.json', 'paving.json'].map(get)); H = G.ground(map); B = G.decode(bl);
    for (const [j, n, k] of sg) { if (!signs.has(j)) signs.set(j, []); signs.get(j).push([n, k]); }
    const far = new Map(), T = (x, z) => { const i = Math.floor(Math.max(-2999, Math.min(2999, x)) / G.FAR), j = Math.floor(Math.max(-2999, Math.min(2999, z)) / G.FAR), k = i + ',' + j; let t = far.get(k); if (!t) far.set(k, t = { i, j, b: [], road: new G.Mesh({ u: [Float32Array, 2], r: [Uint8Array, 4] }), pave: new G.Mesh({ u: [Float32Array, 2], r: [Uint8Array, 4] }), prop: G.prop(), wire: [] }); return t; };
    for (let i = -6; i < 6; i++) for (let j = -6; j < 6; j++) T(i * 500 + 9, j * 500 + 9);
    for (const b of B) { T(b.cx, b.cz).b.push(b); const k = Math.floor(b.cx / G.NEAR) + ',' + Math.floor(b.cz / G.NEAR); if (!near.has(k)) near.set(k, []); near.get(k).push(b); }
    postMessage({ say: 'Laying 4,800 roads' }); G.roads(G.roadnet(map), H, T); G.paving(pv, H, T); G.linework(map, H, T); G.wires(map, H, T);
    let n = 0; const list = [...far.values()]; for (const t of list) { const o = { i: t.i, j: t.j, build: G.shells(t.b, H), road: t.road.out(), pave: t.pave.out(), prop: t.prop.out(), ground: G.groundTile(t.i * 500, t.j * 500, H), wire: new Float32Array(t.wire) }; far.delete(t); postMessage({ far: o, n: ++n / list.length }, [...['build', 'road', 'pave', 'prop', 'ground'].flatMap(k => G.transfers(o[k])), o.wire.buffer]); }
    const w = G.water(map, H); postMessage({ water: w }, G.transfers(w)); postMessage({ ready: 1 });
  } catch (e) { postMessage({ error: String(e && e.stack || e) }); }
};
