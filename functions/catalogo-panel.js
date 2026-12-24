"use strict";
/* Catálogo del panel LIS = lo que muestra litlejacob.trade (Bryan, 24/12/2026).
 * comprarItem lo usa solo cuando la página manda { cat: 1 }: se cobra el precio del catálogo del panel, no el de rayas_items,
 * y no se baja el stock de rayas_items (ese es de Rayas Store; estos items los consigue Bryan desde el panel).
 * Se paga con saldo solo si el panel dice que ahora mismo alguien lo vende y no se pierde plata (pagar: 1). */
const URL_CATALOGO = "https://catalogo.litlejacob.trade/api/catalogo-tienda";
const MAX_EDAD_MS = 10 * 60 * 1000;
const cent = (n) => Math.round(Number(n) * 100);
const falla = (codigo, extra) => Object.assign(new Error(codigo), extra || {});

async function leer(pedir, ahora) {
  let j = null;
  try {
    const r = await (pedir || fetch)(URL_CATALOGO, { cache: "no-store", signal: AbortSignal.timeout(15000) });
    if (r.ok) j = await r.json();
  } catch (e) { /* abajo */ }
  // Sin la lista de ahora no se cobra nada: es mejor pedirle al cliente que pruebe otra vez que cobrar un precio viejo.
  if (!j || !Array.isArray(j.items) || !(Math.abs((ahora || Date.now()) - Number(j.ts)) < MAX_EDAD_MS)) throw falla("CATALOGO_CAIDO");
  return new Map(j.items.map((x) => [String(x.id), x]));
}

/* unicos = { id: cantidad }, vistos = { id: precio que vio el cliente }. Devuelve las líneas del pedido con el precio del panel. */
function lineas(catalogo, unicos, vistos) {
  return Object.keys(unicos).map((id) => {
    const x = catalogo.get(id), qty = unicos[id];
    if (!x) throw falla("NO_EXISTE");
    if (!(cent(x.p) > 0)) throw falla("SIN_PRECIO");
    if (cent(vistos[id]) !== cent(x.p)) throw falla("PRECIO_CAMBIO", { nombre: String(x.n).slice(0, 90), precio: cent(x.p) / 100 });
    if (!x.pagar || qty > 1) throw falla("SOLO_WHATSAPP", { nombre: String(x.n).slice(0, 90) });
    const l = { id: id, name: String(x.n || "Item").slice(0, 90), qty: qty, price: cent(x.p) / 100 };
    if (/^https:\/\//i.test(String(x.f || ""))) l.img = String(x.f).slice(0, 300);
    return l;
  });
}
module.exports = { leer, lineas, URL_CATALOGO };
