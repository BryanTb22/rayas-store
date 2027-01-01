"use strict";
/*
 * 🎡 RULETA DE REGALOS (solo Rayas Store, 01/01/2027). Valentin: "quiero dar 200so de regalos en items que se puedan canjear
 * directamente en la página con una ruleta… solo participen los que hayan realizado recargas… el que más recargas hizo tenga el
 * premio mayor, de ahí bajen las posibilidades… la entrega directamente con items del panel… el regalo aparecerá cuando el
 * cliente entre a su página… que puedan compartir al grupo el regalo recibido". "Usa los items en ofertas que estén baratos en el panel".
 *
 * Decisiones del dueño (no volver a preguntar):
 *   - Las recargas por WhatsApp no quedan guardadas: participan los que usaron saldo; lo que aportó cada uno se calcula con
 *     aportes() (pagado con saldo + gastado en rifas + saldo que le queda) y el admin lo puede corregir. Son ~54 clientes.
 *   - (Versión final del 01/01: "la idea es que sea una ruleta de 10 items donde solo 1 pueda recibir el premio mayor, que sea el
 *     cliente que más aportó, un item caro; lo demás que sean de 5 y otros hasta de 1 sol; no importa si se repite premio… la mayoría
 *     debería recibir los premios baratos porque recargaron poco".) 10 casillas: la 1.ª = premio mayor, 1 unidad, SOLO para el que
 *     más aportó, pero se ve en la ruleta de todos ("que igual la gente siga viendo que tienen la posibilidad"). Las otras 9, con sus
 *     unidades (se repiten), se sortean de la más cara a la más barata con más chance para quien aportó más. Total ≤ S/ 200.
 *   - Cada premio es un item fijo de 🔥 Ofertas del panel LIS. La ruleta usa la lista APARTE del panel (/api/ofertas-web/regalos, con la
 *     clave) que llega hasta S/ 1 ("rompe el límite en este caso… que se puedan ver los items de menos de 10"); la pública sigue desde
 *     S/ 10. Si al canjear ya no está, el cliente elige otro de la lista que valga lo mismo o menos.
 *
 * El sorteo se hace UNA vez, en el servidor, cuando el admin toca "Sortear": la ruleta del cliente solo muestra lo que ya le tocó.
 * Canjear = la misma compra automática de 🔥 Ofertas (functions/ofertas.js → panel LIS, sesión del socio), pero sin cobrar saldo.
 * Si la oferta de Steam vence sin aceptarse, el regalo vuelve a "ganado" y se puede canjear otra vez (seguirOfertas en index.js).
 *
 *   rayas_ruleta/config            { activa, participantes: [{ uid, nombre, monto }], casillas: [{ id: c1…c10, item: { n, f, p }, cant }], sorteo }
 *   rayas_ruleta_premios/<uid>     { uid, nombre, monto, premio: { id, valor, item }, estado, visto, code, item (el que se mandó), motivo }
 *       estado: ganado → canjeando → enviado → entregado  (revisar = lo ve el admin; ganado otra vez si no se pudo comprar o venció)
 *   orders/<code>                  el pedido de la entrega (regalo: true, oferta: true, total 0): lo sigue seguirOfertas
 * POST { accion }: info · visto · canjear   |   solo admin: admin · guardar · sortear · reiniciar · entrega
 */
const crypto = require("crypto");

const PRESUPUESTO = 200;                 // S/ 200 entre todos
const MAX_CASILLAS = 10, MAX_ITEM = 100, MAX_CANT = 300;   // la ruleta tiene 10 casillas (items); cada una con cuántas unidades se regalan
const MAX_PARTICIPANTES = 300, MAX_MONTO = 100000;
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
/* casillas = las 10 casillas de la ruleta. La 1.ª es el PREMIO MAYOR (1 sola unidad, un item caro): solo lo gana el que más aportó,
 * pero sale en la ruleta de todos (Valentin: "cuando el cliente que recibe el mayor premio ya no se puede ganar nadie, pero que igual
 * la gente siga viendo que tienen la posibilidad"). Las otras 9: items de S/ 5 para abajo, cada uno con cuántas unidades se regalan
 * (se repiten: la mayoría recibe los baratos). Suma de precio × unidades ≤ S/ 200. */
