"use strict";
const test = require("node:test"), assert = require("node:assert");
const { crear, puros: P } = require("./ruleta");

/* Firestore de mentira (como en caja.test.js), con delete para "reiniciar". */
function base(ini) {
  const M = new Map(Object.entries(ini || {}));
  const snap = (p) => { const d = M.get(p); return { exists: !!d, id: p.split("/").pop(), ref: ref(p), data: () => structuredClone(d) }; };
  function ref(p) { return { p, get: async () => snap(p), update: async (d) => { assert(M.has(p), "update de algo que no existe: " + p); M.set(p, Object.assign({}, M.get(p), d)); } }; }
  function col(c, f) {
    return { where: (k, _o, v) => col(c, (d) => (!f || f(d)) && d[k] === v), limit: () => col(c, f), orderBy: () => col(c, f),
      get: async () => ({ docs: [...M.keys()].filter((p) => p.startsWith(c + "/") && p.split("/").length === 2 && (!f || f(M.get(p)))).map(snap) }) };
  }
  const poner = (t, r, d, o) => {
    if (t === "create") { if (M.has(r.p)) throw new Error("ALREADY_EXISTS"); M.set(r.p, d); }
    else if (t === "update") { assert(M.has(r.p)); M.set(r.p, Object.assign({}, M.get(r.p), d)); }
    else if (t === "delete") M.delete(r.p);
    else M.set(r.p, o && o.merge ? Object.assign({}, M.get(r.p) || {}, d) : d);
  };
  return { M, doc: ref, collection: (c) => col(c),
    batch() { const w = []; return { set: (r, d, o) => w.push(["set", r, d, o]), delete: (r) => w.push(["delete", r]), commit: async () => w.forEach((x) => poner(...x)) }; },
    async runTransaction(f) {
      const w = [];
      const out = await f({ get: (r) => { assert(!w.length, "leer antes de escribir"); return r.get(); },
        set: (r, d, o) => w.push(["set", r, d, o]), update: (r, d) => w.push(["update", r, d]), create: (r, d) => w.push(["create", r, d]) });
      w.forEach((x) => poner(...x));
      return out;
    } };
}
const FV = { serverTimestamp: () => "AHORA" };
const item = (n, p) => ({ n, p, f: "https://img/" + encodeURIComponent(n) });
function armar(ini, op) {
  const db = base(ini), o = op || {}, llamadas = [];
  const lista = new Map((o.lista || []).map((x) => [x.n, x]));
  const ofertas = {
    leerLista: async () => { throw new Error("la ruleta usa la lista de regalos, no la pública"); },
    leerListaRegalos: async (clave) => { assert.strictEqual(clave, "clave"); if (o.listaCaida) throw new Error("LISTA_CAIDA"); return lista; },
    tradeValido: (t) => /^https:\/\/steamcommunity\.com\/tradeoffer\/new\/\?partner=\d+&token=\w+$/.test(t),
    pedirCompra: async (d) => { llamadas.push(d); return o.respuesta || { estado: "enviado", mensaje: "" }; }
  };
  let n = 0;
  const f = crear({ admin: { firestore: { FieldValue: FV } }, db, onRequest: (_o, h) => h, REGION: "x", ORIGENES: [],
    uidDeLaPeticion: async (req) => req.uid || null, ADMIN_UID: "ADMIN", dentroDelLimite: async () => true, OFERTAS_KEY: { value: () => "clave" },
    ofertas, sets: { nuevoCodigo: () => "R" + (++n) }, azar: o.azar || (() => 0.5) });
  async function pedir(uid, body) {
    let st = 200, j = null;
    const res = { status(c) { st = c; return res; }, json(x) { j = x; return res; } };
    await f.atender({ method: "POST", uid, body }, res);
    return { st, j };
  }
  return { db, pedir, llamadas, lista };
}
const TRADE = "https://steamcommunity.com/tradeoffer/new/?partner=123&token=abc";
// un premio por participante con los montos sugeridos, cada uno con un item que cuesta 50 céntimos menos
const premiosLlenos = (n) => P.repartir(n).map((v, k) => ({ valor: v, item: item("Item " + (k + 1), cent(v - 0.5)) }));
const cent = (n) => Math.round(n * 100) / 100;
const suma = (l) => cent(l.reduce((a, b) => a + b, 0));

