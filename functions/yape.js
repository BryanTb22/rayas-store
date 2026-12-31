"use strict";
/*
 * Recarga automática con Yape (Rayas Store).
 *
 * Cómo funciona:
 * 1. El cliente pide recargar S/ 50 en la web. El servidor le da un MONTO ÚNICO con céntimos (ej. S/ 50.13)
 *    que vale 10 minutos, y lo reserva para que nadie más reciba ese mismo monto.
 * 2. El cliente yapea ese monto exacto al Yape de la tienda (vinculado al BCP).
 * 3. Al BCP le llega el Yape y manda el correo "Constancia de recepción de Yapeo" al Gmail de la tienda.
 * 4. Un script de Google en ese Gmail (herramientas/yape-gmail) verifica que el correo es del BCP de verdad
 *    (firma DKIM) y lo manda a la función pagoYape. Esta busca la recarga con ese monto exacto y suma el saldo.
 *
 * Por qué no se confunde con las ventas por WhatsApp: esas se pagan con montos sin céntimos (o .50),
 * y aquí los céntimos siempre son 01-99 SIN los terminados en 0 (.10, .20, .50…). Un pago que no coincide
 * con ninguna recarga pendiente no se toca.
 */

const MIN_SOLES = 10;          // mínimo de recarga automática (menos: por WhatsApp)
const MAX_SOLES = 500;         // máximo de recarga automática
const MINUTOS_PAGO = 10;       // tiempo para pagar
const RESERVA_EXTRA_MIN = 30;  // el monto queda reservado 30 min más después de vencer (por si el correo llega tarde)
const TOLERANCIA_MS = 60 * 1000;   // el BCP da la hora sin segundos: 1 min de margen

// Céntimos que se pueden dar: 1-99 menos los terminados en 0 (así nunca chocan con precios redondos ni .50).
const CENTIMOS = [];
for (let c = 1; c <= 99; c++) if (c % 10 !== 0) CENTIMOS.push(c);

// Monto pedido válido: entero entre MIN y MAX. Devuelve el número o null.
function solesValidos(v) {
  const n = Number(v);
  if (!Number.isInteger(n) || n < MIN_SOLES || n > MAX_SOLES) return null;
  return n;
}

// Clave del monto en céntimos (ej. 50.13 -> "5013"), para la reserva.
function claveMonto(monto) { return String(Math.round(Number(monto) * 100)); }

// Orden aleatorio de los céntimos posibles (rnd inyectable para las pruebas).
function centimosAlAzar(rnd) {
  rnd = rnd || Math.random;
  const a = CENTIMOS.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

const MESES = { enero: 0, febrero: 1, marzo: 2, abril: 3, mayo: 4, junio: 5, julio: 6, agosto: 7, septiembre: 8, setiembre: 8, octubre: 9, noviembre: 10, diciembre: 11 };
const sinTildes = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "");

// "30 de diciembre de 2026 - 09:58 PM" (hora de Perú, UTC-5) -> milisegundos. null si no se entiende.
function fechaBcp(txt) {
  const m = /(\d{1,2})\s+de\s+([a-z]+)\s+de\s+(\d{4})\s*-\s*(\d{1,2}):(\d{2})\s*([ap])\.?\s*m\.?/i.exec(sinTildes(txt));
  if (!m) return null;
  const mes = MESES[m[2].toLowerCase()];
  if (mes === undefined) return null;
  let h = Number(m[4]) % 12;
  if (m[6].toLowerCase() === "p") h += 12;
  const t = Date.UTC(Number(m[3]), mes, Number(m[1]), h + 5, Number(m[5]));   // +5: Perú -> UTC
  return isFinite(t) ? t : null;
}

// "1,300.00" / "90.00" / "50.13" -> número con 2 decimales. null si no es válido.
function montoBcp(txt) {
  const s = String(txt || "").replace(/,/g, "");
  if (!/^\d+\.\d{2}$/.test(s)) return null;
  return Math.round(Number(s) * 100) / 100;
}

/*
 * Lee el texto del correo "Constancia de recepción de Yapeo a celular BCP".
 * Devuelve { monto, pagador, fechaOp } o null si no es ese correo.
 *   "Recibiste un yapeo de S/ 90.00 de Jersoniriarte Flores."
 *   "Fecha y hora 30 de diciembre de 2026 - 09:58 PM"
 *   "Enviado por Jersoniriarte Flores"
 */
function leerCorreo(texto) {
  const t = String(texto || "").replace(/ /g, " ").replace(/[ \t]+/g, " ");
  const r = /Recibiste un yapeo de S\/\s*([\d,]+\.\d{2})\s+de\s+([^\n]+?)\.?\s*(?:\n|$)/i.exec(t);
  if (!r) return null;
  const monto = montoBcp(r[1]);
  if (monto === null) return null;
  const env = /Enviado por\s+([^\n]+)/i.exec(t);
  const pagador = String((env && env[1]) || r[2] || "").trim().slice(0, 80);
  const f = /Fecha y hora\s*([^\n]+)/i.exec(t);
  return { monto, pagador, fechaOp: f ? fechaBcp(f[1]) : null };
}

const conCentimos = (monto) => Math.round(Number(monto) * 100) % 100 !== 0;

/*
 * ¿Este pago corresponde a esta recarga?
 * recarga = { estado, monto, creado (ms), expira (ms) } · pago = { monto, fechaOp (ms o null), fechaCorreo (ms) }
 * Devuelve { ok: true } o { ok: false, motivo }.
 */
function coincide(recarga, pago) {
  if (!recarga) return { ok: false, motivo: "sin_recarga" };
  if (recarga.estado === "acreditado") return { ok: false, motivo: "ya_acreditada" };
  if (claveMonto(recarga.monto) !== claveMonto(pago.monto)) return { ok: false, motivo: "otro_monto" };
  // Hora del pago: la del BCP (sin segundos); si no se pudo leer, la del correo con 3 min de margen.
  const t = pago.fechaOp != null ? pago.fechaOp : pago.fechaCorreo;
  const margen = pago.fechaOp != null ? TOLERANCIA_MS : 3 * TOLERANCIA_MS;
  if (!isFinite(t)) return { ok: false, motivo: "sin_hora" };
  if (t + margen < recarga.creado) return { ok: false, motivo: "antes_de_pedir" };
  if (t - margen > recarga.expira) return { ok: false, motivo: "tarde" };
  return { ok: true };
}

const redondear = (n) => Math.round(Number(n) * 100) / 100;

module.exports = {
  MIN_SOLES, MAX_SOLES, MINUTOS_PAGO, RESERVA_EXTRA_MIN, CENTIMOS,
  solesValidos, claveMonto, centimosAlAzar, fechaBcp, montoBcp, leerCorreo, conCentimos, coincide, redondear,
};