function validarCasillas(l) {
  const src = Array.isArray(l) ? l : [];
  if (src.length > MAX_CASILLAS) throw new Error("La ruleta tiene como máximo " + MAX_CASILLAS + " casillas.");
  const out = src.map((x, k) => {
    const item = itemLimpio(x && x.item), cant = k === 0 ? (item ? 1 : 0) : Math.floor(Number(x && x.cant) || 0);
    if (!(cant >= 0 && cant <= MAX_CANT)) throw new Error("Las unidades de cada casilla van de 0 a " + MAX_CANT + ".");
    if (item && item.p > MAX_ITEM + 1e-9) throw new Error(item.n + " cuesta más de S/ " + MAX_ITEM + ".");
    return { id: "c" + (k + 1), item, cant: item ? cant : 0 };
  });
  const total = costoCasillas(out);
  if (total > PRESUPUESTO + 1e-9) throw new Error("Los regalos cuestan S/ " + total + ": el tope es S/ " + PRESUPUESTO + ". Baja unidades o elige items más baratos.");
  return out;
}
const costoCasillas = (l) => cent(l.reduce((s, c) => s + (c.item ? c.item.p * c.cant : 0), 0));
const unidadesCasillas = (l) => l.reduce((s, c) => s + (c.item ? c.cant : 0), 0);
/* Sorteo: el que más aportó se lleva la casilla 1 (premio mayor). Las unidades de las demás casillas, de la más cara a la más barata,
 * se sortean entre los que quedan con chance proporcional a lo que aportó cada uno (sin repetir ganador). Así los que recargaron más
 * suelen llevarse las de S/ 5 y la mayoría las baratas. tirar() = número al azar de 0 a 1. Devuelve { uid: idCasilla }. */
function sortear(participantes, casillas, tirar) {
  const quedan = participantes.slice(), out = {};
  if (!quedan.length || !casillas.length || !casillas[0].item) return out;
  let top = 0;
  quedan.forEach((x, k) => { if (x.monto > quedan[top].monto) top = k; });
  out[quedan[top].uid] = casillas[0].id;
  quedan.splice(top, 1);
  const unidades = [];
  casillas.slice(1).forEach((c) => { if (c.item) for (let i = 0; i < c.cant; i++) unidades.push(c); });
  unidades.sort((a, b) => b.item.p - a.item.p);
  for (const c of unidades) {
    if (!quedan.length) break;
    const total = quedan.reduce((s, x) => s + x.monto, 0);
    let r = tirar() * total, k = 0;
    while (k < quedan.length - 1 && r >= quedan[k].monto) { r -= quedan[k].monto; k++; }
    out[quedan[k].uid] = c.id;
    quedan.splice(k, 1);
  }
  return out;
}
// Otros items de la lista de 🔥 Ofertas para cambiar un premio que ya se vendió: que valgan lo mismo o menos (y no una miseria).
// Tokens, tickets y paquetes no son items para usar en el juego: no se ofrecen como regalo (Valentin: "cambia ese" = un Treasure Redemption Token).
const NO_REGALO = /\b(token|ticket|redemption|battle ?pass|pass|bundle)\b/i;
/* Cuánto aportó cada cliente (las recargas por WhatsApp no quedan guardadas, pero todo saldo se usa o sigue ahí):
 * lo que pagó con saldo en pedidos (no devueltos) + lo que gastó de su saldo en rifas (sin el bono) + el saldo que le queda.
 * Los pedidos pagados directo por Yape (sin recargar) no cuentan. Devuelve [{ uid, nombre, email, monto }] de mayor a menor. */
