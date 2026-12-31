"use strict";
const test = require("node:test"), assert = require("node:assert");
const { crear, puros: P } = require("./caja");

/* Firestore de mentira, lo justo para probar la función completa sin tocar la base real.
   Las transacciones revisan que lo leído no haya cambiado y reintentan, como hace Firestore. */
function base(ini) {
  const M = new Map(Object.entries(ini || {})), V = new Map(), ver = (p) => V.get(p) || 0;
  const pon = (p, d) => { M.set(p, d); V.set(p, ver(p) + 1); V.set("*", ver("*") + 1); };
  const snap = (p) => { const d = M.get(p); return { exists: !!d, id: p.split("/").pop(), ref: ref(p), data: () => structuredClone(d) }; };
  const pausa = () => new Promise((r) => setImmediate(r));
  function ref(p) { return { p, get: async () => { await pausa(); return snap(p); } }; }
  function col(c, f, lim) {
    return { q: true, where: (k, _o, v) => col(c, (d) => d[k] === v, lim), limit: (n) => col(c, f, n), orderBy: () => col(c, f, lim),
      get: async () => { await pausa(); return { docs: [...M.keys()].filter((p) => p.startsWith(c + "/") && (!f || f(M.get(p)))).slice(0, lim || 1e9).map(snap) }; } };
  }
  const aplicar = (w) => { for (const [t, r, d] of w) { if (t === "create" && M.has(r.p)) throw new Error("ALREADY_EXISTS"); if (t === "update") { assert(M.has(r.p)); pon(r.p, Object.assign({}, M.get(r.p), d)); } else pon(r.p, d); } };
  return { M, doc: ref, collection: (c) => col(c), getAll: async (...r) => { await pausa(); return r.map((x) => snap(x.p)); },
    batch() { const w = []; return { set: (r, d) => w.push(["set", r, d]), commit: async () => aplicar(w) }; },
    async runTransaction(f) {
      for (let i = 0; i < 200; i++) {
        const v0 = ver("*"), w = [];   // más estricto que Firestore: cualquier cambio obliga a reintentar
        const out = await f({ get: (r) => { assert(!w.length, "leer antes de escribir"); return r.get(); }, getAll: async (...r) => { assert(!w.length); await pausa(); return r.map((x) => snap(x.p)); },
          set: (r, d) => w.push(["set", r, d]), update: (r, d) => w.push(["update", r, d]), create: (r, d) => w.push(["create", r, d]) });
        if (ver("*") !== v0) continue;
        aplicar(w); return out;
      }
      throw new Error("muchos reintentos");
    } };
}
const SID = (n) => "7656119800000" + String(1000 + n);
const item = (o) => Object.assign({ nombre: "X", rareza: "INMORTAL", precio: 0.5, stock: 3, heroe: "Pudge", img: "https://a.b/c" }, o);
function mundo(o) {
  o = Object.assign({ gente: 1, cfg: {}, nick: "Ana RAYAS.trade", az: [0.5, 0], items: { a: item({ nombre: "A" }), b: item({ nombre: "B" }), z: item({ nombre: "Z", precio: 5 }) } }, o);
  const ini = { "rayas_caja/config": Object.assign({ activa: true, porDia: 20, prob: 0.01, tope: 0.5, comunes: ["a", "b"], especiales: ["z"] }, o.cfg) };
  for (const k in o.items) ini["rayas_items/" + k] = o.items[k];
  for (let i = 1; i <= o.gente; i++) { ini["rayas_users/u" + i] = { nombre: "U" + i, tradelink: "" }; ini["steam_links/" + SID(i)] = { uid: "u" + i }; }
  const db = base(ini), w = { db, nick: o.nick, az: o.az, k: 0 };
  const F = crear({ admin: { firestore: { FieldValue: { serverTimestamp: () => "ahora" } } }, db, onRequest: (_x, f) => f, REGION: "x", ORIGENES: [], ADMIN_UID: "jefe",
    uidDeLaPeticion: async (r) => r.uid || null, dentroDelLimite: async () => true, ipDeLaPeticion: (r) => r.ip || r.uid || "ip", azar: () => w.az[w.k++ % w.az.length],
    fetch: async () => ({ ok: true, text: async () => w.nick === null ? "" : "<steamID><![CDATA[" + w.nick + "]]></steamID>" }) });
  w.pide = async (uid, body, ip) => { const out = { s: 200 }; await F.atender({ method: "POST", uid, body, ip }, { status(c) { out.s = c; return this; }, json(j) { out.j = j; return this; } }); return out; };
  w.stock = (k) => db.M.get("rayas_items/" + k).stock;
  return w;
}

