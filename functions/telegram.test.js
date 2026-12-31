"use strict";
const test = require("node:test");
const assert = require("node:assert");
const tg = require("./telegram");

const datos = {
  code: "LJ-U28LZ6B", nombre: "DESU <x>", steamId: "123", email: "a@b.com", whatsapp: "+51 981 644 923",
  tradelink: "https://steamcommunity.com/tradeoffer/new/?partner=1&token=abc",
  items: [{ name: "Golden Item", qty: 2, price: 4.5, img: "fs:img-abc" }], total: 9, creditos: 9, creadoEn: new Date("2026-12-26T15:00:00Z"),
};

test("pedido nuevo: texto con items, total, cliente y foto", () => {
  const m = tg.pedidoNuevo("rayas", datos);
  assert.match(m.texto, /Pedido nuevo/);
  assert.match(m.texto, /LJ-U28LZ6B/);
  assert.match(m.texto, /2 × Golden Item — <b>S\/ 9\.00<\/b>/);
  assert.match(m.texto, /DESU &lt;x&gt;/);          // escapa HTML
  assert.match(m.texto, /wa\.me\/51981644923/);
  assert.match(m.texto, /tradeoffer\/new\/\?partner=1&amp;token=abc/);
  assert.match(m.texto, /Rayas Store/);
  assert.equal(m.foto, "https://us-central1-litlejacob-store.cloudfunctions.net/fotoCorreo?id=img-abc");
});

test("pedido en cooldown avisa que no se envíe aún", () => {
  const m = tg.pedidoNuevo("litlejacob", Object.assign({}, datos, { entrega: new Date("2026-12-30T15:00:00Z") }));
  assert.match(m.texto, /cooldown/);
  assert.match(m.texto, /No lo envíes aún/);
  assert.match(m.texto, /LitleJacob Store/);
});

test("pedido liberado", () => {
  const m = tg.pedidoLiberado("rayas", Object.assign({}, datos, { entrega: new Date() }));
  assert.match(m.texto, /Ya puedes entregar/);
});

test("avisar sin token ni chat falla sin llamar a Telegram", async () => {
  await assert.rejects(tg.avisar("", { texto: "x" }, ["1"]), /sin configurar/);
  await assert.rejects(tg.avisar("t", { texto: "x" }, ["__CHAT_ID__"]), /sin configurar/);
});
