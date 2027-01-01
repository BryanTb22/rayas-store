"use strict";
const crypto = require("crypto");
const { onRequest } = require("firebase-functions/v2/https");
const { onSchedule } = require("firebase-functions/v2/scheduler");
const rec = require("./recordatorio");
const { defineSecret } = require("firebase-functions/params");
const admin = require("firebase-admin");
const { packPorSoles, MIN_ORDEN, totalConComision } = require("./packs");
const culqi = require("./culqi");
const sets = require("./sets");
const inv = require("./inventario");
const sc = require("./steamcache");
const { enviarCorreo, CORREOS_ADMIN } = require("./correo");
const emails = require("./emails");
const telegram = require("./telegram");
const ia = require("./ia");
const ventas = require("./ventas");
const bonos = require("./bonos");
const ofertas = require("./ofertas");
const ruleta = require("./ruleta");

admin.initializeApp();
const db = admin.firestore();
const FV = admin.firestore.FieldValue;

const CULQI_SECRET = defineSecret("CULQI_SECRET_KEY");   // sk_test_... / sk_live_...
const WEBHOOK_KEY = defineSecret("CULQI_WEBHOOK_KEY");   // clave inventada por ti, va en la URL del webhook
const RESEND_KEY = defineSecret("RESEND_API_KEY");       // llave de Resend para enviar los correos
const ANTHROPIC_KEY = defineSecret("ANTHROPIC_API_KEY"); // clave de la API de Claude (textos de venta del generador)
const OFERTAS_KEY = defineSecret("OFERTAS_WEB_CLAVE");   // la misma clave que OFERTAS_WEB_CLAVE en el .env del panel LIS (🔥 Ofertas)
const TELEGRAM_KEY = defineSecret("TELEGRAM_BOT_TOKEN");  // token del bot de Telegram que avisa los pedidos al admin
const REGION = "us-central1";

// Correos: cuánto esperar para el recordatorio del código de pago pendiente (las órdenes de Culqi duran 24 h).
const RECORDATORIO_MIN_HORAS = 2;    // no antes de 2 h después de generar el código
const RECORDATORIO_MAX_HORAS = 20;   // ni después de 20 h (ya casi vence)
const EXPIRA_HORAS = 25;             // pasadas 25 h la orden ya venció: se marca "expirada"
// Direcciones desde las que se acepta usar el servidor. prueba.* = web nueva (una sola web) en Cloudflare Pages, para probar antes del cambio.
const ORIGENES = ["https://rayas.trade", "https://www.rayas.trade", "https://litlejacob.trade", "https://www.litlejacob.trade",
  "https://prueba.rayas.trade", "https://prueba.litlejacob.trade"];

/* ---------- utilidades ---------- */
async function uidDeLaPeticion(req) {
  const h = String(req.get("Authorization") || "");
  if (!h.startsWith("Bearer ")) return null;
  try { return (await admin.auth().verifyIdToken(h.slice(7))).uid; } catch (e) { return null; }
}
const ADMIN_UID = "eLEZkdXiG5b0PpxHQCCei8D0Qxy1";
// Lee el interruptor que el admin publica en rayas/estado (campo json -> pagos.culqi).
async function cobroActivo() {
  try {
    const s = await db.doc("rayas/estado").get();
    const j = s.exists ? JSON.parse(String(s.data().json || "{}")) : {};
    return !!(j.pagos && j.pagos.culqi === true);
  } catch (e) { return false; }
}
function igual(a, b) {
  const x = Buffer.from(String(a).trim()), y = Buffer.from(String(b).trim());
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}
// Desde qué web se hizo el pago (para usar el diseño de correo de esa tienda).
function tiendaDeOrigen(req) {
  return /litlejacob/i.test(String(req.get("Origin") || "")) ? "litlejacob" : "rayas";
}
const aFecha = (t) => (t && t.toDate ? t.toDate() : new Date());

// Correo de "pago confirmado". Nunca rompe el pago: si falla, queda marcado y el barrido lo reintenta.
async function correoPagoConfirmado(pagoId, p, u) {
  const c = emails.confirmacion(p.tienda || "rayas", {
    id: pagoId, nombre: u.nombre, soles: p.soles, creditos: p.creditosAcreditados,
    tipo: p.tipo, pagadoEn: aFecha(p.acreditado), saldo: p.saldoTras
  });
  await enviarCorreo(RESEND_KEY.value(), { from: c.from, to: u.email, subject: c.subject, html: c.html, text: c.text, clave: "pago-" + pagoId });
  await db.doc("rayas_pagos/" + pagoId).update({ correoPagoEnviado: true });
}
// Se llama justo después de acreditar. Si el pago ya estaba acreditado (aviso repetido), no hace nada.
async function avisarPagoAcreditado(pagoId, a) {
  if (!a || a.ya) return;
  try {
    const pSnap = await db.doc("rayas_pagos/" + pagoId).get();
    const uSnap = await db.doc("rayas_users/" + pSnap.data().uid).get();
    if (!uSnap.exists || !uSnap.data().email) return;
    await correoPagoConfirmado(pagoId, pSnap.data(), uSnap.data());
  } catch (e) { console.error("correo de pago", pagoId, e); }
}

/*
 * Suma los créditos de un pago, UNA sola vez.
 * Se ejecuta en una transacción: si el webhook y la petición del cliente llegan a la vez,
 * solo uno acredita; el otro ve estado "acreditado" y no hace nada.
 */
async function acreditar(pagoId, chargeId) {
  return db.runTransaction(async (tx) => {
    const pRef = db.doc("rayas_pagos/" + pagoId);
    const p = await tx.get(pRef);
    if (!p.exists) throw new Error("PAGO_NO_EXISTE");
    const d = p.data();
    const uRef = db.doc("rayas_users/" + d.uid);
    const u = await tx.get(uRef);
    if (!u.exists) throw new Error("USUARIO_NO_EXISTE");
    const saldo = Number(u.data().creditos || 0);
    if (d.estado === "acreditado") return { ya: true, creditos: d.creditosAcreditados, saldo: saldo };

    // Promo de primera recarga quitada (11/11/2026): ni los pagos que quedaron pendientes la cobran.
    const conPromo = false;
    const creditos = conPromo ? d.promoCreditos : d.baseCreditos;

    const cambiosUsuario = { creditos: FV.increment(creditos) };
    if (conPromo) cambiosUsuario.promoUsada = true;
    tx.update(uRef, cambiosUsuario);
    tx.update(pRef, {
      estado: "acreditado", chargeId: chargeId, creditosAcreditados: creditos,
      promoAplicada: conPromo, acreditado: FV.serverTimestamp(),
      saldoTras: saldo + creditos, correoPagoEnviado: false   // false = falta enviar el correo de confirmación
    });
    return { ya: false, creditos: creditos, saldo: saldo + creditos, promo: conPromo };
  });
}

/* ---------- 1) El cliente paga: recibe un token de Culqi y lo manda aquí ---------- */
exports.cobrar = onRequest(
  { region: REGION, cors: ORIGENES, secrets: [CULQI_SECRET, RESEND_KEY], maxInstances: 5, timeoutSeconds: 60 },
  async (req, res) => {
    if (req.method !== "POST") return res.status(405).json({ error: "Método no permitido." });
    const uid = await uidDeLaPeticion(req);
    if (!uid) return res.status(401).json({ error: "Inicia sesión para recargar." });

    // Interruptor del admin (Panel → Textos y contactos → "Cobrar con Culqi"). Apagado = nadie cobra, salvo el admin para probar.
    const esAdmin = uid === ADMIN_UID;
    if (!esAdmin && !(await cobroActivo())) return res.status(403).json({ error: "Los pagos en línea están desactivados por ahora. Pide tu recarga por WhatsApp." });
    // Candado: con llaves de PRUEBA (sk_test_) solo el admin puede "pagar"; así nadie recibe créditos gratis por error.
    if (!esAdmin && String(CULQI_SECRET.value()).trim().startsWith("sk_test")) {
      return res.status(403).json({ error: "Los pagos en línea aún no están habilitados. Pide tu recarga por WhatsApp." });
    }

    const body = req.body || {};
    const pack = packPorSoles(body.soles);
    const tokenId = String(body.tokenId || "");
    if (!pack || !/^[\w-]{8,120}$/.test(tokenId)) return res.status(400).json({ error: "Datos de pago inválidos." });

    const uSnap = await db.doc("rayas_users/" + uid).get();
    if (!uSnap.exists) return res.status(400).json({ error: "Completa tu perfil antes de recargar." });
    const email = String(uSnap.data().email || "");
    if (!email) return res.status(400).json({ error: "Tu cuenta no tiene correo." });

    // Registro del intento ANTES de cobrar: sirve de rastro y de llave contra duplicados.
    const totalCobro = totalConComision(pack.soles);   // incluye la comisión de Culqi (la paga el comprador)
    const pRef = db.collection("rayas_pagos").doc();
    await pRef.set({
      uid: uid, tienda: tiendaDeOrigen(req), packId: pack.id, soles: pack.soles, total: totalCobro, comision: Math.round((totalCobro - pack.soles) * 100) / 100, medio: "tarjeta", baseCreditos: pack.base,
      promoCreditos: pack.promo || 0, estado: "procesando", creado: FV.serverTimestamp()
    });

    let r;
    try {
      r = await culqi.crearCargo(CULQI_SECRET.value(), {
        montoCentimos: Math.round(totalCobro * 100), email: email, tokenId: tokenId, pagoId: pRef.id, uid: uid
      });
    } catch (e) {
      // Sin respuesta de Culqi: NO sabemos si cobró. Queda para revisión (y el webhook puede acreditarlo).
      await pRef.update({ estado: "revisar", error: String(e && e.message || e) });
      return res.status(502).json({ error: "No pudimos confirmar el pago. Si te cobraron, tu saldo llegará solo en unos minutos; no pagues otra vez." });
    }

    if (!r.pagado) {
      const msg = (r.cargo && (r.cargo.user_message || r.cargo.merchant_message)) || "El pago no fue aprobado.";
      await pRef.update({ estado: "rechazado", respuestaStatus: r.status, mensaje: String(msg).slice(0, 300) });
      return res.status(402).json({ error: msg });
    }

    try {
      const a = await acreditar(pRef.id, r.cargo.id);
      await avisarPagoAcreditado(pRef.id, a);   // correo de "pago confirmado" (no rompe el pago si falla)
      return res.json({ ok: true, creditos: a.creditos, saldo: a.saldo, promo: !!a.promo, pagado: totalCobro });
    } catch (e) {
      // Cobrado pero no acreditado: queda marcado para que el webhook o el admin lo resuelvan.
      await pRef.update({ estado: "cobrado_sin_acreditar", chargeId: r.cargo.id, error: String(e && e.message || e) });
      return res.status(500).json({ error: "Tu pago se recibió pero hubo un problema al sumar tu saldo. Escríbenos por WhatsApp con tu correo; no pagues otra vez." });
    }
  }
);

/* ---------- 1b) Comprar sets caché con créditos (LitleJacob Store y Rayas Store) ----------
 * POST { items: [{ id, qty, name }], tienda?: "rayas" } con la sesión del cliente.
 * Cada tienda tiene su propio catálogo: LitleJacob en live/catalog (campo sets) y Rayas en live/rayasSets (campo json).
 * Descuenta los créditos y crea el pedido (estado "pagado", con el campo tienda) en una sola transacción.
 */
