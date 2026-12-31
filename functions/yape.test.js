"use strict";
const test = require("node:test");
const assert = require("node:assert");
const y = require("./yape");

const CORREO = `Hola Valentin,

Recibiste un yapeo de S/ 90.00 de Jersoniriarte Flores.

Por tu seguridad te enviamos los datos de tu yapeo.

Monto

Monto recibido S/ 90.00

Datos de la operación

Operación realizada Yapeo a celular
Fecha y hora 30 de diciembre de 2026 - 09:58 PM
Enviado por Jersoniriarte Flores
`;

test("lee el correo del BCP", () => {
  const r = y.leerCorreo(CORREO);
  assert.strictEqual(r.monto, 90);
  assert.strictEqual(r.pagador, "Jersoniriarte Flores");
  assert.strictEqual(r.fechaOp, Date.UTC(2026, 11, 31, 2, 58));   // 9:58 p. m. Perú = 2:58 UTC del día siguiente
});

test("montos con miles y céntimos", () => {
  const r = y.leerCorreo(CORREO.replace(/90\.00/g, "1,300.13"));
  assert.strictEqual(r.monto, 1300.13);
  assert.strictEqual(y.montoBcp("50.13"), 50.13);
  assert.strictEqual(y.montoBcp("50"), null);
});

test("texto plano con espacios raros y sin 'Enviado por'", () => {
  const r = y.leerCorreo("Recibiste un yapeo de S/ 50.13 de Ana Pérez.\nFecha y hora 1 de enero de 2027 - 12:05 AM");
  assert.strictEqual(r.monto, 50.13);
  assert.strictEqual(r.pagador, "Ana Pérez");
  assert.strictEqual(r.fechaOp, Date.UTC(2027, 0, 1, 5, 5));
});

test("no es un correo de yapeo recibido", () => {
  assert.strictEqual(y.leerCorreo("Realizaste un yapeo a celular de S/ 44.00"), null);
});

test("fechas: mediodía y medianoche", () => {
  assert.strictEqual(y.fechaBcp("5 de marzo de 2027 - 12:00 PM"), Date.UTC(2027, 2, 5, 17, 0));
  assert.strictEqual(y.fechaBcp("5 de marzo de 2027 - 12:30 AM"), Date.UTC(2027, 2, 5, 5, 30));
  assert.strictEqual(y.fechaBcp("5 de setiembre de 2027 - 01:00 p. m."), Date.UTC(2027, 8, 5, 18, 0));
  assert.strictEqual(y.fechaBcp("cualquier cosa"), null);
});

test("monto pedido: entero de 10 a 500", () => {
  assert.strictEqual(y.solesValidos(10), 10);
  assert.strictEqual(y.solesValidos("500"), 500);
  assert.strictEqual(y.solesValidos(9), null);
  assert.strictEqual(y.solesValidos(501), null);
  assert.strictEqual(y.solesValidos(20.5), null);
});

test("céntimos: nunca terminados en 0", () => {
  assert.strictEqual(y.CENTIMOS.length, 90);
  assert.ok(y.CENTIMOS.every((c) => c % 10 !== 0 && c >= 1 && c <= 99));
  const a = y.centimosAlAzar(() => 0.5);
  assert.deepStrictEqual(a.slice().sort((p, q) => p - q), y.CENTIMOS);
  assert.ok(!y.conCentimos(85) && !y.conCentimos("85.00") && y.conCentimos(50.13));
  assert.strictEqual(y.claveMonto(50.13), "5013");
});

test("coincide: a tiempo, tarde, antes, otro monto, ya acreditada", () => {
  const creado = Date.UTC(2026, 11, 31, 2, 50, 30), expira = creado + 10 * 60000;
  const rec = { estado: "pendiente", monto: 50.13, creado, expira };
  const pago = (min, extra) => Object.assign({ monto: 50.13, fechaOp: Date.UTC(2026, 11, 31, 2, min), fechaCorreo: 0 }, extra);
  assert.ok(y.coincide(rec, pago(55)).ok);
  assert.ok(y.coincide(rec, pago(50)).ok, "mismo minuto en que pidió (el BCP no da segundos)");
  assert.ok(y.coincide(rec, pago(0, { fechaOp: expira + 30000 })).ok, "dentro del minuto de margen");
  assert.strictEqual(y.coincide(rec, pago(3, { fechaOp: expira + 3 * 60000 })).motivo, "tarde");
  assert.strictEqual(y.coincide(rec, pago(45)).motivo, "antes_de_pedir");
  assert.strictEqual(y.coincide(rec, pago(55, { monto: 50.14 })).motivo, "otro_monto");
  assert.strictEqual(y.coincide(Object.assign({}, rec, { estado: "acreditado" }), pago(55)).motivo, "ya_acreditada");
  assert.strictEqual(y.coincide(null, pago(55)).motivo, "sin_recarga");
  // Sin hora del BCP: se usa la del correo con 3 min de margen.
  assert.ok(y.coincide(rec, { monto: 50.13, fechaOp: null, fechaCorreo: expira + 2 * 60000 }).ok);
  assert.strictEqual(y.coincide(rec, { monto: 50.13, fechaOp: null, fechaCorreo: expira + 5 * 60000 }).motivo, "tarde");
});
