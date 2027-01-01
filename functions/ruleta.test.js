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
// La ruleta de ejemplo: premio mayor de S/ 50 + 3 de ~S/ 5, 3 de ~S/ 2,5 y 3 de ~S/ 1 con sus unidades
function casillasDe(n) {
  const resto = n - 1, a = Math.round(resto * 0.15), b = Math.round(resto * 0.3), c = resto - a - b;
  const rep = (t, k) => Math.floor(t / 3) + (k < t % 3 ? 1 : 0);
  return [{ item: item("Mayor", 50), cant: 1 }]
    .concat([0, 1, 2].map((k) => ({ item: item("Cinco " + k, 5), cant: rep(a, k) })))
    .concat([0, 1, 2].map((k) => ({ item: item("Dos " + k, 2.5), cant: rep(b, k) })))
    .concat([0, 1, 2].map((k) => ({ item: item("Uno " + k, 1.2), cant: rep(c, k) })));
}

test("validarCasillas: 10 casillas, la 1.ª con 1 unidad, hasta S/ 200 en total", () => {
  const l = P.validarCasillas(casillasDe(54));
  assert.strictEqual(l.length, 10);
  assert.deepStrictEqual(l.map((x) => x.id), ["c1", "c2", "c3", "c4", "c5", "c6", "c7", "c8", "c9", "c10"]);
  assert.strictEqual(l[0].cant, 1);
  assert.strictEqual(P.unidadesCasillas(l), 54);
  assert.ok(P.costoCasillas(l) <= 200, "cuesta " + P.costoCasillas(l));
  assert.strictEqual(P.validarCasillas([{ item: item("Mayor", 50), cant: 7 }])[0].cant, 1, "el premio mayor siempre es 1");
  assert.throws(() => P.validarCasillas([{ item: item("Mayor", 50) }, { item: item("Caro", 10), cant: 16 }]), /cuestan S\/ 210/);
  assert.throws(() => P.validarCasillas(new Array(11).fill({ item: item("X", 1), cant: 1 })), /máximo 10/);
  assert.throws(() => P.validarCasillas([{ item: item("Arcana", 150), cant: 1 }]), /más de S\/ 100/);
  assert.strictEqual(P.validarCasillas([{ item: null, cant: 5 }])[0].cant, 0, "sin item no hay unidades");
});

test("aportes: pagado con saldo + rifas sin bono + saldo que le queda (sin devueltos ni pedidos sin saldo)", () => {
  const a = P.aportes(
    [{ uid: "ana", paidWith: "creditos", creditos: 30, status: "enviado" }, { uid: "ana", paidWith: "creditos", creditos: 99, status: "devuelto" },
      { uid: "beto", paidWith: "yape", creditos: 0, total: 80 }, { uid: "ana", paidWith: "creditos", creditos: 5, tienda: "litlejacob" }],
    [{ uid: "ana", costo: 20, bono: 5 }, { uid: "caro", costo: 10 }],
    [{ uid: "ana", nombre: "Ana", creditos: 2.5 }, { uid: "beto", nombre: "Beto", creditos: 0 }, { uid: "caro", nombre: "Caro", creditos: 0 }]);
  assert.deepStrictEqual(a.map((x) => [x.uid, x.monto]), [["ana", 47.5], ["caro", 10]]);
});

test("sorteo: el que más aportó gana SIEMPRE el premio mayor y es el único", () => {
  const part = Array.from({ length: 54 }, (_, k) => ({ uid: "u" + k, monto: k === 17 ? 900 : 3 + (k % 7) * 10 }));
  const cas = P.validarCasillas(casillasDe(54));
  for (const r of [0, 0.3, 0.99]) {
    const t = P.sortear(part, cas, () => r);
    assert.strictEqual(t.u17, "c1");
    assert.strictEqual(Object.values(t).filter((x) => x === "c1").length, 1, "nadie más gana el mayor");
    assert.strictEqual(Object.keys(t).length, 54, "todos ganan algo");
    const porCasilla = {}; Object.values(t).forEach((c) => { porCasilla[c] = (porCasilla[c] || 0) + 1; });
    cas.forEach((c) => assert.strictEqual(porCasilla[c.id] || 0, c.cant, "se reparten las unidades de " + c.id));
  }
});

test("sorteo: la mayoría recibe los baratos y quien aportó más saca más seguido los de S/ 5", () => {
  const part = [{ uid: "top", monto: 900 }, { uid: "mucho", monto: 200 }, { uid: "poco", monto: 5 }];
  for (let i = 0; i < 50; i++) part.push({ uid: "x" + i, monto: 5 + (i % 5) });
  const cas = P.validarCasillas(casillasDe(53));
  let s = 7; const rnd = () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };
  let cincoMucho = 0, cincoPoco = 0, baratos = 0, total = 0;
  for (let k = 0; k < 500; k++) {
    const t = P.sortear(part, cas, rnd);
    if (/^c[234]$/.test(t.mucho)) cincoMucho++;
    if (/^c[234]$/.test(t.poco)) cincoPoco++;
    Object.values(t).forEach((c) => { total++; if (/^c(8|9|10)$/.test(c)) baratos++; });
  }
  assert.ok(cincoMucho > cincoPoco * 3, "el que aportó S/ 200 saca S/ 5 mucho más seguido (" + cincoMucho + " vs " + cincoPoco + ")");
  assert.ok(baratos / total > 0.5, "más de la mitad recibe los de S/ 1");
});

