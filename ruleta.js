/* ===== 🎡 RULETA DE REGALOS (solo Rayas, 01/01/2027) =====
   S/ 200 en 11 items de 🔥 Ofertas para los clientes que recargaron. El sorteo lo hace el servidor (functions/ruleta.js) cuando el
   admin toca "Sortear": aquí la ruleta solo muestra lo que ya le tocó a cada uno, cuando entra a la página con su cuenta.
   Canjear = el panel compra el item y lo manda a su trade link (como 🔥 Ofertas, sin cobrar saldo). Después puede compartirlo al grupo.
   Panel admin → 🎡 Ruleta de regalos: participantes (con lo que recargó cada uno), los 11 premios, Sortear y cómo va cada entrega. */
(function () {
  "use strict";
  if (!window.TIENDA || !window.TIENDA.esRayas) return;
  var URL_FN = "https://us-central1-litlejacob-store.cloudfunctions.net/ruleta";
  var QUIETO = !!(window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches);
  var NO_GANO = "rayas_ruleta_sin_premio";
  var app = null, quien = null, info = null, raiz = null, boton = null;
  var v = { fase: "", girando: false, ocupado: false, msg: "", msgTipo: "", trade: "", opciones: null, elegido: "", demo: false };

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function sol(n) { return "S/ " + (Math.round((Number(n) || 0) * 100) / 100).toFixed(2).replace(/\.00$/, ""); }
  function foto(f, cls) { return /^https:\/\//.test(f || "") ? '<img class="' + (cls || "") + '" src="' + esc(String(f).replace(/\/\d+fx\d+f?$/, "")) + '" alt="" decoding="async">' : ''; }

  function pedir(body) {
    var cab = { "Content-Type": "application/json" };
    return (app.sesion() ? app.token() : Promise.resolve("")).then(function (tk) {
      if (tk) cab.Authorization = "Bearer " + tk;
      return fetch(URL_FN, { method: "POST", headers: cab, body: JSON.stringify(body) });
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok || j.error) throw new Error(j.error || "No se pudo completar. Intenta de nuevo."); return j; });
    });
  }

  /* ---------- ¿tiene regalo? (cada vez que cambia la sesión) ---------- */
  function revisarSesion() {
    if (!app) return;
    var id = app.admin() ? "admin" : (app.sesion() || "");
    if (id === quien) return;
    quien = id; info = null; pintarBoton();
    if (!id || id === "admin") return;
    pedir({ accion: "info" }).then(function (j) {
      if (quien !== id) return;
      info = j; pintarBoton();
      if (!j.activa) return;
      if (j.tiene && !j.premio.visto) abrir("girar");
      else if (!j.tiene && j.participa) { try { if (!localStorage.getItem(NO_GANO + id)) { localStorage.setItem(NO_GANO + id, "1"); abrir("sinPremio"); } } catch (e) { /* nada */ } }
    }).catch(function () { /* sin conexión: se vuelve a intentar al cambiar de sesión */ });
  }
  function pintarBoton() {
    var ver = !!(info && info.activa && info.tiene && !raiz);
    if (!ver) { if (boton) { boton.remove(); boton = null; } return; }
    if (!boton) {
      boton = document.createElement("button"); boton.type = "button"; boton.className = "rl-flota";
      boton.addEventListener("click", function () { abrir(info.premio.visto ? "premio" : "girar"); });
      document.body.appendChild(boton);
    }
    var e = info.premio.estado;
    boton.innerHTML = '<span aria-hidden="true">🎁</span> ' + (e === "ganado" ? 'Canjear mi regalo' : e === "enviado" || e === "canjeando" ? 'Mi regalo: enviado' : 'Mi regalo');
  }

  /* ---------- la ruleta ---------- */
  // Un premio por participante (pueden ser pocos): la rueda repite las casillas hasta tener 8 o más, para que se vea como ruleta.
  function casillas(r) { var l = []; if (!r.length) return l; while (l.length < 8) l = l.concat(r); return l; }
  var COL = ["#ff8a2a", "#3a9be6", "#e0621a", "#2677c2", "#34415f", "#c2410c"], CLARO = { "#ffcf4a": 1, "#ff8a2a": 1 };
  function colorDe(x, k) { return x.id === "p1" ? "#ffcf4a" : COL[k % COL.length]; }
  function solCorto(n) { n = Math.round(Number(n) * 100) / 100; return "S/ " + (n % 1 ? n.toFixed(2) : n); }
  function ruedaSvg(r) {
    var l = casillas(r), n = l.length || 1, paso = 360 / n, R = 150, h = "";
    function pt(a, rad) { a = (a - 90) * Math.PI / 180; return (rad * Math.cos(a)).toFixed(2) + " " + (rad * Math.sin(a)).toFixed(2); }
    l.forEach(function (x, k) {
      var c = colorDe(x, k), a0 = k * paso - paso / 2, a1 = a0 + paso;
      h += '<path d="M0 0 L' + pt(a0, R) + ' A' + R + ' ' + R + ' 0 0 1 ' + pt(a1, R) + ' Z" fill="' + c + '" stroke="#0b0f1a" stroke-width="2"/>';
      h += '<g transform="rotate(' + (k * paso) + ')">' +
        (/^https:\/\//.test(x.f || "") ? '<image href="' + esc(x.f) + '" x="-24" y="-130" width="48" height="32" preserveAspectRatio="xMidYMid slice"/>' : '') +
        '<text x="0" y="-76" text-anchor="middle" class="rl-txt' + (CLARO[c] ? ' osc' : '') + '">' + solCorto(x.v) + '</text></g>';
    });
    return '<svg class="rl-svg" viewBox="-160 -160 320 320" aria-hidden="true" focusable="false"><circle r="158" fill="#0b0f1a"/><circle r="154" fill="none" stroke="#ffcf4a" stroke-width="3"/>' +
      '<g class="rl-giro">' + h + '</g><circle r="30" fill="#0b0f1a" stroke="#ffcf4a" stroke-width="3"/><text y="7" text-anchor="middle" class="rl-centro">🐯</text></svg>';
  }
  function girar() {
    if (v.girando) return;
    var r = casillas(info.rueda), n = r.length, paso = 360 / n, suyas = [];
    r.forEach(function (x, k) { if (x.id === info.premio.id) suyas.push(k); });
    var t = suyas.length ? suyas[Math.floor(Math.random() * suyas.length)] : 0;
    var g = raiz.querySelector(".rl-giro"), jit = (Math.random() - 0.5) * paso * 0.6, fin = 360 * 7 - t * paso + jit;
    v.girando = true;
    var b = raiz.querySelector("[data-rl=girar]"); if (b) { b.disabled = true; b.textContent = "Girando…"; }
    function listo() { if (v.fase !== "girar") return; v.girando = false; v.fase = "premio"; pintar(".rl-gano h2"); marcarVisto(); }
    if (QUIETO) { g.style.transform = "rotate(" + fin + "deg)"; setTimeout(listo, 400); return; }
    g.getBoundingClientRect();
    g.style.transition = "transform 6s cubic-bezier(.12,.8,.14,1)";
    g.style.transform = "rotate(" + fin + "deg)";
    g.addEventListener("transitionend", function () { setTimeout(listo, 450); }, { once: true });
    setTimeout(listo, 8000);   // por si el navegador no avisa
  }
  function marcarVisto() {
    if (v.demo || info.premio.visto) return;
    info.premio.visto = true;
    pedir({ accion: "visto" }).catch(function () { /* se vuelve a mostrar la próxima vez: no pasa nada */ });
  }

  /* ---------- ventana ---------- */
  function abrir(fase) {
    if (!raiz) {
      raiz = document.createElement("div"); raiz.className = "rl-fondo";
      raiz.setAttribute("role", "dialog"); raiz.setAttribute("aria-modal", "true"); raiz.setAttribute("aria-labelledby", "rl-t");
      raiz.addEventListener("click", clic); raiz.addEventListener("input", function (ev) { if (ev.target.id === "rl-trade") v.trade = ev.target.value; });
      document.body.appendChild(raiz); document.documentElement.classList.add("rl-abierta");
    }
    v.fase = fase; v.msg = ""; v.opciones = null; v.elegido = "";
    if (!v.trade) { var p = app.perfil(); v.trade = (p && p.tradelink) || ""; }
    pintarBoton(); pintar(fase === "girar" ? "[data-rl=girar]" : ".rl-caja h2");
  }
  function cerrar() {
    if (v.girando) return;
    if (raiz) { raiz.remove(); raiz = null; document.documentElement.classList.remove("rl-abierta"); }
    if (v.demo) { v.demo = false; info = null; quien = null; revisarSesion(); }
    pintarBoton();
  }
  function estadoHtml(p) {
    var e = p.estado;
    if (e === "enviado" || e === "canjeando") return '<p class="rl-ok">' + (e === "canjeando" ? '⏳ Estamos enviando tu item…' : '✅ ¡Te lo enviamos! Acepta la <b>oferta de intercambio</b> en Steam en los próximos minutos. No la rechaces.') + '</p>';
    if (e === "entregado") return '<p class="rl-ok">🎉 Ya lo recibiste en tu Steam. ¡Que lo disfrutes!</p>';
    if (e === "revisar") { var w = app.waLink("Hola 👋 Mi regalo de la ruleta quedó en revisión (" + (p.item ? p.item.n : "") + "). ¿Me ayudan?"); return '<p class="rl-aviso">' + esc(p.motivo || "Tu regalo quedó en revisión: lo vemos a mano y te escribimos por WhatsApp.") + '</p>' + (w ? '<a class="btn btn-ghost btn-sm" href="' + esc(w) + '" target="_blank" rel="noopener">💬 Escribir por WhatsApp</a>' : ''); }
    // ganado: a canjear
    var op = v.opciones ? '<div class="rl-ops"><p>' + esc(v.msgOps || "Elige otro item del mismo valor:") + '</p>' + (v.opciones.length ? v.opciones.map(function (x) {
      return '<button type="button" class="rl-op' + (v.elegido === x.n ? ' on' : '') + '" data-rl="elegir" data-n="' + esc(x.n) + '" aria-pressed="' + (v.elegido === x.n) + '">' + foto(x.f) + '<b>' + esc(x.n) + '</b></button>';
    }).join("") : '<p class="rl-aviso">Ahora no hay items de ese valor. Vuelve en un rato: tu regalo sigue guardado.</p>') + '</div>' : '';
    return (p.motivo && !v.msg ? '<p class="rl-aviso">' + esc(p.motivo) + '</p>' : '') + op +
      '<div class="rl-canje"><label for="rl-trade">Tu trade link de Steam</label><input id="rl-trade" inputmode="url" autocomplete="off" placeholder="https://steamcommunity.com/tradeoffer/new/?partner=…&token=…" value="' + esc(v.trade) + '">' +
      '<a class="rl-ayuda" href="https://steamcommunity.com/my/tradeoffers/privacy#trade_offer_access_url" target="_blank" rel="noopener">¿Dónde encuentro mi trade link?</a>' +
      '<button type="button" class="btn btn-yellow" data-rl="canjear"' + (v.ocupado || (v.opciones && !v.elegido) ? ' disabled' : '') + '>' + (v.ocupado ? 'Enviando tu item…' : v.opciones ? 'Canjear el elegido' : '🎁 Canjear ahora') + '</button></div>';
  }
  function pintar(foco) {
    if (!raiz) return;
    var h = '<div class="rl-caja"><button type="button" class="rl-x" data-rl="cerrar" aria-label="Cerrar"' + (v.girando ? ' disabled' : '') + '>✕</button>';
    if (v.fase === "sinPremio") {
      h += '<h2 id="rl-t">🎡 Ruleta de regalos</h2><p>Gracias por recargar en Rayas Store. Esta vez los 11 premios ya tienen dueño, pero sigue atento: se vienen más sorteos y regalos.</p>' +
        '<div class="rl-btns"><a class="btn btn-yellow" href="#comprar" data-rl="cerrar">Ver items</a></div>';
    } else if (v.fase === "girar") {
      h += '<p class="rl-pre">🎁 Tienes un regalo</p><h2 id="rl-t">¡Gira la ruleta!</h2><p>Gracias por recargar en Rayas Store. Por tus recargas te toca un regalo: gira y descúbrelo.</p>' +
        '<div class="rl-rueda"><span class="rl-flecha" aria-hidden="true"></span>' + ruedaSvg(info.rueda) + '</div>' +
        '<div class="rl-btns"><button type="button" class="btn btn-yellow rl-girar" data-rl="girar">🎡 Girar la ruleta</button></div>';
    } else {
      var p = info.premio, it = p.item || {};
      h += '<div class="rl-gano' + (QUIETO ? '' : ' entra') + '"><p class="rl-pre">' + (p.id === "p1" ? '🏆 ¡Premio mayor!' : '🎉 ¡Ganaste!') + '</p><h2 id="rl-t" tabindex="-1">' + esc(it.n || "Tu regalo") + '</h2>' +
        '<div class="rl-foto">' + foto(it.f) + '</div><p class="rl-valor">Premio de <b>' + sol(p.valor) + '</b> · Ruleta de regalos de Rayas Store</p></div>' +
        estadoHtml(p) +
        (v.msg ? '<p class="' + (v.msgTipo === "ok" ? 'rl-ok' : 'rl-err') + '" role="' + (v.msgTipo === "ok" ? 'status' : 'alert') + '">' + esc(v.msg) + '</p>' : '') +
        '<div class="rl-btns"><button type="button" class="btn btn-ghost btn-sm" data-rl="compartir">📲 Compartir en el grupo</button><a class="btn btn-ghost btn-sm" href="' + esc(waTexto()) + '" target="_blank" rel="noopener">💬 Enviar por WhatsApp</a></div>';
    }
    if (v.demo) h += '<p class="rl-demo">Vista previa: así lo ve el cliente. Canjear no hace nada aquí.</p>';
    raiz.innerHTML = h + '</div>';
    if (foco) { var f = raiz.querySelector(foco); if (f) try { f.focus({ preventScroll: true }); } catch (e) { f.focus(); } }
  }

  /* ---------- canjear ---------- */
  function canjear() {
    if (v.demo) { v.msg = "En la vista previa no se envía nada."; v.msgTipo = "err"; pintar(); return; }
    v.ocupado = true; v.msg = ""; pintar();
    pedir({ accion: "canjear", tradelink: v.trade.trim(), alterno: v.opciones ? v.elegido : "" }).then(function (j) {
      v.ocupado = false;
      if (j.item) info.premio.item = j.item;
      if (j.estado) info.premio.estado = j.estado;
      if (j.cambiar) { v.opciones = j.opciones || []; v.elegido = ""; v.msgOps = j.mensaje || ""; v.msg = j.estado === "ganado" ? (j.mensaje || "") : ""; v.msgTipo = "err"; }
      else { v.opciones = null; v.msg = j.ok || j.estado === "revisar" ? "" : (j.mensaje || ""); v.msgTipo = "err"; info.premio.motivo = j.ok ? "" : (j.mensaje || ""); }   // enviado/revisar ya lo dice el estado
      pintarBoton(); pintar();
    }).catch(function (x) { v.ocupado = false; v.msg = app.errSimple(x && x.message); v.msgTipo = "err"; pintar(); });
  }

  /* ---------- compartir al grupo ---------- */
  function textoCompartir() {
    var p = info.premio, it = p.item || {};
    return "🎁 ¡Me gané " + (it.n || "un item de Dota 2") + " (premio de " + sol(p.valor) + ") en la Ruleta de regalos de Rayas Store! 🐯🎡\nRecarga en https://rayas.trade y participa en los próximos regalos.";
  }
  function waTexto() { return "https://wa.me/?text=" + encodeURIComponent(textoCompartir()); }
  function cargarImg(src, cors) {
    return new Promise(function (ok) {
      if (!src) return ok(null);
      var i = new Image(), t = setTimeout(function () { ok(null); }, 5000);
      if (cors) i.crossOrigin = "anonymous";
      i.onload = function () { clearTimeout(t); ok(i); }; i.onerror = function () { clearTimeout(t); ok(null); };
      i.src = src;
    });
  }
  // Tarjeta 1080×1080 con el premio para mandarla al grupo. Si la foto de Steam no deja dibujarse, sale sin foto.
  function tarjeta() {
    var p = info.premio, it = p.item || {}, S = 1080;
    return Promise.all([cargarImg("img/logo-v2.webp"), cargarImg(/^https:\/\//.test(it.f || "") ? String(it.f).replace(/\/\d+fx\d+f?$/, "") : "", true)]).then(function (im) {
      var c = document.createElement("canvas"); c.width = S; c.height = S;
      var g = c.getContext("2d"), fondo = g.createLinearGradient(0, 0, 0, S);
      fondo.addColorStop(0, "#0c1224"); fondo.addColorStop(1, "#2a1206"); g.fillStyle = fondo; g.fillRect(0, 0, S, S);
      var luz = g.createRadialGradient(S / 2, 520, 40, S / 2, 520, 520); luz.addColorStop(0, "rgba(255,180,60,.35)"); luz.addColorStop(1, "rgba(255,120,20,0)");
      g.fillStyle = luz; g.fillRect(0, 0, S, S);
      g.strokeStyle = "rgba(255,207,74,.75)"; g.lineWidth = 4; g.strokeRect(28, 28, S - 56, S - 56);
      if (im[0]) g.drawImage(im[0], S / 2 - 80, 60, 160, 160);
      g.textAlign = "center"; g.fillStyle = "#ffcf4a"; g.font = "900 70px Cinzel, Georgia, serif";
      g.fillText(p.id === "p1" ? "¡PREMIO MAYOR!" : "¡GANÉ EN LA RULETA!", S / 2, 300);
      if (im[1]) {
        var w = 600, hh = 400, x = (S - w) / 2, y = 340;
        g.fillStyle = "rgba(0,0,0,.35)"; g.fillRect(x - 10, y - 10, w + 20, hh + 20);
        g.drawImage(im[1], x, y, w, hh);
      }
      g.fillStyle = "#ffffff"; g.font = "700 46px Barlow, Arial, sans-serif";
      var nombre = String(it.n || "Item de Dota 2"), linea = "", ys = im[1] ? 820 : 520, palabras = nombre.split(" "), lineas = [];
      palabras.forEach(function (pl) { var t = linea ? linea + " " + pl : pl; if (g.measureText(t).width > 900 && linea) { lineas.push(linea); linea = pl; } else linea = t; });
      lineas.push(linea); lineas.slice(0, 2).forEach(function (l, k) { g.fillText(l, S / 2, ys + k * 54); });
      g.fillStyle = "#ffcf4a"; g.font = "700 40px Barlow, Arial, sans-serif"; g.fillText("Premio de " + sol(p.valor), S / 2, ys + 120);
      g.fillStyle = "#e9d6b4"; g.font = "600 34px Barlow, Arial, sans-serif"; g.fillText("RAYAS STORE · rayas.trade", S / 2, S - 70);
      return new Promise(function (ok) { try { c.toBlob(function (b) { ok(b); }, "image/png"); } catch (e) { ok(null); } });
    }).catch(function () { return null; });
  }
  function compartir() {
    var txt = textoCompartir();
    v.msg = "Preparando la imagen…"; v.msgTipo = "ok"; pintar();
    tarjeta().then(function (b) {
      var f = null;
      try { if (b) f = new File([b], "regalo-rayas.png", { type: "image/png" }); } catch (e) { f = null; }
      if (f && navigator.canShare && navigator.canShare({ files: [f] })) return navigator.share({ files: [f], text: txt }).then(function () { return "ok"; });
      if (b) {   // PC: se descarga la imagen y se abre WhatsApp con el texto (ahí la adjuntas)
        var a = document.createElement("a"); a.href = URL.createObjectURL(b); a.download = "regalo-rayas.png"; document.body.appendChild(a); a.click(); a.remove();
        setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
      }
      window.open(waTexto(), "_blank", "noopener");
      return b ? "bajada" : "ok";
    }).then(function (r) { v.msg = r === "bajada" ? "Se descargó la imagen de tu premio: adjúntala en el grupo de WhatsApp que se abrió." : ""; v.msgTipo = "ok"; pintar(); })
      .catch(function () { v.msg = ""; pintar(); });   // canceló el menú de compartir
  }

  function clic(ev) {
    if (ev.target === raiz) { cerrar(); return; }
    var b = ev.target.closest && ev.target.closest("[data-rl]"); if (!b || b.disabled) return;
    var a = b.getAttribute("data-rl");
    if (a === "cerrar") cerrar();
    else if (a === "girar") girar();
    else if (a === "canjear") canjear();
    else if (a === "elegir") { v.elegido = b.getAttribute("data-n"); pintar("[data-rl=canjear]"); }
    else if (a === "compartir") compartir();
  }
  document.addEventListener("keydown", function (ev) { if (ev.key === "Escape" && raiz) cerrar(); });

  /* ---------- pestaña del panel admin ---------- */
  var A = { d: null, part: [], premios: [], activa: false, msg: "", ok: false, cargando: false, guardando: false, buscar: "", seguro: "", cambios: false, ejemplo: 5 };
  function admPedir(body) {
    A.cargando = true; A.msg = ""; app.render();
    return pedir(body).then(function (j) { A.cargando = false; recibir(j); if (j.sorteados != null) { A.ok = true; A.msg = "¡Sorteo hecho! " + j.sorteados + " clientes ganaron un regalo. Prende la ruleta para que la vean."; } app.render(); return j; })
      .catch(function (x) { A.cargando = false; A.ok = false; A.msg = /Failed to fetch|NetworkError/i.test(String(x && x.message)) ? "El servicio de la ruleta todavía no está desplegado o no hay internet." : app.errSimple(x && x.message); app.render(); });
  }
  function recibir(j) {
    A.d = j; A.activa = !!j.config.activa; A.cambios = false;
    A.part = (j.config.participantes || []).map(function (x) { return { uid: x.uid, nombre: x.nombre, monto: String(x.monto) }; });
    A.premios = (j.config.premios || []).map(function (p) { return { valor: Number(p.valor) || 0, item: p.item || null }; });
    if (!A.part.length && A.premios.length) A.ejemplo = Math.min(20, A.premios.length);   // guardó regalos sin participantes: es su ejemplo
    if (A.premios.length !== cuantos()) sincronizar();   // guardado con otra cantidad (o de la versión de 11 premios): uno por participante
  }
  // Cuántos regalos: uno por participante; sin participantes todavía, los del ejemplo (para ir eligiendo los items desde ya).
  function cuantos() { return A.part.length || A.ejemplo; }
  // Lo que no es un item para usar en el juego no se regala (ej. "Frostivus Treasure Redemption Token").
  var NO_REGALO = /\b(token|ticket|redemption|battle ?pass|pass|bundle)\b/i;
  function sorteada() { return !!(A.d && A.d.config.sorteo); }
  function usuario(uid) { return (A.d.usuarios || []).filter(function (u) { return u.uid === uid; })[0]; }
  function nivelTxt(k) {
    if (k) return "Premio " + (k + 1) + (A.part.length > 1 && !sorteada() ? " · se sortea" : "");
    var l = A.part.filter(function (x) { return Number(x.monto) > 0; }).sort(function (a, b) { return Number(b.monto) - Number(a.monto); });
    return "Premio mayor · " + (l.length ? "para " + l[0].nombre + " (el que más recargó)" : "para el que más recargó");
  }
  function candidatos(val) { return (A.d.ofertas || []).filter(function (x) { return x.p <= val + 1e-9 && x.p >= val * 0.5 && !NO_REGALO.test(x.n); }).sort(function (a, b) { return b.p - a.p; }); }
  /* Montos sugeridos (igual que repartir() de functions/ruleta.js): todos ganan, el primero un poco más, la suma hasta S/ 200. */
  function repartir(n) {
    var R = A.d.reglas || { presupuesto: 200, min: 1, max: 60 }, w = [], suma = 0, k, paso;
    if (!n) return [];
    for (k = 0; k < n; k++) { w.push(k === 0 ? 1.5 : n === 2 ? 1 : 1.2 - 0.4 * (k - 1) / (n - 2)); suma += w[k]; }
    paso = R.presupuesto / n >= 5 ? 1 : 0.1;
    var v = w.map(function (x) { return Math.min(R.max, Math.max(R.min, Math.round(Math.floor(R.presupuesto * x / suma / paso + 1e-9) * paso * 100) / 100)); });
    var techo = Math.max(R.min, Math.round(Math.floor(v[0] * 0.85 / paso + 1e-9) * paso * 100) / 100);   // el top siempre gana más
    return v.map(function (x, k) { return k ? Math.min(x, techo) : x; });
  }
  // Un premio por participante: al agregar o quitar gente se recalculan los montos (los items que sigan cabiendo se quedan).
  function sincronizar() {
    if (sorteada()) return;
    var viejos = A.premios;
    A.premios = repartir(cuantos()).map(function (val, k) { var it = viejos[k] && viejos[k].item; return { valor: val, item: it && it.p <= val + 1e-9 && !NO_REGALO.test(it.n) ? it : null }; });
    elegirItems(A.premios);   // los que quedaron sin item se llenan solos (los que ya elegiste no se tocan)
  }
  function totalValor() { return Math.round(A.premios.reduce(function (s, p) { return s + (Number(p.valor) || 0); }, 0) * 100) / 100; }
  // Para cada regalo sin item, el más caro que entra en su monto (sin repetir si se puede). todos = también cambia los ya elegidos.
  function elegirItems(l, todos) {
    var usados = {};
    if (!todos) l.forEach(function (p) { if (p.item) usados[p.item.n] = true; });
    l.forEach(function (p) {
      if (p.item && !todos) return;
      var c = candidatos(p.valor), x = c.filter(function (i) { return !usados[i.n]; })[0] || c[0];
      p.item = x || null; if (x) usados[x.n] = true;
    });
    return l;
  }
  function autoElegir() { elegirItems(A.premios, true); A.cambios = true; }
  // 🔀 el siguiente item que entra en ese monto (sin repetir uno de otro regalo si hay más)
  function otroItem(k) {
    var p = A.premios[k], c = candidatos(p.valor), otros = {};
    A.premios.forEach(function (q, i) { if (i !== k && q.item) otros[q.item.n] = true; });
    var actual = p.item ? p.item.n : "", libres = c.filter(function (x) { return !otros[x.n] || x.n === actual; });
    var l = libres.filter(function (x) { return x.n !== actual; }).length ? libres : c, i = actual ? l.map(function (x) { return x.n; }).indexOf(actual) : -1;   // si los libres se acabaron, se puede repetir uno de otro regalo
    if (l.length) { p.item = l[(i + 1) % l.length]; A.cambios = true; }
  }
  function costo() { return A.premios.reduce(function (s, p) { return s + (p.item ? p.item.p : 0); }, 0); }
  function topTxt() {
    var l = A.part.filter(function (x) { return Number(x.monto) > 0; }).sort(function (a, b) { return Number(b.monto) - Number(a.monto); });
    return l.length ? 'El premio mayor se lo lleva <b>' + esc(l[0].nombre) + '</b> (recargó ' + sol(l[0].monto) + ').' + (l.length > 1 && Number(l[1].monto) === Number(l[0].monto) ? ' <span class="rla-mal">Ojo: empata con ' + esc(l[1].nombre) + '; gana el que está primero en la lista.</span>' : '') : 'Agrega participantes.';
  }
  function partHtml() {
    var lock = sorteada(), ya = {}; A.part.forEach(function (x) { ya[x.uid] = true; });
    var filas = A.part.map(function (x, k) {
      return '<div class="rla-fila"><span class="rla-nom">' + esc(x.nombre) + '</span><label class="rla-monto">S/ <input type="number" min="0" step="0.01" inputmode="decimal" data-rla-monto="' + k + '" value="' + esc(x.monto) + '"' + (lock ? ' disabled' : '') + ' aria-label="Cuánto recargó ' + esc(x.nombre) + '"></label>' +
        (lock ? '' : '<button type="button" class="btn btn-ghost btn-sm" data-rla="quitar" data-k="' + k + '" aria-label="Quitar a ' + esc(x.nombre) + '">✕</button>') + '</div>';
    }).join("");
    var rec = (A.d.recargas || []).filter(function (r) { return !ya[r.uid]; });
    var f = A.buscar.trim().toLowerCase(), res = f.length >= 2 ? (A.d.usuarios || []).filter(function (u) { return !ya[u.uid] && (u.nombre + " " + u.email + " " + u.whatsapp).toLowerCase().indexOf(f) >= 0; }).slice(0, 8) : [];
    return '<div class="grp"><h3>1. Participantes (' + A.part.length + ')</h3><p class="hint">Solo los que recargaron: todos ganan un regalo. Escribe cuánto recargó cada uno en total (según tus Yapes y WhatsApp): quien recargó más tiene más chance de los mejores regalos.</p>' +
      '<p class="hint">' + topTxt() + '</p>' +
      (filas ? '<div class="rla-lista">' + filas + '</div>' : '<p class="hint">Todavía no hay participantes.</p>') +
      (lock ? '' : '<div class="field"><label for="rla-buscar">➕ Agregar cliente (nombre, correo o WhatsApp)</label><input id="rla-buscar" data-rla-buscar autocomplete="off" value="' + esc(A.buscar) + '"></div>' +
        (res.length ? '<div class="rla-lista">' + res.map(function (u) { return '<div class="rla-fila"><span class="rla-nom">' + esc(u.nombre || "Sin nombre") + '<small>' + esc(u.email) + '</small></span><button type="button" class="btn btn-ghost btn-sm" data-rla="agregar" data-uid="' + esc(u.uid) + '">➕ Agregar</button></div>'; }).join("") + '</div>' : f.length >= 2 ? '<p class="hint">No encontré clientes con eso.</p>' : '') +
        (rec.length ? '<h4 class="rla-sub">💳 Recargas guardadas en la web (tarjeta y Yape automático)</h4><div class="rla-lista">' + rec.map(function (r) { return '<div class="rla-fila"><span class="rla-nom">' + esc(r.nombre) + '<small>' + r.veces + ' recarga' + (r.veces === 1 ? '' : 's') + ' · ' + sol(r.monto) + '</small></span><button type="button" class="btn btn-ghost btn-sm" data-rla="agregar" data-uid="' + esc(r.uid) + '" data-m="' + r.monto + '">➕ Agregar con ' + sol(r.monto) + '</button></div>'; }).join("") + '</div><p class="hint">Si además recargó por WhatsApp, súmalo en su monto.</p>' : '')) + '</div>';
  }
  function premiosHtml() {
    var lock = sorteada(), R = A.d.reglas || { presupuesto: 200, min: 1, max: 60 }, tv = totalValor();
    var hay = (A.d.ofertas || []).filter(function (x) { return !NO_REGALO.test(x.n); }), min = hay.length ? Math.min.apply(null, hay.map(function (x) { return x.p; })) : 0;
    var titulo = A.part.length || lock ? '2. Regalos (' + A.premios.length + ') · uno para cada participante' : '2. Regalos · ejemplo con ' + A.premios.length + ' clientes';
    return '<div class="grp"><h3>' + titulo + '</h3>' +
      (A.part.length || lock ? '' : '<p class="hint">Todavía no hay participantes: así quedarían con <label class="rla-monto"><input type="number" min="1" max="20" step="1" data-rla-ejemplo value="' + A.ejemplo + '" aria-label="Cantidad de clientes del ejemplo"></label> clientes. Ya puedes cambiar los items: lo que elijas se queda cuando agregues a los participantes.</p>') +
      '<p class="hint">Los montos se reparten solos: el que más recargó se lleva el más grande (un poco más que los demás) y entre todos no pasan de S/ ' + R.presupuesto + '. Puedes cambiarlos a mano. Los items son de 🔥 Ofertas, también los de menos de S/ 10 (hay <b>' + hay.length + '</b>' + (hay.length ? ', desde ' + sol(min) : '') + '); tokens y tickets no salen. Toca 🔀 para cambiar el item. Al canjear, el panel lo compra y lo manda solo a su trade link; si ya se vendió, el cliente elige otro que valga lo mismo o menos.</p>' +
      (A.d.ofertasErr ? '<p class="hint rla-mal">' + esc(A.d.ofertasErr) + '</p>' : '') +
      (lock ? '' : '<div class="fbtns"><button type="button" class="btn btn-ghost btn-sm" data-rla="auto"' + ((A.d.ofertas || []).length ? '' : ' disabled') + '>✨ Elegir los items automático</button><button type="button" class="btn btn-ghost btn-sm" data-rla="repartir">↺ Repartir los montos de nuevo</button><button type="button" class="btn btn-ghost btn-sm" data-rla="recargar">↻ Traer ofertas de nuevo</button></div>') +
      '<div class="rla-premios">' + A.premios.map(function (p, k) {
        var c = candidatos(p.valor), sel = p.item ? p.item.n : "";
        if (p.item && !c.some(function (x) { return x.n === sel; })) c = [p.item].concat(c);
        return '<div class="rla-pr">' + foto(p.item && p.item.f, "rla-img") + '<div><b>' + nivelTxt(k) + '</b>' +
          (lock ? '<small>' + sol(p.valor) + ' · ' + esc(sel || "—") + (p.item ? ' · hoy ' + sol(p.item.p) : '') + '</small>' :
            '<label class="rla-monto">Regalo de S/ <input type="number" min="' + R.min + '" max="' + R.max + '" step="0.5" inputmode="decimal" data-rla-valor="' + k + '" value="' + esc(p.valor) + '" aria-label="Monto del ' + nivelTxt(k) + '"></label>' +
            '<select data-rla-pr="' + k + '" aria-label="Item del ' + nivelTxt(k) + '"><option value="">— Elige un item —</option>' + c.map(function (x) { return '<option value="' + esc(x.n) + '"' + (x.n === sel ? ' selected' : '') + '>' + esc(x.n) + ' — ' + sol(x.p) + '</option>'; }).join("") + '</select>' + (c.length ? '' : '<small class="rla-mal">No hay items de ese valor ahora.</small>')) + '</div>' +
          (lock || !c.length ? '' : '<button type="button" class="btn btn-ghost btn-sm rla-otro" data-rla="otro" data-k="' + k + '" title="Cambiar por otro item" aria-label="Cambiar el item del ' + nivelTxt(k) + ' por otro">🔀</button>') + '</div>';
      }).join("") + '</div><p class="hint">Regalos: <b' + (tv > R.presupuesto + 1e-9 ? ' class="rla-mal"' : '') + '>' + sol(tv) + '</b> de S/ ' + R.presupuesto + (tv > R.presupuesto + 1e-9 ? ' · te pasaste: baja algún monto' : '') + ' · costo real de los items hoy: <b>' + sol(costo()) + '</b>.</p></div>';
  }
  function resultadosHtml() {
    var l = A.d.premios || [];
    var EST = { ganado: "🎁 Por canjear", canjeando: "⏳ Enviando", enviado: "📨 Enviado (falta aceptar)", entregado: "✅ Entregado", revisar: "⚠ Revisar" };
    return '<div class="grp"><h3>Ganadores (' + l.length + ')</h3><div class="bn-cjs">' + (l.map(function (x) {
      var w = String(x.whatsapp || "").replace(/\D/g, ""), it = x.item || x.premio.item || {};
      function b(e, t) { return '<button type="button" class="btn btn-ghost btn-sm" data-rla="estado" data-uid="' + esc(x.uid) + '" data-e="' + e + '">' + t + '</button>'; }
      return '<div class="bn-cj"><div><b>' + sol(x.premio.valor) + ' · ' + esc(it.n || "") + '</b><small>' + esc(x.nombre) + ' · recargó ' + sol(x.monto) + (w ? ' · <a href="https://wa.me/' + w + '" target="_blank" rel="noopener">WhatsApp</a>' : '') + '</small>' +
        '<small>' + (EST[x.estado] || esc(x.estado)) + (x.visto ? ' · ya giró la ruleta' : ' · todavía no entra') + (x.code ? ' · pedido ' + esc(x.code) : '') + '</small>' + (x.motivo && x.estado !== "ganado" ? '<small class="rla-mal">' + esc(x.motivo) + '</small>' : '') + '</div>' +
        '<div class="bn-cod-b">' + (x.estado === "revisar" ? b("entregado", "✔ Ya se entregó") + b("ganado", "↺ Que canjee otra vez") : x.estado === "enviado" ? b("entregado", "✔ Entregado") : '') + '</div></div>';
    }).join("") || '<p class="hint">Nadie ganó todavía.</p>') + '</div></div>';
  }
  function adminHtml() {
    if (!A.d) {
      if (!A.cargando && !A.msg) admPedir({ accion: "admin" });
      return '<div class="grp"><p class="hint">' + (A.msg ? esc(A.msg) : 'Cargando la ruleta…') + '</p>' + (A.msg ? '<div class="fbtns"><button type="button" class="btn btn-ghost btn-sm" data-rla="recargar">↻ Intentar de nuevo</button></div>' : '') + '</div>';
    }
    var s = A.d.config.sorteo, n = (A.d.premios || []).length;
    var cab = '<div class="grp"><h3>🎡 Ruleta de regalos</h3><p class="hint">S/ 200 en items para TODOS los que recargaron: cada uno gana un regalo. El que más recargó gana seguro el más grande; los demás regalos se sortean con más chance para quien recargó más. A cada uno le sale la ruleta al entrar a la página con su cuenta.</p>' +
      '<label class="chk"><input type="checkbox" data-rla-activa' + (A.activa ? ' checked' : '') + '> Mostrar la ruleta a los clientes</label>' +
      '<p class="hint">' + (s ? '✅ Sorteada' + (s.ts ? ' el ' + esc(new Date(s.ts).toLocaleString("es-PE", { dateStyle: "short", timeStyle: "short" })) : '') + ': ' + n + ' ganadores.' + (A.activa ? ' Los ganadores ya la ven.' : ' Préndela y guarda para que la vean.') : 'Paso a paso: 1) participantes, 2) premios, 3) Guardar, 4) Sortear, 5) prender y guardar.') + '</p></div>';
    var btns = '<div class="grp"><div class="fbtns"><button type="button" class="btn btn-yellow" data-rla="guardar"' + (A.cargando ? ' disabled' : '') + '>' + (A.cargando ? 'Un momento…' : 'Guardar') + '</button>' +
      (s ? '' : '<button type="button" class="btn btn-fuchsia" data-rla="sortear"' + (A.cargando || A.cambios ? ' disabled' : '') + '>' + (A.seguro === "sortear" ? '¿Seguro? Se sortea UNA sola vez · toca otra vez' : '🎲 Sortear') + '</button>') +
      '<button type="button" class="btn btn-ghost btn-sm" data-rla="previa">👁 Ver cómo lo ve el cliente</button>' +
      (s && (A.d.premios || []).every(function (x) { return x.estado === "ganado" && !x.code; }) ? '<button type="button" class="btn btn-ghost btn-sm" data-rla="reiniciar">' + (A.seguro === "reiniciar" ? '¿Seguro? Borra el sorteo · toca otra vez' : '↺ Reiniciar sorteo') + '</button>' : '') + '</div>' +
      (A.cambios && !s ? '<p class="hint">Tienes cambios sin guardar: guarda antes de sortear.</p>' : '') +
      (A.msg ? '<p class="hint" role="' + (A.ok ? 'status' : 'alert') + '" style="color:var(--' + (A.ok ? 'ok' : 'danger') + ')">' + esc(A.msg) + '</p>' : '') + '</div>';
    return cab + (s ? resultadosHtml() : '') + partHtml() + premiosHtml() + btns;
  }
  function admGuardar() {
    var mal = A.part.filter(function (x) { return !(Number(x.monto) > 0); })[0];
    if (mal && !sorteada()) { A.ok = false; A.msg = "Escribe cuánto recargó " + mal.nombre + "."; app.render(); return; }
    admPedir({ accion: "guardar", activa: A.activa, participantes: A.part.map(function (x) { return { uid: x.uid, nombre: x.nombre, monto: Number(x.monto) }; }), premios: A.premios.map(function (p) { return { valor: Number(p.valor), item: p.item }; }) })
      .then(function (j) { if (j) { A.ok = true; A.msg = j.config.activa ? (j.config.sorteo ? "Guardado. Los ganadores ya ven la ruleta." : "Guardado. La ruleta sale cuando hagas el sorteo.") : "Guardado. La ruleta está apagada para los clientes."; app.render(); } });
  }
  function previa() {
    if (!A.d) return;
    var l = A.premios.length ? A.premios : repartir(5).map(function (val) { return { valor: val, item: null }; });   // sin items del panel: montos de ejemplo
    var p = l[0], r = l.map(function (x, k) { return { id: "p" + (k + 1), v: x.valor, n: x.item ? x.item.n : "", f: x.item ? x.item.f : "" }; });
    v.demo = true; v.trade = "";
    info = { activa: true, tiene: true, rueda: r, premio: { id: "p1", valor: p.valor, item: p.item || { n: "Item de ejemplo", f: "" }, estado: "ganado", visto: false } };
    abrir("girar");
  }
  document.addEventListener("click", function (ev) {
    var b = ev.target.closest && ev.target.closest("[data-rla]"); if (!b || b.disabled || !A.d && b.getAttribute("data-rla") !== "recargar") return;
    var a = b.getAttribute("data-rla");
    if (a !== "sortear" && a !== "reiniciar") A.seguro = "";
    if (a === "guardar") admGuardar();
    else if (a === "recargar") { A.msg = ""; admPedir({ accion: "admin" }); }
    else if (a === "auto") { autoElegir(); app.render(); }
    else if (a === "repartir") { sincronizar(); A.cambios = true; app.render(); }   // montos de nuevo; los items que sigan cabiendo se quedan
    else if (a === "otro") { otroItem(Number(b.getAttribute("data-k"))); app.render(); }
    else if (a === "quitar") { A.part.splice(Number(b.getAttribute("data-k")), 1); sincronizar(); A.cambios = true; app.render(); }
    else if (a === "agregar") {
      var u = usuario(b.getAttribute("data-uid")); if (!u) return;
      A.part.push({ uid: u.uid, nombre: u.nombre || u.email || "Cliente", monto: b.getAttribute("data-m") || "" }); sincronizar(); A.buscar = ""; A.cambios = true; app.render();
      var ins = document.querySelectorAll("[data-rla-monto]"); if (ins.length && !b.getAttribute("data-m")) ins[ins.length - 1].focus();
    }
    else if (a === "sortear" || a === "reiniciar") { if (A.seguro !== a) { A.seguro = a; app.render(); return; } A.seguro = ""; admPedir({ accion: a }); }
    else if (a === "estado") admPedir({ accion: "entrega", uid: b.getAttribute("data-uid"), estado: b.getAttribute("data-e") });
    else if (a === "previa") previa();
  });
  document.addEventListener("input", function (ev) {
    var t = ev.target; if (!A.d || !t.getAttribute) return;
    if (t.hasAttribute("data-rla-buscar")) { A.buscar = t.value; app.render(); var i = document.getElementById("rla-buscar"); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } }
    else if (t.hasAttribute("data-rla-monto")) { A.part[Number(t.getAttribute("data-rla-monto"))].monto = t.value; A.cambios = true; }
    else if (t.hasAttribute("data-rla-activa")) { A.activa = t.checked; }
    else if (t.hasAttribute("data-rla-pr")) { var k = Number(t.getAttribute("data-rla-pr")), n = t.value; A.premios[k].item = n ? (A.d.ofertas || []).filter(function (x) { return x.n === n; })[0] || A.premios[k].item : null; A.cambios = true; app.render(); }
    else if (t.hasAttribute("data-rla-valor")) { A.premios[Number(t.getAttribute("data-rla-valor"))].valor = t.value; A.cambios = true; }
  });
  // Al terminar de escribir un monto: se quita el item si ya no cabe y se repinta (la lista de items cambia con el monto).
  document.addEventListener("change", function (ev) {
    var t = ev.target; if (!A.d || !t.hasAttribute) return;
    if (t.hasAttribute("data-rla-ejemplo")) { A.ejemplo = Math.max(1, Math.min(20, Math.round(Number(t.value)) || 5)); sincronizar(); A.cambios = true; app.render(); return; }
    if (!t.hasAttribute("data-rla-valor")) return;
    var p = A.premios[Number(t.getAttribute("data-rla-valor"))], val = Math.round(Number(String(t.value).replace(",", ".")) * 100) / 100;
    p.valor = val > 0 ? val : 0;
    if (p.item && p.item.p > p.valor + 1e-9) p.item = null;
    app.render();
  });

  /* ---------- conexión con app.js ---------- */
  window.ruletaRegalo = {
    // app.js entrega: sesion(), token(), perfil(), admin(), render(), errSimple(m), waLink(texto)
    iniciar: function (x) { app = x; revisarSesion(); setInterval(revisarSesion, 2500); },
    adminHtml: adminHtml
  };
})();
