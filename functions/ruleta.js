"use strict";
/*
 * 🎡 RULETA DE REGALOS (solo Rayas Store, 01/01/2027). Valentin: "quiero dar 200so de regalos en items que se puedan canjear
 * directamente en la página con una ruleta… solo participen los que hayan realizado recargas… el que más recargas hizo tenga el
 * premio mayor, de ahí bajen las posibilidades… la entrega directamente con items del panel… el regalo aparecerá cuando el
 * cliente entre a su página… que puedan compartir al grupo el regalo recibido". "Usa los items en ofertas que estén baratos en el panel".
 *
 * Decisiones del dueño (no volver a preguntar):
 *   - Las recargas por WhatsApp no quedan guardadas: el admin arma la lista de participantes y escribe cuánto recargó cada uno
 *     (el panel le sugiere las recargas que sí están guardadas: tarjeta y Yape automático). Cuentan TODAS las recargas.
 *   - (Cambiado el mismo 01/01: "son muy caros… en total quiero gastar 200so para todos los clientes que realizaron recargas")
 *     TODOS los que recargaron ganan un item y entre todos no pasan de S/ 200 (hay menos de 10 clientes). Un premio por participante:
 *     el que más recargó gana SEGURO el más grande (solo un poco más que los demás: repartir()); los demás premios, del más grande al
 *     más chico, se sortean con más chance para quien recargó más (ponderado por el monto, sin repetir ganador). El admin puede
 *     cambiar los montos a mano (de S/ 1 a S/ 60 cada uno, la suma hasta S/ 200).
 *   - Cada premio es un item fijo de 🔥 Ofertas del panel LIS. La ruleta usa la lista APARTE del panel (/api/ofertas-web/regalos, con la
 *     clave) que llega hasta S/ 1 ("rompe el límite en este caso… que se puedan ver los items de menos de 10"); la pública sigue desde
 *     S/ 10. Si al canjear ya no está, el cliente elige otro de la lista que valga lo mismo o menos.
 *
 * El sorteo se hace UNA vez, en el servidor, cuando el admin toca "Sortear": la ruleta del cliente solo muestra lo que ya le tocó.
 * Canjear = la misma compra automática de 🔥 Ofertas (functions/ofertas.js → panel LIS, sesión del socio), pero sin cobrar saldo.
 * Si la oferta de Steam vence sin aceptarse, el regalo vuelve a "ganado" y se puede canjear otra vez (seguirOfertas en index.js).
 *
 *   rayas_ruleta/config            { activa, participantes: [{ uid, nombre, monto }], premios: [{ id, valor, item: { n, f, p } }], sorteo }
 *   rayas_ruleta_premios/<uid>     { uid, nombre, monto, premio: { id, valor, item }, estado, visto, code, item (el que se mandó), motivo }
 *       estado: ganado → canjeando → enviado → entregado  (revisar = lo ve el admin; ganado otra vez si no se pudo comprar o venció)
 *   orders/<code>                  el pedido de la entrega (regalo: true, oferta: true, total 0): lo sigue seguirOfertas
 * POST { accion }: info · visto · canjear   |   solo admin: admin · guardar · sortear · reiniciar · entrega
 */
const crypto = require("crypto");

const PRESUPUESTO = 200, MIN_PREMIO = 1, MAX_PREMIO = 60;   // S/ 200 entre todos
const MAX_PARTICIPANTES = 100, MAX_MONTO = 100000;
const MARGEN_MISMO = 1.15;   // el item que le tocó puede haber subido un poco desde el sorteo: hasta +15 % se le manda igual
const ESTADOS_ADMIN = ["ganado", "entregado", "revisar"];

/* ---------- lógica pura (se prueba en ruleta.test.js) ---------- */
const cent = (n) => Math.round(Number(n) * 100) / 100;
const azar = () => crypto.randomInt(0, 1e9) / 1e9;