test("nick: con la marca, sin importar mayúsculas", () => { assert(P.nickOk("Juan RAYAS.TRADE")); assert(!P.nickOk("Juan rayas trade")); assert(!P.nickOk(null)); });
test("día en hora de Perú", () => { assert.equal(P.diaPeru(Date.parse("2026-12-24T04:59:00Z")), "2026-12-23"); assert.equal(P.diaPeru(Date.parse("2026-12-24T05:00:00Z")), "2026-12-24"); });
test("sirve: solo inmortales activos, con stock, sin cooldown y dentro del precio", () => {
  const t = Date.now(); assert(P.sirve(item(), 0.5, t));
  [{ precio: 0.6 }, { stock: 0 }, { activo: false }, { rareza: "MÍTICO" }, { cooldownHasta: new Date(t + 1e6) }, { precio: 0 }].forEach((o) => assert(!P.sirve(item(o), 0.5, t), JSON.stringify(o)));
  assert(P.sirve(item({ cooldownHasta: new Date(t - 1e6) }), 0.5, t));
});
test("sorteo: cerca del 1 % en 400 000 cajas y parejo entre items", () => {
  const N = 400000, c = {}; let e = 0;
  for (let i = 0; i < N; i++) { const s = P.sortear(["a", "b", "c", "d"], ["y", "z"], 0.01, P.azar(), P.azar()); if (s.especial) e++; c[s.item] = (c[s.item] || 0) + 1; }
  assert(Math.abs(e / N - 0.01) < 0.001, "especiales " + e / N); assert(Math.abs(c.y / e - 0.5) < 0.05); ["a", "b", "c", "d"].forEach((k) => assert(Math.abs(c[k] / N - 0.2475) < 0.006));
  assert.equal(P.sortear([], ["z"], 1, 0, 0), null); assert.equal(P.sortear(["a"], [], 1, 0, 0).especial, false);
});
test("configuración: rechaza lo que no va", () => {
  const ok = { activa: true, porDia: 20, prob: 0.01, tope: 0.5, comunes: ["a"], especiales: ["z"], tiktokLj: "@litlejacob" };
  assert.equal(P.validarConfig(ok).tiktokLj, "https://www.tiktok.com/@litlejacob");
  assert.equal(P.validarConfig(ok).cofre, false, "sin marcar, el cofre queda oculto a los clientes");
  assert.equal(P.validarConfig(Object.assign({}, ok, { cofre: true })).cofre, true);
  assert.equal(P.validarConfig(Object.assign({}, ok, { cofre: "si" })).cofre, false, "solo true lo prende");
  [{ porDia: 0 }, { porDia: 2.5 }, { prob: 0.5 }, { prob: "x" }, { tope: 5 }, { comunes: [] }, { especiales: ["a"] }, { comunes: ["a/b"] }, { tiktokRa: "javascript:alert(1)" }].forEach((o) => assert.throws(() => P.validarConfig(Object.assign({}, ok, o)), JSON.stringify(o)));
});
test("abrir: da el premio, baja 1 de stock y queda pendiente", async () => {
  const w = mundo(), r = await w.pide("u1", { accion: "abrir" });
  assert.equal(r.j.premio.n, "A"); assert.equal(r.j.estado, "pendiente"); assert.equal(w.stock("a"), 2); assert.equal(w.stock("b"), 3);
  const i = await w.pide("u1", { accion: "info" }); assert.equal(i.j.quedan, 19); assert.equal(i.j.cuenta.caja.premio.n, "A");
  assert(!("p" in r.j.premio) && !("p" in i.j.comunes[0]) && !("p" in i.j.especiales[0]), "el cliente no recibe precios");
});
test("abrir: sale el especial cuando toca", async () => { const w = mundo({ az: [0.005, 0] }), r = await w.pide("u1", { accion: "abrir" }); assert.equal(r.j.premio.n, "Z"); assert.equal(r.j.premio.esp, true); assert.equal(w.stock("z"), 2); });
test("abrir: 10 clics a la vez dan una sola caja", async () => {
  const w = mundo(), rs = await Promise.all(Array.from({ length: 10 }, () => w.pide("u1", { accion: "abrir" })));
  assert.equal(w.stock("a") + w.stock("b"), 5); assert.equal(rs.filter((r) => r.s === 200 && !r.j.ya).length, 1);
});
test("abrir: 30 personas a la vez no pasan del tope del día ni del stock", async () => {
  const w = mundo({ gente: 30, cfg: { porDia: 5 } }), rs = await Promise.all(Array.from({ length: 30 }, (_, i) => w.pide("u" + (i + 1), { accion: "abrir" })));
  assert.equal(rs.filter((r) => r.s === 200).length, 5); assert.equal(w.stock("a") + w.stock("b"), 1);
  const x = mundo({ gente: 10, items: { a: item({ stock: 2 }) }, cfg: { comunes: ["a"], especiales: [] } }), xs = await Promise.all(Array.from({ length: 10 }, (_, i) => x.pide("u" + (i + 1), { accion: "abrir" })));
  assert.equal(xs.filter((r) => r.s === 200).length, 2); assert.equal(x.stock("a"), 0);
});
test("abrir: máximo 3 por conexión al día", async () => { const w = mundo({ gente: 5 }); const s = []; for (let i = 1; i <= 5; i++) s.push((await w.pide("u" + i, { accion: "abrir" }, "misma")).s); assert.deepEqual(s, [200, 200, 200, 429, 429]); });
test("abrir: se niega sin sesión, sin Steam, sin nick, apagada, o si Steam no responde", async () => {
  assert.equal((await mundo().pide(null, { accion: "abrir" })).s, 401); assert.equal((await mundo().pide("otro", { accion: "abrir" })).s, 400);
  for (const o of [{ nick: "Ana" }, { nick: null }, { cfg: { activa: false } }]) { const w = mundo(o), r = await w.pide("u1", { accion: "abrir" }); assert.notEqual(r.s, 200); assert.equal(w.stock("a"), 3); }
});
test("una cuenta con 2 Steam vinculados abre una sola", async () => { const w = mundo(); await w.pide("u1", { accion: "abrir" }); w.db.M.set("steam_links/76561190000000001", { uid: "u1" }); const r = await w.pide("u1", { accion: "abrir" }); assert.equal(r.j.ya, true); assert.equal(w.stock("a"), 2); });
test("panel: solo el admin; anular devuelve el item una sola vez", async () => {
  const w = mundo(); await w.pide("u1", { accion: "abrir" });
  for (const a of ["admin", "guardar", "entrega", "nick"]) assert.equal((await w.pide("u1", { accion: a, id: SID(1), estado: "anulado" })).s, 403);
  assert.equal((await w.pide("jefe", { accion: "admin" })).j.cajas.length, 1);
  assert.equal((await w.pide("jefe", { accion: "entrega", id: SID(1), estado: "entregado" })).s, 200);
  assert.equal((await w.pide("jefe", { accion: "entrega", id: SID(1), estado: "anulado" })).s, 400);
  await w.pide("jefe", { accion: "entrega", id: SID(1), estado: "pendiente" });
  assert.equal((await w.pide("jefe", { accion: "entrega", id: SID(1), estado: "anulado" })).s, 200); assert.equal(w.stock("a"), 3);
  assert.equal((await w.pide("jefe", { accion: "entrega", id: SID(1), estado: "anulado" })).s, 400); assert.equal(w.stock("a"), 3);
});
test("panel: no deja guardar un común caro y publica el interruptor", async () => {
  const w = mundo(), c = { activa: true, porDia: 20, prob: 0.01, tope: 0.5, comunes: ["a"], especiales: ["z"] };
  assert.equal((await w.pide("jefe", { accion: "guardar", config: Object.assign({}, c, { comunes: ["z"], especiales: [] }) })).s, 400);
  assert.equal((await w.pide("jefe", { accion: "guardar", config: c })).s, 200); assert.equal(w.db.M.get("live/caja").activa, true);
  assert.equal(w.db.M.get("live/caja").cofre, false); assert.equal((await w.pide("u1", { accion: "info" })).j.cofre, false);
  assert.equal((await w.pide("jefe", { accion: "guardar", config: Object.assign({}, c, { cofre: true }) })).s, 200);
  assert.equal(w.db.M.get("live/caja").cofre, true); assert.equal((await w.pide("u1", { accion: "info" })).j.cofre, true, "los clientes reciben el interruptor del cofre");
});
