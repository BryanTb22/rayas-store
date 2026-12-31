/* ===== CAJA GRATIS (solo Rayas) =====
   El cliente entra con Steam, lleva "rayas.trade" en su nick y abre UNA caja con un inmortal.
   Todo lo decide el servidor (functions/caja.js): el nick, el sorteo, el stock y el tope por día. Aquí solo se muestra.
   La sección aparece cuando el admin la prende (Panel admin → 📦 Caja gratis); el interruptor público es live/caja.
   ?caja=demo la muestra con datos de ejemplo (caja-demo.js), sin tocar el servidor.
   app.js deja un hueco (#cajaSlot) y llama a montar(vista); el contenido vive en un nodo propio para no perder la ruleta si la página se rearma. */
(function () {
  "use strict";
  if (!window.TIENDA || !window.TIENDA.esRayas) return;
  var DEMO = /[?&]caja=demo(&|$)/.test(location.search);
  var MARCA = "rayas.trade", VOLVER = "rayas_caja_volver";
  var URL_FN = "https://us-central1-litlejacob-store.cloudfunctions.net/caja";
  var URL_ON = "https://firestore.googleapis.com/v1/projects/litlejacob-store/databases/(default)/documents/live/caja";
  var QUIETO = !!(window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches);
  var app = null, raiz = null, activa = DEMO, reloj = 0;
  var info = null, quien = null, pidiendo = false, errInfo = "", nuevos = false;
  var cofre = { abierto: false, abriendo: false, revela: false };   // el cofre que hay que tocar para ver los premios
  var e = nuevo();
  var demo = { steam: false, nick: "Juancho", caja: null, especial: false };

  function nuevo() { return { nick: "", ok: false, err: "", ocupado: "", fase: "pasos", premio: null, tira: null, copiado: false }; }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function sol(n) { return "S/ " + (Number(n) || 0).toFixed(2); }
  function pct(n) { return String(Math.round(n * 10000) / 100).replace(".", ",") + " %"; }
  function alAzar(l) { return l[Math.floor(Math.random() * l.length)]; }
  function esp(it) { it.esp = true; return it; }

  /* ---------- servidor (o ejemplo) ---------- */
  function pedir(body) {
    if (DEMO) return pedirDemo(body);
    var cab = { "Content-Type": "application/json" };
    return (app.sesion() ? app.token().catch(function (x) { if (body.accion === "info") return ""; throw x; }) : Promise.resolve("")).then(function (tk) {
      if (tk) cab.Authorization = "Bearer " + tk;
      return fetch(URL_FN, { method: "POST", headers: cab, body: JSON.stringify(body) });
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok || !j.ok) throw new Error(j.error || "No se pudo completar. Intenta de nuevo."); return j; });
    });
  }
  function pedirDemo(b) {
    var D = window.CAJA_DEMO, tiene = demo.nick.toLowerCase().indexOf(MARCA) >= 0;
    return new Promise(function (ok, mal) {
      setTimeout(function () {
        if (b.accion === "info") return ok({ ok: true, activa: true, porDia: 20, quedan: 14, prob: 0.01, comunes: D.comunes, especiales: D.especiales, tiktok: { lj: "https://www.tiktok.com/@litlejacob", ra: "" }, cuenta: { steam: demo.steam, caja: demo.caja } });
        if (b.accion === "verificar") return ok({ ok: true, nick: demo.nick, tiene: tiene });
        if (!tiene) return mal(new Error("Agrega " + MARCA + " a tu nick."));
        var s = demo.especial || Math.random() < 0.01, it = Object.assign({}, alAzar(s ? D.especiales : D.comunes), { esp: s });
        demo.caja = { premio: it, estado: "pendiente" }; ok(Object.assign({ ok: true }, demo.caja));
      }, 250);
    });
  }
  function sesionId() { return DEMO ? "demo" : (app.sesion() || ""); }
  function cargar() {
    if (pidiendo) return;
    pidiendo = true; errInfo = "";
    var de = sesionId();
    pedir({ accion: "info" }).then(function (j) {
      pidiendo = false;
      if (de !== sesionId()) return cargar();
      info = j; quien = de; (j.especiales || []).forEach(esp);
      if (e.fase === "pasos" && j.cuenta && j.cuenta.caja) { e.premio = j.cuenta.caja; e.fase = "premio"; nuevos = false; }
      pintar();
    }).catch(function (x) { pidiendo = false; quien = de; errInfo = app ? app.errSimple(x && x.message) : "No se pudo cargar."; pintar(); });
  }

  /* ---------- lo que ve el cliente ---------- */
  function conSteam() { return !!(info && info.cuenta && info.cuenta.steam); }
  function abrible() { return conSteam() && e.ok && info.quedan > 0 && info.comunes.length > 0; }
  function carta(it, extra, attrs) {
    return '<div class="cj-it' + (it.esp ? ' esp' : '') + '"' + (attrs || '') + '>' + app.imgTag(it.img, "", ' width="256" height="170"') + '<b title="' + esc(it.n) + '">' + esc(it.n) + '</b><small>' + esc(it.h) + '</small>' + (extra || '') + '</div>';
  }
  function paso(n, hecho, activo, titulo, cuerpo) {
    return '<li class="cj-paso' + (hecho ? ' ok' : activo ? ' on' : '') + '"><span class="cj-num" aria-hidden="true">' + (hecho ? '✓' : n) + '</span><div class="cj-cuerpo"><h3>' + titulo + (hecho ? '<span class="cj-sr"> (listo)</span>' : '') + '</h3>' + cuerpo + '</div></li>';
  }
  function pasosHtml() {
    var st = conSteam(), hecho = e.fase === "premio", ses = !!app.sesion() && !DEMO;
    var p1 = st ? '<p>Tu cuenta de Steam está conectada.</p>' : '<p>' + (ses ? 'Tu cuenta todavía no tiene Steam. Vincúlalo' : 'Así sabemos a qué cuenta enviarte el premio') + '.</p><button type="button" class="btn btn-yellow btn-sm" data-cj="steam">' + (ses ? 'Vincular mi Steam' : 'Entrar con Steam') + '</button>';
    var p2 = e.ok || hecho ? '<p>' + (e.nick ? 'Tu nick es <b>' + esc(e.nick) + '</b>. ' : '') + 'Déjalo así hasta que recibas tu premio.</p>' :
      '<p>Por ejemplo: <b>Juancho ' + MARCA + '</b></p>' + (st ? '<div class="cj-botones"><button type="button" class="btn btn-ghost btn-sm" data-cj="copiar">' + (e.copiado ? 'Copiado ✓' : 'Copiar ' + MARCA) + '</button>' +
      '<a class="btn btn-ghost btn-sm" href="https://steamcommunity.com/my/edit/info" target="_blank" rel="noopener">Cambiar mi nick</a>' +
      '<button type="button" class="btn btn-yellow btn-sm" data-cj="nick"' + (e.ocupado ? ' disabled' : '') + '>' + (e.ocupado === "nick" ? 'Verificando…' : 'Verificar') + '</button></div>' : '');
    var p3 = hecho ? '<p>Ya abriste tu caja.</p>' : '<p>Es una sola por cuenta de Steam.</p>';
    return '<ol class="cj-pasos">' + paso(1, st, !st, "Entra con Steam", p1) + paso(2, e.ok || hecho, st && !e.ok, "Pon " + MARCA + " en tu nick", p2) + paso(3, hecho, e.ok && !hecho, "Abre tu caja", p3) + '</ol>' +
      (e.err ? '<p class="cj-err" role="alert">' + esc(e.err) + '</p>' : '');
  }
  function premioHtml() {
    var c = e.premio, it = c.premio, falta = !DEMO && app.perfil() && !app.perfil().tradelink;
    var est = c.estado === "entregado" ? 'Ya te lo enviamos. ¡Que lo disfrutes!' : c.estado === "anulado" ? 'Este premio se anuló. Si crees que es un error, escríbenos por WhatsApp.' : 'Te lo enviamos por Steam. No quites <b>' + MARCA + '</b> de tu nick hasta recibirlo.';
    return '<div class="cj-premio' + (it.esp ? ' esp' : '') + (nuevos ? ' entra' : '') + '" role="status"><p class="cj-pre">' + (it.esp ? '¡Premio especial!' : '¡Te tocó!') + '</p>' + app.imgTag(it.img, "", ' width="256" height="170"') +
      '<h3>' + esc(it.n) + '</h3><p>' + esc(it.h ? it.h + ' · ' : '') + 'Inmortal</p><p class="cj-nota">' + est + '</p>' +
      (falta && c.estado === "pendiente" ? '<p class="cj-nota">Falta tu link de intercambio: sin él no podemos enviártelo.</p><button type="button" class="btn btn-yellow" data-a="miCuenta">Completar mi perfil</button>' : '<a class="btn btn-yellow" href="#comprar">Ver más items</a>') + '</div>';
  }
  function escenaHtml() {
    if (e.fase === "premio") return premioHtml();
    if (!info.comunes.length) return '<div class="cj-abrir"><h3>No quedan cajas por ahora</h3><p class="cj-ayuda">Estamos cargando más items. Vuelve pronto.</p></div>';
    var gira = e.fase === "girando", f = (conSteam() ? 0 : 1) + (e.ok ? 0 : 1);
    var ay = gira ? '' : info.quedan < 1 ? 'Se acabaron las cajas de hoy. Vuelve mañana.' : f ? (f === 1 ? 'Te falta 1 paso' : 'Te faltan 2 pasos') + ' para abrirla.' : 'Tienes 1 caja. ¡Suerte!';
    return '<div class="cj-ruleta' + (gira ? ' gira' : '') + '"><div class="cj-marca" aria-hidden="true"></div><div class="cj-tira">' + (e.tira || info.comunes.slice(0, 10)).map(function (x) { return carta(x); }).join("") + '</div></div>' +
      '<div class="cj-abrir"><button type="button" class="btn btn-yellow" data-cj="abrir"' + (abrible() && !gira && !e.ocupado ? '' : ' disabled') + '>' + (gira || e.ocupado === "abrir" ? 'Abriendo…' : 'Abrir mi caja') + '</button><p class="cj-ayuda">' + ay + '</p>' +
      (!gira && info.quedan > 0 ? '<p class="cj-quedan">Quedan ' + info.quedan + ' de ' + info.porDia + ' cajas hoy</p>' : '') + '</div>';
  }
  // El cofre lo ven los clientes cuando el admin lo prende; el admin lo ve siempre, para probarlo antes.
  function usaCofre() { return DEMO || !!info.cofre || !!(app && app.admin()); }
  function cofreSvg() {
    return '<svg class="cj-cofre-svg" viewBox="0 0 300 270" aria-hidden="true" focusable="false"><defs>' +
      '<linearGradient id="cjfOro" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffe9a8"/><stop offset=".45" stop-color="#f0b43c"/><stop offset="1" stop-color="#8f560f"/></linearGradient>' +
      '<linearGradient id="cjfMadera" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#6b3119"/><stop offset="1" stop-color="#2a0f08"/></linearGradient>' +
      '<linearGradient id="cjfTapa" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7d3a1e"/><stop offset="1" stop-color="#3a160b"/></linearGradient>' +
      '<linearGradient id="cjfAcero" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4b5670"/><stop offset="1" stop-color="#161b28"/></linearGradient>' +
      '<radialGradient id="cjfLuz" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#fff3c4"/><stop offset=".35" stop-color="#ff9a2e" stop-opacity=".9"/><stop offset="1" stop-color="#ff6a00" stop-opacity="0"/></radialGradient>' +
      '<radialGradient id="cjfRuna" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#3a0d06"/><stop offset="1" stop-color="#120405"/></radialGradient>' +
      '<filter id="cjfBrillo" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="2.6" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>' +
      '</defs>' +
      '<ellipse class="cj-cofre-sombra" cx="150" cy="252" rx="112" ry="12"/>' +
      // luz que sale de adentro (se ve al abrir)
      '<ellipse class="cj-cofre-luz" cx="150" cy="128" rx="120" ry="70" fill="url(#cjfLuz)"/>' +
      // cuerpo
      '<g class="cj-cofre-cuerpo">' +
      '<path d="M44 128 H256 L247 236 Q246 244 238 244 H62 Q54 244 53 236 Z" fill="url(#cjfMadera)" stroke="#1a0904" stroke-width="3"/>' +
      '<path d="M70 140 V236 M100 140 V238 M130 140 V238 M170 140 V238 M200 140 V238 M230 140 V236" stroke="#24100a" stroke-width="2" opacity=".55"/>' +
      '<path d="M47 160 H253 L252 174 H48 Z" fill="url(#cjfAcero)" stroke="#0c0f18" stroke-width="2"/>' +
      '<path d="M51 208 H249 L248 222 H52 Z" fill="url(#cjfAcero)" stroke="#0c0f18" stroke-width="2"/>' +
      '<path d="M47 160 H253 M51 222 H249" stroke="url(#cjfOro)" stroke-width="2.5"/>' +
      // esquineras doradas con púas
      '<path d="M44 128 H76 L70 150 H50 Z M256 128 H224 L230 150 H250 Z" fill="url(#cjfOro)" stroke="#5a3307" stroke-width="2"/>' +
      '<path d="M53 244 L51 214 L74 244 Z M247 244 L249 214 L226 244 Z" fill="url(#cjfOro)" stroke="#5a3307" stroke-width="2"/>' +
      '<path d="M46 244 l-8 10 h14 Z M254 244 l8 10 h-14 Z" fill="#c98a24" stroke="#5a3307" stroke-width="1.5"/>' +
      '<g fill="#ffe2a0" stroke="#6b3d08" stroke-width="1"><circle cx="62" cy="167" r="3"/><circle cx="238" cy="167" r="3"/><circle cx="64" cy="215" r="3"/><circle cx="236" cy="215" r="3"/><circle cx="105" cy="167" r="2.5"/><circle cx="195" cy="167" r="2.5"/><circle cx="105" cy="215" r="2.5"/><circle cx="195" cy="215" r="2.5"/></g>' +
      // medallón con las garras del tigre (rayas)
      '<path d="M150 136 L184 150 L178 196 L150 214 L122 196 L116 150 Z" fill="url(#cjfOro)" stroke="#5a3307" stroke-width="2.5"/>' +
      '<path d="M150 146 L175 156 L171 191 L150 204 L129 191 L125 156 Z" fill="url(#cjfRuna)"/>' +
      '<g class="cj-cofre-garras" filter="url(#cjfBrillo)" stroke="#ff8a1f" stroke-width="5" stroke-linecap="round" fill="none"><path d="M137 160 Q141 176 136 192"/><path d="M150 156 Q155 175 149 197"/><path d="M163 160 Q167 176 162 192"/></g>' +
      '</g>' +
      // tapa (se levanta al abrir)
      '<g class="cj-cofre-tapa">' +
      '<path d="M38 128 L42 96 Q150 30 258 96 L262 128 Z" fill="url(#cjfTapa)" stroke="#1a0904" stroke-width="3"/>' +
      '<path d="M60 92 Q150 44 240 92" stroke="#2a0f08" stroke-width="2" fill="none" opacity=".6"/><path d="M50 110 Q150 62 250 110" stroke="#2a0f08" stroke-width="2" fill="none" opacity=".5"/>' +
      '<path d="M84 74 L94 70 L100 126 L86 126 Z M216 74 L206 70 L200 126 L214 126 Z" fill="url(#cjfAcero)" stroke="#0c0f18" stroke-width="2"/>' +
      '<path d="M136 52 Q150 49 164 52 L160 126 H140 Z" fill="url(#cjfOro)" stroke="#5a3307" stroke-width="2"/>' +
      '<path d="M150 60 L156 74 L150 86 L144 74 Z" class="cj-cofre-gema" fill="#5fd4ff" stroke="#0a4a66" stroke-width="1.5" filter="url(#cjfBrillo)"/>' +
      '<path d="M32 122 H268 Q271 122 271 126 V132 Q271 135 268 135 H32 Q29 135 29 132 V126 Q29 122 32 122 Z" fill="url(#cjfOro)" stroke="#5a3307" stroke-width="2"/>' +
      '<path d="M42 96 L30 84 L46 90 Z M258 96 L270 84 L254 90 Z" fill="#e6a838" stroke="#5a3307" stroke-width="1.5"/>' +
      '</g></svg>';
  }
  function cofreHtml() {
    var prueba = !DEMO && !info.cofre;
    return '<div class="cj-dentro cj-cofre-zona"><h3>Qué puede tocarte</h3><p>Siempre sale un inmortal. Abre el cofre para ver todos los premios y sus probabilidades.</p>' +
      (prueba ? '<p class="cj-prueba">Modo prueba: solo tú ves el cofre. Los clientes ven la lista directo hasta que lo prendas en Panel admin → 📦 Caja gratis.</p>' : '') +
      '<button type="button" class="cj-cofre' + (cofre.abriendo ? ' abre' : '') + '" data-cj="cofre" aria-label="Abrir el cofre y ver los premios">' +
      '<span class="cj-cofre-rayos" aria-hidden="true"></span><span class="cj-chispas" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i></span>' + cofreSvg() + '</button>' +
      '<p class="cj-cofre-txt" aria-hidden="true">' + (cofre.abriendo ? 'Abriendo…' : 'Toca el cofre') + '</p></div>';
  }
  function dentroHtml() {
    if (!info.comunes.length) return '';
    if (usaCofre() && !cofre.abierto) return cofreHtml();
    var E = info.especiales, pe = E.length ? info.prob : 0, k = 0;
    function st() { return cofre.revela ? ' style="--i:' + Math.min(k++, 40) + '"' : ''; }
    return '<div class="cj-dentro' + (cofre.revela ? ' revela' : '') + '"><h3 tabindex="-1">Qué puede tocarte</h3><p>Siempre sale un inmortal. Estas son las probabilidades reales.</p>' +
      (E.length ? '<div class="cj-grupo"><h4>Premios especiales <span>' + pct(pe) + ' en total</span></h4><div class="cj-lista">' + E.map(function (x) { return carta(x, '<em>' + pct(pe / E.length) + '</em>', st()); }).join("") + '</div></div>' : '') +
      '<div class="cj-grupo"><h4>Inmortales <span>' + pct(1 - pe) + ' en total</span></h4><div class="cj-lista">' + info.comunes.map(function (x) { return carta(x, '', st()); }).join("") + '</div></div></div>';
  }
  function abrirCofre() {
    if (cofre.abriendo || cofre.abierto) return;
    cofre.abriendo = true;
    var b = raiz.querySelector(".cj-cofre"), t = raiz.querySelector(".cj-cofre-txt");
    if (b) b.classList.add("abre"); if (t) t.textContent = "Abriendo…";
    setTimeout(function () {
      cofre.abriendo = false; cofre.abierto = true; cofre.revela = true;
      pintar(".cj-dentro h3"); cofre.revela = false;
    }, QUIETO ? 80 : 1250);
  }
  function reglasHtml() {
    var t = info.tiktok || {}, l = [[t.ra, "TikTok de Rayas"], [t.lj, "TikTok de LitleJacob"]].filter(function (x) { return /^https:\/\/www\.tiktok\.com\/@/.test(x[0] || ""); });
    return '<div class="cj-reglas"><h3>Reglas</h3><ul><li>Una sola caja por cuenta de Steam.</li><li>Hay ' + info.porDia + ' cajas por día. Si se acaban, vuelve mañana.</li><li>Antes de enviarte el premio revisamos que sigas con ' + MARCA + ' en tu nick.</li><li>Es gratis: no tienes que comprar ni recargar nada.</li></ul>' +
      (l.length ? '<div class="cj-tk"><p>Mira nuestros lives y novedades (opcional, no cambia tu caja):</p><div class="cj-botones">' + l.map(function (x) { return '<a class="btn btn-ghost btn-sm" href="' + esc(x[0]) + '" target="_blank" rel="noopener">' + x[1] + '</a>'; }).join("") + '</div></div>' : '') + '</div>';
  }
  function demoHtml() {
    function b(a, t, on) { return '<button type="button" data-cj="' + a + '"' + (on == null ? '' : ' aria-pressed="' + on + '"') + '>' + t + '</button>'; }
    return '<div class="cj-demo" role="group" aria-label="Controles de la vista previa"><b>Vista previa</b><span>Con datos de ejemplo. Los clientes no ven esta barra.</span><div>' +
      b("dNick", "Simular nick con " + MARCA, demo.nick !== "Juancho") + b("dEsp", "Forzar premio especial", demo.especial) + b("dReset", "Empezar de nuevo") + '</div></div>';
  }
  function pintar(foco) {
    if (!raiz) return;
    var cab = (DEMO ? demoHtml() : '') + '<div class="sec-title"><h2><span class="t1">Caja</span> <span>gratis</span></h2><p>Lleva ' + MARCA + ' en tu nick de Steam y abre una caja con un inmortal de Dota 2.</p></div>', c;
    if (!info) c = errInfo ? '<div class="cj-aviso"><p role="alert">' + esc(errInfo) + '</p><button type="button" class="btn btn-ghost btn-sm" data-cj="reintentar">Intentar de nuevo</button></div>' : '<div class="cj-aviso"><p>Cargando la caja…</p></div>';
    else if (!info.activa) c = '<div class="cj-aviso"><p>La caja gratis está cerrada por ahora.</p>' + (app.admin() ? '<p>Solo tú ves esta página. Préndela en Panel admin → 📦 Caja gratis.</p>' : '') + '</div>';
    else c = '<div class="cj-main"><div class="cj-izq">' + pasosHtml() + '</div><div class="cj-escena">' + escenaHtml() + '</div></div>' + dentroHtml() + reglasHtml();
    raiz.innerHTML = cab + c;
    app.hidratar();
    if (foco) { var f = raiz.querySelector(foco); if (f) f.focus({ preventScroll: true }); }
  }

  /* ---------- abrir ---------- */
  function terminar() { reloj = 0; e.fase = "premio"; nuevos = true; pintar(); nuevos = false; }
  function girar(res) {
    var GANA = 38, i, E = info.especiales, C = info.comunes;
    e.premio = res; e.tira = [];
    // El relleno sale con las mismas probabilidades que la caja: no se arma un "casi ganas".
    for (i = 0; i < GANA + 6; i++) e.tira.push(i === GANA ? res.premio : E.length && Math.random() < info.prob ? alAzar(E) : alAzar(C));
    e.fase = "girando"; pintar();
    var caja = raiz.querySelector(".cj-ruleta"), t = raiz.querySelector(".cj-tira"), g = t.children[GANA], x = g.offsetLeft + g.offsetWidth / 2 - caja.clientWidth / 2;
    if (caja.scrollIntoView && caja.getBoundingClientRect().bottom > innerHeight) caja.scrollIntoView({ block: "center", behavior: QUIETO ? "auto" : "smooth" });
    if (!QUIETO) { t.getBoundingClientRect(); t.style.transition = "transform 5.5s cubic-bezier(.12,.75,.12,1)"; }
    t.style.transform = "translateX(" + -x + "px)";
    // El premio sale cuando la ruleta de verdad se detuvo (en una PC lenta puede tardar más). El reloj largo es solo por si el navegador no avisa.
    function freno(ev) { if (ev.target !== t || e.fase !== "girando") return; clearTimeout(reloj); reloj = setTimeout(terminar, 700); }
    t.addEventListener("transitionend", freno); t.addEventListener("transitioncancel", freno);
    reloj = setTimeout(terminar, QUIETO ? 900 : 10000);
  }
  function abrir() {
    e.ocupado = "abrir"; e.err = ""; pintar();
    pedir({ accion: "abrir" }).then(function (j) {
      e.ocupado = ""; info.quedan = Math.max(0, info.quedan - (j.ya ? 0 : 1));
      if (j.ya) { e.premio = j; e.fase = "premio"; pintar(); } else girar(j);
    }).catch(function (x) { e.ocupado = ""; e.err = app.errSimple(x && x.message); if (/nick/.test(e.err)) e.ok = false; pintar(); quien = null; cargar(); });
  }
  function verificar() {
    e.ocupado = "nick"; e.err = ""; pintar();
    pedir({ accion: "verificar" }).then(function (j) {
      e.ocupado = ""; e.nick = j.nick; e.ok = j.tiene;
      if (!j.tiene) e.err = 'En Steam todavía te llamas "' + j.nick + '". Agrega ' + MARCA + ', guarda y espera un minuto antes de verificar otra vez.';
      pintar(j.tiene ? "[data-cj=abrir]" : "[data-cj=nick]");
    }).catch(function (x) { e.ocupado = ""; e.err = app.errSimple(x && x.message); pintar("[data-cj=nick]"); });
  }
  function clic(ev) {
    var b = ev.target.closest && ev.target.closest("[data-cj]"); if (!b || b.disabled) return;
    var a = b.getAttribute("data-cj");
    if (a === "steam") {
      if (DEMO) { demo.steam = true; cargar(); return; }
      try { sessionStorage.setItem(VOLVER, "1"); } catch (x) { /* vuelve al inicio */ }
      app.steam(!!app.sesion());
    }
    else if (a === "copiar") { e.copiado = true; try { navigator.clipboard.writeText(MARCA).catch(function () { }); } catch (x) { /* sin permiso */ } pintar("[data-cj=copiar]"); }
    else if (a === "nick") verificar();
    else if (a === "abrir") abrir();
    else if (a === "cofre") abrirCofre();
    else if (a === "reintentar") { cargar(); pintar(); }
    else if (a === "dNick") { demo.nick = demo.nick === "Juancho" ? "Juancho " + MARCA : "Juancho"; pintar(); }
    else if (a === "dEsp") { demo.especial = !demo.especial; pintar(); }
    else if (a === "dReset") { clearTimeout(reloj); demo = { steam: false, nick: "Juancho", caja: null, especial: false }; cofre = { abierto: false, abriendo: false, revela: false }; e = nuevo(); cargar(); }
  }

  /* ---------- pestaña del panel admin ---------- */
  var A = { cfg: null, cajas: [], hoy: 0, msg: "", ok: false, cargando: false, guardando: false, ver: "pendiente", nicks: {}, buscar: "" };
  function admCargar(sinCfg) {
    A.cargando = true;
    pedir({ accion: "admin" }).then(function (j) { A.cargando = false; if (!sinCfg || !A.cfg) { A.cfg = j.config; A.cfg.probTxt = String(Math.round(j.config.prob * 10000) / 100); } A.cajas = j.cajas; A.hoy = j.hoy; app.render(); })
      .catch(function (x) { A.cargando = false; A.ok = false; A.msg = /Failed to fetch|NetworkError/i.test(String(x && x.message)) ? "El servicio de la caja todavía no está desplegado o no hay internet." : app.errSimple(x && x.message); app.render(); });
  }
  var MAX_SEL = { comunes: 60, especiales: 10 };
  // Saca de la caja los items que ya no existen en el catálogo: no se ven en la lista y no se podrían desmarcar.
  function admLimpiar() {
    var l = app.items(); if (!A.cfg || !l || !l.length) return;
    var hay = {}; l.forEach(function (i) { hay[i.id] = true; });
    ["comunes", "especiales"].forEach(function (k) { A.cfg[k] = A.cfg[k].filter(function (id) { return hay[id]; }); });
  }
  // Contador "Llevas 7 de 10": se ve debajo de cada lista y junto a Guardar, y cambia en cada clic.
  function cuentaTxt(s) {
    var n = A.cfg[s].length, max = MAX_SEL[s], f = n > max ? "pasado" : n === max ? "lleno" : "";
    var t = n > max ? "Tienes " + n + " " + s + " marcados: desmarca " + (n - max) + " (máximo " + max + ")."
      : n === max ? "✓ Llegaste al máximo: " + n + " de " + max + " " + s + "."
      : "Llevas " + n + " de " + max + " " + s + " · puedes marcar " + (max - n) + " más.";
    return { t: t, f: f };
  }
  function cuentaHtml(s) { var c = cuentaTxt(s); return '<p class="cja-cuenta' + (c.f ? ' ' + c.f : '') + '" data-cja-cuenta="' + s + '" aria-live="polite">' + esc(c.t) + '</p>'; }
  function cuentaPintar(s) {
    var c = cuentaTxt(s), l = document.querySelectorAll('[data-cja-cuenta="' + s + '"]');
    for (var i = 0; i < l.length; i++) { l[i].textContent = c.t; l[i].className = "cja-cuenta" + (c.f ? " " + c.f : ""); }
    var h = document.getElementById("cja-n-" + s); if (h) h.textContent = A.cfg[s].length;
  }
  function admCandidatos(espe) {
    var c = A.cfg, tope = Number(c.tope) || 0, sel = espe ? c.especiales : c.comunes;
    return app.items().filter(function (i) {
      if (sel.indexOf(i.id) >= 0) return true;
      return i.activo && i.stock > 0 && /inmortal|immortal/i.test(i.rareza) && (espe ? i.precio > tope && i.precio >= 3 && i.precio <= 10 : i.precio > 0 && i.precio <= tope);
    }).sort(function (a, b) { return a.nombre.localeCompare(b.nombre); });
  }
  function admLista(espe) {
    var sel = espe ? A.cfg.especiales : A.cfg.comunes, l = admCandidatos(espe);
    return '<div class="cja-items">' + (l.map(function (i) {
      return '<label class="cja-it"><input type="checkbox" data-cja-sel="' + (espe ? 'especiales' : 'comunes') + '" value="' + esc(i.id) + '"' + (sel.indexOf(i.id) >= 0 ? ' checked' : '') + '>' + app.imgTag(i.img, "", ' loading="lazy" width="54" height="36"') + '<span><b>' + esc(i.nombre) + '</b><small>' + sol(i.precio) + ' · stock ' + i.stock + (i.stock < 1 ? ' (no sale)' : '') + '</small></span></label>';
    }).join("") || '<p class="hint">No hay inmortales con stock en ese precio.</p>') + '</div>';
  }
  function prom(ids) { var p = app.items().filter(function (i) { return ids.indexOf(i.id) >= 0 && i.stock > 0; }).map(function (i) { return i.precio; }); return p.length ? p.reduce(function (a, b) { return a + b; }, 0) / p.length : 0; }
  function costoTxt() {
    var p = (Number(String(A.cfg.probTxt).replace(",", ".")) || 0) / 100, ce = prom(A.cfg.especiales); if (!ce) p = 0;
    return 'Si se abren todas, son unos <b>' + sol((prom(A.cfg.comunes) * (1 - p) + ce * p) * (Number(A.cfg.porDia) || 0)) + '</b> por día a precio de tu tienda.';
  }
  function campo(k, t, tipo) { return '<div class="field"><label for="cja-' + k + '">' + t + '</label><input id="cja-' + k + '" data-cja-f="' + k + '" ' + (tipo || 'type="text"') + ' value="' + esc(A.cfg[k]) + '"></div>'; }
  function adminHtml() {
    if (!A.cfg) {
      if (!A.cargando && !A.msg) admCargar();
      return '<div class="grp"><p class="hint">' + (A.msg ? esc(A.msg) : 'Cargando la caja…') + '</p>' + (A.msg ? '<div class="fbtns"><button type="button" class="btn btn-ghost btn-sm" data-cja="recargar">↻ Intentar de nuevo</button></div>' : '') + '</div>';
    }
    app.cargarItems(); admLimpiar();
    var c = A.cfg, pend = A.cajas.filter(function (x) { return x.estado === "pendiente"; }), l = A.ver === "pendiente" ? pend : A.cajas;
    return '<div class="grp"><h3>Caja gratis</h3><label class="chk"><input type="checkbox" data-cja-f="activa"' + (c.activa ? ' checked' : '') + '> Mostrar la caja gratis a los clientes de Rayas</label>' +
      '<label class="chk"><input type="checkbox" data-cja-f="cofre"' + (c.cofre ? ' checked' : '') + '> Mostrar el cofre de Dota 2 a los clientes (lo tocan para ver los premios)</label><p class="hint">Apagado: solo tú ves el cofre para probarlo; los clientes ven la lista de premios directo.</p>' +
      '<p class="hint">Hoy se abrieron <b>' + A.hoy + '</b>. <span id="cja-costo">' + costoTxt() + '</span></p>' +
      campo("porDia", "Cajas por día", 'type="number" min="1" max="300" step="1"') + campo("probTxt", "Probabilidad de los especiales, en total (%)", 'type="text" inputmode="decimal"') + campo("tope", "Precio máximo de los comunes (S/)", 'type="number" min="0.1" max="2" step="0.1"') +
      campo("tiktokRa", "TikTok de Rayas (opcional, ej. @usuario)") + campo("tiktokLj", "TikTok de LitleJacob (opcional)") + '</div>' +
      '<div class="grp"><h3>Comunes (<span id="cja-n-comunes">' + c.comunes.length + '</span>)</h3><p class="hint">Todos salen con la misma probabilidad. Máximo 60. El que se queda sin stock deja de salir solo.</p><div class="fbtns"><button type="button" class="btn btn-ghost btn-sm" data-cja="todos">Marcar todos</button><button type="button" class="btn btn-ghost btn-sm" data-cja="ninguno">Quitar todos</button></div>' + admLista(false) + cuentaHtml("comunes") + '</div>' +
      '<div class="grp"><h3>Especiales (<span id="cja-n-especiales">' + c.especiales.length + '</span>/10)</h3><p class="hint">Inmortales de S/ 3 a S/ 10. Máximo 10. Se reparten la probabilidad de arriba.</p>' + admLista(true) + cuentaHtml("especiales") + '</div>' +
      '<div class="grp">' + cuentaHtml("especiales") + '<div class="fbtns"><button type="button" class="btn btn-yellow" data-cja="guardar"' + (A.guardando ? ' disabled' : '') + '>' + (A.guardando ? 'Guardando…' : 'Guardar caja') + '</button></div>' + (A.msg ? '<p class="hint" role="' + (A.ok ? 'status' : 'alert') + '" style="color:var(--' + (A.ok ? 'ok' : 'danger') + ')">' + esc(A.msg) + '</p>' : '') + '</div>' +
      '<div class="grp"><h3>Premios</h3><div class="subtabs" role="tablist"><button type="button" class="chip" role="tab" data-cja="ver" data-v="pendiente" aria-selected="' + (A.ver === "pendiente") + '">Por entregar (' + pend.length + ')</button><button type="button" class="chip" role="tab" data-cja="ver" data-v="todos" aria-selected="' + (A.ver !== "pendiente") + '">Todos (' + A.cajas.length + ')</button></div>' +
      '<div class="bn-cjs">' + (l.map(admCaja).join("") || '<p class="hint">' + (A.ver === "pendiente" ? 'No hay premios por entregar.' : 'Todavía nadie abrió una caja.') + '</p>') + '</div><div class="fbtns"><button type="button" class="btn btn-ghost btn-sm" data-cja="recargar">↻ Actualizar</button></div></div>';
  }
  function admCaja(x) {
    var w = String(x.whatsapp || "").replace(/\D/g, ""), n = A.nicks[x.id], tl = /^https:\/\/steamcommunity\.com\/tradeoffer\/new\/\?/.test(x.tradelink) ? x.tradelink : "";
    function b(a, t, cls) { return '<button type="button" class="btn ' + (cls || 'btn-ghost') + ' btn-sm" data-cja="' + a + '" data-id="' + esc(x.id) + '">' + t + '</button>'; }
    return '<div class="bn-cj"><div><b>' + (x.especial ? '⭐ ' : '') + esc(x.item.n) + ' · ' + sol(x.item.p) + '</b><small>' + esc(x.nombre || "Cliente") + ' · en Steam: <a href="https://steamcommunity.com/profiles/' + esc(x.id) + '" target="_blank" rel="noopener">' + esc(x.nick) + '</a>' + (w ? ' · <a href="https://wa.me/' + w + '" target="_blank" rel="noopener">WhatsApp</a>' : '') + (tl ? ' · <a href="' + esc(tl) + '" target="_blank" rel="noopener">Enviar trade</a>' : ' · sin link de intercambio') + '</small>' +
      '<small>' + esc(x.creado ? new Date(x.creado).toLocaleString("es-PE", { dateStyle: "short", timeStyle: "short" }) : "") + ' · ' + esc(x.estado) + (x.limitada ? ' · cuenta de Steam limitada' : '') + '</small>' +
      (x.tradeOtro ? '<small class="cja-mal">Ojo: su link de intercambio es de otra cuenta de Steam.</small>' : '') +
      (n ? '<small class="' + (n.tiene ? 'cja-bien' : 'cja-mal') + '">' + (n.err ? esc(n.err) : n.tiene ? '✓ Sigue con el nick: ' + esc(n.nick) : '✕ Ya no lo tiene. Se llama: ' + esc(n.nick)) + '</small>' : '') + '</div>' +
      '<div class="bn-cod-b">' + (x.estado === "pendiente" ? b("nick", "Revisar nick") + b("entregado", "✔ Entregado", "btn-yellow") + b("anulado", A.seguro === x.id ? "¿Seguro? Toca otra vez" : "Anular") : x.estado === "entregado" ? b("pendiente", "↺ Pendiente") : '') + '</div></div>';
  }
  function admGuardar() {
    admLimpiar();
    var c = A.cfg, p = Number(String(c.probTxt).replace(",", "."));
    if (c.especiales.length > MAX_SEL.especiales) { A.ok = false; A.msg = "Tienes " + c.especiales.length + " especiales marcados. Desmarca " + (c.especiales.length - MAX_SEL.especiales) + " (máximo 10)."; app.render(); return; }
    A.guardando = true; A.msg = ""; app.render();
    pedir({ accion: "guardar", config: { activa: c.activa, cofre: c.cofre === true, porDia: Number(c.porDia), prob: String(c.probTxt).trim() === "" ? NaN : Math.round(p * 100) / 10000, tope: Number(c.tope), comunes: c.comunes, especiales: c.especiales, tiktokLj: c.tiktokLj, tiktokRa: c.tiktokRa } })
      .then(function (j) { A.cfg = Object.assign(j.config, { probTxt: String(Math.round(j.config.prob * 10000) / 100) }); activa = j.config.activa; info = null; quien = null; A.ok = true; A.msg = j.config.activa ? "Guardado. La caja ya se ve en Rayas." : "Guardado. La caja está apagada."; })
      .catch(function (x) { A.ok = false; A.msg = app.errSimple(x && x.message); }).then(function () { A.guardando = false; app.render(); });
  }
  document.addEventListener("click", function (ev) {
    var b = ev.target.closest && ev.target.closest("[data-cja]"); if (!b || b.disabled) return;
    var a = b.getAttribute("data-cja"), id = b.getAttribute("data-id");
    if (a !== "anulado") A.seguro = null;
    if (a === "guardar") admGuardar();
    else if (a === "todos") { A.cfg.comunes = admCandidatos(false).filter(function (i) { return i.stock > 0; }).map(function (i) { return i.id; }).slice(0, 60); app.render(); }
    else if (a === "ninguno") { A.cfg.comunes = []; app.render(); }
    else if (a === "ver") { A.ver = b.getAttribute("data-v"); app.render(); }
    else if (a === "recargar") { A.msg = ""; admCargar(true); app.render(); }
    else if (a === "nick") { b.disabled = true; b.textContent = "Revisando…"; pedir({ accion: "nick", id: id }).then(function (j) { A.nicks[id] = j; }).catch(function (x) { A.nicks[id] = { err: app.errSimple(x && x.message) }; }).then(function () { app.render(); }); }
    else if (a === "anulado" && A.seguro !== id) { A.seguro = id; app.render(); }
    else { A.seguro = null; b.disabled = true; pedir({ accion: "entrega", id: id, estado: a }).then(function () { admCargar(true); }).catch(function (x) { A.ok = false; A.msg = app.errSimple(x && x.message); app.render(); }); }
  });
  document.addEventListener("input", function (ev) {
    var t = ev.target, k = t.getAttribute && t.getAttribute("data-cja-f"), s = t.getAttribute && t.getAttribute("data-cja-sel"); if (!A.cfg || !k && !s) return;
    if (k) A.cfg[k] = t.type === "checkbox" ? t.checked : t.value;
    else {
      A.cfg[s] = A.cfg[s].filter(function (x) { return x !== t.value; });
      if (t.checked && A.cfg[s].length >= MAX_SEL[s]) { t.checked = false; A.ok = false; A.msg = "Máximo " + MAX_SEL[s] + " " + s + ". Desmarca otro primero."; app.render(); return; }
      if (t.checked) A.cfg[s].push(t.value);
      cuentaPintar(s);
    }
    var c = document.getElementById("cja-costo"); if (c) c.innerHTML = costoTxt();
  });

  /* ---------- conexión con app.js ---------- */
  window.cajaGratis = {
    visible: function () { return activa; },
    // app.js entrega lo que hace falta: sesion(), token(), perfil(), admin(), steam(vincular), imgTag, hidratar, items(), cargarItems(), errSimple, render
    iniciar: function (x) {
      app = x;
      if (DEMO) { var s = document.createElement("script"); s.src = "caja-demo.js?v=1"; s.onload = function () { app.render(); }; document.head.appendChild(s); return; }
      fetch(URL_ON).then(function (r) { return r.ok ? r.json() : null; }).then(function (d) { var a = !!(d && d.fields && d.fields.activa && d.fields.activa.booleanValue); if (a !== activa) { activa = a; app.render(); if (a && location.hash === "#caja-gratis") scrollTo(0, 0); } }).catch(function () { /* sin conexión: queda oculta */ });
    },
    volver: function () { try { var v = sessionStorage.getItem(VOLVER); sessionStorage.removeItem(VOLVER); return !!v; } catch (x) { return false; } },
    adminHtml: adminHtml,
    montar: function (vista) {
      var hueco = vista === "caja" && app && document.getElementById("cajaSlot"); if (!hueco || DEMO && !window.CAJA_DEMO) return;
      if (!raiz) { raiz = document.createElement("div"); raiz.className = "cj"; raiz.addEventListener("click", clic); }
      hueco.appendChild(raiz);
      if (quien !== sesionId()) { if (quien !== null) { clearTimeout(reloj); e = nuevo(); } cargar(); }
      if (e.fase !== "girando") pintar();
    }
  };
})();