// Catálogo de sets de Rayas Store -> { "<id>": { price, stock, soldOut, img } } (mismo formato que live/catalog.sets)
async function catalogoSetsRayas() {
  const s = await db.doc("live/rayasSets").get();
  let j = {};
  try { j = s.exists ? JSON.parse(String(s.data().json || "{}")) : {}; } catch (e) { j = {}; }
  const out = {};
  (Array.isArray(j.sets) ? j.sets : []).forEach((x) => {
    if (!x || x.id === undefined || x.id === null) return;
    out[String(x.id)] = {
      price: x.price === null || x.price === undefined || x.price === "" || !isFinite(Number(x.price)) ? null : Number(x.price),
      stock: x.stock === null || x.stock === undefined || x.stock === "" ? null : Number(x.stock),
      soldOut: !!x.soldOut,
      img: x.img && !/^data:/i.test(x.img) ? String(x.img).slice(0, 300) : ""
    };
  });
  return out;
}
exports.comprarSets = onRequest(
  { region: REGION, cors: ORIGENES, maxInstances: 5, timeoutSeconds: 30 },
  async (req, res) => {
    // Abrir la dirección en el navegador sirve para comprobar qué versión está desplegada.
    if (req.method === "GET") return res.json({ ok: true, funcion: "comprarSets", version: VERSION_COMPRAR_SETS });
    if (req.method !== "POST") return res.status(405).json({ error: "Método no permitido." });
    const uid = await uidDeLaPeticion(req);
    if (!uid) return res.status(401).json({ error: "Inicia sesión para pagar con tu saldo." });

    const tienda = (req.body || {}).tienda === "rayas" ? "rayas" : "litlejacob";
    let live;
    if (tienda === "rayas") live = await catalogoSetsRayas();
    else { const liveSnap = await db.doc("live/catalog").get(); live = liveSnap.exists ? (liveSnap.data().sets || {}) : {}; }
    let q;
    try { q = sets.cotizar((req.body || {}).items, live, { sinDescuento: tienda === "rayas" }); }   // Rayas: sin promo por cantidad
    catch (e) {
      const m = String(e && e.message || "");
      const msg = /^AGOTADO|^SIN_STOCK/.test(m) ? "Uno de los sets de tu carrito ya no tiene stock. Actualiza la página y revisa tu carrito."
        : /^SIN_PRECIO/.test(m) ? "Uno de los sets no tiene precio disponible. Pídelo por WhatsApp."
        : "Tu carrito no es válido. Actualiza la página e intenta de nuevo.";
      return res.status(400).json({ error: msg });
    }

    const uRef = db.doc("rayas_users/" + uid);
    const code = sets.nuevoCodigo(tienda === "rayas" ? "RY" : "LJ");
    const oRef = db.doc("orders/" + code);
    try {
      const r = await db.runTransaction(async (tx) => {
        const u = await tx.get(uRef);
        if (!u.exists) throw new Error("SIN_PERFIL");
        const d = u.data();
        const saldo = Number(d.creditos || 0);
        if (saldo < q.creditos) { const er = new Error("SIN_CREDITOS"); er.falta = q.creditos - saldo; throw er; }
        const pedido = {
          code: code, customerName: String(d.nombre || "Cliente").slice(0, 60), steamId: String(d.steam || "").slice(0, 20),
          items: q.lineas.map((l) => ({ id: l.id, name: l.name, qty: l.qty, price: l.price, img: String((live[l.id] && live[l.id].img) || "").slice(0, 300) })),
          count: q.count, subtotal: q.subtotal, discount: q.discount, total: q.total,
          status: "pagado", createdAt: FV.serverTimestamp(), tienda: tienda,
          paidWith: "creditos", creditos: q.creditos, uid: uid,
          email: String(d.email || ""), tradelink: String(d.tradelink || "")
        };
        if (d.whatsapp) pedido.phone = String(d.whatsapp).slice(0, 40);
        tx.update(uRef, { creditos: FV.increment(-q.creditos) });
        tx.create(oRef, pedido);
        return { saldo: saldo - q.creditos };
      });
      return res.json({ ok: true, code: code, creditos: q.creditos, total: q.total, saldo: r.saldo });
    } catch (e) {
      if (e && e.message === "SIN_CREDITOS") return res.status(402).json({ error: "No te alcanza el saldo. Te faltan " + e.falta + ".", falta: e.falta });
      if (e && e.message === "SIN_PERFIL") return res.status(400).json({ error: "Completa tu perfil antes de comprar." });
      console.error("comprarSets", e);
      return res.status(500).json({ error: "No se pudo completar la compra. No se descontó saldo; intenta de nuevo." });
    }
  }
);

const VERSION_COMPRAR_SETS = "2026-11-01 · sets caché en Rayas Store (catálogo y cupo propios)";

/* ---------- 1b2) Comprar UN item del catálogo (rayas_items) con créditos ----------
 * 1 crédito = S/ 1. Créditos del item = precio redondeado hacia arriba. Todo en una transacción.
 */