const NO_CUENTA = new Set(["devuelto", "cancelado", "anulado", "rechazado", "expirado"]);
function aportes(pedidos, rifas, usuarios) {
  const m = {}, sumar = (uid, v) => { if (uid && v > 0) m[uid] = cent((m[uid] || 0) + v); };
  (pedidos || []).forEach((o) => { if (o && o.paidWith === "creditos" && o.tienda !== "litlejacob" && !NO_CUENTA.has(String(o.status || ""))) sumar(o.uid, Number(o.creditos) || 0); });
  (rifas || []).forEach((p) => sumar(p && p.uid, (Number(p && p.costo) || 0) - (Number(p && p.bono) || 0)));
  const nom = {};
  (usuarios || []).forEach((u) => { nom[u.uid] = u; sumar(u.uid, Number(u.creditos) || 0); });
  return Object.keys(m).filter((uid) => nom[uid] && m[uid] > 0).map((uid) => ({ uid, nombre: String(nom[uid].nombre || nom[uid].email || "Cliente").slice(0, 60), email: String(nom[uid].email || "").slice(0, 80), monto: m[uid] }))
    .sort((a, b) => b.monto - a.monto || a.nombre.localeCompare(b.nombre));
}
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
  const cfgDe = (s) => Object.assign({ activa: false, participantes: [], casillas: [], sorteo: null }, s.exists ? s.data() : {});
  // la ruleta que ven TODOS: las 10 casillas, también la del premio mayor (aunque ya tenga dueño)
  const rueda = (c) => (c.casillas || []).filter((x) => x.item).map((x) => ({ id: x.id, v: x.item.p, n: x.item.n, f: x.item.f }));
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
    const [cs, pq, pedidos, rifas, us] = await Promise.all([CFG.get(), db.collection("rayas_ruleta_premios").get(),
      db.collection("orders").where("paidWith", "==", "creditos").get(), db.collection("rayas_part").get(), db.collection("rayas_users").get()]);
    const nom = {};
    const usuarios = us.docs.map((d) => { const u = d.data(); nom[d.id] = u; return { uid: d.id, nombre: String(u.nombre || "").slice(0, 60), email: String(u.email || "").slice(0, 80), whatsapp: String(u.whatsapp || "").slice(0, 30) }; })
      .sort((a, b) => a.nombre.localeCompare(b.nombre));
    const recargas = aportes(pedidos.docs.map((d) => d.data()), rifas.docs.map((d) => d.data()), us.docs.map((d) => Object.assign({ uid: d.id }, d.data())));
    const premios = pq.docs.map((d) => { const x = d.data(), u = nom[d.id] || {}; return { uid: d.id, nombre: x.nombre, monto: x.monto, premio: x.premio, item: x.item || null, estado: x.estado, visto: !!x.visto, motivo: x.motivo || "", code: x.code || "", whatsapp: String(u.whatsapp || ""), canjeado: iso(x.canjeadoEn) }; })
      .sort((a, b) => b.premio.valor - a.premio.valor || b.monto - a.monto);
    let ofertas = [], ofertasErr = "";
    try { ofertas = Array.from((await listaOfertas()).values()).map(itemLimpio).filter((x) => x && !NO_REGALO.test(x.n)).sort((a, b) => a.p - b.p); }
    catch (e) { ofertasErr = "El panel no mandó la lista de items (¿bot apagado? De 2:00 a 9:00 a. m. se apaga solo). Intenta en unos minutos."; }
    const c = cfgDe(cs);
    return { ok: true, config: Object.assign({}, c, { sorteo: c.sorteo ? { ts: iso(c.sorteo.ts), n: c.sorteo.n } : null }),
      reglas: { presupuesto: PRESUPUESTO, casillas: MAX_CASILLAS, maxItem: MAX_ITEM, maxParticipantes: MAX_PARTICIPANTES }, premios, recargas, usuarios, ofertas, ofertasErr };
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
          let participantes, casillas;
          try { participantes = validarParticipantes(body.participantes); casillas = validarCasillas(body.casillas); } catch (e) { throw msg(e.message); }
          tx.set(CFG, { activa, participantes, casillas, sorteo: null, act: FV.serverTimestamp() });
        });
        return res.json(await datosAdmin());
      }
      if (accion === "sortear") {
        const n = await db.runTransaction(async (tx) => {
          const c = cfgDe(await tx.get(CFG));
          if (c.sorteo) throw msg("La ruleta ya se sorteó.", 409);
          const casillas = validarCasillas(c.casillas), part = validarParticipantes(c.participantes), u = unidadesCasillas(casillas);
          if (!part.length) throw msg("Agrega al menos un participante y guarda antes de sortear.");
          if (!casillas.length || !casillas[0].item) throw msg("Elige el item del premio mayor (casilla 1) y guarda antes de sortear.");
          if (u !== part.length) throw msg("Tiene que haber un regalo por participante: hay " + part.length + " participantes y " + u + " unidades. Ajusta las unidades y guarda.");
          const toca = sortear(part, casillas, tirar), porId = {};
          casillas.forEach((x) => { if (x.item) porId[x.id] = { id: x.id, valor: x.item.p, item: x.item }; });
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

module.exports = { crear, trasEnvioRegalo, PRESUPUESTO, MAX_CASILLAS, puros: { validarParticipantes, validarCasillas, costoCasillas, unidadesCasillas, aportes, sortear, opciones, itemAEnviar, itemLimpio, trasEnvioRegalo } };
