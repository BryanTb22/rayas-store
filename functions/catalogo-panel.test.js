"use strict";
const test = require("node:test"), assert = require("node:assert");
const C = require("./catalogo-panel");
const T = 1e12, lista = [{ id: "w1", n: "Hook", p: 400, pagar: 1 }, { id: "cat-x", n: "Flame", p: 22.5, pagar: 1, f: "https://a/b" }, { id: "w2", n: "Caro", p: 9, pagar: 0 }];
const resp = (o, ok = true) => async () => ({ ok, json: async () => o });
const cat = () => C.leer(resp({ ts: T, items: lista }), T);

test("cobra el precio del panel y arma las líneas", async () => {
  assert.deepEqual(C.lineas(await cat(), { w1: 1, "cat-x": 1 }, { w1: 400, "cat-x": 22.5 }),
    [{ id: "w1", name: "Hook", qty: 1, price: 400 }, { id: "cat-x", name: "Flame", qty: 1, price: 22.5, img: "https://a/b" }]);
});
test("no cobra si el precio cambió, si solo va por WhatsApp, si son 2 iguales o si no existe", async () => {
  const c = await cat();
  assert.throws(() => C.lineas(c, { w1: 1 }, { w1: 350 }), (e) => e.message === "PRECIO_CAMBIO" && e.precio === 400);
  assert.throws(() => C.lineas(c, { w1: 1 }, {}), /PRECIO_CAMBIO/);
  assert.throws(() => C.lineas(c, { w2: 1 }, { w2: 9 }), /SOLO_WHATSAPP/);
  assert.throws(() => C.lineas(c, { w1: 2 }, { w1: 400 }), /SOLO_WHATSAPP/);
  assert.throws(() => C.lineas(c, { nada: 1 }, { nada: 1 }), /NO_EXISTE/);
});
test("sin la lista de ahora no se cobra", async () => {
  for (const f of [resp({}, false), resp({ ts: T - 3600000, items: lista }), resp({ items: lista }), async () => { throw new Error("red"); }]) await assert.rejects(C.leer(f, T), /CATALOGO_CAIDO/);
});