function validarParticipantes(l) {
  if (!Array.isArray(l)) throw new Error("La lista de participantes no es válida.");
  const vistos = new Set(), out = [];
  for (const x of l) {
    const uid = String((x && x.uid) || ""), monto = cent(x && x.monto);
    if (!/^[\w-]{1,128}$/.test(uid)) throw new Error("Hay un participante no válido.");
    if (vistos.has(uid)) continue;
    const nombre = String((x && x.nombre) || "Cliente").trim().slice(0, 60) || "Cliente";
    if (!(monto > 0 && monto <= MAX_MONTO)) throw new Error("Escribe cuánto recargó " + nombre + " (más de S/ 0).");
    vistos.add(uid); out.push({ uid, nombre, monto });
  }
  if (out.length > MAX_PARTICIPANTES) throw new Error("Máximo " + MAX_PARTICIPANTES + " participantes.");
  return out;
}
function itemLimpio(it) {
  if (!it || typeof it !== "object") return null;
  const n = String(it.n || "").trim().slice(0, 200), p = cent(it.p), f = String(it.f || "");
  if (!n || !(p > 0)) return null;
  return { n, p, f: /^https:\/\//i.test(f) ? f.slice(0, 400) : "" };
}
/* Montos sugeridos para n participantes: todos ganan, el primero (el que más recargó) un poco más y los demás bajando de a poco.
 * Pesos: 1,5 el primero y de 1,2 a 0,8 los demás; soles enteros (con céntimos si son muchos), entre S/ 1 y S/ 60; la suma nunca pasa de S/ 200. */
function repartir(n) {
  n = Math.max(0, Math.min(MAX_PARTICIPANTES, Math.floor(Number(n) || 0)));
  if (!n) return [];
  const w = Array.from({ length: n }, (_, k) => (k === 0 ? 1.5 : n === 2 ? 1 : 1.2 - 0.4 * (k - 1) / (n - 2)));
  const suma = w.reduce((a, b) => a + b, 0), paso = PRESUPUESTO / n >= 5 ? 1 : 0.1;
  const v = w.map((x) => Math.min(MAX_PREMIO, Math.max(MIN_PREMIO, cent(Math.floor(PRESUPUESTO * x / suma / paso + 1e-9) * paso))));
  // con pocos participantes el tope de S/ 60 los empataría: los demás, como mucho el 85 % del primero (el top siempre gana más)
  const techo = Math.max(MIN_PREMIO, cent(Math.floor(v[0] * 0.85 / paso + 1e-9) * paso));
  return v.map((x, k) => (k ? Math.min(x, techo) : x));
}
// premios = uno por participante, del mayor al menor (el primero es el del que más recargó), cada uno con su item (o vacío mientras se elige).
function validarPremios(l) {
  const src = Array.isArray(l) ? l : [];
  if (src.length > MAX_PARTICIPANTES) throw new Error("Máximo " + MAX_PARTICIPANTES + " premios.");
  const out = src.map((x) => {
    const valor = cent(x && x.valor), item = itemLimpio(x && x.item);
    if (!(valor >= MIN_PREMIO && valor <= MAX_PREMIO)) throw new Error("Cada premio debe ser de S/ " + MIN_PREMIO + " a S/ " + MAX_PREMIO + ".");
    if (item && item.p > valor + 1e-9) throw new Error("El premio de S/ " + valor + " no puede ser un item de S/ " + item.p.toFixed(2) + ".");
    return { valor, item };
  }).sort((a, b) => b.valor - a.valor);
  const total = cent(out.reduce((a, x) => a + x.valor, 0));
  if (total > PRESUPUESTO + 1e-9) throw new Error("Los premios suman S/ " + total + ": el tope es S/ " + PRESUPUESTO + ".");
  return out.map((x, k) => ({ id: "p" + (k + 1), valor: x.valor, item: x.item }));
}
/* Sorteo: el que más recargó se lleva el premio mayor; los demás premios (del más grande al más chico) se sortean entre los que
 * quedan, con chance proporcional a lo que recargó cada uno. tirar() = número al azar de 0 a 1. Devuelve { uid: idPremio }. */
function sortear(participantes, premios, tirar) {
  const quedan = participantes.slice(), out = {};
  if (!quedan.length || !premios.length) return out;
  let top = 0;
  quedan.forEach((x, k) => { if (x.monto > quedan[top].monto) top = k; });
  out[quedan[top].uid] = premios[0].id;
  quedan.splice(top, 1);
  const resto = premios.slice(1).sort((a, b) => b.valor - a.valor);
  for (const pr of resto) {
    if (!quedan.length) break;
    const total = quedan.reduce((s, x) => s + x.monto, 0);
    let r = tirar() * total, k = 0;
    while (k < quedan.length - 1 && r >= quedan[k].monto) { r -= quedan[k].monto; k++; }
    out[quedan[k].uid] = pr.id;
    quedan.splice(k, 1);
  }
  return out;
}
// Otros items de la lista de 🔥 Ofertas para cambiar un premio que ya se vendió: que valgan lo mismo o menos (y no una miseria).
// Tokens, tickets y paquetes no son items para usar en el juego: no se ofrecen como regalo (Valentin: "cambia ese" = un Treasure Redemption Token).
const NO_REGALO = /\b(token|ticket|redemption|battle ?pass|pass|bundle)\b/i;
function opciones(lista, valor, max) {
  return Array.from(lista.values()).map(itemLimpio).filter((x) => x && x.p <= valor + 1e-9 && x.p >= valor * 0.5 && !NO_REGALO.test(x.n))
    .sort((a, b) => b.p - a.p || a.n.localeCompare(b.n)).slice(0, max || 12);
}
// Cuál se manda: el alterno que eligió el cliente (si sirve) o el de su premio (si sigue y no subió de más). null = hay que elegir otro.
function itemAEnviar(lista, premio, alterno) {
  const valor = Number(premio.valor);
  if (alterno) {
    const x = itemLimpio(lista.get(String(alterno)));
    if (!x || x.p > valor + 1e-9) return { error: "Ese item ya no está o vale más que tu premio. Elige otro de la lista." };
    return { item: x };
  }
  const x = itemLimpio(premio.item && lista.get(premio.item.n));
  if (x && x.p <= valor * MARGEN_MISMO + 1e-9) return { item: x };
  return { cambiar: true };
}

/* ---------- la función ---------- */
function crear(ctx) {
  const { admin, db, onRequest, REGION, ORIGENES, uidDeLaPeticion, ADMIN_UID, dentroDelLimite, OFERTAS_KEY } = ctx;
  const FV = admin.firestore.FieldValue, tirar = ctx.azar || azar, of = ctx.ofertas || require("./ofertas"), sets = ctx.sets || require("./sets");
  const clave = () => (OFERTAS_KEY && OFERTAS_KEY.value ? OFERTAS_KEY.value() : "");
  const CFG = db.doc("rayas_ruleta/config"), PR = (uid) => db.doc("rayas_ruleta_premios/" + uid);
  const msg = (t, c) => Object.assign(new Error("MSG"), { msg: t, codigo: c || 400 });
  const iso = (t) => (t && t.toDate ? t.toDate().toISOString() : (t || null));
  const cfgDe = (s) => Object.assign({ activa: false, participantes: [], premios: [], sorteo: null }, s.exists ? s.data() : {});
  const rueda = (c) => (c.premios || []).map((x) => ({ id: x.id, v: x.valor, n: x.item ? x.item.n : "", f: x.item ? x.item.f : "" }));
  const publico = (d) => ({ id: d.premio.id, valor: d.premio.valor, item: d.item || d.premio.item, estado: d.estado, visto: !!d.visto, motivo: d.motivo || "", code: d.code || "" });

  async function listaOfertas() {
    try { return await (of.leerListaRegalos ? of.leerListaRegalos(clave()) : of.leerLista()); }   // la lista desde S/ 1 (ver arriba)
    catch (e) { throw msg(e && e.message === "APAGADO" ? "La entrega automática está apagada en este momento. Intenta más tarde." : "No pudimos revisar los items ahora. Intenta en unos minutos: tu regalo sigue guardado.", 503); }
  }

  async function canjear(uid, body) {
    const tradelink = String(body.tradelink || "").trim(), alterno = body.alterno ? String(body.alterno).slice(0, 200) : "";
    if (!of.tradeValido(tradelink)) throw msg("Pega tu trade link completo: https://steamcommunity.com/tradeoffer/new/?partner=…&token=…");
    if (!(await dentroDelLimite("ruleta:" + uid, 12, 60 * 60 * 1000))) throw msg("Demasiados intentos. Espera un rato o escríbenos por WhatsApp.", 429);
    const c = cfgDe(await CFG.get());
    if (!c.activa) throw msg("La ruleta de regalos está cerrada por ahora.", 403);
    const s0 = await PR(uid).get();
    if (!s0.exists) throw msg("No tienes un regalo de la ruleta.", 404);
    if (s0.data().estado !== "ganado") throw msg(s0.data().estado === "canjeando" ? "Tu regalo se está enviando: espera un momento." : "Ya canjeaste tu regalo.", 409);
    const lista = await listaOfertas(), premio = s0.data().premio, el = itemAEnviar(lista, premio, alterno);
    if (el.error) throw msg(el.error, 409);
    if (el.cambiar) return { ok: false, cambiar: true, opciones: opciones(lista, premio.valor), mensaje: "El item de tu premio ya se entregó a otra persona. Elige otro que vale lo mismo (S/ " + premio.valor + " o menos):" };
    const item = el.item, code = sets.nuevoCodigo(), oRef = db.doc("orders/" + code), uRef = db.doc("rayas_users/" + uid);
    const nombre = await db.runTransaction(async (tx) => {
      const [p, u] = await Promise.all([tx.get(PR(uid)), tx.get(uRef)]);
      if (!p.exists || p.data().estado !== "ganado") throw msg("Tu regalo ya se está enviando o ya se canjeó.", 409);
      const d = u.exists ? u.data() : {}, n = String(d.nombre || p.data().nombre || "Cliente").slice(0, 60);
      const line = { id: "regalo", name: item.n.slice(0, 90), qty: 1, price: 0 };
      if (item.f) line.img = item.f.slice(0, 300);
      const pedido = { code, customerName: n, steamId: String(d.steam || "").slice(0, 20), items: [line], count: 1, subtotal: 0, discount: 0, total: 0,
        status: "comprando", createdAt: FV.serverTimestamp(), paidWith: "regalo", creditos: 0, uid, origen: "items", oferta: true, regalo: true,
        valorRegalo: premio.valor, tienda: "rayas", email: String(d.email || ""), tradelink };
      if (d.whatsapp) pedido.phone = String(d.whatsapp).slice(0, 40);
      tx.create(oRef, pedido);
      tx.update(PR(uid), { estado: "canjeando", code, item, tradelink, motivo: "", canjeadoEn: FV.serverTimestamp() });
      if (u.exists && !String(d.tradelink || "").trim()) tx.update(uRef, { tradelink });
      return n;
    });
    // Ya quedó "canjeando": desde aquí el regalo NUNCA se pierde (si algo falla queda en "revisar" y lo ve el admin).
    let r;
    try { r = await of.pedirCompra({ pedido: code, nombre: item.n, precio: item.p, tradelink, cliente: nombre }, clave()); }
    catch (e) { r = { estado: "revisar", mensaje: "Error al pedir la compra: " + String((e && e.message) || e).slice(0, 120) }; }
    const est = r.estado === "enviado" ? "enviado" : r.estado === "devuelto" ? "ganado" : "revisar";
    const motivo = est === "ganado" ? "No se pudo enviar ese item justo ahora. Tu regalo sigue guardado: vuelve a canjearlo." : est === "revisar" ? "Tu regalo quedó en revisión: lo vemos a mano y te escribimos por WhatsApp." : "";
    try {
      await Promise.all([
        oRef.update(Object.assign({ status: r.estado, actualizado: FV.serverTimestamp() }, r.mensaje ? { motivo: r.mensaje } : {})),
        PR(uid).update(Object.assign({ estado: est, motivo, actualizado: FV.serverTimestamp() }, est === "ganado" ? { code: "" } : {}))
      ]);
    } catch (e) { console.error("ruleta cierre", code, e); }
    const out = { ok: est === "enviado", estado: est, code, item, mensaje: est === "enviado" ? "¡Listo! Te enviamos el item: acepta la oferta de intercambio en Steam en los próximos minutos. No la rechaces." : motivo };
    if (est === "ganado" && (r.motivo === "agotado" || r.motivo === "precio")) { out.cambiar = true; out.opciones = opciones(lista, premio.valor).filter((x) => x.n !== item.n); }
    return out;
  }

  async function datosAdmin() {
    const [cs, pq, pagos, yapes, us] = await Promise.all([CFG.get(), db.collection("rayas_ruleta_premios").get(),
      db.collection("rayas_pagos").where("estado", "==", "acreditado").get(), db.collection("rayas_yape_recargas").where("estado", "==", "acreditado").get(),
      db.collection("rayas_users").get()]);
    const nom = {};
    const usuarios = us.docs.map((d) => { const u = d.data(); nom[d.id] = u; return { uid: d.id, nombre: String(u.nombre || "").slice(0, 60), email: String(u.email || "").slice(0, 80), whatsapp: String(u.whatsapp || "").slice(0, 30) }; })
      .sort((a, b) => a.nombre.localeCompare(b.nombre));
    const rec = {};
    const sumar = (uid, m) => { if (!uid || !(m > 0)) return; rec[uid] = rec[uid] || { uid, monto: 0, veces: 0 }; rec[uid].monto = cent(rec[uid].monto + m); rec[uid].veces++; };
    pagos.docs.forEach((d) => { const p = d.data(); if (p.tienda !== "litlejacob") sumar(p.uid, Number(p.soles) || 0); });
    yapes.docs.forEach((d) => sumar(d.data().uid, Number(d.data().monto) || 0));
    const recargas = Object.values(rec).map((x) => Object.assign(x, { nombre: String((nom[x.uid] && nom[x.uid].nombre) || "Cliente").slice(0, 60), email: String((nom[x.uid] && nom[x.uid].email) || "") }))
      .sort((a, b) => b.monto - a.monto);
    const premios = pq.docs.map((d) => { const x = d.data(), u = nom[d.id] || {}; return { uid: d.id, nombre: x.nombre, monto: x.monto, premio: x.premio, item: x.item || null, estado: x.estado, visto: !!x.visto, motivo: x.motivo || "", code: x.code || "", whatsapp: String(u.whatsapp || ""), canjeado: iso(x.canjeadoEn) }; })
      .sort((a, b) => b.premio.valor - a.premio.valor || b.monto - a.monto);
    let ofertas = [], ofertasErr = "";
    try { ofertas = Array.from((await listaOfertas()).values()).map(itemLimpio).filter(Boolean).sort((a, b) => a.p - b.p); }
    catch (e) { ofertasErr = "El panel no mandó la lista de items (¿bot apagado? De 2:00 a 9:00 a. m. se apaga solo). Intenta en unos minutos."; }
    const c = cfgDe(cs);
    return { ok: true, config: Object.assign({}, c, { sorteo: c.sorteo ? { ts: iso(c.sorteo.ts), n: c.sorteo.n } : null }), reglas: { presupuesto: PRESUPUESTO, min: MIN_PREMIO, max: MAX_PREMIO, maxParticipantes: MAX_PARTICIPANTES }, premios, recargas, usuarios, ofertas, ofertasErr };
  }

  async function atender(req, res) {
    if (req.method === "GET") return res.json({ ok: true, funcion: "ruleta" });
    if (req.method !== "POST") return res.status(405).json({ error: "Método no permitido." });
    const body = req.body || {}, accion = String(body.accion || ""), uid = await uidDeLaPeticion(req), esAdmin = uid === ADMIN_UID;
    try {
      if (accion === "info") {
        const c = cfgDe(await CFG.get());
        if (!c.activa || !c.sorteo) return res.json({ ok: true, activa: false });
        if (!uid || esAdmin) return res.json({ ok: true, activa: true });
        const p = await PR(uid).get();
        if (p.exists) return res.json({ ok: true, activa: true, tiene: true, rueda: rueda(c), premio: publico(p.data()) });
        const participa = (c.participantes || []).some((x) => x.uid === uid);
        return res.json({ ok: true, activa: true, tiene: false, participa, rueda: participa ? rueda(c) : [] });
      }
      if (accion === "visto") {
        if (!uid) throw msg("Inicia sesión.", 401);
        const p = await PR(uid).get();
        if (p.exists && !p.data().visto) await PR(uid).update({ visto: true, vistoEn: FV.serverTimestamp() });
        return res.json({ ok: true });
      }
      if (accion === "canjear") {
        if (!uid) throw msg("Inicia sesión para canjear tu regalo.", 401);
        if (esAdmin) throw msg("Estás con la cuenta de administrador.");
        return res.json(await canjear(uid, body));
      }
      if (!esAdmin) throw msg("Solo el administrador puede hacer esto.", 403);
      if (accion === "admin") return res.json(await datosAdmin());
      if (accion === "guardar") {
        const activa = body.activa === true;
        await db.runTransaction(async (tx) => {
          const c = cfgDe(await tx.get(CFG));
          if (c.sorteo) { tx.set(CFG, { activa, act: FV.serverTimestamp() }, { merge: true }); return; }   // ya sorteada: solo el interruptor
          let participantes, premios;
          try { participantes = validarParticipantes(body.participantes); premios = validarPremios(body.premios); } catch (e) { throw msg(e.message); }
          tx.set(CFG, { activa, participantes, premios, sorteo: null, act: FV.serverTimestamp() });
        });
        return res.json(await datosAdmin());
      }
      if (accion === "sortear") {
        const n = await db.runTransaction(async (tx) => {
          const c = cfgDe(await tx.get(CFG));
          if (c.sorteo) throw msg("La ruleta ya se sorteó.", 409);
          const premios = validarPremios(c.premios), part = validarParticipantes(c.participantes);
          if (!part.length) throw msg("Agrega al menos un participante y guarda antes de sortear.");
          if (premios.length !== part.length) throw msg("Tiene que haber un premio por participante (" + part.length + " participantes, " + premios.length + " premios). Revisa y guarda.");
          if (premios.some((x) => !x.item)) throw msg("Elige el item de todos los premios y guarda antes de sortear.");
          const toca = sortear(part, premios, tirar), porId = {};
          premios.forEach((x) => { porId[x.id] = x; });
          part.forEach((x) => {
            if (!toca[x.uid]) return;
            tx.set(PR(x.uid), { uid: x.uid, nombre: x.nombre, monto: x.monto, premio: porId[toca[x.uid]], estado: "ganado", visto: false, code: "", motivo: "", creado: FV.serverTimestamp() });
          });
          tx.set(CFG, { sorteo: { ts: FV.serverTimestamp(), n: Object.keys(toca).length } }, { merge: true });
          return Object.keys(toca).length;
        });
        const d = await datosAdmin(); d.sorteados = n;
        return res.json(d);
      }
      if (accion === "reiniciar") {
        const q = await db.collection("rayas_ruleta_premios").get();
        if (q.docs.some((d) => d.data().estado !== "ganado" || d.data().code)) throw msg("Alguien ya canjeó su regalo: la ruleta ya no se puede reiniciar.", 409);
        const lote = db.batch();
        q.docs.forEach((d) => lote.delete(d.ref));
        lote.set(CFG, { sorteo: null, act: FV.serverTimestamp() }, { merge: true });
        await lote.commit();
        return res.json(await datosAdmin());
      }
      if (accion === "entrega") {
        const quien = String(body.uid || ""), e = String(body.estado || "");
        if (!/^[\w-]{1,128}$/.test(quien) || ESTADOS_ADMIN.indexOf(e) < 0) throw msg("Datos no válidos.");
        await db.runTransaction(async (tx) => {
          const p = await tx.get(PR(quien));
          if (!p.exists) throw msg("No se encontró ese regalo.", 404);
          if (p.data().estado === "canjeando") throw msg("Ese regalo se está enviando ahora mismo. Espera un momento.", 409);
          tx.update(PR(quien), Object.assign({ estado: e, actualizado: FV.serverTimestamp(), motivo: e === "ganado" ? "Vuelve a canjear tu regalo." : "" }, e === "ganado" ? { code: "" } : {}));
        });
        return res.json(await datosAdmin());
      }
      throw msg("Acción no válida.");
    } catch (e) {
      if (e && e.message === "MSG") return res.status(e.codigo).json({ error: e.msg });
      console.error("ruleta", accion, e);
      return res.status(500).json({ error: "No se pudo completar. Intenta de nuevo en un momento." });
    }
  }
  return { ruleta: onRequest({ region: REGION, cors: ORIGENES, secrets: OFERTAS_KEY ? [OFERTAS_KEY] : [], maxInstances: 5, timeoutSeconds: 540 }, atender), atender };
}

/* Qué le pasa al regalo cuando seguirOfertas sabe cómo terminó el envío (index.js). null = nada. */
function trasEnvioRegalo(estadoPanel) {
  if (estadoPanel === "entregado") return { orden: "entregado", premio: "entregado", motivo: "" };
  if (estadoPanel === "devuelto") return { orden: "devuelto", premio: "ganado", motivo: "No aceptaste la oferta de intercambio en Steam a tiempo. Tu regalo sigue guardado: vuelve a canjearlo." };
  if (estadoPanel === "rechazado") return { orden: "revisar", premio: "revisar", motivo: "Rechazaste la oferta de intercambio en Steam. Lo revisamos y te escribimos por WhatsApp." };
  if (estadoPanel === "revisar") return { orden: "revisar", premio: "revisar", motivo: "Hubo un problema con el envío a tu Steam. Lo revisamos y te escribimos por WhatsApp." };
  return null;
}

module.exports = { crear, trasEnvioRegalo, PRESUPUESTO, MIN_PREMIO, MAX_PREMIO, puros: { validarParticipantes, validarPremios, repartir, sortear, opciones, itemAEnviar, itemLimpio, trasEnvioRegalo } };
