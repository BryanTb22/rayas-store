"use strict";
/*
 * CAJA GRATIS (solo Rayas Store): quien lleva "rayas.trade" en su nick de Steam abre UNA caja con un inmortal.
 *
 * El servidor decide todo: comprueba el nick con Steam, sortea, baja el stock y guarda el premio. El navegador solo lo muestra.
 *   rayas_caja/config          lo que el admin elige en el panel (interruptor, tope por día, probabilidad, items)
 *   rayas_caja/dia_AAAA-MM-DD  cuántas cajas se abrieron ese día (hora de Perú)
 *   rayas_cajas/<steamId>      la caja de cada cuenta de Steam (una sola) y su entrega
 *   live/caja                  { activa, cofre } público: si la web muestra la sección y si los clientes ven el cofre antes de los premios
 * POST { accion }: info · verificar · abrir   |   solo admin: admin · guardar · entrega · nick
 */
const crypto = require("crypto");
const sl = require("./steamlogin").puros;
const inv = require("./inventario");

const MARCA = "rayas.trade";
const MAX_COMUNES = 60, MAX_ESPECIALES = 10, MAX_POR_DIA = 300, MAX_PROB = 0.2, MAX_PRECIO_ESP = 20, MAX_TOPE = 2;
const CFG0 = { activa: false, cofre: false, porDia: 20, prob: 0.01, tope: 0.5, comunes: [], especiales: [], tiktokLj: "https://www.tiktok.com/@litlejacob", tiktokRa: "" };
const CAJAS_POR_IP = 3;   // por conexión y por día (varias personas pueden compartir internet)

/* ---------- lógica pura (se prueba en caja.test.js) ---------- */
const nickOk = (n) => String(n || "").toLowerCase().indexOf(MARCA) >= 0;
const diaPeru = (ms) => new Date(ms - 5 * 3600 * 1000).toISOString().slice(0, 10);
const esInmortal = (it) => /inmortal|immortal/i.test(String((it && it.rareza) || ""));
const azar = () => crypto.randomInt(0, 1e9) / 1e9;   // número al azar seguro, de 0 a 1 (sin llegar a 1)

// ¿Este item puede salir ahora? (activo, inmortal, con stock, sin cooldown y sin pasarse de precio)
function sirve(it, precioMax, ahora) {
  if (!it || it.activo === false || !esInmortal(it)) return false;
  const stock = it.stock === undefined ? 1 : Number(it.stock), p = Number(it.precio);
  if (!(stock >= 1) || !(p > 0) || p > precioMax + 1e-9) return false;
  const t = it.cooldownHasta, d = t && t.toDate ? t.toDate() : (t ? new Date(t) : null);
  return !(d && d.getTime() > ahora);
}
/* Sorteo con dos números al azar: a = ¿sale especial?, b = cuál. Sin especiales disponibles, siempre sale uno común. */
function sortear(comunes, especiales, prob, a, b) {
  if (!comunes.length) return null;
  const esp = especiales.length > 0 && a < prob, l = esp ? especiales : comunes;
  return { item: l[Math.min(l.length - 1, Math.floor(b * l.length))], especial: esp };
}
function urlTiktok(u) {
  u = String(u || "").trim();
  if (!u) return "";
  const m = /^(?:https:\/\/(?:www\.)?tiktok\.com\/)?@?([A-Za-z0-9._]{2,24})\/?(?:\?.*)?$/.exec(u);
  if (!m) throw new Error("El TikTok debe ser un usuario como @litlejacob o su enlace.");
  return "https://www.tiktok.com/@" + m[1];
}
function validarConfig(d) {
  d = d || {};
  const ids = (l, max, n) => {
    const s = Array.from(new Set((Array.isArray(l) ? l : []).map((x) => String(x))));
    if (s.some((x) => !/^[\w-]{1,80}$/.test(x))) throw new Error("Hay un item no válido en la lista.");
    if (s.length > max) throw new Error("Elige como máximo " + max + " " + n + ".");
    return s;
  };
  const porDia = Number(d.porDia), prob = Number(d.prob), tope = Math.round(Number(d.tope) * 100) / 100;
  if (!Number.isInteger(porDia) || porDia < 1 || porDia > MAX_POR_DIA) throw new Error("Las cajas por día deben ser entre 1 y " + MAX_POR_DIA + ".");
  if (!(prob >= 0 && prob <= MAX_PROB)) throw new Error("La probabilidad de los especiales debe ser entre 0 % y " + MAX_PROB * 100 + " %.");
  if (!(tope > 0 && tope <= MAX_TOPE)) throw new Error("El precio máximo de los comunes debe ser entre S/ 0.01 y S/ " + MAX_TOPE + ".");
  const out = { activa: d.activa === true, cofre: d.cofre === true, porDia: porDia, prob: prob, tope: tope, comunes: ids(d.comunes, MAX_COMUNES, "comunes"), especiales: ids(d.especiales, MAX_ESPECIALES, "especiales"),
    tiktokLj: urlTiktok(d.tiktokLj), tiktokRa: urlTiktok(d.tiktokRa) };
  if (out.especiales.some((x) => out.comunes.indexOf(x) >= 0)) throw new Error("Un item no puede ser común y especial a la vez.");
  if (out.activa && !out.comunes.length) throw new Error("Elige al menos un inmortal común antes de prender la caja.");
  return out;
}

