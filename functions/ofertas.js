"use strict";
/* 🔥 OFERTAS (solo Rayas Store, 28/12/2026). Bryan: "un apartado de items en oferta… donde el cliente pueda darle click a
 * comprar… que solo le aparezca el de poner su link trade… solo su porcentaje… un buen precio como 75 %".
 *
 * La lista la arma el panel LIS de Bryan (lis-bot, src/ofertas-web.js): items que hoy salen al 75 % de Steam o menos y le dejan
 * 10 % o más, solo de movimiento rápido o normal. Aquí NUNCA llega de qué tienda sale ni cuánto le cuesta.
 *
 * comprarOferta (index.js): cobra el saldo (bono primero) y crea el pedido "comprando"; luego le pide al panel que lo compre al
 * trade link del cliente (compra automática, decisión de Bryan del 28/12). Según lo que conteste el panel:
 *   ok        → "enviado" (el cliente acepta la oferta de intercambio en Steam)
 *   devolver  → "devuelto": se le devuelve TODO al cliente (saldo y bono). Solo cuando el panel asegura que no compró nada.
 *   revisar / sin respuesta → "revisar": NO se devuelve solo (puede que sí se haya comprado). Bryan decide (le llega a Telegram).
 * El panel compra UNA sola vez por pedido: preguntarle otra vez con el mismo código nunca compra dos veces. */
const PANEL = "https://catalogo.litlejacob.trade/api/ofertas-web";
const URL_LISTA = PANEL;
const URL_COMPRA = PANEL + "/comprar";
const MAX_EDAD_MS = 5 * 60 * 1000;   // la lista con la que se cobra tiene que ser de hace menos de 5 min
const ESPERA_MAX_MS = 7 * 60 * 1000; // cuánto se le pregunta al panel antes de dejarlo en "revisar"
const TRADE = /^https:\/\/steamcommunity\.com\/tradeoffer\/new\/\?partner=\d{1,10}&token=[\w-]{4,20}$/;
const cent = (n) => Math.round(Number(n) * 100);
const falla = (codigo, extra) => Object.assign(new Error(codigo), extra || {});
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

const tradeValido = (t) => TRADE.test(String(t || "").trim());

/* La lista de ahora del panel → Map nombre → { n, f, p, s, pct }. Sin lista fresca no se cobra nada. */
async function leerLista(pedir, ahora) {
  let j = null;
  try {
    const r = await (pedir || fetch)(URL_LISTA, { cache: "no-store", signal: AbortSignal.timeout(15000) });
    if (r.ok) j = await r.json();
  } catch (e) { /* abajo */ }
  if (!j || !Array.isArray(j.items) || !(Math.abs((ahora || Date.now()) - Number(j.ts)) < MAX_EDAD_MS)) throw falla("LISTA_CAIDA");
  if (!j.compra) throw falla("APAGADO");
  return new Map(j.items.map((x) => [String(x.n), x]));
}

/* El item que el cliente vio, al MISMO precio. Si cambió, no se cobra: el cliente ve el precio nuevo y decide. */
function elegir(lista, nombre, precioVisto) {
  const x = lista.get(String(nombre || ""));
  if (!x) throw falla("NO_EXISTE");
  if (!(cent(x.p) > 0)) throw falla("NO_EXISTE");
  if (cent(precioVisto) !== cent(x.p)) throw falla("PRECIO_CAMBIO", { precio: cent(x.p) / 100 });
  return x;
}

/* Le pide la compra al panel y espera la respuesta (el panel contesta "en curso" si tarda: se vuelve a preguntar).
 * Devuelve { estado: "enviado" | "devuelto" | "revisar", mensaje }. */
async function pedirCompra(datos, clave, op) {
  const o = op || {};
  const pedir = o.pedir || fetch, esperar = o.esperar || dormir, limite = o.limiteMs || ESPERA_MAX_MS, reloj = o.ahora || Date.now;
  const desde = reloj();
  let ultimo = "El panel no respondió.";
  for (let vuelta = 0; reloj() - desde < limite; vuelta++) {
    if (vuelta) await esperar(vuelta < 4 ? 3000 : 6000);
    let r = null, j = null;
    try {
      r = await pedir(URL_COMPRA, { method: "POST", headers: { "Content-Type": "application/json", "x-ofertas-clave": clave }, body: JSON.stringify(datos), signal: AbortSignal.timeout(70000) });
      j = await r.json().catch(() => null);
    } catch (e) { ultimo = "Sin conexión con el panel (" + String((e && e.message) || e).slice(0, 80) + ")."; continue; }
    if (j && j.ok) return { estado: "enviado", mensaje: "" };
    if (j && j.devolver === true) return { estado: "devuelto", mensaje: String(j.mensaje || "No se pudo comprar.").slice(0, 200), motivo: String(j.motivo || "") };
    if (j && j.revisar) return { estado: "revisar", mensaje: String(j.mensaje || "").slice(0, 200) };
    // la clave no la aceptó: el panel no hizo nada
    if (r && r.status === 401 && j && j.error) return { estado: "devuelto", mensaje: "La tienda no pudo confirmar la compra.", motivo: "clave" };
    if (j && j.enCurso) { ultimo = "El panel sigue comprando."; continue; }
    ultimo = "El panel respondió " + (r ? r.status : "?") + ".";
  }
  return { estado: "revisar", mensaje: ultimo };
}

/* Texto para el cliente según cómo terminó. */
function textoCliente(r) {
  if (r.estado === "enviado") return "¡Listo! Te enviamos el item: acepta la oferta de intercambio en Steam (revisa tus ofertas en los próximos minutos).";
  if (r.estado === "devuelto") {
    if (r.motivo === "agotado") return "Se agotó justo ahora. Te devolvimos el saldo completo.";
    if (r.motivo === "precio") return "Subió de precio justo ahora. Te devolvimos el saldo completo.";
    return "No se pudo comprar en este momento. Te devolvimos el saldo completo.";
  }
  return "Tu pedido quedó en revisión: lo vemos a mano y te escribimos por WhatsApp. Tu saldo está a salvo.";
}

module.exports = { leerLista, elegir, pedirCompra, textoCliente, tradeValido, URL_LISTA, URL_COMPRA, MAX_EDAD_MS };
