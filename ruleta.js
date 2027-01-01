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
  function colorDe(x, k) { return (x.id === "c1" || x.id === "p1") ? "#ffcf4a" : COL[k % COL.length]; }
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
      h += '<div class="rl-gano' + (QUIETO ? '' : ' entra') + '"><p class="rl-pre">' + ((p.id === "c1" || p.id === "p1") ? '🏆 ¡Premio mayor!' : '🎉 ¡Ganaste!') + '</p><h2 id="rl-t" tabindex="-1">' + esc(it.n || "Tu regalo") + '</h2>' +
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
      g.fillText((p.id === "c1" || p.id === "p1") ? "¡PREMIO MAYOR!" : "¡GANÉ EN LA RULETA!", S / 2, 300);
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
  /* 10 casillas (Valentin, 01/01/2027): la 1.ª = premio mayor, 1 unidad, un item caro SOLO para el que más aportó, aunque sale en la
     ruleta de todos. Las otras 9: items de S/ 5 para abajo con sus unidades (se repiten); la mayoría recibe los baratos. Total ≤ S/ 200. */
  var A = { d: null, part: [], cas: [], activa: false, msg: "", ok: false, cargando: false, buscar: "", seguro: "", cambios: false, ejemplo: 54, verTodos: false };
  var NO_REGALO = /\b(token|ticket|redemption|battle ?pass|pass|bundle)\b/i;
  // Cómo se reparten las unidades de las casillas 2–10 (para N−1 personas): 15 % de ~S/ 5, 30 % de ~S/ 2–3 y 55 % de ~S/ 1.
  var TRAMOS = [{ min: 4, max: 6.5, pct: 0.15 }, { min: 2, max: 3.99, pct: 0.3 }, { min: 0.1, max: 1.99, pct: 0.55 }];
  function tramoDe(p) { return p >= 4 ? 0 : p >= 2 ? 1 : 2; }
  function admPedir(body) {
    A.cargando = true; A.msg = ""; app.render();
    return pedir(body).then(function (j) { A.cargando = false; recibir(j); if (j.sorteados != null) { A.ok = true; A.msg = "¡Sorteo hecho! " + j.sorteados + " clientes ganaron un regalo. Prende la ruleta para que la vean."; } app.render(); return j; })
      .catch(function (x) { A.cargando = false; A.ok = false; A.msg = /Failed to fetch|NetworkError/i.test(String(x && x.message)) ? "El servicio de la ruleta todavía no está desplegado o no hay internet." : app.errSimple(x && x.message); app.render(); });
  }
  function recibir(j) {
    A.d = j; A.activa = !!j.config.activa; A.cambios = false;
    A.part = (j.config.participantes || []).map(function (x) { return { uid: x.uid, nombre: x.nombre, monto: String(x.monto) }; });
    A.cas = (j.config.casillas || []).map(function (c) { return { item: c.item || null, cant: c.item ? Number(c.cant) || 0 : 0 }; });
    if (!A.cas.length && !sorteada() && items().length) armar();   // la primera vez: una ruleta sugerida para empezar
  }
  function sorteada() { return !!(A.d && A.d.config.sorteo); }
  function usuario(uid) { return (A.d.usuarios || []).filter(function (u) { return u.uid === uid; })[0]; }
  function cuantos() { return A.part.length || A.ejemplo; }
  function presupuesto() { return (A.d.reglas && A.d.reglas.presupuesto) || 200; }
  function items() { return (A.d.ofertas || []).filter(function (x) { return !NO_REGALO.test(x.n); }); }
  function costo() { return Math.round(A.cas.reduce(function (s, c) { return s + (c.item ? c.item.p * (Number(c.cant) || 0) : 0); }, 0) * 100) / 100; }
  function unidades() { return A.cas.reduce(function (s, c) { return s + (c.item ? Number(c.cant) || 0 : 0); }, 0); }
  function ordenados() { return A.part.map(function (x, k) { return { x: x, k: k }; }).sort(function (a, b) { return (Number(b.x.monto) || 0) - (Number(a.x.monto) || 0); }); }
  function top() { var l = ordenados(); return l.length && Number(l[0].x.monto) > 0 ? l[0].x : null; }
  function topTxt() {
    var l = ordenados();
    if (!l.length) return 'Agrega participantes.';
    return 'El premio mayor se lo lleva <b>' + esc(l[0].x.nombre) + '</b> (aportó ' + sol(l[0].x.monto) + ').' + (l.length > 1 && Number(l[1].x.monto) === Number(l[0].x.monto) ? ' <span class="rla-mal">Ojo: empata con ' + esc(l[1].x.nombre) + '; gana el que está primero en la lista.</span>' : '');
  }
  // Reparte las unidades de las casillas 2–10 entre N−1 personas según los tramos; si se pasa de S/ 200, pasa unidades caras a la más barata.
  function repartirUnidades() {
    var resto = Math.max(0, cuantos() - 1), grupos = [[], [], []], n, i, barata = null;
    A.cas.forEach(function (c, k) { if (!k) { c.cant = c.item ? 1 : 0; return; } c.cant = 0; if (c.item) { grupos[tramoDe(c.item.p)].push(c); if (!barata || c.item.p < barata.item.p) barata = c; } });
    n = TRAMOS.map(function (t) { return Math.round(resto * t.pct); }); n[2] = resto - n[0] - n[1];
    for (i = 0; i < 3; i++) if (!grupos[i].length && n[i]) { var j = [2, 1, 0].filter(function (x) { return grupos[x].length; })[0]; if (j == null) break; n[j] += n[i]; n[i] = 0; }   // tramo sin items: sus unidades van a otro
    grupos.forEach(function (g, i) { g.forEach(function (c, k) { c.cant = Math.floor(n[i] / g.length) + (k < n[i] % g.length ? 1 : 0); }); });
    for (var vuelta = 0; barata && costo() > presupuesto() + 1e-9 && vuelta < 1000; vuelta++) {
      var cara = A.cas.filter(function (c, k) { return k && c.item && c.cant > 0 && c.item.p > barata.item.p; }).sort(function (a, b) { return b.item.p - a.item.p; })[0];
      if (!cara) break; cara.cant--; barata.cant++;
    }
    A.cambios = true;
  }
  // Arma la ruleta entera: 9 items baratos (3 de ~S/ 5, 3 de ~S/ 2–3, 3 de ~S/ 1), sus unidades, y el premio mayor más caro que entra en lo que sobra (hasta S/ 60).
  function armar() {
    var its = items(), usados = {}, nueve = [];
    TRAMOS.forEach(function (t) {
      var l = its.filter(function (x) { return x.p >= t.min && x.p <= t.max && !usados[x.n]; }).sort(function (a, b) { return b.p - a.p; });
      for (var k = 0; k < 3 && k < l.length; k++) { var x = l[Math.floor(k * l.length / 3)]; if (!usados[x.n]) { usados[x.n] = true; nueve.push(x); } }
    });
    its.filter(function (x) { return x.p < 7; }).sort(function (a, b) { return a.p - b.p; }).forEach(function (x) { if (nueve.length < 9 && !usados[x.n]) { usados[x.n] = true; nueve.push(x); } });
    nueve.sort(function (a, b) { return b.p - a.p; });
    A.cas = [{ item: null, cant: 0 }].concat(nueve.map(function (x) { return { item: x, cant: 0 }; }));
    repartirUnidades();
    var queda = presupuesto() - costo();
    A.cas[0] = { item: its.filter(function (x) { return x.p <= Math.min(60, queda) + 1e-9 && !usados[x.n]; }).sort(function (a, b) { return b.p - a.p; })[0] || null, cant: 1 };
    if (!A.cas[0].item) A.cas[0].cant = 0;
    A.cambios = true;
  }
  // Items que se pueden poner en la casilla k: el premio mayor de S/ 10 hasta lo que entra en el presupuesto; las demás, de S/ 7 para abajo.
  function candidatos(k) {
    if (!k) { var otros = costo() - (A.cas[0] && A.cas[0].item ? A.cas[0].item.p : 0), tope = Math.min((A.d.reglas && A.d.reglas.maxItem) || 100, presupuesto() - otros);
      return items().filter(function (x) { return x.p >= 10 && x.p <= tope + 1e-9; }).sort(function (a, b) { return b.p - a.p; }); }
    return items().filter(function (x) { return x.p <= 7; }).sort(function (a, b) { return b.p - a.p; });
  }
  // 🔀 el siguiente item que entra en esa casilla, sin repetir uno de otra casilla
  function otroItem(k) {
    var c = A.cas[k], actual = c.item ? c.item.n : "", otros = {};
    A.cas.forEach(function (q, i) { if (i !== k && q.item) otros[q.item.n] = true; });
    var l = candidatos(k).filter(function (x) { return !otros[x.n] || x.n === actual; }), i = actual ? l.map(function (x) { return x.n; }).indexOf(actual) : -1;
    if (l.length) { c.item = l[(i + 1) % l.length]; if (!k) c.cant = 1; A.cambios = true; }
  }
  function partHtml() {
    var lock = sorteada(), ya = {}; A.part.forEach(function (x) { ya[x.uid] = true; });
    var orden = ordenados(), ver = A.verTodos || orden.length <= 12 ? orden : orden.slice(0, 12);
    var filas = ver.map(function (o) {
      var x = o.x, k = o.k;
      return '<div class="rla-fila"><span class="rla-nom">' + esc(x.nombre) + '</span><label class="rla-monto">S/ <input type="number" min="0" step="0.01" inputmode="decimal" data-rla-monto="' + k + '" value="' + esc(x.monto) + '"' + (lock ? ' disabled' : '') + ' aria-label="Cuánto aportó ' + esc(x.nombre) + '"></label>' +
        (lock ? '' : '<button type="button" class="btn btn-ghost btn-sm" data-rla="quitar" data-k="' + k + '" aria-label="Quitar a ' + esc(x.nombre) + '">✕</button>') + '</div>';
    }).join("");
    var faltan = (A.d.recargas || []).filter(function (r) { return !ya[r.uid]; });
    var f = A.buscar.trim().toLowerCase(), res = f.length >= 2 ? (A.d.usuarios || []).filter(function (u) { return !ya[u.uid] && (u.nombre + " " + u.email + " " + u.whatsapp).toLowerCase().indexOf(f) >= 0; }).slice(0, 8) : [];
    return '<div class="grp"><h3>1. Participantes (' + A.part.length + ')</h3><p class="hint">Los que recargaron. Lo que aportó cada uno se calcula solo: lo que pagó con saldo + lo que gastó en rifas + el saldo que le queda. Puedes corregirlo. Quien aportó más tiene más chance de los regalos de S/ 5.</p>' +
      '<p class="hint">' + topTxt() + '</p>' +
      (lock || !faltan.length ? '' : '<div class="fbtns"><button type="button" class="btn btn-yellow btn-sm" data-rla="todos">➕ Agregar a todos los que recargaron (' + faltan.length + ')</button></div>') +
      (filas ? '<div class="rla-lista">' + filas + '</div>' : '<p class="hint">Todavía no hay participantes.</p>') +
      (orden.length > 12 ? '<div class="fbtns"><button type="button" class="btn btn-ghost btn-sm" data-rla="verTodos">' + (A.verTodos ? 'Ver solo los 12 que más aportaron' : 'Ver los ' + orden.length) + '</button></div>' : '') +
      (lock ? '' : '<div class="field"><label for="rla-buscar">➕ Agregar otro cliente (nombre, correo o WhatsApp)</label><input id="rla-buscar" data-rla-buscar autocomplete="off" value="' + esc(A.buscar) + '"></div>' +
        (res.length ? '<div class="rla-lista">' + res.map(function (u) { return '<div class="rla-fila"><span class="rla-nom">' + esc(u.nombre || "Sin nombre") + '<small>' + esc(u.email) + '</small></span><button type="button" class="btn btn-ghost btn-sm" data-rla="agregar" data-uid="' + esc(u.uid) + '">➕ Agregar</button></div>'; }).join("") + '</div>' : f.length >= 2 ? '<p class="hint">No encontré clientes con eso.</p>' : '')) + '</div>';
  }
  function casillasHtml() {
    var lock = sorteada(), P = presupuesto(), c$ = costo(), u = unidades(), n = cuantos(), t = top();
    var sinPart = !A.part.length && !lock;
    var fila = function (c, k) {
      var l = candidatos(k), sel = c.item ? c.item.n : "";
      if (c.item && !l.some(function (x) { return x.n === sel; })) l = [c.item].concat(l);
      var nom = k ? 'Casilla ' + (k + 1) : '🏆 Casilla 1 · Premio mayor';
      return '<div class="rla-pr' + (k ? '' : ' rla-mayor') + '">' + foto(c.item && c.item.f, "rla-img") + '<div><b>' + nom + (k ? '' : ' · solo para ' + esc(t ? t.nombre : 'el que más aportó')) + '</b>' +
        (lock ? '<small>' + esc(sel || "—") + (c.item ? ' · ' + sol(c.item.p) + ' × ' + c.cant : '') + '</small>' :
          '<select data-rla-cas="' + k + '" aria-label="Item de la ' + nom + '"><option value="">— Elige un item —</option>' + l.map(function (x) { return '<option value="' + esc(x.n) + '"' + (x.n === sel ? ' selected' : '') + '>' + esc(x.n) + ' — ' + sol(x.p) + '</option>'; }).join("") + '</select>' +
          (k ? '<label class="rla-monto">× <input type="number" min="0" max="300" step="1" data-rla-cant="' + k + '" value="' + esc(c.cant) + '" aria-label="Unidades de la ' + nom + '"> unidades' + (c.item ? ' = ' + sol(c.item.p * (Number(c.cant) || 0)) : '') + '</label>' : '<small>1 unidad</small>')) + '</div>' +
        (lock || !l.length ? '' : '<button type="button" class="btn btn-ghost btn-sm rla-otro" data-rla="otro" data-k="' + k + '" title="Cambiar por otro item" aria-label="Cambiar el item de la ' + nom + ' por otro">🔀</button>') + '</div>';
    };
    while (A.cas.length < 10 && !lock) A.cas.push({ item: null, cant: 0 });
    var hay = items(), min = hay.length ? Math.min.apply(null, hay.map(function (x) { return x.p; })) : 0;
    return '<div class="grp"><h3>2. La ruleta · 10 casillas</h3>' +
      '<p class="hint">La <b>casilla 1</b> es el premio mayor: sale en la ruleta de todos (todos ven que lo pueden ganar), pero solo lo recibe ' + (t ? '<b>' + esc(t.nombre) + '</b>, ' : '') + 'el que más aportó. Las otras 9 son los regalos que se reparten entre los demás: un mismo item se repite en varias personas (sus unidades). Los de S/ 5 les tocan más seguido a los que aportaron más y la mayoría recibe los baratos.</p>' +
      (sinPart ? '<p class="hint">Todavía no hay participantes: las unidades están calculadas para <label class="rla-monto"><input type="number" min="1" max="300" step="1" data-rla-ejemplo value="' + A.ejemplo + '" aria-label="Cantidad de clientes del ejemplo"></label> clientes.</p>' : '') +
      '<p class="hint">Items del panel para regalar: <b>' + hay.length + '</b>' + (hay.length ? ', desde ' + sol(min) : '') + ' (tokens y tickets no salen). Toca 🔀 para cambiar un item.</p>' +
      (A.d.ofertasErr ? '<p class="hint rla-mal">' + esc(A.d.ofertasErr) + '</p>' : '') +
      (lock ? '' : '<div class="fbtns"><button type="button" class="btn btn-ghost btn-sm" data-rla="auto"' + (hay.length ? '' : ' disabled') + '>✨ Armar la ruleta automático</button><button type="button" class="btn btn-ghost btn-sm" data-rla="repartir">↺ Repartir las unidades de nuevo</button><button type="button" class="btn btn-ghost btn-sm" data-rla="recargar">↻ Traer items de nuevo</button></div>') +
      '<div class="rla-premios">' + A.cas.map(fila).join("") + '</div>' +
      '<p class="hint">Unidades: <b' + (u !== n ? ' class="rla-mal"' : '') + '>' + u + '</b> para ' + n + ' ' + (A.part.length ? 'participantes' : 'clientes') + (u !== n ? ' · tienen que ser iguales (toca ↺ Repartir las unidades de nuevo)' : ' ✓') +
      ' · Costo: <b' + (c$ > P + 1e-9 ? ' class="rla-mal"' : '') + '>' + sol(c$) + '</b> de S/ ' + P + (c$ > P + 1e-9 ? ' · te pasaste: baja unidades o elige items más baratos' : '') + '.</p></div>';
  }
  function resultadosHtml() {
    var l = A.d.premios || [];
    var EST = { ganado: "🎁 Por canjear", canjeando: "⏳ Enviando", enviado: "📨 Enviado (falta aceptar)", entregado: "✅ Entregado", revisar: "⚠ Revisar" };
    return '<div class="grp"><h3>Ganadores (' + l.length + ')</h3><div class="bn-cjs">' + (l.map(function (x) {
      var w = String(x.whatsapp || "").replace(/\D/g, ""), it = x.item || x.premio.item || {};
      function b(e, t) { return '<button type="button" class="btn btn-ghost btn-sm" data-rla="estado" data-uid="' + esc(x.uid) + '" data-e="' + e + '">' + t + '</button>'; }
      return '<div class="bn-cj"><div><b>' + (x.premio.id === "c1" ? '🏆 ' : '') + esc(it.n || "") + ' · ' + sol(x.premio.valor) + '</b><small>' + esc(x.nombre) + ' · aportó ' + sol(x.monto) + (w ? ' · <a href="https://wa.me/' + w + '" target="_blank" rel="noopener">WhatsApp</a>' : '') + '</small>' +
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
    var cab = '<div class="grp"><h3>🎡 Ruleta de regalos</h3><p class="hint">S/ 200 en items para los que recargaron: todos ganan un regalo. La ruleta tiene 10 casillas: el premio mayor (solo para el que más aportó, aunque todos lo ven en la ruleta) y 9 items baratos que se reparten entre todos. A cada uno le sale la ruleta al entrar a la página con su cuenta.</p>' +
      '<label class="chk"><input type="checkbox" data-rla-activa' + (A.activa ? ' checked' : '') + '> Mostrar la ruleta a los clientes</label>' +
      '<p class="hint">' + (s ? '✅ Sorteada' + (s.ts ? ' el ' + esc(new Date(s.ts).toLocaleString("es-PE", { dateStyle: "short", timeStyle: "short" })) : '') + ': ' + n + ' ganadores.' + (A.activa ? ' Los ganadores ya la ven.' : ' Préndela y guarda para que la vean.') : 'Paso a paso: 1) participantes, 2) la ruleta, 3) Guardar, 4) Sortear, 5) prender y guardar.') + '</p></div>';
    var btns = '<div class="grp"><div class="fbtns"><button type="button" class="btn btn-yellow" data-rla="guardar"' + (A.cargando ? ' disabled' : '') + '>' + (A.cargando ? 'Un momento…' : 'Guardar') + '</button>' +
      (s ? '' : '<button type="button" class="btn btn-fuchsia" data-rla="sortear"' + (A.cargando || A.cambios ? ' disabled' : '') + '>' + (A.seguro === "sortear" ? '¿Seguro? Se sortea UNA sola vez · toca otra vez' : '🎲 Sortear') + '</button>') +
      '<button type="button" class="btn btn-ghost btn-sm" data-rla="previa">👁 Ver cómo lo ve el cliente</button>' +
      (s && (A.d.premios || []).every(function (x) { return x.estado === "ganado" && !x.code; }) ? '<button type="button" class="btn btn-ghost btn-sm" data-rla="reiniciar">' + (A.seguro === "reiniciar" ? '¿Seguro? Borra el sorteo · toca otra vez' : '↺ Reiniciar sorteo') + '</button>' : '') + '</div>' +
      (A.cambios && !s ? '<p class="hint">Tienes cambios sin guardar: guarda antes de sortear.</p>' : '') +
      (A.msg ? '<p class="hint" role="' + (A.ok ? 'status' : 'alert') + '" style="color:var(--' + (A.ok ? 'ok' : 'danger') + ')">' + esc(A.msg) + '</p>' : '') + '</div>';
    return cab + (s ? resultadosHtml() : '') + partHtml() + casillasHtml() + btns;
  }
  function admGuardar() {
    var mal = A.part.filter(function (x) { return !(Number(x.monto) > 0); })[0];
    if (mal && !sorteada()) { A.ok = false; A.msg = "Escribe cuánto aportó " + mal.nombre + "."; app.render(); return; }
    admPedir({ accion: "guardar", activa: A.activa, participantes: A.part.map(function (x) { return { uid: x.uid, nombre: x.nombre, monto: Number(x.monto) }; }),
      casillas: A.cas.map(function (c) { return { item: c.item, cant: Number(c.cant) || 0 }; }) })
      .then(function (j) { if (j) { A.ok = true; A.msg = j.config.activa ? (j.config.sorteo ? "Guardado. Los ganadores ya ven la ruleta." : "Guardado. La ruleta sale cuando hagas el sorteo.") : "Guardado. La ruleta está apagada para los clientes."; app.render(); } });
  }
  // Vista previa: la ruleta con las 10 casillas; le "toca" la casilla con más unidades (lo que verá la mayoría).
  function previa() {
    if (!A.d) return;
    var r = A.cas.map(function (c, k) { return c.item ? { id: "c" + (k + 1), v: c.item.p, n: c.item.n, f: c.item.f } : null; }).filter(Boolean);
    if (!r.length) { A.ok = false; A.msg = "Primero elige los items de la ruleta."; app.render(); return; }
    var mas = A.cas.map(function (c, k) { return { c: c, k: k }; }).filter(function (o) { return o.k && o.c.item; }).sort(function (a, b) { return b.c.cant - a.c.cant; })[0] || { c: A.cas[0], k: 0 };
    v.demo = true; v.trade = "";
    info = { activa: true, tiene: true, rueda: r, premio: { id: "c" + (mas.k + 1), valor: mas.c.item.p, item: mas.c.item, estado: "ganado", visto: false } };
    abrir("girar");
  }
  document.addEventListener("click", function (ev) {
    var b = ev.target.closest && ev.target.closest("[data-rla]"); if (!b || b.disabled || !A.d && b.getAttribute("data-rla") !== "recargar") return;
    var a = b.getAttribute("data-rla");
    if (a !== "sortear" && a !== "reiniciar") A.seguro = "";
    if (a === "guardar") admGuardar();
    else if (a === "recargar") { A.msg = ""; admPedir({ accion: "admin" }); }
    else if (a === "auto") { armar(); app.render(); }
    else if (a === "repartir") { repartirUnidades(); app.render(); }
    else if (a === "otro") { otroItem(Number(b.getAttribute("data-k"))); app.render(); }
    else if (a === "verTodos") { A.verTodos = !A.verTodos; app.render(); }
    else if (a === "quitar") { A.part.splice(Number(b.getAttribute("data-k")), 1); repartirUnidades(); app.render(); }
    else if (a === "todos") {
      var ya = {}; A.part.forEach(function (x) { ya[x.uid] = true; });
      (A.d.recargas || []).forEach(function (r) { if (!ya[r.uid]) A.part.push({ uid: r.uid, nombre: r.nombre, monto: String(r.monto) }); });
      repartirUnidades(); app.render();
    }
    else if (a === "agregar") {
      var u = usuario(b.getAttribute("data-uid")); if (!u) return;
      A.part.push({ uid: u.uid, nombre: u.nombre || u.email || "Cliente", monto: "" }); A.buscar = ""; A.verTodos = true; repartirUnidades(); app.render();
      var ins = document.querySelector('[data-rla-monto="' + (A.part.length - 1) + '"]'); if (ins) ins.focus();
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
    else if (t.hasAttribute("data-rla-cas")) { var k = Number(t.getAttribute("data-rla-cas")), n = t.value, c = A.cas[k]; c.item = n ? items().filter(function (x) { return x.n === n; })[0] || c.item : null; if (!k) c.cant = c.item ? 1 : 0; A.cambios = true; app.render(); }
    else if (t.hasAttribute("data-rla-cant")) { A.cas[Number(t.getAttribute("data-rla-cant"))].cant = Math.max(0, Math.floor(Number(t.value) || 0)); A.cambios = true; }
  });
  // Al terminar de escribir: se repinta (totales y quién es el top)
  document.addEventListener("change", function (ev) {
    var t = ev.target; if (!A.d || !t.hasAttribute) return;
    if (t.hasAttribute("data-rla-ejemplo")) { A.ejemplo = Math.max(1, Math.min(300, Math.round(Number(t.value)) || 54)); repartirUnidades(); app.render(); }
    else if (t.hasAttribute("data-rla-cant") || t.hasAttribute("data-rla-monto")) app.render();
  });

  /* ---------- conexión con app.js ---------- */
  window.ruletaRegalo = {
    // app.js entrega: sesion(), token(), perfil(), admin(), render(), errSimple(m), waLink(texto)
    iniciar: function (x) { app = x; revisarSesion(); setInterval(revisarSesion, 2500); },
    adminHtml: adminHtml
  };
})();