test("participantes: sin repetidos y con monto", () => {
  const l = P.validarParticipantes([{ uid: "a", nombre: "Ana", monto: "50.5" }, { uid: "a", nombre: "Otra", monto: 10 }, { uid: "b", nombre: "", monto: 20 }]);
  assert.deepStrictEqual(l, [{ uid: "a", nombre: "Ana", monto: 50.5 }, { uid: "b", nombre: "Cliente", monto: 20 }]);
  assert.throws(() => P.validarParticipantes([{ uid: "c", nombre: "Cero", monto: 0 }]), /cuánto recargó Cero/);
  assert.throws(() => P.validarParticipantes([{ uid: "x/y", monto: 5 }]), /no válido/);
});

test("itemAEnviar y opciones: el suyo si sigue (hasta +15 %); si no, otro de igual o menor valor, sin tokens", () => {
  const premio = { valor: 30, item: item("Arma", 29) };
  assert.strictEqual(P.itemAEnviar(new Map([["Arma", item("Arma", 33)]]), premio).item.p, 33);
  assert.ok(P.itemAEnviar(new Map([["Arma", item("Arma", 40)]]), premio).cambiar);
  assert.ok(P.itemAEnviar(new Map(), premio).cambiar);
  const l = new Map([["Otro", item("Otro", 28)], ["Caro", item("Caro", 31)], ["Barato", item("Barato", 10)], ["Frostivus Treasure Redemption Token", item("Frostivus Treasure Redemption Token", 29)]]);
  assert.strictEqual(P.itemAEnviar(l, premio, "Otro").item.n, "Otro");
  assert.ok(P.itemAEnviar(l, premio, "Caro").error);
  assert.deepStrictEqual(P.opciones(l, 30).map((x) => x.n), ["Otro"], "sin los que valen más, los de menos de la mitad ni tokens");
});

test("flujo: guardar → sortear → el cliente ve la ruleta (con el premio mayor) → canjea sin cobrar saldo", async () => {
  const lista = casillasDe(3).map((x) => x.item);
  const { db, pedir, llamadas } = armar({ "rayas_users/ana": { nombre: "Ana", creditos: 7 }, "rayas_users/beto": { nombre: "Beto", creditos: 3, tradelink: "https://viejo" }, "rayas_users/caro": { nombre: "Caro" } }, { lista });
  const part = [{ uid: "ana", nombre: "Ana", monto: 100 }, { uid: "beto", nombre: "Beto", monto: 20 }, { uid: "caro", nombre: "Caro", monto: 5 }];
  let r = await pedir("ana", { accion: "guardar" });
  assert.strictEqual(r.st, 403, "solo el admin");
  r = await pedir("ADMIN", { accion: "guardar", activa: true, participantes: part, casillas: casillasDe(3) });
  assert.strictEqual(r.st, 200, JSON.stringify(r.j));
  assert.strictEqual((await pedir("ana", { accion: "info" })).j.activa, false, "sin sortear no se muestra");
  r = await pedir("ADMIN", { accion: "sortear" });
  assert.strictEqual(r.j.sorteados, 3, JSON.stringify(r.j));
  assert.strictEqual((await pedir("ADMIN", { accion: "sortear" })).st, 409, "no se sortea dos veces");
  r = await pedir("ana", { accion: "info" });
  assert.strictEqual(r.j.premio.id, "c1");
  assert.strictEqual(r.j.premio.valor, 50);
  r = await pedir("caro", { accion: "info" });
  assert.notStrictEqual(r.j.premio.id, "c1");
  assert.ok(r.j.rueda.some((x) => x.id === "c1" && x.n === "Mayor"), "el premio mayor sale en la ruleta de todos");
  assert.ok(r.j.rueda.every((x) => x.n), "solo casillas con item");
  await pedir("ana", { accion: "visto" });
  assert.strictEqual((await pedir("ana", { accion: "info" })).j.premio.visto, true);
  r = await pedir("ana", { accion: "canjear", tradelink: TRADE });
  assert.strictEqual(r.j.ok, true, JSON.stringify(r.j));
  assert.deepStrictEqual(llamadas[0], { pedido: "R1", nombre: "Mayor", precio: 50, tradelink: TRADE, cliente: "Ana" });
  const o = db.M.get("orders/R1");
  assert.strictEqual(o.total, 0); assert.strictEqual(o.regalo, true); assert.strictEqual(o.oferta, true); assert.strictEqual(o.status, "enviado");
  assert.strictEqual(db.M.get("rayas_users/ana").creditos, 7, "no toca el saldo");
  assert.strictEqual(db.M.get("rayas_users/ana").tradelink, TRADE, "guarda su trade link si no tenía");
  assert.strictEqual((await pedir("ana", { accion: "canjear", tradelink: TRADE })).st, 409, "no se canjea dos veces");
  assert.strictEqual((await pedir("ADMIN", { accion: "reiniciar" })).st, 409, "ya no se puede reiniciar");
  r = await pedir("nadie", { accion: "info" });
  assert.strictEqual(r.j.tiene, false); assert.strictEqual(r.j.participa, false); assert.deepStrictEqual(r.j.rueda, []);
});

