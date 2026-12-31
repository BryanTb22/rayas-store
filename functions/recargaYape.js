"use strict";
/*
 * Funciones de la recarga automática con Yape (solo Rayas Store). La lógica pura está en yape.js.
 *
 *  recargaYape  (la web, con la sesión del cliente)
 *    POST { accion: "crear", soles }  -> { id, monto, expira, ahora }   monto único con céntimos, vale 10 min
 *    POST { accion: "estado", id }    -> { estado: pendiente|acreditado|vencido, monto, saldo? }
 *    POST { accion: "mias" }          -> { recargas: [...] }            recargas acreditadas (para Transacciones)
 *
 *  pagoYape  (el script de Google del Gmail de la tienda; cabecera X-Yape-Clave = secreto YAPE_GMAIL_CLAVE)
 *    POST { correoId, texto, fechaCorreo }   texto = cuerpo del correo "Constancia de recepción de Yapeo" del BCP
 *
 * Colecciones (solo las escribe el servidor; las reglas de Firestore las bloquean para el navegador):
 *   rayas_yape_recargas/{id}   { uid, soles, monto, estado, creado, expira, ... }
 *   rayas_yape_montos/{5013}   { recargaId, hasta }   reserva del monto 50.13 (hasta = vence + 30 min)
 *   rayas_yape_correos/{id}    un documento por correo del BCP ya procesado (nunca se acredita dos veces)
 *
 * Interruptor: Panel admin → Configuración → 💜 Yape → "Recarga automática" (rayas/estado → yape.auto).
 * Apagado, solo el admin puede probar.
 */
const crypto = require("crypto");
const y = require("./yape");
const telegram = require("./telegram");