test("repartir: todos ganan, el primero un poco más, y nunca pasa de S/ 200", () => {
  assert.deepStrictEqual(P.repartir(8), [35, 28, 26, 25, 23, 21, 20, 18]);
  for (let n = 1; n <= 100; n++) {
    const v = P.repartir(n);
    assert.strictEqual(v.length, n);
    assert.ok(suma(v) <= 200, n + " participantes suman " + suma(v));
    assert.ok(v.every((x) => x >= 1 && x <= 60));
    for (let k = 1; k < n; k++) assert.ok(v[k] <= v[k - 1], "van bajando");
    if (n > 1) assert.ok(v[1] < v[0], "el que más recargó siempre gana más (" + n + ": " + v.slice(0, 2) + ")");
  }
  assert.deepStrictEqual(P.repartir(3), [60, 51, 45]);
  assert.ok(suma(P.repartir(9)) >= 190, "se usa casi todo el presupuesto");
  assert.deepStrictEqual(P.repartir(0), []);
});

test("validarPremios: del mayor al menor, S/ 1 a S/ 60 cada uno, suma hasta S/ 200", () => {
  const p = P.validarPremios([{ valor: 20, item: null }, { valor: 35, item: item("Top", 34) }, { valor: 5, item: item("Chico", 4.2) }]);
  assert.deepStrictEqual(p.map((x) => [x.id, x.valor]), [["p1", 35], ["p2", 20], ["p3", 5]]);
  assert.throws(() => P.validarPremios([{ valor: 30, item: item("Caro", 31) }]), /S\/ 30 no puede/);
  assert.throws(() => P.validarPremios([{ valor: 61 }]), /de S\/ 1 a S\/ 60/);
  assert.throws(() => P.validarPremios([{ valor: 60 }, { valor: 60 }, { valor: 60 }, { valor: 30 }]), /suman S\/ 210/);
  assert.deepStrictEqual(P.validarPremios([]), []);
});

test("participantes: sin repetidos y con monto", () => {
  const l = P.validarParticipantes([{ uid: "a", nombre: "Ana", monto: "50.5" }, { uid: "a", nombre: "Otra", monto: 10 }, { uid: "b", nombre: "", monto: 20 }]);
  assert.deepStrictEqual(l, [{ uid: "a", nombre: "Ana", monto: 50.5 }, { uid: "b", nombre: "Cliente", monto: 20 }]);
  assert.throws(() => P.validarParticipantes([{ uid: "c", nombre: "Cero", monto: 0 }]), /cuánto recargó Cero/);
  assert.throws(() => P.validarParticipantes([{ uid: "x/y", monto: 5 }]), /no válido/);
});

test("sorteo: el que más recargó gana SIEMPRE el premio mayor", () => {
  const part = [{ uid: "a", monto: 20 }, { uid: "top", monto: 300 }, { uid: "c", monto: 50 }];
  const pr = P.validarPremios(premiosLlenos(3));
  for (const r of [0, 0.3, 0.99]) {
    const t = P.sortear(part, pr, () => r);
    assert.strictEqual(t.top, "p1");
    assert.strictEqual(Object.keys(t).length, 3);
    assert.strictEqual(new Set(Object.values(t)).size, 3, "cada uno gana un premio distinto");
  }
});

test("sorteo: todos ganan y más recarga = más chance del segundo premio", () => {
  const part = [{ uid: "top", monto: 1000 }, { uid: "mucho", monto: 90 }, { uid: "poco", monto: 10 }];
  for (let i = 0; i < 5; i++) part.push({ uid: "x" + i, monto: 10 });
  const pr = P.validarPremios(premiosLlenos(8));
  let s = 12345; const rnd = () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };
  let grandeMucho = 0, grandePoco = 0;
  for (let k = 0; k < 2000; k++) {
    const t = P.sortear(part, pr, rnd);
    if (t.mucho === "p2") grandeMucho++;
    if (t.poco === "p2") grandePoco++;
    assert.strictEqual(Object.keys(t).length, 8, "los 8 ganan");
    assert.strictEqual(t.top, "p1");
  }
  assert.ok(grandeMucho > grandePoco * 3, "el que recargó S/ 90 saca el 2.º premio mucho más seguido (" + grandeMucho + " vs " + grandePoco + ")");
});

test("itemAEnviar: el suyo si sigue (hasta +15 %), si no hay que elegir otro de igual o menor valor", () => {
  const premio = { valor: 30, item: item("Arma", 29) };
  assert.strictEqual(P.itemAEnviar(new Map([["Arma", item("Arma", 33)]]), premio).item.p, 33);
  assert.ok(P.itemAEnviar(new Map([["Arma", item("Arma", 40)]]), premio).cambiar);
  assert.ok(P.itemAEnviar(new Map(), premio).cambiar);
  const l = new Map([["Otro", item("Otro", 28)], ["Caro", item("Caro", 31)], ["Barato", item("Barato", 10)]]);
  assert.strictEqual(P.itemAEnviar(l, premio, "Otro").item.n, "Otro");
  assert.ok(P.itemAEnviar(l, premio, "Caro").error);
  assert.deepStrictEqual(P.opciones(l, 30).map((x) => x.n), ["Otro"], "sin los que valen más ni los de menos de la mitad");
});

