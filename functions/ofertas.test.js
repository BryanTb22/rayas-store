"use strict";
// 🔥 Ofertas (28/12/2026): lista fresca del panel, mismo precio que vio el cliente y respuesta del panel → enviado / devuelto / revisar.
const test = require("node:test");
const assert = require("node:assert/strict");
const o = require("./ofertas");

const resp = (status, j) => ({ ok: status >= 200 && status < 300, status, json: async () => j });

test("leerLista: solo con la lista fresca y la compra prendida", async () => {
  const ahora = Date.now();
  const l = await o.leerLista(async () => resp(200, { ts: ahora - 1000, compra: true, items: [{ n: "A", p: 10 }] }), ahora);
  assert.equal(l.get("A").p, 10);
  await assert.rejects(o.leerLista(async () => resp(200, { ts: ahora - 6 * 60000, compra: true, items: [] }), ahora), /LISTA_CAIDA/);
  await assert.rejects(o.leerLista(async () => resp(502, null), ahora), /LISTA_CAIDA/);
  await assert.rejects(o.leerLista(async () => { throw new Error("caído"); }, ahora), /LISTA_CAIDA/);
  await assert.rejects(o.leerLista(async () => resp(200, { ts: ahora, compra: false, items: [] }), ahora), /APAGADO/);
});

test("elegir: el mismo item al mismo precio", () => {
  const l = new Map([["A", { n: "A", p: 10.5 }], ["B", { n: "B", p: 0 }]]);
  assert.equal(o.elegir(l, "A", 10.5).n, "A");
  assert.equal(o.elegir(l, "A", "10.50").n, "A");
  assert.throws(() => o.elegir(l, "A", 10), (e) => e.message === "PRECIO_CAMBIO" && e.precio === 10.5);
  assert.throws(() => o.elegir(l, "Z", 1), /NO_EXISTE/);
  assert.throws(() => o.elegir(l, "B", 0), /NO_EXISTE/);
});

test("tradeValido", () => {
  assert.equal(o.tradeValido("https://steamcommunity.com/tradeoffer/new/?partner=123&token=abcD_1"), true);
  assert.equal(o.tradeValido("https://evil.com/tradeoffer/new/?partner=123&token=abcD"), false);
  assert.equal(o.tradeValido("https://steamcommunity.com/tradeoffer/new/?partner=123&token=ab"), false);
});

const datos = { pedido: "ABC1", nombre: "A", precio: 10, tradelink: "x", cliente: "Juan" };
const sinEspera = { esperar: async () => {} };

test("pedirCompra: manda la clave y entiende ok / devolver / revisar", async () => {
  let pedido = null;
  const r = await o.pedirCompra(datos, "CLAVE", { ...sinEspera, pedir: async (u, op) => { pedido = { u, op }; return resp(200, { ok: true, estado: "comprado" }); } });
  assert.deepEqual(r, { estado: "enviado", mensaje: "" });
  assert.equal(pedido.u, o.URL_COMPRA);
  assert.equal(pedido.op.headers["x-ofertas-clave"], "CLAVE");
  assert.deepEqual(JSON.parse(pedido.op.body), datos);
  const d = await o.pedirCompra(datos, "C", { ...sinEspera, pedir: async () => resp(200, { ok: false, devolver: true, motivo: "agotado", mensaje: "Se agotó" }) });
  assert.deepEqual([d.estado, d.motivo], ["devuelto", "agotado"]);
  const v = await o.pedirCompra(datos, "C", { ...sinEspera, pedir: async () => resp(200, { ok: false, devolver: false, revisar: true, mensaje: "?" }) });
  assert.equal(v.estado, "revisar");
  const k = await o.pedirCompra(datos, "C", { ...sinEspera, pedir: async () => resp(401, { error: "Clave no válida" }) });
  assert.equal(k.estado, "devuelto");
});

test("pedirCompra: 'en curso' o sin conexión → vuelve a preguntar con el MISMO pedido; si nunca contesta, revisar (nunca devolver)", async () => {
  let n = 0;
  const r = await o.pedirCompra(datos, "C", { ...sinEspera, pedir: async () => { n++; if (n === 1) throw new Error("fetch failed"); if (n < 4) return resp(200, { ok: false, devolver: false, enCurso: true }); return resp(200, { ok: true }); } });
  assert.equal(r.estado, "enviado");
  assert.equal(n, 4);
  let t = 0;
  const nunca = await o.pedirCompra(datos, "C", { esperar: async () => { t += 60000; }, ahora: () => t, limiteMs: 300000, pedir: async () => resp(524, null) });
  assert.equal(nunca.estado, "revisar");
  // un 503 que no es del panel (túnel caído) tampoco devuelve
  const tunel = await o.pedirCompra(datos, "C", { esperar: async () => { t += 60000; }, ahora: () => t, limiteMs: 120000, pedir: async () => resp(503, { error: "x" }) });
  assert.equal(tunel.estado, "revisar");
});

test("textoCliente", () => {
  assert.match(o.textoCliente({ estado: "enviado" }), /acepta la oferta/);
  assert.match(o.textoCliente({ estado: "devuelto", motivo: "agotado" }), /agotó.*devolvimos/);
  assert.match(o.textoCliente({ estado: "revisar" }), /revisión/);
});

// 📦 (29/12/2026) después de "enviado": ¿aceptó, venció o la rechazó?
test("pedirEstados: manda la clave y los pedidos; sin respuesta clara no devuelve nada", async () => {
  let visto = null;
  const r = await o.pedirEstados(["RY-ABC12", "<malo>", "RY-XYZ34"], "clave", async (url, op) => { visto = { url, op }; return resp(200, { ok: true, estados: { "RY-ABC12": "devuelto", "RY-XYZ34": "esperando", OTRO: "devuelto" } }); });
  assert.equal(visto.url, o.URL_ESTADO);
  assert.equal(visto.op.headers["x-ofertas-clave"], "clave");
  assert.deepEqual(JSON.parse(visto.op.body), { pedidos: ["RY-ABC12", "RY-XYZ34"] });
  assert.deepEqual(r, { "RY-ABC12": "devuelto", "RY-XYZ34": "esperando" }, "solo los pedidos que se preguntaron");
  assert.deepEqual(await o.pedirEstados(["RY-ABC12"], "clave", async () => resp(401, { error: "Clave no válida" })), {});
  assert.deepEqual(await o.pedirEstados(["RY-ABC12"], "clave", async () => { throw new Error("caído"); }), {});
  assert.deepEqual(await o.pedirEstados([], "clave", async () => { throw new Error("no debería preguntar"); }), {});
});

test("trasEnvio: devuelve el saldo SOLO si la tienda devolvió el dinero; rechazado y error → revisar", () => {
  assert.deepEqual(o.trasEnvio("entregado"), { status: "entregado", motivo: "", devolver: false });
  assert.equal(o.trasEnvio("devuelto").devolver, true);
  assert.equal(o.trasEnvio("devuelto").status, "devuelto");
  assert.equal(o.trasEnvio("rechazado").devolver, false);
  assert.equal(o.trasEnvio("rechazado").status, "revisar");
  assert.equal(o.trasEnvio("revisar").devolver, false);
  assert.equal(o.trasEnvio("esperando"), null);
  assert.equal(o.trasEnvio("desconocido"), null);
  assert.equal(o.trasEnvio(undefined), null);
});