const esc = (s) => String(s ?? "").replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]));
const sol = (n) => "S/ " + Number(n || 0).toFixed(2);
const hora = (ms) => new Date(ms).toLocaleString("es-PE", { timeZone: "America/Lima", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const FALLOS_MAX = 5, FALLOS_VENTANA_MS = 60 * 60 * 1000;   // candado de pagoYape contra quien prueba claves
const MOTIVOS = {
  sin_recarga: "nadie pidió una recarga por ese monto",
  tarde: "pagó después de los 10 minutos",
  antes_de_pedir: "el pago es anterior a la recarga",
  ya_acreditada: "esa recarga ya estaba acreditada",
  otro_monto: "el monto no coincide",
  sin_hora: "no se pudo leer la hora del pago",
};

function crear({ admin, db, onRequest, REGION, ORIGENES, uidDeLaPeticion, ADMIN_UID, dentroDelLimite, ipDeLaPeticion, TELEGRAM_KEY, YAPE_KEY }) {
  const FV = admin.firestore.FieldValue;

  async function autoActivo() {
    try {
      const s = await db.doc("rayas/estado").get();
      const j = s.exists ? JSON.parse(String(s.data().json || "{}")) : {};
      return !!(j.yape && j.yape.auto === true);
    } catch (e) { return false; }
  }
  const aviso = (texto) => telegram.avisar(TELEGRAM_KEY.value(), { texto }).catch((e) => console.error("yape telegram", e.message));
  function lineasCliente(u) {
    const wa = String(u.whatsapp || "").replace(/\D/g, "");
    return [`👤 <b>${esc(u.nombre || "Cliente")}</b> · ${esc(u.email || "—")}`, `📱 ${wa ? `<a href="https://wa.me/${wa}">${esc(u.whatsapp)}</a>` : "—"}`];
  }

  /* ---------- La web: crear la recarga, ver su estado, listar las mías ---------- */
  const recargaYape = onRequest({ region: REGION, cors: ORIGENES, maxInstances: 5, timeoutSeconds: 30 }, async (req, res) => {
    if (req.method === "GET") return res.json({ ok: true, funcion: "recargaYape" });
    if (req.method !== "POST") return res.status(405).json({ error: "Método no permitido." });
    const uid = await uidDeLaPeticion(req);
    if (!uid) return res.status(401).json({ error: "Entra a tu cuenta para recargar." });
    const b = req.body || {};
    const ahora = Date.now();

    if (b.accion === "estado") {
      const id = String(b.id || "");
      if (!/^[\w-]{10,40}$/.test(id)) return res.status(400).json({ error: "Recarga no válida." });
      const s = await db.doc("rayas_yape_recargas/" + id).get();
      if (!s.exists || s.data().uid !== uid) return res.status(404).json({ error: "No encontramos esa recarga." });
      const r = s.data();
      const estado = r.estado === "acreditado" ? "acreditado" : (ahora > r.expira + 2 * 60000 ? "vencido" : "pendiente");
      return res.json({ ok: true, estado, monto: r.monto, expira: r.expira, ahora, saldo: r.estado === "acreditado" ? r.saldoTras : undefined });
    }

    if (b.accion === "mias") {
      const q = await db.collection("rayas_yape_recargas").where("uid", "==", uid).where("estado", "==", "acreditado").limit(100).get();
      const recargas = q.docs.map((d) => ({ id: d.id, monto: d.data().monto, t: new Date(d.data().acreditadoEn || d.data().creado).toISOString() }))
        .sort((a, c) => c.t.localeCompare(a.t));
      return res.json({ ok: true, recargas });
    }

    if (b.accion !== "crear") return res.status(400).json({ error: "Acción no válida." });
    const esAdmin = uid === ADMIN_UID;
    if (!esAdmin && !(await autoActivo())) return res.status(403).json({ error: "La recarga automática con Yape está apagada por ahora. Pide tu recarga por WhatsApp.", codigo: "apagado" });
    const soles = y.solesValidos(b.soles);
    if (!soles) {
      const n = Number(b.soles);
      return res.status(400).json({
        codigo: "monto",
        error: n > 0 && n < y.MIN_SOLES ? `La recarga automática es desde S/ ${y.MIN_SOLES}. Para montos menores escríbenos por WhatsApp y te atendemos.`
          : n > y.MAX_SOLES ? `La recarga automática es hasta S/ ${y.MAX_SOLES}. Para montos mayores escríbenos por WhatsApp.`
            : `Elige un monto entero entre S/ ${y.MIN_SOLES} y S/ ${y.MAX_SOLES}.`,
      });
    }
    const uSnap = await db.doc("rayas_users/" + uid).get();
    if (!uSnap.exists) return res.status(400).json({ error: "Completa tu perfil antes de recargar." });

    // Si ya tiene una recarga pendiente por el mismo monto y aún hay tiempo, se le devuelve la misma.
    const pend = await db.collection("rayas_yape_recargas").where("uid", "==", uid).where("estado", "==", "pendiente").get();
    const viva = pend.docs.map((d) => Object.assign({ id: d.id }, d.data())).filter((r) => r.soles === soles && r.expira - ahora > 60000).sort((a, c) => c.expira - a.expira)[0];
    if (viva) return res.json({ ok: true, id: viva.id, monto: viva.monto, expira: viva.expira, ahora });

    if (!(await dentroDelLimite("yape:" + uid, 8, 60 * 60 * 1000))) return res.status(429).json({ error: "Generaste muchos montos seguidos. Espera un rato o escríbenos por WhatsApp." });

    const rRef = db.collection("rayas_yape_recargas").doc();
    const expira = ahora + y.MINUTOS_PAGO * 60000;
    let monto;
    try {
      monto = await db.runTransaction(async (tx) => {
        let elegido = null;
        for (const c of y.centimosAlAzar(() => crypto.randomInt(1e6) / 1e6).slice(0, 40)) {
          const m = y.redondear(soles + c / 100);
          const lRef = db.doc("rayas_yape_montos/" + y.claveMonto(m));
          const l = await tx.get(lRef);
          if (!l.exists || Number(l.data().hasta) < ahora) { elegido = { m, lRef }; break; }
        }
        if (!elegido) throw new Error("SIN_MONTOS");
        tx.set(elegido.lRef, { recargaId: rRef.id, hasta: expira + y.RESERVA_EXTRA_MIN * 60000 });
        tx.set(rRef, { uid, tienda: "rayas", soles, monto: elegido.m, estado: "pendiente", creado: ahora, expira, creadoTs: FV.serverTimestamp() });
        return elegido.m;
      });
    } catch (e) {
      if (String(e.message) === "SIN_MONTOS") return res.status(503).json({ error: "Hay muchas recargas de ese monto en este momento. Prueba con otro monto o espera unos minutos." });
      console.error("recargaYape crear", e);
      return res.status(500).json({ error: "No se pudo generar tu monto. Intenta de nuevo." });
    }
    return res.json({ ok: true, id: rRef.id, monto, expira, ahora });
  });

  /* ---------- El script del Gmail: llega un Yape al BCP ---------- */
  const pagoYape = onRequest({ region: REGION, secrets: [TELEGRAM_KEY, YAPE_KEY], maxInstances: 3, timeoutSeconds: 30 }, async (req, res) => {
    if (req.method !== "POST") return res.status(405).json({ error: "Método no permitido." });
    // Candado: 5 claves equivocadas desde una misma conexión la bloquean 1 hora (aunque después mande la correcta).
    const ip = ipDeLaPeticion(req);
    const limRef = db.doc("rayas_limites/yapekey_" + crypto.createHash("sha256").update(String(ip)).digest("hex").slice(0, 32));
    const lim = await limRef.get();
    const ld = lim.exists ? lim.data() : null;
    if (ld && Date.now() - ld.desde < FALLOS_VENTANA_MS && ld.n >= FALLOS_MAX) return res.status(429).json({ error: "Bloqueado por intentos fallidos." });
    const clave = String(req.get("X-Yape-Clave") || "");
    const real = String(YAPE_KEY.value() || "").trim();
    const a = Buffer.from(clave), c = Buffer.from(real);
    if (!real || a.length !== c.length || !crypto.timingSafeEqual(a, c)) {
      const n = await db.runTransaction(async (tx) => {
        const s = await tx.get(limRef);
        let d = s.exists ? s.data() : null;
        if (!d || Date.now() - d.desde > FALLOS_VENTANA_MS) d = { desde: Date.now(), n: 0 };
        tx.set(limRef, { desde: d.desde, n: d.n + 1 });
        return d.n + 1;
      }).catch(() => 0);
      if (n === FALLOS_MAX) await aviso(`🚨 <b>Recarga con Yape: intentos con clave falsa</b>\n${FALLOS_MAX} intentos con una clave equivocada desde la conexión ${esc(ip)}. Quedó bloqueada 1 hora.\nSi no fuiste tú (o tu script), alguien está probando claves: cambia YAPE_GMAIL_CLAVE por una más larga.`);
      return res.status(401).json({ error: "Clave incorrecta." });
    }

    const b = req.body || {};
    const correoId = String(b.correoId || "");
    if (!/^[\w-]{6,40}$/.test(correoId)) return res.status(400).json({ error: "correoId no válido." });
    const leido = y.leerCorreo(b.texto);
    if (!leido) return res.json({ ok: true, ignorado: "no_es_yapeo" });
    if (!y.conCentimos(leido.monto)) return res.json({ ok: true, ignorado: "sin_centimos" });   // ventas por WhatsApp: no se guardan
    const pago = { monto: leido.monto, fechaOp: leido.fechaOp, fechaCorreo: Number(b.fechaCorreo) || Date.now() };

    let r;
    try {
      r = await db.runTransaction(async (tx) => {
        const cRef = db.doc("rayas_yape_correos/" + correoId);
        const cSnap = await tx.get(cRef);
        if (cSnap.exists) return { ya: true, estado: cSnap.data().estado };
        const lSnap = await tx.get(db.doc("rayas_yape_montos/" + y.claveMonto(pago.monto)));
        const recId = lSnap.exists ? String(lSnap.data().recargaId || "") : "";
        const rRef = recId ? db.doc("rayas_yape_recargas/" + recId) : null;
        const rSnap = rRef ? await tx.get(rRef) : null;
        const rec = rSnap && rSnap.exists ? rSnap.data() : null;
        const co = y.coincide(rec, pago);
        const base = { monto: pago.monto, pagador: leido.pagador, fechaOp: pago.fechaOp, fechaCorreo: pago.fechaCorreo, recibido: FV.serverTimestamp(), recargaId: recId || null };
        if (!co.ok) {
          tx.set(cRef, Object.assign(base, { estado: "sin_dueno", motivo: co.motivo }));
          return { estado: "sin_dueno", motivo: co.motivo, rec, recId };
        }
        const uRef = db.doc("rayas_users/" + rec.uid);
        const uSnap = await tx.get(uRef);
        if (!uSnap.exists) {
          tx.set(cRef, Object.assign(base, { estado: "sin_dueno", motivo: "sin_usuario" }));
          return { estado: "sin_dueno", motivo: "sin_usuario", rec, recId };
        }
        const saldo = y.redondear(Number(uSnap.data().creditos || 0) + pago.monto);
        tx.update(uRef, { creditos: saldo });
        tx.update(rRef, { estado: "acreditado", acreditadoEn: Date.now(), pagador: leido.pagador, fechaOp: pago.fechaOp, correoId, saldoTras: saldo });
        tx.delete(lSnap.ref);   // el monto queda libre para otra recarga
        tx.set(cRef, Object.assign(base, { estado: "acreditado", uid: rec.uid }));
        return { estado: "acreditado", rec, recId, saldo, u: uSnap.data() };
      });
    } catch (e) {
      console.error("pagoYape", e);
      return res.status(500).json({ error: "No se pudo procesar." });   // el script lo reintenta en 1 minuto
    }
    if (r.ya) return res.json({ ok: true, ya: true, estado: r.estado });

    if (r.estado === "acreditado") {
      await aviso([
        `💜 <b>Recarga con Yape acreditada</b> · Rayas Store`,
        `<b>${esc(sol(pago.monto))}</b> sumados al saldo · ahora tiene <b>${esc(sol(r.saldo))}</b>`,
        `Pagó: ${esc(leido.pagador || "—")} · ${esc(hora(pago.fechaOp || pago.fechaCorreo))}`,
        "",
        ...lineasCliente(r.u || {}),
      ].join("\n"));
    } else {
      let cliente = [];
      if (r.rec && r.rec.uid) {
        const u = await db.doc("rayas_users/" + r.rec.uid).get().catch(() => null);
        if (u && u.exists) cliente = ["", "Era la recarga de:", ...lineasCliente(u.data()), `Pidió ${esc(sol(r.rec.monto))} · vencía ${esc(hora(r.rec.expira))}`];
      }
      await aviso([
        `⚠️ <b>Yape con céntimos sin acreditar</b> · Rayas Store`,
        `<b>${esc(sol(pago.monto))}</b> de ${esc(leido.pagador || "—")} · ${esc(hora(pago.fechaOp || pago.fechaCorreo))}`,
        `Motivo: ${esc(MOTIVOS[r.motivo] || r.motivo)}.`,
        `Revisa y, si corresponde, cárgale el saldo a mano desde el panel.`,
        ...cliente,
      ].join("\n"));
    }
    return res.json({ ok: true, estado: r.estado, motivo: r.motivo });
  });

  return { recargaYape, pagoYape };
}

module.exports = { crear };