test("admin: sugiere a los que aportaron (pedidos con saldo, rifas y saldo)", async () => {
  const { pedir } = armar({ "rayas_users/ana": { nombre: "Ana", creditos: 4 }, "rayas_users/beto": { nombre: "Beto", creditos: 0 },
    "orders/X1": { uid: "ana", paidWith: "creditos", creditos: 16, status: "enviado" }, "rayas_part/p_beto": { uid: "beto", costo: 9 } }, { lista: [item("A", 1)] });
  const r = await pedir("ADMIN", { accion: "admin" });
  assert.deepStrictEqual(r.j.recargas.map((x) => [x.nombre, x.monto]), [["Ana", 20], ["Beto", 9]]);
  assert.strictEqual(r.j.reglas.casillas, 10);
});

test("canje: si el item ya no está, ofrece otros de igual valor y manda el elegido", async () => {
  const lista = [item("Otro de 30", 29.5), item("Caro", 31)];
  const ini = { "rayas_users/ana": { nombre: "Ana" }, "rayas_ruleta/config": { activa: true, sorteo: { n: 1 }, participantes: [], casillas: [] },
    "rayas_ruleta_premios/ana": { uid: "ana", nombre: "Ana", monto: 10, premio: { id: "c2", valor: 30, item: item("Vendido", 28) }, estado: "ganado", code: "" } };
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
  const ini = () => ({ "rayas_users/ana": { nombre: "Ana" }, "rayas_ruleta/config": { activa: true, sorteo: { n: 1 }, participantes: [], casillas: [] },
    "rayas_ruleta_premios/ana": { uid: "ana", premio: { id: "c8", valor: 5, item: item("Chico", 4) }, estado: "ganado", code: "" } });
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
  await pedir("ADMIN", { accion: "guardar", activa: false, participantes: [{ uid: "a", nombre: "A", monto: 5 }], casillas: casillasDe(1) });
  assert.strictEqual((await pedir("ADMIN", { accion: "sortear" })).j.sorteados, 1);
  await pedir("ADMIN", { accion: "guardar", activa: true, participantes: [], casillas: [] });
  const c = db.M.get("rayas_ruleta/config");
  assert.strictEqual(c.activa, true); assert.strictEqual(c.participantes.length, 1);
  assert.ok(db.M.has("rayas_ruleta_premios/a"));
  const r = await pedir("ADMIN", { accion: "reiniciar" });
  assert.strictEqual(r.st, 200);
  assert.ok(!db.M.has("rayas_ruleta_premios/a"));
  assert.strictEqual(db.M.get("rayas_ruleta/config").sorteo, null);
});

test("sortear pide el premio mayor y tantas unidades como participantes", async () => {
  const { pedir } = armar({}, { lista: [] });
  const dos = [{ uid: "a", nombre: "A", monto: 5 }, { uid: "b", nombre: "B", monto: 4 }];
  await pedir("ADMIN", { accion: "guardar", activa: true, participantes: dos, casillas: casillasDe(5) });
  assert.match((await pedir("ADMIN", { accion: "sortear" })).j.error, /2 participantes y 5 unidades/);
  await pedir("ADMIN", { accion: "guardar", activa: true, participantes: dos, casillas: [{ item: null }, { item: item("X", 1), cant: 2 }] });
  assert.match((await pedir("ADMIN", { accion: "sortear" })).j.error, /premio mayor/);
  const g = await pedir("ADMIN", { accion: "guardar", activa: true, participantes: [], casillas: [{ item: item("M", 60) }, { item: item("Y", 10), cant: 15 }] });
  assert.match(g.j.error, /tope es S\/ 200/);
});

test("trasEnvioRegalo: venció → se puede volver a canjear", () => {
  assert.deepStrictEqual(P.trasEnvioRegalo("entregado"), { orden: "entregado", premio: "entregado", motivo: "" });
  assert.strictEqual(P.trasEnvioRegalo("devuelto").premio, "ganado");
  assert.strictEqual(P.trasEnvioRegalo("rechazado").premio, "revisar");
  assert.strictEqual(P.trasEnvioRegalo("esperando"), null);
});
