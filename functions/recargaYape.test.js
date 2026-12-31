"use strict";
// Prueba de punta a punta de recargaYape + pagoYape con una base de datos simulada (sin Firebase real).
const test = require("node:test");
const assert = require("node:assert");
const telegram = require("./telegram");

function dbFalsa() {
  const datos = new Map();
  let n = 0;
  const ref = (path) => ({
    path, id: path.split("/").pop(),
    get: async () => snap(path),
    set: async (d) => { datos.set(path, JSON.parse(JSON.stringify(d))); },
    update: async (d) => { datos.set(path, Object.assign({}, datos.get(path), d)); },
  });
  const snap = (path) => ({ exists: datos.has(path), id: path.split("/").pop(), ref: ref(path), data: () => datos.get(path) && JSON.parse(JSON.stringify(datos.get(path))) });
  const consulta = (col, filtros) => ({
    where: (f, op, v) => consulta(col, filtros.concat([[f, v]])),
    limit: () => consulta(col, filtros),
    get: async () => ({
      docs: [...datos.keys()].filter((k) => k.startsWith(col + "/") && k.split("/").length === 2)
        .filter((k) => filtros.every(([f, v]) => datos.get(k)[f] === v)).map(snap),
    }),
  });
  return {
    datos,
    doc: ref,
    collection: (col) => Object.assign(consulta(col, []), { doc: () => ref(col + "/rec" + String(++n).padStart(12, "0")) }),
    runTransaction: async (fn) => fn({
      get: (r) => r.get(),
      set: (r, d) => { datos.set(r.path, JSON.parse(JSON.stringify(d))); },
      update: (r, d) => { datos.set(r.path, Object.assign({}, datos.get(r.path), d)); },
      delete: (r) => { datos.delete(r.path); },
    }),
  };
}

function armar({ auto = true } = {}) {
  const db = dbFalsa();
  db.datos.set("rayas/estado", { json: JSON.stringify({ yape: { auto } }) });
  db.datos.set("rayas_users/u1", { nombre: "Ana", email: "ana@x.pe", whatsapp: "51999888777", creditos: 20 });
  const admin = { firestore: { FieldValue: { serverTimestamp: () => "TS" } } };
  const mod = require("./recargaYape").crear({
    admin, db, onRequest: (o, h) => h, REGION: "x", ORIGENES: [],
    uidDeLaPeticion: async (req) => req.uid || null, ADMIN_UID: "admin",
    dentroDelLimite: async () => true, ipDeLaPeticion: () => "1.2.3.4",
    TELEGRAM_KEY: { value: () => "t" }, YAPE_KEY: { value: () => "clave-secreta" },
  });
  return { db, mod };
}
async function llamar(h, { uid, body, clave }) {
  const out = { code: 200, j: null };
  const res = { status(c) { out.code = c; return this; }, json(j) { out.j = j; return this; } };
  await h({ method: "POST", uid, body, get: (k) => (k === "X-Yape-Clave" ? clave : "") }, res);
  return out;
}
const correo = (monto, hhmm) => `Recibiste un yapeo de S/ ${monto} de Juan Pérez.\nFecha y hora ${hhmm}\nEnviado por Juan Pérez`;
const horaLima = (ms) => {
  const d = new Date(ms - 5 * 3600000);
  const M = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
  let h = d.getUTCHours(); const ap = h >= 12 ? "PM" : "AM"; h = h % 12 || 12;
  return `${d.getUTCDate()} de ${M[d.getUTCMonth()]} de ${d.getUTCFullYear()} - ${String(h).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")} ${ap}`;
};