/* ---------- la función ---------- */
function crear(ctx) {
  const { admin, db, onRequest, REGION, ORIGENES, uidDeLaPeticion, ADMIN_UID, dentroDelLimite, ipDeLaPeticion } = ctx;
  const FV = admin.firestore.FieldValue, traer = ctx.fetch || fetch, reloj = ctx.reloj || Date.now, tirar = ctx.azar || azar;
  const CFG = db.doc("rayas_caja/config");
  const msg = (t, c) => Object.assign(new Error("MSG"), { msg: t, codigo: c || 400 });
  const iso = (t) => (t && t.toDate ? t.toDate().toISOString() : (t || null));
  const cfgDe = (s) => Object.assign({}, CFG0, s.exists ? s.data() : {});
  const foto = (i) => { i = String(i || ""); return /^fs:img-[\w-]+$/.test(i) || /^https:\/\//i.test(i) ? i.slice(0, 600) : ""; };
  const itemJson = (it) => ({ n: String(it.nombre || "Item").slice(0, 90), h: String(it.heroe || "").slice(0, 60), p: Number(it.precio) || 0, img: foto(it.img) });

  // Nick actual, directo de Steam (el perfil público en XML muestra el nick aunque el inventario sea privado).
  async function nickDe(steamId) {
    let t = "";
    try {
      const r = await traer("https://steamcommunity.com/profiles/" + steamId + "?xml=1", { signal: AbortSignal.timeout(6000) });
      if (r.ok) t = await r.text();
    } catch (e) { /* se avisa abajo */ }
    const n = sl.nombreDeXml(t);
    if (!n) throw msg("Steam no responde en este momento. Espera un minuto e intenta de nuevo.", 503);
    return { nick: n, limitada: /<isLimitedAccount>\s*1\s*</.test(t) };
  }
  // La cuenta de Steam sale de steam_links (solo la escribe el servidor), no de lo que diga el navegador.
  async function steamDe(uid) {
    const q = await db.collection("steam_links").where("uid", "==", uid).limit(5).get();
    return q.docs.map((d) => d.id).filter((x) => /^\d{17}$/.test(x)).sort()[0] || "";
  }
  async function cajaDe(uid) {
    const q = await db.collection("rayas_cajas").where("uid", "==", uid).limit(1).get();
    return q.docs.length ? q.docs[0].data() : null;
  }
  const sinPrecio = (it) => ({ n: it.n, h: it.h, img: it.img });   // al cliente no se le muestra el precio de los items de la caja
  const premioJson = (c) => c ? { premio: Object.assign({ esp: !!c.especial }, sinPrecio(c.item)), estado: c.estado } : null;
  // Items que pueden salir ahora. leer = función que trae varios documentos (dentro o fuera de una transacción).
  async function pozo(cfg, leer) {
    const ids = cfg.comunes.concat(cfg.especiales); if (!ids.length) return { com: [], esp: [] };
    const snaps = await leer(ids.map((i) => db.doc("rayas_items/" + i))), ahora = reloj(), out = { com: [], esp: [] };
    snaps.forEach((s, k) => {
      const e = k >= cfg.comunes.length;
      if (s.exists && sirve(s.data(), e ? MAX_PRECIO_ESP : cfg.tope, ahora)) out[e ? "esp" : "com"].push({ ref: s.ref, id: s.id, d: s.data() });
    });
    return out;
  }
  const directo = (refs) => db.getAll(...refs);

  let memo = null;   // lo que ven todos igual: se guarda 60 s para no leer los items en cada visita
  async function publico() {
    if (memo && reloj() - memo.t < 60000) return memo.v;
    const cfg = cfgDe(await CFG.get()), p = cfg.activa ? await pozo(cfg, directo) : { com: [], esp: [] };
    const v = { activa: cfg.activa, cofre: cfg.cofre === true, porDia: cfg.porDia, prob: p.esp.length ? cfg.prob : 0, comunes: p.com.map((x) => sinPrecio(itemJson(x.d))), especiales: p.esp.map((x) => sinPrecio(itemJson(x.d))), tiktok: { lj: cfg.tiktokLj, ra: cfg.tiktokRa } };
    memo = { t: reloj(), v: v };
    return v;
  }

  async function atender(req, res) {
    if (req.method === "GET") return res.json({ ok: true, funcion: "caja" });
    if (req.method !== "POST") return res.status(405).json({ error: "Método no permitido." });
    const body = req.body || {}, accion = String(body.accion || ""), uid = await uidDeLaPeticion(req), esAdmin = uid === ADMIN_UID;
    try {
      if (accion === "info") {
        const v = await publico(), dia = await db.doc("rayas_caja/dia_" + diaPeru(reloj())).get();
        const out = Object.assign({ ok: true, quedan: Math.max(0, v.porDia - (dia.exists ? Number(dia.data().n) || 0 : 0)) }, v);
        if (uid && !esAdmin) { const [s, c] = await Promise.all([steamDe(uid), cajaDe(uid)]); out.cuenta = { steam: !!s, caja: premioJson(c) }; }
        return res.json(out);
      }
      if (accion === "verificar" || accion === "abrir") {
        if (!uid) throw msg("Entra con Steam para abrir tu caja.", 401);
        if (esAdmin) throw msg("Estás con la cuenta de administrador. Entra con una cuenta de usuario.");
        if (!(await dentroDelLimite("caja:" + uid, 20, 10 * 60 * 1000))) throw msg("Demasiados intentos. Espera unos minutos e intenta de nuevo.", 429);
        const sid = await steamDe(uid);
        if (!sid) throw msg("Vincula tu cuenta de Steam para abrir tu caja.");
        const st = await nickDe(sid);
        if (accion === "verificar") return res.json({ ok: true, nick: st.nick, tiene: nickOk(st.nick) });
        if (!nickOk(st.nick)) throw msg('En Steam te llamas "' + st.nick + '". Agrega ' + MARCA + " a tu nick y vuelve a verificar.");
        const ya = await cajaDe(uid);
        if (ya) return res.json(Object.assign({ ok: true, ya: true }, premioJson(ya)));
        const ip = crypto.createHash("sha256").update(ipDeLaPeticion(req)).digest("hex").slice(0, 24);
        const a = tirar(), b = tirar();   // se tira una sola vez: si la base de datos reintenta, no cambia la suerte
        const cRef = db.doc("rayas_cajas/" + sid), dRef = db.doc("rayas_caja/dia_" + diaPeru(reloj())), uRef = db.doc("rayas_users/" + uid);
        const c = await db.runTransaction(async (tx) => {
          const [cs, prev, mia, dia, u] = await Promise.all([tx.get(CFG), tx.get(cRef), tx.get(db.collection("rayas_cajas").where("uid", "==", uid).limit(1)), tx.get(dRef), tx.get(uRef)]);
          const cfg = cfgDe(cs);
          if (!cfg.activa) throw msg("La caja gratis está cerrada por ahora.");
          if (!u.exists) throw msg("Completa tu perfil antes de abrir tu caja.");
          if (prev.exists || mia.docs.length) throw msg("Ya abriste tu caja. Es una sola por cuenta de Steam.", 409);
          const hoy = dia.exists ? dia.data() : {}, n = Number(hoy.n) || 0, ips = hoy.ips || {};
          if (n >= cfg.porDia) throw msg("Se acabaron las cajas de hoy. Vuelve mañana.", 409);
          if ((Number(ips[ip]) || 0) >= CAJAS_POR_IP) throw msg("Ya se abrieron varias cajas desde tu conexión hoy. Vuelve mañana.", 429);
          const p = await pozo(cfg, (refs) => tx.getAll(...refs)), s = sortear(p.com, p.esp, cfg.prob, a, b);
          if (!s) throw msg("Se acabaron las cajas por ahora. Estamos cargando más items.", 409);
          const it = s.item, d = u.data(), doc = {
            uid: uid, steamId: sid, nick: st.nick, limitada: st.limitada, nombre: String(d.nombre || "").slice(0, 60),
            itemId: it.id, item: itemJson(it.d), especial: s.especial, estado: "pendiente", creado: FV.serverTimestamp()
          };
          tx.update(it.ref, { stock: (it.d.stock === undefined ? 1 : Number(it.d.stock)) - 1 });
          tx.set(dRef, { n: n + 1, ips: Object.assign({}, ips, { [ip]: (Number(ips[ip]) || 0) + 1 }) });
          tx.create(cRef, doc);
          return doc;
        });
        memo = null;
        return res.json(Object.assign({ ok: true }, premioJson(c)));
      }

      if (!esAdmin) throw msg("Solo el administrador puede hacer esto.", 403);
      if (accion === "admin") {
        const [cs, dia, q] = await Promise.all([CFG.get(), db.doc("rayas_caja/dia_" + diaPeru(reloj())).get(), db.collection("rayas_cajas").orderBy("creado", "desc").limit(300).get()]);
        const us = q.docs.length ? await db.getAll(...q.docs.map((x) => db.doc("rayas_users/" + x.data().uid))) : [];
        const cajas = q.docs.map((x, k) => {
          const c = x.data(), u = us[k] && us[k].exists ? us[k].data() : {}, tl = String(u.tradelink || "");
          let ts = ""; try { ts = String(inv.steamIdDeTradeLink(tl) || ""); } catch (e) { ts = ""; }
          return { id: x.id, nick: c.nick, limitada: !!c.limitada, nombre: u.nombre || c.nombre || "", whatsapp: u.whatsapp || "", tradelink: tl, tradeOtro: !!(ts && ts !== x.id), item: c.item, especial: !!c.especial, estado: c.estado, creado: iso(c.creado) };
        });
        return res.json({ ok: true, config: cfgDe(cs), hoy: dia.exists ? Number(dia.data().n) || 0 : 0, cajas: cajas });
      }
      if (accion === "guardar") {
        let cfg; try { cfg = validarConfig(body.config); } catch (e) { throw msg(e.message); }
        const ids = cfg.comunes.concat(cfg.especiales), sn = ids.length ? await directo(ids.map((i) => db.doc("rayas_items/" + i))) : [];
        sn.forEach((s, k) => {
          const e = k >= cfg.comunes.length, it = s.exists ? s.data() : null, max = e ? MAX_PRECIO_ESP : cfg.tope;
          if (!it) throw msg("Uno de los items elegidos ya no existe. Actualiza la lista.");
          if (!esInmortal(it)) throw msg(it.nombre + " no es inmortal.");
          if (Number(it.precio) > max + 1e-9) throw msg(it.nombre + " cuesta más de S/ " + max.toFixed(2) + ".");
        });
        const lote = db.batch();
        lote.set(CFG, Object.assign({ act: FV.serverTimestamp() }, cfg)); lote.set(db.doc("live/caja"), { activa: cfg.activa, cofre: cfg.cofre });
        await lote.commit(); memo = null;
        return res.json({ ok: true, config: cfg });
      }
      const id = String(body.id || "");
      if (!/^\d{17}$/.test(id)) throw msg("Caja no válida.");
      if (accion === "nick") { const st = await nickDe(id); return res.json({ ok: true, nick: st.nick, tiene: nickOk(st.nick) }); }
      if (accion === "entrega") {
        const e = String(body.estado || "");
        if (["entregado", "pendiente", "anulado"].indexOf(e) < 0) throw msg("Estado no válido.");
        const ref = db.doc("rayas_cajas/" + id);
        await db.runTransaction(async (tx) => {
          const s = await tx.get(ref); if (!s.exists) throw msg("No se encontró esa caja.", 404);
          const c = s.data();
          if (c.estado === "anulado") throw msg("Ese premio ya está anulado y el item volvió al stock.");
          if (e === "anulado") {
            if (c.estado === "entregado") throw msg("Ese premio ya se entregó. Pásalo a pendiente antes de anularlo.");
            const iRef = db.doc("rayas_items/" + c.itemId), i = await tx.get(iRef);
            if (i.exists) tx.update(iRef, { stock: (Number(i.data().stock) || 0) + 1 });
          }
          tx.update(ref, { estado: e, estadoEn: FV.serverTimestamp() });
        });
        memo = null;
        return res.json({ ok: true });
      }
      throw msg("Acción no válida.");
    } catch (e) {
      if (e && e.message === "MSG") return res.status(e.codigo).json({ error: e.msg });
      console.error("caja", accion, e);
      return res.status(500).json({ error: "No se pudo completar. Intenta de nuevo en un momento." });
    }
  }
  return { caja: onRequest({ region: REGION, cors: ORIGENES, maxInstances: 5, timeoutSeconds: 30 }, atender), atender };
}
module.exports = { crear, puros: { nickOk, diaPeru, sirve, sortear, validarConfig, urlTiktok, azar } };
