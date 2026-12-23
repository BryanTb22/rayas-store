"use strict";
/*
 * BONOS Y CÓDIGOS PROMOCIONALES (lógica pura, sin Firebase, para poder probarla).
 *
 * - El admin crea códigos (rayas_codigos/<CODIGO>). Cada código da:
 *     · tipo "bono": un monto en soles que se suma al BONO del cliente al instante, o
 *     · tipo "especial": un premio escrito a mano (ej. "Item de S/ 10") que el admin entrega después.
 * - El bono se guarda aparte del saldo (rayas_bonos/<uid>.saldo). Sirve para comprar items y entrar a rifas:
 *   primero se gasta el bono y lo que falte sale del saldo. No se puede retirar.
 * - Cada cliente puede canjear un mismo código una sola vez. El código puede tener usos máximos y fecha de vencimiento.
 */
const crypto = require("crypto");

const ALFABETO = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";   // sin O/0, I/1/L para que no se confundan al escribir
const MONTO_MAX = 500;        // tope de bono por código (S/)
const PREMIO_MAX = 120;       // largo máximo del texto del premio especial
const USOS_MAX = 100000;

const cent = (x) => Math.round((Number(x) || 0) * 100) / 100;

// Lo que escribe el cliente: sin espacios, en mayúsculas. Solo letras, números, guion y guion bajo (3 a 30).
function normalizarCodigo(c) {
  const s = String(c == null ? "" : c).toUpperCase().replace(/\s+/g, "");
  return /^[A-Z0-9_-]{3,30}$/.test(s) ? s : "";
}

function generarCodigo(prefijo) {
  const p = normalizarCodigo(prefijo) ? normalizarCodigo(prefijo).slice(0, 12) : "RAYAS";
  const b = crypto.randomBytes(6);
  let r = "";
  for (let i = 0; i < 6; i++) r += ALFABETO[b[i] % ALFABETO.length];
  return p + "-" + r;
}

/* Revisa lo que manda el admin al crear un código. Devuelve el código listo para guardar o lanza un Error con un mensaje simple. */
function validarNuevo(d, ahora) {
  d = d || {};
  const tipo = d.tipo === "especial" ? "especial" : "bono";
  const escrito = String(d.codigo || "").trim();
  const codigo = escrito ? normalizarCodigo(escrito) : generarCodigo(d.prefijo);
  if (!codigo) throw new Error("El código solo puede tener letras, números y guiones (de 3 a 30).");
  const out = { codigo: codigo, tipo: tipo, monto: 0, premio: "", usosMax: 0, vence: null, nota: String(d.nota || "").trim().slice(0, 120) };
  if (tipo === "bono") {
    const m = cent(d.monto);
    if (!(m > 0)) throw new Error("Pon cuánto bono da el código (en soles).");
    if (m > MONTO_MAX) throw new Error("El bono máximo por código es S/ " + MONTO_MAX + ".");
    out.monto = m;
  } else {
    const p = String(d.premio || "").trim().replace(/\s+/g, " ");
    if (p.length < 2) throw new Error("Escribe cuál es el premio especial.");
    out.premio = p.slice(0, PREMIO_MAX);
  }
  const u = Math.floor(Number(d.usosMax) || 0);
  if (u < 0 || u > USOS_MAX) throw new Error("Usos máximos no válidos.");
  out.usosMax = u;   // 0 = sin límite
  if (d.vence) {
    const v = new Date(d.vence);
    if (isNaN(v.getTime())) throw new Error("La fecha de vencimiento no es válida.");
    if (v.getTime() <= (ahora || new Date()).getTime()) throw new Error("La fecha de vencimiento ya pasó.");
    out.vence = v;
  }
  return out;
}

/* ¿Se puede canjear? Devuelve null si sí, o el mensaje para el cliente si no. */
function motivoNoCanje(cod, ahora, yaLoCanjeo) {
  if (!cod) return "Ese código no existe. Revisa que esté bien escrito.";
  if (cod.activo === false) return "Ese código ya no está activo.";
  const v = cod.vence && (cod.vence.toDate ? cod.vence.toDate() : new Date(cod.vence));
  if (v && !isNaN(v.getTime()) && v.getTime() <= (ahora || new Date()).getTime()) return "Ese código ya venció.";
  const max = Math.floor(Number(cod.usosMax) || 0), usos = Math.floor(Number(cod.usos) || 0);
  if (max > 0 && usos >= max) return "Ese código ya se agotó.";
  if (yaLoCanjeo) return "Ya canjeaste este código.";
  return null;
}

/* Cómo se paga un total: primero con el bono y lo que falte con el saldo. */
function repartirPago(total, bono, saldo) {
  total = cent(total); bono = Math.max(0, cent(bono)); saldo = Math.max(0, cent(saldo));
  const deBono = Math.min(bono, total);
  const deSaldo = cent(total - deBono);
  const falta = deSaldo > saldo + 1e-9 ? cent(deSaldo - saldo) : 0;
  return { deBono: cent(deBono), deSaldo: deSaldo, falta: falta, bonoQueda: cent(bono - deBono), saldoQueda: falta ? saldo : cent(saldo - deSaldo) };
}

module.exports = { normalizarCodigo, generarCodigo, validarNuevo, motivoNoCanje, repartirPago, cent, MONTO_MAX };
