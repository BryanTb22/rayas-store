"use strict";
/*
 * Avisos de pedidos al Telegram del administrador (además del correo).
 * - El bot se creó con @BotFather; su token vive en el secreto TELEGRAM_BOT_TOKEN (nunca en el código).
 * - TELEGRAM_ADMIN = chats que reciben los avisos. Para saber el número de un chat: escribirle /start
 *   al bot y abrir https://api.telegram.org/bot<TOKEN>/getUpdates (sale en "chat":{"id":...}).
 * Si Telegram falla, la compra NO se rompe: solo se anota en el pedido (telegramError).
 */
const { MARCAS } = require("./emails");

const TELEGRAM_ADMIN = ["6892153245"]; // Ted (@Valen_h2)

const FOTO_FS = "https://us-central1-litlejacob-store.cloudfunctions.net/fotoCorreo?id=";
const fotoDe = (img) => {
  const s = String(img || "");
  if (/^https?:\/\//i.test(s)) return s;
  const m = /^fs:(img-[\w\-]+)$/.exec(s);
  return m ? FOTO_FS + m[1] : "";
};
const esc = (s) => String(s ?? "").replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]));
const soles = (n) => "S/ " + Number(n || 0).toFixed(2);
const fecha = (d) => new Date(d).toLocaleString("es-PE", { timeZone: "America/Lima", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
const marca = (t) => MARCAS[t] || MARCAS.rayas;
const soloDigitos = (s) => String(s || "").replace(/\D/g, "");

function lineasItems(items, conCooldown) {
  return (items || []).map((it) => {
    const cd = conCooldown && it.cooldownHasta ? ` 🔒 <i>hasta ${esc(fecha(it.cooldownHasta))}</i>` : "";
    return `• ${it.qty > 1 ? esc(it.qty) + " × " : ""}${esc(it.name)} — <b>${esc(soles(it.price * it.qty))}</b>${cd}`;
  });
}
function lineasCliente(p) {
  const wa = soloDigitos(p.whatsapp);
  const tl = String(p.tradelink || "");
  return [
    `👤 <b>${esc(p.nombre || "Cliente")}</b>`,
    `🎮 Steam ID: <code>${esc(p.steamId || "—")}</code>`,
    `📱 WhatsApp: ${wa ? `<a href="https://wa.me/${wa}">${esc(p.whatsapp)}</a>` : "—"}`,
    `✉️ ${esc(p.email || "—")}`,
    `🔗 Trade link: ${/^https:\/\/steamcommunity\.com\//i.test(tl) ? `<a href="${esc(tl)}">abrir</a>` : esc(tl || "—")}`,
  ];
}

// p = mismos datos que emails.pedidoNuevo: { code, nombre, steamId, email, whatsapp, tradelink, items, total, creditos, bono, creadoEn, entrega }
function pedidoNuevo(tienda, p) {
  const m = marca(tienda), cd = !!p.entrega;
  const texto = [
    cd ? `🔒 <b>Pedido nuevo en cooldown</b> · ${esc(m.nombre)}` : `🛒 <b>¡Pedido nuevo!</b> · ${esc(m.nombre)}`,
    `Pedido <code>${esc(p.code)}</code> · ${esc(fecha(p.creadoEn || new Date()))}`,
    ...(cd ? ["", `⚠️ <b>No lo envíes aún.</b> Se entrega a partir del <b>${esc(fecha(p.entrega))}</b> (te llegará otro aviso).`] : []),
    "",
    ...lineasItems(p.items, true),
    "",
    `💰 Total: <b>${esc(soles(p.total))}</b>` + (p.bono > 0 ? ` (bono ${esc(soles(p.bono))} + saldo ${esc(soles(p.creditos))})` : ""),
    "",
    ...lineasCliente(p),
  ].join("\n");
  return { texto, foto: fotoDe(((p.items || [])[0] || {}).img) };
}

// p = mismos datos que emails.pedidoLiberado.
function pedidoLiberado(tienda, p) {
  const m = marca(tienda);
  const texto = [
    `✅ <b>¡Ya puedes entregar este pedido!</b> · ${esc(m.nombre)}`,
    `Pedido <code>${esc(p.code)}</code> · el cooldown terminó el ${esc(fecha(p.entrega || new Date()))}`,
    "",
    ...lineasItems(p.items, false),
    "",
    `💰 Total: <b>${esc(soles(p.total))}</b>`,
    "",
    ...lineasCliente(p),
  ].join("\n");
  return { texto, foto: fotoDe(((p.items || [])[0] || {}).img) };
}

async function llamar(token, metodo, cuerpo) {
  const r = await fetch("https://api.telegram.org/bot" + String(token).trim() + "/" + metodo, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(cuerpo),
    signal: AbortSignal.timeout(10000),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.ok) throw new Error("Telegram " + r.status + ": " + String(j.description || "").slice(0, 200));
  return j;
}

// Manda el aviso a cada chat de TELEGRAM_ADMIN. Con foto (si hay y el texto cabe como pie de foto); si la foto falla, solo texto.
async function avisar(token, { texto, foto }, chats) {
  chats = (chats || TELEGRAM_ADMIN).filter((c) => c && !/^__/.test(c));
  if (!token || !chats.length) throw new Error("Telegram sin configurar");
  await Promise.all(chats.map(async (chat) => {
    if (foto && texto.length <= 1024) {
      try { return await llamar(token, "sendPhoto", { chat_id: chat, photo: foto, caption: texto, parse_mode: "HTML" }); }
      catch (e) { console.error("telegram foto", e.message); }
    }
    return llamar(token, "sendMessage", { chat_id: chat, text: texto, parse_mode: "HTML", link_preview_options: { is_disabled: true } });
  }));
}

module.exports = { TELEGRAM_ADMIN, pedidoNuevo, pedidoLiberado, avisar };
