"use strict";
const test = require("node:test");
const assert = require("node:assert");
const b = require("./bonos");

test("normalizarCodigo: mayúsculas, sin espacios, solo caracteres permitidos", () => {
  assert.strictEqual(b.normalizarCodigo(" navidad 2026 "), "NAVIDAD2026");
  assert.strictEqual(b.normalizarCodigo("rayas-5"), "RAYAS-5");
  assert.strictEqual(b.normalizarCodigo("ab"), "");
  assert.strictEqual(b.normalizarCodigo("hola!"), "");
  assert.strictEqual(b.normalizarCodigo(null), "");
});

test("generarCodigo: prefijo + 6 caracteres sin confusiones", () => {
  const c = b.generarCodigo("navidad");
  assert.match(c, /^NAVIDAD-[A-HJKMNP-Z2-9]{6}$/);
  assert.match(b.generarCodigo(""), /^RAYAS-/);
});

test("validarNuevo: bono", () => {
  const r = b.validarNuevo({ codigo: "bono5", tipo: "bono", monto: "5.005", usosMax: "10" });
  assert.deepStrictEqual([r.codigo, r.tipo, r.monto, r.usosMax, r.vence], ["BONO5", "bono", 5.01, 10, null]);
  assert.throws(() => b.validarNuevo({ tipo: "bono", monto: 0 }), /cuánto bono/);
  assert.throws(() => b.validarNuevo({ tipo: "bono", monto: 9999 }), /máximo/);
  assert.throws(() => b.validarNuevo({ codigo: "a b!", tipo: "bono", monto: 1 }), /letras/);
});

test("validarNuevo: especial y vencimiento", () => {
  const hoy = new Date("2026-12-23T10:00:00Z");
  const r = b.validarNuevo({ tipo: "especial", premio: "  Item   de S/ 10 ", vence: "2026-12-31T23:59:00Z" }, hoy);
  assert.strictEqual(r.premio, "Item de S/ 10");
  assert.strictEqual(r.monto, 0);
  assert.ok(r.vence instanceof Date);
  assert.throws(() => b.validarNuevo({ tipo: "especial", premio: "" }), /premio especial/);
  assert.throws(() => b.validarNuevo({ tipo: "bono", monto: 1, vence: "2026-12-01" }, hoy), /ya pasó/);
});

test("motivoNoCanje", () => {
  const ahora = new Date("2026-12-23T10:00:00Z");
  assert.strictEqual(b.motivoNoCanje({ activo: true, usos: 0, usosMax: 0 }, ahora, false), null);
  assert.match(b.motivoNoCanje(null, ahora, false), /no existe/);
  assert.match(b.motivoNoCanje({ activo: false }, ahora, false), /activo/);
  assert.match(b.motivoNoCanje({ vence: new Date("2026-12-22") }, ahora, false), /venció/);
  assert.match(b.motivoNoCanje({ usos: 5, usosMax: 5 }, ahora, false), /agotó/);
  assert.match(b.motivoNoCanje({ usos: 1, usosMax: 5 }, ahora, true), /Ya canjeaste/);
});

test("repartirPago: primero bono, luego saldo", () => {
  assert.deepStrictEqual(b.repartirPago(10, 3, 20), { deBono: 3, deSaldo: 7, falta: 0, bonoQueda: 0, saldoQueda: 13 });
  assert.deepStrictEqual(b.repartirPago(10, 15, 0), { deBono: 10, deSaldo: 0, falta: 0, bonoQueda: 5, saldoQueda: 0 });
  assert.strictEqual(b.repartirPago(10, 2, 5).falta, 3);
  assert.deepStrictEqual(b.repartirPago(0.3, 0.1, 0.2), { deBono: 0.1, deSaldo: 0.2, falta: 0, bonoQueda: 0, saldoQueda: 0 });
});