test("flujo: guardar → sortear → el cliente ve su regalo → canjea → se compra sin cobrar saldo", async () => {
  const lista = premiosLlenos(2).map((x) => x.item);
  const { db, pedir, llamadas } = armar({ "rayas_users/ana": { nombre: "Ana", creditos: 7 }, "rayas_users/beto": { nombre: "Beto", creditos: 3, tradelink: "https://viejo" } }, { lista });
  let r = await pedir("ana", { accion: "guardar" });
  assert.strictEqual(r.st, 403, "solo el admin");
  r = await pedir("ADMIN", { accion: "guardar", activa: true, participantes: [{ uid: "ana", nombre: "Ana", monto: 100 }, { uid: "beto", nombre: "Beto", monto: 20 }], premios: premiosLlenos(2) });
  assert.strictEqual(r.st, 200, JSON.stringify(r.j));
  assert.strictEqual((await pedir("ana", { accion: "info" })).j.activa, false, "sin sortear no se muestra");
  r = await pedir("ADMIN", { accion: "sortear" });
  assert.strictEqual(r.j.sorteados, 2);
  assert.strictEqual((await pedir("ADMIN", { accion: "sortear" })).st, 409, "no se sortea dos veces");
  r = await pedir("ana", { accion: "info" });
  assert.strictEqual(r.j.premio.id, "p1");
  assert.strictEqual(r.j.premio.valor, 60);
  assert.strictEqual(r.j.rueda.length, 2);
  assert.strictEqual(r.j.premio.visto, false);
  await pedir("ana", { accion: "visto" });
  assert.strictEqual((await pedir("ana", { accion: "info" })).j.premio.visto, true);
  r = await pedir("ana", { accion: "canjear", tradelink: TRADE });
  assert.strictEqual(r.j.ok, true, JSON.stringify(r.j));
  assert.deepStrictEqual(llamadas[0], { pedido: "R1", nombre: "Item 1", precio: 59.5, tradelink: TRADE, cliente: "Ana" });
  const o = db.M.get("orders/R1");
  assert.strictEqual(o.total, 0); assert.strictEqual(o.regalo, true); assert.strictEqual(o.oferta, true); assert.strictEqual(o.status, "enviado");
  assert.strictEqual(db.M.get("rayas_users/ana").creditos, 7, "no toca el saldo");
  assert.strictEqual(db.M.get("rayas_users/ana").tradelink, TRADE, "guarda su trade link si no tenía");
  assert.strictEqual(db.M.get("rayas_ruleta_premios/ana").estado, "enviado");
  assert.strictEqual((await pedir("ana", { accion: "canjear", tradelink: TRADE })).st, 409, "no se canjea dos veces");
  assert.strictEqual((await pedir("ADMIN", { accion: "reiniciar" })).st, 409, "ya no se puede reiniciar");
  r = await pedir("nadie", { accion: "info" });
  assert.strictEqual(r.j.tiene, false); assert.strictEqual(r.j.participa, false); assert.deepStrictEqual(r.j.rueda, []);
});

test("canje: si el item ya no está, ofrece otros de igual valor y manda el elegido", async () => {
  const lista = [item("Otro de 30", 29.5), item("Caro", 31)];
  const ini = { "rayas_users/ana": { nombre: "Ana" }, "rayas_ruleta/config": { activa: true, sorteo: { n: 1 }, participantes: [], premios: [] },
    "rayas_ruleta_premios/ana": { uid: "ana", nombre: "Ana", monto: 10, premio: { id: "p2", valor: 30, item: item("Vendido", 28) }, estado: "ganado", code: "" } };
  const { db, pedir, llamadas } = armar(ini, { lista });
  let r = await pedir("ana", { accion: "canjear", tradelink: TRADE });
  assert.strictEqual(r.j.cambiar, true);
  assert.deepStrictEqual(r.j.opciones.map((x) => x.n), ["Otro de 30"]);
  assert.strictEqual(llamadas.length, 0);
  assert.strictEqual((await pedir("ana", { accion: "canjear", tradelink: TRADE, alterno: "Caro" })).st, 409);
  r = await pedir("ana", { accion: "canjear", tradelink: TRADE, alterno: "Otro de 30" });
  assert.strictEqual(r.j.ok, true);
  assert.strictEqual(db.M.get("rayas_ruleta_premios/ana").item.n, "Otro de 30");
});