const VERSION_COMPRAR_ITEM = "2026-10-29 · items en cooldown (entrega aplazada) + correos";
// Fecha en que se libera el cooldown de Steam de un item (campo cooldownHasta en rayas_items). null = sin cooldown o ya vencido.
function cooldownDe(it, ahora) {
  const t = it && it.cooldownHasta;
  const d = t && t.toDate ? t.toDate() : (t ? new Date(t) : null);
  return d && isFinite(d.getTime()) && d.getTime() > ahora.getTime() ? d : null;
}
exports.comprarItem = onRequest(
  { region: REGION, cors: ORIGENES, secrets: [RESEND_KEY, TELEGRAM_KEY], maxInstances: 5, timeoutSeconds: 30 },
  async (req, res) => {
    if (req.method !== "POST") return res.status(405).json({ error: "Método no permitido." });
    const uid = await uidDeLaPeticion(req);
    if (!uid) return res.status(401).json({ error: "Inicia sesión para pagar con tu saldo." });
    // Acepta { id } (1 unidad) o { items: [{ id, qty }] } (carrito, hasta 20 líneas).
    const body = req.body || {};
    let pedidoLineas = Array.isArray(body.items) ? body.items : [{ id: body.id, qty: 1 }];
    pedidoLineas = pedidoLineas.slice(0, 20).map((l) => ({ id: String((l && l.id) || "").slice(0, 80), qty: Math.floor(Number(l && l.qty) || 0) }));
    const unicos = {};
    for (const l of pedidoLineas) {
      if (!l.id || l.id.indexOf("/") >= 0 || l.qty < 1 || l.qty > 50) return res.status(400).json({ error: "Item no válido." });
      unicos[l.id] = (unicos[l.id] || 0) + l.qty;
    }
    const ids = Object.keys(unicos);
    if (!ids.length) return res.status(400).json({ error: "Tu carrito está vacío." });

    const code = sets.nuevoCodigo();
    const oRef = db.doc("orders/" + code);
    try {
      const r = await db.runTransaction(async (tx) => {
        const uRef2 = db.doc("rayas_users/" + uid);
        const refs = ids.map((i) => db.doc("rayas_items/" + i));
        const snaps = await Promise.all(refs.map((rf) => tx.get(rf)));
        const u = await tx.get(uRef2);
        const bRef = db.doc("rayas_bonos/" + uid), bSnap = await tx.get(bRef);   // bono del cliente: se gasta primero
        const lineas = []; let total = 0, creditos = 0, count = 0, entrega = null;
        const ahora = new Date();
        snaps.forEach((sn, k) => {
          if (!sn.exists || sn.data().activo === false) throw new Error("NO_EXISTE");
          const it = sn.data(), qty = unicos[ids[k]];
          const stock = it.stock === undefined ? 1 : Number(it.stock);
          if (stock < qty) throw new Error("AGOTADO");
          const precio = Number(it.precio);
          if (!(precio > 0)) throw new Error("SIN_PRECIO");
          const line = { id: ids[k], name: String(it.nombre || "Item").slice(0, 90), qty: qty, price: precio };
          // Foto del item para el panel y los correos (solo referencias cortas: "fs:img-…" o una URL; nunca base64).
          const img = String(it.img || "");
          if (/^fs:img-[\w\-]+$/.test(img) || /^https?:\/\//i.test(img)) line.img = img.slice(0, 300);
          // Item en cooldown de Steam: se vende igual, pero se entrega cuando se libere. El pedido espera hasta la fecha más lejana.
          const cd = cooldownDe(it, ahora);
          if (cd) { line.cooldownHasta = cd.toISOString(); if (!entrega || cd > entrega) entrega = cd; }
          lineas.push({ ref: refs[k], stock: stock, qty: qty, line: line });
          total += precio * qty; count += qty;
        });
        total = Math.round(total * 100) / 100;
        creditos = total; // se descuentan los céntimos exactos
        if (!u.exists) throw new Error("SIN_PERFIL");
        const d = u.data();
        const saldo = Number(d.creditos || 0);
        // Primero se usa el bono y lo que falte sale del saldo.
        const rp = bonos.repartirPago(total, bSnap.exists ? bSnap.data().saldo : 0, saldo);
        if (rp.falta > 0) { const er = new Error("SIN_CREDITOS"); er.falta = rp.falta; throw er; }
        creditos = rp.deSaldo;
        const nuevoSaldo = rp.saldoQueda;
        const pedido = {
          code: code, customerName: String(d.nombre || "Cliente").slice(0, 60), steamId: String(d.steam || "").slice(0, 20),
          items: lineas.map((l) => l.line),
          count: count, subtotal: total, discount: 0, total: total,
          // "cooldown" = pagado, pero se entrega cuando el item se libere en Steam (entregaDesde). liberarCooldown lo pasa a "pagado".
          status: entrega ? "cooldown" : "pagado", createdAt: FV.serverTimestamp(),
          paidWith: "creditos", creditos: creditos, uid: uid, origen: "items", tienda: tiendaDeOrigen(req),
          email: String(d.email || ""), tradelink: String(d.tradelink || "")
        };
        if (entrega) { pedido.entregaDesde = admin.firestore.Timestamp.fromDate(entrega); pedido.cooldownAvisado = false; }
        if (d.whatsapp) pedido.phone = String(d.whatsapp).slice(0, 40);
        if (rp.deBono > 0) pedido.bono = rp.deBono;
        tx.update(uRef2, { creditos: nuevoSaldo });
        if (rp.deBono > 0) tx.set(bRef, { saldo: rp.bonoQueda, act: FV.serverTimestamp() }, { merge: true });
        lineas.forEach((l) => tx.update(l.ref, { stock: l.stock - l.qty }));
        tx.create(oRef, pedido);
        return { saldo: nuevoSaldo, creditos: creditos, count: count, pedido: pedido, entrega: entrega, bono: rp.bonoQueda, bonoUsado: rp.deBono };
      });
      // Correos: uno para el administrador y otro de comprobante para el cliente. Nunca rompen la compra:
      // si fallan, el pedido igual queda en el panel y se anota el motivo en el pedido (correoError).
      const p = r.pedido, datos = { code: code, nombre: p.customerName, steamId: p.steamId, email: p.email, whatsapp: p.phone, tradelink: p.tradelink, items: p.items, total: p.total, creditos: p.creditos, bono: r.bonoUsado, saldo: r.saldo, creadoEn: new Date(), entrega: r.entrega };
      const estado = { correoAdmin: false, correoCliente: false }, fallos = [];
      const correoAdmin = CORREOS_ADMIN;
      const mandar = async (para, c, clave, campo) => {
        if (!para) { fallos.push(campo + ": sin destinatario"); return; }
        try { await enviarCorreo(RESEND_KEY.value(), { from: c.from, to: para, subject: c.subject, html: c.html, text: c.text, clave: clave }); estado[campo] = true; }
        catch (e) { console.error("comprarItem " + campo, e); fallos.push(campo + ": " + String((e && e.message) || e).slice(0, 160)); }
      };
      await Promise.all([
        mandar(correoAdmin, emails.pedidoNuevo(p.tienda, datos), "pedido-" + code, "correoAdmin"),
        mandar(p.email, emails.compraCliente(p.tienda, datos), "compra-" + code, "correoCliente"),
        // Aviso al Telegram del admin (mismo pedido que el correo).
        telegram.avisar(TELEGRAM_KEY.value(), telegram.pedidoNuevo(p.tienda, datos)).then(() => { estado.telegram = true; })
          .catch((e) => { console.error("comprarItem telegram", e); estado.telegram = false; fallos.push("telegram: " + String((e && e.message) || e).slice(0, 160)); })
      ]);
      await oRef.update(Object.assign({}, estado, fallos.length ? { correoError: fallos.join(" | ").slice(0, 400) } : {})).catch(() => {});
      return res.json({ ok: true, code: code, creditos: r.creditos, saldo: r.saldo, bono: r.bono, bonoUsado: r.bonoUsado, count: r.count, entregaDesde: r.entrega ? r.entrega.toISOString() : null });
    } catch (e) {
      const m = e && e.message;
      if (m === "SIN_CREDITOS") return res.status(402).json({ error: "No te alcanza el saldo. Te faltan " + e.falta + ".", falta: e.falta });
      if (m === "SIN_PERFIL") return res.status(400).json({ error: "Completa tu perfil antes de comprar." });
      if (m === "AGOTADO" || m === "NO_EXISTE") return res.status(400).json({ error: "Uno de los items ya no está disponible (o no alcanza el stock). Revisa tu carrito." });
      if (m === "SIN_PRECIO") return res.status(400).json({ error: "Este item no tiene precio. Pídelo por WhatsApp." });
      console.error("comprarItem", e);
      return res.status(500).json({ error: "No se pudo completar la compra. No se descontó saldo; intenta de nuevo." });
    }
  }
);

/* 🔥 OFERTAS (solo Rayas, 28/12/2026; ver functions/ofertas.js). Cobra el saldo, crea el pedido "comprando" y el panel LIS de
 * Bryan compra el item al trade link del cliente. Si el panel asegura que no compró nada, se devuelve todo (saldo y bono). */
exports.comprarOferta = onRequest(
  { region: REGION, cors: ORIGENES, secrets: [OFERTAS_KEY], maxInstances: 5, timeoutSeconds: 540 },
  async (req, res) => {
    if (req.method !== "POST") return res.status(405).json({ error: "Método no permitido." });
    const uid = await uidDeLaPeticion(req);
    if (!uid) return res.status(401).json({ error: "Inicia sesión para pagar con tu saldo." });
    if (tiendaDeOrigen(req) !== "rayas") return res.status(400).json({ error: "Las ofertas son solo de Rayas Store." });
    const body = req.body || {};
    const nombre = String(body.nombre || "").slice(0, 200), tradelink = String(body.tradelink || "").trim();
    if (!nombre) return res.status(400).json({ error: "Item no válido." });
    if (!ofertas.tradeValido(tradelink)) return res.status(400).json({ error: "Pega tu trade link completo: https://steamcommunity.com/tradeoffer/new/?partner=…&token=…" });
    let item;
    try { item = ofertas.elegir(await ofertas.leerLista(), nombre, body.precio); }
    catch (e) {
      const m = e && e.message;
      if (m === "PRECIO_CAMBIO") return res.status(409).json({ error: "El precio cambió a S/ " + e.precio.toFixed(2) + ". No se descontó saldo: revisa y vuelve a intentar.", precio: e.precio });
      if (m === "NO_EXISTE") return res.status(409).json({ error: "Esta oferta ya no está disponible. No se descontó saldo.", agotado: true });
      return res.status(503).json({ error: "No pudimos confirmar la oferta en este momento. No se descontó saldo: prueba en unos minutos." });
    }
    const precio = Math.round(Number(item.p) * 100) / 100;
    const code = sets.nuevoCodigo();
    const oRef = db.doc("orders/" + code), uRef = db.doc("rayas_users/" + uid), bRef = db.doc("rayas_bonos/" + uid);
    let cobro;
    try {
      cobro = await db.runTransaction(async (tx) => {
        const [u, bSnap] = await Promise.all([tx.get(uRef), tx.get(bRef)]);
        if (!u.exists) throw new Error("SIN_PERFIL");
        const d = u.data();
        const rp = bonos.repartirPago(precio, bSnap.exists ? bSnap.data().saldo : 0, Number(d.creditos || 0));
        if (rp.falta > 0) { const er = new Error("SIN_CREDITOS"); er.falta = rp.falta; throw er; }
        const line = { id: "oferta", name: String(item.n).slice(0, 90), qty: 1, price: precio };
        if (/^https:\/\//i.test(String(item.f || ""))) line.img = String(item.f).slice(0, 300);
        const pedido = {
          code: code, customerName: String(d.nombre || "Cliente").slice(0, 60), steamId: String(d.steam || "").slice(0, 20),
          items: [line], count: 1, subtotal: precio, discount: 0, total: precio,
          status: "comprando", createdAt: FV.serverTimestamp(), paidWith: "creditos", creditos: rp.deSaldo, uid: uid,
          origen: "items", oferta: true, tienda: "rayas", email: String(d.email || ""), tradelink: tradelink
        };
        if (d.whatsapp) pedido.phone = String(d.whatsapp).slice(0, 40);
        if (rp.deBono > 0) pedido.bono = rp.deBono;
        // su trade link queda en el perfil si aún no tenía uno
        tx.update(uRef, Object.assign({ creditos: rp.saldoQueda }, String(d.tradelink || "").trim() ? {} : { tradelink: tradelink }));
        if (rp.deBono > 0) tx.set(bRef, { saldo: rp.bonoQueda, act: FV.serverTimestamp() }, { merge: true });
        tx.create(oRef, pedido);
        return { deSaldo: rp.deSaldo, deBono: rp.deBono, saldo: rp.saldoQueda, bono: rp.bonoQueda, nombre: pedido.customerName };
      });
    } catch (e) {
      const m = e && e.message;
      if (m === "SIN_CREDITOS") return res.status(402).json({ error: "No te alcanza el saldo. Te faltan S/ " + e.falta.toFixed(2) + ".", falta: e.falta });
      if (m === "SIN_PERFIL") return res.status(400).json({ error: "Completa tu perfil antes de comprar." });
      console.error("comprarOferta cobro", e);
      return res.status(500).json({ error: "No se pudo completar la compra. No se descontó saldo; intenta de nuevo." });
    }
    // Ya se cobró: desde aquí NUNCA se responde "no se descontó".
    let r;
    try { r = await ofertas.pedirCompra({ pedido: code, nombre: item.n, precio: precio, tradelink: tradelink, cliente: cobro.nombre }, OFERTAS_KEY.value()); }
    catch (e) { console.error("comprarOferta panel", e); r = { estado: "revisar", mensaje: "Error al pedir la compra: " + String((e && e.message) || e).slice(0, 120) }; }
    let saldo = cobro.saldo, bono = cobro.bono;
    try {
      if (r.estado === "devuelto") {
        // devolución en una transacción y una sola vez (solo si el pedido sigue "comprando")
        const dv = await db.runTransaction(async (tx) => {
          const [o, u, b] = await Promise.all([tx.get(oRef), tx.get(uRef), tx.get(bRef)]);
          if (!o.exists || o.data().status !== "comprando") return null;
          const nuevoSaldo = bonos.cent(Number(u.exists ? u.data().creditos || 0 : 0) + cobro.deSaldo);
          const nuevoBono = bonos.cent(Number(b.exists ? b.data().saldo || 0 : 0) + cobro.deBono);
          if (u.exists) tx.update(uRef, { creditos: nuevoSaldo });
          if (cobro.deBono > 0) tx.set(bRef, { saldo: nuevoBono, act: FV.serverTimestamp() }, { merge: true });
          tx.update(oRef, { status: "devuelto", motivo: r.mensaje, devueltoEn: FV.serverTimestamp() });
          return { saldo: nuevoSaldo, bono: nuevoBono };
        });
        if (dv) { saldo = dv.saldo; bono = dv.bono; }
      } else {
        await oRef.update(Object.assign({ status: r.estado, actualizado: FV.serverTimestamp() }, r.mensaje ? { motivo: r.mensaje } : {}));
      }
    } catch (e) { console.error("comprarOferta cierre", code, e); }
    return res.json({ ok: r.estado === "enviado", estado: r.estado, code: code, mensaje: ofertas.textoCliente(r), saldo: saldo, bono: bono });
  }
);

/* 📦 OFERTAS después de "enviado" (29/12/2026): cada 5 min pregunta al panel cómo terminó el envío de los pedidos "enviado"
 * (ver functions/ofertas.js → trasEnvio). Si la oferta de Steam venció o se canceló y la tienda devolvió el dinero, se le
 * devuelve TODO al cliente (saldo y bono), una sola vez. Si la rechazó y la tienda no devolvió → "revisar" (no se devuelve). */
const SEGUIR_DIAS = 10;   // pedidos "enviado" más viejos ya no se preguntan
exports.seguirOfertas = onSchedule({ schedule: "every 5 minutes", timeZone: "America/Lima", region: REGION, secrets: [OFERTAS_KEY], timeoutSeconds: 120, maxInstances: 1 }, async () => {
  const snap = await db.collection("orders").where("oferta", "==", true).where("status", "==", "enviado").limit(200).get();
  const desde = Date.now() - SEGUIR_DIAS * 86400000;
  const docs = snap.docs.filter((d) => { const t = d.data().createdAt; return d.data().tienda === "rayas" && (!t || !t.toMillis || t.toMillis() >= desde); });
  if (!docs.length) return;
  const estados = await ofertas.pedirEstados(docs.map((d) => d.id), OFERTAS_KEY.value());
  const hechos = [];
  for (const d of docs) {
    const paso = ofertas.trasEnvio(estados[d.id]);
    if (!paso) continue;
    try {
      const listo = await db.runTransaction(async (tx) => {
        const o = await tx.get(d.ref);
        if (!o.exists || o.data().status !== "enviado") return false;   // ya lo movió otro (o el admin): nada
        const p = o.data();
        // 🎡 Regalo de la ruleta: no hay saldo que devolver. Si venció, el regalo vuelve a "ganado" y se puede canjear otra vez.
        if (p.regalo) {
          const rg = ruleta.trasEnvioRegalo(estados[d.id]);
          if (!rg) return false;
          const prRef = p.uid ? db.doc("rayas_ruleta_premios/" + p.uid) : null, pr = prRef ? await tx.get(prRef) : null;
          const cambio = { status: rg.orden, actualizado: FV.serverTimestamp(), envio: estados[d.id] };
          if (rg.motivo) cambio.motivo = rg.motivo;
          if (rg.orden === "entregado") cambio.entregadoEn = FV.serverTimestamp();
          tx.update(d.ref, cambio);
          if (pr && pr.exists && pr.data().code === d.id) tx.update(prRef, Object.assign({ estado: rg.premio, motivo: rg.motivo, actualizado: FV.serverTimestamp() }, rg.premio === "ganado" ? { code: "" } : {}));
          return true;
        }
        const cambio = { status: paso.status, actualizado: FV.serverTimestamp(), envio: estados[d.id] };
        if (paso.motivo) cambio.motivo = paso.motivo;
        if (paso.devolver && p.uid) {
          const uRef = db.doc("rayas_users/" + p.uid), bRef = db.doc("rayas_bonos/" + p.uid);
          const [u, b] = await Promise.all([tx.get(uRef), tx.get(bRef)]);
          const deSaldo = Number(p.creditos || 0), deBono = Number(p.bono || 0);
          if (u.exists && deSaldo > 0) tx.update(uRef, { creditos: bonos.cent(Number(u.data().creditos || 0) + deSaldo) });
          if (deBono > 0) tx.set(bRef, { saldo: bonos.cent(Number(b.exists ? b.data().saldo || 0 : 0) + deBono), act: FV.serverTimestamp() }, { merge: true });
          cambio.devueltoEn = FV.serverTimestamp();
        } else if (paso.devolver) { cambio.status = "revisar"; cambio.motivo = "No aceptó la oferta y la tienda devolvió el dinero, pero el pedido no tiene cliente: devolver a mano."; }
        if (paso.status === "entregado") cambio.entregadoEn = FV.serverTimestamp();
        tx.update(d.ref, cambio);
        return true;
      });
      if (listo) hechos.push(d.id + "→" + estados[d.id]);
    } catch (e) { console.error("seguirOfertas", d.id, e); }
  }
  if (hechos.length) console.log("seguirOfertas", hechos.join(", "));
});

/* Límite de consultas: cuenta intentos por clave (IP o steamId) en una ventana de tiempo, con Firestore. */
async function dentroDelLimite(clave, max, ventanaMs) {
  const id = "inv_" + crypto.createHash("sha256").update(String(clave)).digest("hex").slice(0, 32);
  const ref = db.doc("rayas_limites/" + id);
  try {
    return await db.runTransaction(async (tx) => {
      const s = await tx.get(ref);
      const ahora = Date.now();
      let d = s.exists ? s.data() : null;
      if (!d || ahora - d.desde > ventanaMs) d = { desde: ahora, n: 0 };
      if (d.n >= max) return false;
      tx.set(ref, { desde: d.desde, n: d.n + 1 });
      return true;
    });
  } catch (e) { console.error("limite", e); return true; } // si falla el contador, no bloquea a clientes reales
}
function ipDeLaPeticion(req) {
  const xf = String(req.get("X-Forwarded-For") || "").split(",").map((x) => x.trim()).filter(Boolean);
  return xf.length ? xf[xf.length - 1] : (req.ip || "desconocida");
}

/* Lee el inventario de Dota 2 de un steamId (agrupado). Se guarda 10 min: consultas repetidas no vuelven a molestar a Steam. */
// Steam entrega el inventario por páginas de hasta 2000 items: se piden todas (máx. 10 páginas = 20 000 items).
async function inventarioSteam(sid, detalle) {
  return sc.conCache(db, "inv2:" + sid + ":" + (detalle ? "d" : "n"), 10 * 60 * 1000, async () => {
    const todo = { assets: [], descriptions: [] };
    const vistas = new Set();
    let desde = "";
    for (let pagina = 0; pagina < 10; pagina++) {
      const r = await fetch("https://steamcommunity.com/inventory/" + sid + "/570/2?l=english&count=2000" + (desde ? "&start_assetid=" + desde : ""), {
        headers: { "User-Agent": "Mozilla/5.0 (compatible; RayasStore/1.0)", "Accept": "application/json" }
      });
      if (r.status === 403 || r.status === 401) { const e = new Error("priv"); e.http = 403; throw e; }
      if (r.status === 429) { const e = new Error("429"); e.limite = true; throw e; }
      if (r.status === 500) { const e = new Error("nolee"); e.http = 404; throw e; }
      if (!r.ok) { const e = new Error("steam " + r.status); e.http = 502; throw e; }
      const data = await r.json();
      if (!data || !data.assets) break;
      todo.assets.push(...data.assets);
      (data.descriptions || []).forEach((d) => { const k = d.classid + "_" + d.instanceid; if (!vistas.has(k)) { vistas.add(k); todo.descriptions.push(d); } });
      if (!data.more_items || !data.last_assetid || String(data.last_assetid) === desde) break;
      desde = String(data.last_assetid);
    }
    if (!todo.assets.length) return { items: [], noTradables: 0 };
    return detalle ? inv.agruparDetalle(todo) : inv.agrupar(todo);
  });
}

/* ---------- Vender items: inventario de Dota 2 del cliente (por su trade link) ---------- */
exports.inventario = onRequest(
  { region: REGION, cors: ORIGENES, maxInstances: 3, timeoutSeconds: 30 },
  async (req, res) => {
    if (req.method !== "POST") return res.status(405).json({ error: "Método no permitido." });
    const sid = inv.steamIdDeTradeLink((req.body || {}).link);
    if (!sid) return res.status(400).json({ error: "Ese no parece un trade link. Debe tener ?partner=…&token=…" });
    // Máximo 12 consultas cada 10 min por conexión y 6 por inventario, para que nadie sature a Steam desde aquí.
    const okIp = await dentroDelLimite("ip:" + ipDeLaPeticion(req), 12, 10 * 60 * 1000);
    const okSid = okIp && await dentroDelLimite("sid:" + sid, 6, 10 * 60 * 1000);
    if (!okIp || !okSid) return res.status(429).json({ error: "Demasiadas consultas seguidas. Espera unos minutos e intenta de nuevo." });
    try {
      const detalle = (req.body || {}).detalle === true;
      const x = await inventarioSteam(sid, detalle);
      return res.json(Object.assign({ ok: true }, x.valor));
    } catch (e) {
      if (e && e.limite) return res.status(429).json({ error: "Steam está limitando las consultas. Intenta de nuevo en unos minutos." });
      if (e && e.http === 403) return res.status(403).json({ error: "Tu inventario es privado. En Steam: Perfil → Editar perfil → Privacidad → Inventario: Público." });
      if (e && e.http === 404) return res.status(404).json({ error: "No se pudo leer ese inventario. Revisa tu trade link y que tu inventario sea público." });
      console.error("inventario", e);
      return res.status(502).json({ error: "No se pudo consultar Steam. Intenta de nuevo en un momento." });
    }
  }
);

/* ---------- Vender skins: el cliente vende sus items a la tienda y cobra en saldo ----------
 * POST { accion: "config" }                         → si puede vender, topes y trade link del bot.
 * POST { accion: "crear", link, items:[{name,qty}] } → revisa inventario y precios, congela la venta y devuelve el código.
 * POST { accion: "cancelar", code }                  → cancela una venta que sigue esperando.
 * POST { accion: "mias" }                            → últimas ventas del cliente (para Transacciones).
 * El pago lo hace el bot de Steam (bot-steam/index.js) cuando recibe el trade con el código.
 */
async function configVentas() {
  try { const s = await db.doc("live/ventaConfig").get(); return ventas.leerConfig(s.exists ? s.data() : null); }
  catch (e) { return ventas.leerConfig(null); }
}
async function preciosVenta() {
  const [auto, manual] = await Promise.all([
    db.doc("live/preciosCompra").get().then((s) => (s.exists ? JSON.parse(String(s.data().json || "{}")) : null)).catch(() => null),
    db.collection("rayas_compra").get().then((q) => q.docs.map((d) => d.data())).catch(() => []),
  ]);
  return ventas.mapaPrecios(auto, manual);
}
let cachePreciosVenta = null;
const diaLima = (ms) => new Date(ms - 5 * 3600e3).toISOString().slice(0, 10);
const ventaPublica = (d) => ({
  code: d.code, estado: d.estado, motivo: d.motivo || "", total: d.total, count: d.count, items: d.items, tienda: d.tienda,
  creada: aFecha(d.creada).toISOString(), vence: aFecha(d.vence).toISOString(), pagada: d.pagada ? aFecha(d.pagada).toISOString() : "",
});
exports.venta = onRequest(
  { region: REGION, cors: ORIGENES, maxInstances: 5, timeoutSeconds: 30 },
  async (req, res) => {
    if (req.method !== "POST") return res.status(405).json({ error: "Método no permitido." });
    const body = req.body || {}, accion = String(body.accion || "");
    // Lista de precios para la página (pública, sin sesión): automática (motor) + manual (gana la manual).
    if (accion === "precios") {
      if (!cachePreciosVenta || Date.now() - cachePreciosVenta.t > 5 * 60000) cachePreciosVenta = { t: Date.now(), m: await preciosVenta() };
      const lista = []; cachePreciosVenta.m.forEach((p, k) => lista.push([k, p]));
      res.set("Cache-Control", "public, max-age=300");
      return res.json({ ok: true, precios: lista, abierto: (await configVentas()).activo });
    }
    const uid = await uidDeLaPeticion(req);
    if (!uid) return res.status(401).json({ error: "Inicia sesión para vender tus skins." });
    const cfg = await configVentas(), esAdmin = uid === ADMIN_UID;
    const emailDe = async () => { try { const s = await db.doc("rayas_users/" + uid).get(); return s.exists ? String(s.data().email || "") : ""; } catch (e) { return ""; } };
    const puede = ventas.puedeVender(cfg, uid, esAdmin, cfg.activo || esAdmin ? "" : await emailDe());
    const mias = async () => (await db.collection("ventas").where("uid", "==", uid).get()).docs.map((d) => d.data())
      .sort((a, b) => aFecha(b.creada) - aFecha(a.creada));

    if (accion === "admin" || accion === "guardarConfig") {
      if (!esAdmin) return res.status(403).json({ error: "Solo el administrador." });
      if (accion === "guardarConfig") {
        const c = ventas.leerConfig(Object.assign({}, cfg, body.config || {}));
        if (c.botTradelink && !inv.steamIdDeTradeLink(c.botTradelink)) return res.status(400).json({ error: "El trade link del bot no es válido." });
        c.permitidos = c.permitidos.map((x) => x.trim()).filter((x) => /^[\w-]{10,40}$/.test(x) || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x)).slice(0, 50);
        await db.doc("live/ventaConfig").set(Object.assign(c, { actualizado: FV.serverTimestamp() }));
        return res.json({ ok: true });
      }
      const q = await db.collection("ventas").orderBy("creada", "desc").limit(60).get();
      return res.json({ ok: true, config: cfg, ventas: q.docs.map((d) => Object.assign(ventaPublica(d.data()), { nombre: d.data().nombre, email: d.data().email, steamId: d.data().steamId, ofertaId: d.data().ofertaId || "", saldoTras: d.data().saldoTras })) });
    }
    if (accion === "config") return res.json({ ok: true, puede, topeVenta: cfg.topeVenta, topeDia: cfg.topeDia, minutos: cfg.minutos, botTradelink: puede ? cfg.botTradelink : "" });
    if (accion === "mias") return res.json({ ok: true, ventas: (await mias()).slice(0, 50).map(ventaPublica) });
    if (accion === "cancelar") {
      const ref = db.doc("ventas/" + String(body.code || "").replace(/[^A-Z0-9-]/gi, "").slice(0, 10));
      const r = await db.runTransaction(async (tx) => {
        const s = await tx.get(ref);
        if (!s.exists || s.data().uid !== uid) return "no";
        if (s.data().estado !== "esperando") return s.data().estado;
        tx.update(ref, { estado: "cancelada", motivo: "La cancelaste tú.", actualizada: FV.serverTimestamp() });
        return "ok";
      });
      if (r === "no") return res.status(404).json({ error: "No encontramos esa venta." });
      if (r !== "ok") return res.status(409).json({ error: "Esa venta ya no se puede cancelar (" + r + ")." });
      return res.json({ ok: true });
    }
    if (accion !== "crear") return res.status(400).json({ error: "Acción no válida." });

    if (!puede) return res.status(403).json({ error: "La venta automática está en prueba. Por ahora véndenos tus items por WhatsApp.", codigo: "NO_DISPONIBLE" });
    if (!cfg.botTradelink) return res.status(503).json({ error: "El bot todavía no está listo para recibir ventas. Intenta más tarde." });
    const sid = inv.steamIdDeTradeLink(body.link);
    if (!sid) return res.status(400).json({ error: "Pega tu trade link completo (debe incluir partner= y token=)." });
    if (!(await dentroDelLimite("venta:" + uid, 10, 10 * 60 * 1000))) return res.status(429).json({ error: "Demasiados intentos seguidos. Espera unos minutos." });

    const uSnap = await db.doc("rayas_users/" + uid).get();
    if (!uSnap.exists) return res.status(400).json({ error: "Completa tu perfil antes de vender." });
    const u = uSnap.data();

    let armada;
    try {
      const [invx, precios] = await Promise.all([inventarioSteam(sid, false), preciosVenta()]);
      armada = ventas.armarVenta(body.items, invx.valor.items, precios);
    } catch (e) {
      if (e && e.code === "VACIO") return res.status(400).json({ error: "Elige al menos un item." });
      if (e && e.code === "ITEM_MALO") return res.status(400).json({ error: "Item no válido." });
      if (e && e.code === "NO_TIENES") return res.status(400).json({ error: "Ya no tienes «" + e.item + "» (o no tantas unidades) en tu inventario. Vuelve a cargarlo." });
      if (e && e.code === "SIN_PRECIO") return res.status(400).json({ error: "«" + e.item + "» no lo compramos por ahora. Quítalo de tu venta." });
      if (e && e.http === 403) return res.status(403).json({ error: "Tu inventario es privado. Ponlo en Público para vender." });
      if (e && e.limite) return res.status(429).json({ error: "Steam está limitando las consultas. Intenta en unos minutos." });
      console.error("venta crear", e);
      return res.status(502).json({ error: "No se pudo revisar tu inventario. Intenta de nuevo." });
    }
    if (armada.total > cfg.topeVenta) return res.status(400).json({ error: "Por ahora cada venta puede ser de hasta S/ " + cfg.topeVenta.toFixed(2) + ". Elige menos items." });

    // Tope por día (cuenta lo pagado y lo que se está pagando). Las ventas que seguían esperando se cancelan: solo una a la vez.
    const ahora = Date.now(), hoy = diaLima(ahora);
    const anteriores = await mias();
    let delDia = 0;
    const b = db.batch();
    anteriores.forEach((v) => {
      if (v.estado === "esperando") { b.update(db.doc("ventas/" + v.code), { estado: "cancelada", motivo: "Reemplazada por una venta nueva.", actualizada: FV.serverTimestamp() }); return; }
      if ((v.estado === "pagada" || v.estado === "aceptando") && diaLima(aFecha(v.creada).getTime()) === hoy) delDia += Number(v.total) || 0;
    });
    if (delDia + armada.total > cfg.topeDia + 1e-9) return res.status(400).json({ error: "Con esta venta pasarías el tope de hoy (S/ " + cfg.topeDia.toFixed(2) + "). Vuelve mañana o elige menos items." });

    let code = ventas.nuevoCodigoVenta();
    for (let i = 0; i < 4 && (await db.doc("ventas/" + code).get()).exists; i++) code = ventas.nuevoCodigoVenta();
    const vence = ahora + cfg.minutos * 60000;
    b.create(db.doc("ventas/" + code), {
      code, uid, tienda: tiendaDeOrigen(req), estado: "esperando", motivo: "",
      nombre: String(u.nombre || "Cliente").slice(0, 60), email: String(u.email || ""), steamId: sid, tradelink: String(body.link).trim().slice(0, 200),
      items: armada.lineas, count: armada.count, total: armada.total,
      creada: FV.serverTimestamp(), vence: admin.firestore.Timestamp.fromMillis(vence),
    });
    await b.commit();
    return res.json({ ok: true, code, total: armada.total, count: armada.count, items: armada.lineas, vence: new Date(vence).toISOString(), botTradelink: cfg.botTradelink });
  }
);

/* ---------- 1c) Pagar en efectivo / QR / billeteras: se crea una ORDEN en Culqi ----------
 * El cliente recibe el código (CIP) o QR en la ventana de Culqi y paga cuando quiera (hasta 24 h).
 * Los créditos se suman cuando Culqi avisa por el webhook (orden "paid"). Aquí no se suma nada.
 */
exports.crearOrden = onRequest(
  { region: REGION, cors: ORIGENES, secrets: [CULQI_SECRET], maxInstances: 5, timeoutSeconds: 60 },
  async (req, res) => {
    if (req.method !== "POST") return res.status(405).json({ error: "Método no permitido." });
    const uid = await uidDeLaPeticion(req);
    if (!uid) return res.status(401).json({ error: "Inicia sesión para recargar." });
    const esAdmin = uid === ADMIN_UID;
    if (!esAdmin && !(await cobroActivo())) return res.status(403).json({ error: "Los pagos en línea están desactivados por ahora. Pide tu recarga por WhatsApp." });
    if (!esAdmin && String(CULQI_SECRET.value()).trim().startsWith("sk_test")) {
      return res.status(403).json({ error: "Los pagos en línea aún no están habilitados. Pide tu recarga por WhatsApp." });
    }
    const pack = packPorSoles((req.body || {}).soles);
    if (!pack || pack.soles < MIN_ORDEN) return res.status(400).json({ error: "Para pagar en efectivo o con QR el monto mínimo es S/ " + MIN_ORDEN + "." });

    const uSnap = await db.doc("rayas_users/" + uid).get();
    if (!uSnap.exists) return res.status(400).json({ error: "Completa tu perfil antes de recargar." });
    const u = uSnap.data();
    const email = String(u.email || "");
    if (!email) return res.status(400).json({ error: "Tu cuenta no tiene correo." });
    let tel = String(u.whatsapp || "").replace(/\D+/g, "");
    if (tel.length === 9) tel = "51" + tel;
    if (tel.length < 9) tel = "51999999999";

    const totalCobro = totalConComision(pack.soles);   // incluye la comisión (la paga el comprador)
    const pRef = db.collection("rayas_pagos").doc();
    await pRef.set({
      uid: uid, tienda: tiendaDeOrigen(req), tipo: "orden", medio: "efectivo/qr", packId: pack.id, soles: pack.soles, total: totalCobro, comision: Math.round((totalCobro - pack.soles) * 100) / 100, baseCreditos: pack.base,
      promoCreditos: pack.promo || 0, estado: "procesando", creado: FV.serverTimestamp()
    });
    let r;
    try {
      r = await culqi.crearOrden(CULQI_SECRET.value(), {
        montoCentimos: Math.round(totalCobro * 100), email: email, nombre: u.nombre, telefono: tel, pagoId: pRef.id, uid: uid,
        numero: "REC-" + pRef.id.slice(0, 14), venceUnix: Math.floor(Date.now() / 1000) + 24 * 3600
      });
    } catch (e) {
      await pRef.update({ estado: "error_orden", error: String(e && e.message || e) });
      return res.status(502).json({ error: "No pudimos generar tu código de pago. Intenta de nuevo en un momento." });
    }
    if (!r.creada) {
      const msg = (r.orden && (r.orden.user_message || r.orden.merchant_message)) || "No se pudo generar el pago.";
      await pRef.update({ estado: "error_orden", respuestaStatus: r.status, mensaje: String(msg).slice(0, 300) });
      return res.status(400).json({ error: msg });
    }
    await pRef.update({ estado: "pendiente", ordenId: r.orden.id });
    return res.json({ ok: true, ordenId: r.orden.id, pagoId: pRef.id, soles: pack.soles, total: totalCobro });
  }
);

/* ---------- 2) Webhook de Culqi: red de seguridad ----------
 * Solo usa el id del cargo del aviso y le PREGUNTA a Culqi si de verdad está pagado,
 * así que un aviso falso no puede acreditar nada.
 * URL a registrar en el panel de Culqi:
 *   https://us-central1-litlejacob-store.cloudfunctions.net/webhookCulqi?k=TU_CULQI_WEBHOOK_KEY
 */
exports.webhookCulqi = onRequest(
  { region: REGION, secrets: [CULQI_SECRET, WEBHOOK_KEY, RESEND_KEY], maxInstances: 3 },
  async (req, res) => {
    if (req.method !== "POST") return res.status(405).end();
    if (!igual(req.query.k || "", WEBHOOK_KEY.value())) return res.status(403).end();

    let data = (req.body || {}).data;
    if (typeof data === "string") { try { data = JSON.parse(data); } catch (e) { data = null; } }
    // Aviso de ORDEN (PagoEfectivo / QR / billeteras): se pregunta a Culqi el estado real y se acredita una sola vez.
    if (data && data.object === "order" && typeof data.id === "string") {
      try {
        const g = await culqi.obtenerOrden(CULQI_SECRET.value(), data.id);
        const pagoId = g.orden && g.orden.metadata && g.orden.metadata.pagoId;
        if (!pagoId) return res.status(200).send("sin pago asociado");
        const pSnap = await db.doc("rayas_pagos/" + pagoId).get();
        if (!pSnap.exists) return res.status(200).send("pago desconocido");
        const p = pSnap.data();
        if (p.ordenId !== data.id || g.orden.metadata.uid !== p.uid || !culqi.ordenPagada(g.orden, Math.round((p.total || p.soles) * 100))) return res.status(200).send("no pagado");
        await avisarPagoAcreditado(pagoId, await acreditar(pagoId, data.id));
        return res.status(200).send("ok");
      } catch (e) {
        console.error("webhookCulqi orden", e);
        return res.status(500).send("error");
      }
    }
    const chargeId = data && data.object === "charge" && typeof data.id === "string" ? data.id : "";
    if (!chargeId) return res.status(200).send("ignorado");

    try {
      const g = await culqi.obtenerCargo(CULQI_SECRET.value(), chargeId);
      const pagoId = g.cargo && g.cargo.metadata && g.cargo.metadata.pagoId;
      if (!pagoId) return res.status(200).send("sin pago asociado");
      const pSnap = await db.doc("rayas_pagos/" + pagoId).get();
      if (!pSnap.exists) return res.status(200).send("pago desconocido");
      const p = pSnap.data();
      if (g.cargo.metadata.uid !== p.uid || !culqi.cargoPagado(g.cargo, Math.round((p.total || p.soles) * 100))) {
        return res.status(200).send("no pagado");
      }
      await avisarPagoAcreditado(pagoId, await acreditar(pagoId, chargeId));
      return res.status(200).send("ok");
    } catch (e) {
      console.error("webhookCulqi", e);
      return res.status(500).send("error");   // Culqi reintenta
    }
  }
);

/* ---------- recordatorio diario de entregas (8:00 a. m. hora de Lima) ----------
 * Correo al administrador (por Resend) con los pedidos de sets que ya le toca entregar hoy, con la foto de cada set.
 * Regla: 30 días de amistad y máximo 8 sets por día (functions/recordatorio.js). */
exports.recordatorioEntregas = onSchedule({ schedule: "0 8 * * *", timeZone: "America/Lima", region: REGION, secrets: [RESEND_KEY], timeoutSeconds: 120 }, async () => {
  const hoy = rec.hoyLima();
  // Pagados (por entregar) + los entregados hoy, que ya ocuparon cupo de hoy (máximo 8 sets por día).
  const [os, hechos, cs, live, ry] = await Promise.all([db.collection("orders").where("status", "==", "pagado").get(), db.collection("orders").where("entregadoDia", "==", hoy).get(), db.collection("customers").get(), db.doc("live/catalog").get(), catalogoSetsRayas().catch(() => ({}))]);
  const todos = {}; cs.forEach((d) => { todos[d.id] = d.data(); });
  const ordenes = os.docs.concat(hechos.docs).map((d) => d.data());
  const fotosDe = (sl) => { const f = {}; Object.keys(sl || {}).forEach((id) => { if (sl[id] && sl[id].img) f[id] = sl[id].img; }); return f; };
  // Cada tienda tiene su propio cupo de 8 sets por día y su propio correo.
  const tiendas = [
    { id: "litlejacob", fotos: fotosDe(live.exists ? live.data().sets : {}), base: "https://litlejacob.trade", clave: "entregas-hoy-" + hoy },
    { id: "rayas", fotos: fotosDe(ry), base: "https://rayas.trade", clave: "entregas-hoy-rayas-" + hoy }
  ];
  for (const t of tiendas) {
    const lista = rec.resumen(rec.pedidosParaEntregar(rec.deTienda(ordenes, t.id), rec.clientesDe(todos, t.id), hoy), t.fotos, t.base);
    if (!lista.length) continue;
    const c = emails.recordatorioEntregas(t.id, { fecha: hoy, cupo: rec.ENTREGA_CAP, pedidos: lista });
    try { await enviarCorreo(RESEND_KEY.value(), { from: c.from, to: CORREOS_ADMIN, subject: c.subject, html: c.html, text: c.text, clave: t.clave }); console.log("recordatorio enviado", t.id, lista.length); }
    catch (e) { console.error("recordatorio " + t.id, e); }
  }
});

/* ---------- Items en cooldown: cada hora revisa los pedidos "cooldown" cuya fecha ya pasó, los pasa a
 * "pagado" (por entregar) y avisa por correo al administrador y al cliente. ---------- */
async function liberarPedidosEnCooldown(ahora) {
  ahora = ahora || new Date();
  const qs = await db.collection("orders").where("status", "==", "cooldown").get();
  const adminMail = CORREOS_ADMIN;
  let liberados = 0;
  for (const doc of qs.docs) {
    const p = doc.data();
    const hasta = p.entregaDesde && p.entregaDesde.toDate ? p.entregaDesde.toDate() : null;
    if (hasta && hasta.getTime() > ahora.getTime()) continue;   // todavía en cooldown
    // Solo el primero que llegue lo libera (si dos corridas coinciden, la segunda ve "pagado" y no hace nada).
    const ok = await db.runTransaction(async (tx) => {
      const s = await tx.get(doc.ref);
      if (!s.exists || s.data().status !== "cooldown") return false;
      tx.update(doc.ref, { status: "pagado", liberadoEn: FV.serverTimestamp(), cooldownAvisado: true, updatedAt: FV.serverTimestamp() });
      return true;
    });
    if (!ok) continue;
    liberados++;
    const datos = { code: p.code || doc.id, nombre: p.customerName, steamId: p.steamId, email: p.email, whatsapp: p.phone, tradelink: p.tradelink, items: p.items || [], total: p.total, creditos: p.creditos, creadoEn: aFecha(p.createdAt), entrega: hasta || ahora };
    const estado = {}, fallos = [];
    const mandar = async (para, c, clave, campo) => {
      if (!para) { fallos.push(campo + ": sin destinatario"); return; }
      try { await enviarCorreo(RESEND_KEY.value(), { from: c.from, to: para, subject: c.subject, html: c.html, text: c.text, clave: clave }); estado[campo] = true; }
      catch (e) { console.error("liberarCooldown " + campo, e); estado[campo] = false; fallos.push(campo + ": " + String((e && e.message) || e).slice(0, 160)); }
    };
    await Promise.all([
      mandar(adminMail, emails.pedidoLiberado(p.tienda || "rayas", datos), "liberado-admin-" + doc.id, "correoLiberadoAdmin"),
      mandar(p.email, emails.itemLiberado(p.tienda || "rayas", datos), "liberado-cliente-" + doc.id, "correoLiberadoCliente"),
      telegram.avisar(TELEGRAM_KEY.value(), telegram.pedidoLiberado(p.tienda || "rayas", datos)).then(() => { estado.telegramLiberado = true; })
        .catch((e) => { console.error("liberarCooldown telegram", e); estado.telegramLiberado = false; fallos.push("telegram: " + String((e && e.message) || e).slice(0, 160)); })
    ]);
    await doc.ref.update(Object.assign({}, estado, fallos.length ? { correoLiberadoError: fallos.join(" | ").slice(0, 400) } : {})).catch(() => {});
  }
  return { revisados: qs.size, liberados: liberados };
}
exports.liberarCooldown = onSchedule({ schedule: "every 1 hours", timeZone: "America/Lima", region: REGION, secrets: [RESEND_KEY, TELEGRAM_KEY], timeoutSeconds: 300 }, async () => {
  const r = await liberarPedidosEnCooldown(new Date());
  console.log("liberarCooldown", r);
});

/* ---------- Foto de un item como imagen normal (para los correos) ----------
 * Las fotos del catálogo viven en Firestore como documentos rayas/img-… con un data URL dentro
 * ("fs:img-…" en el catálogo). Los correos no pueden leer Firestore, así que esta función
 * devuelve esa misma foto como una imagen común: GET ?id=img-…
 * Son las mismas fotos públicas que ya ve cualquier visitante de la web; no expone nada nuevo. */
exports.fotoCorreo = onRequest({ region: REGION, maxInstances: 3, timeoutSeconds: 10 }, async (req, res) => {
  const id = String(req.query.id || "");
  if (req.method !== "GET" || !/^img-[\w\-]{1,80}$/.test(id)) return res.status(400).send("Foto no válida.");
  try {
    const doc = await db.collection("rayas").doc(id).get();
    const u = doc.exists && doc.data().data;
    const m = /^data:(image\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)$/.exec(String(u || ""));
    if (!m) return res.status(404).send("No existe esa foto.");
    const bytes = Buffer.from(m[2], "base64");
    if (!bytes.length || bytes.length > 2 * 1024 * 1024) return res.status(404).send("No existe esa foto.");
    res.set("Content-Type", m[1]);
    res.set("Cache-Control", "public, max-age=86400, s-maxage=604800"); // 1 día en el navegador, 7 en el CDN
    return res.status(200).send(bytes);
  } catch (e) {
    console.error("fotoCorreo", e);
    return res.status(500).send("No se pudo leer la foto.");
  }
});

/* ---- Admin: manda 8 correos de EJEMPLO (de cada tienda) a los correos de CORREOS_ADMIN. No cobra ni toca saldos. ---- */
exports.probarCorreos = onRequest(
  { region: REGION, cors: ORIGENES, secrets: [RESEND_KEY], maxInstances: 1, timeoutSeconds: 60 },
  async (req, res) => {
    if (req.method !== "POST") return res.status(405).json({ error: "Método no permitido." });
    const uid = await uidDeLaPeticion(req);
    if (uid !== ADMIN_UID) return res.status(403).json({ error: "Solo el administrador puede usar esto." });
    const a = CORREOS_ADMIN;
    const ahora = new Date(), venc = new Date(ahora.getTime() + 22 * 3600 * 1000), enCd = new Date(ahora.getTime() + 7 * 86400 * 1000), tanda = String(Date.now());
    let enviados = 0, fallaron = 0, error = "";
    for (const tienda of ["rayas", "litlejacob"]) {
      // Foto de ejemplo para que se vea cómo queda el correo con imagen (la promo que ya existe en cada web).
      const fotoPrueba = (tienda === "rayas" ? "https://rayas.trade" : "https://litlejacob.trade") + "/img/promo-rifas.jpg";
      const lista = [
        ["confirmacion", emails.confirmacion(tienda, { id: "prueba" + tienda, nombre: "Bryan", soles: 10, creditos: 12, tipo: "tarjeta", pagadoEn: ahora, saldo: 15 })],
        ["pendiente", emails.recordatorio(tienda, { id: "prueba" + tienda, nombre: "Bryan", soles: 10, creditos: 12, expiraEn: venc })],
        ["cooldown", emails.compraCliente(tienda, { code: "PRUEBA-CD", nombre: "Bryan", items: [{ name: "Dragonclaw Hook", qty: 1, price: 1050, cooldownHasta: enCd.toISOString(), img: fotoPrueba }], total: 1050, creditos: 1050, saldo: 20, creadoEn: ahora, entrega: enCd })],
        ["liberado", emails.itemLiberado(tienda, { code: "PRUEBA-CD", nombre: "Bryan", items: [{ name: "Dragonclaw Hook", qty: 1, price: 1050, img: fotoPrueba }], total: 1050, creditos: 1050, creadoEn: ahora, entrega: ahora })]
      ];
      for (const [nombre, c] of lista) {
        try {
          await enviarCorreo(RESEND_KEY.value(), { from: c.from, to: a, subject: "[PRUEBA] " + c.subject, html: c.html, text: c.text, clave: "prueba-" + tanda + "-" + tienda + "-" + nombre });
          enviados++;
        } catch (e) { fallaron++; error = String((e && e.message) || e).slice(0, 200); console.error("probarCorreos", tienda, nombre, e); }
      }
    }
    if (!enviados) return res.status(502).json({ error: "No se pudo enviar ningún correo. " + error });
    res.json({ ok: true, a: a.join(", "), enviados: enviados, fallaron: fallaron, error: error });
  }
);

/* ---- Admin: rellenar un item de "Comprar items" desde su link del Mercado de Steam ---- */
const steam = require("./steam");
exports.itemSteam = onRequest(
  { region: REGION, cors: ORIGENES, maxInstances: 2, timeoutSeconds: 45 },
  async (req, res) => {
    if (req.method !== "POST") return res.status(405).json({ error: "Método no permitido." });
    const uid = await uidDeLaPeticion(req);
    if (uid !== ADMIN_UID) return res.status(403).json({ error: "Solo el administrador puede usar esto." });
    const nombre = steam.nombreDesdeLink((req.body || {}).link);
    if (!nombre) return res.status(400).json({ error: "Pega un link del Mercado de Steam de Dota 2 (steamcommunity.com/market/listings/570/…)." });
    try {
      // Un item ya leído se guarda 24 h; "refrescar" lo vuelve a pedir a Steam (salvo que Steam esté en pausa).
      const x = await sc.conCache(db, "item:" + nombre, 24 * 3600 * 1000, () => steam.leerItem(nombre), { forzar: (req.body || {}).refrescar === true });
      res.json({ ok: true, item: x.valor, deCache: x.deCache, viejo: x.viejo });
    } catch (e) {
      res.status(e && e.limite ? 429 : 502).json({ error: (e && e.message) || "No se pudo leer el item de Steam." });
    }
  }
);

/* ---- Admin: precios de referencia del Mercado de Steam (US$) para varios items; el navegador los guarda y los convierte a soles ---- */
exports.preciosSteam = onRequest(
  { region: REGION, cors: ORIGENES, maxInstances: 1, timeoutSeconds: 60 },
  async (req, res) => {
    if (req.method !== "POST") return res.status(405).json({ error: "Método no permitido." });
    const uid = await uidDeLaPeticion(req);
    if (uid !== ADMIN_UID) return res.status(403).json({ error: "Solo el administrador puede usar esto." });
    const nombres = ((req.body || {}).nombres || []).filter((n) => typeof n === "string" && n.trim() && n.length <= 150).slice(0, 6);
    const precios = {}; let limite = false, pidio = false;
    for (let i = 0; i < nombres.length; i++) {
      try {
        // Cada precio vale 6 h en caché: solo se consulta a Steam lo que falte, con 2,6 s entre consultas.
        const x = await sc.conCache(db, "precio:" + nombres[i], 6 * 3600 * 1000, async () => {
          if (pidio) await new Promise((r) => setTimeout(r, 2600));
          pidio = true;
          const y = await steam.precioUsd(nombres[i]);
          if (y.limite) { const e = new Error("429"); e.limite = true; throw e; }
          return { usd: y.usd };
        });
        if (x.valor && x.valor.usd) precios[nombres[i]] = x.valor.usd;
      } catch (e) { if (e && e.limite) { limite = true; break; } }
    }
    res.json({ ok: true, precios, limite });
  }
);

/* ---------- Caja gratis de Rayas: ver functions/caja.js ---------- */
exports.caja = require("./caja").crear({ admin, db, onRequest, REGION, ORIGENES, uidDeLaPeticion, ADMIN_UID, dentroDelLimite, ipDeLaPeticion }).caja;
/* ---------- 🎡 Ruleta de regalos (solo Rayas): premios de 🔥 Ofertas para los que recargaron, ver ruleta.js ---------- */
exports.ruleta = ruleta.crear({ admin, db, onRequest, REGION, ORIGENES, uidDeLaPeticion, ADMIN_UID, dentroDelLimite, OFERTAS_KEY, ofertas, sets }).ruleta;

/* ---------- Entrar con Steam (OpenID): ver functions/steamlogin.js y STEAM_LOGIN.md ---------- */
Object.assign(exports, require("./steamlogin").crear({ admin, db, onRequest, REGION, ORIGENES, uidDeLaPeticion, ADMIN_UID }));

/* ---------- Libro de Reclamaciones (hoja virtual): ver functions/reclamos.js ---------- */
Object.assign(exports, require("./reclamos").crear({ admin, db, onRequest, REGION, ORIGENES, RESEND_KEY, ADMIN_UID }));

/* ---------- Recarga automática con Yape (lee el correo del BCP): recargaYape + pagoYape, ver recargaYape.js ---------- */
const YAPE_KEY = defineSecret("YAPE_GMAIL_CLAVE");   // clave que comparte con el script de Google del Gmail de la tienda
Object.assign(exports, require("./recargaYape").crear({ admin, db, onRequest, REGION, ORIGENES, uidDeLaPeticion, ADMIN_UID, dentroDelLimite, ipDeLaPeticion, TELEGRAM_KEY, YAPE_KEY }));

/* ---------- Rifas: participar descontando créditos (todo se calcula aquí, nunca en el navegador) ---------- */
function tiempoRifa(iso) { const t = iso ? new Date(iso).getTime() : 0; return isFinite(t) ? t : 0; }
function faseRifa(p) {
  if (p.estado === "oculta" || p.estado === "cerrada" || p.estado === "proxima") return p.estado;
  const ini = tiempoRifa(p.inicio), fin = tiempoRifa(p.cierre), ahora = Date.now();
  if (ini && ini > ahora) return "porIniciar";
  if (fin && fin <= ahora) return "vencida";
  return "activa";
}
exports.participarRifa = onRequest(
  { region: REGION, cors: ORIGENES, maxInstances: 5, timeoutSeconds: 30 },
  async (req, res) => {
    if (req.method !== "POST") return res.status(405).json({ error: "Método no permitido." });
    const uid = await uidDeLaPeticion(req);
    if (!uid) return res.status(401).json({ error: "Inicia sesión para participar." });
    if (uid === ADMIN_UID) return res.status(400).json({ error: "Estás con la cuenta de administrador. Entra con una cuenta de usuario." });
    const body = req.body || {};
    const pid = String(body.premio || "").slice(0, 80);
    const qty = Number(body.cantidad);
    if (!pid || pid.indexOf("/") >= 0) return res.status(400).json({ error: "Rifa no válida." });
    if (!Number.isInteger(qty) || qty < 1 || qty > 100) return res.status(400).json({ error: "Cantidad no válida." });

    let premio;
    try {
      const s = await db.doc("rayas/estado").get();
      const j = s.exists ? JSON.parse(String(s.data().json || "{}")) : {};
      premio = (j.premios || []).filter((x) => x && x.id === pid)[0];
    } catch (e) { return res.status(500).json({ error: "No se pudo leer la rifa. Intenta de nuevo." }); }
    if (!premio) return res.status(400).json({ error: "Esta rifa no existe." });
    const fase = faseRifa(premio);
    if (fase === "oculta") return res.status(400).json({ error: "Esta rifa no está disponible por ahora." });
    if (fase === "porIniciar" || fase === "proxima") return res.status(400).json({ error: "Esta rifa aún no abre." });
    if (fase !== "activa") return res.status(400).json({ error: "Esta rifa ya cerró. Espera el resultado. 🍀" });
    const costoUnit = Math.max(0, Math.floor(Number(premio.creditos) || 0));
    const cupos = Math.max(0, Math.floor(Number(premio.cupos) || 0));
    const tope = Math.max(0, Math.floor(Number(premio.maxPorUsuario) || 0));
    const manual = Math.max(0, Math.floor(Number(premio.participantes) || 0));
    const total = costoUnit * qty;

    const uRef = db.doc("rayas_users/" + uid);
    const pRef = db.doc("rayas_part/" + pid + "_" + uid);
    try {
      const r = await db.runTransaction(async (tx) => {
        const bRef = db.doc("rayas_bonos/" + uid);
        const [u, p, todas, bSnap] = await Promise.all([tx.get(uRef), tx.get(pRef), tx.get(db.collection("rayas_part").where("premio", "==", pid)), tx.get(bRef)]);
        if (!u.exists) throw new Error("SIN_PERFIL");
        const d = u.data();
        const saldo = Number(d.creditos || 0);
        // Primero se usa el bono y lo que falte sale del saldo.
        const rp = bonos.repartirPago(total, bSnap.exists ? bSnap.data().saldo : 0, saldo);
        if (rp.falta > 0) { const er = new Error("SIN_CREDITOS"); er.falta = rp.falta; throw er; }
        let tomados = 0;
        todas.forEach((x) => { tomados += Math.max(1, Number(x.data().cantidad) || 1); });
        if (cupos > 0 && Math.max(manual, tomados) + qty > cupos) throw new Error("SIN_CUPOS");
        const mio = p.exists ? Math.max(1, Number(p.data().cantidad) || 1) : 0;
        if (tope > 0 && mio + qty > tope) throw new Error("TOPE");
        if (mio + qty > 100) throw new Error("TOPE");
        if (rp.deSaldo > 0) tx.update(uRef, { creditos: FV.increment(-rp.deSaldo) });
        if (rp.deBono > 0) tx.set(bRef, { saldo: rp.bonoQueda, act: FV.serverTimestamp() }, { merge: true });
        if (p.exists) {
          tx.update(pRef, Object.assign({ cantidad: mio + qty, costo: FV.increment(total) }, rp.deBono > 0 ? { bono: FV.increment(rp.deBono) } : {}));
        } else {
          tx.create(pRef, Object.assign({
            uid: uid, nombre: String(d.nombre || "Cliente").slice(0, 60), premio: pid,
            premioNombre: String(premio.nombre || "").slice(0, 90), costo: total, cantidad: qty,
            creado: FV.serverTimestamp()
          }, rp.deBono > 0 ? { bono: rp.deBono } : {}));
        }
        return { saldo: rp.saldoQueda, mio: mio + qty, bono: rp.bonoQueda, bonoUsado: rp.deBono };
      });
      return res.json({ ok: true, saldo: r.saldo, mio: r.mio, gastado: total, bono: r.bono, bonoUsado: r.bonoUsado });
    } catch (e) {
      const m = e && e.message;
      if (m === "SIN_CREDITOS") return res.status(402).json({ error: "No te alcanza el saldo. Te faltan " + e.falta + ".", falta: e.falta });
      if (m === "SIN_PERFIL") return res.status(400).json({ error: "Completa tu perfil antes de participar." });
      if (m === "SIN_CUPOS") return res.status(409).json({ error: "No quedan suficientes tickets en esta rifa." });
      if (m === "TOPE") return res.status(409).json({ error: "Superas el máximo de tickets permitido por persona en esta rifa." });
      console.error("participarRifa", e);
      return res.status(500).json({ error: "No se pudo registrar tu participación. No se descontó saldo; intenta de nuevo." });
    }
  }
);

/* ---------- Bonos y códigos promocionales ----------
 * Todo pasa por aquí (el navegador no puede tocar estas colecciones directamente):
 *   rayas_codigos/<CODIGO>   códigos que crea el admin (tipo bono = soles de bono · especial = premio que entrega el admin)
 *   rayas_bonos/<uid>        bono de cada cliente { saldo }. Se gasta primero en comprarItem y participarRifa. No se retira.
 *   rayas_canjes/<CODIGO>_<uid>  quién canjeó qué (un cliente solo puede canjear cada código una vez)
 * POST { accion, ... } con la sesión del cliente:
 *   estado  → { bono, canjes }                 canjear { codigo } → { tipo, monto, premio, bono }
 * Solo el admin: listar · crear { codigo?, prefijo?, tipo, monto|premio, usosMax, vence?, nota } · activar { codigo, activo } · entregado { canje, entregado }
 */
const tsIso = (t) => (t && t.toDate ? t.toDate().toISOString() : (t || null));
function canjeJson(id, c) {
  return { id: id, codigo: c.codigo, tipo: c.tipo, monto: Number(c.monto) || 0, premio: c.premio || "", estado: c.estado, creado: tsIso(c.creado), entregadoEn: tsIso(c.entregadoEn),
    uid: c.uid, nombre: c.nombre || "", email: c.email || "", whatsapp: c.whatsapp || "" };
}
exports.bonos = onRequest(
  { region: REGION, cors: ORIGENES, maxInstances: 5, timeoutSeconds: 30 },
  async (req, res) => {
    if (req.method === "GET") return res.json({ ok: true, funcion: "bonos" });
    if (req.method !== "POST") return res.status(405).json({ error: "Método no permitido." });
    const uid = await uidDeLaPeticion(req);
    if (!uid) return res.status(401).json({ error: "Entra a tu cuenta para ver y canjear bonos." });
    const body = req.body || {}, accion = String(body.accion || "");
    const esAdmin = uid === ADMIN_UID;
    try {
      if (accion === "estado") {
        const [b, cs] = await Promise.all([db.doc("rayas_bonos/" + uid).get(), db.collection("rayas_canjes").where("uid", "==", uid).get()]);
        const canjes = cs.docs.map((x) => canjeJson(x.id, x.data())).sort((a, c) => String(c.creado).localeCompare(String(a.creado))).slice(0, 50)
          .map((c) => ({ id: c.id, codigo: c.codigo, tipo: c.tipo, monto: c.monto, premio: c.premio, estado: c.estado, creado: c.creado }));
        return res.json({ ok: true, bono: bonos.cent(b.exists ? b.data().saldo : 0), canjes: canjes });
      }

      if (accion === "canjear") {
        if (esAdmin) return res.status(400).json({ error: "Estás con la cuenta de administrador. Entra con una cuenta de usuario." });
        const codigo = bonos.normalizarCodigo(body.codigo);
        if (!codigo) return res.status(400).json({ error: "Escribe un código válido." });
        if (!(await dentroDelLimite("bono:" + uid, 10, 10 * 60 * 1000))) return res.status(429).json({ error: "Demasiados intentos. Espera unos minutos e intenta de nuevo." });
        const cRef = db.doc("rayas_codigos/" + codigo), kRef = db.doc("rayas_canjes/" + codigo + "_" + uid);
        const uRef = db.doc("rayas_users/" + uid), bRef = db.doc("rayas_bonos/" + uid);
        const r = await db.runTransaction(async (tx) => {
          const [c, k, u, b] = await Promise.all([tx.get(cRef), tx.get(kRef), tx.get(uRef), tx.get(bRef)]);
          if (!u.exists) throw Object.assign(new Error("MSG"), { msg: "Completa tu perfil antes de canjear un código." });
          const cod = c.exists ? c.data() : null;
          const motivo = bonos.motivoNoCanje(cod, new Date(), k.exists);
          if (motivo) throw Object.assign(new Error("MSG"), { msg: motivo });
          const d = u.data(), bono = bonos.cent(b.exists ? b.data().saldo : 0);
          const esBono = cod.tipo !== "especial", monto = esBono ? bonos.cent(cod.monto) : 0;
          tx.update(cRef, { usos: FV.increment(1), ultimoUso: FV.serverTimestamp() });
          tx.create(kRef, {
            uid: uid, codigo: codigo, tipo: esBono ? "bono" : "especial", monto: monto, premio: esBono ? "" : String(cod.premio || ""),
            estado: esBono ? "acreditado" : "pendiente", creado: FV.serverTimestamp(),
            nombre: String(d.nombre || "").slice(0, 60), email: String(d.email || "").slice(0, 120), whatsapp: String(d.whatsapp || "").slice(0, 40)
          });
          const nuevo = bonos.cent(bono + monto);
          if (esBono) tx.set(bRef, { saldo: nuevo, act: FV.serverTimestamp() }, { merge: true });
          return { tipo: esBono ? "bono" : "especial", monto: monto, premio: esBono ? "" : String(cod.premio || ""), bono: nuevo };
        });
        return res.json(Object.assign({ ok: true }, r));
      }

      if (!esAdmin) return res.status(403).json({ error: "Solo el administrador puede hacer esto." });

      if (accion === "listar") {
        const [cs, ks] = await Promise.all([db.collection("rayas_codigos").get(), db.collection("rayas_canjes").orderBy("creado", "desc").limit(300).get()]);
        const codigos = cs.docs.map((x) => { const c = x.data(); return { codigo: x.id, tipo: c.tipo, monto: Number(c.monto) || 0, premio: c.premio || "", usos: Number(c.usos) || 0, usosMax: Number(c.usosMax) || 0, vence: tsIso(c.vence), activo: c.activo !== false, nota: c.nota || "", creado: tsIso(c.creado) }; })
          .sort((a, c) => String(c.creado).localeCompare(String(a.creado)));
        return res.json({ ok: true, codigos: codigos, canjes: ks.docs.map((x) => canjeJson(x.id, x.data())) });
      }
      if (accion === "crear") {
        let n;
        try { n = bonos.validarNuevo(body, new Date()); } catch (e) { return res.status(400).json({ error: e.message }); }
        const ref = db.doc("rayas_codigos/" + n.codigo);
        try {
          await ref.create({ tipo: n.tipo, monto: n.monto, premio: n.premio, usosMax: n.usosMax, usos: 0, activo: true, nota: n.nota,
            vence: n.vence ? admin.firestore.Timestamp.fromDate(n.vence) : null, creado: FV.serverTimestamp() });
        } catch (e) {
          if (e && (e.code === 6 || /ALREADY_EXISTS/i.test(String(e.message)))) return res.status(409).json({ error: "Ya existe un código " + n.codigo + ". Usa otro nombre." });
          throw e;
        }
        return res.json({ ok: true, codigo: n.codigo });
      }
      if (accion === "activar") {
        const codigo = bonos.normalizarCodigo(body.codigo);
        if (!codigo) return res.status(400).json({ error: "Código no válido." });
        await db.doc("rayas_codigos/" + codigo).update({ activo: body.activo === true });
        return res.json({ ok: true });
      }
      if (accion === "entregado") {
        const id = String(body.canje || "");
        if (!/^[A-Z0-9_-]{3,30}_[\w-]{5,128}$/.test(id)) return res.status(400).json({ error: "Canje no válido." });
        const si = body.entregado !== false;
        await db.doc("rayas_canjes/" + id).update({ estado: si ? "entregado" : "pendiente", entregadoEn: si ? FV.serverTimestamp() : null });
        return res.json({ ok: true });
      }
      return res.status(400).json({ error: "Acción no válida." });
    } catch (e) {
      if (e && e.message === "MSG") return res.status(400).json({ error: e.msg });
      if (e && (e.code === 5 || /NOT_FOUND/i.test(String(e.message)))) return res.status(404).json({ error: "No se encontró." });
      console.error("bonos", accion, e);
      return res.status(500).json({ error: "No se pudo completar. Intenta de nuevo en un momento." });
    }
  }
);

/* ---------- 3) Barrido programado (cada 30 minutos): correos ----------
 * a) Recordatorio ÚNICO a quien generó un código de pago (efectivo / QR / billetera) y aún no pagó.
 *    Solo entre RECORDATORIO_MIN_HORAS y RECORDATORIO_MAX_HORAS después de generarlo (el código dura 24 h).
 * b) Marca como "expirado" lo que lleva más de EXPIRA_HORAS pendiente.
 * c) Reintenta los correos de "pago confirmado" que fallaron (correoPagoEnviado === false).
 * Los pagos acreditados ANTES de activar esto no tienen ese campo, así que no se les envía nada.
 */
exports.barridoPagos = onSchedule(
  { region: REGION, schedule: "every 30 minutes", secrets: [RESEND_KEY], timeoutSeconds: 120, maxInstances: 1 },
  async () => {
    const ahora = Date.now();

    // a) y b) pendientes
    const pend = await db.collection("rayas_pagos").where("estado", "==", "pendiente").get();
    for (const doc of pend.docs) {
      const p = doc.data();
      const creado = p.creado && p.creado.toMillis ? p.creado.toMillis() : 0;
      if (!creado) continue;
      const horas = (ahora - creado) / 3600000;
      if (horas >= EXPIRA_HORAS) { await doc.ref.update({ estado: "expirado", expirado: FV.serverTimestamp() }); continue; }
      if (p.recordatorioEnviado || horas < RECORDATORIO_MIN_HORAS || horas > RECORDATORIO_MAX_HORAS) continue;

      // Se reserva el envío en una transacción: si justo se pagó (o ya se envió) no se manda nada.
      const reservado = await db.runTransaction(async (tx) => {
        const s = await tx.get(doc.ref);
        const d = s.data();
        if (d.estado !== "pendiente" || d.recordatorioEnviado) return false;
        tx.update(doc.ref, { recordatorioEnviado: true, recordatorioEn: FV.serverTimestamp() });
        return true;
      });
      if (!reservado) continue;

      try {
        const uSnap = await db.doc("rayas_users/" + p.uid).get();
        const u = uSnap.exists ? uSnap.data() : null;
        if (!u || !u.email) continue;   // sin correo no hay a quién avisar
        const c = emails.recordatorio(p.tienda || "rayas", {
          id: doc.id, nombre: u.nombre, soles: p.soles,
          creditos: p.baseCreditos,
          expiraEn: new Date(creado + 24 * 3600000)
        });
        await enviarCorreo(RESEND_KEY.value(), { from: c.from, to: u.email, subject: c.subject, html: c.html, text: c.text, clave: "recordatorio-" + doc.id });
      } catch (e) {
        console.error("recordatorio", doc.id, e);
        await doc.ref.update({ recordatorioEnviado: false });   // se reintenta en la próxima pasada
      }
    }

    // c) correos de pago confirmado que fallaron
    const sin = await db.collection("rayas_pagos").where("correoPagoEnviado", "==", false).get();
    for (const doc of sin.docs) {
      const p = doc.data();
      if (p.estado !== "acreditado") continue;
      try {
        const uSnap = await db.doc("rayas_users/" + p.uid).get();
        if (!uSnap.exists || !uSnap.data().email) continue;
        await correoPagoConfirmado(doc.id, p, uSnap.data());
      } catch (e) { console.error("reintento correo de pago", doc.id, e); }
    }
  }
);

/* ---------- Generador de publicaciones: textos de venta escritos por Claude (solo admin) ---------- */
exports.crearPublicacion = onRequest(
  { region: REGION, cors: ORIGENES, secrets: [ANTHROPIC_KEY], maxInstances: 2, timeoutSeconds: 300, memory: "512MiB" },
  async (req, res) => {
    if (req.method !== "POST") return res.status(405).json({ error: "Método no permitido." });
    const uid = await uidDeLaPeticion(req);
    if (uid !== ADMIN_UID) return res.status(403).json({ error: "Solo el administrador puede usar esto." });
    const b = req.body || {};
    const tienda = b.tienda === "litlejacob" ? "litlejacob" : "rayas";
    try {
      if (b.accion === "fotos") {
        // Retroalimentación: las últimas elecciones del admin sirven de ejemplo para elegir mejor.
        let ejemplos = null;
        try {
          const q = await db.collection("pub_feedback").orderBy("fecha", "desc").limit(20).get();
          ejemplos = ia.elegirEjemplos(q.docs.map((d) => d.data()), b.item && b.item.heroe);
        } catch (e) { console.warn("pub_feedback", e.message); }
        const x = await ia.buscarFotos(ANTHROPIC_KEY.value(), b.item, null, typeof b.oficial === "string" ? b.oficial : "", ejemplos);
        return res.json({ ok: true, fotos: x.fotos, aviso: x.aviso });
      }
      if (b.accion === "comparar") {
        // Prueba: las mismas fotos candidatas calificadas por Haiku, Sonnet y Opus, para ver cuál elige mejor.
        const x = await ia.compararModelos(ANTHROPIC_KEY.value(), b.item, null, typeof b.oficial === "string" ? b.oficial : "", null);
        return res.json({ ok: true, fotos: x.fotos, notas: x.notas });
      }
      if (b.accion === "lista") {
        // Últimas publicaciones aprobadas de esta tienda (sin la imagen, que pesa).
        // (se filtra por tienda en código para no necesitar un índice compuesto en Firestore)
        const q = await db.collection("publicaciones").orderBy("fecha", "desc").limit(40).get();
        return res.json({ ok: true, lista: q.docs.filter((d) => d.data().tienda === tienda).slice(0, 12).map((d) => { const x = d.data(); return { id: d.id, nombre: x.nombre, precio: x.precio, tipo: x.tipo, textos: x.textos, fecha: x.fecha && x.fecha.toMillis ? x.fecha.toMillis() : 0 }; }) });
      }
      if (b.accion === "ver") {
        const d = await db.collection("publicaciones").doc(String(b.id || "")).get();
        if (!d.exists) return res.status(404).json({ error: "No existe esa publicación." });
        const im = d.data().imagen ? await db.collection("rayas").doc(String(d.data().imagen).replace(/^fs:/, "")).get() : null;
        return res.json({ ok: true, imagen: im && im.exists ? im.data().data : "", textos: d.data().textos || [] });
      }
      if (b.accion === "borrar") {
        const ref = db.collection("publicaciones").doc(String(b.id || "")), d = await ref.get();
        if (d.exists) { if (d.data().imagen) await db.collection("rayas").doc(String(d.data().imagen).replace(/^fs:/, "")).delete().catch(() => {}); await ref.delete(); }
        return res.json({ ok: true });
      }
      if (b.accion === "aprobar") {
        // Solo cuando el admin aprueba: guarda la publicación (imagen + textos), la foto elegida en el item y lo que la IA aprende.
        const pub = ia.limpiarPublicacion(b);
        if (!pub.imagen) return res.status(400).json({ error: "Falta la imagen de la publicación." });
        const fb = ia.limpiarFeedback(b);
        const imgId = "img-pub" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
        await db.collection("rayas").doc(imgId).set({ data: pub.imagen });
        const doc = await db.collection("publicaciones").add({ tienda: tienda, itemId: fb.itemId, nombre: pub.nombre, heroe: fb.heroe, tipo: pub.tipo, precio: pub.precio, textos: pub.textos, imagen: "fs:" + imgId, fecha: FV.serverTimestamp() });
        if (fb.buena || fb.malas.length) await db.collection("pub_feedback").add({ tienda: tienda, itemId: fb.itemId, nombre: fb.nombre, heroe: fb.heroe, buena: fb.buena, malas: fb.malas, fecha: FV.serverTimestamp() });
        let previaRef = "";
        if (fb.previa && fb.itemId) {
          const id = "img-pv" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
          await db.collection("rayas").doc(id).set({ data: fb.previa });
          const ref = db.collection("rayas_items").doc(fb.itemId);
          const snap = await ref.get();
          if (snap.exists) {
            const act = Array.isArray(snap.data().previas) ? snap.data().previas : [];
            await ref.update({ previas: ["fs:" + id].concat(act).slice(0, 6) });
            previaRef = "fs:" + id;
          }
        }
        return res.json({ ok: true, id: doc.id, previa: previaRef });
      }
      const textos = await ia.escribirTextos(ANTHROPIC_KEY.value(), tienda, b.item);
      res.json({ ok: true, textos: textos, modelo: ia.MODELO });
    } catch (e) {
      console.error("crearPublicacion", e);
      res.status(502).json({ error: String((e && e.message) || e).slice(0, 300) });
    }
  }
);