test("recarga completa: crear, pagar a tiempo, no duplicar", async () => {
  const avisos = []; telegram.avisar = async (t, m) => { avisos.push(m.texto); };
  const { db, mod } = armar();
  const c = await llamar(mod.recargaYape, { uid: "u1", body: { accion: "crear", soles: 50 } });
  assert.strictEqual(c.code, 200);
  const cent = Math.round(c.j.monto * 100) % 100;
  assert.ok(c.j.monto > 50 && c.j.monto < 51 && cent % 10 !== 0, "monto con céntimos no terminados en 0: " + c.j.monto);
  assert.ok(c.j.expira - c.j.ahora === 10 * 60000);

  // Pedir otra vez el mismo monto devuelve la misma recarga.
  const c2 = await llamar(mod.recargaYape, { uid: "u1", body: { accion: "crear", soles: 50 } });
  assert.strictEqual(c2.j.id, c.j.id);

  // Clave incorrecta: rechazado (y a la 6.ª vez bloqueado aunque mande la buena).
  assert.strictEqual((await llamar(mod.pagoYape, { body: { correoId: "abc123", texto: correo(c.j.monto.toFixed(2), horaLima(Date.now())) }, clave: "otra" })).code, 401);

  const p = await llamar(mod.pagoYape, { body: { correoId: "msg0001", texto: correo(c.j.monto.toFixed(2), horaLima(Date.now())), fechaCorreo: Date.now() }, clave: "clave-secreta" });
  assert.strictEqual(p.j.estado, "acreditado");
  assert.strictEqual(db.datos.get("rayas_users/u1").creditos, Math.round((20 + c.j.monto) * 100) / 100);
  assert.ok(avisos[0].includes("Recarga con Yape acreditada"));

  // El mismo correo otra vez no suma de nuevo.
  const p2 = await llamar(mod.pagoYape, { body: { correoId: "msg0001", texto: correo(c.j.monto.toFixed(2), horaLima(Date.now())) }, clave: "clave-secreta" });
  assert.ok(p2.j.ya);
  assert.strictEqual(db.datos.get("rayas_users/u1").creditos, Math.round((20 + c.j.monto) * 100) / 100);

  // La web ve la recarga acreditada y en "mías".
  const e = await llamar(mod.recargaYape, { uid: "u1", body: { accion: "estado", id: c.j.id } });
  assert.strictEqual(e.j.estado, "acreditado");
  assert.strictEqual((await llamar(mod.recargaYape, { uid: "u1", body: { accion: "mias" } })).j.recargas.length, 1);
  // Otro usuario no puede ver la recarga.
  assert.strictEqual((await llamar(mod.recargaYape, { uid: "u2", body: { accion: "estado", id: c.j.id } })).code, 404);
});

test("ventas por WhatsApp (sin céntimos) se ignoran y no se guardan", async () => {
  const { db, mod } = armar();
  const p = await llamar(mod.pagoYape, { body: { correoId: "msg0002", texto: correo("85.00", horaLima(Date.now())) }, clave: "clave-secreta" });
  assert.strictEqual(p.j.ignorado, "sin_centimos");
  assert.ok(![...db.datos.keys()].some((k) => k.startsWith("rayas_yape_correos/")));
});

test("pago tarde o con monto que nadie pidió: no suma y avisa a Telegram", async () => {
  const avisos = []; telegram.avisar = async (t, m) => { avisos.push(m.texto); };
  const { db, mod } = armar();
  const c = await llamar(mod.recargaYape, { uid: "u1", body: { accion: "crear", soles: 30 } });
  const tarde = await llamar(mod.pagoYape, { body: { correoId: "msg0003", texto: correo(c.j.monto.toFixed(2), horaLima(c.j.expira + 5 * 60000)) }, clave: "clave-secreta" });
  assert.strictEqual(tarde.j.estado, "sin_dueno");
  assert.strictEqual(tarde.j.motivo, "tarde");
  assert.strictEqual(db.datos.get("rayas_users/u1").creditos, 20);
  assert.ok(avisos[0].includes("sin acreditar") && avisos[0].includes("Ana"));
  const nadie = await llamar(mod.pagoYape, { body: { correoId: "msg0004", texto: correo("77.13", horaLima(Date.now())) }, clave: "clave-secreta" });
  assert.strictEqual(nadie.j.motivo, "sin_recarga");
});

test("montos fuera de rango y interruptor apagado", async () => {
  const { mod } = armar();
  const bajo = await llamar(mod.recargaYape, { uid: "u1", body: { accion: "crear", soles: 5 } });
  assert.strictEqual(bajo.code, 400); assert.match(bajo.j.error, /desde S\/ 10.*WhatsApp/);
  const alto = await llamar(mod.recargaYape, { uid: "u1", body: { accion: "crear", soles: 600 } });
  assert.match(alto.j.error, /hasta S\/ 500/);
  const apagado = armar({ auto: false });
  assert.strictEqual((await llamar(apagado.mod.recargaYape, { uid: "u1", body: { accion: "crear", soles: 50 } })).code, 403);
});

test("dos clientes con el mismo monto reciben céntimos distintos", async () => {
  const { db, mod } = armar();
  db.datos.set("rayas_users/u2", { nombre: "Beto", creditos: 0 });
  const a = await llamar(mod.recargaYape, { uid: "u1", body: { accion: "crear", soles: 20 } });
  const b = await llamar(mod.recargaYape, { uid: "u2", body: { accion: "crear", soles: 20 } });
  assert.notStrictEqual(a.j.monto, b.j.monto);
});

test("candado: 5 claves falsas bloquean la conexión 1 hora", async () => {
  const avisos = []; telegram.avisar = async (t, m) => { avisos.push(m.texto); };
  const { mod } = armar();
  for (let k = 0; k < 5; k++) assert.strictEqual((await llamar(mod.pagoYape, { body: { correoId: "abc123", texto: "x" }, clave: "mala" + k })).code, 401);
  assert.ok(avisos.some((a) => a.includes("clave falsa")));
  assert.strictEqual((await llamar(mod.pagoYape, { body: { correoId: "abc123", texto: "x" }, clave: "clave-secreta" })).code, 429);
});