test("canje: si el panel no pudo comprar, el regalo vuelve a 'ganado'; si no responde, queda en revisar", async () => {
  const ini = () => ({ "rayas_users/ana": { nombre: "Ana" }, "rayas_ruleta/config": { activa: true, sorteo: { n: 1 }, participantes: [], premios: [] },
    "rayas_ruleta_premios/ana": { uid: "ana", premio: { id: "p8", valor: 5, item: item("Chico", 4) }, estado: "ganado", code: "" } });
  let a = armar(ini(), { lista: [item("Chico", 4), item("Otro chico", 4.5)], respuesta: { estado: "devuelto", mensaje: "agotado", motivo: "agotado" } });
  let r = await a.pedir("ana", { accion: "canjear", tradelink: TRADE });
  assert.strictEqual(r.j.estado, "ganado"); assert.strictEqual(r.j.cambiar, true);
  assert.deepStrictEqual(r.j.opciones.map((x) => x.n), ["Otro chico"]);
  assert.strictEqual(a.db.M.get("rayas_ruleta_premios/ana").estado, "ganado");
  assert.strictEqual(a.db.M.get("orders/R1").status, "devuelto");
  a = armar(ini(), { lista: [item("Chico", 4)], respuesta: { estado: "revisar", mensaje: "sin respuesta" } });
  r = await a.pedir("ana", { accion: "canjear", tradelink: TRADE });
  assert.strictEqual(r.j.estado, "revisar");
  assert.strictEqual(a.db.M.get("rayas_ruleta_premios/ana").estado, "revisar");
  a = armar(ini(), { listaCaida: true });
  r = await a.pedir("ana", { accion: "canjear", tradelink: TRADE });
  assert.strictEqual(r.st, 503);
  assert.strictEqual(a.db.M.get("rayas_ruleta_premios/ana").estado, "ganado", "sin lista no se toca nada");
});

test("guardar después de sortear solo cambia el interruptor; reiniciar borra los premios si nadie canjeó", async () => {
  const { db, pedir } = armar({}, { lista: [] });
  await pedir("ADMIN", { accion: "guardar", activa: false, participantes: [{ uid: "a", nombre: "A", monto: 5 }], premios: premiosLlenos(1) });
  await pedir("ADMIN", { accion: "sortear" });
  await pedir("ADMIN", { accion: "guardar", activa: true, participantes: [], premios: [] });
  const c = db.M.get("rayas_ruleta/config");
  assert.strictEqual(c.activa, true); assert.strictEqual(c.participantes.length, 1);
  assert.ok(db.M.has("rayas_ruleta_premios/a"));
  const r = await pedir("ADMIN", { accion: "reiniciar" });
  assert.strictEqual(r.st, 200);
  assert.ok(!db.M.has("rayas_ruleta_premios/a"));
  assert.strictEqual(db.M.get("rayas_ruleta/config").sorteo, null);
});

test("sortear pide un premio por participante, todos con su item", async () => {
  const { pedir } = armar({}, { lista: [] });
  await pedir("ADMIN", { accion: "guardar", activa: true, participantes: [{ uid: "a", nombre: "A", monto: 5 }], premios: premiosLlenos(2) });
  assert.match((await pedir("ADMIN", { accion: "sortear" })).j.error, /un premio por participante/);
  await pedir("ADMIN", { accion: "guardar", activa: true, participantes: [{ uid: "a", nombre: "A", monto: 5 }], premios: [{ valor: 20, item: null }] });
  assert.match((await pedir("ADMIN", { accion: "sortear" })).j.error, /item de todos/);
  const g = await pedir("ADMIN", { accion: "guardar", activa: true, participantes: [], premios: [{ valor: 60 }, { valor: 60 }, { valor: 60 }, { valor: 60 }] });
  assert.match(g.j.error, /tope es S\/ 200/);
});

test("trasEnvioRegalo: venció → se puede volver a canjear", () => {
  assert.deepStrictEqual(P.trasEnvioRegalo("entregado"), { orden: "entregado", premio: "entregado", motivo: "" });
  assert.strictEqual(P.trasEnvioRegalo("devuelto").premio, "ganado");
  assert.strictEqual(P.trasEnvioRegalo("rechazado").premio, "revisar");
  assert.strictEqual(P.trasEnvioRegalo("esperando"), null);
});
