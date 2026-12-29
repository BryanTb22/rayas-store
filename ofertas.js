/* ===== 🔥 OFERTAS (solo Rayas, 28/12/2026) =====
   Bryan: "un apartado de items en oferta… donde el cliente pueda darle click a comprar… que al cliente solo le aparezca el de
   poner su link trade… solo su porcentaje… un buen precio como 75 %… los de movimiento normal y rápido, los lentos no".
   La lista la arma el panel LIS (lis-bot, src/ofertas-web.js) y llega por /ofertas.json (_worker.js): nombre, foto, precio,
   precio de Steam y %. Nada de la tienda de donde sale ni del costo.
   Comprar = functions/index.js → comprarOferta: cobra el saldo y el panel lo compra al instante a SU trade link. Si no se pudo,
   el saldo vuelve solo. app.js deja un hueco (#ofertasSlot) y llama a montar(vista); usa window.RY (sesión, token, perfil…). */
(function () {
  "use strict";
  if (!window.TIENDA || !window.TIENDA.esRayas) return;
  var URL_LISTA = "/ofertas.json";
  var URL_FN = "https://us-central1-litlejacob-store.cloudfunctions.net/comprarOferta";
  var RAR = { Arcana: "ARCANO", Immortal: "INMORTAL", Legendary: "LEGENDARIO", Mythical: "MÍTICO", Rare: "RARO", Uncommon: "POCO COMÚN", Common: "COMÚN" };
  var RAR_ES = { Arcana: "Arcano", Immortal: "Inmortal", Legendary: "Legendario", Mythical: "Mítico", Rare: "Raro", Uncommon: "Poco común", Common: "Común" };
  var COLOR = { ARCANO: "#ade55c", INMORTAL: "#e4ae39", LEGENDARIO: "#d32ce6", "MÍTICO": "#8847ff", RARO: "#4b69ff", "POCO COMÚN": "#5e98d9", "COMÚN": "#b0c3d9" };
  var CADA_MS = 60000;

  var raiz = null, lista = null, cargando = false, err = "", ts = 0, compraOn = true, reloj = 0, visto = false;
  // 🚦 (29/12/2026, Valentin: "cuando se apague el bot quiero que se apague también en la página, que avise el horario en que se active…
  // cada irregularidad de seguridad… que se oculte automáticamente el apartado de ofertas"). Lo manda el panel con la lista:
  // motivo "horario" (abre = cuándo se prende el bot) · "apagado" · "sin-conexion" (el panel no contesta) · "oculta" (🚨 alarma de seguridad:
  // el apartado desaparece para los clientes hasta que se reabra desde el panel).
  var tienda = { abierta: true, motivo: null, abre: null };
  var f = { q: "", orden: "dto" };
  var dlg = null, c = null; // c = compra abierta { it, link, fase: "form" | "comprando" | "fin", msg, tipo, falta }

  function RY() { return window.RY; }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (x) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[x]; }); }
  function sol(n) { return "S/ " + (Number(n) || 0).toFixed(2); }
  function sinTildes(s) { return String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, ""); }
  function tradeValido(u) { return /^https:\/\/steamcommunity\.com\/tradeoffer\/new\/\?partner=\d{1,10}&token=[\w-]{4,20}$/.test(String(u || "").trim()); }
  function dto(it) { return Math.max(0, 100 - Math.round(Number(it.pct) || 0)); }
  function foto(it, extra) {
    var src = String(it.f || "");
    return /^https:\/\//.test(src) ? '<img src="' + esc(src) + '" alt="' + esc(it.n) + '" referrerpolicy="no-referrer" decoding="async"' + (extra || '') + ' data-of-foto="0">' : '<span class="sinfoto">Sin foto</span>';
  }
  // Las fotos de Steam a veces dan 404 en un servidor y en otro no: se prueba el siguiente.
  var HOSTS = ["community.akamai.steamstatic.com", "community.fastly.steamstatic.com", "steamcommunity-a.akamaihd.net"];
  document.addEventListener("error", function (ev) {
    var im = ev.target; if (!im || im.tagName !== "IMG" || !im.hasAttribute("data-of-foto")) return;
    var n = Number(im.getAttribute("data-of-foto")) + 1;
    if (n >= HOSTS.length) { im.alt = ""; im.style.visibility = "hidden"; return; }   // ninguno la tiene: sin texto encima
    im.setAttribute("data-of-foto", String(n));
    im.src = im.src.replace(/^https:\/\/[^/]+/, "https://" + HOSTS[n]);
  }, true);

  /* ---------- lista ---------- */
  function cargar(callado) {
    if (cargando) return;
    cargando = true; if (!callado) err = "";
    fetch(URL_LISTA, { cache: "no-store" }).then(function (r) { return r.json().catch(function () { return {}; }); }).then(function (j) {
      cargando = false;
      if (!Array.isArray(j.items)) throw new Error("x");
      lista = j.items; ts = Number(j.ts) || Date.now(); compraOn = j.compra !== false; err = "";
      var antes = tienda.motivo;
      tienda = { abierta: j.abierta !== false, motivo: j.abierta === false ? String(j.motivo || "apagado") : null, abre: Number(j.abre) > 0 ? Number(j.abre) : null };
      if (!tienda.abierta) lista = [];
      if ((antes === "oculta") !== (tienda.motivo === "oculta") && RY() && RY().render) RY().render();   // aparece / desaparece del menú
      pintar();
    }).catch(function () { cargando = false; if (!lista) err = "No pudimos cargar las ofertas. Prueba en un momento."; pintar(); });
  }
  function filtradas() {
    var q = sinTildes(f.q).split(/\s+/).filter(Boolean);
    var l = (lista || []).filter(function (it) { var t = sinTildes(it.n + " " + (it.h || "") + " " + (RAR_ES[it.r] || "")); return q.every(function (w) { return t.indexOf(w) >= 0; }); });
    var por = { dto: function (a, b) { return dto(b) - dto(a) || b.p - a.p; }, barato: function (a, b) { return a.p - b.p; }, caro: function (a, b) { return b.p - a.p; } }[f.orden];
    return l.slice().sort(por);
  }
  function tarjeta(it, i) {
    var r = RAR[it.r] || "", col = COLOR[r] || "#ff2d8f";
    return '<article class="icard of-card" data-of="abrir" data-i="' + i + '" tabindex="0" role="button" aria-label="Comprar ' + esc(it.n) + ' a ' + sol(it.p) + '">' +
      '<div class="ithumb" style="--rar:' + col + '">' + foto(it, ' loading="lazy" width="256" height="170"') + '<span class="itag of-tag">-' + dto(it) + '%</span></div>' +
      '<div class="ibody"><h4 title="' + esc(it.n) + '">' + esc(it.n) + '</h4>' +
      '<small class="of-sub">' + esc([RAR_ES[it.r], it.h].filter(Boolean).join(" · ")) + '</small>' +
      '<div class="of-precios"><b>' + sol(it.p) + '</b><s title="Precio en el Mercado de Steam">Steam ' + sol(it.s) + '</s></div>' +
      '<span class="of-pct">' + Math.round(it.pct) + '% del precio de Steam</span>' +
      '<span class="btn btn-yellow btn-sm of-comprar" aria-hidden="true">Comprar</span></div></article>';
  }
  var vistos = [];
  function pintar() {
    if (!raiz) return;
    var R = RY(), adm = R && R.admin();
    var cab = '<div class="sec-title"><div class="kicker">Precios de remate</div><h2><span class="t1">🔥 Items</span> <span>en oferta</span></h2><p class="of-inmediata">⚡ Entrega inmediata</p>' +
      '<p>Items de Dota 2 a <b>75 % o menos</b> de su precio en el Mercado de Steam. Pagas con tu saldo y te llega al instante como oferta de intercambio en Steam.</p><div class="orn">◆</div></div>';
    var pasos = '<ol class="of-pasos"><li><b>1</b>Elige y pega tu trade link</li><li><b>2</b>Pagas con tu saldo</li><li><b>3</b>Aceptas el intercambio en Steam</li></ol>';
    var cuerpo;
    if (err && !lista) cuerpo = '<div class="empty frame"><div class="in"><strong>No se pudo cargar</strong><span>' + esc(err) + '</span><button type="button" class="btn btn-ghost btn-sm" data-of="recargar">↻ Intentar de nuevo</button></div></div>';
    else if (lista && !tienda.abierta) cuerpo = cerradoHtml(adm);
    else if (!lista) cuerpo = '<div class="of-grid sk-grid" aria-busy="true" aria-label="Cargando ofertas">' + new Array(9).join('<article class="icard sk" aria-hidden="true"><div class="ithumb"></div><div class="ibody"><i class="sk-l w80"></i><i class="sk-l w50"></i><i class="sk-l w60 tall"></i></div></article>') + '</div>';
    else {
      vistos = filtradas();
      var barra = '<div class="of-barra"><input type="search" id="of-q" placeholder="Buscar item o héroe" autocomplete="off" value="' + esc(f.q) + '" aria-label="Buscar en las ofertas">' +
        '<select id="of-orden" aria-label="Ordenar"><option value="dto"' + (f.orden === "dto" ? " selected" : "") + '>Mayor descuento</option><option value="barato"' + (f.orden === "barato" ? " selected" : "") + '>Precio: menor a mayor</option><option value="caro"' + (f.orden === "caro" ? " selected" : "") + '>Precio: mayor a menor</option></select>' +
        '<span class="of-n" role="status">' + vistos.length + (vistos.length === 1 ? ' oferta' : ' ofertas') + '</span></div>';
      cuerpo = barra + (!compraOn ? '<p class="of-aviso">La compra con saldo está en pausa por unos minutos. Puedes ver las ofertas y pedirlas por WhatsApp.</p>' : '') +
        (adm ? '<p class="of-aviso">Vista de administrador: los clientes compran desde aquí con su saldo y el panel LIS lo compra solo a su trade link.</p>' : '') +
        (vistos.length ? '<div class="of-grid">' + vistos.map(tarjeta).join("") + '</div>'
          : '<div class="empty frame"><div class="in"><strong>' + (lista.length ? 'Ninguna oferta coincide' : 'Ahora mismo no hay ofertas') + '</strong><span>' + (lista.length ? 'Prueba con otra búsqueda.' : 'Las ofertas cambian a cada rato: vuelve en unos minutos.') + '</span></div></div>');
    }
    var foco = document.activeElement && document.activeElement.id === "of-q" ? document.activeElement.selectionStart : null;
    raiz.innerHTML = cab + pasos + cuerpo;
    if (foco !== null) { var q = document.getElementById("of-q"); if (q) { q.focus(); try { q.setSelectionRange(foco, foco); } catch (x) { /* nada */ } } }
  }

  /* "hoy a las 9:00 a. m." · "mañana a las…" · "el lunes a las…" (hora de Perú) */
  function textoAbre(t) {
    var zona = "America/Lima", dia = function (x) { return new Date(x).toLocaleDateString("en-CA", { timeZone: zona }); };
    var hora = new Date(t).toLocaleTimeString("es-PE", { timeZone: zona, hour: "numeric", minute: "2-digit" });
    var ahora = Date.now();
    if (dia(t) === dia(ahora)) return "hoy a las " + hora;
    if (dia(t) === dia(ahora + 86400000)) return "mañana a las " + hora;
    return "el " + new Date(t).toLocaleDateString("es-PE", { timeZone: zona, weekday: "long" }) + " a las " + hora;
  }
  function cerradoHtml(adm) {
    if (tienda.motivo === "oculta") return adm
      ? '<div class="of-cerrado alarma frame"><div class="in"><span class="of-cerrado-ico" aria-hidden="true">🚨</span><strong>Oculta por seguridad</strong><span>El panel detectó algo raro y ocultó Ofertas a los clientes (no la ven en el menú). Revisa el aviso de Telegram y reábrela en el panel LIS: 🌐 Web Rayas → Reabrir.</span></div></div>'
      : '<div class="of-cerrado frame"><div class="in"><span class="of-cerrado-ico" aria-hidden="true">⏸️</span><strong>Ofertas no está disponible por ahora</strong><span>Vuelve más tarde.</span></div></div>';
    var cuando = tienda.abre ? textoAbre(tienda.abre) : "";
    var horario = tienda.motivo === "horario";
    return '<div class="of-cerrado frame"><div class="in"><span class="of-cerrado-ico" aria-hidden="true">' + (horario ? '🌙' : '⏸️') + '</span>' +
      '<strong>' + (horario ? 'Ofertas cerradas por ahora' : 'Ofertas en pausa') + '</strong>' +
      (cuando ? '<span>Abrimos <b>' + esc(cuando) + '</b> (hora de Perú).</span>' : '<span>Vuelve en unos minutos: se reactivan solas.</span>') +
      '<span class="of-cerrado-sub">Cuando abramos, los items en oferta vuelven con entrega inmediata a tu Steam.</span>' +
      (adm ? '<span class="of-cerrado-sub">Vista de administrador: se cierra sola cuando el bot del panel está apagado.</span>' : '') + '</div></div>';
  }

  /* ---------- comprar ---------- */
  function abrir(it) {
    var R = RY(), p = R && R.perfil();
    c = { it: it, link: p && p.tradelink ? String(p.tradelink) : "", fase: "form", msg: "", tipo: "" };
    if (!dlg) {
      dlg = document.createElement("dialog"); dlg.className = "of-dlg"; dlg.setAttribute("aria-labelledby", "of-dlg-t");
      dlg.addEventListener("click", clic);
      dlg.addEventListener("cancel", function (ev) { if (c && c.fase === "comprando") ev.preventDefault(); });
      dlg.addEventListener("close", function () { if (c && c.fase === "fin") cargar(true); c = null; });
      dlg.addEventListener("input", function (ev) { if (ev.target.id === "of-link" && c) { c.link = ev.target.value; var b = dlg.querySelector("[data-of=pagar]"); if (b) b.disabled = !tradeValido(c.link); } });
      document.body.appendChild(dlg);
    }
    pintarDlg();
    if (!dlg.open) dlg.showModal();
  }
  function pintarDlg() {
    if (!dlg || !c) return;
    var R = RY(), p = R && R.perfil(), adm = R && R.admin(), it = c.it, h;
    var cab = '<div class="of-dlg-cab"><div class="of-dlg-foto">' + foto(it, ' width="192" height="128"') + '</div><div><h3 id="of-dlg-t">' + esc(it.n) + '</h3>' +
      '<small>' + esc([RAR_ES[it.r], it.h].filter(Boolean).join(" · ")) + '</small>' +
      '<div class="of-precios grande"><b>' + sol(it.p) + '</b><s>Steam ' + sol(it.s) + '</s></div><span class="of-pct">' + dto(it) + '% más barato que en Steam</span></div></div>';
    var cerrar = '<button type="button" class="of-x" data-of="cerrar" aria-label="Cerrar"' + (c.fase === "comprando" ? ' disabled' : '') + '>✕</button>';
    if (c.fase === "comprando") {
      h = '<div class="of-estado" role="status"><span class="of-spin" aria-hidden="true"></span><b>Comprando tu item…</b><span>Puede tardar hasta un minuto. No cierres esta ventana.</span></div>';
    } else if (c.fase === "fin") {
      h = '<div class="of-fin ' + esc(c.tipo) + '" role="' + (c.tipo === "ok" ? "status" : "alert") + '"><b>' + (c.tipo === "ok" ? "✅ ¡Comprado!" : c.tipo === "devuelto" ? "↩️ No se pudo comprar" : "⏳ En revisión") + '</b><span>' + esc(c.msg) + '</span></div>' +
        '<div class="of-btns">' + (c.tipo === "ok" ? '<a class="btn btn-yellow" href="https://steamcommunity.com/my/tradeoffers/" target="_blank" rel="noopener">Ver mis ofertas en Steam</a>' : '') +
        '<button type="button" class="btn btn-ghost" data-of="cerrar">Cerrar</button></div>';
    } else if (adm) {
      h = '<p class="hint">Como administrador no compras desde aquí. Así lo ve el cliente.</p>';
    } else if (!p) {
      h = '<p class="of-txt">Entra a tu cuenta para comprar con tu saldo.</p><div class="of-btns"><button type="button" class="btn btn-yellow" data-a="entrar" data-of="soltar">Entrar</button><button type="button" class="btn btn-ghost" data-a="registro" data-of="soltar">Crear cuenta</button></div>';
    } else if (!compraOn) {
      h = '<p class="of-txt">La compra con saldo está en pausa por unos minutos. Vuelve a intentarlo en un rato.</p>';
    } else {
      var ok = tradeValido(c.link);
      h = '<div class="field"><label for="of-link">Tu trade link de Steam</label><input id="of-link" type="url" inputmode="url" autocomplete="off" placeholder="https://steamcommunity.com/tradeoffer/new/?partner=…&token=…" value="' + esc(c.link) + '">' +
        '<small class="hint"><a href="https://steamcommunity.com/my/tradeoffers/privacy#trade_offer_access_url" target="_blank" rel="noopener">¿Dónde encuentro mi trade link?</a> · El item llega a esta cuenta de Steam.</small></div>' +
        '<p class="of-saldo">Tu saldo: <b>' + sol(p.creditos) + '</b></p>' +
        (c.msg ? '<p class="of-err" role="alert">' + esc(c.msg) + '</p>' : '') +
        '<div class="of-btns"><button type="button" class="btn btn-yellow" data-of="pagar"' + (ok ? '' : ' disabled') + '>Comprar por ' + sol(it.p) + '</button>' +
        (c.falta ? '<button type="button" class="btn btn-fuchsia" data-a="recargar" data-of="soltar">💳 Recargar saldo</button>' : '') + '</div>' +
        '<p class="hint of-nota">Se descuenta de tu saldo (primero tu bono, si tienes). Si justo se agota o cambia de precio, te devolvemos todo al instante. Luego acepta la oferta de intercambio en Steam: si vence sin aceptarla, te devolvemos el saldo solo; si la rechazas, podría no devolverse.</p>';
    }
    dlg.innerHTML = cerrar + cab + h;
  }
  function pagar() {
    var R = RY(); if (!c || c.fase !== "form" || !R) return;
    if (!tradeValido(c.link)) { c.msg = "Pega tu trade link completo de Steam."; pintarDlg(); return; }
    var it = c.it;
    c.fase = "comprando"; c.msg = ""; c.falta = 0; pintarDlg();
    R.token().then(function (tk) {
      return fetch(URL_FN, { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + tk }, body: JSON.stringify({ nombre: it.n, precio: it.p, tradelink: String(c.link).trim() }) });
    }).then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { r: r, j: j }; }); }).then(function (x) {
      if (!c) return;
      var j = x.j;
      if (x.r.ok && j.estado) {
        c.fase = "fin"; c.tipo = j.estado === "enviado" ? "ok" : j.estado === "devuelto" ? "devuelto" : "revisar"; c.msg = j.mensaje || "";
        if (R.recargarPerfil) R.recargarPerfil();   // saldo y movimientos al día
        if (j.estado === "devuelto") lista = (lista || []).filter(function (o) { return o.n !== it.n; });
      } else {
        c.fase = "form"; c.msg = j.error || "No se pudo completar la compra. No se descontó saldo; intenta de nuevo.";
        if (x.r.status === 402) c.falta = Number(j.falta) || 1;
        if (x.r.status === 409 && j.precio) { it.p = j.precio; it.pct = it.s ? Math.round(j.precio / it.s * 100) : it.pct; }
        if (x.r.status === 409 && j.agotado) lista = (lista || []).filter(function (o) { return o.n !== it.n; });
      }
      pintarDlg(); pintar();
    }).catch(function () {
      if (!c) return;
      // No sabemos si llegó al servidor: no se dice "no se descontó". Se manda a revisar el saldo.
      c.fase = "fin"; c.tipo = "revisar"; c.msg = "Se cortó la conexión. Revisa tu saldo y tus transacciones en unos minutos; si se descontó y no te llegó, escríbenos por WhatsApp.";
      if (R.recargarPerfil) R.recargarPerfil();
      pintarDlg();
    });
  }
  function clic(ev) {
    var b = ev.target.closest && ev.target.closest("[data-of]");
    if (!b) { if (ev.target === dlg && c && c.fase !== "comprando") dlg.close(); return; }   // tocar fuera de la caja
    var a = b.getAttribute("data-of");
    if (a === "cerrar" && c && c.fase !== "comprando") dlg.close();
    else if (a === "pagar") pagar();
    else if (a === "soltar") dlg.close();   // Entrar / Crear cuenta / Recargar: los abre app.js (data-a)
  }

  /* ---------- conexión con app.js ---------- */
  function clicLista(ev) {
    var b = ev.target.closest && ev.target.closest("[data-of]"); if (!b) return;
    var a = b.getAttribute("data-of");
    if (a === "abrir") { var it = vistos[Number(b.getAttribute("data-i"))]; if (it) abrir(it); }
    else if (a === "recargar") { err = ""; cargar(); pintar(); }
  }
  cargar(true);
  window.ofertasWeb = {
    // Mostrar u ocultar a los clientes: interruptor "🔥 Ofertas" en Panel admin → Configuración (app.js → ofertasVisible, 29/12/2026).
    // 🚨 Con la alarma de seguridad del panel desaparece sola para los clientes (el admin la sigue viendo, con el aviso).
    visible: function () { return tienda.motivo !== "oculta"; },
    montar: function (vista) {
      clearInterval(reloj);
      var hueco = vista === "ofertas" && document.getElementById("ofertasSlot"); if (!hueco) return;
      if (!raiz) {
        raiz = document.createElement("div"); raiz.className = "of";
        raiz.addEventListener("click", clicLista);
        raiz.addEventListener("keydown", function (ev) { if ((ev.key === "Enter" || ev.key === " ") && ev.target.getAttribute("data-of") === "abrir") { ev.preventDefault(); clicLista(ev); } });
        raiz.addEventListener("input", function (ev) { if (ev.target.id === "of-q") { f.q = ev.target.value; pintar(); } });
        raiz.addEventListener("change", function (ev) { if (ev.target.id === "of-orden") { f.orden = ev.target.value; pintar(); } });
      }
      hueco.appendChild(raiz);
      if (!visto || Date.now() - ts > CADA_MS) cargar(!!lista);
      visto = true;
      reloj = setInterval(function () { if (document.visibilityState === "visible" && !(c && c.fase === "comprando")) cargar(true); }, CADA_MS);
      pintar();
    }
  };
})();
