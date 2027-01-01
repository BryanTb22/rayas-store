(function () {
  "use strict";

  /* ================= Firebase (mismo proyecto que LitleJacob Store) ================= */
  var FB = { apiKey: "AIzaSyDbyLi7IK3ikwUp7A0VzRRqPucqRXPpL3E", projectId: "litlejacob-store" };
  var DOC_URL = "https://firestore.googleapis.com/v1/projects/" + FB.projectId + "/databases/(default)/documents/rayas/estado";
  var TD = window.TIENDA || { id: "rayas", nombre: "Rayas Store", nombreMayus: "RAYAS STORE", dominio: "rayas.trade", logo: "img/logo-v2.webp", correoPrueba: "prueba.rayas.trade", esLJ: false, otra: { id: "litlejacob" }, claves: { sesion: "rayas_admin_ses", carro: "rayas_carro_v1", items: "rayas_items_guardados_v2", mmCostos: "rayas_mm_costos" } }; // ajustes de la tienda (tienda.js)
  var SES_KEY = TD.claves.sesion;
  var ADMIN_UID = "eLEZkdXiG5b0PpxHQCCei8D0Qxy1";
  var BASE = "https://firestore.googleapis.com/v1/projects/" + FB.projectId + "/databases/(default)/documents/";

  /* ================= Pagos (Culqi) =================
     culqiPk = llave PÚBLICA de Culqi (pk_test_… para probar, pk_live_… para cobrar de verdad).
     Mientras esté vacía, la página NO muestra el pago y sigue pidiendo saldo por WhatsApp.
     Los precios de aquí son solo para mostrarlos: el cobro real usa functions/packs.js. */
  var PAGOS = {
    culqiPk: "pk_test_iK8JCBNB6dJmRlUZ",
    // El pago lo prende/apaga el admin en el panel (Textos y contactos → "Cobrar con Culqi").
    // Con ?pagotest=1 en la dirección se ve siempre, para probar sin prender el interruptor.
    min: 3, max: 500, minYape: 6,   // monto libre (solo para mostrar; el servidor valida lo mismo en functions/packs.js)
    url: "https://us-central1-" + FB.projectId + ".cloudfunctions.net/cobrar",
    urlOrden: "https://us-central1-" + FB.projectId + ".cloudfunctions.net/crearOrden",
    urlParticipar: "https://us-central1-" + FB.projectId + ".cloudfunctions.net/participarRifa",
    urlProbarCorreos: "https://us-central1-" + FB.projectId + ".cloudfunctions.net/probarCorreos",
    urlItemSteam: "https://us-central1-" + FB.projectId + ".cloudfunctions.net/itemSteam",
    urlPreciosSteam: "https://us-central1-" + FB.projectId + ".cloudfunctions.net/preciosSteam",
    urlSteamIniciar: "https://us-central1-" + FB.projectId + ".cloudfunctions.net/steamIniciar",
    urlVenta: "https://us-central1-" + FB.projectId + ".cloudfunctions.net/venta",
    js: "https://checkout.culqi.com/js/v4"
  };
  var PACKS_UI = [
    { id: "p10", soles: 10, base: 10 },
    { id: "p20", soles: 20, base: 20 },
    { id: "p50", soles: 50, base: 50 },
    { id: "p100", soles: 100, base: 100 }
  ];
  // Comisión de Culqi a cargo del comprador (misma fórmula que functions/packs.js; el servidor es quien cobra).
  var COM = { pct: 0.0399, fijoUsd: 0.20, tc: 3.85, igv: 0 };
  function totalTarjeta(soles) { var k = 1 + COM.igv; var t = (soles + COM.fijoUsd * COM.tc * k) / (1 - COM.pct * k); return Math.ceil(t * 100 - 1e-9) / 100; }
  function fmtSol(n) { return (Math.round(n * 100) / 100).toFixed(2).replace(/\.00$/, ""); }
  function bajarQr(img) {
    try {
      var src = img && img.getAttribute("src"); if (!src || !/^(data:image\/|blob:)/.test(src)) return false;
      var a = document.createElement("a"); a.href = src; a.download = "yape-qr.png"; a.rel = "noopener";
      document.body.appendChild(a); a.click(); a.remove(); return true;
    } catch (e) { return false; }
  }
  function yapeOn() { var y = estado.yape; return !!(y && (y.qr || y.numero)); }
  function recargaOn() { return pagosOn() || yapeOn() || yapeAutoOn(); }
  function yapeAutoOn() { return !TD.esLJ && !!(estado.yape && estado.yape.auto); }   // recarga automática con Yape (solo Rayas)
  function pagosOn() { return !!PAGOS.culqiPk && (!!(estado.pagos && estado.pagos.culqi) || /[?&]pagotest=1(&|$)/.test(location.search)); }

  function leerSesion() { try { return JSON.parse(localStorage.getItem(SES_KEY) || "null"); } catch (e) { return null; } }
  function guardarSesion(s) { try { if (s) localStorage.setItem(SES_KEY, JSON.stringify(s)); else localStorage.removeItem(SES_KEY); } catch (e) { /* sin almacenamiento */ } }

  function login(email, pass) {
    return fetch("https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=" + encodeURIComponent(FB.apiKey), {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: email, password: pass, returnSecureToken: true })
    }).then(function (r) { return r.json(); }).then(function (j) {
      if (!j.idToken) throw new Error((j.error && j.error.message) || "LOGIN_FAILED");
      var s = { id: j.idToken, ref: j.refreshToken, exp: Date.now() + (Number(j.expiresIn) || 3600) * 1000 - 60000, email: j.email, uid: j.localId };
      guardarSesion(s); return s;
    });
  }
  function registrar(email, pass) {
    return fetch("https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=" + encodeURIComponent(FB.apiKey), {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: email, password: pass, returnSecureToken: true })
    }).then(function (r) { return r.json(); }).then(function (j) {
      if (!j.idToken) throw new Error((j.error && j.error.message) || "SIGNUP_FAILED");
      var s = { id: j.idToken, ref: j.refreshToken, exp: Date.now() + (Number(j.expiresIn) || 3600) * 1000 - 60000, email: j.email, uid: j.localId };
      guardarSesion(s); return s;
    });
  }

  /* ================= Entrar con Google ================= */
  var GOOGLE_CLIENT_ID = "547624378539-m3dct3sir3r9vbe51hm6q1ojejg1i14q.apps.googleusercontent.com";
  function loginGoogle(cred) {
    return fetch("https://identitytoolkit.googleapis.com/v1/accounts:signInWithIdp?key=" + encodeURIComponent(FB.apiKey), {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ postBody: "id_token=" + cred + "&providerId=google.com", requestUri: location.origin, returnIdpCredential: true, returnSecureToken: true })
    }).then(function (r) { return r.json(); }).then(function (j) {
      if (!j.idToken) throw new Error((j.error && j.error.message) || "LOGIN_FAILED");
      var s = { id: j.idToken, ref: j.refreshToken, exp: Date.now() + (Number(j.expiresIn) || 3600) * 1000 - 60000, email: j.email, uid: j.localId };
      guardarSesion(s); return s;
    });
  }
  var gsiCarga = null;
  function montarGoogle() {
    var el = document.getElementById("g-btn");
    if (!el || !GOOGLE_CLIENT_ID) return;
    if (!gsiCarga) gsiCarga = new Promise(function (ok, no) {
      var sc = document.createElement("script"); sc.src = "https://accounts.google.com/gsi/client"; sc.async = true;
      sc.onload = ok; sc.onerror = function () { gsiCarga = null; no(); }; document.head.appendChild(sc);
    });
    gsiCarga.then(function () {
      var el2 = document.getElementById("g-btn"); if (!el2 || !window.google) return;
      window.google.accounts.id.initialize({ client_id: GOOGLE_CLIENT_ID, callback: function (resp) {
        cuenta.msg = "Entrando con Google…"; cuenta.msgTipo = ""; render();
        loginGoogle(resp.credential).then(trasEntrar).catch(function (e) {
          cuenta.msg = "No se pudo entrar con Google. " + errSimple(e && e.message); cuenta.msgTipo = "err"; render();
        });
      } });
      window.google.accounts.id.renderButton(el2, { theme: "filled_black", size: "large", shape: "pill", text: "continue_with", locale: "es", width: 320 });
    }).catch(function () { /* sin conexión con Google */ });
  }
  /* ================= Entrar con Steam (OpenID; lo verifica la función steamCallback del servidor) ================= */
  var STEAM_LOGO = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="currentColor" d="M12 2a10 10 0 0 0-9.96 9.1l5.35 2.2a2.8 2.8 0 0 1 1.6-.5h.15l2.38-3.45v-.05a3.75 3.75 0 1 1 3.75 3.75h-.09l-3.4 2.43a2.8 2.8 0 0 1-5.55.45L2.3 14.3A10 10 0 1 0 12 2zm-4.9 14.5-1.2-.5a2.1 2.1 0 0 0 4-.75 2.1 2.1 0 0 0-2.8-2l1.24.5a1.55 1.55 0 1 1-1.24 2.75zm8.9-5.1a2.5 2.5 0 1 0-2.5-2.5 2.5 2.5 0 0 0 2.5 2.5zm0-.95a1.55 1.55 0 1 1 1.55-1.55 1.55 1.55 0 0 1-1.55 1.55z"/></svg>';
  var steamPre = null;   // datos que trae Steam para sugerir en "Completa tu perfil": { sid, nom }
  function btnSteam() { return '<button type="button" class="sbtn" data-a="steamEntrar">' + STEAM_LOGO + '<span>Entrar con Steam</span></button>'; }
  // signInWithCustomToken NO devuelve localId: el uid sale del propio token de sesión.
  function uidDeJwt(t) { try { var p = JSON.parse(atob(String(t).split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))); return p.user_id || p.sub || null; } catch (e) { return null; } }
  function steamIr(vincular) {
    var enviar = function (tk) {
      var h = { "Content-Type": "application/json" }; if (tk) h.Authorization = "Bearer " + tk;
      return fetch(PAGOS.urlSteamIniciar, { method: "POST", headers: h, body: JSON.stringify({ origen: location.origin, ruta: location.pathname }) })
        .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok || !j.url) throw new Error(j.error || "No se pudo conectar con Steam."); return j.url; }); });
    };
    cuenta.msg = "Abriendo Steam…"; cuenta.msgTipo = ""; render();
    (vincular ? token() : Promise.resolve(null)).then(enviar).then(function (url) { location.href = url; }).catch(function (e) {
      cuenta.msg = (e && e.message === "NO_SESSION") ? "Tu sesión venció. Vuelve a entrar." : ((e && e.message) || "No se pudo conectar con Steam. Intenta de nuevo."); cuenta.msgTipo = "err"; render();
    });
  }
  function leerHashSteam() {
    var h = String(location.hash || "").replace(/^#/, ""); if (!/(^|&)(steamtoken|steam|steamerror)=/.test(h)) return null;
    var o = {}; h.split("&").forEach(function (kv) { var i = kv.indexOf("="); if (i > 0) { try { o[kv.slice(0, i)] = decodeURIComponent(kv.slice(i + 1)); } catch (e) { /* ignorar */ } } });
    return o;
  }
  // Al volver de Steam: canjea el token por una sesión (misma estructura que el login normal) y limpia la dirección.
  function steamAlCargar() {
    var o = leerHashSteam(); if (!o) return false;
    try { history.replaceState(null, "", location.pathname + location.search); } catch (e) { /* nada */ }
    if (o.steamerror) { cuenta.modo = "login"; cuenta.msg = o.steamerror.slice(0, 160); cuenta.msgTipo = "err"; render(); return true; }
    var aCaja = !!(window.cajaGratis && window.cajaGratis.volver());   // salió a Steam desde la Caja gratis: vuelve ahí
    if (aCaja) try { history.replaceState(null, "", location.pathname + location.search + "#caja-gratis"); } catch (e) { /* nada */ }
    if (o.steam === "ok" && aCaja) { render(); cargarPerfil(); return true; }
    if (o.steam === "ok") { cuenta.modo = "perfil"; cuenta.irTab = "seg"; cuenta.msg = "✔ Steam vinculado a tu cuenta."; cuenta.msgTipo = "ok"; render(); cargarPerfil().then(function () { cuenta.msg = "✔ Steam vinculado a tu cuenta."; cuenta.msgTipo = "ok"; render(); }); return true; }
    if (!o.steamtoken) return false;
    steamPre = { sid: String(o.sid || "").replace(/\D/g, ""), nom: String(o.nom || "").slice(0, 40), av: imgSteamOk(o.av) ? String(o.av) : "", pa: String(o.pa || "").replace(/[<>\u0000-\u001f]/g, "").slice(0, 60), pu: o.pu === "1" ? true : (o.pu === "0" ? false : null) };
    cuenta.modo = "login"; cuenta.msg = "Entrando con Steam…"; cuenta.msgTipo = ""; render();
    fetch("https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=" + encodeURIComponent(FB.apiKey), {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token: o.steamtoken, returnSecureToken: true })
    }).then(function (r) { return r.json(); }).then(function (j) {
      if (!j.idToken) throw new Error((j.error && j.error.message) || "LOGIN_FAILED");
      guardarSesion({ id: j.idToken, ref: j.refreshToken, exp: Date.now() + (Number(j.expiresIn) || 3600) * 1000 - 60000, email: "", uid: j.localId || uidDeJwt(j.idToken) });
      trasEntrar();
    }).catch(function (e) { cuenta.modo = "login"; cuenta.msg = "No se pudo entrar con Steam. " + errSimple(e && e.message); cuenta.msgTipo = "err"; render(); });
    return true;
  }
  // ID de Steam vinculado: del perfil o, si es una cuenta recién creada con Steam, del token.
  function steamVinculado() {
    var p = cuenta.perfil; if (p && p.steamId) return p.steamId;
    var s = leerSesion(); if (!s || !s.id) return "";
    try { var c = JSON.parse(atob(s.id.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))); return String(c.steamId || ""); } catch (e) { return ""; }
  }
  function steamVinculoHtml() {
    var v = steamVinculado();
    return '<div class="grp steamlink"><h3>Steam</h3>' + (v
      ? '<p class="hint" style="color:var(--ok)">✔ Steam vinculado (ID ' + esc(v) + '). Ya puedes entrar con el botón «Entrar con Steam».</p>'
      : '<p class="hint">Vincula tu Steam y entra con un clic, sin contraseña. No pierdes tu saldo.</p><button type="button" class="sbtn" data-a="steamVincular">' + STEAM_LOGO + '<span>Vincular mi Steam</span></button>') + '</div>';
  }
  function btnGoogle() { return (GOOGLE_CLIENT_ID ? '<div id="g-btn" class="gbtn"></div>' : "") + btnSteam() + '<div class="gsep"><span>o con tu correo</span></div>'; }
  function crearPerfil(ses, d) {
    var campos = {
      nombre: { stringValue: d.nombre }, whatsapp: { stringValue: d.whatsapp },
      email: { stringValue: d.email }, tradelink: { stringValue: d.tradelink }, steam: { stringValue: d.steam || "" }, creditos: { integerValue: "0" }, creado: { timestampValue: new Date().toISOString() }
    };
    // Las reglas de Firestore solo aceptan estos campos al crear la cuenta. La foto, el país y el enlace de Steam
    // los guarda el servidor (steamCallback) la próxima vez que la persona entre con Steam.
    return fsPedir("rayas_users/" + encodeURIComponent(ses.uid) + "?currentDocument.exists=false", {
      method: "PATCH",
      body: JSON.stringify({ fields: campos })
    }).then(function (r) { if (!r.ok) throw new Error("PERFIL_" + r.status); });
  }
  function uidSesion() {
    var s = leerSesion();
    if (!s) return null;
    if (s.uid) return s.uid;
    try { var p = JSON.parse(atob(s.id.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))); return p.user_id || p.sub || null; } catch (e) { return null; }
  }
  // Link de intercambio de Steam: https://steamcommunity.com/tradeoffer/new/?partner=123&token=abc
  function tradeValido(u) { return /^https:\/\/steamcommunity\.com\/tradeoffer\/new\/\?partner=\d+&token=[\w-]+$/.test(String(u || "").trim()); }
  var TRADE_AYUDA = '<a href="https://steamcommunity.com/my/tradeoffers/privacy#trade_offer_access_url" target="_blank" rel="noopener">¿Dónde encuentro mi link?</a>';
  // ID de Steam = código de amigo. Acepta el código, el SteamID64 o el link del perfil (/profiles/7656…).
  function steamNorm(v) {
    v = String(v || "").trim();
    if (!v) return "";
    var largo = /765611\d{11}/.exec(v);
    if (largo && typeof BigInt === "function") return (BigInt(largo[0]) - BigInt("76561197960265728")).toString();
    var d = v.replace(/[\s.-]/g, "");
    return /^\d{3,11}$/.test(d) ? d : null;
  }
  // Lee el campo de Steam; si está vacío lo saca del trade link (partner=…). null = inválido.
  function leerSteam(idSteam, trade) {
    var el = document.getElementById(idSteam), v = steamNorm(el ? el.value : "");
    if (v === "") { var m = /[?&]partner=(\d{3,11})/.exec(String(trade || "")); v = m ? m[1] : ""; }
    return v;
  }
  function avisoSteam(idSteam, v) {
    var el = document.getElementById(idSteam); if (!el) return;
    el.setCustomValidity(v === null ? "Tu ID de Steam son solo números (ej. 123456789) o el link de tu perfil." : "Escribe tu ID de Steam (código de amigo).");
    el.reportValidity(); el.addEventListener("input", function () { el.setCustomValidity(""); }, { once: true });
  }
  function campoSteam(id, valor) {
    return '<div class="field"><label for="' + id + '">ID de Steam (código de amigo)</label><input id="' + id + '" inputmode="numeric" maxlength="80" placeholder="Ej. 123456789"' + (valor ? ' value="' + esc(valor) + '"' : '') + '>' +
      '<p class="hint">En Steam: <b>Amigos → Añadir un amigo</b> → "Tu código de amigo". Lo usamos para agregarte. También puedes pegar el link de tu perfil.</p></div>';
  }
  function esAdmin() { return uidSesion() === ADMIN_UID; }

  // Firestore REST con la sesión actual.
  function fsPedir(ruta, opts) {
    return token().then(function (tk) {
      opts = opts || {};
      opts.headers = Object.assign({ "Content-Type": "application/json", "Authorization": "Bearer " + tk }, opts.headers || {});
      return fetch(BASE + ruta, opts);
    });
  }
  // Datos de Steam = texto externo: la foto solo si es https de Steam y el enlace solo si es de steamcommunity.com.
  function imgSteamOk(u) { return /^https:\/\/[a-z0-9.-]+\.(steamstatic\.com|akamaihd\.net|steamusercontent\.com|steamcommunity\.com)\/[^\s"'<>]{1,300}$/i.test(String(u || "")); }
  function urlSteamOk(u) { return /^https:\/\/steamcommunity\.com\/[^\s"'<>]{1,200}$/.test(String(u || "")); }
  function avatarUsuario(u, grande) {
    var cls = "uav" + (grande ? " grande" : "");
    if (imgSteamOk(u.steamAvatar)) return '<img class="' + cls + '" src="' + esc(u.steamAvatar) + '" alt="" loading="lazy" referrerpolicy="no-referrer">';
    var n = String(u.nombre || u.email || "?").trim(), h = 0; for (var i = 0; i < n.length; i++) h = (h * 31 + n.charCodeAt(i)) % 360;
    return '<span class="' + cls + ' ini" style="--h:' + h + '" aria-hidden="true">' + esc((n.charAt(0) || "?").toUpperCase()) + '</span>';
  }
  function leerPerfilDoc(d) {
    var f = (d && d.fields) || {};
    var sv = function (k) { return f[k] && f[k].stringValue || ""; };
    return {
      uid: d && d.name ? d.name.split("/").pop() : "",
      nombre: sv("nombre"), steam: sv("steam"), steamId: sv("steamId"), whatsapp: sv("whatsapp"), email: sv("email"), tradelink: sv("tradelink"),
      creditos: f.creditos ? Number(f.creditos.integerValue || f.creditos.doubleValue || 0) : 0,
      creado: f.creado && f.creado.timestampValue || "",
      steamAvatar: sv("steamAvatar"), steamPais: sv("steamPais"), steamPerfilUrl: sv("steamPerfilUrl"),
      steamPublico: f.steamPublico && typeof f.steamPublico.booleanValue === "boolean" ? f.steamPublico.booleanValue : null,
      promoUsada: !!(f.promoUsada && f.promoUsada.booleanValue === true)
    };
  }
  function token() {
    var s = leerSesion();
    if (!s) return Promise.reject(new Error("NO_SESSION"));
    if (s.exp > Date.now()) return Promise.resolve(s.id);
    return fetch("https://securetoken.googleapis.com/v1/token?key=" + encodeURIComponent(FB.apiKey), {
      method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: "grant_type=refresh_token&refresh_token=" + encodeURIComponent(s.ref)
    }).then(function (r) { return r.json(); }).then(function (j) {
      if (!j.id_token) { guardarSesion(null); throw new Error("NO_SESSION"); }
      s.id = j.id_token; s.ref = j.refresh_token || s.ref; s.exp = Date.now() + (Number(j.expires_in) || 3600) * 1000 - 60000;
      guardarSesion(s); return s.id;
    });
  }

  /* ================= Estado ================= */
  var TEXTOS_BASE = {
    titulo: "Gana items de Dota 2",
    subtitulo: "Recarga tu saldo, elige el premio que quieres y entra a la rifa. El ganador sale al azar.",
    logo1: TD.logo1 || "RAYAS", logo2: TD.logo2 || "STORE",
    kicker: "Rifas de Dota 2",
    btnRecargarNav: "Recargar",
    inicioKicker: "Tu tienda de Dota 2", inicioTitulo: "Todo para tus items de Dota 2",
    inicioSub: TD.inicioSub || "Participa en rifas de items de Dota 2 usando tu saldo. El ganador sale al azar y la entrega es por Steam.",
    cardRifasT: "Rifas", cardRifasD: "Gana items de Dota 2 con tu saldo. El ganador sale al azar.", cardRifasBtn: "Ver rifas",
    cardItemsT: "Venta de items", cardItemsD: "Compra y vende items de Dota 2 de forma segura.", cardItemsBtn: "Ver items",
    btnVer: "Ver rifas", btnCreditos: "Recargar saldo",
    badge1: "Recarga desde S/ 3", badge2: "Ganador al azar", badge3: "Entrega por Steam",
    rifasKicker: "Premios en juego", rifasT1: "Rifas", rifasT2: "activas", rifasSub: "Cada premio indica cuántos soles cuesta entrar.",
    vacioT: "Pronto nuevas rifas", vacioS: "Recarga tu saldo y te avisamos cuando abra la próxima.",
    msgCredPerfil: "¡Hola! 👋🔥 Soy *{nombre}* (📧 {correo}).\n\n💎 Quiero recargar saldo para participar en las rifas de *" + TD.nombreMayus + "* 🎁🏆\n\n¿Me ayudas con mi recarga? 🙏✨",
    msgCredVisita: "¡Hola! 👋🔥 Quiero recargar saldo para las rifas de *" + TD.nombreMayus + "* 💎🎁\n\n¿Me ayudas? 🙏✨",
    btnParticipar: "Participar", btnPronto: "Muy pronto", lblCreditos: "por ticket",
    comoKicker: "Paso a paso", comoT1: "Cómo", comoT2: "participar",
    paso1T: "Crea tu cuenta", paso1: "Regístrate con tu correo o con Google y deja tu link de intercambio de Steam.",
    paso2T: "Recarga saldo", paso2: "Recarga desde tu cuenta con Culqi, Yape o por WhatsApp.",
    paso3T: "Entra a la rifa", paso3: "Elige el premio y usa tu saldo. Al cierre, el ganador sale al azar.",
    btnCreditos2: "Recargar mi saldo",
    ganKicker: "Salón de la fama", ganT: "Ganadores", ganVacioT: "Aún no hay ganadores", ganVacioS: "Cuando cierre la primera rifa, el ganador aparecerá aquí.",
    reglasKicker: "Juego limpio", reglasT: "Reglas",
    pie: "No afiliado a Valve. Dota 2 es una marca de Valve Corporation.",
    reglas: [
      "El saldo se recarga en esta página (en soles) y sirve para participar en las rifas y pagar items.",
      "El saldo usado en una rifa no se devuelve. Si hay un error en tu recarga, escríbenos por WhatsApp.",
      "Los pagos se procesan con Culqi (tarjeta; Yape / QR desde S/ 6). Esta página no guarda los datos de tu tarjeta.",
      "El ganador se elige al azar cuando cierra la rifa y se anuncia en esta página.",
      "El item se entrega por Steam. El ganador debe tener su cuenta lista para recibir regalos.",
      "Si el ganador no responde en 48 horas, se elige a otro participante."
    ]
  };

  var CONTACTOS_BASE = [
    { id: "lj", nombre: "LitleJacob", numero: "51952997030", activo: true, foto: "" },
    { id: "ra", nombre: "Rayas", numero: "51900049694", activo: true, foto: "" }
  ];
  function limpiarYape(yp) {
    yp = yp && typeof yp === "object" ? yp : {};
    return { qr: /^fs:img-[\w\-]+$/.test(String(yp.qr || "")) ? yp.qr : "", numero: String(yp.numero || "").replace(/\D+/g, "").slice(0, 12), nombre: typeof yp.nombre === "string" ? yp.nombre.slice(0, 40) : "", auto: yp.auto === true };
  }
  // Atajo de "Comprar items": un cuadro con foto y nombre que aplica filtros (búsqueda, tipo, héroe, rareza).
  function limpiarAtajo(a) {
    a = a && typeof a === "object" ? a : {};
    var s = function (v, n) { return typeof v === "string" ? v.trim().slice(0, n) : ""; };
    return { id: s(a.id, 20) || "a" + Math.random().toString(36).slice(2, 9), nombre: s(a.nombre, 24), img: /^fs:img-[\w\-]+$/.test(String(a.img || "")) ? a.img : "",
      color: /^#[0-9a-f]{6}$/i.test(String(a.color || "")) ? a.color : "#e5484d", q: s(a.q, 40), tipo: s(a.tipo, 30), heroe: s(a.heroe, 40), rareza: s(a.rareza, 20), sin: s(a.sin, 80), accion: a.accion === "heroes" ? "heroes" : "" };
  }
  function normalizar(st) {
    st = st && typeof st === "object" ? st : {};
    if (typeof st.whatsapp !== "string") st.whatsapp = "";
    if (!Array.isArray(st.contactos) || !st.contactos.length) st.contactos = JSON.parse(JSON.stringify(CONTACTOS_BASE));
    st.contactos = st.contactos.slice(0, 2).map(function (c, i) {
      c = c && typeof c === "object" ? c : {};
      return { id: String(c.id || ("c" + i)), nombre: typeof c.nombre === "string" ? c.nombre : "", numero: String(c.numero || "").replace(/\D+/g, ""), activo: c.activo !== false, foto: typeof c.foto === "string" ? c.foto : "" };
    });
    st.pagos = { culqi: !!(st.pagos && st.pagos.culqi) };
    st.secciones = { items: !!(st.secciones && st.secciones.items), rifas: !(st.secciones && st.secciones.rifas === false), ofertas: !!(st.secciones && st.secciones.ofertas) };
    st.yape = limpiarYape(st.yape);
    st.atajos = (Array.isArray(st.atajos) ? st.atajos : []).map(limpiarAtajo).filter(function (a) { return a.nombre; }).slice(0, 12);
    // Fotos de gemas: se suben una vez y se repiten solas en todos los items con esa gema ("n:<nombre>" o "t:<tipo>").
    var gfo = st.gemaFotos && typeof st.gemaFotos === "object" ? st.gemaFotos : {};
    st.gemaFotos = {}; Object.keys(gfo).slice(0, 400).forEach(function (k) { if (/^[nt]:.{1,80}$/.test(k) && /^fs:img-[\w\-]+$/.test(String(gfo[k] || ""))) st.gemaFotos[k] = gfo[k]; });
    (function () { // Todo en soles: limpia textos guardados que aún digan "créditos"
      var lim = function (x) { return typeof x !== "string" ? x : x.replace(/\(S\/ ?1 ?= ?1 cr[eé]ditos?\)/gi, "").replace(/(\d+) cr[eé]ditos?/gi, "$1 soles").replace(/\bTus cr[eé]ditos/g, "Tu saldo").replace(/\btus cr[eé]ditos/g, "tu saldo").replace(/\bLos cr[eé]ditos/g, "El saldo").replace(/\blos cr[eé]ditos/g, "el saldo").replace(/\bcr[eé]ditos?\b/gi, "saldo").replace(/\bcupos\b/g, "tickets").replace(/\bcupo\b/g, "ticket").replace(/\bCupos\b/g, "Tickets").replace(/\bCupo\b/g, "Ticket").replace(/ {2,}/g, " "); };
      if (st.textos && typeof st.textos === "object") Object.keys(st.textos).forEach(function (k) { var v = st.textos[k]; if (typeof v === "string") st.textos[k] = lim(v); else if (Array.isArray(v)) st.textos[k] = v.map(lim); });
    })();
    if (!Array.isArray(st.premios)) st.premios = [];
    var fo = st.fotos && typeof st.fotos === "object" ? st.fotos : {};
    st.fotos = {}; ["logo", "hero", "lava", "sombra"].forEach(function (k) { st.fotos[k] = /^fs:img-[\w\-]+$/.test(String(fo[k] || "")) ? fo[k] : ""; });
    var t = st.textos && typeof st.textos === "object" ? st.textos : {};
    var nt = {};
    Object.keys(TEXTOS_BASE).forEach(function (k) {
      if (k === "reglas") return;
      nt[k] = typeof t[k] === "string" && t[k].trim() && !/primera recarga|saldo de regalo/i.test(t[k]) ? t[k] : TEXTOS_BASE[k];
    });
    nt.reglas = Array.isArray(t.reglas) && t.reglas.length ? t.reglas.filter(function (x) { return typeof x === "string" && x.trim(); }) : TEXTOS_BASE.reglas.slice();
    st.textos = nt;
    if (TD.esLJ) marcaPropia(st, t);
    return st;
  }

  /* MARCA DE CADA TIENDA: las dos webs comparten rifas, premios, contactos y textos (rayas/estado), pero el logo,
     los mensajes que dicen el nombre de la tienda, las fotos y el Yape de las recargas son de cada una. Rayas los guarda
     donde siempre (textos / fotos / yape); LitleJacob los guarda aparte en  marcas.litlejacob  y, al publicar, deja los
     de Rayas intactos. De los contactos de WhatsApp, LitleJacob muestra solo el suyo (ver contactos()). */
  var MARCA_TEXTOS = ["logo1", "logo2", "msgCredPerfil", "msgCredVisita", "inicioSub"];
  function marcaPropia(st, crudo) {   // crudo = textos tal como venían guardados (sin completar)
    var mc = (st.marcas && st.marcas[TD.id]) || {}, mt = mc.textos || {}, mf = mc.fotos || {};
    var original = { textos: {}, fotos: st.fotos, yape: st.yape };   // lo de Rayas, para devolverlo tal cual al publicar
    st.fotos = {};
    st.yape = limpiarYape(mc.yape);   // el Yape de LitleJacob (vacío hasta que se suba desde su panel)
    MARCA_TEXTOS.forEach(function (k) {
      original.textos[k] = typeof crudo[k] === "string" ? crudo[k] : null;
      st.textos[k] = typeof mt[k] === "string" && mt[k].trim() ? mt[k] : TEXTOS_BASE[k];
    });
    ["logo", "hero", "lava", "sombra"].forEach(function (k) { st.fotos[k] = /^fs:img-[\w\-]+$/.test(String(mf[k] || "")) ? mf[k] : ""; });
    st._marca = original;
  }
  function marcaAlPublicar(copia) {   // copia = lo que se va a guardar en rayas/estado
    var mk = copia._marca; delete copia._marca;
    if (!TD.esLJ || !mk) return copia;
    copia.marcas = copia.marcas && typeof copia.marcas === "object" ? copia.marcas : {};
    var propia = { textos: {}, fotos: copia.fotos, yape: copia.yape };
    MARCA_TEXTOS.forEach(function (k) { propia.textos[k] = copia.textos[k]; if (mk.textos[k] === null) delete copia.textos[k]; else copia.textos[k] = mk.textos[k]; });
    copia.marcas[TD.id] = propia;
    copia.fotos = mk.fotos;
    copia.yape = mk.yape;
    return copia;
  }

  var publicado = normalizar(null);
  try {
    var raw = document.getElementById("estado");
    if (raw) publicado = normalizar(JSON.parse(raw.textContent || "{}"));
  } catch (e) { /* estado por defecto */ }
  var estado = clone(publicado);
  var sucio = false;
  // Versión (updateTime) de rayas/estado que tiene esta pestaña. Al publicar se exige que siga siendo la misma:
  // así una pestaña vieja del panel no pisa lo que otra persona/pestaña publicó después (31-12-2026 se perdieron los atajos así).
  var estadoVersion = "";

  var cuenta = { modo: null, perfil: null, msg: "", msgTipo: "", tab: "info", abiertos: {}, tTipo: "", tBuscar: "" };
  var admin = { puede: esAdmin(), usuarios: null, pedidos: null, uFiltro: "", uMsg: "", vivo: false, imgEdit: null, imgErr: "", subiendo: null, login: false, abierto: false, tab: "premios", editando: null, borrar: null, msg: "", msgTipo: "" };

  /* ================= Utilidades ================= */
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function esc(s) {
    return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }
  function num(v, def) { var n = Number(v); return isFinite(n) && n >= 0 ? Math.floor(n) : def; }
  function soloDigitos(s) { return String(s || "").replace(/\D+/g, ""); }
  function safeImg(src) {
    src = String(src || "").trim();
    if (/^img\/[\w.\-]+$/.test(src)) return src;
    if (/^https:\/\/[^\s"'<>()]+$/.test(src)) return src.replace(/(steamstatic\.com\/economy\/image\/[^\s"'<>()]+)\/(\d+)fx(\d+)f$/, function (m, a, w) { return Number(w) > 256 ? a + "/256fx256f" : m; });
    return "";
  }
  var RAREZAS = { "ARCANO": "#ade55c", "INMORTAL": "#e4ae39", "LEGENDARIO": "#d32ce6", "MÍTICO": "#8847ff", "RARO": "#4b69ff", "POCO COMÚN": "#5e98d9", "COMÚN": "#b0c3d9" };
  function colorRareza(r) { return RAREZAS[String(r || "").toUpperCase()] || "#ff2d8f"; }

  /* Contactos de WhatsApp activos. Rayas muestra los dos (el cliente elige); LitleJacob muestra solo el suyo
     (id "lj"), así sus botones de WhatsApp abren directo el chat de LitleJacob. */
  function esContactoDeTienda(c) { return !TD.esLJ || c.id === "lj"; }
  /* En Rayas el contacto de Rayas va primero (antes que LitleJacob) en la ventana "¿Con quién quieres hablar?" y en el pie. */
  function contactos() {
    var a = (estado.contactos || []).filter(function (c) { return c.activo && soloDigitos(c.numero) && esContactoDeTienda(c); });
    return TD.esLJ ? a : a.filter(function (c) { return c.id !== "lj"; }).concat(a.filter(function (c) { return c.id === "lj"; }));
  }
  var MOVIL = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
  /* La app de WhatsApp para Windows daña los emojis que vienen en el enlace, así que en PC se envía sin emojis. */
  function sinEmojis(t) {
    return String(t).replace(/[\u{1F000}-\u{1FFFF}\u{2600}-\u{27BF}\u{FE0F}\u{200D}]/gu, "")
      .replace(/\( +/g, "(").replace(/[ \t]+/g, " ").replace(/^ +| +$/gm, "").replace(/\n{3,}/g, "\n\n").trim();
  }
  function waLinkA(n, texto) {
    return "https://wa.me/" + soloDigitos(n) + "?text=" + encodeURIComponent(MOVIL ? texto : sinEmojis(texto));
  }
  function waLink(texto) { var c = contactos()[0]; return c ? waLinkA(c.numero, texto) : ""; }
  function msgCred(p) {
    var T = estado.textos;
    var base = p ? String(T.msgCredPerfil).replace(/\{nombre\}/g, p.nombre).replace(/\{correo\}/g, p.email) : String(T.msgCredVisita);
    if (montoWsp > 0 && p) base += "\n\n💰 Quiero recargar *S/ " + montoWsp + "* (" + creditosPara(montoWsp) + " soles de saldo).";
    return base;
  }
  function creditoHref() {
    var a = contactos();
    return a.length > 1 ? "#elegir" : (a.length === 1 ? waLinkA(a[0].numero, msgCred(cuenta.perfil)) : "");
  }
  var elegirAbierto = false, modal = null, partes = {}, misParts = {};
  var montoWsp = 0;   // monto elegido para pedir por WhatsApp (0 = ninguno)
  // Saldo que recibe por un monto (solo para mostrar; el servidor calcula el real).
  function creditosPara(soles) {
    var pk = PACKS_UI.filter(function (x) { return x.soles === soles; })[0];
    return soles;   // sin promo de recarga (quitada el 11/11/2026)
  }
  function cargarParts(tok) {
    var acc = {}, uid = uidSesion();
    function pag(t) {
      return fetch(BASE + "rayas_part?pageSize=300" + (t ? "&pageToken=" + encodeURIComponent(t) : "")).then(function (r) { return r.ok ? r.json() : { documents: [] }; }).then(function (j) {
        (j.documents || []).forEach(function (d) {
          var f = d.fields || {}, pid = f.premio && f.premio.stringValue;
          if (!pid) return;
          (acc[pid] = acc[pid] || []).push({ uid: f.uid && f.uid.stringValue || "", nombre: f.nombre && f.nombre.stringValue || "", costo: Number(f.costo && f.costo.integerValue || 0), cantidad: Math.max(1, Number(f.cantidad && f.cantidad.integerValue || 1)), creado: f.creado && f.creado.timestampValue || "", premioNombre: f.premioNombre && f.premioNombre.stringValue || "" });
        });
        return j.nextPageToken && Object.keys(acc).length < 1000 ? pag(j.nextPageToken) : null;
      });
    }
    return pag("").then(function () {
      partes = acc; misParts = {};
      Object.keys(acc).forEach(function (pid) { acc[pid].forEach(function (x) { if (uid && x.uid === uid) misParts[pid] = (misParts[pid] || 0) + x.cantidad; }); });
      render();
    }).catch(function () { /* sin conteo */ });
  }
  function tomados(pid) { return (partes[pid] || []).reduce(function (a, x) { return a + (x.cantidad || 1); }, 0); }
  function iniciarParticipar(id) {
    var k = buscarPremio(id); if (k < 0) return;
    var p = estado.premios[k], cost = num(p.creditos, 0), info = { id: p.id, nombre: p.nombre, cred: cost };
    if (admin.puede) { modal = { tipo: "error", msg: "Estás con la cuenta de administrador. Para participar entra con una cuenta de usuario." }; render(); return; }
    if (!cuenta.perfil) {
      if (leerSesion()) { modal = { tipo: "error", msg: "Estamos cargando tu cuenta. Intenta de nuevo en un momento." }; cargarPerfil(); }
      else { cuenta.modo = "registro"; cuenta.msg = "Para participar primero crea una cuenta en la página."; cuenta.msgTipo = "err"; }
      render(); return;
    }
    var fp = fase(p);
    if (fp === "oculta") { modal = { tipo: "error", msg: "Esta rifa no está disponible por ahora." }; render(); return; }
    if (fp === "porIniciar" || fp === "proxima") { modal = { tipo: "error", msg: "Esta rifa aún no abre" + (p.inicio ? ": empieza el " + fechaHora(p.inicio) + "." : ".") }; render(); return; }
    if (fp === "vencida" || fp === "cerrada") { modal = { tipo: "error", msg: "Esta rifa ya cerró. Espera el resultado. 🍀" }; render(); return; }
    var mio = misParts[id] || 0, cupos = num(p.cupos, 0), tope = num(p.maxPorUsuario, 0);
    var libres = cupos > 0 ? cupos - Math.max(num(p.participantes, 0), tomados(id)) : 100;
    var permitidos = tope > 0 ? tope - mio : 100;
    var puedePagar = cost > 0 ? Math.floor((cuenta.perfil.creditos + bonoDe()) / cost + 1e-9) : 100;
    if (libres <= 0) { modal = { tipo: "error", msg: "Ya no quedan tickets en esta rifa." }; render(); return; }
    if (permitidos <= 0) { modal = { tipo: "error", msg: "Ya tienes el máximo de tickets permitido en esta rifa (" + tope + ")." }; render(); return; }
    if (puedePagar < 1) { modal = { tipo: "sinSaldo", p: info }; render(); return; }
    modal = { tipo: "confirmar", p: info, qty: 1, max: Math.max(1, Math.min(100, libres, permitidos, puedePagar)), mio: mio, tope: tope }; render();
  }
  function confirmarPart() {
    var m = modal; if (!m || !m.p || !cuenta.perfil) return;
    var p = m.p, qty = m.qty || 1, uid = uidSesion();
    var ex = (partes[p.id] || []).filter(function (x) { return x.uid === uid; })[0];
    modal = { tipo: "cargando" }; render();
    token().then(function (tk) {
      return fetch(PAGOS.urlParticipar, { method: "POST", headers: { "Content-Type": "application/json", "Authorization": "Bearer " + tk }, body: JSON.stringify({ premio: p.id, cantidad: qty }) });
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (!r.ok || !j.ok) throw new Error(j.error || "No se pudo registrar tu participación. Si sigue pasando, avisa al encargado.");
        return j;
      });
    }).then(function (j) {
      var total = Number(j.gastado) || 0;
      cuenta.perfil.creditos = Number(j.saldo); bonoTrasPago(j); misParts[p.id] = Number(j.mio) || ((misParts[p.id] || 0) + qty);
      if (ex) { ex.cantidad += qty; ex.costo = (ex.costo || 0) + total; }
      else (partes[p.id] = partes[p.id] || []).push({ uid: uid, nombre: cuenta.perfil.nombre, costo: total, cantidad: qty, creado: new Date().toISOString(), premioNombre: p.nombre });
      modal = { tipo: "ok", p: p, qty: qty, mio: misParts[p.id] }; render();
    }).catch(function (e) { modal = { tipo: "error", msg: errSimple((e && e.message) || "No se pudo participar.") }; render(); });
  }
  /* ---- Recarga de saldo con Culqi ---- */
  var culqiCarga = null;
  function cargarCulqi() {
    if (window.Culqi) return Promise.resolve();
    if (!culqiCarga) culqiCarga = new Promise(function (ok, no) {
      var sc = document.createElement("script"); sc.src = PAGOS.js; sc.async = true;
      sc.onload = ok; sc.onerror = function () { culqiCarga = null; no(new Error("No se pudo cargar el pago. Revisa tu conexión e intenta de nuevo.")); };
      document.head.appendChild(sc);
    });
    return culqiCarga;
  }
  function abrirRecarga() {
    if (admin.puede) { modal = { tipo: "error", msg: "Estás con la cuenta de administrador. Entra con una cuenta de usuario para recargar." }; render(); return; }
    if (!cuenta.perfil) {
      if (leerSesion()) { modal = { tipo: "error", msg: "Estamos cargando tu cuenta. Intenta de nuevo en un momento." }; cargarPerfil(); }
      else { cuenta.modo = "registro"; cuenta.msg = "Para recargar primero crea una cuenta en la página."; cuenta.msgTipo = "err"; }
      render(); return;
    }
    // Con la recarga automática de Yape activa y sin Culqi, "Recargar saldo" abre directo la de Yape.
    if (yapeAutoOn() && !pagosOn()) { modal = { tipo: "yapeAuto", sel: 0, otro: "" }; render(); return; }
    modal = { tipo: "recarga" }; render();
  }

  /* ================= Recarga automática con Yape =================
     El cliente elige cuánto (S/ 10 a S/ 500), el servidor le da un monto único con céntimos (ej. S/ 50.13) que vale 10 min,
     el cliente lo yapea al QR y, cuando llega el correo del BCP al Gmail de la tienda, su saldo se suma solo
     (functions/recargaYape.js + herramientas/yape-gmail). La web solo pregunta cada 5 s si ya se acreditó. */
  var YA = { url: "https://us-central1-" + FB.projectId + ".cloudfunctions.net/recargaYape", qr: "img/yape-qr.webp", min: 10, max: 500, montos: [10, 20, 50, 100, 200, 500] };
  var yaReloj = null, yaPoll = null;
  function llamarYape(datos) {
    return token().then(function (tk) {
      return fetch(YA.url, { method: "POST", headers: { "Content-Type": "application/json", "Authorization": "Bearer " + tk }, body: JSON.stringify(datos) });
    }).then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) { var e = new Error(j.error || "No se pudo completar."); e.codigo = j.codigo || ""; throw e; } return j; }); });
  }
  function abrirYapeAuto() {
    abrirRecarga();   // revisa la sesión (y si es admin)
    if (modal && modal.tipo === "recarga") { modal = { tipo: "yapeAuto", sel: 0, otro: "" }; render(); }
  }
  // Valida el monto: menos de S/ 10 o más de S/ 500 → se ofrece WhatsApp (ahí te atiende una persona).
  function yaElegir(v) {
    if (!modal || modal.tipo !== "yapeAuto") return;
    modal.wsp = false; modal.err = ""; modal.sel = 0;
    if (!isFinite(v) || v <= 0) modal.err = "Escribe cuánto quieres recargar.";
    else if (Math.floor(v) !== v) modal.err = "Escribe un monto entero, sin céntimos (los céntimos te los damos nosotros).";
    else if (v < YA.min) { modal.err = "La recarga automática es desde S/ " + YA.min + ". Para recargar S/ " + v + " escríbenos por WhatsApp y te atiende una persona."; modal.wsp = v; }
    else if (v > YA.max) { modal.err = "La recarga automática es hasta S/ " + YA.max + ". Para montos mayores escríbenos por WhatsApp."; modal.wsp = v; }
    else modal.sel = v;
    render();
  }
  function yaGenerar() {
    if (!modal || modal.tipo !== "yapeAuto" || !modal.sel) return;
    var soles = modal.sel;
    modal = { tipo: "cargando" }; render();
    llamarYape({ accion: "crear", soles: soles }).then(function (j) {
      modal = { tipo: "yapeAutoPagar", id: j.id, monto: Number(j.monto), soles: soles, fin: Date.now() + (Number(j.expira) - Number(j.ahora)) };
      render(); yaIniciar();
    }).catch(function (e) {
      if (e.codigo === "monto") { modal = { tipo: "yapeAuto", sel: 0, otro: String(soles), err: e.message, wsp: soles }; render(); return; }
      modal = { tipo: "error", msg: (e && e.message) || "No se pudo generar tu monto." }; render();
    });
  }
  function yaParar() { clearInterval(yaReloj); clearTimeout(yaPoll); yaReloj = yaPoll = null; }
  function yaIniciar() { yaParar(); yaTick(); yaReloj = setInterval(yaTick, 1000); yaPoll = setTimeout(yaRevisar, 4000); }
  // El reloj se actualiza sin volver a dibujar la ventana.
  function yaTick() {
    if (!modal || modal.tipo !== "yapeAutoPagar") { yaParar(); return; }
    var s = Math.max(0, Math.round((modal.fin - Date.now()) / 1000));
    var el = document.querySelector(".ya-reloj"), box = document.querySelector(".ya-estado");
    if (el) el.textContent = Math.floor(s / 60) + ":" + ("0" + (s % 60)).slice(-2);
    if (box) box.classList.toggle("fin", s === 0);
  }
  function yaRevisar() {
    if (!modal || modal.tipo !== "yapeAutoPagar") { yaParar(); return; }
    var id = modal.id;
    llamarYape({ accion: "estado", id: id }).then(function (j) {
      if (!modal || modal.id !== id) return;
      if (j.estado === "acreditado") {
        yaParar();
        if (cuenta.perfil && isFinite(Number(j.saldo))) cuenta.perfil.creditos = Number(j.saldo);
        modal = { tipo: "recargaOk", creditos: fmtSol(j.monto) }; render(); return;
      }
      if (j.estado === "vencido") { yaParar(); modal = { tipo: "yapeAutoVencido", monto: modal.monto, soles: modal.soles }; render(); return; }
      yaPoll = setTimeout(yaRevisar, 5000);
    }).catch(function () { if (modal && modal.id === id) yaPoll = setTimeout(yaRevisar, 8000); });
  }
  // Abre WhatsApp con el monto ya escrito (mismo camino que "Pagar por WhatsApp").
  function yaWhatsapp(n) {
    montoWsp = Number(n) || 0; var hw = creditoHref();
    if (hw === "#elegir") { modal = null; elegirMsg = null; elegirAbierto = true; render(); }
    else { montoWsp = 0; if (hw) window.open(hw, "_blank", "noopener"); }
  }
  function yapeAutoHtml(m) {
    var cerrar = '<button class="btn btn-ghost btn-sm" type="button" data-a="cerrarModal">Cerrar</button>', h = "", btns = "";
    if (m.tipo === "yapeAuto") {
      h = '<h3>Recargar con Yape 💜</h3><p class="hint">Tu saldo se suma <b>solo</b>, en menos de un minuto y <b>sin comisión</b>. Desde S/ ' + YA.min + ' hasta S/ ' + YA.max + '. <b>Paga desde la app Yape</b> (desde Plin u otros bancos no se suma solo).</p>' +
        '<p class="hint"><b>1.</b> Elige cuánto quieres recargar</p>' +
        '<div class="packs ya-packs">' + YA.montos.map(function (s) {
          return '<button class="btn btn-yellow pack' + (m.sel === s ? ' sel' : '') + '" type="button" data-a="yaMonto" data-s="' + s + '" aria-pressed="' + (m.sel === s) + '"><b>S/ ' + s + '</b></button>';
        }).join("") + '</div>' +
        '<div class="otro"><label for="ya-otro">Otro monto (S/ ' + YA.min + ' a S/ ' + YA.max + ')</label>' +
        '<div class="otrorow"><input id="ya-otro" type="number" inputmode="numeric" min="1" max="' + YA.max + '" step="1" placeholder="Ej. 30" value="' + esc(m.otro || "") + '">' +
        '<button class="btn btn-ghost btn-sm" type="button" data-a="yaOtro">Usar</button></div></div>' +
        (m.err ? '<p class="hint ya-err" role="alert">' + esc(m.err) + '</p>' : '') +
        (m.sel ? '<p class="resumen recibes">Yapeas <b>S/ ' + m.sel + ' y unos céntimos</b> y recibes todo eso de saldo</p>' : '');
      btns = (m.sel ? '<button class="btn btn-fuchsia" type="button" data-a="yaGenerar">💜 Continuar con S/ ' + m.sel + '</button>' : '') +
        (m.wsp ? '<button class="btn btn-yellow" type="button" data-a="yaWsp">💬 Recargar por WhatsApp</button>' : '') +
        '<p class="hint" style="font-size:.78rem;opacity:.85">¿Menos de S/ ' + YA.min + ' o prefieres que te atienda una persona? Recarga <button type="button" class="lnkbtn" data-a="yaWsp">por WhatsApp</button>. El saldo usado en una rifa no se devuelve.</p>' + cerrar;
    } else if (m.tipo === "yapeAutoPagar") {
      var cent = ("0" + Math.round(m.monto * 100) % 100).slice(-2), yp = estado.yape || {};
      var quedan = Math.max(0, Math.round((m.fin - Date.now()) / 1000)), reloj = Math.floor(quedan / 60) + ":" + ("0" + (quedan % 60)).slice(-2);
      h = '<h3>Yapea este monto exacto 💜</h3>' +
        '<div class="ya-monto"><small>Monto a yapear</small><b>S/ ' + m.monto.toFixed(2) + '</b>' +
        '<button type="button" class="btn btn-ghost btn-sm" data-a="yaCopiar">' + (m.copiado ? '✔ Copiado' : 'Copiar monto') + '</button></div>' +
        '<p class="ya-ojo">⚠️ Paga <b>desde la app Yape</b> y escribe el monto <b>con los céntimos (.' + cent + ')</b>. Si pagas desde Plin u otro banco, o con otro monto, tu saldo <b>no se suma solo</b>.</p>' +
        '<div class="yapeqr ya-qr"><img src="' + esc(YA.qr) + '" alt="QR de Yape' + (yp.nombre ? ' de ' + esc(yp.nombre) : '') + '" width="280" height="400"></div>' +
        (yp.numero ? '<p class="hint" style="text-align:center">o yapea al <b>' + esc(yp.numero) + '</b></p>' : '') +
        '<div class="ya-estado' + (quedan ? '' : ' fin') + '" role="status"><span class="ya-spin" aria-hidden="true"></span><span class="ya-esp">Esperando tu Yape… te quedan <b class="ya-reloj">' + reloj + '</b></span><span class="ya-fin">Se acabó el tiempo. Si ya yapeaste, espera un momento…</span></div>' +
        '<p class="hint" style="font-size:.8rem"><b>1.</b> Abre la app <b>Yape</b> (no Plin ni la app de tu banco) y escanea el QR. <b>2.</b> Escribe <b>S/ ' + m.monto.toFixed(2) + '</b> y paga. <b>3.</b> Listo: tu saldo se suma solo. Puedes cerrar esta ventana, se suma igual.</p>';
      btns = '<a class="btn btn-ghost btn-sm" href="' + esc(YA.qr) + '" download="yape-rayas-store.webp">⬇ Descargar QR</a>' + cerrar;
    } else if (m.tipo === "yapeAutoVencido") {
      h = '<h3>Se acabó el tiempo ⏰</h3><p class="hint">No nos llegó un Yape de <b>S/ ' + Number(m.monto).toFixed(2) + '</b> en los ' + 10 + ' minutos.</p>' +
        '<p class="hint"><b>¿Ya pagaste?</b> (o pagaste desde Plin u otro banco) No te preocupes: escríbenos por WhatsApp con tu captura y te cargamos el saldo. Si todavía no pagas, genera un monto nuevo.</p>';
      btns = '<button class="btn btn-fuchsia" type="button" data-a="yaOtraVez">💜 Generar otro monto</button><button class="btn btn-yellow" type="button" data-a="yaWsp">💬 Ya pagué · WhatsApp</button>' + cerrar;
    }
    return { h: h, btns: btns };
  }
  function iniciarPago(soles) {
    soles = Number(soles);
    if (!cuenta.perfil || !(soles >= PAGOS.min && soles <= PAGOS.max) || Math.floor(soles) !== soles) return;
    modal = { tipo: "cargando" }; render();
    cargarCulqi().then(function () {
      var C = window.Culqi;
      window.culqi = function () {   // Culqi llama a esta función cuando termina el pago en su ventana
        if (C.token && C.token.id) { var tid = C.token.id; try { C.close(); } catch (e) { /* ya cerrada */ } cobrarToken(soles, tid); }
        else { modal = { tipo: "error", msg: (C.error && (C.error.user_message || C.error.merchant_message)) || "No se pudo procesar el pago." }; render(); }
      };
      C.publicKey = PAGOS.culqiPk;
      C.settings({ title: TD.nombre, currency: "PEN", description: "Recarga de saldo", amount: Math.round(totalTarjeta(soles) * 100) });
      C.options({ lang: "es", installments: false, paymentMethods: { tarjeta: true, yape: true, billetera: false, bancaMovil: false, agente: false, cuotealo: false } });
      modal = null; render(); C.open();
    }).catch(function (e) { modal = { tipo: "error", msg: (e && e.message) || "No se pudo abrir el pago." }; render(); });
  }
  function cobrarToken(soles, tokenId) {
    modal = { tipo: "cargando" }; render();
    token().then(function (tk) {
      return fetch(PAGOS.url, { method: "POST", headers: { "Content-Type": "application/json", "Authorization": "Bearer " + tk }, body: JSON.stringify({ soles: soles, tokenId: tokenId }) });
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) { return { ok: r.ok, j: j }; });
    }).then(function (x) {
      if (!x.ok || !x.j.ok) throw new Error(x.j.error || "No se pudo confirmar el pago. Si te cobraron, escríbenos por WhatsApp con tu correo; no pagues otra vez.");
      cuenta.perfil.creditos = Number(x.j.saldo) || (cuenta.perfil.creditos + Number(x.j.creditos || 0));
      if (x.j.promo) cuenta.perfil.promoUsada = true;
      modal = { tipo: "recargaOk", creditos: x.j.creditos, promo: !!x.j.promo }; render();
    }).catch(function (e) { modal = { tipo: "error", msg: (e && e.message) || "No se pudo completar el pago." }; render(); });
  }
  // Efectivo / QR / billeteras: el servidor crea una ORDEN en Culqi y la ventana de Culqi muestra el código.
  function iniciarEfectivo(soles) {
    soles = Number(soles);
    if (!cuenta.perfil || !(soles >= PAGOS.minYape && soles <= PAGOS.max) || Math.floor(soles) !== soles) return;
    modal = { tipo: "cargando" }; render();
    token().then(function (tk) {
      return fetch(PAGOS.urlOrden, { method: "POST", headers: { "Content-Type": "application/json", "Authorization": "Bearer " + tk }, body: JSON.stringify({ soles: soles }) });
    }).then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { ok: r.ok, j: j }; }); })
      .then(function (x) {
        if (!x.ok || !x.j.ok) throw new Error(x.j.error || "No se pudo generar el código de pago.");
        return cargarCulqi().then(function () {
          var C = window.Culqi;
          window.culqi = function () { /* en órdenes no hay token: el pago llega por aviso de Culqi */ };
          C.publicKey = PAGOS.culqiPk;
          C.settings({ title: TD.nombre, currency: "PEN", description: "Recarga de saldo", amount: Math.round(totalTarjeta(soles) * 100), order: x.j.ordenId });
          C.options({ lang: "es", installments: false, paymentMethods: { tarjeta: false, yape: false, billetera: true, bancaMovil: true, agente: true, cuotealo: false } });
          modal = { tipo: "efectivoPend", soles: soles }; render(); C.open();
        });
      }).catch(function (e) { modal = { tipo: "error", msg: (e && e.message) || "No se pudo generar el código de pago." }; render(); });
  }
  // Botón "recargar": abre el pago si está activo, si no cae al WhatsApp de siempre.
  function btnRecargar(cls, key, href) {
    if (vivo() || !recargaOn()) return href || vivo() ? lnk(cls, href, key, true) : "";
    return '<button class="' + cls + '" type="button" data-a="recargar">' + esc(estado.textos[key]) + '</button>';
  }

  // Mensajes de error en lenguaje simple (sin códigos ni jerga técnica)
  function errSimple(m) {
    m = String(m == null ? "" : m).trim();
    if (!m) return "Algo salió mal. Intenta de nuevo en un momento.";
    if (/NO_SESSION|sesi[oó]n venci/i.test(m)) return "Tu sesión venció. Vuelve a entrar a tu cuenta.";
    if (/Failed to fetch|NetworkError|network|timeout|conexi[oó]n/i.test(m) && !/[a-záéíóú]{4,} [a-záéíóú]{3,} [a-záéíóú]{3,}/i.test(m.replace(/Failed to fetch|NetworkError/gi, ""))) return "No hay conexión con el servidor. Revisa tu internet e intenta de nuevo.";
    if (/\b(40[13]|permission|PERM|PERMISSION_DENIED)\b/i.test(m)) return "No tienes permiso para hacer esto. Entra de nuevo a tu cuenta e intenta otra vez.";
    if (/\b(404|not found)\b/i.test(m)) return "No encontramos lo que buscabas. Recarga la página e intenta de nuevo.";
    if (/\b(5\d\d)\b|INTERNAL|UNAVAILABLE|HTTP|Error \d+/i.test(m)) return "El servidor tuvo un problema. Intenta de nuevo en unos minutos; si sigue, escríbenos por WhatsApp.";
    if (/INVALID_PASSWORD|EMAIL_NOT_FOUND|INVALID_LOGIN|INVALID_EMAIL/i.test(m)) return "El correo o la contraseña no son correctos.";
    if (/EMAIL_EXISTS/i.test(m)) return "Ese correo ya tiene una cuenta. Entra con él.";
    if (/WEAK_PASSWORD/i.test(m)) return "La contraseña es muy corta (mínimo 6 caracteres).";
    if (/TOO_MANY_ATTEMPTS/i.test(m)) return "Demasiados intentos. Espera unos minutos e intenta de nuevo.";
    if (/^[A-Z_]{5,}$/.test(m)) return "No se pudo completar. Intenta de nuevo en un momento.";
    return m;
  }
  function pasosHtml(n) {
    return '<ol class="pasos" aria-label="Pasos">' + ["Elegir", "Pagar", "Listo"].map(function (t, i) {
      return '<li class="' + (i + 1 < n ? 'hecho' : (i + 1 === n ? 'on' : '')) + '"' + (i + 1 === n ? ' aria-current="step"' : '') + '><b>' + (i + 1 < n ? '✓' : (i + 1)) + '</b><span>' + t + '</span></li>';
    }).join("") + '</ol>';
  }
  function pasoDe(m) {
    var t = m.tipo;
    if (t === "carrito" || t === "item" || t === "confirmar" || t === "sinSaldo") return 1;
    if (t === "recarga") return m.sel ? 2 : 1;
    if (t === "yapeAuto") return 1;
    if (t === "yape" || t === "efectivoPend" || t === "cargando" || t === "yapeAutoPagar" || t === "yapeAutoVencido") return 2;
    if (t === "itemOk" || t === "recargaOk" || t === "ok") return 3;
    return 0;
  }
  function modalAviso() {
    var m = modal, c = cuenta.perfil, h = "", btns = "";
    var cerrar = '<button class="btn btn-ghost btn-sm" type="button" data-a="cerrarModal">Cerrar</button>';
    if (m.tipo === "sinSaldo") {
      var rl = creditoHref();
      h = '<h3>Saldo insuficiente 😕</h3><p class="hint">La rifa de <b>' + esc(m.p.nombre) + '</b> cuesta <b>' + m.p.cred + '</b> soles y tú tienes <b>' + fmtSol(c ? c.creditos : 0) + '</b>' + (bonoDe() > 0 ? ' de saldo y <b>S/ ' + bonoTxt() + '</b> de bono' : '') + '. Recarga saldo para poder participar.</p>';
      btns = (recargaOn() ? '<button class="btn btn-fuchsia" type="button" data-a="recargar">💳 Recargar saldo</button>' : '') +
        (rl ? '<a class="btn btn-yellow" href="' + esc(rl) + '"' + (rl === "#elegir" ? ' data-a="elegir"' : ' target="_blank" rel="noopener"') + '>💎 ' + (pagosOn() ? 'Pedir por WhatsApp' : 'Recargar saldo') + '</a>' : '') + cerrar;
    } else if (m.tipo === "recarga") {
      var primera = false, sel = m.sel || 0, cred = sel ? creditosPara(sel) : 0;
      h = '<h3>Recargar saldo 💎</h3>' +
        (primera ? '<div class="promo-banner"><b>🎁 PROMO PRIMERA RECARGA</b><span>S/ 50 → <b>55</b> soles · S/ 100 → <b>110</b> soles</span></div>' : '') +
        '<p class="hint"><b>1.</b> Elige cuánto quieres recargar</p>' +
        '<div class="packs">' + PACKS_UI.map(function (pk) {
          var extra = primera && pk.promo ? pk.promo : 0;
          return '<button class="btn ' + (extra ? 'btn-fuchsia' : 'btn-yellow') + ' pack' + (sel === pk.soles ? ' sel' : '') + '" type="button" data-a="monto" data-s="' + pk.soles + '" aria-pressed="' + (sel === pk.soles) + '">' +
            (extra ? '<i class="tag">🎁 +S/ ' + (extra - pk.base) + ' de regalo</i>' : '') +
            '<b>S/ ' + pk.soles + '</b><span>' + (extra || pk.base) + ' soles</span></button>';
        }).join("") + '</div>' +
        '<div class="otro"><label for="monto-otro">Otro monto (S/ ' + PAGOS.min + ' a S/ ' + PAGOS.max + ')</label>' +
        '<div class="otrorow"><input id="monto-otro" type="number" inputmode="numeric" min="' + PAGOS.min + '" max="' + PAGOS.max + '" step="1" placeholder="Ej. 30" value="' + esc(m.otro || "") + '">' +
        '<button class="btn btn-ghost btn-sm" type="button" data-a="montoOtro">Usar</button></div></div>' +
        (m.err ? '<p class="hint" style="color:var(--danger)" role="alert">' + esc(m.err) + '</p>' : '') +
        (sel ? '<p class="resumen recibes">Recibes <b>S/ ' + cred + '</b> de saldo' + (cred > sel ? ' <em class="regalo">🎁 incluye S/ ' + (cred - sel) + ' de regalo</em>' : '') + '</p>' +
          '<div class="cuentas">' + (pagosOn() ? '<p class="hint">💳 Tarjeta / efectivo / QR: pagas <b>S/ ' + fmtSol(totalTarjeta(sel)) + '</b> (S/ ' + fmtSol(sel) + ' + S/ ' + fmtSol(totalTarjeta(sel) - sel) + ' de comisión de Culqi)</p>' : '') +
          '<p class="hint">💜 Yape / WhatsApp: pagas <b>S/ ' + fmtSol(sel) + '</b>, <b>sin comisión</b></p></div>' +
          '<p class="hint"><b>2.</b> Elige cómo quieres pagar</p>' : '');
      btns = (sel ? (pagosOn() ? '<button class="btn btn-fuchsia" type="button" data-a="pagarCulqi">💳 Pagar con tarjeta · S/ ' + fmtSol(totalTarjeta(sel)) + '</button>' +
        (sel >= PAGOS.minYape ? '<button class="btn btn-yellow" type="button" data-a="pagarEfectivo">💵 Efectivo / QR / billeteras · S/ ' + fmtSol(totalTarjeta(sel)) + '</button>' : '') : '') +
        (yapeOn() ? '<button class="btn btn-fuchsia" type="button" data-a="yape">💜 Pagar con Yape · sin comisión</button>' : '') +
        '<button class="btn btn-yellow" type="button" data-a="recargaWsp">💬 Pagar por WhatsApp · sin comisión</button>' : '') +
        (pagosOn() ? '<p class="hint" style="font-size:.78rem;opacity:.85">Tarjeta: pago seguro con Culqi desde S/ ' + PAGOS.min + ', tu saldo se suman solos. <b>Efectivo (PagoEfectivo), QR y billeteras: desde S/ ' + PAGOS.minYape + '</b>: te damos un código, pagas cuando quieras (hasta 24 h) y tu saldo se suman solos al confirmarse.</p>' : '') +
        '<p class="hint" style="font-size:.78rem;opacity:.85">¿Montos menores a S/ ' + PAGOS.minYape + ' con Yape, o prefieres pagar con una persona? Elige <b>Pagar por WhatsApp</b> y te atiende el encargado, que carga tu saldo él mismo. El saldo usado en una rifa no se devuelve.</p>' + cerrar;
    } else if (m.tipo === "yapeAuto" || m.tipo === "yapeAutoPagar" || m.tipo === "yapeAutoVencido") {
      var ya = yapeAutoHtml(m); h = ya.h; btns = ya.btns;
    } else if (m.tipo === "item") {
      var mi = modalItemHtml(m); h = mi.h; btns = mi.btns + cerrar;
    } else if (m.tipo === "carrito") {
      var mc = carroHtml(); h = mc.h; btns = mc.btns;
    } else if (m.tipo === "bonos") {
      var mbn = bonosModalHtml(); h = mbn.h; btns = mbn.btns;
    } else if (m.tipo === "flyer") {
      h = '<h3>¿Cómo pedir con el carrito? 🛒</h3><img class="flyer-img" src="img/flyer-carrito.webp?v=1" alt="Tutorial: agrega tus items al carrito, ábrelo, toca Pedir por WhatsApp y envía tu pedido" width="1080" height="1920">';
      btns = m.desde === "carrito" ? '<button class="btn btn-yellow" type="button" data-a="verCarrito">← Volver al carrito</button>' :
        '<button class="btn btn-yellow" type="button" data-a="cerrarModal">¡Entendido!</button><button class="btn btn-ghost btn-sm" type="button" data-a="flyerNoMas">No volver a mostrar</button>';
    } else if (m.tipo === "ventaCodigo") {
      var vm = ventaModalHtml(m); h = vm.h; btns = vm.btns;
    } else if (m.tipo === "ventaOk") {
      h = '<h3>¡Venta lista! 🎉</h3><p class="hint">Recibimos tus ' + (m.count === 1 ? 'skin' : m.count + ' skins') + ' (venta <b>' + esc(m.code) + '</b>). Se sumaron <b>' + fmtPrecio(m.total) + '</b> a tu saldo' + (c ? ': ahora tienes <b>' + fmtSol(c.creditos) + '</b> soles' : '') + '.</p>' + avisoWebHtml(m);
      btns = cerrar;
    } else if (m.tipo === "error" && m.wsp) {
      h = '<h3>Venta por WhatsApp</h3><p class="hint">' + esc(m.msg) + '</p>';
      btns = '<button class="btn btn-yellow" type="button" data-a="venWsp">💬 Vender por WhatsApp</button>' + cerrar;
    } else if (m.tipo === "itemOk") {
      h = '<h3>¡Compra lista! 🎉</h3><p class="hint">Compraste <b>' + esc(m.nombre) + '</b>. Pedido <b>' + esc(m.code) + '</b>. ' + (m.bonoUsado > 0 ? 'Usaste <b>S/ ' + fmtSol(m.bonoUsado) + '</b> de tu bono. ' : '') + 'Te quedan <b>' + fmtSol(m.saldo) + '</b> soles. ' +
        (m.entrega ? 'Tu item está en <b>cooldown de Steam</b>: lo recibes el <b>' + esc(fechaEntrega(m.entrega)) + '</b>. Ese día te avisaremos por correo y te escribiremos para entregártelo por Steam.' : 'Te escribiremos para entregártelo por Steam.') + ' Asegúrate de tener tu link de intercambio en tu cuenta.</p>' + avisoWebHtml(m);
      btns = cerrar;
    } else if (m.tipo === "cdAviso") {
      h = '<h3>🔒 Item en cooldown</h3><p class="hint">' + (m.items.length === 1 ? 'Este item está' : 'Estos items están') + ' en <b>cooldown de Steam</b>. Puedes pagar ahora, pero lo recibirás el <b>' + esc(fechaEntrega(m.hasta)) + '</b>, cuando Steam permita intercambiarlo. Ese día te avisaremos por correo.</p>' +
        '<div class="cdlista">' + m.items.map(function (x) { return '<div class="cdlin">🔒 <b>' + esc(x.nombre) + '</b><small>se libera el ' + esc(x.fecha) + ' · faltan ' + esc(x.resta) + '</small></div>'; }).join("") + '</div>';
      btns = '<button class="btn btn-yellow" type="button" data-a="cdAceptar">✔ Entiendo, pagar igual</button><button class="btn btn-ghost btn-sm" type="button" data-a="' + (m.accion === "carro" ? 'verCarrito' : 'cerrarModal') + '">Volver</button>';
    } else if (m.tipo === "yape") {
      var yp = estado.yape || {};
      h = '<h3>Pagar con Yape 💜</h3><p class="hint">' + (m.sel ? 'Yapea <b>S/ ' + fmtSol(m.sel) + '</b> (sin comisión) y avísanos por WhatsApp con tu captura. Te cargamos <b>' + creditosPara(m.sel) + ' soles</b> a tu cuenta.' : 'Yapea el monto que quieras (desde S/ ' + PAGOS.min + ', sin comisión) y avísanos por WhatsApp con tu captura. Te cargamos ese monto a tu saldo' + (c && !c.promoUsada ? ' (primera recarga: S/ 50 → S/ 55 · S/ 100 → S/ 110)' : '') + '.') + '</p>' +
        (yp.qr ? '<div class="yapeqr"><img data-fs="' + esc(yp.qr.slice(3)) + '" alt="QR de Yape" width="240" height="240"></div>' : '') +
        (yp.numero || yp.nombre ? '<p class="hint" style="text-align:center">' + (yp.numero ? 'Yape al <b>' + esc(yp.numero) + '</b>' : '') + (yp.nombre ? ' · a nombre de <b>' + esc(yp.nombre) + '</b>' : '') + '</p>' : '') +
        '<p class="hint"><b>1.</b> Escanea el QR o yapea al número. <b>2.</b> Toca el botón de abajo y envía la captura del Yape por WhatsApp. <b>3.</b> Cargamos tu saldo (usa el mismo nombre/correo de tu cuenta).</p>';
      btns = '<button class="btn btn-ghost btn-sm" type="button" data-a="yapeBajar">⬇ Descargar QR</button><button class="btn btn-yellow" type="button" data-a="yapeAvisar">✅ Ya pagué · enviar captura por WhatsApp</button>' + (m.sel ? '<button class="btn btn-ghost btn-sm" type="button" data-a="volverRecarga">← Cambiar monto</button>' : '') + cerrar;
    } else if (m.tipo === "efectivoPend") {
      h = '<h3>Código de pago listo 💵</h3><p class="hint">Se abrió tu código de pago por <b>S/ ' + m.soles + '</b>. Págalo en un agente, banco, app bancaria o con QR (vale por 24 horas). Cuando Culqi lo confirme, tu saldo se suman solos; puede tardar unos minutos.</p>' +
        '<p class="hint">Tienes <b>' + fmtSol(c ? c.creditos : 0) + '</b> soles ahora.</p>';
      btns = '<button class="btn btn-fuchsia" type="button" data-a="refrescarSaldo">🔄 Ya pagué · actualizar mi saldo</button>' + cerrar;
    } else if (m.tipo === "recargaOk") {
      h = '<h3>¡Recarga lista! 🎉</h3><p class="hint">Se sumaron <b>' + m.creditos + '</b> soles' + (m.promo ? ' (incluye tu regalo de primera recarga 🎁)' : '') + '. Ahora tienes <b>' + (c ? c.creditos : 0) + '</b>.</p>' + avisoWebHtml(m);
      btns = '<button class="btn btn-yellow" type="button" data-a="cerrarModal">Ver rifas</button>';
    } else if (m.tipo === "confirmar") {
      var tot = m.qty * m.p.cred;
      h = '<h3>¿Entrar a la rifa? 🎟️</h3><p class="hint">Rifa: <b>' + esc(m.p.nombre) + '</b> · ' + m.p.cred + ' soles por ticket.' + (m.mio ? ' Ya tienes <b>' + m.mio + '</b> ' + (m.mio === 1 ? 'ticket' : 'tickets') + '.' : '') + '</p>' +
        '<div class="qty" role="group" aria-label="Cantidad de tickets"><button type="button" data-a="qtyMenos"' + (m.qty <= 1 ? ' disabled' : '') + ' aria-label="Menos">−</button><span><b>' + m.qty + '</b><small>' + (m.qty === 1 ? 'ticket' : 'tickets') + '</small></span><button type="button" data-a="qtyMas"' + (m.qty >= m.max ? ' disabled' : '') + ' aria-label="Más">+</button></div>' +
        '<div class="qtot"><div><small>Total</small><b>S/ ' + tot + '</b></div><div><small>Te quedarán</small><b>S/ ' + fmtSol(c.creditos - (tot - Math.min(bonoDe(), tot))) + '</b></div></div>' +
        (bonoDe() > 0 ? '<p class="hint bn-usa">🎁 Se usan <b>S/ ' + fmtSol(Math.min(bonoDe(), tot)) + '</b> de tu bono' + (tot > bonoDe() ? ' y el resto de tu saldo' : '') + '.</p>' : '') +
        '<p class="hint">' + (m.max < 100 ? 'Máximo ahora: ' + m.max + '. ' : '') + 'Más tickets = más chances de ganar 🍀</p>';
      btns = '<button class="btn btn-yellow" type="button" data-a="confirmarPart">✔ Confirmar ' + m.qty + (m.qty === 1 ? ' ticket' : ' tickets') + '</button><button class="btn btn-ghost btn-sm" type="button" data-a="cerrarModal">Cancelar</button>';
    } else if (m.tipo === "cargando") {
      h = '<h3>Procesando…</h3><p class="hint">Un momento por favor.</p>';
    } else if (m.tipo === "ok") {
      h = '<h3>¡Ya estás participando! 🎉</h3><p class="hint">Tomaste <b>' + m.qty + '</b> ' + (m.qty === 1 ? 'ticket' : 'tickets') + ' en la rifa de <b>' + esc(m.p.nombre) + '</b> (en total tienes <b>' + m.mio + '</b>). Te quedan <b>' + (c ? c.creditos : 0) + '</b> soles. ¡Mucha suerte! 🍀🏆</p>' + avisoWebHtml(m);
      btns = cerrar;
    } else {
      h = '<h3>Ups 😕</h3><p class="hint">' + esc(errSimple(m.msg || "No se pudo completar.")) + '</p>';
      btns = cerrar;
    }
    var pasoN = pasoDe(m);
    return '<div class="scrim scrim-top" data-a="' + (m.tipo === "cargando" ? "" : "cerrarModal") + '"></div><div class="elegir' + (m.tipo === "flyer" ? ' flyer' : m.tipo === "bonos" ? ' bonos' : '') + '" role="dialog" aria-label="' + (m.tipo === "flyer" ? 'Cómo usar el carrito' : m.tipo === "bonos" ? 'Mis bonos' : 'Participar') + '">' + (pasoN ? pasosHtml(pasoN) : '') + h + '<div class="mbtns">' + btns + '</div></div>';
  }
  // Aviso de Páginas web en la ventana de "¡Compra/Recarga lista!": una sola vez por navegador.
  var AVISO_WEB = "aviso_paginas_web";
  function avisoWebHtml(m) {
    if (m._aw === undefined) {
      var visto = false; try { visto = !!localStorage.getItem(AVISO_WEB); } catch (e) { visto = true; }
      m._aw = !visto;
      if (m._aw) { try { localStorage.setItem(AVISO_WEB, String(Date.now())); } catch (e) { /* nada */ } }
    }
    return m._aw ? '<button type="button" class="aviso-web" data-a="irWeb"><span aria-hidden="true">💻</span><span><b>¿Tienes un negocio o tu familia vende algo?</b><small>Esta página la hizo LitleJacob Studio Web. Te hago una igual para tu negocio.</small></span><em>Ver →</em></button>' : '';
  }
  function avatar(c) {
    var im = imgTag(c.foto, c.nombre, "");
    return '<span class="avatar">' + (im || esc((c.nombre || "?").charAt(0).toUpperCase())) + '</span>';
  }

  /* ================= Ruleta ================= */
  var ruleta = null, RCOL = [["#d94a3a", "#9c1f1b", "#5a0d0d"], ["#38b07e", "#1d7a54", "#0b3d2a"], ["#e8b93d", "#a8741a", "#5e3d08"], ["#9a63d6", "#5f3399", "#2c1450"], ["#3d94e0", "#1f5f9f", "#0d2c52"], ["#ec5fa0", "#a52a68", "#521232"]];
  function ruletaSegs(lista) {
    var tot = 0; lista.forEach(function (x) { tot += (x.cantidad || x.c || 1); });
    var acc = 0;
    return lista.map(function (x, i) {
      var c = x.cantidad || x.c || 1, a0 = acc / tot * 360; acc += c;
      return { uid: x.uid || "", n: String(x.nombre || x.n || "?").slice(0, 24), c: c, a0: a0, a1: acc / tot * 360, col: RCOL[i % RCOL.length] };
    });
  }
  function abrirRuleta(pid) {
    var k = buscarPremio(pid), lp = k >= 0 ? (partes[estado.premios[k].id] || []) : [];
    if (!lp.length) return;
    var segs = ruletaSegs(lp), tot = 0; segs.forEach(function (g) { tot += g.c; });
    var r = Math.random() * tot, w = 0, ac = 0;
    for (var i = 0; i < segs.length; i++) { ac += segs[i].c; if (r < ac) { w = i; break; } }
    var g = segs[w], off = (Math.random() * 0.7 - 0.35) * (g.a1 - g.a0), th = (g.a0 + g.a1) / 2 + off;
    var rot = 360 * 6 + ((360 - th) % 360 + 360) % 360;
    ruleta = { modo: "sorteo", pid: pid, segs: segs, w: w, rot: rot, dur: 7000, fin: false, run: false };
    render();
  }
  function abrirRepeticion(pid) {
    var k = buscarPremio(pid); if (k < 0) return;
    var rp = estado.premios[k].replay; if (!rp || !rp.segs || !rp.segs.length) return;
    ruleta = { modo: "replay", pid: pid, segs: ruletaSegs(rp.segs), w: rp.w, rot: rp.rot, dur: rp.dur || 7000, fin: false, run: false, fecha: rp.fecha };
    render();
  }
  var rLogo = null;
  function ruletaDibujar(rotDeg, t) {
    var cv = document.getElementById("ruleta-cv"); if (!cv || !ruleta) return;
    if (!rLogo) { rLogo = new Image(); rLogo.src = TD.logo; rLogo.onload = function () { ruletaDibujar(ruleta && ruleta.fin ? ruleta.rot : (ruleta ? ruleta.rotAct || 0 : 0), 0); }; }
    var ctx = cv.getContext("2d"), W = cv.width, cx = W / 2, R = W / 2 - 34, rim = R + 22, i, PI = Math.PI;
    t = t || 0; ruleta.rotAct = rotDeg;
    ctx.clearRect(0, 0, W, W);
    // aro exterior metálico dorado
    var gr = ctx.createLinearGradient(0, 0, W, W);
    gr.addColorStop(0, "#fff0b0"); gr.addColorStop(.35, "#c9921f"); gr.addColorStop(.6, "#6b4710"); gr.addColorStop(1, "#e8b93d");
    ctx.beginPath(); ctx.arc(cx, cx, rim + 10, 0, 2 * PI); ctx.fillStyle = gr; ctx.fill();
    ctx.beginPath(); ctx.arc(cx, cx, rim - 2, 0, 2 * PI); ctx.fillStyle = "#0a0f26"; ctx.fill();
    // luces del aro
    var N = 28;
    for (i = 0; i < N; i++) {
      var a = i / N * 2 * PI, on = ruleta.fin ? (Math.floor(t / 250) + i) % 2 === 0 : (ruleta.run ? (Math.floor(t / 90) + i) % 2 === 0 : i % 2 === 0);
      var bx = cx + Math.cos(a) * (rim + 4), by = cx + Math.sin(a) * (rim + 4);
      ctx.beginPath(); ctx.arc(bx, by, 4.5, 0, 2 * PI);
      ctx.fillStyle = on ? "#fff3b8" : "#7a5a18"; ctx.shadowColor = on ? "#ffc93c" : "transparent"; ctx.shadowBlur = on ? 12 : 0; ctx.fill(); ctx.shadowBlur = 0;
    }
    // ruleta
    ctx.save(); ctx.translate(cx, cx); ctx.rotate((rotDeg - 90) * PI / 180);
    ruleta.segs.forEach(function (g, k) {
      var a0 = g.a0 * PI / 180, a1 = g.a1 * PI / 180, base = RCOL[k % RCOL.length];
      var rg = ctx.createRadialGradient(0, 0, R * .12, 0, 0, R);
      rg.addColorStop(0, base[0]); rg.addColorStop(.75, base[1]); rg.addColorStop(1, base[2]);
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, R, a0, a1); ctx.closePath();
      ctx.fillStyle = rg; ctx.fill();
      ctx.lineWidth = 2.5; ctx.strokeStyle = "#f2c45a"; ctx.stroke();
      // texto
      ctx.save(); ctx.rotate((a0 + a1) / 2); ctx.textAlign = "right"; ctx.textBaseline = "middle";
      var fs = Math.max(12, Math.min(22, (a1 - a0) * R * 0.55));
      ctx.font = "700 " + fs + "px Cinzel, serif";
      ctx.shadowColor = "rgba(0,0,0,.85)"; ctx.shadowBlur = 4; ctx.fillStyle = "#fff6d6";
      ctx.fillText(g.n, R - 20, 0); ctx.shadowBlur = 0; ctx.restore();
    });
    // brillo ganador
    if (ruleta.fin) {
      var gw = ruleta.segs[ruleta.w], pul = .5 + .5 * Math.sin(t / 220);
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, R, gw.a0 * PI / 180, gw.a1 * PI / 180); ctx.closePath();
      ctx.fillStyle = "rgba(255,230,140," + (0.12 + 0.18 * pul) + ")"; ctx.fill();
      ctx.lineWidth = 5; ctx.strokeStyle = "rgba(255,240,170," + (0.7 + 0.3 * pul) + ")"; ctx.shadowColor = "#ffc93c"; ctx.shadowBlur = 18; ctx.stroke(); ctx.shadowBlur = 0;
    }
    // anillo interior
    ctx.beginPath(); ctx.arc(0, 0, R, 0, 2 * PI); ctx.lineWidth = 5; ctx.strokeStyle = "#c9921f"; ctx.stroke();
    ctx.restore();
    // centro con logo
    ctx.beginPath(); ctx.arc(cx, cx, 50, 0, 2 * PI); ctx.fillStyle = gr; ctx.fill();
    ctx.beginPath(); ctx.arc(cx, cx, 43, 0, 2 * PI); ctx.fillStyle = "#0a0f26"; ctx.fill();
    if (rLogo && rLogo.complete && rLogo.naturalWidth) { ctx.save(); ctx.beginPath(); ctx.arc(cx, cx, 40, 0, 2 * PI); ctx.clip(); ctx.drawImage(rLogo, cx - 40, cx - 40, 80, 80); ctx.restore(); }
  }
  function ruletaBrillo() {
    var rt = ruleta, t0 = Date.now(); if (rt.brillo) return; rt.brillo = true;
    function f() { if (ruleta !== rt || !rt.fin || !document.getElementById("ruleta-cv")) return; ruletaDibujar(rt.rot, Date.now() - t0); requestAnimationFrame(f); }
    requestAnimationFrame(f);
  }
  function ruletaGirar() {
    if (!ruleta || ruleta.run) return;
    ruleta.run = true; ruleta.fin = false; var t0 = Date.now(), rt = ruleta;
    var btn = document.getElementById("ruleta-go"); if (btn) btn.disabled = true;
    function paso() {
      if (ruleta !== rt) return;
      var x = Math.min(1, (Date.now() - t0) / rt.dur), e = 1 - Math.pow(1 - x, 4);
      var ang = rt.rot * e; ruletaDibujar(ang, Date.now() - t0);
      var puntoA = (((-ang) % 360) + 360) % 360, idx = 0; rt.segs.forEach(function (g, q) { if (puntoA >= g.a0 && puntoA < g.a1) idx = q; });
      if (rt.ult !== undefined && rt.ult !== idx) { var pin = document.querySelector(".rpin"); if (pin) { pin.classList.remove("tick"); void pin.offsetWidth; pin.classList.add("tick"); } }
      rt.ult = idx;
      if (x < 1) { requestAnimationFrame(paso); return; }
      rt.run = false; rt.fin = true; ruletaFin(); confeti();
    }
    requestAnimationFrame(paso);
  }
  function ruletaFin() {
    var rt = ruleta, g = rt.segs[rt.w];
    if (rt.modo === "sorteo") {
      var k = buscarPremio(rt.pid);
      if (k >= 0) {
        var p = estado.premios[k];
        p.ganador = g.n; p.ganadorUid = g.uid; p.resultado = new Date().toISOString(); p.estado = "cerrada";
        p.replay = { segs: rt.segs.map(function (y) { return { n: y.n, c: y.c }; }), w: rt.w, rot: rt.rot, dur: rt.dur, fecha: p.resultado };
        marcarSucio();
      }
    } else if (rt.modo === "mensual") {
      mensualDe(rt.mes);
      var im = estado.mensual[rt.mes] = estado.mensual[rt.mes] || {}, fe = new Date().toISOString();
      im.congelado = entradasMes(rt.mes).map(function (e) { return { pid: e.pid, rifa: e.rifa, uid: e.uid, nombre: e.nombre, pts: e.pts, tickets: e.tickets, creado: e.creado }; });
      im.ganador = g.n; im.ganadorUid = g.uid; im.puntos = g.pts !== undefined ? g.pts : g.c; im.total = rt.total; im.fecha = fe; im.topeUsado = rt.tope || 100;
      im.replay = { segs: rt.segs.map(function (y) { return { n: y.n, c: y.c }; }), w: rt.w, rot: rt.rot, dur: rt.dur, fecha: fe };
      marcarSucio();
    } else if (rt.modo === "mensual2") {
      mensualDe(rt.mes);
      var i2 = estado.mensual[rt.mes] = estado.mensual[rt.mes] || {}, f2 = new Date().toISOString();
      i2.ganador2 = g.n; i2.ganador2Uid = g.uid; i2.fecha2 = f2;
      i2.replay2 = { segs: rt.segs.map(function (y) { return { n: y.n, c: y.c }; }), w: rt.w, rot: rt.rot, dur: rt.dur, fecha: f2 };
      marcarSucio();
    }
    render();
  }
  /* Foto del premio ampliada (se cierra con clic o Escape) */
  function abrirZoom(src, alt) {
    var viejo = document.getElementById("rzoom"); if (viejo) viejo.parentNode.removeChild(viejo);
    var d = document.createElement("div"); d.id = "rzoom"; d.setAttribute("role", "dialog"); d.setAttribute("aria-label", "Foto ampliada");
    d.innerHTML = '<button type="button" class="rz-x" aria-label="Cerrar">✕</button><img alt="">';
    var im = d.querySelector("img"); im.src = src; im.alt = alt;
    function cerrar() { document.removeEventListener("keydown", tecla); if (d.parentNode) d.parentNode.removeChild(d); }
    function tecla(ev) { if (ev.key === "Escape") cerrar(); }
    d.addEventListener("click", cerrar); document.addEventListener("keydown", tecla);
    document.body.appendChild(d);
    requestAnimationFrame(function () { d.classList.add("on"); });
  }
  /* Confeti de celebración al salir el ganador */
  function confeti() {
    try { if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return; } catch (e) { /* nada */ }
    var old = document.getElementById("rconfeti"); if (old) old.parentNode.removeChild(old);
    var cv = document.createElement("canvas"); cv.id = "rconfeti"; cv.width = window.innerWidth; cv.height = window.innerHeight; document.body.appendChild(cv);
    var ctx = cv.getContext("2d"), cols = ["#ffc93c", "#ffe08a", "#ff2d8f", "#ff8cc4", "#ffffff", "#4b69ff"], N = window.innerWidth < 600 ? 90 : 160, t0 = Date.now(), ps = [];
    for (var i = 0; i < N; i++) ps.push({ x: cv.width / 2 + (Math.random() - .5) * 80, y: cv.height * .42, vx: (Math.random() - .5) * 14, vy: -Math.random() * 13 - 4, w: 5 + Math.random() * 7, h: 3 + Math.random() * 5, r: Math.random() * 6, vr: (Math.random() - .5) * .4, c: cols[i % cols.length] });
    (function f() {
      var dt = Date.now() - t0; if (dt > 3600 || !cv.parentNode) { if (cv.parentNode) cv.parentNode.removeChild(cv); return; }
      ctx.clearRect(0, 0, cv.width, cv.height); ctx.globalAlpha = dt > 2800 ? Math.max(0, 1 - (dt - 2800) / 800) : 1;
      ps.forEach(function (q) { q.vy += .32; q.vx *= .992; q.x += q.vx; q.y += q.vy; q.r += q.vr; ctx.save(); ctx.translate(q.x, q.y); ctx.rotate(q.r); ctx.fillStyle = q.c; ctx.fillRect(-q.w / 2, -q.h / 2, q.w, q.h); ctx.restore(); });
      requestAnimationFrame(f);
    })();
  }
  function modalRuleta() {
    var rt = ruleta, g = rt.segs[rt.w], chico = rt.modo === "mensual2" || rt.modo === "replayMes2", mes = chico || rt.modo === "mensual" || rt.modo === "replayMes", rep = rt.modo === "replay" || rt.modo === "replayMes" || rt.modo === "replayMes2";
    var im0 = mes ? (mensualDe(rt.mes) || {}) : {}, pp = (chico ? im0.premio2 : im0.premio) || {};
    var p = mes ? { nombre: nombreMes(rt.mes) + (pp.nombre ? " · " + pp.nombre : "") } : (estado.premios[buscarPremio(rt.pid)] || {});
    return '<div class="scrim scrim-top"></div><div class="elegir ruleta" role="dialog" aria-label="Ruleta"><h3>' + (rep ? '🎬 Repetición del sorteo' : chico ? '🎁 Premio para todos' : mes ? '🏆 Sorteo del mes' : '🎲 Sorteo') + ' · ' + esc(p.nombre || "") + '</h3>' +
      '<div class="rwrap"><div class="rpin"></div><canvas id="ruleta-cv" width="440" height="440"></canvas></div>' +
      (rt.fin ? '<div class="rwin">🏆 ¡Ganador: <b>' + esc(g.n) + '</b>!</div>' + (rep && rt.fecha ? '<p class="hint">Sorteo realizado: ' + esc(fechaHora(rt.fecha)) + '</p>' : '') : '<p class="hint">' + rt.segs.length + ' participante' + (rt.segs.length === 1 ? '' : 's') + '. ' + (chico ? 'Todos tienen la misma chance.' : mes ? 'Más puntos = más espacio en la ruleta' + (rt.tope && rt.tope < 100 ? ' (nadie pasa de ' + rt.tope + ' %)' : '') + '.' : 'Más tickets = más espacio en la ruleta.') + '</p>') +
      '<div class="rbtns">' +
      (!rt.fin && !rt.run ? '<button class="btn btn-yellow" id="ruleta-go" type="button" data-a="ruletaGirar">' + (rep ? '▶ Ver repetición' : '🎰 ¡Girar!') + '</button>' : '') +
      (rt.fin && (rt.modo === "sorteo" || rt.modo === "mensual" || rt.modo === "mensual2") ? '<button class="btn btn-fuchsia" type="button" data-a="ruletaGuardar">Guardar y publicar resultado</button>' : '') +
      (rt.fin && rep ? '<button class="btn btn-ghost" type="button" data-a="ruletaOtra">↻ Ver otra vez</button>' : '') +
      (!rt.run ? '<button class="btn btn-ghost btn-sm" type="button" data-a="ruletaCerrar">Cerrar</button>' : '') + '</div></div>';
  }
  function modalElegir() {
    return '<div class="scrim scrim-top" data-a="cerrarElegir"></div>' +
      '<div class="elegir" role="dialog" aria-label="Elegir contacto"><h3>¿Con quién quieres hablar?</h3>' +
      '<p class="hint">Elige a quién escribirle por WhatsApp para pedir tu saldo.</p>' +
      contactos().map(function (c) {
        // El contacto de Rayas sale con el logo actual de la tienda (el mismo de la barra de arriba), no con la foto vieja subida.
        var cav = !TD.esLJ && c.id !== "lj" ? avatar({ nombre: c.nombre, foto: TD.logo }) : avatar(c);
        return '<a class="contacto" href="' + esc(waLinkA(c.numero, elegirMsg || msgCred(cuenta.perfil))) + '" target="_blank" rel="noopener">' + cav +
          '<span class="cinfo"><b>' + esc(c.nombre) + '</b><small>' + esc(waBonito(c.numero)) + '</small></span><span class="go">Escribir ›</span></a>';
      }).join("") +
      '<button class="btn btn-ghost btn-sm" type="button" data-a="cerrarElegir">Cerrar</button></div>';
  }
  function waBonito(n) {
    n = soloDigitos(n);
    if (!n) return "";
    if (n.length === 11 && n.indexOf("51") === 0) return "+51 " + n.slice(2, 5) + " " + n.slice(5, 8) + " " + n.slice(8);
    return "+" + n;
  }
  function tiempoDe(iso) { var t = iso ? new Date(iso).getTime() : 0; return isFinite(t) ? t : 0; }
  /* Estado real de una rifa abierta según su fecha de inicio y de cierre. */
  function fase(p) {
    if (p.estado === "oculta") return "oculta";
    if (p.estado === "cerrada") return "cerrada";
    if (p.estado === "proxima") return "proxima";
    var ini = tiempoDe(p.inicio), fin = tiempoDe(p.cierre), ahora = Date.now();
    if (ini && ini > ahora) return "porIniciar";
    if (fin && fin <= ahora) return "vencida";
    return "activa";
  }
  function restante(iso) {
    if (!iso) return "";
    var fin = new Date(iso).getTime();
    if (!isFinite(fin)) return "";
    var ms = fin - Date.now();
    if (ms <= 0) return "Tiempo cumplido";
    var d = Math.floor(ms / 86400000), h = Math.floor(ms / 3600000) % 24, m = Math.floor(ms / 60000) % 60;
    if (d > 0) return "Cierra en " + d + "d " + h + "h";
    if (h > 0) return "Cierra en " + h + "h " + m + "m";
    return "Cierra en " + Math.max(1, m) + " min";
  }
  function fechaCorta(iso) {
    var d = new Date(iso);
    if (!isFinite(d.getTime())) return "";
    try { return d.toLocaleDateString("es-PE", { day: "numeric", month: "short", year: "numeric" }); } catch (e) { return d.toDateString(); }
  }
  function fechaHora(iso) {
    var d = new Date(iso);
    if (!isFinite(d.getTime())) return "";
    try { return d.toLocaleDateString("es-PE", { day: "numeric", month: "short", year: "numeric" }) + " · " + d.toLocaleTimeString("es-PE", { hour: "2-digit", minute: "2-digit" }); } catch (e) { return d.toString(); }
  }
  function aLocalInput(iso) {
    var d = new Date(iso);
    if (!iso || !isFinite(d.getTime())) return "";
    var p = function (x) { return String(x).padStart(2, "0"); };
    return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()) + "T" + p(d.getHours()) + ":" + p(d.getMinutes());
  }
  // Resalta "Dota 2" en amarillo dentro del título.
  function tituloHtml(t) {
    var e = esc(t);
    return e.replace(/(dota\s*2)/i, "<em>$1</em>");
  }

  /* ================= Edición en vivo ================= */
  function vivo() { return admin.puede && admin.vivo; }
  // Atributos para un texto editable directamente sobre la página.
  function ed(key, ph) {
    if (!vivo()) return "";
    return ' contenteditable="plaintext-only" spellcheck="false" data-edit="' + esc(key) + '" data-ph="' + esc(ph || "Escribe aquí") + '"';
  }
  // Texto de la página: editable en modo edición.
  function tx(tag, key, attrs) {
    var v = estado.textos[key] || "";
    return '<' + tag + (attrs ? ' ' + attrs : '') + ed("t:" + key, TEXTOS_BASE[key]) + '>' + esc(v) + '</' + tag + '>';
  }
  // Botón-enlace: en modo edición se vuelve texto editable (sin navegar).
  function lnk(cls, href, key, ext) {
    if (vivo()) return '<span class="' + cls + '"' + ed("t:" + key, TEXTOS_BASE[key]) + '>' + esc(estado.textos[key]) + '</span>';
    return '<a class="' + cls + '" href="' + esc(href) + '"' + (href === "#elegir" ? ' data-a="elegir"' : (ext ? ' target="_blank" rel="noopener"' : '')) + '>' + esc(estado.textos[key]) + '</a>';
  }

  /* ---- Imágenes subidas (guardadas en Firestore como documentos rayas/img-…) ---- */
  var IMG_CACHE = {}, IMG_PEND = {};
  function esFs(src) { return /^fs:img-[\w\-]+$/.test(String(src || "")); }
  function imgTag(src, alt, extra) {
    if (esFs(src)) {
      var id = src.slice(3);
      var ya = IMG_CACHE[id] || (window.fotoFsYa && window.fotoFsYa(id)) || "";
      return '<img data-fs="' + esc(id) + '"' + (ya ? ' src="' + ya + '"' : '') + ' alt="' + esc(alt) + '"' + (extra || '') + '>';
    }
    var u = safeImg(src);
    // Fotos guardadas con la dirección de LitleJacob ("https://litlejacob.trade/img/…"): las dos tiendas tienen los mismos archivos,
    // así que se piden a la web donde se está (si una red bloquea litlejacob.trade, en rayas.trade igual se ven).
    if (u) u = u.replace(/^https:\/\/(www\.)?litlejacob\.trade\/img\//i, "img/");
    // Fotos de Steam: pedir la original (256×170, misma forma que la tarjeta). Con tamaño (ej. 360fx360f) Steam agrega bordes transparentes.
    if (u && /steamstatic\.com\/economy\/image\//.test(u)) u = u.replace(/\/\d+fx\d+f?$/, "");
    return u ? '<img src="' + esc(u) + '" alt="' + esc(alt) + '" decoding="async"' + (extra || '') + '>' : '';
  }
  // Pide una foto subida. Con fotos.js sale guardada del navegador (y como enlace corto); sin él, como antes.
  function fotoPedir(id) {
    if (window.fotoFs) return window.fotoFs(id).then(function (u) { if (u) IMG_CACHE[id] = u; return IMG_CACHE[id]; });
    return fetch(DOC_URL.replace(/estado$/, id)).then(function (r) { return r.ok ? r.json() : null; }).then(function (d) {
      var u = d && d.fields && d.fields.data && d.fields.data.stringValue;
      if (u && /^data:image\/(webp|jpeg|png);base64,/.test(u)) IMG_CACHE[id] = u;
      return IMG_CACHE[id];
    }).catch(function () { return null; });
  }
  function cargarFs(id) {
    if (IMG_CACHE[id]) return Promise.resolve(IMG_CACHE[id]);
    if (!IMG_PEND[id]) IMG_PEND[id] = fotoPedir(id);
    return IMG_PEND[id];
  }
  var FOTO_VARS = { hero: "--art-hero", lava: "--art-lava", sombra: "--art-sombra" };
  function aplicarFotos() {
    var F = estado.fotos || {}, root = document.documentElement.style;
    Object.keys(FOTO_VARS).forEach(function (k) {
      if (!esFs(F[k])) { root.removeProperty(FOTO_VARS[k]); return; }
      cargarFs(F[k].slice(3)).then(function (u) { if (u && esFs(estado.fotos[k])) root.setProperty(FOTO_VARS[k], 'url("' + u + '")'); });
    });
    var logos = document.querySelectorAll(".hero-logo, .logo-img");
    if (esFs(F.logo)) cargarFs(F.logo.slice(3)).then(function (u) { if (u) for (var i = 0; i < logos.length; i++) logos[i].src = u; });
    else for (var i = 0; i < logos.length; i++) if (logos[i].getAttribute("src") !== TD.logo) logos[i].src = TD.logo;
  }
  var FOTO_TXT = { logo: "Cambiar logo", hero: "Cambiar fondo de portada", lava: "Cambiar fondo (Cómo participar)", sombra: "Cambiar fondo (Ganadores)" };
  function fotoBtn(k) {
    if (!vivo()) return "";
    var st = admin.fotoSt && admin.fotoSt.k === k ? admin.fotoSt.txt : "";
    return '<div class="fotobtns fb-' + k + '"><button type="button" class="imgbtn" data-a="foto" data-k="' + k + '">📷 ' + esc(st || FOTO_TXT[k]) + '</button>' +
      (estado.fotos[k] ? '<button type="button" class="imgbtn" data-a="fotoQuitar" data-k="' + k + '">↺ Original</button>' : '') + '</div>';
  }
  // Fotos cuadradas guardadas desde Steam (360×360): el item ocupa solo el centro y el resto es borde transparente.
  // En las tarjetas, la ficha y la caja gratis se acercan para que llenen el recuadro como las demás.
  document.addEventListener("load", function (ev) {
    var im = ev.target;
    if (!im || im.tagName !== "IMG" || !im.naturalWidth || im.naturalWidth !== im.naturalHeight) return;
    if (im.closest && im.closest(".ithumb, .ipg-foto, .cj-it, .cj-premio, .cja-it")) im.classList.add("cuad");
  }, true);
  function hidratarImgs() {
    var els = document.querySelectorAll("img[data-fs]:not([src])");
    for (var k = 0; k < els.length; k++) (function (el) {
      var id = el.getAttribute("data-fs");
      if (IMG_CACHE[id]) { el.src = IMG_CACHE[id]; return; }
      var ir = function () {
        if (!IMG_PEND[id]) IMG_PEND[id] = fotoPedir(id);
        IMG_PEND[id].then(function (u) { if (u) { var all = document.querySelectorAll('img[data-fs="' + id + '"]'); for (var j = 0; j < all.length; j++) all[j].src = u; } else delete IMG_PEND[id]; });
      };
      // Solo se baja cuando está por verse en pantalla (fotos.js); si ya se estaba bajando, se usa de frente.
      if (window.fotoFsVer && !IMG_PEND[id]) window.fotoFsVer(el, id, ir); else ir();
    })(els[k]);
  }
  // Editor de foto del item: encuadra a 3:2 (640x427) antes de subir. Devuelve un File listo, o null si cancela.
  function editorFoto(file) {
    return new Promise(function (ok, fail) {
      if (!file || !/^image\//.test(file.type)) return fail(new Error("Elige un archivo de imagen (JPG, PNG o WEBP)."));
      var W = 640, H = 427, url = URL.createObjectURL(file), im = new Image();
      im.onerror = function () { URL.revokeObjectURL(url); fail(new Error("No se pudo leer la imagen.")); };
      im.onload = function () {
        URL.revokeObjectURL(url);
        var st = { modo: "llenar", zoom: 1, ox: 0, oy: 0 };
        var ov = document.createElement("div"); ov.className = "fed-ov";
        ov.innerHTML = '<div class="fed" role="dialog" aria-label="Preparar foto"><h3>Preparar foto</h3>' +
          '<canvas width="' + W + '" height="' + H + '"></canvas>' +
          '<p class="hint">Arrastra la foto para centrar el item. Salen 3:2 · 640×427.</p>' +
          '<div class="fed-row"><button type="button" class="btn btn-ghost btn-sm sel" data-m="llenar">Llenar</button><button type="button" class="btn btn-ghost btn-sm" data-m="completo">Completo</button><label>Zoom <input type="range" min="1" max="3" step="0.01" value="1"></label></div>' +
          '<div class="fed-row"><button type="button" class="btn btn-yellow btn-sm" data-x="ok">Usar esta foto</button><button type="button" class="btn btn-ghost btn-sm" data-x="no">Cancelar</button></div>' +
          (im.naturalWidth < 400 ? '<p class="hint">⚠ La foto es pequeña y puede verse borrosa.</p>' : '') + '</div>';
        document.body.appendChild(ov);
        var cv = ov.querySelector("canvas"), g = cv.getContext("2d"), rg = ov.querySelector("input");
        function dib() {
          g.fillStyle = "#6e6e6e"; g.fillRect(0, 0, W, H);
          var b = st.modo === "llenar" ? Math.max(W / im.naturalWidth, H / im.naturalHeight) : Math.min(W / im.naturalWidth, H / im.naturalHeight);
          var sc = b * st.zoom, w = im.naturalWidth * sc, h = im.naturalHeight * sc;
          g.imageSmoothingQuality = "high"; g.drawImage(im, (W - w) / 2 + st.ox, (H - h) / 2 + st.oy, w, h);
        }
        dib();
        var arr = null;
        cv.addEventListener("pointerdown", function (e) { arr = { x: e.clientX, y: e.clientY, ox: st.ox, oy: st.oy }; cv.setPointerCapture(e.pointerId); });
        cv.addEventListener("pointermove", function (e) { if (!arr) return; var k = W / cv.getBoundingClientRect().width; st.ox = arr.ox + (e.clientX - arr.x) * k; st.oy = arr.oy + (e.clientY - arr.y) * k; dib(); });
        cv.addEventListener("pointerup", function () { arr = null; });
        rg.addEventListener("input", function () { st.zoom = parseFloat(rg.value); dib(); });
        function cerrar() { ov.remove(); }
        ov.addEventListener("click", function (e) {
          var m = e.target.getAttribute && e.target.getAttribute("data-m"), x = e.target.getAttribute && e.target.getAttribute("data-x");
          if (m) { st.modo = m; st.ox = 0; st.oy = 0; st.zoom = 1; rg.value = "1"; var bs = ov.querySelectorAll("[data-m]"); for (var i = 0; i < bs.length; i++) bs[i].classList.toggle("sel", bs[i] === e.target); dib(); }
          else if (x === "no" || e.target === ov) { cerrar(); ok(null); }
          else if (x === "ok") {
            cv.toBlob(function (b) { cerrar(); if (!b) return fail(new Error("No se pudo preparar la foto.")); ok(new File([b], "item.webp", { type: b.type })); }, "image/webp", 0.85);
          }
        });
      };
      im.src = url;
    });
  }
  // Achica la foto en el navegador y la guarda como documento en Firestore.
  function subirImagen(file, maxPx) {
    return new Promise(function (ok, fail) {
      if (!file || !/^image\//.test(file.type)) return fail(new Error("Elige un archivo de imagen (JPG, PNG o WEBP)."));
      var url = URL.createObjectURL(file), im = new Image();
      im.onload = function () {
        URL.revokeObjectURL(url);
        var max = maxPx || 720, w = im.naturalWidth, h = im.naturalHeight, sc = Math.min(1, max / Math.max(w, h));
        var cv = document.createElement("canvas"); cv.width = Math.round(w * sc); cv.height = Math.round(h * sc);
        cv.getContext("2d").drawImage(im, 0, 0, cv.width, cv.height);
        var q = 0.85, data = cv.toDataURL("image/webp", q);
        if (data.indexOf("data:image/webp") !== 0) data = cv.toDataURL("image/png");
        while (data.length > 650000 && q > 0.3) { q -= 0.15; data = cv.toDataURL("image/webp", q); }
        if (data.length > 900000) return fail(new Error("La imagen es demasiado pesada. Prueba con una más pequeña."));
        ok(data);
      };
      im.onerror = function () { URL.revokeObjectURL(url); fail(new Error("No se pudo leer la imagen.")); };
      im.src = url;
    }).then(guardarDataImg);
  }
  // Guarda una foto ya preparada (data:image/…) como documento rayas/img-… y devuelve "fs:img-…".
  function guardarDataImg(data) {
    {
      var id = "img-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      return token().then(function (tk) {
        return fetch(DOC_URL.replace(/estado$/, id), {
          method: "PATCH", headers: { "Content-Type": "application/json", "Authorization": "Bearer " + tk },
          body: JSON.stringify({ fields: { data: { stringValue: data } } })
        });
      }).then(function (r) {
        if (!r.ok) throw new Error(r.status === 401 || r.status === 403 ? "Tu sesión no tiene permiso. Vuelve a entrar." : "No se pudo subir (" + r.status + ").");
        IMG_CACHE[id] = data;
        return "fs:" + id;
      });
    }
  }

  /* ================= Comprar items (catálogo que agrega el admin a mano) ================= */
  var ITEMS_URL = "https://compraritem-seqcayr4iq-uc.a.run.app";
  var ITEM_TIPOS = ["Wearable", "Courier", "Ward", "HUD Skin", "Announcer", "Bundle", "Loading Screen", "Pennant", "Sticker", "Otro"];
  var ITEM_CALIDADES = ["Standard", "Genuine", "Unusual", "Inscribed", "Autographed", "Heroic", "Corrupted", "Frozen", "Cursed", "Infused", "Exalted"];
  var items = { lista: [], cargado: false, cargando: false, err: "" };
  var avisoNuevoItem = false;
  // Filtros de "Comprar items" (estilo LIS Skins, como el Buscador del panel del bot): rareza, calidad y ranura admiten varias a la vez.
  function filtrosVacios() { return { q: "", sin: "", min: "", max: "", tipo: "", heroe: "", ranura: [], rareza: [], calidad: [], orden: "mayor", pag: 0 }; }
  var filtros = filtrosVacios();
  var elegirMsg = null;
  // "Sin": palabras separadas por coma; el item que tenga alguna en su nombre no sale (lo usan los atajos).
  // Arcano de Terrorblade "de color" (se suben con el nombre del color: Red, Gold…). El clásico es "Fractal Horns of Inner Abysm".
  // Solo salen cuando el cliente está viendo Terrorblade (atajo TERRORBLADES, filtro de héroe o buscando "terrorblade").
  function esTbColor(it) { return sinTildes(it.heroe) === "terrorblade" && it.rareza === "ARCANO" && sinTildes(it.nombre).indexOf("fractal horns") < 0; }
  function verTbColor(heroe, q) { return sinTildes(heroe) === "terrorblade" || sinTildes(q).indexOf("terrorblade") >= 0; }
  function tieneExcluida(sin, nombre) { var nm = sinTildes(nombre); return String(sin || "").split(",").some(function (p) { p = sinTildes(p).trim(); return p && nm.indexOf(p) >= 0; }); }
  function sinTildes(t) { return String(t || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase(); }
  function fmtPrecio(n) { return "S/ " + (Math.round(Number(n) * 100) / 100).toFixed(2).replace(/\.00$/, ""); }
  function itemDeDoc(d) {
    var f = (d && d.fields) || {};
    function sv(k) { return f[k] && f[k].stringValue || ""; }
    function nv(k) { return f[k] ? Number(f[k].doubleValue !== undefined ? f[k].doubleValue : (f[k].integerValue || 0)) : 0; }
    return { id: d.name.split("/").pop(), nombre: sv("nombre"), img: sv("img"), precio: nv("precio"), stock: f.stock ? nv("stock") : 1,
      tipo: sv("tipo"), heroe: sv("heroe"), ranura: sv("ranura"), rareza: sv("rareza"), calidad: sv("calidad"),
      estilos: nv("estilos"), estOk: sv("estOk"), descripcion: sv("descripcion"), steamUsd: nv("steamUsd"), steamAct: f.steamAct && f.steamAct.timestampValue || "",
      activo: f.activo ? f.activo.booleanValue !== false : true, creado: f.creado && f.creado.timestampValue || "", cooldownHasta: f.cooldownHasta && f.cooldownHasta.timestampValue || "",
      previas: pvDeCampo(f.previas).length ? pvDeCampo(f.previas) : pvLista([sv("vista")]) };
  }
  /* ===== Previsualización en el juego: campo "previas" = lista de fotos "fs:img-…" (hasta 6) de esa versión. Sin el campo = sin previsualización. ===== */
  var PV_MAX = 6;
  function pvLista(x) { var l = Array.isArray(x) ? x : (x && x.previas) || []; return l.filter(esFs).slice(0, PV_MAX); }
  function pvDeCampo(f) { var v = f && f.arrayValue && f.arrayValue.values; return Array.isArray(v) ? pvLista(v.map(function (o) { return o && o.stringValue; })) : []; }
  // Ojito que abre el visor (previa.js). modo "pill" = con texto.
  function pvOjo(it, modo) { return window.previa && pvLista(it).length ? window.previa.ojo({ nombre: it.nombre, previas: pvLista(it) }, modo) : ""; }
  function itemAFields(it) {
    var s = function (v) { return { stringValue: String(v || "") }; };
    var f = { nombre: s(it.nombre), img: s(it.img), precio: { doubleValue: Number(it.precio) }, stock: { integerValue: String(Math.max(0, Math.floor(Number(it.stock) || 0))) },
      tipo: s(it.tipo), heroe: s(it.heroe), ranura: s(it.ranura), rareza: s(it.rareza), calidad: s(it.calidad), estilos: { integerValue: String(Math.max(0, Math.min(8, Math.floor(Number(it.estilos) || 0)))) }, estOk: s(it.estOk), descripcion: s(it.descripcion), activo: { booleanValue: it.activo !== false }, steamUsd: { doubleValue: Number(it.steamUsd) > 0 ? Number(it.steamUsd) : 0 }, steamAct: { timestampValue: it.steamAct || new Date(0).toISOString() },
      creado: { timestampValue: it.creado || new Date().toISOString() } };
    // Cooldown de Steam: solo se guarda si hay fecha (sin el campo = sin cooldown).
    if (cdMs(it) > 0) f.cooldownHasta = { timestampValue: new Date(it.cooldownHasta).toISOString() };
    // Previsualización: solo se guarda si hay fotos.
    var pvl = pvLista(it); if (pvl.length) f.previas = { arrayValue: { values: pvl.map(function (r) { return { stringValue: r }; }) } };
    return { fields: f };
  }
  /* ===== Cooldown de Steam: un item recién recibido no se puede intercambiar hasta cooldownHasta. Se vende igual y se entrega al liberarse. ===== */
  function cdMs(it) { var t = it && it.cooldownHasta ? new Date(it.cooldownHasta).getTime() : 0; return isFinite(t) ? t : 0; }
  function enCooldown(it) { return cdMs(it) > Date.now(); }
  // "5 d 14 h" / "3 h 20 min" / "menos de 1 min" que falta para que se libere.
  function cdRestante(it) {
    var ms = cdMs(it) - Date.now(); if (ms <= 0) return "";
    var min = Math.ceil(ms / 60000), h = Math.floor(min / 60), d = Math.floor(h / 24);
    if (d >= 1) return d + " d " + (h % 24) + " h";
    if (h >= 1) return h + " h " + (min % 60) + " min";
    return min + " min";
  }
  function cdFechaCorta(it) { var t = cdMs(it); if (!t) return ""; var d = new Date(t), p = function (n) { return (n < 10 ? "0" : "") + n; }; return p(d.getDate()) + "/" + p(d.getMonth() + 1); }
  function fechaEntrega(iso) { var t = iso ? new Date(iso).getTime() : 0; return isFinite(t) && t ? new Date(t).toLocaleString("es-PE", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" }) : ""; }
  function cdFechaLarga(it) { return fechaEntrega(it.cooldownHasta); }
  // Candado con el tiempo que falta (tarjetas, filas de ofertas, carrito).
  function cdChipHtml(it, largo) { return enCooldown(it) ? '<span class="cdchip" title="En cooldown de Steam: se entrega al liberarse (' + esc(cdFechaLarga(it)) + ')">🔒 ' + (largo ? 'En cooldown · se libera en ' : '') + esc(cdRestante(it)) + '</span>' : ''; }
  // <input type="datetime-local"> trabaja en hora local sin zona: ida y vuelta con ISO.
  function isoALocal(iso) { var t = iso ? new Date(iso) : null; if (!t || !isFinite(t.getTime())) return ""; var p = function (n) { return (n < 10 ? "0" : "") + n; }; return t.getFullYear() + "-" + p(t.getMonth() + 1) + "-" + p(t.getDate()) + "T" + p(t.getHours()) + ":" + p(t.getMinutes()); }
  function localAIso(v) { var t = v ? new Date(v) : null; return t && isFinite(t.getTime()) ? t.toISOString() : ""; }
  function cdDefecto() { return new Date(Date.now() + 7 * 86400000).toISOString(); }
  // Campo "Cooldown" de los formularios del admin (prefijo it- o sk-).
  function cdCampoHtml(pre, F) {
    var on = !!F.cooldownHasta;
    return '<div class="field cdf"><label class="chk"><input type="checkbox" id="' + pre + 'cd"' + (on ? ' checked' : '') + '> 🔒 Está en cooldown de Steam (se vende igual y se entrega al liberarse)</label>' +
      (on ? '<div class="cdf-r"><label for="' + pre + 'cdh">Se libera el</label><input type="datetime-local" id="' + pre + 'cdh" value="' + esc(isoALocal(F.cooldownHasta)) + '"><span class="hint">' + (enCooldown(F) ? 'Faltan ' + esc(cdRestante(F)) + '.' : 'Esa fecha ya pasó: se guardará sin cooldown.') + ' Por defecto son 7 días desde ahora.</span></div>' : '') + '</div>';
  }
  function cdCampoEvento(el, pre, F, repintar) {
    if (el.id === pre + "cd") { F.cooldownHasta = el.checked ? (F.cooldownHasta || cdDefecto()) : ""; repintar(); return true; }
    if (el.id === pre + "cdh") { F.cooldownHasta = localAIso(el.value) || F.cooldownHasta; return true; }
    return false;
  }
  // Catálogo guardado en el navegador: en la siguiente visita se muestra al instante y se actualiza por detrás.
  // Solo para clientes (el admin siempre ve lo último). El precio y el stock reales igual los revisa el servidor al pagar.
  var ITEMS_GUARDA = TD.claves.items;
  function itemsGuardados() {
    try { var raw = localStorage.getItem(ITEMS_GUARDA) || "", l = raw ? JSON.parse(raw) : null; return Array.isArray(l) && l.length ? { l: l, raw: raw } : null; } catch (e) { return null; }
  }
  function cargarItems(forzar) {
    if (items.cargando || (items.cargado && !forzar)) return;
    var cliente = !(admin.puede || esAdmin()), guardado = null;
    if (cliente && !items.cargado && (guardado = itemsGuardados())) { items.lista = guardado.l; items.cargado = true; items.deGuardado = true; }
    items.cargando = true; items.err = "";
    var acc = [];
    function pag(t) {
      return fetch(BASE + "rayas_items?pageSize=300" + (t ? "&pageToken=" + encodeURIComponent(t) : ""), { cache: "no-store" }).then(function (r) {
        if (!r.ok) throw new Error("No se pudo cargar el catálogo (" + r.status + ").");
        return r.json();
      }).then(function (j) {
        (j.documents || []).forEach(function (d) { acc.push(itemDeDoc(d)); });
        return j.nextPageToken && acc.length < 2000 ? pag(j.nextPageToken) : null;
      });
    }
    pag("").then(function () {
      var txt = cliente ? JSON.stringify(acc) : "", igual = !!(guardado && items.deGuardado && guardado.raw === txt);
      items.lista = acc; items.cargado = true; items.deGuardado = false;
      if (cliente && !igual) { try { localStorage.setItem(ITEMS_GUARDA, txt); } catch (e) { /* sin espacio: no pasa nada */ } }
      return igual;
    }).catch(function (e) { if (items.deGuardado) { items.deGuardado = false; return true; } items.err = e.message || "No se pudo cargar el catálogo."; })
      .then(function (yaPintado) {
        items.cargando = false;
        if (yaPintado === true) return;            // lo guardado ya era lo último: no hace falta redibujar
        if (!guardado) aplicarRutaCatalogo();      // primera vez: igual que antes
        render(); aplicarScrollCatalogo();         // si se recargó en la página 6, baja a donde estaba
      });
  }
  function heroeCoincide(h) {
    var f = sinTildes(filtros.heroe).trim(); if (!f) return true;
    var exacto = distintos("heroe", HEROES_DOTA).some(function (x) { return sinTildes(x) === f; });
    var v = sinTildes(h || ""); return exacto ? v === f : v.indexOf(f) >= 0;
  }
  // sin = un filtro que no se aplica (para contar cuántos items hay en cada opción de ese filtro)
  function itemsFiltrados(sin) {
    var q = sinTildes(filtros.q), mn = parseFloat(filtros.min), mx = parseFloat(filtros.max);
    var l = items.lista.filter(function (it) {
      if (!it.activo && !admin.puede) return false;
      if (filtros.tipo && it.tipo !== filtros.tipo) return false;
      if (sin !== "heroe" && filtros.heroe && !heroeCoincide(it.heroe)) return false;
      if (sin !== "ranura" && filtros.ranura.length && filtros.ranura.indexOf(it.ranura) < 0) return false;
      if (sin !== "rareza" && filtros.rareza.length && filtros.rareza.indexOf(it.rareza) < 0) return false;
      if (sin !== "calidad" && filtros.calidad.length && filtros.calidad.indexOf(it.calidad) < 0) return false;
      if (isFinite(mn) && it.precio < mn) return false;
      if (isFinite(mx) && it.precio > mx) return false;
      if (q && sinTildes(it.nombre + " " + it.heroe + " " + it.tipo).indexOf(q) < 0) return false;
      if (filtros.sin && tieneExcluida(filtros.sin, it.nombre)) return false;
      if (esTbColor(it) && !verTbColor(filtros.heroe, filtros.q)) return false;
      return true;
    });
    // Mismo item con distintas versiones (gemas, precio): una sola tarjeta con el precio más bajo, como lis-skins.
    // La tarjeta representa a la mejor versión: primero las libres con stock, luego las que están en cooldown, al final las agotadas.
    var gr = {}, orden = [], rango = function (x) { return x.stock <= 0 ? 0 : enCooldown(x) ? 1 : 2; };
    l.forEach(function (it) {
      var k = sinTildes(it.nombre), g = gr[k];
      if (!g) { g = gr[k] = { rep: it, tot: 0, precios: {} }; orden.push(k); }
      g.tot += Math.max(0, it.stock); g.precios[it.precio] = 1;
      if (g.rep !== it && (rango(it) > rango(g.rep) || (rango(it) === rango(g.rep) && it.precio < g.rep.precio))) g.rep = it;
    });
    l = orden.map(function (k) { var g = gr[k]; return Object.assign({}, g.rep, { _tot: g.tot, _desde: Object.keys(g.precios).length > 1 }); });
    l.sort(function (a, b) {
      if (filtros.orden === "menor") return a.precio - b.precio;
      if (filtros.orden === "mayor") return b.precio - a.precio;
      if (filtros.orden === "nombre") return a.nombre.localeCompare(b.nombre);
      return String(b.creado).localeCompare(String(a.creado));
    });
    return l;
  }
  var SLOTS_DOTA = ["Ability 1", "Ability 2", "Ability 3", "Ability 4", "Ancient", "Announcer", "Armor", "Arms", "Back", "Belt", "Body - Head", "Costume", "Courier", "Cursor Pack", "Dire Creeps", "Dire Siege Creeps", "Dire Towers", "Gloves", "HUD Skin", "Head", "Hero Base", "Heroic Effigy", "Legs", "Loading Screen", "Mega-Kill Announcer", "Misc", "Mount", "Multikill Banner", "Music", "N/A", "Neck", "Off-Hand", "Radiant Creeps", "Radiant Siege Creeps", "Radiant Towers", "Shapeshift", "Shoulder", "Summoned Unit", "Tail", "Taunt", "Terrain", "Ultimate", "Versus Screen", "Voice", "Ward", "Weapon", "Weather"];
  var HEROES_DOTA = ["Abaddon", "Alchemist", "Ancient Apparition", "Anti-Mage", "Anti-Mage (Wei)", "Arc Warden", "Axe", "Bane", "Batrider", "Beastmaster", "Bloodseeker", "Bounty Hunter", "Brewmaster", "Bristleback", "Broodmother", "Centaur Warrunner", "Chaos Knight", "Chen", "Clinkz", "Clockwerk", "Crystal Maiden", "Dark Seer", "Dark Willow", "Dawnbreaker", "Dazzle", "Death Prophet", "Disruptor", "Doom", "Dragon Knight", "Drow Ranger", "Earth Spirit", "Earthshaker", "Elder Titan", "Ember Spirit", "Enchantress", "Enigma", "Faceless Void", "Grimstroke", "Gyrocopter", "Hoodwink", "Huskar", "Invoker", "Io", "Jakiro", "Juggernaut", "Keeper of the Light", "Kez", "Kunkka", "Largo", "Legion Commander", "Leshrac", "Lich", "Lifestealer", "Lina", "Lion", "Lone Druid", "Luna", "Lycan", "Magnus", "Marci", "Mars", "Medusa", "Meepo", "Mirana", "Monkey King", "Morphling", "Muerta", "Naga Siren", "Nature's Prophet", "Necrophos", "Night Stalker", "Nyx Assassin", "Ogre Magi", "Omniknight", "Oracle", "Outworld Destroyer", "Pangolier", "Phantom Assassin", "Phantom Lancer", "Phoenix", "Primal Beast", "Puck", "Pudge", "Pugna", "Queen of Pain", "Razor", "Riki", "Ringmaster", "Rubick", "Sand King", "Shadow Demon", "Shadow Fiend", "Shadow Shaman", "Silencer", "Skywrath Mage", "Slardar", "Slark", "Snapfire", "Sniper", "Spectre", "Spirit Breaker", "Storm Spirit", "Sven", "Techies", "Templar Assassin", "Terrorblade", "Tidehunter", "Timbersaw", "Tinker", "Tiny", "Treant Protector", "Troll Warlord", "Tusk", "Underlord", "Undying", "Ursa", "Vengeful Spirit", "Venomancer", "Viper", "Visage", "Void Spirit", "Warlock", "Weaver", "Windranger", "Winter Wyvern", "Witch Doctor", "Wraith King", "Zeus"];
  function distintos(k, base) {
    var set = {}, out = [];
    (base || []).concat(items.lista.map(function (x) { return x[k]; })).forEach(function (v) { if (v && !set[v]) { set[v] = 1; out.push(v); } });
    return out.sort(function (a, b) { return a.localeCompare(b); });
  }
  var COLOR_OPCION = { "ARCANO": "#ade55c", "INMORTAL": "#e4ae39", "LEGENDARIO": "#e455f5", "MÍTICO": "#a37dff", "RARO": "#6f8aff", "POCO COMÚN": "#7db3ec", "COMÚN": "#c3d2e3" };
  function opciones(lista, sel, vacio) {
    return '<option value="">' + esc(vacio) + '</option>' + lista.map(function (v) { return '<option value="' + esc(v) + '"' + (v === sel ? ' selected' : '') + (COLOR_OPCION[v] ? ' style="color:' + COLOR_OPCION[v] + ';font-weight:700"' : '') + '>' + esc(v) + '</option>'; }).join("");
  }
  /* Precio de referencia en el Mercado de Steam (US$) pasado a soles con el tipo de cambio de la página (COM.tc). */
  function urlSteam(it) { return "https://steamcommunity.com/market/listings/570/" + encodeURIComponent(it.nombre); }
  function steamSoles(it) { var u = Number(it.steamUsd); return u > 0 ? u * COM.tc : 0; }
  function steamHtml(it, chico) {
    var sol = steamSoles(it);
    return '<div class="isteam' + (chico ? ' grande' : '') + '"><span>' + (sol ? 'Steam: <b>' + fmtPrecio(sol) + '</b>' : 'Mercado de Steam') + '</span>' +
      '<a class="isteam-go" data-a="irSteam" href="' + esc(urlSteam(it)) + '" target="_blank" rel="noopener noreferrer" title="Ver en el Mercado de Steam" aria-label="Ver ' + esc(it.nombre) + ' en el Mercado de Steam">' +
      '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></a></div>';
  }
  function dtoSteam(it) { var sol = steamSoles(it); return sol && it.precio > 0 && it.precio < sol ? Math.round((1 - it.precio / sol) * 100) : 0; }
  // Gemas en la tarjeta del catálogo (abajo a la izquierda de la foto): su foto o la gema dibujada, como en lis-skins.
  function gemasCardHtml(it) {
    var h = gemasDe(it).slice(0, 4).map(function (g) {
      var ic = gemaIcono(g, 26); return ic ? '<span class="igem" title="' + esc((g.v || g.t) + (g.t && g.v ? " · " + g.t : "")) + '">' + ic + '</span>' : '';
    }).join("");
    return h ? '<span class="igems">' + h + '</span>' : '';
  }
  function itemCardHtml(it) {
    var agot = it.stock <= 0, col = colorRareza(it.rareza), cd = !agot && enCooldown(it), n = it._tot || it.stock, dto = agot ? 0 : dtoSteam(it);   // cd = todas sus unidades disponibles están en cooldown
    return '<article class="icard' + (agot ? ' agot' : '') + (cd ? ' cd' : '') + (it.activo ? '' : ' oculto') + '" data-a="itVer" data-id="' + esc(it.id) + '" tabindex="0" role="button" aria-label="Ver ' + esc(it.nombre) + '">' +
      '<div class="ithumb" style="--rar:' + col + '">' + (imgTag(it.img, it.nombre, ' loading="lazy"') || '<span class="sinfoto">Sin foto</span>') +
      (agot ? '<span class="itag agotado">Agotado</span>' : (n > 1 ? '<span class="itag">x' + n + '</span>' : '')) + (cd ? '<span class="itag cdtag">🔒 Cooldown</span>' : '') + (it.activo ? '' : '<span class="itag oc">Oculto</span>') + gemasCardHtml(it) + '</div>' +
      (admin.puede ? '<div class="itadmb"><button type="button" class="btn btn-ghost btn-sm" data-a="itEditar" data-id="' + esc(it.id) + '" aria-label="Editar">✎</button>' + (admin.itemDel === it.id ? '<button type="button" class="btn btn-sm itdel" data-a="itBorrarSi" data-id="' + esc(it.id) + '">¿Quitar? Sí</button>' : '<button type="button" class="btn btn-ghost btn-sm" data-a="itBorrar" data-id="' + esc(it.id) + '" aria-label="Quitar">🗑</button>') + '</div>' : '') +
      '<div class="ibody"><h4 title="' + esc(it.nombre) + '">' + esc(it.nombre) + '</h4>' +
      '<div class="iprice"><b>' + (it._desde ? '<small class="desde">desde</small> ' : '') + fmtPrecio(it.precio) + '</b>' + (dto ? '<span class="idto" title="Más barato que en el Mercado de Steam">-' + dto + '%</span>' : '') +
      (agot ? '' : '<button type="button" class="icart" data-a="carAdd" data-id="' + esc(it.id) + '" aria-label="Agregar ' + esc(it.nombre) + ' al carrito" title="Agregar al carrito">🛒</button>') + '</div></div></article>';
  }
  // Items por página = columnas que caben × filas, para que las filas salgan completas (sin huecos al final).
  var GRID_COLS = 0, GRID_SEL = ".igrid:not(.sk-grid)";
  function porPagina() { var c = GRID_COLS || 4; return c * Math.ceil(24 / c); }
  function medirCols() {
    var g = document.querySelector(GRID_SEL); if (!g) return;
    var v = getComputedStyle(g).gridTemplateColumns; if (!v || v === "none") return;
    var n = v.split(" ").filter(Boolean).length;
    // La primera medida no mueve la página (si no, la página recordada al recargar cambiaría de 6 a 5).
    if (n && n !== GRID_COLS) { var antes = porPagina(), primera = !GRID_COLS; GRID_COLS = n; if (!primera) filtros.pag = Math.floor(filtros.pag * antes / porPagina()); render(); hidratarImgs(); }
  }
  (function () { var t; window.addEventListener("resize", function () { clearTimeout(t); t = setTimeout(medirCols, 150); }); })();

  function gridItemsHtml() {
    if (items.err) return '<div class="empty frame"><div class="in"><strong>No se pudo cargar</strong><span>' + esc(items.err) + '</span></div></div>';
    if (!items.cargado) return '<div class="igrid sk-grid" aria-busy="true" aria-label="Cargando items">' + new Array(9).join('<article class="icard sk" aria-hidden="true"><div class="ithumb"></div><div class="ibody"><i class="sk-l w80"></i><i class="sk-l w50"></i><i class="sk-l w60 tall"></i></div></article>') + '</div>';
    var l = itemsFiltrados();
    if (!l.length) return '<div class="empty frame"><div class="in"><strong>' + (items.lista.length ? 'Ningún item coincide' : 'Pronto nuevos items') + '</strong><span>' + (items.lista.length ? 'Prueba con otros filtros.' : 'Estamos subiendo el catálogo.') + '</span></div></div>';
    var porPag = porPagina(), total = Math.ceil(l.length / porPag);
    setTimeout(medirCols, 0);
    if (filtros.pag >= total) filtros.pag = Math.max(0, total - 1);
    return '<div class="igrid">' + l.slice(filtros.pag * porPag, filtros.pag * porPag + porPag).map(itemCardHtml).join("") + '</div>' + paginadorHtml(total, filtros.pag, "itPag");
  }
  /* Botones de página: « 1 … 4 5 6 … 18 » (la actual resaltada). */
  function paginadorHtml(total, act, accion) {
    if (total <= 1) return "";
    var nums = [], i;
    for (i = 0; i < total; i++) if (i === 0 || i === total - 1 || Math.abs(i - act) <= 1) nums.push(i);
    var h = '<nav class="pager" aria-label="Páginas"><button type="button" class="btn btn-ghost btn-sm" data-a="' + accion + '" data-p="' + (act - 1) + '"' + (act <= 0 ? ' disabled' : '') + ' aria-label="Página anterior">‹</button>';
    nums.forEach(function (n, k) {
      if (k && n - nums[k - 1] > 1) h += '<span class="pdots">…</span>';
      h += '<button type="button" class="btn btn-sm ' + (n === act ? 'btn-yellow' : 'btn-ghost') + '" data-a="' + accion + '" data-p="' + n + '"' + (n === act ? ' aria-current="page"' : '') + '>' + (n + 1) + '</button>';
    });
    return h + '<button type="button" class="btn btn-ghost btn-sm" data-a="' + accion + '" data-p="' + (act + 1) + '"' + (act >= total - 1 ? ' disabled' : '') + ' aria-label="Página siguiente">›</button></nav>';
  }
  /* ===== COLUMNA DE FILTROS estilo LIS Skins (como el Buscador del panel del bot, Bryan 14/11/2026) =====
     Secciones que se abren y cierran (precio, héroe con retratos, rareza, calidad, ranura) con cuántos items hay en cada opción.
     En celular la columna sale como ventana lateral con "Ver resultados". */
  var filtCel = false;   // celular: columna de filtros abierta
  var mlAbiertos = { precio: true, heroe: true, rareza: true, calidad: false, ranura: false };
  function mlSec(k, titulo, res, cuerpo) {
    return '<details class="ml-sec" data-ml="' + k + '"' + (mlAbiertos[k] ? ' open' : '') + '><summary>' + titulo + '<span class="ml-res">' + esc(res || "") + '</span></summary><div class="ml-cuerpo">' + cuerpo + '</div></details>';
  }
  // Cuántos items (tarjetas) hay en cada opción de un filtro, con los demás filtros puestos
  function cuentaPor(k) { var m = {}; itemsFiltrados(k).forEach(function (it) { var v = it[k]; if (v) m[v] = (m[v] || 0) + 1; }); return m; }
  function mlOpcionesGen(k, lista, colores, sel, cnt, cls) {
    var vals = lista.filter(function (v) { return cnt[v] || sel.indexOf(v) >= 0; });
    if (!vals.length) return '<span class="ml-mini">Ningún item con los filtros de ahora.</span>';
    return '<div class="ml-lista">' + vals.map(function (v) {
      var on = sel.indexOf(v) >= 0;
      return '<label class="ml-op' + (on ? ' sel' : '') + '"><input type="checkbox" class="' + cls + '" data-k="' + k + '" value="' + esc(v) + '"' + (on ? ' checked' : '') + '>' +
        (colores ? '<i class="pt" style="background:' + (colores[v] || '#8b949e') + '"></i>' : '') + '<span>' + esc(v) + '</span><em>' + (cnt[v] || 0) + '</em></label>';
    }).join("") + '</div>';
  }
  function mlOpciones(k, lista, colores) { return mlOpcionesGen(k, lista, colores, filtros[k], cuentaPor(k), "ml-chk"); }
  function heroeBtnHtml(heroe, accion) {
    var rh = retratoHeroe(heroe);
    return '<button type="button" class="heroe-btn' + (heroe ? ' activo' : '') + '" data-a="' + accion + '">' +
      (heroe ? (rh ? '<img src="' + esc(rh) + '" alt="" referrerpolicy="no-referrer">' : '') + '<span>' + esc(heroe) + '</span><i aria-label="Quitar héroe">✕</i>' : 'Héroe: Todos') + '</button>' +
      (heroe ? '' : '<span class="ml-mini">Toca para elegir el héroe con sus retratos.</span>');
  }
  function precioResumen(mn, mx) { return mn && mx ? "S/ " + mn + " – " + mx : mn ? "desde S/ " + mn : mx ? "hasta S/ " + mx : ""; }
  function resLista(a) { return !a.length ? "" : a.length === 1 ? a[0] : a.length + " elegidas"; }
  function filtrosLadoHtml() {
    return '<div class="ml-cab"><b>Filtros</b><button type="button" class="ml-x" data-a="fCel" aria-label="Cerrar filtros">✕</button></div>' +
      mlSec("precio", "Precio", precioResumen(filtros.min, filtros.max), '<div class="ml-precio"><input id="fi-min" inputmode="decimal" placeholder="Desde S/" value="' + esc(filtros.min) + '" aria-label="Precio desde"><input id="fi-max" inputmode="decimal" placeholder="Hasta S/" value="' + esc(filtros.max) + '" aria-label="Precio hasta"></div>') +
      mlSec("heroe", "Héroe", filtros.heroe, heroeBtnHtml(filtros.heroe, "fHeroe")) +
      mlSec("ranura", "Ranura", resLista(filtros.ranura), mlOpciones("ranura", distintos("ranura", SLOTS_DOTA))) +
      mlSec("rareza", "Rareza", resLista(filtros.rareza), mlOpciones("rareza", LISTA_RAREZAS.filter(Boolean), COLOR_OPCION)) +
      mlSec("calidad", "Calidad", resLista(filtros.calidad), mlOpciones("calidad", distintos("calidad", ITEM_CALIDADES))) +
      '<button type="button" class="ml-reset" data-a="itReset">Restablecer filtros</button>' +
      '<button type="button" class="btn btn-yellow ml-ver" data-a="fCel">Ver resultados (' + (items.cargado ? itemsFiltrados().length : 0) + ')</button>';
  }
  // Redibuja la columna (conteos, resúmenes) y la lista, sin perder lo que estás escribiendo en el precio
  function pintarFiltros() {
    var a = document.querySelector("#comprar .ifilt");
    if (a) {
      var ae = document.activeElement, id = ae && a.contains(ae) ? ae.id : "", pos = id ? ae.selectionStart : null, top = a.scrollTop;
      a.innerHTML = filtrosLadoHtml(); a.scrollTop = top;
      if (id) { var n = document.getElementById(id); if (n) { n.focus(); try { n.setSelectionRange(pos, pos); } catch (e) { /* nada */ } } }
    }
    var mg = document.querySelector("#comprar .ipg-crumb"); if (mg) mg.outerHTML = migaCatalogoHtml(filtros.tipo, filtros.heroe, "");
    pintarItems();
  }
  /* ---- Héroe con retratos (como Buff / el panel del bot): agrupados por atributo, con cuántos items tiene cada uno ---- */
  var HEROES_ATRIB = {
    s: "Alchemist:alchemist|Axe:axe|Bristleback:bristleback|Centaur Warrunner:centaur|Chaos Knight:chaos_knight|Dawnbreaker:dawnbreaker|Doom:doom_bringer|Dragon Knight:dragon_knight|Earth Spirit:earth_spirit|Earthshaker:earthshaker|Elder Titan:elder_titan|Huskar:huskar|Kunkka:kunkka|Legion Commander:legion_commander|Lifestealer:life_stealer|Mars:mars|Night Stalker:night_stalker|Ogre Magi:ogre_magi|Omniknight:omniknight|Primal Beast:primal_beast|Pudge:pudge|Slardar:slardar|Spirit Breaker:spirit_breaker|Sven:sven|Tidehunter:tidehunter|Timbersaw:shredder|Tiny:tiny|Treant Protector:treant|Tusk:tusk|Underlord:abyssal_underlord|Undying:undying|Wraith King:skeleton_king",
    a: "Anti-Mage:antimage|Arc Warden:arc_warden|Bloodseeker:bloodseeker|Bounty Hunter:bounty_hunter|Clinkz:clinkz|Drow Ranger:drow_ranger|Ember Spirit:ember_spirit|Faceless Void:faceless_void|Gyrocopter:gyrocopter|Hoodwink:hoodwink|Juggernaut:juggernaut|Kez:kez|Luna:luna|Medusa:medusa|Meepo:meepo|Monkey King:monkey_king|Morphling:morphling|Naga Siren:naga_siren|Phantom Assassin:phantom_assassin|Phantom Lancer:phantom_lancer|Razor:razor|Riki:riki|Shadow Fiend:nevermore|Slark:slark|Sniper:sniper|Spectre:spectre|Templar Assassin:templar_assassin|Terrorblade:terrorblade|Troll Warlord:troll_warlord|Ursa:ursa|Viper:viper|Weaver:weaver",
    i: "Ancient Apparition:ancient_apparition|Chen:chen|Crystal Maiden:crystal_maiden|Dark Seer:dark_seer|Dark Willow:dark_willow|Disruptor:disruptor|Enchantress:enchantress|Grimstroke:grimstroke|Invoker:invoker|Jakiro:jakiro|Keeper of the Light:keeper_of_the_light|Leshrac:leshrac|Lich:lich|Lina:lina|Lion:lion|Muerta:muerta|Nature's Prophet:furion|Necrophos:necrolyte|Oracle:oracle|Outworld Destroyer:obsidian_destroyer|Puck:puck|Pugna:pugna|Queen of Pain:queenofpain|Ringmaster:ringmaster|Rubick:rubick|Shadow Demon:shadow_demon|Shadow Shaman:shadow_shaman|Silencer:silencer|Skywrath Mage:skywrath_mage|Storm Spirit:storm_spirit|Tinker:tinker|Warlock:warlock|Witch Doctor:witch_doctor|Zeus:zuus",
    u: "Abaddon:abaddon|Bane:bane|Batrider:batrider|Beastmaster:beastmaster|Brewmaster:brewmaster|Broodmother:broodmother|Clockwerk:rattletrap|Dazzle:dazzle|Death Prophet:death_prophet|Enigma:enigma|Io:wisp|Lone Druid:lone_druid|Lycan:lycan|Magnus:magnataur|Marci:marci|Mirana:mirana|Nyx Assassin:nyx_assassin|Pangolier:pangolier|Phoenix:phoenix|Sand King:sand_king|Snapfire:snapfire|Techies:techies|Vengeful Spirit:vengefulspirit|Venomancer:venomancer|Visage:visage|Void Spirit:void_spirit|Windranger:windrunner|Winter Wyvern:winter_wyvern",
  };
  var HEROE_INFO = (function () {
    var m = {};
    Object.keys(HEROES_ATRIB).forEach(function (a) { HEROES_ATRIB[a].split("|").forEach(function (p) { var x = p.split(":"); m[x[0]] = { n: x[0], k: x[1], attr: a }; }); });
    return m;
  })();
  var ATRIB = { s: ["Fuerza", "#e5534b"], a: ["Agilidad", "#3fb950"], i: ["Inteligencia", "#58a6ff"], u: ["Universal", "#d29922"], o: ["Otros", "#8b949e"] };
  function retratoHeroe(n) { var h = HEROE_INFO[n]; return h && h.k ? "https://cdn.cloudflare.steamstatic.com/apps/dota2/images/dota_react/heroes/" + h.k + ".png" : ""; }
  var selHeroe = { attr: "", q: "", soloCon: true, modo: "comprar" }, hdlg = null;
  function abrirHeroes() {
    selHeroe.q = "";
    if (!hdlg) { hdlg = document.createElement("div"); hdlg.className = "hdlg"; document.body.appendChild(hdlg); }
    hdlg.innerHTML = '<div class="scrim scrim-top" data-a="hCerrar"></div><div class="hdlg-box" role="dialog" aria-modal="true" aria-label="Elegir héroe">' +
      '<div class="h-top"><b class="h-tit">Elige un héroe</b><button type="button" class="btn btn-ghost btn-sm" data-a="hCerrar">Cerrar</button>' +
      '<input id="h-q" type="search" placeholder="Buscar héroe…" autocomplete="off">' +
      '<div class="h-attr" role="group" aria-label="Atributo"></div>' +
      '<label class="h-solo"><input type="checkbox" id="h-solo"' + (selHeroe.soloCon ? ' checked' : '') + '> Solo con items</label></div>' +
      '<div class="h-cuerpo" id="h-cuerpo"></div></div>';
    document.body.classList.add("hdlg-on");
    pintarHeroes();
    if (window.innerWidth > 820) { var q = document.getElementById("h-q"); if (q) q.focus(); }
  }
  function cerrarHeroes() { if (hdlg) hdlg.innerHTML = ""; document.body.classList.remove("hdlg-on"); }
  function pintarHeroes() {
    var box = document.getElementById("h-cuerpo"); if (!box) return;
    var at = hdlg.querySelector(".h-attr");
    if (at) at.innerHTML = [["", "Todos"], ["s", "Fuerza"], ["a", "Agilidad"], ["i", "Inteligencia"], ["u", "Universal"]].map(function (x) { return '<button type="button" class="itab' + (selHeroe.attr === x[0] ? ' on' : '') + '" data-a="hAttr" data-v="' + x[0] + '">' + x[1] + '</button>'; }).join("");
    var esVen = selHeroe.modo === "vender", heroeAct = esVen ? ven.f.heroe : filtros.heroe;
    var cnt = esVen ? venCuentaPor("heroe") : cuentaPor("heroe"), q = sinTildes(selHeroe.q).trim(), grupos = { s: [], a: [], i: [], u: [], o: [] };
    var nombres = Object.keys(HEROE_INFO);
    Object.keys(cnt).forEach(function (n) { if (!HEROE_INFO[n]) nombres.push(n); });   // héroes que no están en la lista (nuevos o con otro nombre)
    nombres.forEach(function (n) {
      var h = HEROE_INFO[n] || { n: n, k: "", attr: "o" }, c = cnt[n] || 0;
      if (selHeroe.attr && h.attr !== selHeroe.attr) return;
      if (q && sinTildes(n).indexOf(q) < 0) return;
      if (selHeroe.soloCon && !c) return;
      grupos[h.attr].push({ n: n, k: h.k, c: c });
    });
    var html = Object.keys(grupos).filter(function (a) { return grupos[a].length; }).map(function (a) {
      var l = grupos[a].sort(function (x, y) { return x.n.localeCompare(y.n); });
      return '<h4><i style="background:' + ATRIB[a][1] + '"></i>' + ATRIB[a][0] + ' <small>' + l.filter(function (h) { return h.c; }).length + ' con items</small></h4><div class="h-grid">' +
        l.map(function (h) {
          var src = retratoHeroe(h.n);
          return '<button type="button" class="' + (h.c ? '' : 'cero') + (h.n === heroeAct ? ' sel' : '') + '" data-a="hElegir" data-v="' + esc(h.n) + '" title="' + esc(h.n) + ': ' + h.c + (h.c === 1 ? ' item' : ' items') + '">' +
            (src ? '<img src="' + esc(src) + '" alt="" loading="lazy" referrerpolicy="no-referrer">' : '<span class="h-sin" aria-hidden="true">' + esc(h.n.charAt(0)) + '</span>') + '<span>' + esc(h.n) + '</span>' + (h.c ? '<em>' + h.c + '</em>' : '') + '</button>';
        }).join("") + '</div>';
    }).join("");
    box.innerHTML = html || '<div class="empty"><strong>Ningún héroe</strong><span>' + (selHeroe.soloCon ? 'Quita "Solo con items" o cambia la búsqueda.' : 'Prueba con otro nombre.') + '</span></div>';
  }
  function chipsActivos() {
    var l = [];
    if (filtros.tipo) l.push(["tipo", "Tipo", filtros.tipo]);
    if (filtros.heroe) l.push(["heroe", "Héroe", filtros.heroe]);
    filtros.rareza.forEach(function (v) { l.push(["rareza:" + v, "Rareza", v]); });
    filtros.calidad.forEach(function (v) { l.push(["calidad:" + v, "Calidad", v]); });
    filtros.ranura.forEach(function (v) { l.push(["ranura:" + v, "Ranura", v]); });
    if (filtros.min || filtros.max) l.push(["precio", "Precio", filtros.min && filtros.max ? "S/ " + filtros.min + " – S/ " + filtros.max : filtros.min ? "desde S/ " + filtros.min : "hasta S/ " + filtros.max]);
    if (filtros.q) l.push(["q", "Búsqueda", filtros.q]);
    if (filtros.sin) l.push(["sin", "Sin", filtros.sin]);
    return l;
  }
  function chipsHtml() {
    var l = chipsActivos();
    if (!l.length) return "";
    return l.map(function (c) { return '<button type="button" class="fchip" data-a="itQuitar" data-k="' + c[0] + '" aria-label="Quitar filtro ' + esc(c[1]) + '"><span>' + esc(c[1]) + ': <b>' + esc(c[2]) + '</b></span><i aria-hidden="true">✕</i></button>'; }).join("") +
      (l.length > 1 ? '<button type="button" class="fchip limpiar" data-a="itReset">Quitar todo</button>' : '');
  }
  function pintarItems() {
    var g = document.getElementById("itemsGrid"); if (!g) return;
    var ch = document.getElementById("itemsChips"); if (ch) ch.innerHTML = chipsHtml();
    var fc = document.getElementById("filtCount"); if (fc) { var n = chipsActivos().filter(function (c) { return c[0] !== "q"; }).length; fc.textContent = n ? n : ""; }
    g.innerHTML = gridItemsHtml(); hidratarImgs();
    var c = document.getElementById("itemsCuenta"); if (c) c.textContent = items.cargado ? itemsFiltrados().length + " items" : "";
    guardarCatalogo();
  }
  /* ===== Recordar dónde estaba el cliente en el catálogo: búsqueda, filtros, página y altura =====
     Se guarda en sessionStorage (solo esta pestaña). Así, al recargar o al volver de un item,
     sigue en la misma página y a la misma altura en vez de volver a la página 1. */
  var CAT_GUARDA = TD.id + "_catalogo_v1", catScroll = null;
  function guardarCatalogo() {
    if (vistaActual !== "comprar" || idItemHash() || !items.cargado || catScroll !== null) return;
    try { sessionStorage.setItem(CAT_GUARDA, JSON.stringify({ r: rutaCatalogo(filtros.tipo, filtros.heroe), f: filtros, y: Math.round(window.scrollY || 0) })); } catch (e) { /* sin permiso: no pasa nada */ }
  }
  // Vuelve a poner lo guardado si es de la misma ruta (#comprar, #comprar/wearable/…). Devuelve true si restauró.
  function restaurarCatalogo(ruta) {
    var s = null;
    try { s = JSON.parse(sessionStorage.getItem(CAT_GUARDA) || "null"); } catch (e) { s = null; }
    if (!s || !s.f || s.r !== (ruta || rutaCatalogo(filtros.tipo, filtros.heroe))) return false;
    var v = filtrosVacios();
    Object.keys(v).forEach(function (k) {
      var x = s.f[k];
      if (Array.isArray(v[k])) { if (Array.isArray(x)) filtros[k] = x.filter(function (e) { return typeof e === "string"; }); }
      else if (k === "pag") filtros.pag = Math.max(0, Math.floor(Number(x) || 0));
      else if (typeof x === "string") filtros[k] = x;
    });
    catScroll = Math.max(0, Number(s.y) || 0);
    return true;
  }
  // Baja a la altura guardada cuando la lista ya está dibujada (espera a que se midan las columnas).
  function aplicarScrollCatalogo() {
    if (catScroll === null || !items.cargado) return;
    setTimeout(function () {
      if (catScroll === null) return;
      var y = catScroll; catScroll = null;
      if (vistaActual === "comprar" && !idItemHash()) window.scrollTo(0, y);
      guardarCatalogo();
    }, 80);
  }
  (function () {
    var t;
    window.addEventListener("scroll", function () { clearTimeout(t); t = setTimeout(guardarCatalogo, 200); }, { passive: true });
    window.addEventListener("pagehide", guardarCatalogo);
  })();
  /* ===== Rutas por niveles, como lis-skins: #comprar/<tipo>/<héroe> ===== */
  function slug(t) { return sinTildes(String(t || "")).replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, ""); }
  function rutaCatalogo(tipo, heroe) {
    return "#comprar" + (tipo || heroe ? "/" + (tipo ? slug(tipo) : "todos") : "") + (heroe ? "/" + slug(heroe) : "");
  }
  function aplicarRutaCatalogo() {
    var m = String(location.hash || "").match(/^#\/?comprar\/([^\/?]*)(?:\/([^\/?]*))?/);
    if (!m) return false;
    var a = decodeURIComponent(m[1] || ""), b = decodeURIComponent(m[2] || ""), antesT = filtros.tipo, antesH = filtros.heroe;
    filtros.tipo = ""; filtros.heroe = "";
    ITEM_TIPOS.forEach(function (t) { if (slug(t) === a) filtros.tipo = t; });
    if (b) distintos("heroe", HEROES_DOTA).forEach(function (h) { if (slug(h) === b) filtros.heroe = h; });
    if (filtros.tipo !== antesT || filtros.heroe !== antesH) filtros.pag = 0;   // misma ruta: se queda en su página
    return true;
  }
  // Deja la dirección de la barra igual a los filtros (sin recargar ni ensuciar el historial).
  function sincHash() {
    if (vistaActual !== "comprar" || idItemHash()) return;
    var r = rutaCatalogo(filtros.tipo, filtros.heroe);
    if (location.hash !== r) { try { history.replaceState(null, "", location.pathname + location.search + r); } catch (e) { /* sin historial */ } }
  }
  function migaCatalogoHtml(tipo, heroe, nombre) {
    // Igual que la ruta del perfil: texto simple con "/" y la página actual sin enlace.
    var sep = '<span class="sep" aria-hidden="true">/</span>';
    var partes = [['Inicio', '#inicio'], ['Comprar items', '#comprar']];
    if (tipo) partes.push([tipo, rutaCatalogo(tipo, "")]);
    if (heroe) partes.push([heroe, rutaCatalogo(tipo, heroe)]);
    if (nombre) partes.push([nombre, ""]);
    return '<nav class="ipg-crumb" aria-label="Ruta">' + partes.map(function (p, k) {
      return k === partes.length - 1 ? '<span class="act" aria-current="page">' + esc(p[0]) + '</span>' : '<a href="' + p[1] + '">' + esc(p[0]) + '</a>';
    }).join(sep) + '</nav>';
  }

  function parecidosHtml(it) {
    var l = items.lista.filter(function (x) { return x.id !== it.id && sinTildes(x.nombre) !== sinTildes(it.nombre) && x.stock > 0 && (x.activo || admin.puede); });
    var mismo = l.filter(function (x) { return it.heroe && x.heroe === it.heroe; }), tipo = l.filter(function (x) { return x.tipo === it.tipo && (!it.heroe || x.heroe !== it.heroe); });
    var vistos = {}, out = [];
    mismo.concat(tipo).forEach(function (x) { var k = sinTildes(x.nombre); if (!vistos[k] && out.length < 14) { vistos[k] = 1; out.push(x); } });
    if (!out.length) return '';
    return '<div class="ofr"><div class="ofr-top"><h3>✨ También te puede interesar</h3><div class="rel-flechas"><button type="button" class="rel-f" data-a="relMov" data-d="-1" aria-label="Anterior">←</button><button type="button" class="rel-f" data-a="relMov" data-d="1" aria-label="Siguiente">→</button></div></div><div class="rel-fila">' + out.map(itemCardHtml).join("") + '</div></div>';
  }
  /* ===== Atajos del catálogo (como los cuadros de arriba en la app de BUFF). Se guardan en estado.atajos; el admin los crea desde aquí mismo. ===== */
  var ATJ_COLORES = ["#e5484d", "#2bb8b0", "#8a1f2b", "#e4ae39", "#8847ff", "#3d7bff"];
  function atajoCoincide(a, it) {
    if (a.tipo && it.tipo !== a.tipo) return false;
    if (a.heroe && sinTildes(it.heroe) !== sinTildes(a.heroe)) return false;
    if (a.rareza && it.rareza !== a.rareza) return false;
    if (a.q && sinTildes(it.nombre + " " + it.heroe + " " + it.tipo).indexOf(sinTildes(a.q)) < 0) return false;
    if (a.sin && tieneExcluida(a.sin, it.nombre)) return false;
    if (esTbColor(it) && !verTbColor(a.heroe, a.q)) return false;
    return true;
  }
  // Sin foto propia, el atajo muestra la del item más caro que encuentra.
  function atajoFoto(a) {
    if (a.img) return a.img;
    var m = null;
    items.lista.forEach(function (it) { if (it.img && it.activo && it.stock > 0 && atajoCoincide(a, it) && (!m || it.precio > m.precio)) m = it; });
    return m ? m.img : "";
  }
  function atajoActivo(a) {
    if (a.accion === "heroes") return !!filtros.heroe;
    return filtros.q === a.q && filtros.sin === (a.sin || "") && filtros.tipo === a.tipo && sinTildes(filtros.heroe) === sinTildes(a.heroe) && filtros.rareza.join("|") === (a.rareza || "") && !filtros.calidad.length && !filtros.ranura.length && !filtros.min && !filtros.max;
  }
  function atajoTexto(hex) {   // letra oscura sobre colores claros
    var n = parseInt(hex.slice(1), 16), l = (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
    return l > 0.62 ? "#14161f" : "#fff";
  }
  function atajoCuadro(a, k) {
    var f = atajoFoto(a);
    return '<div class="atj-w"><button type="button" class="atj' + (k >= 0 && atajoActivo(a) ? ' on' : '') + '"' + (k >= 0 ? ' data-a="atajo" data-i="' + k + '"' : ' tabindex="-1"') + ' style="--atj:' + esc(a.color) + ';--atj-t:' + atajoTexto(a.color) + '">' +
      '<span class="atj-f">' + (f ? imgTag(f, "", ' loading="lazy"') : '') + '</span><span class="atj-n">' + esc(a.nombre || "Nombre") + '</span></button>' +
      (admin.puede && k >= 0 ? '<button type="button" class="atj-ed" data-a="atjEditar" data-i="' + k + '" aria-label="Editar atajo ' + esc(a.nombre) + '" title="Editar">✎</button>' +
        '<span class="atj-mov">' + (k > 0 ? '<button type="button" data-a="atjMoverRapido" data-i="' + k + '" data-d="-1" aria-label="Mover ' + esc(a.nombre) + ' a la izquierda" title="Mover a la izquierda">◀</button>' : '') +
        (k < estado.atajos.length - 1 ? '<button type="button" data-a="atjMoverRapido" data-i="' + k + '" data-d="1" aria-label="Mover ' + esc(a.nombre) + ' a la derecha" title="Mover a la derecha">▶</button>' : '') + '</span>' : '') + '</div>';
  }
  // Atajos que se perdieron el 31-12-2026 (una pestaña vieja del panel publicó la lista vacía). Recuperados de la sesión del 3-12
  // (nombres, orden, colores y filtros) y de las fotos que siguen guardadas. Sale el botón "Restaurar" solo si la lista está vacía.
  var ATJ_RECUPERADOS = [
    { nombre: "HEROES", img: "fs:img-mx3r4ay87d0s", color: "#8847ff", accion: "heroes" },
    { nombre: "CARMESIS", img: "fs:img-mx03jvbx1yfm", color: "#e5484d", q: "crimson" },
    { nombre: "ARCANAS", img: "fs:img-mx0406dwcjs3", color: "#2bb8b0", rareza: "ARCANO" },
    { nombre: "TERRORBLADES", img: "fs:img-mx011rpop0zf", color: "#8a1f2b", heroe: "Terrorblade" },
    { nombre: "MENSAJEROS", img: "fs:img-mx0s89rz5ade", color: "#e4ae39", tipo: "Courier" },
    { nombre: "INFUSADOS", img: "fs:img-mx6hd2y2krgp", color: "#8847ff", q: "infused" },
    { nombre: "INUSUALES", img: "fs:img-mx6isusllffq", color: "#8650ac", q: "unusual" },
    { nombre: "CLIMAS", img: "fs:img-mx77y49nkw3k", color: "#3d8bff", q: "weather" },
    { nombre: "OTROS", img: "fs:img-mx77ytkdry1b", color: "#c9932f", tipo: "Otro", sin: "taunt, music" },
    { nombre: "WARDS", img: "fs:img-mx77zjh4640j", color: "#e8891c", tipo: "Ward" },
    { nombre: "VOCES Y MÚSICA", img: "fs:img-mx78012zcasm", color: "#c2185b", q: "pack", sin: "pack-ice, ardalan, cursor" }
  ];
  function atajosHtml() {
    var l = estado.atajos || [];
    if (!l.length && !admin.puede) return '';
    // Si no caben todos, la fila se desliza: flechas a los lados, rueda del mouse y dedo en el celular.
    return '<div class="atj-cont"><button type="button" class="atj-flecha izq" data-a="atjDesliza" data-d="-1" aria-label="Ver atajos anteriores" tabindex="-1">‹</button>' +
      '<div class="atj-fila" aria-label="Atajos">' + l.map(atajoCuadro).join("") +
      (admin.puede && !l.length ? '<div class="atj-w"><button type="button" class="atj atj-mas atj-rest" data-a="atjRestaurar"><span class="atj-f">♻</span><span class="atj-n">Restaurar los 11 atajos</span></button></div>' : '') +
      (admin.puede && l.length < 12 ? '<div class="atj-w"><button type="button" class="atj atj-mas" data-a="atjNuevo"><span class="atj-f">＋</span><span class="atj-n">Agregar atajo</span></button></div>' : '') + '</div>' +
      '<button type="button" class="atj-flecha der" data-a="atjDesliza" data-d="1" aria-label="Ver más atajos" tabindex="-1">›</button></div>' +
      (admin.puede && admin.atj ? atajoFormHtml() : '');
  }
  // Muestra u oculta las flechas según haya atajos escondidos a la izquierda o a la derecha.
  function atajosFlechas() {
    var f = document.querySelector(".atj-fila"), c = f && f.parentNode;
    if (!c) return;
    c.classList.toggle("puede-izq", f.scrollLeft > 2);
    c.classList.toggle("puede-der", f.scrollLeft + f.clientWidth < f.scrollWidth - 2);
  }
  function atajosMontar(x) {
    var f = document.querySelector(".atj-fila");
    if (!f) return;
    if (x) f.scrollLeft = x;
    else {   // el atajo activo, si quedó fuera de la vista, se trae a la vista
      var on = f.querySelector(".atj.on");
      if (on) { var w = on.parentNode; if (w.offsetLeft + w.offsetWidth > f.clientWidth) f.scrollLeft = w.offsetLeft - (f.clientWidth - w.offsetWidth) / 2; }
    }
    f.addEventListener("scroll", atajosFlechas, { passive: true });
    // Rueda del mouse (arriba/abajo) sobre la fila = deslizar de lado, mientras queden atajos por ver; en los extremos baja la página normal.
    f.addEventListener("wheel", function (e) {
      if (e.ctrlKey || Math.abs(e.deltaY) <= Math.abs(e.deltaX) || f.scrollWidth <= f.clientWidth + 2) return;
      var max = f.scrollWidth - f.clientWidth;
      if ((e.deltaY > 0 && f.scrollLeft >= max - 1) || (e.deltaY < 0 && f.scrollLeft <= 1)) return;
      e.preventDefault();
      f.scrollLeft = Math.max(0, Math.min(max, f.scrollLeft + e.deltaY * (e.deltaMode === 1 ? 40 : 1)));
    }, { passive: false });
    atajosFlechas();
  }
  window.addEventListener("resize", function () { atajosFlechas(); });
  function atajoFormHtml() {
    var A = admin.atj, F = A.F, nuevo = A.i < 0, hr = F.accion === "heroes", n = items.lista.filter(function (it) { return it.activo && atajoCoincide(F, it); }).length;
    var c = function (id, lab, h) { return '<div class="field"><label for="' + id + '">' + lab + '</label>' + h + '</div>'; };
    return '<div class="atj-form frame"><div class="in"><b>' + (nuevo ? 'Nuevo atajo' : 'Editar atajo') + '</b>' +
      '<p class="hint">' + (hr ? 'Al tocarlo se abre la lista de héroes ("Elige un héroe") y el cliente ve los items del héroe que escoja.' : 'El atajo es un botón con foto. Al tocarlo, el cliente ve solo los items que cumplen lo que elijas aquí. Llena al menos una de las 4 opciones de "Qué muestra".') + '</p>' +
      '<div class="atj-cols"><div class="atj-prev">' + atajoCuadro(F, -1) +
      '<label class="btn btn-ghost btn-sm">' + (A.subiendo ? 'Subiendo…' : '📷 Subir foto') + '<input type="file" class="atjfile" accept="image/*" hidden' + (A.subiendo ? ' disabled' : '') + '></label>' +
      (F.img ? '<button type="button" class="btn btn-ghost btn-sm" data-a="atjSinFoto">Quitar foto</button>' : '<span class="hint">Sin foto usa la del item más caro.</span>') + '</div>' +
      '<div class="atj-campos">' +
      c("atj-nombre", "Nombre del atajo", '<input id="atj-nombre" type="text" maxlength="24" placeholder="Ej. Arcanas" value="' + esc(F.nombre) + '">') +
      c("atj-color", "Color", '<input id="atj-color" type="color" value="' + esc(F.color) + '">') +
      c("atj-accion", "Al tocarlo", '<select id="atj-accion"><option value=""' + (hr ? '' : ' selected') + '>Muestra items filtrados</option><option value="heroes"' + (hr ? ' selected' : '') + '>Abre la lista de héroes</option></select>') +
      (hr ? '' : '<div class="atj-sub">Qué muestra</div>' +
      c("atj-rareza", "Rareza", '<select id="atj-rareza">' + opciones(LISTA_RAREZAS.filter(Boolean), F.rareza, "Todas") + '</select>') +
      c("atj-tipo", "Tipo", '<select id="atj-tipo">' + opciones(ITEM_TIPOS, F.tipo, "Todos") + '</select>') +
      c("atj-heroe", "Héroe", '<select id="atj-heroe">' + opciones(distintos("heroe", HEROES_DOTA), F.heroe, "Todos") + '</select>') +
      c("atj-q", "Palabra en el nombre", '<input id="atj-q" type="text" maxlength="40" placeholder="Ej. crimson" value="' + esc(F.q) + '">') +
      c("atj-sin", "No mostrar los que digan", '<input id="atj-sin" type="text" maxlength="80" placeholder="Ej. pique, otro nombre" value="' + esc(F.sin) + '">')) +
      '</div></div>' +
      (hr ? '' : '<p class="hint atj-cuenta">' + (F.q || F.tipo || F.heroe || F.rareza ? 'Con esto salen <b>' + n + '</b> items.' + (n ? '' : ' Revisa las opciones: ahora mismo no saldría ninguno.') : 'Todavía no eliges qué muestra.') + '</p>') +
      (A.msg ? '<p class="msg err">' + esc(A.msg) + '</p>' : '') +
      '<div class="atj-btns"><button type="button" class="btn btn-yellow btn-sm" data-a="atjGuardar">Guardar y publicar</button>' +
      (nuevo ? '<label class="atj-ini"><input type="checkbox" id="atj-primero"' + (A.primero ? ' checked' : '') + '> Ponerlo primero</label>' : '<button type="button" class="btn btn-ghost btn-sm" data-a="atjMover" data-d="-99"' + (A.i <= 0 ? ' disabled' : '') + '>⇤ Al inicio</button><button type="button" class="btn btn-ghost btn-sm" data-a="atjMover" data-d="-1"' + (A.i <= 0 ? ' disabled' : '') + '>← Mover</button><button type="button" class="btn btn-ghost btn-sm" data-a="atjMover" data-d="1"' + (A.i >= estado.atajos.length - 1 ? ' disabled' : '') + '>Mover →</button><button type="button" class="btn btn-ghost btn-sm atj-borrar" data-a="atjBorrar">🗑 Borrar</button>') +
      '<button type="button" class="btn btn-ghost btn-sm" data-a="atjCancelar">Cancelar</button></div></div></div>';
  }
  // Pasa lo escrito en el formulario a admin.atj.F (antes de redibujar o guardar).
  function atajoLeer() {
    var A = admin.atj; if (!A) return;
    var v = function (id) { var el = document.getElementById(id); return el ? el.value : null; };
    ["nombre", "color", "q", "sin", "tipo", "heroe", "rareza", "accion"].forEach(function (k) { var x = v("atj-" + k); if (x !== null) A.F[k] = x; });
    var pr = document.getElementById("atj-primero"); if (pr) A.primero = pr.checked;
    A.F = limpiarAtajo(A.F);
  }
  function atajoClick(a, t) {
    var A = admin.atj, i = Number(t.getAttribute("data-i"));
    if (a === "atajo") {
      var at = estado.atajos[i]; if (!at) return true;
      if (at.accion === "heroes") { selHeroe.modo = "comprar"; selHeroe.limpiar = true; abrirHeroes(); return true; }
      var act = atajoActivo(at), ord = filtros.orden;
      filtros = filtrosVacios(); filtros.orden = ord; avisoNuevoItem = false;
      if (!act) { filtros.q = at.q; filtros.sin = at.sin || ""; filtros.tipo = at.tipo; filtros.heroe = at.heroe; filtros.rareza = at.rareza ? [at.rareza] : []; }
      render(); sincHash(); return true;
    }
    if (a === "atjDesliza") {
      var fl = document.querySelector(".atj-fila");
      if (fl) fl.scrollBy({ left: Number(t.getAttribute("data-d")) * Math.max(160, fl.clientWidth * 0.8), behavior: "smooth" });
      return true;
    }
    if (a.indexOf("atj") !== 0) return false;
    if (!admin.puede) return true;
    if (a === "atjMoverRapido") {
      var dd = Number(t.getAttribute("data-d")), jj = i + dd, L = estado.atajos;
      if (L[i] && jj >= 0 && jj < L.length) { var tt = L[i]; L[i] = L[jj]; L[jj] = tt; if (admin.atj && admin.atj.i === i) admin.atj.i = jj; else if (admin.atj && admin.atj.i === jj) admin.atj.i = i; marcarSucio(); publicar(); return true; }
      render(); return true;
    }
    if (a === "atjRestaurar") { if (!(estado.atajos || []).length) { estado.atajos = ATJ_RECUPERADOS.map(limpiarAtajo); admin.atj = null; marcarSucio(); publicar(); } return true; }
    if (a === "atjNuevo") admin.atj = { i: -1, F: limpiarAtajo({ color: ATJ_COLORES[estado.atajos.length % ATJ_COLORES.length] }), msg: "" };
    else if (a === "atjEditar") admin.atj = estado.atajos[i] ? { i: i, F: clone(estado.atajos[i]), msg: "" } : null;
    else if (a === "atjCancelar") admin.atj = null;
    else if (A && a === "atjSinFoto") { atajoLeer(); admin.atj.F.img = ""; }
    else if (A && a === "atjBorrar") { estado.atajos.splice(A.i, 1); admin.atj = null; marcarSucio(); publicar(); return true; }
    else if (A && a === "atjMover") {
      var d = Number(t.getAttribute("data-d")), j = d === -99 ? 0 : A.i + d;
      if (d === -99 && A.i > 0) { atajoLeer(); estado.atajos.unshift(estado.atajos.splice(A.i, 1)[0]); A.i = 0; marcarSucio(); publicar(); return true; }
      if (j >= 0 && j < estado.atajos.length) { var tmp = estado.atajos[A.i]; estado.atajos[A.i] = estado.atajos[j]; estado.atajos[j] = tmp; A.i = j; marcarSucio(); publicar(); return true; }
    }
    else if (A && a === "atjGuardar") {
      atajoLeer(); A = admin.atj; var F = A.F;
      if (!F.nombre) A.msg = "Ponle un nombre al atajo.";
      else if (F.accion !== "heroes" && !(F.q || F.tipo || F.heroe || F.rareza)) A.msg = "Elige qué muestra: rareza, tipo, héroe o una palabra.";
      else if (A.subiendo) A.msg = "Espera a que termine de subir la foto.";
      else { if (A.i < 0) estado.atajos[A.primero ? "unshift" : "push"](F); else estado.atajos[A.i] = F; admin.atj = null; marcarSucio(); publicar(); return true; }
    }
    render(); return true;
  }
  function atajoEvento(el) {
    if (!admin.atj || !el) return false;
    if (el.classList && el.classList.contains("atjfile") && el.files && el.files[0]) {
      var fi = el.files[0]; el.value = ""; atajoLeer();
      editorFoto(fi).then(function (listo) {
        if (!listo || !admin.atj) return;
        admin.atj.subiendo = true; admin.atj.msg = ""; render();
        return subirImagen(listo, 640).then(function (ref) { if (admin.atj) { admin.atj.F.img = ref; admin.atj.subiendo = false; } render(); });
      }).catch(function (e) { if (admin.atj) { admin.atj.subiendo = false; admin.atj.msg = (e && e.message) || "No se pudo subir la foto."; } render(); });
      return true;
    }
    if (/^atj-(color|tipo|heroe|rareza|accion)$/.test(el.id || "")) { atajoLeer(); render(); return true; }
    return false;
  }
  // Nombre y palabra: se actualiza la muestra mientras escribe, sin redibujar (redibujar al salir del campo se comería el clic en "Guardar").
  document.addEventListener("input", function (ev) {
    var el = ev.target; if (!admin.atj || !el || (el.id !== "atj-nombre" && el.id !== "atj-q" && el.id !== "atj-sin")) return;
    if (el.id === "atj-nombre") { var n = document.querySelector(".atj-prev .atj-n"); if (n) n.textContent = el.value.trim() || "Nombre"; return; }
    var F = limpiarAtajo(Object.assign({}, admin.atj.F, { nombre: "x" })), c = document.querySelector(".atj-cuenta");
    ["q", "sin", "tipo", "heroe", "rareza"].forEach(function (k) { var s = document.getElementById("atj-" + k); if (s) F[k] = s.value; });
    if (c) c.innerHTML = F.q || F.tipo || F.heroe || F.rareza ? 'Con esto salen <b>' + items.lista.filter(function (it) { return it.activo && atajoCoincide(F, it); }).length + '</b> items.' : 'Todavía no eliges qué muestra.';
  });
  function comprarHtml() {
    if (idItemHash()) return paginaItemHtml(idItemHash());
    var tabs = ['<button type="button" class="itab' + (!filtros.tipo ? ' on' : '') + '" data-a="itTipo" data-v="">Todos</button>'].concat(ITEM_TIPOS.map(function (t) {
      return '<button type="button" class="itab' + (filtros.tipo === t ? ' on' : '') + '" data-a="itTipo" data-v="' + esc(t) + '">' + esc(t) + '</button>';
    })).join("");
    var nFilt = chipsActivos().filter(function (c) { return c[0] !== "q"; }).length;
    var filt = '<div class="ml-fondo" data-a="fCel" aria-hidden="true"></div><aside class="ifilt ml' + (filtCel ? ' abierto' : '') + '" aria-label="Filtros">' + filtrosLadoHtml() + '</aside>';
    return '<section class="section gutter cat cat-lista" id="comprar"><div class="wrap">' + (filtros.tipo || filtros.heroe ? migaCatalogoHtml(filtros.tipo, filtros.heroe, "") : '') +
      '<h1 class="cat-t cat-oculto">Comprar items de Dota 2</h1>' + atajosHtml() +
      (estado.secciones.items ? '' : '<p class="hint" style="text-align:center">🔒 Esta sección está oculta: solo tú (administrador) la ves. Actívala con el interruptor de abajo cuando esté lista.</p>') + switchItems() +
      (admin.puede ? '<div class="itadm frame"><div class="in"><b>Modo administrador</b><button type="button" class="btn btn-yellow btn-sm" data-a="itNuevo">+ Agregar item</button><button type="button" class="btn btn-ghost btn-sm" data-a="stkAbrir">📦 Stock de items</button><button type="button" class="btn btn-ghost btn-sm" data-a="stRefrescar"' + (admin.st && admin.st.corriendo ? ' disabled' : '') + '>' + (admin.st && admin.st.corriendo ? 'Actualizando…' : '↻ Precios de Steam') + '</button><span class="hint">' + esc(admin.st && admin.st.msg || '') + '</span><span class="hint">Pasa por una tarjeta y usa ✎ para editar o 🗑 para quitarla. Los cambios se guardan al instante.</span></div></div>' + importarHtml() : '') +
      '<div class="itabs">' + tabs + '</div>' +
      '<div class="ishop">' + filt + '<div class="imain"><div class="ibar"><button type="button" class="ibar-rec" data-a="itRecargar" aria-label="Recargar items" title="Recargar">⟳</button><input id="fi-q" type="search" placeholder="Buscar item o héroe…" value="' + esc(filtros.q) + '" autocomplete="off">' +
      '<button type="button" class="btn btn-ghost btn-sm ibar-filt" data-a="fCel" aria-label="Abrir filtros">⚙ Filtros<b id="filtCount">' + (nFilt ? nFilt : '') + '</b></button>' +
      '<select id="fi-orden" aria-label="Ordenar">' + [["nuevo", "Más nuevos"], ["menor", "Precio: menor a mayor"], ["mayor", "Precio: mayor a menor"], ["nombre", "Nombre A-Z"]].map(function (o) { return '<option value="' + o[0] + '"' + (filtros.orden === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join("") + '</select>' +
      '<span class="icount" id="itemsCuenta">' + (items.cargado ? itemsFiltrados().length + ' items' : '') + '</span></div><div class="fchips" id="itemsChips">' + chipsHtml() + '</div>' + (avisoNuevoItem ? '<div class="itaviso" role="status">✔ Item agregado. Mantuve tus filtros, así que quizá no lo veas en la lista. <button type="button" class="fchip limpiar" data-a="itReset">Quitar filtros</button></div>' : '') + '<div id="itemsGrid">' + gridItemsHtml() + '</div></div></div></div></section>';
  }
  // Se recuerda qué secciones de la columna de filtros están abiertas (para que no se cierren al redibujar)
  document.addEventListener("toggle", function (ev) { var d = ev.target; if (d && d.tagName === "DETAILS" && d.classList.contains("ml-sec")) mlAbiertos[d.getAttribute("data-ml")] = d.open; }, true);
  document.addEventListener("change", function (ev) {
    var el = ev.target;
    if (el && el.classList && el.classList.contains("ml-chk")) {   // casillas de rareza / calidad / ranura
      var k = el.getAttribute("data-k"), v = el.value;
      filtros[k] = el.checked ? filtros[k].concat([v]) : filtros[k].filter(function (x) { return x !== v; });
      filtros.pag = 0; pintarFiltros();
    } else if (el && el.classList && el.classList.contains("vml-chk")) {   // casillas de Vender
      var vk = el.getAttribute("data-k"), vv = el.value;
      ven.f[vk] = el.checked ? ven.f[vk].concat([vv]) : ven.f[vk].filter(function (x) { return x !== vv; });
      venPintar();
    } else if (el && el.id === "h-solo") { selHeroe.soloCon = el.checked; pintarHeroes(); }
  });
  document.addEventListener("input", function (ev) { if (ev.target && ev.target.id === "h-q") { selHeroe.q = ev.target.value; pintarHeroes(); } });
  document.addEventListener("keydown", function (ev) { if (ev.key === "Escape" && document.body.classList.contains("hdlg-on")) cerrarHeroes(); });
  function filtroEvento(el) {
    var id = el.id;
    var mapa = { "fi-q": "q", "fi-min": "min", "fi-max": "max", "fi-orden": "orden" };
    if (!mapa[id]) return false;
    if (filtros[mapa[id]] === el.value) return true;   // al salir del campo no se vuelve a pintar (si no, el primer clic en una tarjeta se pierde)
    filtros[mapa[id]] = el.value; filtros.pag = 0; if (id === "fi-orden") pintarItems(); else pintarFiltros(); return true;
  }
  function itemPorId(id) { for (var k = 0; k < items.lista.length; k++) if (items.lista[k].id === id) return items.lista[k]; return null; }
  /* ===== Página de un item (#item/<id>) ===== */
  function idItemHash() { var m = String(location.hash || "").match(/^#\/?item\/(.+)$/); if (!m) return null; try { return decodeURIComponent(m[1]); } catch (e) { return null; } }
  function paginaItemHtml(id) {
    var miga = function (tipo, n, heroe) { return migaCatalogoHtml(tipo, heroe, n); };
    var envol = function (h) { return '<section class="section gutter cat cat-item" id="comprar"><div class="wrap">' + h + '</div></section>'; };
    if (!items.cargado && !items.err) return envol(miga("") + '<div class="empty frame"><div class="in"><strong>Cargando item…</strong></div></div>');
    var it = itemPorId(id);
    if (!it || (!it.activo && !admin.puede)) return envol(miga("") + '<div class="empty frame"><div class="in"><strong>Este item no está disponible</strong><span>Puede que ya se haya vendido o que aún no esté publicado.</span><a class="btn btn-yellow btn-sm" href="#comprar" style="margin-top:12px">Ver todos los items</a></div></div>');
    var col = colorRareza(it.rareza), agot = it.stock <= 0, cred = Math.round(it.precio * 100) / 100, sol = steamSoles(it), cd = !agot && enCooldown(it);
    var dto = sol && it.precio > 0 && it.precio < sol ? Math.round((1 - it.precio / sol) * 100) : 0;
    var fila = function (k, v) { return v ? '<div><dt>' + k + '</dt><dd>' + v + '</dd></div>' : ''; };
    var attrs = fila("Héroe", esc(it.heroe)) + fila("Ranura", esc(it.ranura)) + fila("Tipo", esc(it.tipo)) +
      fila("Rareza", it.rareza ? '<i class="ipg-dot" style="background:' + col + '"></i>' + esc(it.rareza) : "") + fila("Calidad", esc(it.calidad)) + fila("Efecto Unusual", esc(efectoUnusual(it))) + fila("Disponibles", agot ? "Agotado" : String(it.stock)) +
      fila("Entrega", cd ? '🔒 En cooldown · el ' + esc(cdFechaLarga(it)) : "");
    var btns = agot ? '<button class="btn btn-ghost" type="button" disabled>Agotado</button>'
      : '<button class="btn btn-fuchsia" type="button" data-a="carAdd" data-id="' + esc(it.id) + '">🛒 ' + (carro[it.id] ? '✔ En el carrito (' + carro[it.id] + ') · agregar otro' : 'Al carrito') + '</button>' +
        '<button class="btn btn-yellow" type="button" data-a="carAhora" data-id="' + esc(it.id) + '">⚡ ' + (cd ? 'Comprar (entrega el ' + esc(cdFechaCorta(it)) + ')' : 'Comprar ahora') + '</button>';
    return envol(miga(it.tipo, it.nombre, it.heroe) + '<h1 class="ipg-t">' + esc(it.nombre) + (it.activo ? '' : ' <small>(oculto)</small>') + '</h1>' +
      '<div class="ipg-grid"><div class="ipg-foto' + (imgTag(it.img, it.nombre) ? ' zoomable' : '') + '" style="--rar:' + col + '"' + (imgTag(it.img, it.nombre) ? ' data-a="zoomImg" role="button" tabindex="0" aria-label="Ampliar foto"' : '') + '>' + (imgTag(it.img, it.nombre) || '<span class="sinfoto">Sin foto</span>') + (imgTag(it.img, it.nombre) ? '<span class="ipg-lupa" aria-hidden="true">⤢</span>' : '') +
      '<span class="ipg-tag' + (agot ? ' off' : '') + (cd ? ' cd' : '') + '">' + (agot ? 'Agotado' : cd ? '🔒 En cooldown' : (it.stock > 1 ? it.stock + ' disponibles' : 'Disponible')) + '</span></div>' +
      '<div class="ipg-info"><dl class="ipg-attrs">' + attrs + '</dl>' + estilosHtml(it) + descripcionHtml(it, true) +
      '<div class="ipg-precio"><div class="pp-top"><b>' + fmtPrecio(it.precio) + '</b>' + (dto ? '<span class="pp-dto" title="Descuento frente al precio del Mercado de Steam">-' + dto + ' %</span>' : '') + '</div>' +
      steamHtml(it, true) +
      (cd ? '<div class="cdaviso">🔒 <b>Este item está en cooldown de Steam.</b> Puedes comprarlo ahora y lo recibes el <b>' + esc(cdFechaLarga(it)) + '</b> (faltan ' + esc(cdRestante(it)) + '), cuando Steam permita intercambiarlo.</div>' : '') +
      (agot ? '' : (cuenta.perfil ? '<p class="hint">Tienes <b>' + fmtSol(cuenta.perfil.creditos) + '</b> soles' + (bonoDe() > 0 ? ' y <b>S/ ' + bonoTxt() + '</b> de bono' : '') + '.</p>' : '<p class="hint">Para pagar con tu saldo entra a tu cuenta.</p>')) +
      '<div class="pp-btns">' + btns + '</div></div></div></div>' + ofertasHtml(it) + parecidosHtml(it) +
      (agot ? '' : '<div class="ipg-sticky"><div class="ips-p"><small>Precio</small><b>' + fmtPrecio(it.precio) + '</b></div><button class="btn btn-fuchsia" type="button" data-a="carAdd" data-id="' + esc(it.id) + '">🛒 ' + (carro[it.id] ? '✔ En el carrito (' + carro[it.id] + ')' : 'Agregar al carrito') + '</button></div>'));
  }

  /* ===== Admin: panel de stock de items ===== */
  var stk = { q: "", tipo: "", heroe: "", ranura: "", rareza: "", calidad: "", estado: "all", orden: "nombre", pag: 0, msg: "", ed: null }, STK_POR_PAG = 40, STK_TIMERS = {};
  function stkEstado(it) {
    if (it.stock <= 0) return { cls: "st-zero", txt: "Agotado", key: "zero" };
    if (enCooldown(it)) return { cls: "st-cd", txt: "🔒 Cooldown " + cdRestante(it), key: "cd" };
    if (it.stock <= 2) return { cls: "st-low", txt: "Pocas", key: "low" };
    return { cls: "st-ok", txt: "En stock", key: "ok" };
  }
  function stkFiltrados() {
    var q = sinTildes(stk.q);
    var l = items.lista.filter(function (it) {
      if (stk.tipo && it.tipo !== stk.tipo) return false;
      if (stk.heroe && it.heroe !== stk.heroe) return false;
      if (stk.ranura && it.ranura !== stk.ranura) return false;
      if (stk.rareza && it.rareza !== stk.rareza) return false;
      if (stk.calidad && it.calidad !== stk.calidad) return false;
      if (stk.estado === "oculto") { if (it.activo) return false; }
      else if (stk.estado === "cd") { if (!(it.stock > 0 && enCooldown(it))) return false; }
      else if (stk.estado !== "all" && stkEstado(it).key !== stk.estado) return false;
      if (q && sinTildes(it.nombre + " " + it.heroe + " " + it.tipo + " " + it.descripcion).indexOf(q) < 0) return false;
      return true;
    });
    l.sort(function (a, b) {
      if (stk.orden === "stockMenor") return a.stock - b.stock || a.nombre.localeCompare(b.nombre);
      if (stk.orden === "stockMayor") return b.stock - a.stock || a.nombre.localeCompare(b.nombre);
      if (stk.orden === "valor") return b.precio * b.stock - a.precio * a.stock;
      if (stk.orden === "nuevo") return String(b.creado).localeCompare(String(a.creado));
      return a.nombre.localeCompare(b.nombre);
    });
    return l;
  }
  function stkStatsHtml(l) {
    var uni = 0, val = 0, vs = 0, con = 0, zero = 0, low = 0, cd = 0;
    l.forEach(function (it) { var s = Math.max(0, it.stock); uni += s; val += s * (it.precio > 0 ? it.precio : 0); vs += s * steamSoles(it); if (it.stock > 0) con++; else zero++; if (it.stock > 0 && it.stock <= 2) low++; if (it.stock > 0 && enCooldown(it)) cd++; });
    var st = function (b, t, w, sub) { return '<div class="stk-stat' + (w ? ' warn' : '') + '"><b>' + b + '</b><span>' + t + '</span>' + (sub ? '<small>' + sub + '</small>' : '') + '</div>'; };
    return st(con + "/" + l.length, "Items con stock") + st(uni, "Unidades") + st(fmtPrecio(val), "Valor del stock", false, vs ? "Steam ≈ " + fmtPrecio(vs) : "") + st(low, "Pocas (1-2)", low) + st(zero, "Agotados", zero) + st("🔒 " + cd, "En cooldown", false, cd ? "se entregan al liberarse" : "");
  }
  function stkFilaHtml(it) {
    var e = stkEstado(it), col = colorRareza(it.rareza);
    return '<div class="stk-row" data-id="' + esc(it.id) + '"><div class="stk-thumb" style="--rar:' + col + '">' + (imgTag(it.img, "", ' loading="lazy"') || "") + '</div>' +
      '<div class="stk-info"><div class="stk-name">' + esc(it.nombre) + (it.activo ? '' : ' <em>(oculto)</em>') + '</div><div class="stk-meta"><span style="color:' + col + '">' + esc(it.rareza || "—") + '</span>' + (it.heroe ? ' • ' + esc(it.heroe) : '') + ' • ' + (it.precio > 0 ? fmtPrecio(it.precio) : 'sin precio') + (it.descripcion ? ' • 💎 ' + lineasDesc(it).length : '') + (enCooldown(it) ? ' • 🔒 se libera el ' + esc(cdFechaLarga(it)) : '') + '</div></div>' +
      '<button type="button" class="stk-edbtn' + (stk.ed && stk.ed.id === it.id ? ' on' : '') + '" data-a="stkEd" aria-label="Editar ' + esc(it.nombre) + '" title="Editar todos los detalles">✎</button><span class="stk-status ' + e.cls + '">' + e.txt + '</span>' +
      '<div class="stk-qty"><button type="button" data-a="stkMenos" aria-label="Menos">−</button><input type="number" min="0" step="1" value="' + it.stock + '" id="stk-in-' + esc(it.id) + '" data-stk-in="' + esc(it.id) + '" aria-label="Stock de ' + esc(it.nombre) + '"><button type="button" data-a="stkMas" aria-label="Más">+</button></div></div>' + (stk.ed && stk.ed.id === it.id ? stkEdHtml() : '');
  }
  function stkEdHtml() {
    var F = stk.ed.F, nEst = Number(F.estilos) || 0, g = gemasDe(F);
    var f = function (id, lab, inner) { return '<div class="field"><label for="sk-' + id + '">' + lab + '</label>' + inner + '</div>'; };
    var dl = function (id, k, base) { return '<datalist id="' + id + '">' + distintos(k, base).map(function (v) { return '<option value="' + esc(v) + '">'; }).join("") + '</datalist>'; };
    return '<div class="stk-ed" data-ed="' + esc(stk.ed.id) + '">' +
      '<div class="stk-ed-foto">' + (F.img ? '<div class="yapeqr"><img data-fs="' + esc(F.img.slice(3)) + '" alt="" width="140" style="width:140px;height:auto"></div>' : '') +
      '<label class="btn btn-ghost btn-sm" for="sk-file">' + (stk.ed.subiendo ? 'Subiendo…' : (F.img ? 'Cambiar foto' : 'Subir foto')) + '</label><input id="sk-file" type="file" accept="image/*" hidden>' +
      (F.img ? '<button type="button" class="btn btn-ghost btn-sm" data-a="stkQuitarFoto">Quitar foto</button>' : '') + '</div>' +
      '<div class="stk-ed-grid">' +
      f("nombre", "Nombre", '<input id="sk-nombre" maxlength="90" value="' + esc(F.nombre) + '">') +
      f("precio", "Precio en soles (S/)", '<input id="sk-precio" inputmode="decimal" value="' + esc(F.precio) + '">') +
      f("stock", "Stock", '<input id="sk-stock" inputmode="numeric" value="' + esc(F.stock) + '">') +
      f("tipo", "Tipo", '<select id="sk-tipo">' + opciones(ITEM_TIPOS, F.tipo, "—") + '</select>') +
      f("heroe", "Héroe", '<input id="sk-heroe" list="dl-heroe2" maxlength="40" value="' + esc(F.heroe) + '">' + dl("dl-heroe2", "heroe", HEROES_DOTA)) +
      f("ranura", "Ranura", '<input id="sk-ranura" list="dl-ranura2" maxlength="40" value="' + esc(F.ranura) + '">' + dl("dl-ranura2", "ranura", SLOTS_DOTA)) +
      f("rareza", "Rareza", '<select id="sk-rareza">' + opciones(LISTA_RAREZAS.filter(Boolean), F.rareza, "—") + '</select>') +
      f("calidad", "Calidad", '<input id="sk-calidad" list="dl-calidad2" maxlength="30" value="' + esc(F.calidad) + '">' + dl("dl-calidad2", "calidad", ITEM_CALIDADES)) +
      f("estilos", "Estilos", '<select id="sk-estilos">' + ["0", "2", "3", "4", "5", "6"].map(function (v) { return '<option value="' + v + '"' + (String(F.estilos || 0) === v ? ' selected' : '') + '>' + (v === "0" ? "Sin estilos" : v + " estilos") + '</option>'; }).join("") + '</select>') +
      '</div>' +
      (nEst > 0 ? '<div class="field"><label>Estilos que SÍ tiene</label><div class="estchk">' + (function () { var o = "", ok = estilosOkLista(F); for (var k = 1; k <= nEst; k++) o += '<label class="chk"><input type="checkbox" id="sk-est-' + k + '"' + (ok.indexOf(k) >= 0 ? ' checked' : '') + '> ' + k + '</label>'; return o; })() + '</div></div>' : '') +
      '<div class="field gform"><label>💎 Gemas (cada versión con distinta gema lleva su propio precio)</label><datalist id="dl-gtipo2">' + GEMA_TIPOS.map(function (t) { return '<option value="' + esc(t) + '">'; }).join("") + '</datalist>' +
      (g.length ? g.map(function (x, i) { return '<div class="grow-f"><input id="sk-gt-' + i + '" list="dl-gtipo2" maxlength="30" placeholder="Tipo (Unusual Effect Gem)" value="' + esc(x.t) + '"><input id="sk-gv-' + i + '" maxlength="60" placeholder="Nombre (Candy Caster)" value="' + esc(x.v) + '"><button type="button" class="btn btn-ghost btn-sm" data-a="stkGemaDel" data-i="' + i + '" aria-label="Quitar gema">✕</button></div>'; }).join("") : '<p class="hint">Sin gemas.</p>') +
      '<div class="cav"><button type="button" class="btn btn-ghost btn-sm" data-a="stkGemaMas" data-t="Unusual Effect Gem">+ Efecto Unusual</button><button type="button" class="btn btn-ghost btn-sm" data-a="stkGemaMas" data-t="Prismatic Gem">+ Prismatic</button><button type="button" class="btn btn-ghost btn-sm" data-a="stkGemaMas" data-t="Ethereal Gem">+ Etérea</button><button type="button" class="btn btn-ghost btn-sm" data-a="stkGemaMas" data-t="Kinetic Gem">+ Cinética</button><button type="button" class="btn btn-ghost btn-sm" data-a="stkGemaMas" data-t="">+ Otra gema</button></div></div>' +
      cdCampoHtml("sk-", F) +
      '<label class="chk"><input type="checkbox" id="sk-activo"' + (F.activo ? ' checked' : '') + '> Visible para los clientes</label>' +
      (stk.ed.msg ? '<p class="hint" style="color:var(--danger)">' + esc(stk.ed.msg) + '</p>' : '') +
      '<div class="cav"><button type="button" class="btn btn-yellow btn-sm" data-a="stkEdGuardar">' + (stk.ed.guardando ? 'Guardando…' : '💾 Guardar cambios') + '</button><button type="button" class="btn btn-ghost btn-sm" data-a="stkEdCerrar">Cancelar</button></div></div>';
  }
  function stkEdAbrir(id) {
    if (stk.ed && stk.ed.id === id) { stk.ed = null; pintarStock(); return; }
    var it = itemPorId(id); if (!it) return;
    stk.ed = { id: id, F: Object.assign({}, it, { precio: String(it.precio || ""), stock: String(it.stock), estilos: String(it.estilos || 0) }), msg: "", guardando: false, subiendo: false };
    pintarStock();
    var e = document.querySelector(".stk-ed"); if (e && e.scrollIntoView) e.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }
  function stkFoto(el) {
    var ed = stk.ed; if (!ed) return; var fi = el.files[0]; el.value = "";
    editorFoto(fi).then(function (listo) {
      if (!listo) return;
      ed.subiendo = true; ed.msg = ""; pintarStock();
      return subirImagen(listo, 640).then(function (ref) { ed.F.img = ref; ed.subiendo = false; pintarStock(); });
    }).catch(function (e) { ed.subiendo = false; ed.msg = (e && e.message) || "No se pudo subir la foto."; pintarStock(); });
  }
  function stkEdCampo(el) {
    var ed = stk.ed, F = ed.F, m = { "sk-nombre": "nombre", "sk-precio": "precio", "sk-stock": "stock", "sk-tipo": "tipo", "sk-heroe": "heroe", "sk-ranura": "ranura", "sk-rareza": "rareza", "sk-calidad": "calidad" };
    if (el.id === "sk-activo") { F.activo = el.checked; return; }
    if (cdCampoEvento(el, "sk-", F, pintarStock)) return;
    if (el.id === "sk-estilos") {
      F.estilos = el.value; var nn = Number(el.value) || 0, oks = estilosOkLista(F).filter(function (x) { return x <= nn; });
      if (nn > 0 && !oks.length) oks = [1]; F.estOk = oks.join(","); pintarStock(); return;
    }
    if (/^sk-est-\d+$/.test(el.id)) {
      var num = parseInt(el.id.slice(7), 10), cur = estilosOkLista(F), pos = cur.indexOf(num);
      if (el.checked && pos < 0) cur.push(num); else if (!el.checked && pos >= 0) cur.splice(pos, 1);
      cur.sort(function (a, b) { return a - b; }); F.estOk = cur.join(","); return;
    }
    var mg = /^sk-g([tv])-(\d+)$/.exec(el.id);
    if (mg) { var gl = gemasDe(F), gi = parseInt(mg[2], 10); if (gl[gi]) { gl[gi][mg[1]] = el.value; F.descripcion = gemasAString(gl); } return; }
    if (m[el.id]) F[m[el.id]] = el.value;
  }
  function stkEdGuardar() {
    var ed = stk.ed; if (!ed || ed.guardando) return; var F = ed.F;
    var precio = parseFloat(String(F.precio).replace(",", ".")), stock = parseInt(F.stock, 10);
    var fallo = function (t) { ed.msg = t; pintarStock(); };
    if (!String(F.nombre).trim()) return fallo("Escribe el nombre del item.");
    if (!isFinite(precio) || precio <= 0) return fallo("Pon un precio mayor a 0.");
    if (!isFinite(stock) || stock < 0) stock = 0;
    var it = Object.assign({}, F, { id: ed.id, nombre: String(F.nombre).trim(), precio: Math.round(precio * 100) / 100, stock: stock, heroe: String(F.heroe || "").trim(), ranura: String(F.ranura || "").trim(), calidad: String(F.calidad || "").trim(),
      estilos: Number(F.estilos) || 0, estOk: Number(F.estilos) > 0 ? estilosOkLista(F).join(",") : "", descripcion: gemasAString(gemasDe(F).filter(function (g) { return g.v || g.t; })).slice(0, 600), activo: F.activo !== false, cooldownHasta: enCooldown(F) ? new Date(cdMs(F)).toISOString() : "" });
    ed.guardando = true; ed.msg = ""; pintarStock();
    fsPedir("rayas_items/" + encodeURIComponent(it.id), { method: "PATCH", body: JSON.stringify(itemAFields(it)) }).then(function (r) {
      if (!r.ok) throw new Error(r.status === 401 || r.status === 403 ? "Tu sesión no tiene permiso. Vuelve a entrar." : "No se pudo guardar (" + r.status + ").");
      var k = items.lista.findIndex(function (x) { return x.id === it.id; }); if (k >= 0) items.lista[k] = it;
      stk.ed = null; stk.msg = "✔ Item guardado"; pintarStock(); var m = document.getElementById("stkMsg"); if (m) m.textContent = stk.msg;
    }).catch(function (e) { ed.guardando = false; ed.msg = (e && e.message) || "No se pudo guardar."; pintarStock(); });
  }
  function stkPanelHtml() {
    var sel = function (id, lista, val, vacio) { return '<select id="' + id + '">' + opciones(lista, val, vacio) + '</select>'; };
    var op = function (arr, val) { return arr.map(function (o) { return '<option value="' + o[0] + '"' + (val === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join(""); };
    return '<div class="scrim scrim-top" data-a="cerrarModal"></div><div class="elegir stkp" role="dialog" aria-label="Stock de items"><button type="button" class="stk-x" data-a="cerrarModal" aria-label="Cerrar">×</button><h3>📦 Stock de items</h3>' +
      '<div id="stkStats" class="stk-stats"></div>' +
      '<div class="stk-ctl"><input id="stk-q" type="search" placeholder="Buscar item…" value="' + esc(stk.q) + '" autocomplete="off">' +
      sel("stk-tipo", ITEM_TIPOS, stk.tipo, "Todos los tipos") + sel("stk-heroe", distintos("heroe", HEROES_DOTA), stk.heroe, "Todos los héroes") + sel("stk-ranura", distintos("ranura", SLOTS_DOTA), stk.ranura, "Todas las ranuras") +
      sel("stk-rareza", LISTA_RAREZAS.filter(Boolean), stk.rareza, "Todas las rarezas") + sel("stk-calidad", distintos("calidad", ITEM_CALIDADES), stk.calidad, "Todas las calidades") +
      '<select id="stk-estado">' + op([["all", "Todos"], ["ok", "Con stock"], ["low", "Pocas unidades (1-2)"], ["cd", "🔒 En cooldown"], ["zero", "Agotados (0)"], ["oculto", "Ocultos"]], stk.estado) + '</select>' +
      '<select id="stk-orden">' + op([["nombre", "Nombre A-Z"], ["stockMenor", "Stock: menor a mayor"], ["stockMayor", "Stock: mayor a menor"], ["valor", "Mayor valor"], ["nuevo", "Más nuevos"]], stk.orden) + '</select>' +
      '<button type="button" class="btn btn-ghost btn-sm" data-a="stkReset">Restablecer</button></div>' +
      '<div id="stkList" class="stk-list"></div>' +
      '<div class="stk-pie"><span id="stkMsg" class="hint">' + esc(stk.msg) + '</span><span class="hint">Los cambios se guardan solos. Con 0 el item aparece como AGOTADO. Las estadísticas siguen los filtros.</span><button type="button" class="btn btn-yellow btn-sm" data-a="cerrarModal">Listo</button></div></div>';
  }
  function pintarStock() {
    var lst = document.getElementById("stkList"); if (!lst) return;
    var l = stkFiltrados(), total = Math.ceil(l.length / STK_POR_PAG);
    if (stk.pag >= total) stk.pag = Math.max(0, total - 1);
    document.getElementById("stkStats").innerHTML = stkStatsHtml(l);
    lst.innerHTML = !items.cargado ? '<div class="empty"><strong>Cargando items…</strong></div>' : (l.length
      ? l.slice(stk.pag * STK_POR_PAG, stk.pag * STK_POR_PAG + STK_POR_PAG).map(stkFilaHtml).join("") + paginadorHtml(total, stk.pag, "stkPag")
      : '<div class="empty"><strong>Ningún item con ese filtro</strong></div>');
    hidratarImgs();
  }
  function stkRefrescarFila(it) {
    var row = document.querySelector('.stk-row[data-id="' + (window.CSS && CSS.escape ? CSS.escape(it.id) : it.id) + '"]'); if (!row) return;
    var e = stkEstado(it), b = row.querySelector(".stk-status"); b.className = "stk-status " + e.cls; b.textContent = e.txt;
    var inp = row.querySelector("input"); if (document.activeElement !== inp) inp.value = it.stock;
    document.getElementById("stkStats").innerHTML = stkStatsHtml(stkFiltrados());
  }
  function stkGuardar(it) {
    clearTimeout(STK_TIMERS[it.id]);
    STK_TIMERS[it.id] = setTimeout(function () {
      var m = document.getElementById("stkMsg"); if (m) m.textContent = "Guardando…";
      fsPedir("rayas_items/" + encodeURIComponent(it.id) + "?updateMask.fieldPaths=stock", { method: "PATCH", body: JSON.stringify({ fields: { stock: { integerValue: String(it.stock) } } }) }).then(function (r) {
        if (!r.ok) throw new Error(r.status === 401 || r.status === 403 ? "Tu sesión no tiene permiso. Vuelve a entrar." : "No se pudo guardar (" + r.status + ").");
        stk.msg = "✔ Guardado"; var m2 = document.getElementById("stkMsg"); if (m2) m2.textContent = stk.msg;
      }).catch(function (e) { stk.msg = (e && e.message === "NO_SESSION" ? "Vuelve a iniciar sesión." : e.message) || "No se pudo guardar."; var m2 = document.getElementById("stkMsg"); if (m2) m2.textContent = stk.msg; });
    }, 450);
  }
  function stkCambiar(it, n) {
    n = Math.max(0, Math.min(99999, Math.floor(Number(n) || 0)));
    if (n === it.stock) return;
    it.stock = n; stkRefrescarFila(it); stkGuardar(it);
  }
  function stockEvento(el, tipo) {
    var SK = { "stk-q": "q", "stk-tipo": "tipo", "stk-heroe": "heroe", "stk-ranura": "ranura", "stk-rareza": "rareza", "stk-calidad": "calidad", "stk-estado": "estado", "stk-orden": "orden" };
    if (SK[el.id]) { if (stk[SK[el.id]] === el.value) return true; stk[SK[el.id]] = el.value; stk.pag = 0; pintarStock(); return true; }
    if (el.id && el.id.indexOf("sk-") === 0 && stk.ed) { if (el.type === "file") { if (tipo === "change" && el.files && el.files[0]) stkFoto(el); } else if (tipo === "change" || el.id !== "sk-estilos") stkEdCampo(el); return true; }
    if (el.getAttribute && el.getAttribute("data-stk-in")) { if (tipo === "change") { var it = itemPorId(el.getAttribute("data-stk-in")); if (it) { stkCambiar(it, el.value); el.value = it.stock; } } return true; }
    return false;
  }

  function modalItemHtml(m) {
    var it = itemPorId(m.id); if (!it) return { h: '<h3>Item no encontrado</h3>', btns: '' };
    var cred = Math.round(it.precio * 100) / 100, agot = it.stock <= 0, col = colorRareza(it.rareza);
    var h = '<h3>' + esc(it.nombre) + '</h3>' +
      '<div class="ithumb big" style="--rar:' + col + '">' + (imgTag(it.img, it.nombre) || '<span class="sinfoto">Sin foto</span>') + '</div>' +
      '<p class="hint">' + [it.rareza, it.calidad, it.tipo, it.heroe, it.ranura].filter(Boolean).map(esc).join(' · ') + '</p>' + estilosHtml(it) + descripcionHtml(it) +
      '<p class="resumen">Precio: <b>' + fmtPrecio(it.precio) + '</b></p>' + steamHtml(it, true) +
      (agot ? '<p class="hint" style="color:var(--danger)">Este item está agotado.</p>' : (cuenta.perfil ? '<p class="hint">Tienes <b>' + fmtSol(cuenta.perfil.creditos) + '</b> soles' + (bonoDe() > 0 ? ' y <b>S/ ' + bonoTxt() + '</b> de bono' : '') + '.</p>' : '<p class="hint">Para pagar con tu saldo entra a tu cuenta.</p>'));
    var btns = agot ? '' : ((contactos().length ? '<button class="btn btn-wsp" type="button" data-a="itWsp" data-id="' + esc(it.id) + '">💬 Comprar por WhatsApp</button>' : '') +
      '<button class="btn btn-fuchsia" type="button" data-a="itCred" data-id="' + esc(it.id) + '">💎 Pagar con tu saldo (' + fmtPrecio(cred) + ')</button>');
    return { h: h, btns: btns };
  }
  function lineasDesc(it) { return String(it.descripcion || "").split("\n").map(function (x) { return x.trim(); }).filter(Boolean); }
  var GEMA_TIPOS = ["Unusual Effect Gem", "Prismatic Gem", "Ethereal Gem", "Kinetic Gem", "Inscribed Gem", "Kill Eater", "Rune"];
  function gemasDe(it) {
    return lineasDesc(it).map(function (x) { var k = x.indexOf(":"); return k > 0 && k < 28 ? { t: x.slice(0, k).trim(), v: x.slice(k + 1).trim() } : { t: "", v: x }; });
  }
  function efectoUnusual(it) { var g = gemasDe(it).filter(function (x) { return /unusual/i.test(x.t) && x.v; })[0]; return g ? g.v : ""; }
  function gemaClase(t) { return /unusual/i.test(t) ? "g-un" : /prismatic/i.test(t) ? "g-pr" : /ethereal/i.test(t) ? "g-et" : /kinetic|cin[eé]tic/i.test(t) ? "g-ki" : /inscribed/i.test(t) ? "g-in" : ""; }
  // Previsualización de la gema (solo Etérea, Cinética, Prismática e Inusual): una gema dibujada con el color de su tipo.
  var GEMA_COL = {
    "g-un": ["#f0a0ff", "#9b30ff"], "g-pr": ["#ff6b6b", "#6b8cff"], "g-et": ["#c9f6ff", "#3aa9e6"], "g-ki": ["#ffd27a", "#e8601c"]
  };
  // Foto de una gema (subida por el admin): primero la de ese nombre exacto, si no la de su tipo.
  function gemaClave(pre, x) { x = sinTildes(String(x || "").trim()); return x ? pre + x.slice(0, 80) : ""; }
  function gemaFotoDe(g) {
    // También sirve si el nombre se escribió en la casilla del tipo (o al revés).
    var m = (estado && estado.gemaFotos) || {}, v = g && g.v, t = g && g.t;
    var l = [gemaClave("n:", v), gemaClave("t:", v), gemaClave("n:", t), gemaClave("t:", t)];
    for (var i = 0; i < l.length; i++) if (l[i] && m[l[i]]) return m[l[i]];
    return "";
  }
  // Icono de la gema: su foto si la tiene; si no, la gema dibujada (solo Etérea, Cinética, Prismática e Inusual).
  function gemaIcono(g, tam) {
    var f = gemaFotoDe(g), px = tam || 26;
    if (f) return imgTag(f, g.v || g.t || "Gema", ' class="gem-ic gem-foto ' + gemaClase(g.t) + '" width="' + px + '" height="' + px + '"');
    return gemaIconoHtml(g.t, px);
  }
  function gemaIconoHtml(t, tam) {
    var c = gemaClase(t); if (!GEMA_COL[c]) return "";
    var id = "gm-" + c, col = GEMA_COL[c], px = tam || 26;
    var stops = c === "g-pr"
      ? '<stop offset="0" stop-color="#ff5f6d"/><stop offset=".3" stop-color="#ffd35f"/><stop offset=".55" stop-color="#5fe39a"/><stop offset=".8" stop-color="#5f9bff"/><stop offset="1" stop-color="#b65fff"/>'
      : '<stop offset="0" stop-color="' + col[0] + '"/><stop offset="1" stop-color="' + col[1] + '"/>';
    return '<svg class="gem-ic ' + c + '" viewBox="0 0 32 32" width="' + px + '" height="' + px + '" aria-hidden="true"><defs><linearGradient id="' + id + '" x1="0" y1="0" x2="1" y2="1">' + stops + '</linearGradient></defs>' +
      '<polygon points="9,4 23,4 29,12 16,29 3,12" fill="url(#' + id + ')" stroke="rgba(255,255,255,.7)" stroke-width="1"/>' +
      '<polyline points="3,12 29,12 M9,4 12,12 16,29 M23,4 20,12 16,29" fill="none" stroke="rgba(255,255,255,.5)" stroke-width=".9"/>' +
      '<polygon points="9,4 12,12 3,12" fill="rgba(255,255,255,.28)"/></svg>';
  }
  // Pastillas de gemas (como lis-skins): el nombre de la gema y, al pasar el mouse, su tipo.
  function gemChipsHtml(it) {
    return gemasDe(it).map(function (g) { var ic = gemaIcono(g, 26); return '<span class="gchip ' + gemaClase(g.t) + (ic ? ' gp' : '') + '" title="' + esc((g.v || "") + (g.t ? " · " + g.t : "")) + '">' + ic + esc(g.v || g.t) + '</span>'; }).join("");
  }
  // conOjo: en la página del item, el ojito de la previsualización sale al lado de la primera gema.
  function descripcionHtml(it, conOjo) {
    var l = gemasDe(it), ojo = conOjo ? pvOjo(it, "pill") : "";
    if (!l.length) return ojo ? '<div class="ipg-pv">' + ojo + '</div>' : "";
    return '<div class="idesc"><b>💎 Gemas</b>' + l.map(function (g, i) { return '<div class="grow ' + gemaClase(g.t) + '">' + (gemaIcono(g, 30) || '<span class="gdot"></span>') + '<span class="gv">' + esc(g.v || g.t) + '</span>' + (i === 0 ? ojo : '') + (g.t && g.v ? '<span class="gk">' + esc(g.t) + '</span>' : '') + '</div>'; }).join("") + '</div>';
  }
  // Mismo item con distintas gemas: cada uno es su propia oferta con su precio.
  function ofertasDe(it) {
    var k = sinTildes(it.nombre), cdv = function (x) { return x.stock > 0 && enCooldown(x) ? 1 : 0; };
    // Primero las ofertas libres, después las que están en cooldown; dentro de cada grupo por precio.
    return items.lista.filter(function (x) { return sinTildes(x.nombre) === k && (x.activo || admin.puede); }).sort(function (a, b) { return cdv(a) - cdv(b) || (a.precio || 0) - (b.precio || 0); });
  }
  var ofe = { min: "", max: "" };
  // Una fila por cada unidad en stock (como lis-skins): si hay 3, salen 3 filas separadas.
  function ofertaFilaHtml(x, curId, mejor) {
    var cur = x.id === curId, ne = Number(x.estilos) || 0, ok = estilosOkLista(x), n = Math.max(1, Math.min(30, x.stock)), agot = x.stock <= 0, cd = !agot && enCooldown(x);
    var est = ne ? [1, 2, 3, 4, 5, 6, 7, 8].slice(0, ne).map(function (k) { return '<span class="est' + (ok.indexOf(k) >= 0 ? '' : ' lock') + '">' + k + '</span>'; }).join("") : '';
    var gem = gemChipsHtml(x) + pvOjo(x) + (cd ? '<span class="ofr-cd">' + cdChipHtml(x, true) + '</span>' : ''), out = "", edit = admin.puede ? '<button type="button" class="btn btn-ghost btn-sm ofr-ed" data-a="itEditar" data-id="' + esc(x.id) + '"' + (x.stock > 1 ? ' data-u="1"' : '') + ' title="Editar esta unidad (gemas, estilos y precio)" aria-label="Editar">✎</button><button type="button" class="btn btn-ghost btn-sm" data-a="itMas1" data-id="' + esc(x.id) + '" title="Sumar una unidad">➕</button>' + (admin.itemDel === x.id ? '<button type="button" class="btn btn-sm itdel" data-a="itQuitarSi" data-id="' + esc(x.id) + '">¿Quitar? Sí</button>' : '<button type="button" class="btn btn-ghost btn-sm" data-a="itQuitar1" data-id="' + esc(x.id) + '" title="Quitar una unidad" aria-label="Quitar">🗑</button>') : '';
    for (var u = 0; u < n; u++) {
      var enCarro = !agot && u < (Number(carro[x.id]) || 0);
 var best = mejor && u === 0;
      out += '<div class="ofr-r' + (cur ? ' cur' : '') + (agot ? ' agot' : '') + (cd ? ' cd' : '') + (enCarro ? ' enc' : '') + (best ? ' best' : '') + '" data-a="itVer" data-id="' + esc(x.id) + '" role="button" tabindex="0"><span class="ofr-g">' + gem + '</span>' +
        '<span class="ofr-e">' + est + '</span><span class="ofr-p"><b>' + fmtPrecio(x.precio) + '</b>' + (best ? '<em class="ofr-best">Mejor precio</em>' : '') + '</span>' +
        '<span class="ofr-b">' + edit + (agot ? '<span class="ofr-ag">Agotado</span>' : (enCarro
          ? '<button type="button" class="btn btn-ghost btn-sm ofr-in" data-a="carMenos" data-id="' + esc(x.id) + '" title="Quitar del carrito">✔ En el carrito</button>'
          : '<button type="button" class="btn btn-yellow btn-sm" data-a="carAhora" data-id="' + esc(x.id) + '"' + (cd ? ' title="Se entrega el ' + esc(cdFechaLarga(x)) + '"' : '') + '>⚡ ' + (cd ? 'Comprar (entrega el ' + esc(cdFechaCorta(x)) + ')' : 'Comprar ahora') + '</button>' +
            '<button type="button" class="btn btn-ghost btn-sm ofr-cart" data-a="carAdd" data-id="' + esc(x.id) + '" aria-label="Agregar al carrito" title="Agregar al carrito">🛒</button>')) + '</span></div>';
    }
    return out;
  }
  function ofertasTablaHtml(it) {
    var mn = parseFloat(String(ofe.min).replace(",", ".")), mx = parseFloat(String(ofe.max).replace(",", "."));
    var l = ofertasDe(it).filter(function (x) { return (!isFinite(mn) || x.precio >= mn) && (!isFinite(mx) || x.precio <= mx); });
    return '<div class="ofr-h"><span>Gemas / Runas</span><span>Estilos desbloqueados</span><span>Precio</span><span>Acción</span></div>' +
      (l.length ? (function () { var mj = null; l.forEach(function (x) { if (x.stock > 0 && (mj === null || (!enCooldown(x) && enCooldown(mj)) || (enCooldown(x) === enCooldown(mj) && x.precio < mj.precio))) mj = x; }); return l.map(function (x) { return ofertaFilaHtml(x, it.id, x === mj && l.length > 1); }).join(""); })() : '<div class="ofr-vacio">Ninguna oferta en ese rango de precio.</div>');
  }
  function ofertasHtml(it) {
    var n = ofertasDe(it).reduce(function (a, x) { return a + Math.max(1, Math.min(30, x.stock)); }, 0);
    return '<div class="ofr"><div class="ofr-top"><h3>📚 ' + n + (n === 1 ? ' oferta' : ' ofertas') + ' de este item</h3>' +
      '<div class="ofr-f"><input id="ofe-min" inputmode="decimal" placeholder="Precio desde" value="' + esc(ofe.min) + '" aria-label="Precio desde"><input id="ofe-max" inputmode="decimal" placeholder="Precio hasta" value="' + esc(ofe.max) + '" aria-label="Precio hasta"></div></div>' +
      (admin.puede ? '<div class="ofr-adm"><button type="button" class="btn btn-fuchsia btn-sm" data-a="itVersion" data-id="' + esc(it.id) + '">➕ Agregar otra versión (otra gema / estilos / precio)</button>' + (admin.itemMsg ? '<span class="hint" style="color:var(--danger)">' + esc(admin.itemMsg) + '</span>' : '') + '</div>' : '') +
      '<div class="ofr-t" id="ofrTabla">' + ofertasTablaHtml(it) + '</div></div>';
  }
  function mensajeItem(it) {
    var p = cuenta.perfil;
    return "¡Hola! 👋🔥 Quiero comprar este item de *" + TD.nombreMayus + "* 🛒\n\n🎮 *" + it.nombre + "*" + (it.calidad ? " (" + it.calidad + ")" : "") + "\n💰 Precio: " + fmtPrecio(it.precio) +
      (p ? "\n\n👤 " + p.nombre + " (📧 " + p.email + ")" : "") + "\n\n¿Sigue disponible? 🙏✨";
  }
  /* ===== Bonos y códigos promocionales =====
     El bono va aparte del saldo (lo guarda el servidor en la función "bonos"). Se gasta primero al comprar items y entrar a rifas;
     no se puede retirar. El cliente lo ve debajo de su saldo ("Bono S/ X") y en "Mis bonos" canjea códigos.
     El admin crea los códigos en la pestaña "🎁 Bonos y códigos". Si el servicio aún no está publicado, todo esto se queda oculto. */
  var BONOS_URL = "https://bonos-seqcayr4iq-uc.a.run.app";
  var bonoUI = { codigo: "", msg: "", msgTipo: "", tab: "act", enviando: false };
  var bonoAdm = { lista: null, canjes: [], msg: "", nuevo: "", creando: false, ver: "pend", f: { tipo: "bono", codigo: "", monto: "", premio: "", usosMax: "", vence: "", nota: "" } };
  cuenta.bono = null; cuenta.canjes = [];
  function bonosOn() { return typeof cuenta.bono === "number"; }
  function bonoDe() { return bonosOn() ? cuenta.bono : 0; }
  function dosDec(x) { return (Math.round((Number(x) || 0) * 100) / 100).toFixed(2); }
  function bonoTxt() { return (Math.round(bonoDe() * 100) / 100).toFixed(2); }
  function bonosPost(body) {
    return token().then(function (tk) {
      return fetch(BONOS_URL, { method: "POST", headers: { "Content-Type": "application/json", "Authorization": "Bearer " + tk }, body: JSON.stringify(body) });
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok || !j.ok) throw new Error(j.error || "No se pudo completar. Intenta de nuevo."); return j; });
    });
  }
  function cargarBonos() {
    if (!leerSesion() || esAdmin()) return;
    bonosPost({ accion: "estado" }).then(function (j) { cuenta.bono = Number(j.bono) || 0; cuenta.canjes = j.canjes || []; render(); })
      .catch(function () { /* servicio de bonos aún no publicado o sin conexión: no se muestra nada */ });
  }
  function bonoTrasPago(j) { if (j && j.bono != null && bonosOn()) cuenta.bono = Number(j.bono) || 0; }
  function canjearBono() {
    var c = String(bonoUI.codigo || "").trim();
    if (!c) { bonoUI.msg = "Escribe tu código promocional."; bonoUI.msgTipo = "err"; render(); return; }
    bonoUI.enviando = true; bonoUI.msg = ""; render();
    bonosPost({ accion: "canjear", codigo: c }).then(function (j) {
      bonoUI.enviando = false; bonoUI.codigo = "";
      if (j.tipo === "bono") { cuenta.bono = Number(j.bono) || 0; bonoUI.msg = "🎉 ¡Listo! Se sumaron S/ " + dosDec(j.monto) + " a tu bono."; bonoUI.tab = "act"; }
      else { bonoUI.msg = "🎉 ¡Ganaste: " + j.premio + "! Te escribiremos por WhatsApp para entregártelo."; bonoUI.tab = "pend"; }
      bonoUI.msgTipo = "ok"; render(); cargarBonos();
    }).catch(function (e) { bonoUI.enviando = false; bonoUI.msg = errSimple(e && e.message); bonoUI.msgTipo = "err"; render(); });
  }
  function fechaCortaBono(iso) { var d = new Date(iso); return isNaN(d) ? "" : d.toLocaleDateString("es-PE", { day: "2-digit", month: "short", year: "numeric" }); }
  function bonosModalHtml() {
    var cerrar = '<button class="btn btn-ghost btn-sm" type="button" data-a="cerrarModal">Cerrar</button>';
    if (!cuenta.perfil) return { h: '<h3>Mis bonos 🎁</h3><p class="hint">Entra a tu cuenta para ver tus bonos y canjear códigos promocionales.</p>', btns: '<button class="btn btn-yellow" type="button" data-a="entrar">Entrar</button>' + cerrar };
    var cs = cuenta.canjes || [];
    var act = cs.filter(function (k) { return k.estado !== "pendiente"; }), pend = cs.filter(function (k) { return k.estado === "pendiente"; });
    var lista = bonoUI.tab === "pend" ? pend : act;
    var filas = lista.map(function (k) {
      var premio = k.tipo === "bono" ? '<b class="bn-mas">+ S/ ' + dosDec(k.monto) + '</b>' : '<b>🎁 ' + esc(k.premio) + '</b>';
      var est = k.tipo === "bono" ? 'Sumado a tu bono' : k.estado === "pendiente" ? 'Te lo entregamos por WhatsApp' : '✔ Entregado';
      return '<div class="bn-fila"><span><small>Código ' + esc(k.codigo) + ' · ' + esc(fechaCortaBono(k.creado)) + '</small>' + premio + '</span><em>' + est + '</em></div>';
    }).join("");
    var vacio = bonoUI.tab === "pend" ? '<p class="bn-vacio">No tienes premios pendientes.</p>' :
      '<div class="bn-vacio"><b>!</b><strong>Aún no tienes bonos activados</strong><span>Consigue un código y canjéalo aquí.</span></div>';
    var h = '<h3>Mis bonos 🎁</h3>' +
      '<div class="bn-total"><span>Total bonos</span><b>S/ ' + bonoTxt() + '</b></div>' +
      '<p class="hint bn-nota">Tu bono se usa primero al comprar items y entrar a rifas. No se puede retirar.</p>' +
      '<div class="bn-canje"><input id="bn-codigo" class="bn-f" data-k="codigo" placeholder="Ingresa tu código promocional" maxlength="30" autocomplete="off" autocapitalize="characters" spellcheck="false" value="' + esc(bonoUI.codigo) + '"' + (bonoUI.enviando ? ' disabled' : '') + '>' +
      '<button class="btn btn-yellow btn-sm" type="button" data-a="bnCanjear"' + (bonoUI.enviando ? ' disabled' : '') + '>' + (bonoUI.enviando ? 'Canjeando…' : 'Canjear') + '</button></div>' +
      (bonoUI.msg ? '<p class="bn-msg ' + (bonoUI.msgTipo === "ok" ? 'ok' : 'err') + '" role="' + (bonoUI.msgTipo === "ok" ? 'status' : 'alert') + '">' + esc(bonoUI.msg) + '</p>' : '') +
      '<div class="bn-tabs" role="tablist"><button type="button" role="tab" data-a="bnTab" data-t="act" aria-selected="' + (bonoUI.tab !== "pend") + '">Activados' + (act.length ? ' (' + act.length + ')' : '') + '</button>' +
      '<button type="button" role="tab" data-a="bnTab" data-t="pend" aria-selected="' + (bonoUI.tab === "pend") + '">Pendientes' + (pend.length ? ' (' + pend.length + ')' : '') + '</button></div>' +
      '<div class="bn-lista">' + (filas || vacio) + '</div>';
    return { h: h, btns: cerrar };
  }
  // Botón "Bono S/ X" debajo del saldo en la cabecera.
  function bonoChip() { return bonosOn() ? '<button type="button" class="mk-bono" data-a="verBonos" title="Mis bonos"><span aria-hidden="true">⌄</span> Bono S/ ' + bonoTxt() + '</button>' : ''; }
  function bonoMenuItem() { return bonosOn() ? '<button type="button" role="menuitem" data-a="verBonos"><i>🎁</i>Mis bonos · S/ ' + bonoTxt() + '</button>' : ''; }

  /* ---- Admin: pestaña "🎁 Bonos y códigos" ---- */
  function cargarBonosAdmin() {
    bonoAdm.msg = "Cargando…";
    bonosPost({ accion: "listar" }).then(function (j) { bonoAdm.lista = j.codigos || []; bonoAdm.canjes = j.canjes || []; bonoAdm.msg = ""; render(); })
      .catch(function (e) { bonoAdm.lista = []; bonoAdm.msg = /Failed to fetch|NetworkError/i.test(String(e && e.message)) ? "El servicio de bonos todavía no está publicado. Falta desplegar las funciones (firebase deploy --only functions)." : errSimple(e && e.message); render(); });
  }
  function crearCodigoBono() {
    var f = bonoAdm.f;
    bonoAdm.creando = true; bonoAdm.msg = ""; bonoAdm.nuevo = ""; render();
    bonosPost({ accion: "crear", tipo: f.tipo, codigo: f.codigo, prefijo: TD.esLJ ? "LJ" : "RAYAS", monto: f.monto, premio: f.premio, usosMax: f.usosMax, vence: f.vence ? new Date(f.vence).toISOString() : "", nota: f.nota })
      .then(function (j) { bonoAdm.creando = false; bonoAdm.nuevo = j.codigo; bonoAdm.f = { tipo: f.tipo, codigo: "", monto: "", premio: "", usosMax: "", vence: "", nota: "" }; cargarBonosAdmin(); })
      .catch(function (e) { bonoAdm.creando = false; bonoAdm.msg = errSimple(e && e.message); render(); });
  }
  function accionBonoAdmin(body) {
    bonosPost(body).then(function () { cargarBonosAdmin(); }).catch(function (e) { bonoAdm.msg = errSimple(e && e.message); render(); });
  }
  function tabBonos() {
    if (bonoAdm.lista === null) { cargarBonosAdmin(); return '<p class="hint">Cargando bonos…</p>'; }
    var f = bonoAdm.f, esp = f.tipo === "especial";
    var form = '<div class="grp"><h3>Crear código promocional</h3>' +
      '<p class="hint">El cliente lo escribe en <b>Mis bonos → Canjear</b>. Cada cliente puede usar un mismo código una sola vez.</p>' +
      '<div class="field"><label for="bn-tipo">Premio del código</label><select id="bn-tipo" class="bn-af" data-k="tipo"><option value="bono"' + (esp ? '' : ' selected') + '>💰 Bono en soles (se suma solo al instante)</option><option value="especial"' + (esp ? ' selected' : '') + '>🎁 Premio especial (lo entregas tú)</option></select></div>' +
      (esp ? '<div class="field"><label for="bn-premio">¿Qué gana? (lo verá el cliente)</label><input id="bn-premio" class="bn-af" data-k="premio" maxlength="120" placeholder="Ej. Un item de hasta S/ 10" value="' + esc(f.premio) + '"></div>'
        : '<div class="field"><label for="bn-monto">Bono que recibe (S/)</label><input id="bn-monto" class="bn-af" data-k="monto" type="number" inputmode="decimal" min="0.1" max="500" step="0.1" placeholder="Ej. 5" value="' + esc(f.monto) + '"></div>') +
      '<div class="field"><label for="bn-cod">Código (déjalo vacío para crear uno al azar)</label><input id="bn-cod" class="bn-af" data-k="codigo" maxlength="30" placeholder="Ej. NAVIDAD2026" autocomplete="off" spellcheck="false" value="' + esc(f.codigo) + '"></div>' +
      '<div class="field"><label for="bn-usos">¿Cuántas personas lo pueden usar? (vacío = sin límite)</label><input id="bn-usos" class="bn-af" data-k="usosMax" type="number" inputmode="numeric" min="0" step="1" placeholder="Ej. 20" value="' + esc(f.usosMax) + '"></div>' +
      '<div class="field"><label for="bn-vence">Vence (opcional)</label><input id="bn-vence" class="bn-af" data-k="vence" type="datetime-local" value="' + esc(f.vence) + '"></div>' +
      '<div class="field"><label for="bn-nota">Nota solo para ti (opcional)</label><input id="bn-nota" class="bn-af" data-k="nota" maxlength="120" placeholder="Ej. Sorteo del live del viernes" value="' + esc(f.nota) + '"></div>' +
      '<div class="fbtns"><button class="btn btn-yellow" type="button" data-a="bnCrear"' + (bonoAdm.creando ? ' disabled' : '') + '>' + (bonoAdm.creando ? 'Creando…' : '➕ Crear código') + '</button></div>' +
      (bonoAdm.nuevo ? '<div class="bn-nuevo">✅ Código creado: <b>' + esc(bonoAdm.nuevo) + '</b> <button type="button" class="btn btn-ghost btn-sm" data-a="bnCopiar" data-c="' + esc(bonoAdm.nuevo) + '">📋 Copiar</button></div>' : '') +
      (bonoAdm.msg ? '<p class="hint" style="color:var(--danger)" role="alert">' + esc(bonoAdm.msg) + '</p>' : '') + '</div>';
    var ahora = Date.now();
    var codigos = bonoAdm.lista.map(function (c) {
      var vencido = c.vence && new Date(c.vence).getTime() <= ahora, agotado = c.usosMax > 0 && c.usos >= c.usosMax;
      var estado = !c.activo ? '⏸ Pausado' : vencido ? '⌛ Vencido' : agotado ? '🔚 Agotado' : '🟢 Activo';
      return '<div class="bn-cod' + (c.activo && !vencido && !agotado ? '' : ' off') + '"><div class="bn-cod-t"><b>' + esc(c.codigo) + '</b>' +
        '<span>' + (c.tipo === "bono" ? '💰 Bono S/ ' + dosDec(c.monto) : '🎁 ' + esc(c.premio)) + '</span>' +
        '<small>' + estado + ' · usado ' + c.usos + ' / ' + (c.usosMax || '∞') + (c.vence ? ' · vence ' + esc(fechaCortaBono(c.vence)) : '') + (c.nota ? ' · ' + esc(c.nota) : '') + '</small></div>' +
        '<div class="bn-cod-b"><button type="button" class="btn btn-ghost btn-sm" data-a="bnCopiar" data-c="' + esc(c.codigo) + '">📋</button>' +
        '<button type="button" class="btn btn-ghost btn-sm" data-a="bnActivar" data-c="' + esc(c.codigo) + '" data-v="' + (c.activo ? '0' : '1') + '">' + (c.activo ? '⏸ Pausar' : '▶ Activar') + '</button></div></div>';
    }).join("");
    var pend = bonoAdm.canjes.filter(function (k) { return k.estado === "pendiente"; });
    var verL = bonoAdm.ver === "pend" ? pend : bonoAdm.canjes;
    var canjes = verL.map(function (k) {
      var wsp = soloDigitos(k.whatsapp || "");
      return '<div class="bn-cj"><div><b>' + esc(k.nombre || "Cliente") + '</b><small>' + esc(k.email) + (wsp ? ' · <a href="https://wa.me/' + esc(wsp) + '" target="_blank" rel="noopener">WhatsApp ' + esc(k.whatsapp) + '</a>' : '') + '</small>' +
        '<small>' + esc(fechaCortaBono(k.creado)) + ' · código <b>' + esc(k.codigo) + '</b> · ' + (k.tipo === "bono" ? 'bono S/ ' + dosDec(k.monto) : '🎁 ' + esc(k.premio)) + '</small></div>' +
        (k.tipo === "especial" ? (k.estado === "pendiente" ? '<button type="button" class="btn btn-yellow btn-sm" data-a="bnEntregado" data-id="' + esc(k.id) + '" data-v="1">✔ Marcar entregado</button>' : '<button type="button" class="btn btn-ghost btn-sm" data-a="bnEntregado" data-id="' + esc(k.id) + '" data-v="0">↺ Pendiente</button>') : '<span class="bn-ok">✔ Sumado</span>') + '</div>';
    }).join("");
    return form +
      '<div class="grp"><h3>Códigos (' + bonoAdm.lista.length + ')</h3><div class="bn-cods">' + (codigos || '<p class="hint">Todavía no creaste códigos.</p>') + '</div></div>' +
      '<div class="grp"><h3>Canjes</h3><div class="subtabs" role="tablist">' +
      '<button type="button" class="chip" role="tab" data-a="bnVer" data-v="pend" aria-selected="' + (bonoAdm.ver === "pend") + '">Premios por entregar (' + pend.length + ')</button>' +
      '<button type="button" class="chip" role="tab" data-a="bnVer" data-v="todos" aria-selected="' + (bonoAdm.ver !== "pend") + '">Todos (' + bonoAdm.canjes.length + ')</button></div>' +
      '<div class="bn-cjs">' + (canjes || '<p class="hint">' + (bonoAdm.ver === "pend" ? '🎉 No hay premios por entregar.' : 'Nadie ha canjeado códigos todavía.') + '</p>') + '</div>' +
      '<div class="fbtns"><button class="btn btn-ghost btn-sm" type="button" data-a="bnRecargar">↻ Actualizar</button></div></div>';
  }
  document.addEventListener("input", function (ev) {
    var t = ev.target; if (!t || !t.classList) return;
    if (t.classList.contains("bn-f")) bonoUI[t.getAttribute("data-k")] = t.value;
    else if (t.classList.contains("bn-af")) bonoAdm.f[t.getAttribute("data-k")] = t.value;
  });
  document.addEventListener("change", function (ev) {
    var t = ev.target; if (t && t.id === "bn-tipo") { bonoAdm.f.tipo = t.value === "especial" ? "especial" : "bono"; render(); }
  });
  document.addEventListener("keydown", function (ev) {
    if (ev.key === "Enter" && ev.target && ev.target.id === "bn-codigo") { ev.preventDefault(); bonoUI.codigo = ev.target.value; canjearBono(); }
  });

  /* ===== Carrito de items ===== */
  var CARRO_KEY = TD.claves.carro;
  var carro = (function () { try { var j = JSON.parse(localStorage.getItem(CARRO_KEY) || "{}"); return j && typeof j === "object" && !Array.isArray(j) ? j : {}; } catch (e) { return {}; } })();
  function carroGuardar() { try { localStorage.setItem(CARRO_KEY, JSON.stringify(carro)); } catch (e) { /* sin almacenamiento */ } }
  function carroLineas() {
    var out = [];
    Object.keys(carro).forEach(function (id) {
      var it = itemPorId(id); if (!it || (!it.activo && !admin.puede)) return;
      var q = Math.min(Math.floor(Number(carro[id]) || 0), Math.max(0, it.stock)); if (q > 0) out.push({ it: it, qty: q });
    });
    return out;
  }
  function carroN() {
    if (!items.cargado) return Object.keys(carro).reduce(function (a, k) { return a + (Number(carro[k]) || 0); }, 0);
    return carroLineas().reduce(function (a, l) { return a + l.qty; }, 0);
  }
  function carroTotales() {
    var sol = 0, cred = 0;
    carroLineas().forEach(function (l) { sol += l.it.precio * l.qty; });
    sol = Math.round(sol * 100) / 100;
    // El saldo se descuenta con céntimos exactos.
    return { sol: sol, cred: sol };
  }
  function carroAgregar(id) {
    var it = itemPorId(id); if (!it || it.stock <= 0) return false;
    carro[id] = Math.min(it.stock, (Number(carro[id]) || 0) + 1); carroGuardar(); return true;
  }
  /* ===== Flyer "Pide con el carrito por WhatsApp" (solo Rayas) =====
     Sale solo al entrar a la página (una vez por visita) hasta que el cliente toque "No volver a mostrar".
     Siempre se puede volver a ver desde el carrito con "¿Cómo usar el carrito?". */
  var FLYER_NO = "rayas_flyer_carrito_no", FLYER_VISTO = "rayas_flyer_carrito_visto";
  function flyerOn() { return !TD.esLJ; }
  function flyerBoton() { return flyerOn() ? '<button type="button" class="flyer-ver" data-a="verFlyer">❓ ¿Cómo usar el carrito? <b>Ver guía</b></button>' : ''; }
  function flyerAlEntrar() {
    if (!flyerOn() || admin.puede) return;
    try { if (localStorage.getItem(FLYER_NO) || sessionStorage.getItem(FLYER_VISTO)) return; } catch (e) { return; }
    setTimeout(function () {
      if (modal || admin.puede || document.querySelector(".rl-fondo") || vistaActual === "caja" || vistaActual === "ofertas" || /^#ofertas/.test(location.hash)) return;   // no tapar otra ventana que ya esté abierta, ni la Caja gratis ni 🔥 Ofertas (ahí se paga con saldo)
      try { sessionStorage.setItem(FLYER_VISTO, "1"); } catch (e) { /* nada */ }
      modal = { tipo: "flyer" }; render();
    }, 1500);
  }
  function carroHtml() {
    if (!items.cargado) { cargarItems(); return { h: '<h3>Tu carrito 🛒</h3>' + flyerBoton() + '<p class="hint">Cargando…</p>', btns: '<button class="btn btn-ghost btn-sm" type="button" data-a="cerrarModal">Cerrar</button>' }; }
    var l = carroLineas(), T = carroTotales(), cerrar = '<button class="btn btn-ghost btn-sm" type="button" data-a="cerrarModal">Cerrar</button>';
    if (!l.length) return { h: '<h3>Tu carrito 🛒</h3>' + flyerBoton() + '<p class="hint">Está vacío. Elige items del catálogo y pulsa <b>Al carrito</b>.</p>', btns: cerrar };
    var saldo = cuenta.perfil ? Number(cuenta.perfil.creditos) || 0 : null;
    var bU = saldo === null ? 0 : Math.round(Math.min(bonoDe(), T.cred) * 100) / 100, deS = Math.round((T.cred - bU) * 100) / 100;   // primero el bono, luego el saldo
    var falta = saldo === null ? 0 : Math.round((deS - saldo) * 100) / 100;
    var h = '<h3>Tu carrito 🛒</h3>' + flyerBoton() + '<div class="carl">' + l.map(function (x) {
      var id = esc(x.it.id);
      return '<div class="carr' + (enCooldown(x.it) ? ' cd' : '') + '"><div class="carr-t"><span class="carr-img">' + (x.it.img ? imgTag(x.it.img, "", ' width="56" height="56"') : '<span class="sinfoto">—</span>') + '</span><span class="carr-n"><b>' + esc(x.it.nombre) + '</b><small>' + fmtPrecio(x.it.precio) + ' c/u</small>' + (enCooldown(x.it) ? '<small class="carr-cd">🔒 Cooldown · lo recibes el ' + esc(cdFechaCorta(x.it)) + '</small>' : '') + '</span></div>' +
        '<div class="carr-q"><button type="button" class="btn btn-ghost btn-sm" data-a="carMenos" data-id="' + id + '" aria-label="Menos">−</button><span>' + x.qty + '</span>' +
        '<button type="button" class="btn btn-ghost btn-sm" data-a="carMas" data-id="' + id + '" aria-label="Más"' + (x.qty >= x.it.stock ? ' disabled' : '') + '>+</button></div>' +
        '<div class="carr-s"><b>' + fmtPrecio(x.it.precio * x.qty) + '</b><button type="button" class="carr-x" data-a="carQuitar" data-id="' + id + '" aria-label="Quitar">🗑</button></div></div>';
    }).join("") + '</div>' +
      '<div class="cartot"><div class="cartot-r"><span>Subtotal</span><span>' + fmtPrecio(T.sol) + '</span></div>' +
      (bU > 0 ? '<div class="cartot-r bn-usa"><span>🎁 Se usa de tu bono</span><span>− ' + fmtPrecio(bU) + '</span></div>' : '') +
      '<div class="cartot-r tot"><span>Total a pagar con saldo</span><b>' + fmtPrecio(deS) + '</b></div>' +
      (saldo !== null ? '<div class="cartot-r"><span>Tu saldo</span><span>' + fmtPrecio(saldo) + '</span></div>' +
        (falta > 0 ? '<p class="cartot-aviso">Te faltan <b>' + fmtPrecio(falta) + '</b>. Recarga saldo o pídelo por WhatsApp.</p>' : '<div class="cartot-r"><span>Te quedarían</span><span>' + fmtPrecio(saldo - deS) + '</span></div>') : '<p class="cartot-aviso">Para pagar con tu saldo entra a tu cuenta.</p>') + '</div>';
    // WhatsApp primero y en verde; debajo, pagar con saldo.
    var btns = (contactos().length ? '<button class="btn btn-wsp" type="button" data-a="carWsp">💬 Pedir por WhatsApp</button>' : '') +
      '<button class="btn btn-fuchsia" type="button" data-a="carCred">💎 Pagar con tu ' + (bU > 0 ? (deS > 0 ? 'bono y saldo' : 'bono') : 'saldo') + ' (' + fmtPrecio(T.cred) + ')</button>' +
      '<button class="btn btn-ghost btn-sm" type="button" data-a="carVaciar">Vaciar</button>' + cerrar;
    return { h: h, btns: btns };
  }
  function mensajeCarro() {
    var p = cuenta.perfil, T = carroTotales();
    return "¡Hola! 👋🔥 Quiero comprar estos items de *" + TD.nombreMayus + "* 🛒\n\n" + carroLineas().map(function (x) { return "🎮 " + x.qty + "x *" + x.it.nombre + "* — " + fmtPrecio(x.it.precio * x.qty); }).join("\n") +
      "\n\n💰 Total: " + fmtPrecio(T.sol) + (p ? "\n\n👤 " + p.nombre + " (📧 " + p.email + ")" : "") + "\n\n¿Siguen disponibles? 🙏✨";
  }
  // Items en cooldown: la fecha de entrega del pedido es la más lejana de todos.
  function cdEntregaDe(lineas) { var t = 0; lineas.forEach(function (x) { var it = x.it || x; if (enCooldown(it) && cdMs(it) > t) t = cdMs(it); }); return t ? new Date(t).toISOString() : ""; }
  // Antes de pagar algo en cooldown el cliente tiene que aceptar que lo recibe recién al liberarse.
  function cdAvisoModal(lineas, accion, id) {
    var hasta = cdEntregaDe(lineas), ls = lineas.filter(function (x) { return enCooldown(x.it || x); });
    return { tipo: "cdAviso", accion: accion, id: id, hasta: hasta, items: ls.map(function (x) { var it = x.it || x; return { nombre: it.nombre, fecha: cdFechaLarga(it), resta: cdRestante(it) }; }) };
  }
  function pagarCarro(aceptado) {
    var l = carroLineas(); if (!l.length) return;
    if (!cuenta.perfil) { modal = null; cuenta.modo = "login"; cuenta.msg = "Entra a tu cuenta para pagar con tu saldo."; cuenta.msgTipo = ""; render(); return; }
    if (!aceptado && cdEntregaDe(l)) { modal = cdAvisoModal(l, "carro"); render(); return; }
    var payload = l.map(function (x) { return { id: x.it.id, qty: x.qty }; }), n = l.reduce(function (a, x) { return a + x.qty; }, 0);
    modal = { tipo: "cargando" }; render();
    token().then(function (tk) {
      return fetch(ITEMS_URL, { method: "POST", headers: { "Content-Type": "application/json", "Authorization": "Bearer " + tk }, body: JSON.stringify({ items: payload }) });
    }).then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { ok: r.ok, j: j }; }); })
      .then(function (x) {
        if (!x.ok) { modal = { tipo: "error", msg: (x.j && x.j.error) || "No se pudo completar la compra." }; render(); cargarItems(true); return; }
        carro = {}; carroGuardar();
        bonoTrasPago(x.j); modal = { tipo: "itemOk", code: x.j.code, nombre: n + (n === 1 ? " item" : " items"), saldo: x.j.saldo, entrega: x.j.entregaDesde || "", bonoUsado: Number(x.j.bonoUsado) || 0 }; render();
        cargarPerfil(); cargarItems(true);
      }).catch(function (e) { modal = { tipo: "error", msg: (e && e.message === "NO_SESSION") ? "Tu sesión venció. Vuelve a entrar." : "No se pudo completar la compra. No se descontó saldo." }; render(); });
  }
  function comprarItemCreditos(id, aceptado) {
    var it = itemPorId(id); if (!it) return;
    if (!cuenta.perfil) { modal = null; cuenta.modo = "login"; cuenta.msg = "Entra a tu cuenta para pagar con tu saldo."; cuenta.msgTipo = ""; render(); return; }
    if (!aceptado && enCooldown(it)) { modal = cdAvisoModal([it], "item", id); render(); return; }
    modal = { tipo: "cargando" }; render();
    token().then(function (tk) {
      return fetch(ITEMS_URL, { method: "POST", headers: { "Content-Type": "application/json", "Authorization": "Bearer " + tk }, body: JSON.stringify({ id: id }) });
    }).then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { ok: r.ok, j: j }; }); })
      .then(function (x) {
        if (!x.ok) { modal = { tipo: "error", msg: (x.j && x.j.error) || "No se pudo completar la compra." }; render(); cargarItems(true); return; }
        modal = { tipo: "itemOk", code: x.j.code, nombre: it.nombre, saldo: x.j.saldo, entrega: x.j.entregaDesde || "" }; render();
        cargarPerfil(); cargarItems(true);
      }).catch(function (e) { modal = { tipo: "error", msg: (e && e.message === "NO_SESSION") ? "Tu sesión venció. Vuelve a entrar." : "No se pudo completar la compra. No se descontó saldo." }; render(); });
  }
  /* ===== Vender skins: el cliente pega su trade link, elige items y nos los vende; cobra en saldo al instante =====
     Precios: lista manual (rayas_compra, panel → Compras) y lista automática del motor (función venta, accion "precios"); la manual gana.
     "Vender ahora" crea la venta en el servidor (precios congelados + código V-XXXXX) y el bot de Steam la paga al recibir el trade. */
  var INV_URL = "https://inventario-seqcayr4iq-uc.a.run.app";
  var ven = { link: "", cargando: false, err: "", lista: null, noTrad: 0, sel: {}, precios: [], auto: {}, cfg: null, cfgPidiendo: false, pCargado: false, pCargando: false, q: "", verOff: false, aviso: "", f: venFiltrosVacios() };
  function venFiltrosVacios() { return { tipo: "", heroe: "", ranura: [], rareza: [], calidad: [], min: "", max: "", orden: "mayor" }; }
  function claveCompra(n) { return sinTildes(n).replace(/\s+/g, " ").trim(); }
  function slugCompra(n) { return claveCompra(n).replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80) || ("x" + Date.now().toString(36)); }
  function cargarPrecios(forzar) {
    if (ven.pCargando || (ven.pCargado && !forzar)) return;
    ven.pCargando = true;
    var acc = [];
    function pag(t) {
      return fetch(BASE + "rayas_compra?pageSize=300" + (t ? "&pageToken=" + encodeURIComponent(t) : ""), { cache: "no-store" }).then(function (r) {
        if (!r.ok) throw new Error("precios " + r.status);
        return r.json();
      }).then(function (j) {
        (j.documents || []).forEach(function (d) {
          var f = d.fields || {};
          acc.push({ id: d.name.split("/").pop(), nombre: f.nombre && f.nombre.stringValue || "", precio: f.precio ? Number(f.precio.doubleValue !== undefined ? f.precio.doubleValue : (f.precio.integerValue || 0)) : 0 });
        });
        return j.nextPageToken && acc.length < 3000 ? pag(j.nextPageToken) : null;
      });
    }
    var auto = fetch(PAGOS.urlVenta, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ accion: "precios" }) })
      .then(function (r) { return r.ok ? r.json() : {}; }).then(function (j) { var m = {}; (j.precios || []).forEach(function (x) { m[x[0]] = Number(x[1]); }); ven.auto = m; ven.abierto = !!j.abierto; }).catch(function () { /* sin lista automática */ });
    Promise.all([pag("").then(function () { ven.precios = acc; }).catch(function () { /* sin lista manual */ }), auto]).then(function () { ven.pCargado = true; })
      .then(function () { ven.pCargando = false; render(); });
  }
  function precioCompra(nombre) {
    var k = claveCompra(nombre);
    for (var i = 0; i < ven.precios.length; i++) if (claveCompra(ven.precios[i].nombre) === k) return ven.precios[i].precio;
    var a = ven.auto[String(nombre || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[’‘`´]/g, "'").replace(/\s+/g, " ").trim().toLowerCase()];
    return a > 0 ? a : null;
  }
  function verInventario() {
    var link = String(ven.link || "").trim();
    if (!/[?&]partner=\d+/.test(link)) { ven.err = "Pega tu trade link completo (debe incluir partner= y token=)."; render(); return; }
    ven.cargando = true; ven.err = ""; ven.lista = null; ven.sel = {}; render();
    fetch(INV_URL, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ link: link }) })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { ok: r.ok, j: j }; }); })
      .then(function (x) {
        ven.cargando = false;
        if (!x.ok) { ven.err = (x.j && x.j.error) || "No se pudo leer tu inventario."; }
        else { ven.lista = x.j.items || []; ven.noTrad = x.j.noTradables || 0; }
        render(); hidratarImgs();
      }).catch(function () { ven.cargando = false; ven.err = "No se pudo conectar. Intenta de nuevo."; render(); });
  }
  function ventaTotales() {
    var n = 0, tot = 0, sinP = 0;
    (ven.lista || []).forEach(function (g) {
      var c = ven.sel[g.k] || 0; if (!c) return;
      n += c; var p = precioCompra(g.name); if (p === null) sinP += c; else tot += p * c;
    });
    return { n: n, tot: tot, sinP: sinP };
  }
  function venderCardHtml(g, idx) {
    var p = precioCompra(g.name), c = ven.sel[g.k] || 0;
    var off = p === null && ventaAuto();
    return '<article class="icard vcard' + (c ? ' vsel' : '') + (off ? ' voff' : '') + '"' + (off ? '' : ' data-a="venTocar" data-i="' + idx + '" tabindex="0" role="button" aria-pressed="' + (c ? 'true' : 'false') + '"') + ' aria-label="' + esc(g.name) + '">' +
      '<div class="ithumb" style="--rar:' + esc(g.color || "#8a8fb0") + '">' + (imgTag(g.icon, g.name, ' loading="lazy"') || '<span class="sinfoto">Sin foto</span>') +
      (g.n > 1 ? '<span class="itag">x' + g.n + '</span>' : '') + (c ? '<span class="vcheck" aria-hidden="true">✓</span>' : '') + '</div>' +
      '<div class="ibody"><h4 title="' + esc(g.name) + '">' + esc(g.name) + '</h4>' +
      '<div class="iprice"><b>' + (p === null ? (ventaAuto() ? 'No lo compramos' : 'Consultar') : fmtPrecio(p)) + '</b></div>' +
      (c && g.n > 1 ? '<div class="vstep"><button type="button" data-a="venMenos" data-i="' + idx + '" aria-label="Quitar uno">−</button><span>' + c + ' / ' + g.n + '</span>' +
        '<button type="button" data-a="venMas" data-i="' + idx + '" aria-label="Agregar uno"' + (c >= g.n ? ' disabled' : '') + '>+</button></div>' : '') + '</div></article>';
  }
  function venFiltrados(sin) {
    var f = ven.f, q = sinTildes(ven.q), mn = parseFloat(f.min), mx = parseFloat(f.max);
    var vis = (ven.lista || []).map(function (g, i) { return { g: g, i: i, p: precioCompra(g.name) }; }).filter(function (o) {
      var g = o.g;
      if (q && sinTildes(g.name).indexOf(q) < 0) return false;
      if (f.tipo && g.tipo !== f.tipo) return false;
      if (sin !== "heroe" && f.heroe && g.heroe !== f.heroe) return false;
      if (sin !== "ranura" && f.ranura.length && f.ranura.indexOf(g.ranura) < 0) return false;
      if (sin !== "rareza" && f.rareza.length && f.rareza.indexOf(g.rareza) < 0) return false;
      if (sin !== "calidad" && f.calidad.length && f.calidad.indexOf(g.calidad) < 0) return false;
      if (isFinite(mn) && (o.p === null || o.p < mn)) return false;
      if (isFinite(mx) && (o.p === null || o.p > mx)) return false;
      return true;
    });
    vis.sort(function (a, b) {
      if (f.orden === "nombre") return a.g.name.localeCompare(b.g.name);
      var pa = a.p === null ? -1 : a.p, pb = b.p === null ? -1 : b.p;
      return f.orden === "menor" ? pa - pb : pb - pa;
    });
    return vis;
  }
  function venCuentaPor(k) { var m = {}; venFiltrados(k).forEach(function (o) { var v = o.g[k]; if (v) m[v] = (m[v] || 0) + 1; }); return m; }
  function venDistintos(k, base) {
    var set = {}, out = [];
    (base || []).concat((ven.lista || []).map(function (x) { return x[k]; })).forEach(function (v) { if (v && !set[v]) { set[v] = 1; out.push(v); } });
    return out.sort(function (a, b) { return a.localeCompare(b); });
  }
  function venFiltrosHtml() {
    var f = ven.f;
    var tabs = ['<button type="button" class="itab' + (!f.tipo ? ' on' : '') + '" data-a="venTipo" data-v="">Todos</button>'].concat(ITEM_TIPOS.map(function (t) {
      return '<button type="button" class="itab' + (f.tipo === t ? ' on' : '') + '" data-a="venTipo" data-v="' + esc(t) + '">' + esc(t) + '</button>';
    })).join("");
    var filt = '<div class="ml-fondo" data-a="fCel" aria-hidden="true"></div><aside class="ifilt ml' + (filtCel ? ' abierto' : '') + '" aria-label="Filtros">' + venFiltrosLadoHtml() + '</aside>';
    return { tabs: '<div class="itabs">' + tabs + '</div>', filt: filt };
  }
  function venFiltrosLadoHtml() {
    var f = ven.f;
    return '<div class="ml-cab"><b>Filtros</b><button type="button" class="ml-x" data-a="fCel" aria-label="Cerrar filtros">✕</button></div>' +
      mlSec("precio", "Precio", precioResumen(f.min, f.max), '<div class="ml-precio"><input id="vf-min" inputmode="decimal" placeholder="Desde S/" value="' + esc(f.min) + '" aria-label="Precio desde"><input id="vf-max" inputmode="decimal" placeholder="Hasta S/" value="' + esc(f.max) + '" aria-label="Precio hasta"></div>') +
      mlSec("heroe", "Héroe", f.heroe, heroeBtnHtml(f.heroe, "vHeroe")) +
      mlSec("ranura", "Ranura", resLista(f.ranura), mlOpcionesGen("ranura", venDistintos("ranura", SLOTS_DOTA), null, f.ranura, venCuentaPor("ranura"), "vml-chk")) +
      mlSec("rareza", "Rareza", resLista(f.rareza), mlOpcionesGen("rareza", LISTA_RAREZAS.filter(Boolean), COLOR_OPCION, f.rareza, venCuentaPor("rareza"), "vml-chk")) +
      mlSec("calidad", "Calidad", resLista(f.calidad), mlOpcionesGen("calidad", venDistintos("calidad", ITEM_CALIDADES), null, f.calidad, venCuentaPor("calidad"), "vml-chk")) +
      '<button type="button" class="ml-reset" data-a="venReset">Restablecer filtros</button>' +
      '<button type="button" class="btn btn-fuchsia ml-ver" data-a="fCel">Ver resultados (' + (ven.lista ? venFiltrados().length : 0) + ')</button>';
  }
  // Grilla de Vender: primero lo que compramos; lo demás detrás de "Ver N que no compramos"
  function venGridHtml() {
    var vis = venFiltrados(), si = vis, no = [];
    if (ventaAuto()) { si = vis.filter(function (o) { return o.p !== null; }); no = vis.filter(function (o) { return o.p === null; }); }
    if (!vis.length) return '<div class="empty frame"><div class="in"><strong>Ningún item coincide</strong><span>Prueba con otros filtros.</span></div></div>';
    return (si.length ? '<div class="igrid">' + si.map(function (o) { return venderCardHtml(o.g, o.i); }).join("") + '</div>' : '<div class="empty frame"><div class="in"><strong>Ninguno de estos items lo compramos</strong><span>Prueba con otros filtros.</span></div></div>') +
      (no.length ? '<button type="button" class="ven-off" data-a="venVerOff" aria-expanded="' + (ven.verOff ? 'true' : 'false') + '">' + (ven.verOff ? 'Ocultar' : 'Ver') + ' ' + no.length + ' que no compramos <i aria-hidden="true">' + (ven.verOff ? '▴' : '▾') + '</i></button>' +
        (ven.verOff ? '<div class="igrid igrid-off">' + no.map(function (o) { return venderCardHtml(o.g, o.i); }).join("") + '</div>' : '') : '');
  }
  function topeVenta() { var t = ven.cfg && Number(ven.cfg.topeVenta); return t > 0 ? t : 0; }
  // Resumen de la venta: panel a la derecha (PC) y barra de abajo (celular)
  function venResumenHtml(panel) {
    var T = ventaTotales(), auto = ventaAuto(), tope = topeVenta(), pasa = auto && tope && T.tot > tope;
    var btn = auto ? '<button class="btn btn-fuchsia" type="button" data-a="venVender"' + (T.n && !pasa ? '' : ' disabled') + '>💰 Vender ahora</button>'
      : '<button class="btn btn-yellow" type="button" data-a="venWsp"' + (T.n && contactos().length ? '' : ' disabled') + '>💬 Vender por WhatsApp</button>';
    var aviso = pasa ? '<p class="vaviso" role="alert">El tope por venta es ' + fmtPrecio(tope) + '. Quita algunos items o haz otra venta después.</p>' : (ven.aviso ? '<p class="vaviso" role="status">' + esc(ven.aviso) + '</p>' : '');
    if (panel) return '<div class="vp-cab"><span class="vp-n">' + T.n + ' item' + (T.n === 1 ? '' : 's') + ' elegido' + (T.n === 1 ? '' : 's') + '</span>' + (T.n ? '<button type="button" class="vp-limpiar" data-a="venLimpiar">Quitar todo</button>' : '') + '</div>' +
      '<div class="vp-tot"><small>' + (auto ? 'Recibes' : 'Total') + '</small><b>' + fmtPrecio(T.tot) + '</b>' + (T.sinP ? '<em>+ ' + T.sinP + ' a consultar</em>' : '') + '</div>' +
      (auto ? '<div class="vp-metodo"><small>Cómo cobras</small><div class="vp-op"><span>💰</span><div><b>Saldo de la tienda</b><em>⚡ Pago al instante</em></div></div></div>' : '<div class="vp-metodo"><small>Cómo cobras</small><div class="vp-op"><span>💬</span><div><b>Por WhatsApp</b><em>Te confirmamos el pago</em></div></div></div>') +
      aviso + btn + (tope && auto ? '<p class="vp-nota">Máximo ' + fmtPrecio(tope) + ' por venta.</p>' : '');
    return '<div><div><b>' + T.n + '</b> item' + (T.n === 1 ? '' : 's') + ' elegido' + (T.n === 1 ? '' : 's') + (T.n ? ' · ' + (auto ? 'Recibes' : 'Total') + ': <b>' + fmtPrecio(T.tot) + '</b>' + (T.sinP ? ' + ' + T.sinP + ' a consultar' : '') : '') + '</div>' +
      (auto ? '<div class="vpago"><span class="vchip">⚡ Pago al instante</span> como saldo de la tienda</div>' : '') + aviso + '</div>' + btn;
  }
  // Redibuja solo lo que cambia en Vender (sin rehacer la página): filtros, grilla, conteo y resumen
  function venPintar() {
    var a = document.querySelector("#vender .ifilt");
    if (a) {
      var ae = document.activeElement, id = ae && a.contains(ae) ? ae.id : "", pos = id ? ae.selectionStart : null, top = a.scrollTop;
      a.innerHTML = venFiltrosLadoHtml(); a.scrollTop = top;
      if (id) { var nd = document.getElementById(id); if (nd) { nd.focus(); try { nd.setSelectionRange(pos, pos); } catch (e) { /* nada */ } } }
    }
    var g = document.getElementById("venGrid"); if (g) g.innerHTML = venGridHtml();
    var c = document.getElementById("venCuenta"); if (c) c.textContent = venCuentaTexto();
    var p = document.getElementById("venPanel"); if (p) p.innerHTML = venResumenHtml(true);
    var b = document.getElementById("venBar"); if (b) b.innerHTML = venResumenHtml(false);
    var tb = document.getElementById("venTodoBtn"); if (tb) tb.textContent = venTodoTexto();
    hidratarImgs();
  }
  function venCuentaTexto() { var n = venFiltrados().length; return n + ' de ' + (ven.lista || []).length + ' tipos de item' + (ven.noTrad ? ' · ' + ven.noTrad + ' no intercambiables' : ''); }
  function venElegibles() { return venFiltrados().filter(function (o) { return o.p !== null || !ventaAuto(); }); }
  function venTodoTexto() { var l = venElegibles(); return l.length && l.every(function (o) { return (ven.sel[o.g.k] || 0) >= o.g.n; }) ? "Quitar todo" : "Seleccionar todo"; }
  // "Seleccionar todo": elige todo lo visible que compramos, sin pasarse del tope por venta
  function venSeleccionarTodo() {
    var l = venElegibles();
    if (venTodoTexto() === "Quitar todo") { l.forEach(function (o) { delete ven.sel[o.g.k]; }); ven.aviso = ""; venPintar(); return; }
    var tope = ventaAuto() ? topeVenta() : 0, tot = ventaTotales().tot, corto = false;
    l.forEach(function (o) {
      var ya = ven.sel[o.g.k] || 0, quiero = o.g.n;
      if (tope && o.p !== null) { var caben = Math.floor((tope - tot + 1e-9) / o.p) + ya; if (caben < quiero) { corto = true; quiero = Math.max(ya, caben); } }
      if (quiero > ya) { if (o.p !== null) tot += (quiero - ya) * o.p; ven.sel[o.g.k] = quiero; }
    });
    ven.aviso = corto ? "Elegimos hasta llegar al tope de " + fmtPrecio(tope) + " por venta." : "";
    venPintar();
  }
  function venderHtml() {
    var cuerpo;
    if (uidSesion()) pedirConfigVenta();
    if (ven.cargando) cuerpo = '<div class="igrid sk-grid" aria-busy="true" aria-label="Leyendo tu inventario">' + new Array(13).join('<article class="icard sk" aria-hidden="true"><div class="ithumb"></div><div class="ibody"><i class="sk-l w80"></i><i class="sk-l w50"></i></div></article>') + '</div>';
    else if (ven.lista === null) cuerpo = '<div class="empty frame"><div class="in"><strong>Pega tu trade link para empezar</strong><span>Verás tus items de Dota 2 que se pueden intercambiar y el precio al que te los compramos.</span></div></div>';
    else if (!ven.lista.length) cuerpo = '<div class="empty frame"><div class="in"><strong>No hay items intercambiables</strong><span>Revisa que tu inventario de Dota 2 sea público y tenga items que puedas tradear.</span></div></div>';
    else {
      var F = venFiltrosHtml(), nF = (ven.f.heroe ? 1 : 0) + ven.f.rareza.length + ven.f.calidad.length + ven.f.ranura.length + (ven.f.min || ven.f.max ? 1 : 0);
      cuerpo = F.tabs + '<div class="ishop ven3">' + F.filt + '<div class="imain">' +
        '<div class="ibar"><button type="button" class="ibar-rec" data-a="venVer" aria-label="Volver a leer mi inventario" title="Volver a leer mi inventario">⟳</button>' +
        '<input id="ven-q" type="search" placeholder="Buscar en tu inventario…" value="' + esc(ven.q) + '" autocomplete="off">' +
        '<button type="button" class="btn btn-ghost btn-sm ibar-filt" data-a="fCel" aria-label="Abrir filtros">⚙ Filtros<b>' + (nF ? nF : '') + '</b></button>' +
        '<select id="vf-orden" aria-label="Ordenar">' + [["mayor", "Precio: mayor a menor"], ["menor", "Precio: menor a mayor"], ["nombre", "Nombre A-Z"]].map(function (o) { return '<option value="' + o[0] + '"' + (ven.f.orden === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join("") + '</select>' +
        '<button type="button" class="ibar-todo" id="venTodoBtn" data-a="venTodo">' + venTodoTexto() + '</button></div>' +
        '<p class="icount" id="venCuenta">' + venCuentaTexto() + '</p>' +
        '<div id="venGrid">' + venGridHtml() + '</div></div>' +
        '<aside class="vpanel" id="venPanel" aria-label="Tu venta">' + venResumenHtml(true) + '</aside></div>' +
        '<div class="vbar" id="venBar">' + venResumenHtml(false) + '</div>';
    }
    return '<section class="section gutter cat" id="vender"><div class="wrap">' +
      '<nav class="ipg-crumb" aria-label="Ruta"><a href="#inicio">Inicio</a><span class="sep" aria-hidden="true">/</span><span class="act" aria-current="page">Vender skins</span></nav>' +
      '<h1 class="cat-t">Vender skins de Dota 2</h1>' +
      (estado.secciones.items ? '' : '<p class="hint" style="text-align:center">🔒 Esta sección está oculta: solo tú (administrador) la ves. Actívala con el interruptor de abajo cuando esté lista.</p>') + switchItems() +
      '<div class="vlink"><label for="ven-link">Tu trade link de Steam</label>' +
      '<div class="vrow"><input id="ven-link" type="url" inputmode="url" placeholder="https://steamcommunity.com/tradeoffer/new/?partner=…&token=…" value="' + esc(ven.link) + '" autocomplete="off">' +
      '<button class="btn btn-fuchsia" type="button" data-a="venVer"' + (ven.cargando ? ' disabled' : '') + '>Ver mi inventario</button></div>' +
      '<details class="vayuda"><summary>¿Dónde encuentro mi link?</summary><p class="hint">' + TRADE_AYUDA + '</p>' +
      '<p class="hint">Tu inventario de Dota 2 debe estar en <b>Público</b>. Tu trade link lo encuentras en Steam → Inventario → Ofertas de intercambio → "¿Quién puede enviarme ofertas?".</p></details>' +
      (cuenta.perfil && cuenta.perfil.tradelink && !ven.link ? '<button type="button" class="btn btn-ghost btn-sm vmio" data-a="venMio">Usar el de mi cuenta</button>' : '') +
      (ven.err ? '<p class="hint" style="color:var(--danger)" role="alert">' + esc(ven.err) + '</p>' : '') + '</div>' + cuerpo + '</div></section>';
  }
  function mensajeVenta() {
    var p = cuenta.perfil, T = ventaTotales(), l = [];
    (ven.lista || []).forEach(function (g) {
      var c = ven.sel[g.k] || 0; if (!c) return;
      var pr = precioCompra(g.name);
      l.push("• " + c + "x " + g.name + " — " + (pr === null ? "precio a consultar" : fmtPrecio(pr * c)));
    });
    return "¡Hola! 👋 Quiero *VENDER* estos items a *" + TD.nombreMayus + "* 💰\n\n" + l.join("\n") + "\n\n🧾 Total: " + fmtPrecio(T.tot) + (T.sinP ? " + " + T.sinP + " a consultar" : "") +
      "\n🔗 Mi trade link: " + String(ven.link).trim() + (p ? "\n\n👤 " + p.nombre + " (📧 " + p.email + ")" : "") + "\n\n¿Me confirmas? 🙏✨";
  }
  /* --- Vender ahora: venta automática (piloto) --- */
  // ¿Esta persona puede vender con el bot? (el servidor decide: admin, clientes del piloto o todos cuando se abra)
  function ventaAuto() { return uidSesion() ? !!(ven.cfg && ven.cfg.puede) : !!ven.abierto; }
  function pedirConfigVenta() {
    if (ven.cfgPidiendo || !uidSesion() || (ven.cfg && ven.cfg.uid === uidSesion())) return;
    ven.cfgPidiendo = true;
    llamarVenta({ accion: "config" }).then(function (j) { ven.cfg = Object.assign({ uid: uidSesion() }, j); })
      .catch(function () { ven.cfg = { uid: uidSesion(), puede: false }; })
      .then(function () { ven.cfgPidiendo = false; render(); hidratarImgs(); });
  }
  function llamarVenta(datos) {
    return token().then(function (tk) {
      return fetch(PAGOS.urlVenta, { method: "POST", headers: { "Content-Type": "application/json", "Authorization": "Bearer " + tk }, body: JSON.stringify(datos) });
    }).then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) { var e = new Error(j.error || "No se pudo completar."); e.codigo = j.codigo || ""; throw e; } return j; }); });
  }
  function venderAhora() {
    if (!uidSesion()) { modal = null; cuenta.modo = "login"; cuenta.msg = "Entra a tu cuenta para vender tus skins."; cuenta.msgTipo = ""; render(); return; }
    var items = [];
    (ven.lista || []).forEach(function (g) { var c = ven.sel[g.k] || 0; if (c && precioCompra(g.name) !== null) items.push({ name: g.k || g.name, qty: c }); });
    if (!items.length) return;
    modal = { tipo: "cargando" }; render();
    llamarVenta({ accion: "crear", link: String(ven.link || "").trim(), items: items }).then(function (j) {
      modal = { tipo: "ventaCodigo", code: j.code, total: j.total, count: j.count, vence: j.vence, bot: j.botTradelink, estado: "esperando", motivo: "" }; render();
      vigilarVenta(j.code);
    }).catch(function (e) {
      modal = { tipo: "error", msg: e.message === "NO_SESSION" ? "Tu sesión venció. Vuelve a entrar." : e.message, wsp: e.codigo === "NO_DISPONIBLE" }; render();
    });
  }
  // Mientras la ventana del código está abierta, revisa cada 8 s si el bot ya recibió el trade y pagó.
  var vigiaVenta = null;
  function vigilarVenta(code) {
    clearInterval(vigiaVenta);
    vigiaVenta = setInterval(function () {
      if (!modal || modal.code !== code || (modal.tipo !== "ventaCodigo")) { clearInterval(vigiaVenta); return; }
      llamarVenta({ accion: "mias" }).then(function (j) {
        var v = (j.ventas || []).filter(function (x) { return x.code === code; })[0];
        if (!v || !modal || modal.code !== code) return;
        if (v.estado === "pagada") { clearInterval(vigiaVenta); modal = { tipo: "ventaOk", code: code, total: v.total, count: v.count }; ven.sel = {}; render(); cargarPerfil(); cargarMovs(); return; }
        if (v.estado !== modal.estado || v.motivo !== modal.motivo) { modal.estado = v.estado; modal.motivo = v.motivo; render(); }
        if (["cancelada", "vencida", "fallida", "retenida"].indexOf(v.estado) >= 0) clearInterval(vigiaVenta);
      }).catch(function () { /* se reintenta */ });
    }, 8000);
  }
  function ventaModalHtml(m) {
    var hora = ""; try { hora = new Date(m.vence).toLocaleTimeString("es-PE", { hour: "2-digit", minute: "2-digit" }); } catch (e) { /* nada */ }
    var fin = ["cancelada", "vencida", "fallida", "retenida"].indexOf(m.estado) >= 0;
    var h = '<h3>' + (fin ? 'Venta ' + esc(m.estado) : m.estado === "aceptando" ? 'Recibiendo tus skins… ⏳' : '¡Listo! Ahora envía tus skins') + '</h3>' +
      (fin ? '<p class="hint">' + esc(m.motivo || "Esta venta ya no está activa.") + ' Si quieres, vuelve a elegir tus items y crea una venta nueva.</p>' :
      '<p class="hint">Guardamos tus precios. Envía la oferta de intercambio al bot <b>con este código en el mensaje</b>:</p>' +
      '<div class="vcode"><small>Tu código de venta</small><strong>' + esc(m.code) + '</strong><button class="btn btn-ghost btn-sm" type="button" data-a="venCopiar">' + (m.copiado ? '✔ Copiado' : '📋 Copiar código') + '</button></div>' +
      '<ol class="vpasos"><li>Toca <b>"Abrir intercambio con el bot"</b>.</li><li>Agrega <b>solo</b> ' + (m.count === 1 ? 'el item' : 'los ' + m.count + ' items') + ' de esta venta.</li><li>Pega el código <b>' + esc(m.code) + '</b> en el mensaje y envía la oferta.</li><li>Confirma en tu app de Steam. El saldo se suma solo en cuanto el bot la acepta.</li></ol>' +
      (m.motivo && m.estado === "esperando" ? '<p class="hint" style="color:var(--danger)" role="alert">' + esc(m.motivo) + '</p>' : '') +
      '<div class="vres"><span>' + m.count + (m.count === 1 ? ' item' : ' items') + '</span><b>Recibirás ' + fmtPrecio(m.total) + '</b></div>' +
      (hora ? '<p class="vtime">⏱ Los precios se mantienen hasta las ' + esc(hora) + '</p>' : ''));
    var btns = (fin ? '' : (m.bot ? '<a class="btn btn-fuchsia" href="' + esc(m.bot) + '" target="_blank" rel="noopener">🔁 Abrir intercambio con el bot</a>' : '') +
      (m.estado === "esperando" ? '<button class="btn btn-ghost btn-sm" type="button" data-a="venCancelar">Cancelar venta</button>' : '')) +
      '<button class="btn btn-ghost btn-sm" type="button" data-a="cerrarModal">Cerrar</button>';
    return { h: h, btns: btns };
  }
  function ventaEvento(el) {
    if (el.id === "ofe-min" || el.id === "ofe-max") {
      ofe[el.id === "ofe-min" ? "min" : "max"] = el.value;
      var t = document.getElementById("ofrTabla"), it0 = itemPorId(idItemHash());
      if (t && it0) { t.innerHTML = ofertasTablaHtml(it0); hidratarImgs(); }
      return true;
    }
    if (el.id === "ven-link") { ven.link = el.value; return true; }
    if (el.id === "imp-link") { impEstado().link = el.value; return true; }
    if (el.id.indexOf("imp-rep-") === 0) {
      var Ir = impEstado(); Ir.selR = Ir.selR || {}; Ir.selR[el.id.slice(8)] = el.checked;
      var lr = el.closest && el.closest(".improw"); if (lr) lr.classList.toggle("off", !el.checked);
      var br = document.getElementById("imp-subir"); if (br) { br.textContent = impTextoSubir(Ir); br.disabled = !!Ir.subiendo || !impCuenta(Ir); }
      return true;
    }
    if (el.id.indexOf("imp-sel-") === 0) {
      var Is = impEstado(); Is.sel = Is.sel || {}; Is.sel[el.id.slice(8)] = el.checked;
      var lab = el.closest && el.closest(".impcard"); if (lab) lab.classList.toggle("off", !el.checked);
      var bt = document.getElementById("imp-subir"); if (bt) { bt.textContent = impTextoSubir(Is); bt.disabled = !!Is.subiendo || !impCuenta(Is); }
      return true;
    }
    if (el.id === "ven-q") { if (ven.q !== el.value) { ven.q = el.value; venPintar(); } return true; }
    var VF = { "vf-min": "min", "vf-max": "max", "vf-orden": "orden" };
    if (VF[el.id]) { if (ven.f[VF[el.id]] !== el.value) { ven.f[VF[el.id]] = el.value; venPintar(); } return true; }
    if (el.id && el.id.indexOf("vs-") === 0) { var VS = admin.vs = admin.vs || {}; VS.form = VS.form || {}; VS.form[el.id.slice(3)] = el.type === "checkbox" ? el.checked : el.value; return true; }
    if (el.id === "cp-nombre" || el.id === "cp-precio" || el.id === "cp-bulk") {
      admin.cp = admin.cp || {}; admin.cp[el.id.slice(3)] = el.value; return true;
    }
    return false;
  }
  /* --- Admin: pestaña Vender skins (piloto, configuración y ventas) --- */
  function cargarVskins() {
    var V = admin.vs = admin.vs || {};
    if (V.cargando) return; V.cargando = true;
    llamarVenta({ accion: "admin" }).then(function (j) { V.cfg = j.config; V.lista = j.ventas || []; V.form = V.form || { activo: !!j.config.activo, permitidos: (j.config.permitidos || []).join("\n"), topeVenta: String(j.config.topeVenta), topeDia: String(j.config.topeDia), minutos: String(j.config.minutos), botTradelink: j.config.botTradelink || "" }; V.err = ""; })
      .catch(function (e) { V.err = e.message; }).then(function () { V.cargando = false; V.listo = true; render(); });
  }
  function tabVskins() {
    var V = admin.vs = admin.vs || {};
    if (!V.listo && !V.cargando) cargarVskins();
    if (!V.listo) return '<p class="hint">Cargando ventas…</p>';
    var F = V.form || {}, EST = { esperando: "⏳ Esperando trade", aceptando: "📥 Recibiendo", pagada: "✅ Pagada", cancelada: "🚫 Cancelada", vencida: "⌛ Vencida", fallida: "✖ Fallida", retenida: "⏸ Retenida" };
    return '<div class="grp"><h3>Venta automática (piloto)</h3>' +
      '<p class="hint">El cliente elige sus skins, la web le da un código y el bot de Steam recibe el trade y le paga en saldo al instante. Los precios salen del motor del bot LIS (cada hora) y de tu lista de <b>📥 Compras</b>, que manda sobre la automática.</p>' +
      '<label class="chk"><input type="checkbox" id="vs-activo"' + (F.activo ? ' checked' : '') + '><span>Abierto para <b>todos</b> los clientes (si está apagado: solo tú y los de la lista de abajo)</span></label>' +
      '<div class="field"><label for="vs-permitidos">Clientes del piloto (correo de su cuenta, uno por línea)</label><textarea id="vs-permitidos" rows="3" style="width:100%">' + esc(F.permitidos || "") + '</textarea></div>' +
      '<div class="field"><label for="vs-topeVenta">Tope por venta (S/)</label><input id="vs-topeVenta" inputmode="decimal" value="' + esc(F.topeVenta || "") + '"></div>' +
      '<div class="field"><label for="vs-topeDia">Tope por cliente por día (S/)</label><input id="vs-topeDia" inputmode="decimal" value="' + esc(F.topeDia || "") + '"></div>' +
      '<div class="field"><label for="vs-minutos">Minutos que se mantienen los precios</label><input id="vs-minutos" inputmode="numeric" value="' + esc(F.minutos || "") + '"></div>' +
      '<div class="field"><label for="vs-botTradelink">Trade link del bot</label><input id="vs-botTradelink" type="url" value="' + esc(F.botTradelink || "") + '" placeholder="https://steamcommunity.com/tradeoffer/new/?partner=…&token=…"></div>' +
      '<div class="cav"><button class="btn btn-fuchsia btn-sm" type="button" data-a="vsGuardar">Guardar</button><button class="btn btn-ghost btn-sm" type="button" data-a="vsRecargar">↻ Actualizar</button></div>' +
      (V.err ? '<p class="hint" style="color:var(--danger)" role="alert">' + esc(V.err) + '</p>' : '') + (V.msg ? '<p class="hint" role="status">' + esc(V.msg) + '</p>' : '') + '</div>' +
      '<div class="grp"><h3>Últimas ventas (' + (V.lista || []).length + ')</h3>' + ((V.lista || []).length ? V.lista.map(function (v) {
        return '<div class="uitem"><div><b>' + esc(v.code) + '</b> · ' + esc(EST[v.estado] || v.estado) + ' · <b>' + fmtPrecio(v.total) + '</b> · ' + esc(v.nombre || "") + ' <small>(' + esc(v.tienda === "litlejacob" ? "LJ" : "Rayas") + ')</small><br>' +
          '<small>' + esc(fechaHora(v.creada)) + ' · ' + (v.items || []).map(function (i) { return esc(i.qty + "× " + i.name); }).join(", ") + '</small>' +
          (v.motivo ? '<br><small style="color:var(--danger)">' + esc(v.motivo) + '</small>' : '') + '</div></div>';
      }).join("") : '<p class="hint">Todavía no hay ventas.</p>') + '</div>';
  }
  function accionVskins(a) {
    var V = admin.vs = admin.vs || {};
    if (a === "vsRecargar") { V.listo = false; V.form = null; V.msg = ""; render(); return; }
    var F = V.form || {}, num = function (x) { return parseFloat(String(x || "").replace(",", ".")); };
    var cfg = { activo: !!F.activo, permitidos: String(F.permitidos || "").split(/[\s,]+/).filter(Boolean), topeVenta: num(F.topeVenta), topeDia: num(F.topeDia), minutos: num(F.minutos), botTradelink: String(F.botTradelink || "").trim() };
    V.msg = "Guardando…"; V.err = ""; render();
    llamarVenta({ accion: "guardarConfig", config: cfg }).then(function () { V.msg = "Guardado ✔"; V.listo = false; V.form = null; ven.cfg = null; render(); })
      .catch(function (e) { V.msg = ""; V.err = e.message; render(); });
  }
  /* --- Admin: pestaña Compras (precios a los que compras) --- */
  /* Generador de publicaciones (publicador.js se carga solo al usarlo) */
  function tabPub() {
    return '<div class="card" style="padding:16px;display:grid;gap:12px"><h3 style="margin:0">🖼 Generador de publicaciones</h3>' +
      '<p class="hint" style="margin:0">Sube la foto in-game del item (y si quieres la oficial de Steam), pon el nombre y los precios, y te arma la <b>imagen de venta 1080×1350</b> con el estilo de Rayas más <b>3 textos para WhatsApp</b> listos para copiar. Todo se hace en tu navegador; no se guarda ni se publica nada.</p>' +
      '<div><button type="button" class="btn btn-yellow" data-a="pubAbrir">Abrir generador</button></div>' +
      (admin.pubMsg ? '<p class="hint" style="margin:0;color:var(--danger)">' + esc(admin.pubMsg) + '</p>' : '') + '</div>';
  }
  function abrirPub() {
    if (!admin.puede) return;
    var ir = function () { admin.pubMsg = ""; admin.abierto = false; quitarHash(); render(); window.rayasPublicador.abrir(); };
    if (window.rayasPublicador) return ir();
    var sc = document.createElement("script"); sc.src = "publicador.js?v=12";
    sc.onload = function () { if (window.rayasPublicador) ir(); };
    sc.onerror = function () { admin.pubMsg = "No se pudo cargar el generador. Revisa que publicador.js esté subido al repositorio."; render(); };
    document.head.appendChild(sc);
  }
  function tabCompras() {
    if (!ven.pCargado && !ven.pCargando) cargarPrecios();
    var C = admin.cp = admin.cp || {};
    var lista = ven.precios.slice().sort(function (a, b) { return a.nombre.localeCompare(b.nombre); });
    return '<div class="grp"><h3>Lista de precios de compra</h3>' +
      '<p class="hint">Aquí pones cuánto pagas por cada item. Los items de los clientes que estén en esta lista salen con precio; el resto sale "Consultar". El nombre debe ser igual al de Steam (en inglés), por ejemplo <b>Inscribed Golden Sunscorch Whip</b>.</p>' +
      '<div class="field"><label for="cp-nombre">Nombre del item</label><input id="cp-nombre" maxlength="120" value="' + esc(C.nombre || "") + '"></div>' +
      '<div class="field"><label for="cp-precio">Precio que pagas (S/)</label><input id="cp-precio" inputmode="decimal" value="' + esc(C.precio || "") + '"></div>' +
      '<div class="cav"><button class="btn btn-fuchsia btn-sm" type="button" data-a="cpGuardar">' + (C.edit ? 'Guardar cambios' : 'Agregar a la lista') + '</button>' + (C.edit ? '<button class="btn btn-ghost btn-sm" type="button" data-a="cpCancelar">Cancelar</button>' : '') + '</div>' +
      '<details style="margin-top:12px"><summary>Pegar varios a la vez</summary><p class="hint">Una línea por item: <b>Nombre = precio</b></p>' +
      '<textarea id="cp-bulk" rows="6" style="width:100%">' + esc(C.bulk || "") + '</textarea>' +
      '<button class="btn btn-ghost btn-sm" type="button" data-a="cpBulk">Guardar lista pegada</button></details>' +
      (C.msg ? '<p class="hint" role="status">' + esc(C.msg) + '</p>' : '') + '</div>' +
      '<div class="grp"><h3>' + lista.length + ' en la lista</h3>' + (lista.length ? lista.map(function (r) {
        return '<div class="uitem"><div><b>' + esc(r.nombre) + '</b> — ' + fmtPrecio(r.precio) + '</div><div class="cav">' +
          '<button class="btn btn-ghost btn-sm" type="button" data-a="cpEditar" data-id="' + esc(r.id) + '">Editar</button>' +
          (C.del === r.id ? '<button class="btn btn-fuchsia btn-sm" type="button" data-a="cpBorrarSi" data-id="' + esc(r.id) + '">¿Seguro? Borrar</button>' : '<button class="btn btn-ghost btn-sm" type="button" data-a="cpBorrar" data-id="' + esc(r.id) + '">Borrar</button>') + '</div></div>';
      }).join("") : '<p class="hint">Todavía no hay precios.</p>') + '</div>';
  }
  function guardarPrecio(nombre, precio) {
    nombre = String(nombre || "").trim();
    var p = parseFloat(String(precio).replace(",", "."));
    if (!nombre || !isFinite(p) || p <= 0) return Promise.reject(new Error("Revisa el nombre y el precio."));
    var id = slugCompra(nombre);
    return fsPedir("rayas_compra/" + encodeURIComponent(id), { method: "PATCH", body: JSON.stringify({ fields: { nombre: { stringValue: nombre }, precio: { doubleValue: Math.round(p * 100) / 100 } } }) }).then(function (r) {
      if (!r.ok) throw new Error(r.status === 401 || r.status === 403 ? "Tu sesión no tiene permiso. Vuelve a entrar." : "No se pudo guardar (" + r.status + ").");
      var k = -1; ven.precios.forEach(function (x, i) { if (x.id === id) k = i; });
      var o = { id: id, nombre: nombre, precio: Math.round(p * 100) / 100 };
      if (k >= 0) ven.precios[k] = o; else ven.precios.push(o);
    });
  }
  function accionCompras(a, t) {
    var C = admin.cp = admin.cp || {};
    if (a === "cpGuardar") {
      guardarPrecio(C.nombre, C.precio).then(function () { admin.cp = { msg: "Guardado ✔" }; render(); }).catch(function (e) { C.msg = e.message; render(); });
    } else if (a === "cpBulk") {
      var lineas = String(C.bulk || "").split(/\n+/).map(function (s) { var m = /^(.+?)\s*[=;\t]\s*([\d.,]+)\s*$/.exec(s.trim()); return m ? [m[1], m[2]] : null; }).filter(Boolean);
      if (!lineas.length) { C.msg = "No encontré líneas con el formato Nombre = precio."; render(); return; }
      var ok = 0;
      lineas.reduce(function (pr, l) { return pr.then(function () { return guardarPrecio(l[0], l[1]).then(function () { ok++; }, function () { /* sigue */ }); }); }, Promise.resolve())
        .then(function () { admin.cp = { msg: "Se guardaron " + ok + " de " + lineas.length + " líneas." }; render(); });
    } else if (a === "cpEditar") {
      var r = ven.precios.filter(function (x) { return x.id === t.getAttribute("data-id"); })[0];
      if (r) { admin.cp = { nombre: r.nombre, precio: String(r.precio), edit: true }; render(); }
    } else if (a === "cpCancelar") { admin.cp = {}; render(); }
    else if (a === "cpBorrar") { C.del = t.getAttribute("data-id"); render(); }
    else if (a === "cpBorrarSi") {
      var id = t.getAttribute("data-id");
      fsPedir("rayas_compra/" + encodeURIComponent(id), { method: "DELETE" }).then(function (r2) {
        if (!r2.ok) throw new Error("No se pudo borrar (" + r2.status + ").");
        ven.precios = ven.precios.filter(function (x) { return x.id !== id; }); C.del = null; render();
      }).catch(function (e) { C.msg = e.message; render(); });
    }
  }
  /* --- Admin: pestaña Items --- */
  function nuevoItemForm() { return { id: "", nombre: "", img: "", precio: "", stock: "1", tipo: "Wearable", heroe: "", ranura: "", rareza: "", calidad: "", estilos: "0", estOk: "1", descripcion: "", steamUsd: 0, steamAct: "", activo: true, creado: "", link: "", cooldownHasta: "" }; }
  /* Rellena el formulario a partir del link del Mercado de Steam (lo lee la función itemSteam, solo admin). */
  function rellenarDesdeSteam() {
    var F = admin.itemForm; if (!F || admin.steamCargando) return;
    if (!/steamcommunity\.com\/market\/listings\/570\//i.test(F.link || "")) { admin.itemMsg = "Pega un link del Mercado de Steam de Dota 2 (…/market/listings/570/…)."; render(); return; }
    admin.steamCargando = true; admin.itemMsg = ""; admin.steamInfo = ""; render();
    token().then(function (tk) {
      return fetch(PAGOS.urlItemSteam, { method: "POST", headers: { "Content-Type": "application/json", "Authorization": "Bearer " + tk }, body: JSON.stringify({ link: F.link.trim() }) });
    }).then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok || !j.item) throw new Error(j.error || "No se pudo leer el item (" + r.status + ")."); return j.item; }); })
      .then(function (d) {
        if (d.nombre) F.nombre = d.nombre;
        if (d.tipo) F.tipo = ITEM_TIPOS.indexOf(d.tipo) >= 0 ? d.tipo : "Otro";
        if (d.heroe) F.heroe = d.heroe;
        if (d.ranura) F.ranura = d.ranura;
        if (d.rareza && LISTA_RAREZAS.indexOf(d.rareza) >= 0) F.rareza = d.rareza;
        if (d.calidad) F.calidad = d.calidad;
        if (d.estilos > 1) { F.estilos = String(d.estilos); F.estOk = (d.estOk || "1"); } else { F.estilos = "0"; F.estOk = ""; }
        if (d.precioUsd) { F.steamUsd = d.precioUsd; F.steamAct = new Date().toISOString(); }
        admin.steamInfo = d.precioUsd ? "Precio en Steam: US$ " + d.precioUsd.toFixed(2) + " (≈ " + fmtPrecio(d.precioUsd * COM.tc) + "; se mostrará a los clientes). Pon tú el precio en soles." : "Pon tú el precio en soles.";
        if (d.diag) admin.steamInfo += " [Steam no dio héroe/ranura. Datos: " + d.diag + "]";
        if (!d.imgData) return null;
        return fetch(d.imgData).then(function (x) { return x.blob(); }).then(function (b) { return subirImagen(new File([b], "item.png", { type: b.type || "image/png" }), 640); })
          .then(function (ref) { F.img = ref; }).catch(function () { admin.steamInfo += " (La foto no se pudo guardar: súbela a mano.)"; });
      })
      .then(function () { admin.steamCargando = false; render(); hidratarImgs(); })
      .catch(function (e) { admin.steamCargando = false; admin.itemMsg = (e && e.message === "NO_SESSION") ? "Vuelve a iniciar sesión." : ((e && e.message) || "No se pudo leer el item."); render(); });
  }
  /* Estilos (Style 1, Style 2…): los que el item tiene y cuáles están desbloqueados. Los demás salen en rojo como "Bloqueado". */
  function estilosOkLista(it) { return String(it.estOk || "").split(",").map(function (x) { return parseInt(x, 10); }).filter(function (x) { return x > 0; }); }
  function estilosHtml(it) {
    var n = Math.max(0, Math.min(8, Math.floor(Number(it.estilos) || 0)));
    if (n < 1) return "";
    var ok = estilosOkLista(it), h = '<div class="estilos"><b>Estilos:</b>';
    for (var k = 1; k <= n; k++) h += ok.indexOf(k) >= 0 ? '<span class="est">Estilo ' + k + '</span>' : '<span class="est lock">Estilo ' + k + ' (Bloqueado)</span>';
    return h + '</div>';
  }
  function irAlForm() { var b = document.querySelector(".itm-box"); if (b) b.scrollTop = 0; }
  function gemasFormHtml(F) {
    var l = gemasDe(F);
    return '<div class="field gform"><label>💎 Gemas del item (cada versión con distinta gema lleva su propio precio)</label>' +
      '<datalist id="dl-gtipo">' + GEMA_TIPOS.map(function (t) { return '<option value="' + esc(t) + '">'; }).join("") + '</datalist>' +
      (l.length ? l.map(function (g, i) {
        var gf = gemaFotoDe(g), sub = admin.subiendo === "gema" + i;
        return '<div class="grow-f"><label class="gfoto' + (gf ? ' con' : '') + '" for="it-gfile-' + i + '" title="' + (gf ? 'Cambiar la foto de esta gema (se cambia en todos los items con esta gema)' : 'Subir foto de la gema: se guarda y sale sola en todos los items con esta gema') + '">' +
          (sub ? '<span>…</span>' : gf ? imgTag(gf, g.v || g.t || "Gema") : '<span>📷</span>') + '</label><input id="it-gfile-' + i + '" class="gemfile" data-i="' + i + '" type="file" accept="image/*" hidden>' +
          '<input id="it-gt-' + i + '" list="dl-gtipo" maxlength="30" placeholder="Tipo (Unusual Effect Gem)" value="' + esc(g.t) + '"><input id="it-gv-' + i + '" maxlength="60" placeholder="Nombre (Candy Caster)" value="' + esc(g.v) + '">' +
          '<button type="button" class="btn btn-ghost btn-sm" data-a="itGemaDel" data-i="' + i + '" aria-label="Quitar gema">✕</button></div>';
      }).join("") + '<p class="hint">📷 Toca el cuadrito para ponerle foto a la gema. Se sube una sola vez: sale sola en todos los items con esa gema (si solo pones el tipo, la usan todas las gemas de ese tipo que no tengan foto propia).</p>' : '<p class="hint">Sin gemas.</p>') +
      '<div class="cav"><button type="button" class="btn btn-ghost btn-sm" data-a="itGemaMas" data-t="Unusual Effect Gem">+ Efecto Unusual</button><button type="button" class="btn btn-ghost btn-sm" data-a="itGemaMas" data-t="Prismatic Gem">+ Prismatic</button><button type="button" class="btn btn-ghost btn-sm" data-a="itGemaMas" data-t="Ethereal Gem">+ Etérea</button><button type="button" class="btn btn-ghost btn-sm" data-a="itGemaMas" data-t="Kinetic Gem">+ Cinética</button><button type="button" class="btn btn-ghost btn-sm" data-a="itGemaMas" data-t="">+ Otra gema</button>' +
      (F.id ? '<button type="button" class="btn btn-ghost btn-sm" data-a="itVariante">⧉ Crear otra versión (otra gema)</button>' : '') + '</div></div>';
  }
  // Sube la foto de una gema del formulario y la deja como predeterminada (por su nombre y, si su tipo aún no tiene, también por su tipo).
  function gemaSubirFoto(inp) {
    var F = admin.itemForm, i = parseInt(inp.getAttribute("data-i"), 10), fi = inp.files[0]; inp.value = "";
    var g = F && gemasDe(F)[i]; if (!g) return;
    var kn = gemaClave("n:", g.v), kt = gemaClave("t:", g.t);
    if (!kn && !kt) { admin.itemMsg = "Escribe primero el tipo o el nombre de la gema, y luego sube su foto."; render(); return; }
    admin.subiendo = "gema" + i; admin.itemMsg = ""; render();
    subirImagen(fi, 256).then(function (ref) {
      estado.gemaFotos = estado.gemaFotos || {};
      if (kn) estado.gemaFotos[kn] = ref;
      if (kt && (!kn || !estado.gemaFotos[kt])) estado.gemaFotos[kt] = ref;
      admin.subiendo = null; admin.itemMsg = "Foto de la gema guardada: ya sale en todos los items con " + (g.v || g.t) + ".";
      marcarSucio(); publicar(); hidratarImgs();
    }).catch(function (e) { admin.subiendo = null; admin.itemMsg = (e && e.message) || "No se pudo subir la foto."; render(); });
  }
  function gemasAString(l) { return l.map(function (g) { var t = String(g.t || "").trim(), v = String(g.v || "").trim(); return t ? (t + ":" + (v ? " " + v : "")) : v; }).filter(Boolean).join("\n"); }
  /* ---- Items que ya existen: sumar unidades o crear otra versión sin repetir todo ---- */
  function resumenVersion(x) {
    var g = gemasDe(x).map(function (q) { return q.v || q.t; }).filter(Boolean).join(", "), ne = Number(x.estilos) || 0, ok = estilosOkLista(x);
    return (g ? '💎 ' + esc(g) : 'Sin gemas') + (ne ? ' · Estilos ' + (ok.length ? ok.join(",") : "—") + '/' + ne : '');
  }
  function existentesDe(F) {
    var n = sinTildes(String(F.nombre || "").trim());
    if (n.length < 3 || F.id) return [];
    return items.lista.filter(function (x) { return sinTildes(x.nombre) === n; }).sort(function (a, b) { return (a.precio || 0) - (b.precio || 0); });
  }
  function existentesHtml(F) {
    var l = existentesDe(F); if (!l.length) return "";
    return '<div class="grp dupbox"><h3>⚠ Este item ya existe (' + l.length + (l.length === 1 ? ' versión' : ' versiones') + ')</h3>' +
      '<p class="hint">No hace falta repetir todo. Suma una unidad a una versión que ya tienes, o crea una versión nueva y solo cambia lo que cambia (gema, estilos, precio).</p>' +
      l.map(function (x) {
        return '<div class="itrow"><div class="itrow-t"><span><b>' + resumenVersion(x) + '</b><small>' + fmtPrecio(x.precio) + ' · stock ' + x.stock + (x.activo ? '' : ' · OCULTO') + '</small></span></div>' +
          '<div class="itrow-b"><button type="button" class="btn btn-yellow btn-sm" data-a="itMas1" data-id="' + esc(x.id) + '" title="Sumar una unidad a esta versión">+1 unidad</button>' +
          '<button type="button" class="btn btn-ghost btn-sm" data-a="itEditar" data-id="' + esc(x.id) + '">✎</button></div></div>';
      }).join("") +
      '<div class="cav"><button type="button" class="btn btn-fuchsia btn-sm" data-a="itVersion" data-id="' + esc(l[0].id) + '">➕ Agregar versión nueva (otra gema / estilos / precio)</button></div></div>';
  }
  function abrirVersion(base) {
    admin.itemForm = Object.assign({}, base, { id: "", desdeId: "", creado: "", precio: "", stock: "1", descripcion: "", estilos: String(base.estilos || 0), estOk: base.estOk || (base.estilos ? "1" : ""), soloCambios: true, activo: true, cooldownHasta: "", previas: [], pvBase: pvLista(base), pvMisma: false });
    admin.itemMsg = ""; admin.steamInfo = ""; render(); hidratarImgs(); irAlForm();
  }
  function cambiarStock(id, delta) {
    var o = itemPorId(id); if (!o) return;
    var ns = (Number(o.stock) || 0) + delta;
    if (ns < 0) return;
    // Sin unidades: queda agotada y oculta para los clientes. Al volver a tener stock, se muestra otra vez.
    var act = ns === 0 ? false : ((Number(o.stock) || 0) === 0 && o.activo === false ? true : null);
    fsPedir("rayas_items/" + encodeURIComponent(id) + "?updateMask.fieldPaths=stock" + (act !== null ? "&updateMask.fieldPaths=activo" : ""), { method: "PATCH", body: JSON.stringify({ fields: act !== null ? { stock: { integerValue: String(ns) }, activo: { booleanValue: act } } : { stock: { integerValue: String(ns) } } }) }).then(function (r) {
      if (!r.ok) throw new Error("No se pudo cambiar el stock (" + r.status + ").");
      o.stock = ns; if (act !== null) o.activo = act; admin.itemMsg = ""; render(); hidratarImgs();
    }).catch(function (e) { admin.itemMsg = e.message; render(); });
  }
  // Quita UNA unidad de la oferta; si era la última, queda agotada y oculta (no se borra).
  function quitarUnidad(id) {
    var o = itemPorId(id); admin.itemDel = null; if (!o) return;
    if ((Number(o.stock) || 0) > 0) cambiarStock(id, -1);
  }
  function estilosFormHtml(F) {
    return '<div class="field"><label for="it-estilos">Estilos (solo si el item los tiene)</label><select id="it-estilos">' + ["0", "2", "3", "4", "5", "6"].map(function (v) { return '<option value="' + v + '"' + (String(F.estilos || 0) === v ? ' selected' : '') + '>' + (v === "0" ? 'Sin estilos' : v + ' estilos') + '</option>'; }).join("") + '</select></div>' +
      ((Number(F.estilos) || 0) > 0 ? '<div class="field"><label>Estilos que SÍ tiene (los demás saldrán "Bloqueado")</label><div class="estchk">' + (function () { var o = "", ok = estilosOkLista(F); for (var k = 1; k <= Number(F.estilos); k++) o += '<label class="chk"><input type="checkbox" id="it-est-' + k + '"' + (ok.indexOf(k) >= 0 ? ' checked' : '') + '> Estilo ' + k + '</label>'; return o; })() + '</div></div>' : '');
  }
  // Sección "Previsualización en el juego" del formulario del item (hasta 6 fotos, se pueden ordenar y borrar).
  function pvFormHtml(F) {
    var l = pvLista(F), base = pvLista(F.pvBase), sub = admin.subiendo === "previa";
    return '<div class="pvf"><div class="pvf-h">👁 Previsualización en el juego <small>(opcional · hasta ' + PV_MAX + ' fotos)</small></div>' +
      (base.length ? '<label class="pvf-misma"><input type="checkbox" id="it-pvmisma"' + (F.pvMisma ? ' checked' : '') + '> Usar las mismas fotos de previsualización (' + base.length + ')</label>' : '') +
      (l.length ? '<div class="pvf-l">' + l.map(function (r, i) {
        return '<div class="pvf-t">' + imgTag(r, "Foto " + (i + 1)) + '<span class="pvf-n">' + (i + 1) + '</span><div class="pvf-b">' +
          '<button type="button" data-a="pvIzq" data-i="' + i + '" title="Mover a la izquierda" aria-label="Mover a la izquierda"' + (i === 0 ? ' disabled' : '') + '>◀</button>' +
          '<button type="button" data-a="pvDer" data-i="' + i + '" title="Mover a la derecha" aria-label="Mover a la derecha"' + (i === l.length - 1 ? ' disabled' : '') + '>▶</button>' +
          '<button type="button" class="pvf-del" data-a="pvDel" data-i="' + i + '" title="Quitar esta foto" aria-label="Quitar esta foto">✕</button></div></div>';
      }).join("") + '</div>' : '<p class="pvf-vacio">Sin fotos: a los clientes no les sale el ojito.</p>') +
      '<div class="pvf-acc">' + (l.length < PV_MAX ? '<label class="btn btn-ghost btn-sm" for="it-pvfile">' + (sub ? esc(admin.pvSubTxt || "Subiendo…") : '📷 Subir fotos') + '</label><input id="it-pvfile" class="pvfile" type="file" accept="image/*" multiple hidden' + (sub ? ' disabled' : '') + '>' : '<span class="hint">Llegaste al máximo de ' + PV_MAX + ' fotos.</span>') + '</div>' +
      '<p class="hint">Capturas del juego (formato ancho, tipo 16:9). No se recortan: se achican a 1280 px y se guardan livianas. La foto 1 es la que se ve primero.</p></div>';
  }
  // Sube las fotos elegidas una por una (sin pasar del máximo).
  function pvSubir(files) {
    var F = admin.itemForm; if (!F || admin.subiendo === "previa") return;
    var l = pvLista(F), cola = Array.prototype.slice.call(files || []).filter(function (f) { return /^image\//.test(f.type); }).slice(0, PV_MAX - l.length);
    if (!cola.length) { admin.itemMsg = l.length >= PV_MAX ? "Ya tiene " + PV_MAX + " fotos de previsualización." : "Elige fotos (JPG, PNG o WEBP)."; render(); hidratarImgs(); return; }
    F.previas = l; F.pvMisma = false; admin.subiendo = "previa"; admin.itemMsg = "";
    var hecho = 0;
    function sig() {
      if (admin.itemForm !== F) { admin.subiendo = null; return; }
      if (hecho >= cola.length) { admin.subiendo = null; admin.pvSubTxt = ""; render(); hidratarImgs(); return; }
      admin.pvSubTxt = "Subiendo " + (hecho + 1) + " de " + cola.length + "…"; render(); hidratarImgs();
      return window.previa.comprimir(cola[hecho]).then(guardarDataImg).then(function (ref) { F.previas.push(ref); hecho++; return sig(); });
    }
    Promise.resolve().then(sig).catch(function (e) { admin.subiendo = null; admin.pvSubTxt = ""; admin.itemMsg = (e && e.message) || "No se pudo subir la foto."; render(); hidratarImgs(); });
  }
  function pvMover(i, d) {
    var F = admin.itemForm; if (!F) return; var l = pvLista(F), j = i + d;
    if (d && (j < 0 || j >= l.length)) return;
    if (d) { var x = l[i]; l[i] = l[j]; l[j] = x; } else l.splice(i, 1);
    F.previas = l; F.pvMisma = false; render(); hidratarImgs();
  }
  function itemFormHtml() {
    var F = admin.itemForm;
    var form = '';
    if (F && F.soloCambios) form = '<div class="grp" id="itForm"><h3>Nueva versión de «' + esc(F.nombre) + '»</h3>' +
      '<div class="itrow-t">' + (F.img ? imgTag(F.img, "", ' width="56" height="56"') : '') + '<span><b>' + esc(F.nombre) + '</b><small>' + esc([F.tipo, F.heroe, F.ranura, F.rareza].filter(Boolean).join(" · ")) + '</small></span></div>' +
      '<p class="hint">Lo demás se copia del item. Solo pon lo que cambia en esta versión.</p>' +
      '<div class="field"><label for="it-precio">Precio en soles (S/)</label><input id="it-precio" inputmode="decimal" value="' + esc(F.precio) + '"></div>' +
      '<div class="field"><label for="it-stock">Stock (cuántos tienes)</label><input id="it-stock" inputmode="numeric" value="' + esc(F.stock) + '"></div>' +
      gemasFormHtml(F) + pvFormHtml(F) + estilosFormHtml(F) + cdCampoHtml("it-", F) +
      '<label class="chk"><input type="checkbox" id="it-activo"' + (F.activo ? ' checked' : '') + '> Visible para los clientes</label>' +
      (admin.itemMsg ? '<p class="hint" style="color:var(--danger)">' + esc(admin.itemMsg) + '</p>' : '') +
      '<div class="cav"><button type="button" class="btn btn-yellow btn-sm" data-a="itGuardar">' + (admin.itemGuardando ? 'Guardando…' : '💾 Guardar versión') + '</button><button type="button" class="btn btn-ghost btn-sm" data-a="itCompleto">Cambiar más datos</button><button type="button" class="btn btn-ghost btn-sm" data-a="itCerrarForm">Cancelar</button></div></div>';
    else if (F) form = '<div class="grp" id="itForm"><h3>' + (F.desdeId ? 'Editar esta unidad' : F.id ? 'Editar item' : 'Nuevo item') + '</h3>' +
      '<div class="field"><label for="it-link">Link del Mercado de Steam</label><input id="it-link" inputmode="url" placeholder="https://steamcommunity.com/market/listings/570/…" value="' + esc(F.link || "") + '"></div>' +
      '<div class="cav"><button type="button" class="btn btn-yellow btn-sm" data-a="itSteam">' + (admin.steamCargando ? 'Leyendo Steam…' : '⚡ Rellenar desde Steam') + '</button></div>' +
      (admin.steamInfo ? '<p class="hint">' + esc(admin.steamInfo) + '</p>' : '') +
      (F.img ? '<div class="yapeqr"><img data-fs="' + esc(F.img.slice(3)) + '" alt="" width="140" height="140" style="width:140px;height:auto"></div>' : '') +
      '<div class="cav"><label class="btn btn-ghost btn-sm" for="it-file">' + (admin.subiendo === "item" ? 'Subiendo…' : (F.img ? 'Cambiar foto' : 'Subir foto')) + '</label><input id="it-file" class="itfile" type="file" accept="image/*" hidden>' +
      (F.img ? '<button type="button" class="btn btn-ghost btn-sm" data-a="itQuitarFoto">Quitar foto</button>' : '') + '</div>' +
      '<div class="field"><label for="it-nombre">Nombre</label><input id="it-nombre" maxlength="90" value="' + esc(F.nombre) + '"></div>' + existentesHtml(F) +
      '<div class="field"><label for="it-precio">Precio en soles (S/)</label><input id="it-precio" inputmode="decimal" value="' + esc(F.precio) + '"></div>' +
      '<div class="field"><label for="it-stock">Stock (cuántos tienes)</label><input id="it-stock" inputmode="numeric" value="' + esc(F.stock) + '"></div>' +
      '<div class="field"><label for="it-tipo">Tipo</label><select id="it-tipo">' + opciones(ITEM_TIPOS, F.tipo, "—") + '</select></div>' +
      '<div class="field"><label for="it-heroe">Héroe</label><input id="it-heroe" list="dl-heroe" maxlength="40" value="' + esc(F.heroe) + '"><datalist id="dl-heroe">' + distintos("heroe", HEROES_DOTA).map(function (v) { return '<option value="' + esc(v) + '">'; }).join("") + '</datalist></div>' +
      '<div class="field"><label for="it-ranura">Ranura (Weapon, Head, Back…)</label><input id="it-ranura" list="dl-ranura" maxlength="40" value="' + esc(F.ranura) + '"><datalist id="dl-ranura">' + distintos("ranura", SLOTS_DOTA).map(function (v) { return '<option value="' + esc(v) + '">'; }).join("") + '</datalist></div>' +
      '<div class="field"><label for="it-rareza">Rareza</label><select id="it-rareza">' + opciones(LISTA_RAREZAS.filter(Boolean), F.rareza, "—") + '</select></div>' +
      '<div class="field"><label for="it-calidad">Calidad</label><input id="it-calidad" list="dl-calidad" maxlength="30" value="' + esc(F.calidad) + '"><datalist id="dl-calidad">' + distintos("calidad", ITEM_CALIDADES).map(function (v) { return '<option value="' + esc(v) + '">'; }).join("") + '</datalist></div>' +
      gemasFormHtml(F) + pvFormHtml(F) +
      estilosFormHtml(F) + cdCampoHtml("it-", F) +
      '<label class="chk"><input type="checkbox" id="it-activo"' + (F.activo ? ' checked' : '') + '> Visible para los clientes</label>' +
      (admin.itemMsg ? '<p class="hint" style="color:var(--danger)">' + esc(admin.itemMsg) + '</p>' : '') +
      '<div class="cav"><button type="button" class="btn btn-yellow btn-sm" data-a="itGuardar">' + (admin.itemGuardando ? 'Guardando…' : '💾 Guardar item') + '</button><button type="button" class="btn btn-ghost btn-sm" data-a="itCerrarForm">Cancelar</button></div></div>';
    return form;
  }
  function tabItems() {
    if (!items.cargado && !items.cargando) cargarItems();
    var form = '';
    var lista = items.lista.slice().sort(function (a, b) { return String(b.creado).localeCompare(String(a.creado)); });
    return '<div class="grp"><h3>Items en venta (' + items.lista.length + ')</h3>' +
      '<button type="button" class="btn btn-yellow btn-sm" data-a="itNuevo">+ Agregar item</button>' +
      '<p class="hint">Los cambios se guardan al instante (no hace falta "Guardar y publicar"). Cuando vendas uno por WhatsApp, baja su stock aquí.</p></div>' + form +
      '<div class="grp">' + (items.err ? '<p class="hint" style="color:var(--danger)">' + esc(items.err) + '</p>' : '') + (!items.cargado ? '<p class="hint">Cargando…</p>' : lista.map(function (it) {
        return '<div class="itrow' + (it.stock > 0 ? '' : ' agot') + '"><a class="itrow-t" href="#item/' + encodeURIComponent(it.id) + '" target="_blank" rel="noopener" title="Ver la página del item ↗">' + (it.img ? imgTag(it.img, "", ' width="44" height="44"') : '<span class="sinfoto">—</span>') + '<span><b>' + esc(it.nombre) + '</b><small>' + fmtPrecio(it.precio) + (it.stock > 0 ? ' · stock ' + it.stock + (it.activo ? '' : ' · OCULTO') : ' · 💰 VENDIDO') + '</small></span></a>' +
          '<div class="itrow-b">' + (it.stock > 0 ? '<button type="button" class="btn btn-ghost btn-sm" data-a="itVendi" data-id="' + esc(it.id) + '" title="Vendí 1 fuera de la página: baja 1 de stock">💰</button>' : '') + '<button type="button" class="btn btn-ghost btn-sm" data-a="itEditar" data-id="' + esc(it.id) + '">✎</button>' +
          (admin.itemDel === it.id ? '<button type="button" class="btn btn-ghost btn-sm" style="color:var(--danger)" data-a="itBorrarSi" data-id="' + esc(it.id) + '">¿Borrar? Sí</button>' : '<button type="button" class="btn btn-ghost btn-sm" data-a="itBorrar" data-id="' + esc(it.id) + '">🗑</button>') + '</div></div>';
      }).join("")) + '</div>';
  }
  function guardarItem() {
    var F = admin.itemForm; if (!F || admin.itemGuardando) return;
    var precio = parseFloat(String(F.precio).replace(",", ".")), stock = parseInt(F.stock, 10);
    if (!F.nombre.trim()) { admin.itemMsg = "Escribe el nombre del item."; render(); return; }
    if (!isFinite(precio) || precio <= 0) { admin.itemMsg = "Pon un precio mayor a 0."; render(); return; }
    if (!isFinite(stock) || stock < 0) stock = 1;
    var it = { id: F.id || ("it-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 5)), nombre: F.nombre.trim(), img: F.img, precio: Math.round(precio * 100) / 100, stock: stock,
      tipo: F.tipo, heroe: F.heroe.trim(), ranura: F.ranura.trim(), rareza: F.rareza, calidad: F.calidad.trim(), estilos: Number(F.estilos) || 0, estOk: Number(F.estilos) > 0 ? estilosOkLista(F).join(",") : "", descripcion: gemasAString(gemasDe(F).filter(function (g) { return g.v || g.t; })).slice(0, 600), steamUsd: Number(F.steamUsd) || 0, steamAct: F.steamAct || "", activo: F.activo, creado: F.creado || new Date().toISOString(),
      cooldownHasta: enCooldown(F) ? new Date(cdMs(F)).toISOString() : "", previas: pvLista(F) };
    admin.itemGuardando = true; admin.itemMsg = ""; render();
    fsPedir("rayas_items/" + encodeURIComponent(it.id), { method: "PATCH", body: JSON.stringify(itemAFields(it)) }).then(function (r) {
      if (!r.ok) throw new Error(r.status === 401 || r.status === 403 ? "Tu sesión no tiene permiso. Vuelve a entrar." : "No se pudo guardar (" + r.status + ").");
      var k = items.lista.map(function (x) { return x.id; }).indexOf(it.id);
      if (k >= 0) items.lista[k] = it; else { items.lista.unshift(it); avisoNuevoItem = chipsActivos().length > 0; }
      var o = F.desdeId ? itemPorId(F.desdeId) : null;
      if (!o) { admin.itemForm = null; admin.itemGuardando = false; render(); return; }
      // La unidad editada pasó a ser su propio item: se le resta 1 al grupo de donde salió.
      var ns = Math.max(0, (Number(o.stock) || 0) - 1);
      return fsPedir("rayas_items/" + encodeURIComponent(o.id) + "?updateMask.fieldPaths=stock", { method: "PATCH", body: JSON.stringify({ fields: { stock: { integerValue: String(ns) } } }) }).then(function (r2) {
        if (!r2.ok) throw new Error("La unidad se guardó, pero no pude bajar el stock del grupo (" + r2.status + "). Corrígelo a mano.");
        o.stock = ns; admin.itemForm = null; admin.itemGuardando = false; render();
      });
    }).catch(function (e) { admin.itemGuardando = false; admin.itemMsg = e.message || "No se pudo guardar."; render(); });
  }

  /* Admin: trae de Steam el precio (US$) de los items visibles y lo guarda para mostrarlo en soles bajo el precio. */
  function steamRefrescar() {
    var S = admin.st || (admin.st = {}); if (S.corriendo) return;
    var hace = Date.now() - 6 * 3600 * 1000;
    var cola = items.lista.filter(function (it) { return it.activo && (!it.steamAct || Date.parse(it.steamAct) < hace || !(it.steamUsd > 0)); });
    if (!cola.length) { S.msg = "Los precios de Steam están al día."; render(); return; }
    S.corriendo = true; S.msg = "0 de " + cola.length + "…"; render();
    var base = "projects/" + FB.projectId + "/databases/(default)/documents/", url = BASE.replace(/documents\/$/, "documents:commit"), hechos = 0, ok = 0;
    function fin(m) { S.corriendo = false; S.msg = m; render(); }
    function lote(i) {
      if (i >= cola.length) return fin("✔ Listo: " + ok + " precios actualizados.");
      var parte = cola.slice(i, i + 6), ahora = new Date().toISOString();
      return token().then(function (tk) {
        return fetch(PAGOS.urlPreciosSteam, { method: "POST", headers: { "Content-Type": "application/json", "Authorization": "Bearer " + tk }, body: JSON.stringify({ nombres: parte.map(function (x) { return x.nombre; }) }) })
          .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) throw new Error(j.error || "Error " + r.status); return j; }); })
          .then(function (j) {
            var w = [];
            parte.forEach(function (it) {
              var u = j.precios && j.precios[it.nombre];
              if (u > 0) { it.steamUsd = u; it.steamAct = ahora; ok++; w.push({ update: { name: base + "rayas_items/" + it.id, fields: { steamUsd: { doubleValue: u }, steamAct: { timestampValue: ahora } } }, updateMask: { fieldPaths: ["steamUsd", "steamAct"] }, currentDocument: { exists: true } }); }
            });
            hechos = i + parte.length;
            var g = w.length ? fetch(url, { method: "POST", headers: { "Content-Type": "application/json", "Authorization": "Bearer " + tk }, body: JSON.stringify({ writes: w }) }) : Promise.resolve({ ok: true });
            return g.then(function (rr) {
              if (!rr.ok) throw new Error("No se pudo guardar (" + rr.status + ").");
              S.msg = hechos + " de " + cola.length + "…"; render();
              if (j.limite) return fin("Steam pidió esperar. Se actualizaron " + ok + " de " + cola.length + "; vuelve a pulsar en unos minutos para seguir.");
              return lote(i + 6);
            });
          });
      }).catch(function (e) { fin((e && e.message === "NO_SESSION" ? "Vuelve a iniciar sesión." : (e && e.message) || "No se pudo actualizar.") + (ok ? " (" + ok + " ya guardados)" : "")); });
    }
    lote(0);
  }
  /* ---- Admin: importar a Comprar los items de un inventario de Steam (por trade link) ---- */
  var IMP_RAREZAS = ["ARCANO", "INMORTAL", "MÍTICO", "LEGENDARIO"];
  function impEstado() { return admin.imp || (admin.imp = { abierto: false, link: "", cargando: false, subiendo: false, err: "", msg: "", lista: null, yaEstaban: 0, total: 0 }); }
  function importarHtml() {
    var I = impEstado();
    if (!I.abierto) return '<div class="itadm frame"><div class="in"><b>Importar desde Steam</b><button type="button" class="btn btn-ghost btn-sm" data-a="impAbrir">⬇ Importar items de mi inventario</button><span class="hint">Sube de una vez tus items intercambiables Arcano, Inmortal, Mítico y Legendario.</span></div></div>';
    var cuenta2 = {}, conGemas = 0;
    (I.lista || []).forEach(function (g) { cuenta2[g.rareza] = (cuenta2[g.rareza] || 0) + 1; if (g.sig) conGemas++; });
    var resumen = I.lista ? IMP_RAREZAS.map(function (r) { return (cuenta2[r] || 0) + " " + r.toLowerCase(); }).join(" · ") : "";
    var notas = [];
    if (I.lista && I.yaEstaban) notas.push(I.yaEstaban + ' ya están en el catálogo con el mismo stock y <b>no se tocan</b>');
    if (I.lista && (I.repo || []).length) notas.push((I.repo || []).length + ' ya están y solo cambia su <b>stock</b> (el precio y la descripción no se modifican)');
    return '<div class="itadm frame"><div class="in" style="display:block"><b>Importar desde Steam</b>' +
      '<div class="vrow" style="margin:10px 0"><input id="imp-link" type="url" inputmode="url" placeholder="Trade link: https://steamcommunity.com/tradeoffer/new/?partner=…&token=…" value="' + esc(I.link) + '" autocomplete="off">' +
      '<button type="button" class="btn btn-yellow btn-sm" data-a="impTraer"' + (I.cargando || I.subiendo ? ' disabled' : '') + '>' + (I.cargando ? 'Leyendo…' : 'Traer items') + '</button>' +
      '<button type="button" class="btn btn-ghost btn-sm" data-a="impCerrar">Cerrar</button></div>' +
      (I.err ? '<p class="hint" style="color:var(--danger)" role="alert">' + esc(I.err) + '</p>' : '') +
      (I.lista ? '<p class="hint"><b>' + I.lista.length + '</b> items nuevos para subir (' + esc(resumen) + ')' + (conGemas ? ', <b>' + conGemas + '</b> con gemas' : '') + '.' + (notas.length ? '<br>' + notas.join('.<br>') + '.' : '') + '<br>Se suben <b>ocultos y sin precio</b>: pon el precio con ✎ y actívalos para que los vean los clientes.</p>' +
        ((I.diag || []).length ? '<p class="hint" style="color:var(--danger)">No pude leer las gemas de: ' + I.diag.map(function (d) { return esc(d.name) + ' (' + esc(d.lineas.join(' / ')) + ')'; }).join('; ') + '. Mándale esta pantalla a Claude para ajustarlo.</p>' : '') +
        ((I.lista.length || (I.repo || []).length) ? (I.lista.length ? '<p class="hint"><b>Items nuevos</b></p>' + impPrevisualHtml(I) : '') + impRepoHtml(I) + '<div class="impbar"><button type="button" class="btn btn-ghost btn-sm" data-a="impTodos">Marcar todos</button><button type="button" class="btn btn-ghost btn-sm" data-a="impNinguno">Quitar todos</button>' +
          '<button type="button" class="btn btn-yellow btn-sm" id="imp-subir" data-a="impSubir"' + (I.subiendo || !impCuenta(I) ? ' disabled' : '') + '>' + impTextoSubir(I) + '</button></div>' : '') : '') +
      (I.msg ? '<p class="hint" role="status">' + esc(I.msg) + '</p>' : '') + '</div></div>';
  }
  function impCuenta(I) { var n = 0; (I.lista || []).forEach(function (g, k) { if (I.sel && I.sel[k]) n++; }); (I.repo || []).forEach(function (r, k) { if (I.selR && I.selR[k]) n++; }); return n; }
  function impTextoSubir(I) {
    if (I.subiendo) return 'Subiendo…';
    var n = 0, r = 0; (I.lista || []).forEach(function (g, k) { if (I.sel && I.sel[k]) n++; }); (I.repo || []).forEach(function (x, k) { if (I.selR && I.selR[k]) r++; });
    return 'Subir ' + n + ' de ' + (I.lista || []).length + ' nuevos' + ((I.repo || []).length ? ' · reponer ' + r + ' de ' + I.repo.length : '');
  }
  /* Items que ya están en el catálogo: se les actualiza solo el stock. */
  function impRepoHtml(I) {
    var R = I.repo || []; if (!R.length) return '';
    return '<p class="hint"><b>Reponer stock</b> (items que ya tienes en el catálogo)</p><div class="imprepo">' + R.map(function (r, k) {
      var on = !!(I.selR && I.selR[k]), col = colorRareza(r.it.rareza);
      return '<label class="improw' + (on ? '' : ' off') + '"><input type="checkbox" id="imp-rep-' + k + '"' + (on ? ' checked' : '') + '>' +
        '<span class="improw-t">' + (r.it.img ? imgTag(r.it.img, "", ' width="40" height="40" loading="lazy"') : '') + '<span><b style="color:' + col + '">' + esc(r.it.nombre) + '</b>' + (r.it.descripcion ? '<small>💎 ' + lineasDesc(r.it).length + ' gemas/detalles</small>' : '') + '</span></span>' +
        '<span class="improw-s">stock ' + r.de + ' → <b>' + r.a + '</b>' + (r.a < r.de ? ' <small>(baja)</small>' : '') + '</span></label>';
    }).join('') + '</div>';
  }
  /* Vista previa: cada item con su foto, rareza, gemas y una casilla para elegir si se sube. */
  function impPrevisualHtml(I) {
    return '<div class="impgrid">' + I.lista.map(function (g, k) {
      var col = colorRareza(g.rareza), on = !!(I.sel && I.sel[k]), gem = g.gemas || [];
      return '<label class="impcard' + (on ? '' : ' off') + '" style="--rar:' + col + '"><input type="checkbox" id="imp-sel-' + k + '"' + (on ? ' checked' : '') + '>' +
        '<div class="ithumb" style="--rar:' + col + '">' + (imgTag(String(g.icon || "").replace(/\/\d+fx\d+f$/, "/256fx256f"), g.name, ' loading="lazy"') || '<span class="sinfoto">Sin foto</span>') + (g.n > 1 ? '<span class="itag">x' + g.n + '</span>' : '') + '</div>' +
        '<b class="impn">' + esc(g.name) + '</b><span class="impm" style="color:' + col + '">' + esc(g.rareza) + (g.heroe ? ' · ' + esc(g.heroe) : '') + '</span>' +
        (gem.length ? '<span class="impg">💎 ' + gem.slice(0, 3).map(esc).join('<br>') + (gem.length > 3 ? '<br>+' + (gem.length - 3) + ' más' : '') + '</span>' : '') +
        '</label>';
    }).join("") + '</div>';
  }
  function impId(g) { return "inv-" + slugCompra(g.name) + (g.sig ? "-" + g.sig : ""); }
  function impTraer() {
    var I = impEstado(), link = String(I.link || "").trim();
    if (!/[?&]partner=\d+/.test(link)) { I.err = "Pega el trade link completo (debe incluir partner= y token=)."; render(); return; }
    I.cargando = true; I.err = ""; I.msg = ""; I.lista = null; I.repo = []; render();
    fetch(INV_URL, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ link: link, detalle: true }) })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { ok: r.ok, j: j }; }); })
      .then(function (x) {
        I.cargando = false;
        if (!x.ok) { I.err = (x.j && x.j.error) || "No se pudo leer el inventario."; render(); return; }
        var porId = {}, porNombre = {};
        items.lista.forEach(function (it) { porId[it.id] = it; if (!porNombre[claveCompra(it.nombre)]) porNombre[claveCompra(it.nombre)] = it; });
        var todos = (x.j.items || []).filter(function (g) { return IMP_RAREZAS.indexOf(g.rareza) >= 0; });
        var nuevos = [], repo = [], ya = 0;
        todos.forEach(function (g) {
          // Mismo item = mismo nombre y mismas gemas. Si ya está, solo se repone su stock; precio, descripción y estado no se tocan.
          var ex = porId[impId(g)] || (!g.sig ? porNombre[claveCompra(g.name)] : null);
          if (!ex) { nuevos.push(g); return; }
          if (Number(ex.stock) === g.n) { ya++; return; }
          repo.push({ it: ex, g: g, de: Number(ex.stock) || 0, a: g.n });
        });
        I.lista = nuevos; I.sel = {}; nuevos.forEach(function (g, k) { I.sel[k] = true; });
        I.repo = repo; I.selR = {}; repo.forEach(function (r, k) { I.selR[k] = r.a > r.de; });   // las bajas de stock vienen sin marcar
        I.yaEstaban = ya; I.total = todos.length; I.diag = x.j.diag || [];
        if (!todos.length) I.msg = "No hay items intercambiables de esas rarezas en este inventario.";
        render();
      }).catch(function () { I.cargando = false; I.err = "No se pudo conectar. Intenta de nuevo."; render(); });
  }
  function impSubir() {
    var I = impEstado(); if (!I.lista || !I.lista.length || I.subiendo) return;
    var elegidos = I.lista.filter(function (g, k) { return I.sel && I.sel[k]; });
    var repos = (I.repo || []).filter(function (r, k) { return I.selR && I.selR[k]; });
    if (!elegidos.length && !repos.length) { I.err = "Marca al menos un item."; render(); return; }
    var base = "projects/" + FB.projectId + "/databases/(default)/documents/", ahora = Date.now(), lote = [], nuevos = [];
    elegidos.forEach(function (g, k) {
      var it = { id: impId(g), nombre: g.name, img: String(g.icon || "").replace(/\/\d+fx\d+f$/, "/256fx256f"), precio: 0, stock: g.n,
        tipo: g.tipo || "Otro", heroe: g.heroe || "", ranura: g.ranura || "", rareza: g.rareza, calidad: g.calidad || "", estilos: 0, estOk: "", descripcion: (g.gemas || []).join("\n"), activo: false,
        creado: new Date(ahora - k).toISOString() };
      nuevos.push(it);
      lote.push({ update: Object.assign({ name: base + "rayas_items/" + it.id }, itemAFields(it)), currentDocument: { exists: false } });
    });
    repos.forEach(function (r) {   // solo el stock: nada más se toca
      lote.push({ update: { name: base + "rayas_items/" + r.it.id, fields: { stock: { integerValue: String(r.a) } } }, updateMask: { fieldPaths: ["stock"] }, currentDocument: { exists: true } });
    });
    I.subiendo = true; I.err = ""; I.msg = ""; render();
    var url = BASE.replace(/documents\/$/, "documents:commit"), hechos = 0;
    function lotes(i) {
      if (i >= lote.length) return Promise.resolve();
      return token().then(function (tk) {
        return fetch(url, { method: "POST", headers: { "Content-Type": "application/json", "Authorization": "Bearer " + tk }, body: JSON.stringify({ writes: lote.slice(i, i + 50) }) });
      }).then(function (r) {
        if (!r.ok) throw new Error(r.status === 401 || r.status === 403 ? "Tu sesión no tiene permiso. Vuelve a entrar." : r.status === 409 ? "Alguno de esos items cambió. Recarga la página e intenta de nuevo." : "No se pudo subir (" + r.status + ").");
        hechos = Math.min(lote.length, i + 50);
        return lotes(i + 50);
      });
    }
    lotes(0).then(function () {
      repos.forEach(function (r) { r.it.stock = r.a; });
      items.lista = nuevos.concat(items.lista);
      I.subiendo = false; I.lista = []; I.sel = {}; I.repo = []; I.selR = {}; I.msg = "✔ " + (nuevos.length ? "Se subieron " + nuevos.length + " items nuevos (ocultos y sin precio: edítalos con ✎ para ponerles precio y activarlos). " : "") + (repos.length ? "Se repuso el stock de " + repos.length + " items. " : "") + "Nada más de lo que ya tenías se modificó.";
      render(); hidratarImgs();
    }).catch(function (e) {
      I.subiendo = false; I.err = (e && e.message || "No se pudo subir.") + (hechos ? " (ya se subieron " + hechos + ")" : ""); render();
    });
  }
  function borrarItem(id) {
    fsPedir("rayas_items/" + encodeURIComponent(id), { method: "DELETE" }).then(function (r) {
      if (!r.ok) throw new Error("No se pudo borrar (" + r.status + ").");
      items.lista = items.lista.filter(function (x) { return x.id !== id; }); admin.itemDel = null; render();
    }).catch(function (e) { admin.itemMsg = e.message; admin.itemDel = null; render(); });
  }

  function buscarPremio(id) {
    for (var k = 0; k < estado.premios.length; k++) if (estado.premios[k].id === id) return k;
    return -1;
  }
  var ESTADOS = ["activa", "proxima", "cerrada", "oculta"];
  var LISTA_RAREZAS = ["", "ARCANO", "INMORTAL", "LEGENDARIO", "MÍTICO", "RARO", "POCO COMÚN", "COMÚN"];

  /* Rifa nueva: sale con los mismos ajustes (precio, tickets y máximo por persona) que la última rifa con tickets configurados, para que su tarjeta se vea igual. */
  function premioBase() {
    var ps = estado.premios || [], u = null;
    for (var k = ps.length - 1; k >= 0; k--) if (ps[k] && num(ps[k].cupos, 0) > 0) { u = ps[k]; break; }
    if (!u) for (k = ps.length - 1; k >= 0; k--) if (ps[k] && ps[k].estado !== "cerrada") { u = ps[k]; break; }
    if (!u && ps.length) u = ps[ps.length - 1];
    return { id: "p" + Date.now().toString(36), nombre: "", rareza: "", img: "", descripcion: "", creditos: u ? num(u.creditos, 10) : 10, estado: "activa", cierre: "", participantes: 0,
      cupos: u ? num(u.cupos, 0) : 0, maxPorUsuario: u ? num(u.maxPorUsuario, 0) : 0, ganador: "" };
  }
  /* ================= Vista pública ================= */
  function tarjeta(p) {
    var img = imgTag(p.img, p.nombre, ' loading="lazy"');
    var est = p.estado === "proxima" ? "proxima" : (p.estado === "cerrada" ? "cerrada" : (p.estado === "oculta" ? "oculta" : "activa"));
    var estTxt = est === "activa" ? "Abierta" : (est === "proxima" ? "Próximamente" : (est === "oculta" ? "Deshabilitada" : "Cerrada"));
    var cupos = num(p.cupos, 0), part = Math.max(num(p.participantes, 0), tomados(p.id)), cred = num(p.creditos, 0);
    var partTxt = cupos > 0 ? (part + " / " + cupos + " tickets") : (part + (part === 1 ? " ticket comprado" : " tickets comprados"));
    var lleno = cupos > 0 && part >= cupos;
    var mio0 = misParts[p.id] || 0, tope0 = num(p.maxPorUsuario, 0), topeOk = tope0 > 0 && mio0 >= tope0;
    var fz = vivo() ? est : fase(p);
    if (fz === "porIniciar") { est = "proxima"; estTxt = "Próximamente"; }
    if (fz === "vencida") estTxt = "Cierre cumplido";
    var prog = cupos > 0 ? part / cupos : 0, restMs = p.cierre ? tiempoDe(p.cierre) - Date.now() : 0;
    var urg = est === "activa" && fz !== "vencida" && restMs > 0 && restMs < 86400000;
    var soon = est === "activa" && fz !== "vencida" && !lleno && (urg || (cupos > 0 && prog >= 0.8));
    var boton;
    if (fz === "vencida") {
      boton = '<button class="btn btn-ghost" type="button" disabled>⏳ Esperando resultado</button>';
    } else if (est === "activa") {
      boton = vivo() ? lnk("btn btn-yellow", "", "btnParticipar")
        : (lleno ? '<button class="btn btn-yellow" type="button" disabled>Tickets llenos</button>'
        : (topeOk ? '<button class="btn btn-ghost" type="button" disabled>✔ Tienes ' + mio0 + (mio0 === 1 ? ' ticket (máximo)' : ' tickets (máximo)') + '</button>'
        : (mio0 ? '<button class="btn btn-yellow" type="button" data-a="participar" data-id="' + esc(p.id) + '">✔ Tienes ' + mio0 + (mio0 === 1 ? ' ticket' : ' tickets') + ' · Comprar más</button>'
        : '<button class="btn btn-yellow" type="button" data-a="participar" data-id="' + esc(p.id) + '">' + esc(estado.textos.btnParticipar) + '</button>')));
    } else if (est === "oculta") {
      boton = '<button class="btn btn-ghost" type="button" disabled>🙈 Oculta para el público</button>';
    } else if (est === "proxima") {
      boton = vivo() ? lnk("btn btn-ghost", "", "btnPronto") : '<button class="btn btn-ghost" type="button" disabled>' + (fz === "porIniciar" ? "Abre pronto" : esc(estado.textos.btnPronto)) + '</button>';
    } else {
      boton = '<div class="pill">' + (p.ganador ? 'Ganador: <b style="color:var(--yellow)">' + esc(p.ganador) + '</b>' : 'Sorteo realizado') + '</div>';
    }
    var V = vivo(), id = esc(p.id);
    if (V) {
      partTxt = '<span' + ed("p:" + p.id + ":participantes", "0") + '>' + part + '</span>' + (cupos > 0 ? ' / ' + cupos + ' tickets' : ' participantes');
      if (est === "cerrada") boton = '<div class="pill">Ganador: <b style="color:var(--yellow)"' + ed("p:" + p.id + ":ganador", "Escribe el ganador") + '>' + esc(p.ganador) + '</b></div>';
    }
    var tools = V ? '<div class="ctools">' +
      '<button type="button" data-a="mover" data-d="-1" data-id="' + id + '" title="Mover a la izquierda" aria-label="Mover a la izquierda">←</button>' +
      '<button type="button" data-a="mover" data-d="1" data-id="' + id + '" title="Mover a la derecha" aria-label="Mover a la derecha">→</button>' +
      '<button type="button" data-a="editarId" data-id="' + id + '" title="Más opciones (fecha, tickets…)" aria-label="Más opciones">⚙</button>' +
      (admin.borrar === p.id ? '<button type="button" class="danger wide" data-a="borrarId" data-id="' + id + '">¿Borrar?</button>'
                             : '<button type="button" class="danger" data-a="pedirBorrar" data-id="' + id + '" title="Borrar" aria-label="Borrar">✕</button>') +
      '</div>' : '';
    var picInner = admin.imgEdit === p.id && V
      ? '<form class="imgform" data-id="' + id + '">' +
        '<label class="btn btn-fuchsia btn-sm upl" for="up-' + id + '">' + (admin.subiendo === p.id ? 'Subiendo…' : 'Subir desde mi PC') + '</label>' +
        '<input id="up-' + id + '" class="upfile" data-id="' + id + '" type="file" accept="image/*" hidden>' +
        '<label for="img-' + id + '">o pega la imagen (Ctrl + V) o un link</label><input id="img-' + id + '" inputmode="url" placeholder="https://…" value="' + esc(esFs(p.img) ? "" : p.img) + '">' +
        '<div class="imgacts"><button class="btn btn-yellow btn-sm" type="submit">Usar link</button><button class="btn btn-ghost btn-sm" type="button" data-a="imgCancel">Cerrar</button></div>' +
        (admin.imgErr ? '<p class="imgerr">' + esc(admin.imgErr) + '</p>' : '') + '</form>'
      : (V ? '<button type="button" class="imgbtn" data-a="imgEdit" data-id="' + id + '">Cambiar imagen</button>' : '');
    return '<article class="card frame' + (V ? ' editing' : '') + '" style="--r:' + colorRareza(p.rareza) + '"><div class="in">' +
      '<div class="rbar"></div>' + tools +
      (img ? '<div class="pic' + (V ? '' : ' zoomable" data-a="zoomImg" title="Toca para ampliar') + '">' + img : '<div class="pic noimg"><span class="q">?</span>') +
      (V ? '<button type="button" class="status ' + est + '" data-a="ciclarEstado" data-id="' + id + '" title="Clic para cambiar el estado">' + estTxt + ' ⟳</button>'
         : '<span class="status ' + est + '">' + estTxt + '</span>') + (soon ? '<span class="soon">⏳ Cierra pronto</span>' : (est === "activa" && lleno ? '<span class="soon full">Tickets agotados</span>' : '')) + picInner + '</div>' +
      '<div class="body">' +
      (V ? '<button type="button" class="rarity rbtn" data-a="ciclarRareza" data-id="' + id + '" title="Clic para cambiar la rareza">' + esc(p.rareza || "Sin rareza") + ' ⟳</button>'
         : (p.rareza ? '<div class="rarity">' + esc(p.rareza) + '</div>' : '')) +
      '<h3' + ed("p:" + p.id + ":nombre", "Nombre del premio") + '>' + esc(V ? p.nombre : (p.nombre || "Premio")) + '</h3>' +
      (p.descripcion || V ? '<p class="desc"' + ed("p:" + p.id + ":descripcion", "Descripción (opcional)") + '>' + esc(p.descripcion) + '</p>' : '<p class="desc vacia" aria-hidden="true">&nbsp;</p>') +
      '<div class="meta"><span class="cost"><small>S/</small><b' + ed("p:" + p.id + ":creditos", "0") + '>' + cred + '</b><small>por ticket</small></span><span class="pill">' + partTxt + '</span></div>' +
      (cupos > 0 ? '<div class="cbar' + (part >= cupos ? ' full' : (part / cupos >= 0.8 ? ' hot' : '')) + '" role="img" aria-label="' + esc(partTxt) + '"><i style="width:' + Math.min(100, Math.round(part / cupos * 100)) + '%"></i></div>' : '<div class="cbar nolim" role="img" aria-label="' + esc(partTxt) + '"><i></i></div>') +
      (est === "activa" && p.cierre ? '<div class="timer' + (urg ? ' urg' : '') + '" data-cierre="' + esc(p.cierre) + '"><span class="tic">⏳</span> <span class="tx">' + esc(restante(p.cierre)) + '</span></div>' : '') +
      (est === "activa" && p.cierre ? '<div class="pill fechas">Cierra: ' + esc(fechaHora(p.cierre)) + (+p.cupos > 0 ? ' o al agotar tickets' : '') + '</div>' : '') +
      (est === "activa" && !p.cierre && +p.cupos > 0 ? '<div class="pill fechas">Cierra al agotar tickets</div>' : '') +
      (est === "activa" && !p.cierre && !(+p.cupos > 0) ? '<div class="pill fechas">Tickets sin límite</div>' : '') +
      (est === "proxima" && p.inicio && tiempoDe(p.inicio) ? '<div class="pill fechas">Abre: ' + esc(fechaHora(p.inicio)) + '</div>' : '') +
      (est === "proxima" && p.cierre ? '<div class="pill fechas">Cierra: ' + esc(fechaHora(p.cierre)) + '</div>' : '') +
      ((est === "activa" || est === "proxima") && +p.maxPorUsuario > 0 ? '<div class="pill maxp">🎟️ Máx. ' + (+p.maxPorUsuario) + (+p.maxPorUsuario === 1 ? ' ticket' : ' tickets') + ' por persona</div>' : ((est === "activa" || est === "proxima") ? '<div class="pill maxp">🎟️ Sin límite por persona</div>' : '')) +
      boton + (est === "cerrada" && p.replay ? '<button class="btn btn-ghost btn-sm" type="button" data-a="repeticion" data-id="' + id + '" style="margin-top:8px">🎬 Ver repetición</button>' : '') + '</div></div></article>';
  }

  function secTitle(kicker, htmlTitle, sub) {
    return '<div class="sec-title"><div class="kicker">' + kicker + '</div><h2>' + htmlTitle + '</h2>' +
      (sub ? '<p>' + sub + '</p>' : '') + '<div class="orn">◆</div></div>';
  }

  var VISTA_HASH = { sets: "sets", inicio: "inicio", rifas: "rifas", sorteo: "rifas", como: "rifas", ganadores: "rifas", reglas: "rifas", comprar: "comprar", vender: "vender", perfil: "perfil", "perfil/transacciones": "perfil", "perfil/seguridad": "perfil", "paginas-web": "web" };
  if (TD.tiene && TD.tiene.compro) VISTA_HASH.compro = "compro";   // "Compro inventarios y cuentas": solo LitleJacob
  if (window.cajaGratis) VISTA_HASH["caja-gratis"] = "caja";   // caja.js (solo Rayas)
  if (window.ofertasWeb) VISTA_HASH.ofertas = "ofertas";   // 🔥 ofertas.js (solo Rayas, 28/12/2026)
  var vistaActual = "inicio";
  function switchItems() {
    if (!admin.puede) return "";
    return '<label class="chk" style="justify-content:center;margin:6px 0 14px"><input type="checkbox" class="c-items2"' + (estado.secciones && estado.secciones.items ? ' checked' : '') + '> Mostrar "Comprar items" y "Vender skins" a los clientes (también en LitleJacob Store)</label>';
  }
  function rifasOn() { return !(estado.secciones && estado.secciones.rifas === false); }
  function rifasVisible() { return !!(admin.puede || rifasOn()); }
  function ultimosGanadoresHtml(cerradas) {
    var g = (cerradas || []).filter(function (p) { return String(p.ganador || "").trim(); });
    g.sort(function (a, b) { return String(b.cierre || b.resultado || "").localeCompare(String(a.cierre || a.resultado || "")); });
    g = g.slice(0, 3);
    if (!g.length || !rifasVisible()) return "";
    return '<section class="section gutter" id="ultimos"><div class="wrap"><div class="sec-title"><div class="kicker">Salón de la fama</div><h2><span class="t1">Últimos</span> <span>ganadores</span></h2><div class="orn">◆</div></div>' +
      '<div class="winners ult">' + g.map(function (p) {
        return '<div class="winner frame gold"><div class="in"><div class="thumb">' + imgTag(p.img, "", ' loading="lazy"') + '</div>' +
          '<div class="who"><b>' + esc(p.ganador) + '</b><span>' + esc(p.nombre) + (p.cierre ? ' · ' + esc(fechaCorta(p.cierre)) : '') + '</span></div><span class="crown">🏆 GANÓ</span></div></div>';
      }).join("") + '</div><p class="ult-mas"><a class="btn btn-ghost btn-sm" href="#ganadores">Ver todos los ganadores</a></p></div></section>';
  }
  function itemsVisible() { return !!(admin.puede || (estado.secciones && estado.secciones.items)); }
  // Sets Caché (sets.js): su catálogo y su interruptor de "visible" están en live/rayasSets.
  function setsVisible() { return !!(admin.puede || (window.setsCache && window.setsCache.visible())); }
  function cajaVisible() { return !!(window.cajaGratis && (window.cajaGratis.visible() || admin.puede)); }
  // 🔥 Ofertas: interruptor en Panel admin → Configuración (estado.secciones.ofertas, 29/12/2026). Apagado = solo lo ve el admin.
  function ofertasOn() { return !!(estado.secciones && estado.secciones.ofertas); }
  // 🔥 Llama animada del menú (29/12/2026, Valentin: "dale animación a ese fuego, que se vea un poco más grande y que se mueva con un color
  // llamativo para que la mirada del cliente se vaya directo a él"). SVG con degradado (el emoji salía en blanco y negro con la letra del menú).
  var FUEGO_OFERTAS = '<span class="of-fuego" aria-hidden="true"><svg viewBox="0 0 24 32" focusable="false"><defs><linearGradient id="ofFuegoG" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#ff1f00"/><stop offset=".5" stop-color="#ff7a00"/><stop offset="1" stop-color="#ffe14d"/></linearGradient></defs><path class="of-fuego-a" fill="url(#ofFuegoG)" d="M12 1c1.5 5.2 7.8 8.4 7.8 16.3a7.8 7.8 0 0 1-15.6 0c0-3.6 1.8-6.3 3.9-8.2-.1 2.4.7 4.3 2.3 5.3C10.6 9.8 11 5.6 12 1z"/><path class="of-fuego-b" fill="#fff4b8" d="M12 15.5c.9 2.6 3.6 4 3.6 7.4a3.6 3.6 0 0 1-7.2 0c0-1.9 1.1-3.2 2.2-4 .1 1.2.6 2 1.4 2.4-.2-2-.3-3.8 0-5.8z"/></svg></span>';
  function ofertasVisible() { return !!(window.ofertasWeb && (admin.puede || (ofertasOn() && window.ofertasWeb.visible())) && itemsVisible()); }   // 🚨 visible() = false con la alarma de seguridad del panel
  function setsOn() { return !!(window.setsCache && window.setsCache.visible()); }
  function vistaDeHash() {
    var h = String(location.hash || "").replace("#", "");
    if (VISTA_HASH[h]) vistaActual = VISTA_HASH[h];
    if (/^perfil(\/|$)/.test(h)) vistaActual = admin.puede ? "inicio" : "perfil";
    else if (vistaActual === "perfil") vistaActual = "inicio";
    if (/^item\//.test(h) || /^comprar\//.test(h)) vistaActual = "comprar";
    if ((vistaActual === "comprar" || vistaActual === "vender") && !itemsVisible()) vistaActual = "inicio";
    if (vistaActual === "caja" && !cajaVisible()) vistaActual = "inicio";
    if (vistaActual === "ofertas" && !ofertasVisible()) vistaActual = "inicio";
    if (vistaActual === "rifas" && !rifasVisible()) vistaActual = TD.tiene && TD.tiene.rifasPausa ? "rifasPausa" : itemsVisible() ? "comprar" : "inicio";
    return vistaActual;
  }
  // Menú desplegable de usuario (en todas las secciones): datos de la cuenta, recargar, perfil, transacciones y cerrar sesión.
  function menuUsuarioHtml(vista) {
    var p = cuenta.perfil;
    var boton = '<b>◆ ' + fmtSol(p.creditos) + '</b> soles<span class="nm"> · ' + esc(p.nombre || "Mi cuenta") + '</span>';
    return '<span class="udrop"><button class="lock me" type="button" data-a="udropToggle" aria-haspopup="menu" aria-expanded="false">' + boton + '<span class="udrop-fl" aria-hidden="true"> ▾</span></button>' +
      '<div class="udrop-menu" role="menu">' +
      '<div class="udrop-head"><b>' + esc(p.nombre || "Mi cuenta") + '</b><small>' + esc(p.email || "") + '</small><span class="udrop-saldo">Saldo: <b>S/ ' + fmtSol(p.creditos) + '</b>' + (bonosOn() ? ' · Bono: <b>S/ ' + bonoTxt() + '</b>' : '') + '</span></div>' +
      (recargaOn() ? '<button type="button" role="menuitem" data-a="recargar"><i>💳</i>Recargar saldo</button>' : '') +
      '<button type="button" role="menuitem" data-a="miCuenta"><i>👤</i>Perfil</button>' +
      '<button type="button" role="menuitem" data-a="misMovs"><i>🧾</i>Transacciones</button>' + bonoMenuItem() +
      '<button type="button" role="menuitem" class="udrop-out" data-a="salir"><i>⎋</i>Cerrar sesión</button>' +
      '</div></span>';
  }
  function cerrarMenuUsuario() {
    document.querySelectorAll(".udrop.open").forEach(function (d) { d.classList.remove("open"); var b = d.querySelector("[data-a=udropToggle]"); if (b) b.setAttribute("aria-expanded", "false"); });
  }
  document.addEventListener("click", function (ev) { if (!ev.target.closest(".udrop")) cerrarMenuUsuario(); });
  document.addEventListener("keydown", function (ev) { if (ev.key === "Escape") cerrarMenuUsuario(); });
  /* ================= Cabecera estilo mercado (como Avan Market) =================
     Logo · secciones · canasta (carrito) · saldo con botón "+" (recargar) · menú del usuario. */
  var MK_SVG = {
    cesta: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 11 4-7"/><path d="m19 11-4-7"/><path d="M2 11h20"/><path d="m3.5 11 1.6 7.4a2 2 0 0 0 2 1.6h9.8a2 2 0 0 0 2-1.6l1.7-7.4"/><path d="M9 15v2M15 15v2"/></svg>',
    mas: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
    fl: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>'
  };
  function cabeceraMk(vista, V, linkCreditos) {
    var p = cuenta.perfil, n = itemsVisible() ? carroN() : 0;
    function lk(h, v, txt, ok, extra) { return ok ? '<a class="mk-lk' + (vista === v ? ' on' : '') + (extra || '') + '" href="#' + h + '"' + (vista === v ? ' aria-current="page"' : '') + '>' + txt + '</a>' : ''; }
    var nav = lk("inicio", "inicio", "Inicio", true) +
      lk("ofertas", "ofertas", FUEGO_OFERTAS + "Ofertas" + (ofertasOn() ? '' : ' 🔒'), ofertasVisible(), ' of-nav') +
      lk("comprar", "comprar", "Comprar<span class=\"mk-lg\"> items</span>" + (estado.secciones.items ? '' : ' 🔒'), itemsVisible()) +
      lk("vender", "vender", "Vender<span class=\"mk-lg\"> skins</span>" + (estado.secciones.items ? '' : ' 🔒'), itemsVisible()) +
      (VISTA_HASH.compro ? lk("compro", "compro", "Compro", true) : '') +
      lk("sets", "sets", "Sets<span class=\"mk-lg\"> Caché</span>" + (setsOn() ? '' : ' 🔒'), setsVisible()) +
      lk("rifas", "rifas", "Rifas" + (rifasOn() ? '' : ' 🔒'), rifasVisible(), ' rifas') +
      lk("caja-gratis", "caja", "Caja gratis" + (window.cajaGratis && window.cajaGratis.visible() ? '' : ' 🔒'), cajaVisible()) +
      (window.portafolioWeb ? lk("paginas-web", "web", "Páginas web", true, ' web') : '');
    var cesta = itemsVisible() && !admin.puede ? '<button type="button" class="mk-cesta" data-a="carAbrir" aria-label="Carrito' + (n ? ', ' + n + (n === 1 ? ' item' : ' items') : ', vacío') + '" title="Carrito">' + MK_SVG.cesta + (n ? '<span class="mk-n">' + (n > 99 ? '99+' : n) + '</span>' : '') + '</button>' : '';
    var der;
    if (admin.puede) der = '<button class="mk-btn" type="button" data-a="admin">Panel admin</button><button class="mk-btn ghost" type="button" data-a="salir" title="Cerrar la sesión de administrador">⎋ Cerrar sesión</button>';
    else if (p) {
      var puedeRec = recargaOn() || !!linkCreditos;
      der = cesta +
        '<span class="mk-saldo' + (puedeRec ? '' : ' solo') + '">' + (bonosOn()
          ? '<span class="mk-monto mk-conbono"><button type="button" class="mk-monto-s" data-a="misMovs" title="Ver mis movimientos"><b>S/ ' + fmtSol(p.creditos) + '</b></button>' + bonoChip() + '</span>'
          : '<button type="button" class="mk-monto" data-a="misMovs" title="Ver mis movimientos"><small>Saldo</small><b>S/ ' + fmtSol(p.creditos) + '</b></button>') +
        (puedeRec ? '<button type="button" class="mk-mas" data-a="mkMas" aria-haspopup="menu" aria-expanded="false" aria-label="Recargar saldo" title="Recargar saldo">' + MK_SVG.mas + '</button>' + masMenuHtml(linkCreditos) : '') + '</span>' +
        '<span class="udrop mk-user"><button class="mk-av" type="button" data-a="udropToggle" aria-haspopup="menu" aria-expanded="false" aria-label="Mi cuenta: ' + esc(p.nombre || "") + '">' + avatarUsuario(p) + '<span class="mk-fl">' + MK_SVG.fl + '</span></button>' +
        '<div class="udrop-menu" role="menu">' +
        '<div class="udrop-head"><b>' + esc(p.nombre || "Mi cuenta") + '</b><small>' + esc(p.email || "") + '</small><span class="udrop-saldo">Saldo: <b>S/ ' + fmtSol(p.creditos) + '</b>' + (bonosOn() ? ' · Bono: <b>S/ ' + bonoTxt() + '</b>' : '') + '</span></div>' +
        '<button type="button" role="menuitem" data-a="miCuenta"><i>👤</i>Perfil</button>' +
        '<button type="button" role="menuitem" data-a="misMovs"><i>🧾</i>Transacciones</button>' + bonoMenuItem() +
        (rifasVisible() ? '<button type="button" role="menuitem" data-a="misRifas"><i>🎟️</i>Mis rifas</button>' : '') +
        '<button type="button" role="menuitem" class="udrop-out" data-a="salir"><i>⎋</i>Cerrar sesión</button>' +
        '</div></span>';
    } else if (leerSesion()) der = cesta + '<button class="mk-btn ghost" type="button" data-a="miCuenta">Mi cuenta</button>';
    else der = cesta + '<button class="mk-btn ghost" type="button" data-a="entrar">Entrar</button><button class="mk-btn" type="button" data-a="registro">Crear cuenta</button>';
    return '<header class="topbar mk-head gutter"><div class="wrap">' +
      '<' + (V ? 'span' : 'a href="#inicio"') + ' class="logo mk-logo"><img class="logo-img" src="' + esc(TD.logo) + '" alt="" width="44" height="44">' + tx("span", "logo1") + ' ' + tx("i", "logo2") + '</' + (V ? 'span' : 'a') + '>' +
      '<nav class="mk-nav" aria-label="Secciones">' + nav + '</nav>' +
      '<div class="mk-der">' + der + '</div>' +
      '</div></header>';
  }
  // Cabecera: si las secciones no caben en una fila con el logo y los botones (laptops, sesión de admin, saldo largo), van a una segunda fila.
  function mkAjustar() {
    var h = document.querySelector(".topbar.mk-head"), nav = h && h.querySelector(".mk-nav");
    if (!nav) return;
    h.classList.remove("mk-2f");
    if (getComputedStyle(nav).order === "3") return;   // ya está en dos filas (pantalla chica)
    if (nav.scrollWidth > nav.clientWidth + 1) h.classList.add("mk-2f");
  }
  var mkT; window.addEventListener("resize", function () { clearTimeout(mkT); mkT = setTimeout(mkAjustar, 120); });
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(mkAjustar);   // las letras cambian el ancho al terminar de cargar
  // Ventanita del "+": formas de recargar (WhatsApp, QR de Yape y, si está activo, Culqi).
  function masMenuHtml(linkCreditos) {
    var c = cuenta.perfil, primera = false;   // sin promo de recarga
    return '<div class="mk-pop" role="menu" aria-label="Recargar saldo">' +
      '<div class="mk-pop-h"><b>Recargar saldo</b><span>Tienes <b>S/ ' + fmtSol(c ? c.creditos : 0) + '</b></span></div>' +
      (primera ? '<p class="mk-pop-promo">🎁 Primera recarga: S/ 50 → <b>S/ 55</b> · S/ 100 → <b>S/ 110</b></p>' : '') +
      (yapeAutoOn() ? '<button type="button" role="menuitem" class="mk-op" data-a="masYapeAuto"><span class="mk-op-i qr">💜</span><span><b>Yape · saldo automático</b><small>Paga desde Yape · desde S/ 10 · se suma solo</small></span></button>' : '') +
      (linkCreditos ? '<button type="button" role="menuitem" class="mk-op" data-a="masWsp"><span class="mk-op-i wsp">💬</span><span><b>Por WhatsApp</b><small>Te atiende una persona · sin comisión</small></span></button>' : '') +
      (yapeOn() && !yapeAutoOn() ? '<button type="button" role="menuitem" class="mk-op" data-a="masQr"><span class="mk-op-i qr">💜</span><span><b>Yape con QR</b><small>Escanea, paga y manda tu captura · sin comisión</small></span></button>' : '') +
      (pagosOn() ? '<button type="button" role="menuitem" class="mk-op" data-a="recargar"><span class="mk-op-i card">💳</span><span><b>Tarjeta, efectivo o billeteras</b><small>Pago en línea con Culqi · tu saldo sube solo</small></span></button>' : '') +
      '</div>';
  }
  function cerrarMas() { document.querySelectorAll(".mk-saldo.open").forEach(function (d) { d.classList.remove("open"); var b = d.querySelector("[data-a=mkMas]"); if (b) b.setAttribute("aria-expanded", "false"); }); }
  document.addEventListener("click", function (ev) { if (!(ev.target.closest && ev.target.closest(".mk-saldo"))) cerrarMas(); });
  document.addEventListener("keydown", function (ev) { if (ev.key === "Escape") cerrarMas(); });

  /* ================= Sorteo del mes =================
     Cada S/ 1 gastado en tickets de rifas = 1 punto. Los tickets de una rifa cuentan en el mes en que CIERRA esa rifa
     (si no tiene fecha de cierre, en el mes en que se compró el primer ticket). Hora de Perú.
     Más puntos = más espacio en la ruleta. El admin pone el premio del mes y sortea desde el panel (pestaña "Sorteo del mes").
     Se guarda en estado.mensual["2026-11"] = { premio: {nombre, img, descripcion}, ganador, ganadorUid, puntos, total, fecha, replay }. */
  var MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
  function mesDe(fecha) { var t = new Date(fecha).getTime(); if (!isFinite(t)) return ""; var d = new Date(t - 5 * 3600000); return d.getUTCFullYear() + "-" + ("0" + (d.getUTCMonth() + 1)).slice(-2); }
  function mesActual() { return mesDe(Date.now()); }
  function mesAnterior(m) { var y = +m.slice(0, 4), mm = +m.slice(5, 7) - 1; if (mm < 1) { mm = 12; y--; } return y + "-" + ("0" + mm).slice(-2); }
  function nombreMes(m) { return (MESES[+m.slice(5, 7) - 1] || "") + " " + m.slice(0, 4); }
  function finDeMes(m) { var y = +m.slice(0, 4), mm = +m.slice(5, 7); return Date.UTC(mm === 12 ? y + 1 : y, mm === 12 ? 0 : mm, 1) + 5 * 3600000; }   // 00:00 del mes siguiente en Perú
  function mensualDe(m) { estado.mensual = estado.mensual && typeof estado.mensual === "object" ? estado.mensual : {}; return estado.mensual[m] || null; }
  /* Mes al que van los puntos de una rifa:
     - con fecha de cierre → mes del cierre;
     - cerrada sin fecha de cierre → mes en que se sorteó (resultado);
     - abierta sin fecha de cierre (cierra al agotar tickets / sin límite) → mes actual (todavía no cierra).
     Si la rifa ya no existe → mes del primer ticket. */
  function mesRifa(pid, lista) {
    var k = buscarPremio(pid), p = k >= 0 ? estado.premios[k] : null;
    if (p && p.cierre && mesDe(p.cierre)) return mesDe(p.cierre);
    if (p && p.estado === "cerrada") return p.resultado && mesDe(p.resultado) ? mesDe(p.resultado) : mesActual();
    if (p) return mesActual();
    var pri = (lista || []).map(function (x) { return x.creado; }).filter(Boolean).sort()[0];
    return pri ? mesDe(pri) : "";
  }
  function claveU(uid, nombre) { return uid || ("n:" + (nombre || "")); }
  // Puntos ya usados en sorteos de OTROS meses (se congelan al guardar un sorteo), para no contarlos dos veces.
  function puntosUsados(m) {
    var us = {}; estado.mensual = estado.mensual && typeof estado.mensual === "object" ? estado.mensual : {};
    Object.keys(estado.mensual).forEach(function (k) {
      var inf = estado.mensual[k]; if (k === m || !inf || !inf.ganador || !Array.isArray(inf.congelado)) return;
      inf.congelado.forEach(function (e) { var kk = e.pid + "|" + claveU(e.uid, e.nombre); us[kk] = (us[kk] || 0) + (Number(e.pts) || 0); });
    });
    return us;
  }
  // Puntos que salen de las compras de tickets de un mes (sin ajustes manuales).
  function entradasMes(m) {
    var info = mensualDe(m);
    if (info && info.ganador && Array.isArray(info.congelado)) return info.congelado.map(function (e) { return Object.assign({}, e); });
    var us = puntosUsados(m), out = [];
    Object.keys(partes).forEach(function (pid) {
      var lista = partes[pid] || []; if (mesRifa(pid, lista) !== m) return;
      var k = buscarPremio(pid), pr = k >= 0 ? estado.premios[k] : null;
      lista.forEach(function (x) {
        var cu = claveU(x.uid, x.nombre), pts = Math.max(0, Math.floor(Number(x.costo) || 0)) - (us[pid + "|" + cu] || 0); if (pts <= 0) return;
        out.push({ pid: pid, rifa: pr ? (pr.nombre || "Rifa") : (x.premioNombre || "Rifa borrada"), uid: x.uid || "", nombre: x.nombre || "Cliente", pts: pts, tickets: x.cantidad || 1, creado: x.creado || "" });
      });
    });
    return out;
  }
  function rankingMes(m) {
    var porUid = {}, info = mensualDe(m) || {};
    function fila(uid, nombre) { var k = claveU(uid, nombre); return porUid[k] || (porUid[k] = { uid: uid || "", nombre: nombre || "Cliente", clave: k, puntos: 0, compras: 0, ajuste: 0, rifas: [], ajustes: [] }); }
    entradasMes(m).forEach(function (e) { var r = fila(e.uid, e.nombre); r.compras += e.pts; r.rifas.push(e); if (e.nombre) r.nombre = e.nombre; });
    (Array.isArray(info.ajustes) ? info.ajustes : []).forEach(function (a, i) { var r = fila(a.uid, a.nombre); var n = Math.round(Number(a.pts) || 0); r.ajuste += n; r.ajustes.push({ i: i, pts: n, motivo: a.motivo || "", fecha: a.fecha || "" }); });
    var todos = Object.keys(porUid).map(function (k) { var r = porUid[k]; r.puntos = Math.max(0, r.compras + r.ajuste); r.rifas.sort(function (a, b) { return String(a.creado).localeCompare(String(b.creado)); }); return r; })
      .sort(function (a, b) { return b.puntos - a.puntos || String(a.nombre).localeCompare(b.nombre); });
    var lista = todos.filter(function (r) { return r.puntos > 0; });
    var total = lista.reduce(function (a, r) { return a + r.puntos; }, 0);
    todos.forEach(function (r) { r.pct = 0; r.pctReal = 0; });
    var tope = topeMes(m), conTope = repartirConTope(lista, total, tope);
    return { lista: lista, todos: todos, total: total, tope: tope, conTope: conTope };
  }
  function detallePuntosHtml(r, admin0) {
    var h = r.rifas.map(function (e) {
      return '<li><span class="mp-ic">🎟️</span><span class="mp-tx"><b>' + esc(e.rifa) + '</b><small>' + e.tickets + (e.tickets === 1 ? ' ticket' : ' tickets') + (e.creado ? ' · ' + esc(fechaHora(e.creado)) : '') + '</small></span><span class="mp-pts">+' + e.pts + '</span></li>';
    }).join("") + r.ajustes.map(function (a) {
      return '<li class="aj"><span class="mp-ic">✏️</span><span class="mp-tx"><b>' + (admin0 ? 'Ajuste manual' + (a.motivo ? ': ' + esc(a.motivo) : '') : 'Ajuste de la tienda') + '</b><small>' + (a.fecha ? esc(fechaHora(a.fecha)) : '') + '</small></span><span class="mp-pts' + (a.pts < 0 ? ' neg' : '') + '">' + (a.pts > 0 ? '+' : '') + a.pts + '</span>' +
        (admin0 ? '<button type="button" class="mp-x" data-a="mmAjQuitar" data-i="' + a.i + '" title="Quitar este ajuste" aria-label="Quitar este ajuste">✕</button>' : '') + '</li>';
    }).join("");
    return '<ul class="mp-det">' + (h || '<li><span class="mp-tx"><small>Sin movimientos.</small></span></li>') + '</ul>';
  }
  /* Tope de probabilidad del premio grande (decidido por Bryan el 11/11/2026):
     - con 3 o más participantes, nadie pasa de info.tope % (por defecto 40 %); lo que sobra se reparte
       entre los demás según sus puntos;
     - con 1 o 2 participantes no se puede aplicar (se reparte normal según puntos).
     Al sortear se guarda el tope usado (topeUsado) para que el resultado no cambie si se edita después. */
  var TOPE_DEF = 40;
  function topeMes(m) {
    var info = mensualDe(m) || {};
    var t = info.ganador && info.topeUsado !== undefined ? Number(info.topeUsado) : (info.tope === undefined ? TOPE_DEF : Number(info.tope));
    return isFinite(t) && t >= 34 && t < 100 ? t : 100;   // 100 = sin tope
  }
  function repartirConTope(lista, total, tope) {
    lista.forEach(function (r) { r.pct = total ? r.puntos / total * 100 : 0; r.pctReal = r.pct; r.topado = false; });
    if (tope >= 100 || lista.length < 3 || lista.length * tope < 100) return false;
    var fijos = 0, hubo = false;
    for (var vuelta = 0; vuelta < lista.length; vuelta++) {
      var libres = lista.filter(function (r) { return !r.topado; }), sumL = libres.reduce(function (a, r) { return a + r.puntos; }, 0), resto = 100 - fijos, nuevo = false;
      libres.forEach(function (r) { r.pct = sumL ? r.puntos / sumL * resto : 0; });
      libres.forEach(function (r) { if (r.pct > tope + 1e-9) { r.pct = tope; r.topado = true; fijos += tope; nuevo = hubo = true; } });
      if (!nuevo) break;
    }
    return hubo;
  }
  // Premio para todos: entran todos los que tienen puntos ese mes, con la misma probabilidad.
  // Si "excluir" está marcado (por defecto sí), el ganador del premio grande no entra.
  function participantesChico(m) {
    var info = mensualDe(m) || {}, rk = rankingMes(m);
    var fuera = info.ganador && info.excluir !== false ? claveU(info.ganadorUid, info.ganador) : "";
    return rk.lista.filter(function (r) { return !fuera || (r.uid ? r.uid !== info.ganadorUid : r.clave !== fuera); });
  }
  function pctTxt(x) { return x >= 10 ? Math.round(x) + "%" : x >= 1 ? x.toFixed(1).replace(".0", "") + "%" : x > 0 ? "<1%" : "0%"; }
  function sorteoMesHtml(V) {
    var m = mesActual(), info = mensualDe(m) || {}, pr = info.premio || {}, rk = rankingMes(m);
    var ant = mesAnterior(m), infoAnt = mensualDe(ant) || {};
    if (!pr.nombre && !rk.lista.length && !infoAnt.ganador && !admin.puede) return '';
    var uid = uidSesion(), mio = null; rk.lista.forEach(function (r, i) { if (uid && r.uid === uid) { mio = r; mio.pos = i + 1; } });
    var quedan = Math.max(0, finDeMes(m) - Date.now()), dias = Math.floor(quedan / 86400000), horas = Math.floor(quedan % 86400000 / 3600000);
    var top = rk.lista.slice(0, 10);
    return '<section class="section gutter mk-sorteo" id="sorteo"><div class="wrap">' +
      '<div class="sec-title"><div class="kicker">Mientras más juegas, más chances</div><h2><span class="t1">Sorteo</span> <span>del mes</span></h2><p>Cada <b>S/ 1</b> que gastas en tickets de rifas es <b>1 punto</b>. A fin de mes sorteamos un premio: quien tiene más puntos tiene más probabilidad de ganar' + (topeMes(m) < 100 ? ', pero nadie pasa de <b>' + topeMes(m) + ' %</b>, así todos tienen chance' : '') + '.</p><div class="orn">◆</div></div>' +
      (infoAnt.ganador ? '<div class="ms-ant frame gold"><div class="in"><span class="ms-ant-i">🏆</span><div><small>Ganador de ' + esc(nombreMes(ant)) + '</small><b>' + esc(infoAnt.ganador) + '</b>' + (infoAnt.premio && infoAnt.premio.nombre ? '<span>' + esc(infoAnt.premio.nombre) + '</span>' : '') + (infoAnt.ganador2 ? '<span>🎁 Premio para todos: <b class="ms-g2">' + esc(infoAnt.ganador2) + '</b>' + (infoAnt.premio2 && infoAnt.premio2.nombre ? ' · ' + esc(infoAnt.premio2.nombre) : '') + '</span>' : '') + '</div>' + (infoAnt.replay ? '<button class="btn btn-ghost btn-sm" type="button" data-a="mmReplay" data-m="' + esc(ant) + '">🎬 Ver sorteo</button>' : '') + '</div></div>' : '') +
      '<div class="ms-grid">' +
      '<div class="ms-premio frame gold"><div class="in">' +
        '<div class="ms-foto">' + (pr.img ? imgTag(pr.img, pr.nombre || "", ' loading="lazy"') : '<span class="ms-sinfoto">🎁</span>') + '</div>' +
        '<div class="ms-txt"><small>Premio de ' + esc(nombreMes(m)) + '</small><h3>' + esc(pr.nombre || "Premio por anunciar") + '</h3>' + (pr.descripcion ? '<p>' + esc(pr.descripcion) + '</p>' : '') +
        (info.ganador ? '<div class="ms-gano">🏆 Ganó <b>' + esc(info.ganador) + '</b></div>' + (info.replay ? '<button class="btn btn-ghost btn-sm" type="button" data-a="mmReplay" data-m="' + esc(m) + '">🎬 Ver sorteo</button>' : '')
          : '<div class="ms-cuenta"><span><b>' + dias + '</b> días</span><span><b>' + horas + '</b> horas</span><em>para el sorteo</em></div>') +
        (V ? '<p class="hint">Edita el premio en Panel admin → 🏆 Sorteo del mes.</p>' : '') +
        '</div></div></div>' +
      '<div class="ms-rank frame"><div class="in">' +
        '<div class="ms-rank-h"><b>Tabla de puntos</b><span>' + rk.lista.length + ' participante' + (rk.lista.length === 1 ? '' : 's') + ' · ' + rk.total + ' puntos</span></div>' +
        (cuenta.perfil && !admin.puede ? '<div class="ms-yo">' + (mio ? 'Vas <b>#' + mio.pos + '</b> con <b>' + mio.puntos + '</b> punto' + (mio.puntos === 1 ? '' : 's') + ' · <b>' + pctTxt(mio.pct) + '</b> de probabilidad' + (mio.pos > 1 ? (function (fa) { return '<span class="ms-falta">' + (fa === 1 ? 'Te falta <b>1 punto</b>' : 'Te faltan <b>' + fa + ' puntos</b>') + ' (S/ ' + fa + ' en tickets) para pasar al puesto #' + (mio.pos - 1) + '.</span>'; })(rk.lista[mio.pos - 2].puntos - mio.puntos + 1) : '<span class="ms-falta">¡Vas primero! Sigue jugando para no perder el puesto.</span>') + '<details class="mp-mios"><summary>¿De dónde vienen mis puntos?</summary>' + detallePuntosHtml(mio, false) + '</details>' : 'Aún no tienes puntos este mes. Entra a una rifa y empieza a sumar. 🍀') + '</div>' : '') +
        (top.length ? '<ol class="ms-lista">' + top.map(function (r, i) {
          return '<li' + (uid && r.uid === uid ? ' class="yo"' : '') + '><span class="ms-pos">' + (i + 1) + '</span><span class="ms-nom">' + esc(r.nombre) + '</span><span class="ms-bar"><i style="width:' + Math.max(3, Math.round(r.pct)) + '%"></i></span><span class="ms-pts"><b>' + r.puntos + '</b> pts</span><span class="ms-pct"><b>' + pctTxt(r.pct) + '</b><small>de ganar</small></span></li>';
        }).join("") + '</ol>' + (rk.lista.length > 10 ? '<p class="hint" style="margin:10px 0 0">…y ' + (rk.lista.length - 10) + ' más.</p>' : '')
          : '<p class="hint" style="margin:6px 0 0">Todavía nadie suma puntos este mes. ¡Sé el primero!</p>') +
        '<p class="ms-explica"><b>¿Cómo se calcula?</b> Cada S/ 1 en tickets de rifas = 1 punto. Tu probabilidad de ganar = tus puntos ÷ los puntos de todos. Mientras más juegas, más sube tu %; si otros juegan más, tu % baja.' +
          (rk.tope < 100 ? ' Para que todos tengan chance, nadie pasa de ' + rk.tope + ' % (con 3 o más participantes): lo que sobra se reparte entre los demás según sus puntos.' : '') +
          ((info.premio2 || {}).nombre ? ' Además, todos los que tienen puntos entran al premio para todos con la misma chance.' : '') +
          ' Los puntos vuelven a 0 cada mes.</p>' +
      '</div></div>' +
      '</div>' + chicoHtml(m, info, uid) + '</div></section>';
  }
  // Tarjeta del "Premio para todos" (solo si el admin le puso nombre).
  function chicoHtml(m, info, uid) {
    var p2 = info.premio2 || {}; if (!p2.nombre) return '';
    var ps = info.ganador ? participantesChico(m) : rankingMes(m).lista, n = ps.length, yo = null;
    ps.forEach(function (r) { if (uid && r.uid === uid) yo = r; });
    var est = info.ganador2
      ? '<div class="ms-gano">🎁 Ganó <b>' + esc(info.ganador2) + '</b></div>' + (info.replay2 ? '<button class="btn btn-ghost btn-sm" type="button" data-a="mmReplay" data-m="' + esc(m) + '" data-c="2">🎬 Ver sorteo</button>' : '')
      : (cuenta.perfil && !admin.puede
        ? (yo ? '<div class="ms-ok">✔ Ya participas · <b>1 de ' + n + '</b> (' + pctTxt(100 / n) + ')</div>' : '<div class="ms-ok no">Compra al menos 1 ticket este mes para entrar.</div>')
        : '<div class="ms-ok">' + n + ' participante' + (n === 1 ? '' : 's') + (n ? ' · cada uno ' + pctTxt(100 / n) : '') + '</div>');
    return '<div class="ms-chico frame"><div class="in">' +
      '<div class="ms-chico-f">' + (p2.img ? imgTag(p2.img, p2.nombre, ' loading="lazy"') : '<span class="ms-sinfoto">🎁</span>') + '</div>' +
      '<div class="ms-txt"><small>Premio para todos · ' + esc(nombreMes(m)) + '</small><h3>' + esc(p2.nombre) + '</h3>' +
      '<p>' + (p2.descripcion ? esc(p2.descripcion) + ' ' : '') + 'Todos los que compran al menos 1 ticket en el mes tienen <b>la misma chance</b>, sin importar cuántos puntos tengan.' + (info.excluir !== false ? ' El ganador del premio grande no entra.' : '') + '</p>' +
      est + '</div></div></div>';
  }
  // Panel admin → "🏆 Sorteo del mes"
  function tabMensual() {
    var m = admin.mmMes || mesActual(), info = mensualDe(m) || {}, pr = info.premio || {}, rk = rankingMes(m), act = mesActual(), ant = mesAnterior(act);
    var terminado = Date.now() >= finDeMes(m);
    return '<div class="grp"><h3>🏆 Sorteo del mes</h3>' +
      '<p class="hint">Cada S/ 1 gastado en tickets = 1 punto. Los tickets cuentan en el mes en que cierra su rifa. Al terminar el mes, sortea aquí: la ruleta da más espacio a quien tiene más puntos.</p>' +
      '<div class="mm-meses">' + [ant, act].map(function (k) { return '<button type="button" class="tab" data-a="mmMes" data-m="' + k + '" aria-selected="' + (k === m) + '">' + esc(nombreMes(k)) + (mensualDe(k) && mensualDe(k).ganador ? ' ✔' : '') + '</button>'; }).join("") + '</div></div>' +
      '<div class="grp"><h3>Premio de ' + esc(nombreMes(m)) + '</h3>' +
      '<div class="field"><label for="mm-nombre">Nombre del premio</label><input id="mm-nombre" class="mm-f" data-k="nombre" maxlength="80" value="' + esc(pr.nombre || "") + '" placeholder="Ej. Arcana de Phantom Assassin"></div>' +
      '<div class="field"><label for="mm-img">Foto del premio (link https://…)</label><input id="mm-img" class="mm-f" data-k="img" inputmode="url" placeholder="https://…" value="' + esc(pr.img || "") + '">' +
      '<p class="hint">Copia la imagen del item (clic derecho → <b>Copiar imagen</b>) y pulsa <b>Ctrl + V</b> en esta casilla: se sube sola. También puedes pegar su link (Copiar dirección de imagen).</p></div>' +
      '<div class="field"><label for="mm-desc">Descripción (opcional)</label><textarea id="mm-desc" class="mm-f" data-k="descripcion" maxlength="200" rows="2">' + esc(pr.descripcion || "") + '</textarea></div>' +
      '<div class="field"><label for="mm-tope">Tope de probabilidad</label><select id="mm-tope" class="mm-tope"' + (info.ganador ? ' disabled' : '') + '>' +
        [[35, "35 %"], [40, "40 % (recomendado)"], [50, "50 %"], [60, "60 %"], [100, "Sin tope"]].map(function (o) { return '<option value="' + o[0] + '"' + (topeMes(m) === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join("") + '</select>' +
        '<p class="hint">Con 3 o más participantes, nadie pasa de este %. Con 1 o 2 se reparte normal según puntos.' + (rk.conTope ? ' <b>Ahora mismo se está aplicando.</b>' : '') + '</p></div>' +
      '<p class="hint">Después toca <b>Guardar y publicar</b> para que los clientes lo vean.</p></div>' +
      '<div class="grp"><h3>🎁 Premio para todos (opcional)</h3>' +
      '<p class="hint">Se sortea después del premio grande, entre todos los que tienen puntos en el mes, con <b>la misma probabilidad</b>. Si lo dejas sin nombre, no se muestra.</p>' +
      '<div class="field"><label for="mm2-nombre">Nombre del premio</label><input id="mm2-nombre" class="mm-f2" data-k="nombre" maxlength="80" value="' + esc((info.premio2 || {}).nombre || "") + '" placeholder="Ej. S/ 10 de saldo o un set"></div>' +
      '<div class="field"><label for="mm2-img">Foto (link https://…, opcional)</label><input id="mm2-img" class="mm-f2" data-k="img" inputmode="url" placeholder="https://…" value="' + esc((info.premio2 || {}).img || "") + '"></div>' +
      '<div class="field"><label for="mm2-desc">Descripción (opcional)</label><input id="mm2-desc" class="mm-f2" data-k="descripcion" maxlength="120" value="' + esc((info.premio2 || {}).descripcion || "") + '"></div>' +
      '<label class="mm-chk"><input type="checkbox" class="mm-excl"' + (info.excluir !== false ? ' checked' : '') + (info.ganador2 ? ' disabled' : '') + '> El ganador del premio grande no entra al premio para todos</label></div>' +
      convieneGrp(m, rk) +
      '<div class="grp"><h3>Puntos de ' + esc(nombreMes(m)) + '</h3>' +
      '<p class="hint">Toca un usuario para ver de qué rifa viene cada punto y para sumarle o quitarle puntos a mano. Cuentan las rifas que cierran este mes y las abiertas que no tienen fecha de cierre.' + (info.ganador ? ' <b>Este mes ya se sorteó:</b> los puntos quedaron congelados.' : '') + '</p>' +
      (rk.todos.length ? '<div class="alist mp-lista">' + rk.todos.map(function (r, i) {
        var ab = admin.mmVer === r.clave;
        return '<div class="aitem mp-u' + (ab ? ' on' : '') + '"><button type="button" class="mp-cab" data-a="mmVer" data-k="' + esc(r.clave) + '" aria-expanded="' + ab + '"><span class="t"><b>' + (r.puntos > 0 ? (rk.lista.indexOf(r) + 1) + '. ' : '— ') + esc(r.nombre) + '</b><span>' + r.puntos + ' puntos · ' + pctTxt(r.pct) + ' de probabilidad · ' + r.rifas.length + (r.rifas.length === 1 ? ' rifa' : ' rifas') + (r.ajuste ? ' · ajuste ' + (r.ajuste > 0 ? '+' : '') + r.ajuste : '') + '</span></span><span class="mp-fl">' + (ab ? '▲' : '▼') + '</span></button>' +
          (ab ? '<div class="mp-in">' + detallePuntosHtml(r, true) +
            (info.ganador ? '' : '<div class="mp-aj"><input type="number" class="mp-n" inputmode="numeric" step="1" min="1" max="100000" placeholder="Puntos" aria-label="Puntos"><input type="text" class="mp-m" maxlength="60" placeholder="Motivo (ej. compró por WhatsApp)" aria-label="Motivo">' +
              '<button class="btn btn-yellow btn-sm" type="button" data-a="mmAj" data-s="1" data-uid="' + esc(r.uid) + '" data-n="' + esc(r.nombre) + '">＋ Sumar</button><button class="btn btn-ghost btn-sm" type="button" data-a="mmAj" data-s="-1" data-uid="' + esc(r.uid) + '" data-n="' + esc(r.nombre) + '">－ Quitar</button></div>') +
            '</div>' : '') + '</div>';
      }).join("") + '</div>' : '<p class="hint">Nadie tiene puntos en este mes.</p>') +
      (info.ganador ? '' : (function () {
        if (admin.usuarios === null && !admin.cargandoU) { admin.cargandoU = true; setTimeout(cargarUsuarios, 0); }
        var us = (admin.usuarios || []).slice().sort(function (a, b) { return String(a.nombre).localeCompare(b.nombre); });
        return '<div class="mp-nuevo"><b>➕ Dar puntos a otro usuario</b>' + (us.length
          ? '<div class="mp-aj"><select class="mp-u-sel" aria-label="Usuario"><option value="">Elige un usuario…</option>' + us.map(function (u) { return '<option value="' + esc(u.uid) + '">' + esc(u.nombre + (u.email ? " · " + u.email : "")) + '</option>'; }).join("") + '</select>' +
            '<input type="number" class="mp-n" inputmode="numeric" step="1" min="1" max="100000" placeholder="Puntos" aria-label="Puntos"><input type="text" class="mp-m" maxlength="60" placeholder="Motivo" aria-label="Motivo"><button class="btn btn-yellow btn-sm" type="button" data-a="mmAjNuevo">＋ Sumar</button></div>'
          : '<p class="hint">Cargando usuarios…</p>') + '</div>';
      })()) +
      (admin.mmMsg ? '<p class="hint" role="status">' + esc(admin.mmMsg) + '</p>' : '') +
      '<p class="hint">Los ajustes se guardan al tocar <b>Guardar y publicar</b>.</p>' +
      '</div>' +
      '<div class="grp"><h3>Sorteo</h3>' +
      (info.ganador
        ? '<p class="hint">🏆 Ganó <b>' + esc(info.ganador) + '</b> con ' + (info.puntos || 0) + ' de ' + (info.total || 0) + ' puntos' + (info.fecha ? ' (' + esc(fechaHora(info.fecha)) + ')' : '') + '.</p>' +
          '<div class="cav">' + (info.replay ? '<button class="btn btn-ghost btn-sm" type="button" data-a="mmReplay" data-m="' + esc(m) + '">🎬 Ver sorteo</button>' : '') +
          (admin.mmBorrar === m ? '<button class="btn btn-ghost btn-sm" type="button" data-a="mmBorrarSi" data-m="' + esc(m) + '">¿Seguro? Borrar resultado</button>' : '<button class="btn btn-ghost btn-sm" type="button" data-a="mmBorrar" data-m="' + esc(m) + '">Borrar resultado</button>') + '</div>'
        : (rk.lista.length ? (terminado ? '' : '<p class="hint">⚠ El mes aún no termina: si sorteas ahora, los puntos que se sumen después no contarán.</p>') +
            '<button class="btn btn-yellow" type="button" data-a="mmSortear" data-m="' + esc(m) + '">🎰 Sortear premio grande</button>'
          : '<p class="hint">Cuando haya puntos podrás sortear.</p>')) +
      (function () {
        var p2 = info.premio2 || {}; if (!p2.nombre) return '';
        var h = '<h3 class="mm-h2">🎁 Premio para todos</h3>';
        if (info.ganador2) return h + '<p class="hint">Ganó <b>' + esc(info.ganador2) + '</b>' + (info.fecha2 ? ' (' + esc(fechaHora(info.fecha2)) + ')' : '') + '.</p><div class="cav">' +
          (info.replay2 ? '<button class="btn btn-ghost btn-sm" type="button" data-a="mmReplay" data-m="' + esc(m) + '" data-c="2">🎬 Ver sorteo</button>' : '') +
          (admin.mmBorrar2 === m ? '<button class="btn btn-ghost btn-sm" type="button" data-a="mmBorrar2Si" data-m="' + esc(m) + '">¿Seguro? Borrar resultado</button>' : '<button class="btn btn-ghost btn-sm" type="button" data-a="mmBorrar2" data-m="' + esc(m) + '">Borrar resultado</button>') + '</div>';
        if (!info.ganador) return h + '<p class="hint">Primero sortea el premio grande.</p>';
        var ps = participantesChico(m);
        return h + (ps.length ? '<p class="hint">' + ps.length + ' participante' + (ps.length === 1 ? '' : 's') + ', cada uno con ' + pctTxt(100 / ps.length) + '.</p><button class="btn btn-yellow" type="button" data-a="mmSortear2" data-m="' + esc(m) + '">🎰 Sortear premio para todos</button>'
          : '<p class="hint">No hay más participantes para este premio.</p>');
      })() +
      '</div>';
  }
  /* "¿Me conviene?": cuenta rápida para no perder plata con el sorteo. Los costos quedan SOLO en este navegador
     (no se publican, porque el estado de las rifas es público). */
  function mmCostos(m) { try { var o = JSON.parse(localStorage.getItem(TD.claves.mmCostos) || "{}"); return o[m] || {}; } catch (e) { return {}; } }
  function mmCostosGuardar(m, k, v) { try { var o = JSON.parse(localStorage.getItem(TD.claves.mmCostos) || "{}"); o[m] = o[m] || {}; o[m][k] = v; localStorage.setItem(TD.claves.mmCostos, JSON.stringify(o)); } catch (e) { /* nada */ } }
  function recaudadoMes(rk) { return rk.todos.reduce(function (a, r) { return a + r.compras; }, 0); }
  function convieneRes(m, rk) {
    var c = mmCostos(m), g = Number(c.g) || 0, ch = Number(c.c) || 0, mg = Number(c.mg); if (!(mg > 0 && mg <= 100)) mg = 25;
    var rec = recaudadoMes(rk), gan = rec * mg / 100, cost = g + ch, minimo = mg ? cost / (mg / 100) : 0;
    if (!cost) return '<p class="hint">Escribe cuánto te cuestan los premios para hacer la cuenta.</p>';
    var ok = gan >= cost;
    return '<div class="mm-conv ' + (ok ? 'ok' : 'mal') + '"><b>' + (ok ? '✔ Vas cubierto' : '✖ Todavía no te conviene') + '</b>' +
      '<span>Ganancia estimada de las rifas: <b>S/ ' + gan.toFixed(2) + '</b> (' + mg + ' % de S/ ' + rec.toFixed(2) + ' en tickets)</span>' +
      '<span>Premios: <b>S/ ' + cost.toFixed(2) + '</b> · Mínimo en tickets para no perder: <b>S/ ' + minimo.toFixed(2) + '</b>' + (ok ? '' : ' · faltan <b>S/ ' + (minimo - rec).toFixed(2) + '</b>') + '</span></div>';
  }
  function convieneGrp(m, rk) {
    var c = mmCostos(m);
    return '<div class="grp"><h3>💰 ¿Me conviene?</h3>' +
      '<p class="hint">Cuenta rápida para no perder plata. Lo que escribas aquí se queda solo en este navegador (los clientes no lo ven).</p>' +
      '<div class="mm-cgrid"><div class="field"><label for="mmc-g">Costo premio grande (S/)</label><input id="mmc-g" class="mm-c" data-k="g" type="number" inputmode="decimal" min="0" step="0.5" value="' + esc(c.g || "") + '" placeholder="0"></div>' +
      '<div class="field"><label for="mmc-c">Costo premio para todos (S/)</label><input id="mmc-c" class="mm-c" data-k="c" type="number" inputmode="decimal" min="0" step="0.5" value="' + esc(c.c || "") + '" placeholder="0"></div>' +
      '<div class="field"><label for="mmc-mg">Lo que te queda de cada S/ de tickets (%)</label><input id="mmc-mg" class="mm-c" data-k="mg" type="number" inputmode="numeric" min="1" max="100" step="1" value="' + esc(c.mg || "") + '" placeholder="25"></div></div>' +
      '<p class="hint">Ej.: rifa de 12 tickets × S/ 5 = S/ 60; si el item te costó S/ 45, te quedan S/ 15 = 25 %.</p>' +
      '<div id="mm-conv-res">' + convieneRes(m, rk) + '</div></div>';
  }
  function abrirRuletaMes(m) {
    var rk = rankingMes(m); if (!rk.lista.length) return;
    // El espacio en la ruleta es la probabilidad (con tope); se guardan también los puntos reales.
    var segs = ruletaSegs(rk.lista.map(function (r) { return { uid: r.uid, nombre: r.nombre, cantidad: Math.max(1, Math.round(r.pct * 100)) }; })), tot = 0;
    segs.forEach(function (g, i) { g.pts = rk.lista[i].puntos; tot += g.c; });
    var r = Math.random() * tot, w = 0, ac = 0;
    try { var u = new Uint32Array(1); crypto.getRandomValues(u); r = u[0] / 4294967296 * tot; } catch (e) { /* Math.random */ }
    for (var i = 0; i < segs.length; i++) { ac += segs[i].c; if (r < ac) { w = i; break; } }
    var g = segs[w], off = (Math.random() * 0.7 - 0.35) * (g.a1 - g.a0), th = (g.a0 + g.a1) / 2 + off;
    ruleta = { modo: "mensual", mes: m, segs: segs, w: w, rot: 360 * 6 + ((360 - th) % 360 + 360) % 360, dur: 8000, fin: false, run: false, total: rk.total, tope: rk.tope };
    admin.abierto = false; render();
  }
  // Premio para todos: misma chance para cada participante.
  function abrirRuletaChico(m) {
    var info = mensualDe(m) || {}; if (!info.ganador || info.ganador2) return;
    var ps = participantesChico(m); if (!ps.length) return;
    var segs = ruletaSegs(ps.map(function (r) { return { uid: r.uid, nombre: r.nombre, cantidad: 1 }; }));
    var w = Math.floor(Math.random() * segs.length);
    try { var u = new Uint32Array(1); crypto.getRandomValues(u); w = Math.floor(u[0] / 4294967296 * segs.length); } catch (e) { /* Math.random */ }
    var g = segs[w], off = (Math.random() * 0.7 - 0.35) * (g.a1 - g.a0), th = (g.a0 + g.a1) / 2 + off;
    ruleta = { modo: "mensual2", mes: m, segs: segs, w: w, rot: 360 * 6 + ((360 - th) % 360 + 360) % 360, dur: 8000, fin: false, run: false };
    admin.abierto = false; render();
  }
  function abrirRepeticionMes(m, chico) {
    var info = mensualDe(m), rp = info && (chico ? info.replay2 : info.replay); if (!rp || !rp.segs) return;
    ruleta = { modo: chico ? "replayMes2" : "replayMes", mes: m, segs: ruletaSegs(rp.segs), w: rp.w, rot: rp.rot, dur: rp.dur || 8000, fin: false, run: false, fecha: rp.fecha };
    render();
  }

  function render() {
    var app = document.getElementById("app");
    if (!app) return;
    var visibles = estado.premios.filter(function (p) { return p.estado !== "cerrada" && (p.estado !== "oculta" || vivo()); });
    var cerradas = estado.premios.filter(function (p) { return p.estado === "cerrada"; });
    var linkCreditos = creditoHref();
    var T = estado.textos;

    var V = vivo();
    var vista = vistaDeHash();
    // El perfil ya no se abre como panel encima: si algo pidió el modo "perfil", se va a la página #perfil.
    if (cuenta.modo === "perfil") { cuenta.modo = null; if (vista !== "perfil" && !admin.puede) { try { history.pushState(null, "", location.pathname + location.search + "#" + PF_RUTA[cuenta.irTab || "info"]); } catch (e) { location.hash = PF_RUTA[cuenta.irTab || "info"]; return; } vista = vistaDeHash(); window.scrollTo(0, 0); } cuenta.irTab = ""; }
    if (vista === "perfil") {
      if (!cuenta.pfPedido && leerSesion()) { cuenta.pfPedido = true; setTimeout(function () { cargarPerfil(); cargarItems(); }, 0); }
      if (pfTabDeHash() === "seg") pfVerPass();
    } else cuenta.pfPedido = false;
    function sec(kk, k1, k2, subk) {
      return '<div class="sec-title">' + tx("div", kk, 'class="kicker"') +
        '<h2>' + (k1 ? tx("span", k1, 'class="t1"') + ' ' : '') + tx("span", k2) + '</h2>' +
        (subk ? tx("p", subk) : '') + '<div class="orn">◆</div></div>';
    }
    var html = '' +
      cabeceraMk(vista, V, linkCreditos) +

      '@@VISTA@@' +
      // Rifas: se entra directo a las tarjetas (sin el banner grande); arriba una barrita para moverse dentro de Rifas.
      '<nav class="mk-sub gutter" aria-label="En Rifas"><div class="wrap">' +
      '<a href="#rifas">🎟️ Rifas activas</a><a href="#sorteo">🏆 Sorteo del mes</a><a href="#como">Cómo participar</a><a href="#ganadores">Ganadores</a><a href="#reglas">Reglas</a>' +
      (cuenta.perfil && !admin.puede ? '<button type="button" data-a="misRifas">Mis rifas</button>' : '') +
      '</div></nav>' +

      '<section class="section gutter" id="rifas"><div class="wrap">' +
      // Título compacto: solo "Rifas activas" (sin kicker, franja de saldo ni adorno) para que se vean más premios.
      '<div class="sec-title rf-mini"><h2>' + tx("span", "rifasT1", 'class="t1"') + ' ' + tx("span", "rifasT2") + '</h2></div>' +
      (visibles.length || V
        ? '<div class="grid">' + visibles.map(tarjeta).join("") +
          (V ? '<button type="button" class="addcard" data-a="nuevoVivo"><span>+</span>Agregar premio</button>' : '') + '</div>'
        : '<div class="empty frame"><div class="in">' + tx("strong", "vacioT") + tx("span", "vacioS") + '</div></div>') +
      '</div></section>' +
      sorteoMesHtml(V) +

      '<section class="band lava gutter" id="como">' + fotoBtn("lava") + '<div class="wrap">' +
      sec("comoKicker", "comoT1", "comoT2") +
      '<div class="steps">' + [1, 2, 3].map(function (n) {
        return '<div class="step frame"><div class="in"><span class="n">' + n + '</span>' + tx("h3", "paso" + n + "T") + tx("p", "paso" + n) + '</div></div>';
      }).join("") + '</div>' +
      (linkCreditos || V || recargaOn() ? '<div style="text-align:center;margin-top:30px">' + btnRecargar("btn btn-fuchsia", "btnCreditos2", linkCreditos) + '</div>' : '') +
      '</div></section>' +

      '<section class="band sombra gutter" id="ganadores">' + fotoBtn("sombra") + '<div class="wrap">' +
      sec("ganKicker", null, "ganT") +
      (V && cerradas.length ? '<p class="hint" style="text-align:center;margin:-10px 0 18px">Rifas cerradas: escribe el ganador en cada tarjeta.</p><div class="grid">' + cerradas.map(tarjeta).join("") + '</div>' :
       cerradas.length
        ? '<div class="winners">' + cerradas.map(function (p) {
            return '<div class="winner frame gold"><div class="in"><div class="thumb">' + imgTag(p.img, "", ' loading="lazy"') + '</div>' +
              '<div class="who"><b>' + esc(p.ganador || "Por anunciar") + '</b><span>' + esc(p.nombre) + (p.cierre ? ' · ' + esc(fechaCorta(p.cierre)) : '') + '</span></div>' +
              (p.ganador ? '<span class="crown">🏆 GANÓ</span>' : '') + (p.replay ? '<button class="btn btn-ghost btn-sm" type="button" data-a="repeticion" data-id="' + esc(p.id) + '">🎬 Ver repetición</button>' : '') + '</div></div>';
          }).join("") + '</div>'
        : '<div class="empty frame"><div class="in">' + tx("strong", "ganVacioT") + tx("span", "ganVacioS") + '</div></div>') +
      '</div></section>' +

      '<section class="section gutter" id="reglas"><div class="wrap" style="max-width:820px">' +
      sec("reglasKicker", null, "reglasT") +
      '<div class="rules frame gold"><div class="in"><ul>' + T.reglas.map(function (r, k) {
        return '<li><span' + ed("r:" + k, "Escribe la regla") + '>' + esc(r) + '</span>' +
          (V ? '<button type="button" class="rdel" data-a="borrarRegla" data-i="' + k + '" title="Quitar regla" aria-label="Quitar regla">✕</button>' : '') + '</li>';
      }).join("") + '</ul>' +
      (V ? '<button type="button" class="btn btn-ghost btn-sm" style="margin-top:16px" data-a="nuevaRegla">+ Agregar regla</button>' : '') +
      '</div></div>' +
      '</div></section>' +

      '@@FIN@@' + '<footer class="footer gutter"><div class="wrap">' +
      '<span class="logo"><img class="logo-img" src="' + esc(TD.logo) + '" alt="" width="36" height="36" loading="lazy">' + esc(T.logo1) + ' <i>' + esc(T.logo2) + '</i></span>' +
      '<nav class="fnav" aria-label="Enlaces rápidos"><a href="#inicio">Inicio</a>' +
        (rifasVisible() ? '<a href="#rifas">Rifas</a><a href="#como">Cómo participar</a><a href="#ganadores">Ganadores</a><a href="#reglas">Reglas</a>' : '') +
        (ofertasVisible() ? '<a href="#ofertas">Ofertas</a>' : '') + (itemsVisible() ? '<a href="#comprar">Comprar items</a><a href="#vender">Vender skins</a>' : '') + (setsVisible() ? '<a href="#sets">Sets Caché</a>' : '') + '<a href="#paginas-web">Páginas web</a></nav>' +
      (V ? '<button type="button" class="btn btn-ghost btn-sm" data-a="editContactos">✎ Editar contactos de WhatsApp</button>'
         : (contactos().length ? '<span>WhatsApp: ' + contactos().map(function (c) { return esc(c.nombre) + ' <span class="wa">' + esc(waBonito(c.numero)) + '</span>'; }).join(' · ') + '</span>' : '')) +
      tx("span", "pie") +
      '<a class="fcredito" href="#paginas-web">Página hecha por <b>LitleJacob Studio Web</b> <em>¿Quieres una para tu negocio? →</em></a>' +
      '</div></footer>';

    (function () {
      var a = html.split("@@VISTA@@"), b = a[1].split("@@FIN@@");
      var inicioHtml = '<section class="hero gutter" id="inicio">' + fotoBtn("hero") + '<div class="wrap">' +
        '<img class="hero-logo" src="' + esc(TD.logo) + '" alt="' + esc(TD.nombre) + '" width="132" height="132">' + fotoBtn("logo") +
        tx("div", "inicioKicker", 'class="kicker"') +
        (V ? '<h1' + ed("t:inicioTitulo", "Título") + '>' + esc(T.inicioTitulo) + '</h1>' : '<h1>' + tituloHtml(T.inicioTitulo) + '</h1>') +
        tx("p", "inicioSub") +
        '<div class="actions">' + (rifasVisible() ? lnk("btn btn-yellow", "#rifas", "cardRifasBtn") : '') + btnRecargar("btn btn-fuchsia", "btnCreditos", linkCreditos) + '</div>' +
        '<ul class="trust" aria-label="Por qué comprar aquí"><li><span class="t-ico">🎮</span><b>Entrega por Steam</b><small>Directo a tu inventario</small></li>' +
        '<li><span class="t-ico">💳</span><b>Pago con Yape / tarjeta</b><small>Rápido y seguro</small></li>' +
        '<li><span class="t-ico">🎲</span><b>Ganador al azar</b><small>Sorteo justo en vivo</small></li></ul>' +
        '</div></section>' +
        '<section class="section gutter" id="secciones"><div class="wrap"><div class="sec-title"><div class="kicker">Nuestras secciones</div><h2><span class="t1">¿Qué</span> <span>buscas?</span></h2><div class="orn">◆</div></div>' +
        '<div class="cards2">' +
        (rifasVisible() ? '<a class="svc frame' + (rifasOn() ? ' gold' : '') + '" href="#rifas"><div class="in">' + (rifasOn() ? '' : '<span class="oculto-tag">🔒 Oculto para clientes</span>') + '<span class="ico">🎟️</span>' + tx("h3", "cardRifasT") + tx("p", "cardRifasD") + '<span class="btn btn-yellow">' + esc(T.cardRifasBtn) + '</span></div></a>' : '') +
        (itemsVisible() ? ['comprar', 'vender'].map(function (v) {
          var c = v === "comprar";
          return '<a class="svc frame' + (estado.secciones.items ? ' gold' : '') + '" href="#' + v + '"><div class="in">' + (estado.secciones.items ? '' : '<span class="oculto-tag">🔒 Oculto para clientes</span>') + '<span class="ico">' + (c ? '🛒' : '💰') + '</span><h3>' + (c ? 'Comprar items' : 'Vender skins') + '</h3><p>' + (c ? 'Compra items de Dota 2 de forma segura.' : 'Vende tus skins de Dota 2 y cobra en saldo.') + '</p><span class="btn btn-fuchsia">' + (c ? 'Ver items' : 'Vender') + '</span></div></a>';
        }).join("") : '') +
        (window.cajaGratis && window.cajaGratis.visible() ? '<a class="svc frame gold" href="#caja-gratis"><div class="in"><span class="ico">📦</span><h3>Caja gratis</h3><p>Pon rayas.trade en tu nick de Steam y abre una caja con un inmortal.</p><span class="btn btn-yellow">Abrir mi caja</span></div></a>' : '') +
        (setsVisible() ? '<a class="svc frame' + (setsOn() ? ' gold' : '') + '" href="#sets"><div class="in">' + (setsOn() ? '' : '<span class="oculto-tag">🔒 Oculto para clientes</span>') + '<span class="ico">🎁</span><h3>Sets Caché</h3><p>Sets de cofres de Dota 2 a buen precio, con entrega por Steam.</p><span class="btn btn-yellow">Ver sets</span></div></a>' : '') +
        (VISTA_HASH.compro ? '<a class="svc frame gold" href="#compro"><div class="in"><span class="ico">💼</span><h3>Compro</h3><p>Compro inventarios de Dota 2 y cuentas con items exclusivos. Te hago una oferta por WhatsApp.</p><span class="btn btn-fuchsia">Quiero vender</span></div></a>' : '') +
        '</div></div></section>' + (window.serviciosDig ? window.serviciosDig.html() : '') + ultimosGanadoresHtml(cerradas);
      if (vista === "comprar") cargarItems();
      if (vista === "vender") cargarPrecios();
      var itemsHtml = vista === "comprar" ? comprarHtml() : vista === "vender" ? venderHtml() : '<section class="section gutter" id="' + vista + '"><div class="wrap">' +
        '<div class="sec-title"><div class="kicker">Próximamente</div><h2><span class="t1">' + (vista === "vender" ? 'Vender' : 'Comprar') + '</span> <span>items</span></h2><div class="orn">◆</div></div>' +
        (estado.secciones.items ? '' : '<p class="hint" style="text-align:center">🔒 Esta sección está oculta: solo tú (administrador) la ves. Actívala en Panel admin → Configuraciones principales.</p>') +
        '<div class="empty frame"><div class="in"><strong>Estamos preparando esta sección</strong><span>Muy pronto podrás ' + (vista === "vender" ? 'vender' : 'comprar') + ' items de Dota 2 aquí.</span></div></div>' +
        '</div></section>';
      var setsHtml = '<section class="section gutter" id="sets"><div class="wrap"><div id="setsSlot"></div></div></section>';
      var comproHtml = vista === "compro" ? comproPaginaHtml() : '', pausaHtml = vista === "rifasPausa" ? rifasPausaHtml() : '';
      var webHtml = '<section class="section gutter" id="paginas-web"><div class="wrap">' + (window.portafolioWeb ? window.portafolioWeb.html() : '') + '</div></section>';
      html = a[0] + (vista === "caja" ? '<section class="section gutter" id="caja-gratis"><div class="wrap" id="cajaSlot"></div></section>' : vista === "ofertas" ? (ofertasOn() ? '' : '<p class="hint oculto-aviso" style="text-align:center;margin:18px auto 0;max-width:760px">🔒 Ofertas está oculta: solo tú (administrador) la ves. Actívala en Panel admin → Configuración.</p>') + '<section class="section gutter" id="ofertas"><div class="wrap" id="ofertasSlot"></div></section>' : vista === "web" ? webHtml : vista === "compro" ? comproHtml : vista === "rifasPausa" ? pausaHtml : vista === "sets" ? setsHtml : vista === "rifas" ? (rifasOn() ? '' : '<p class="hint oculto-aviso" style="text-align:center;margin:18px auto 0;max-width:760px">🔒 Las rifas están ocultas: solo tú (administrador) las ves. Actívalas en Panel admin → Configuración.</p>') + b[0] : (vista === "comprar" || vista === "vender") ? itemsHtml : vista === "perfil" ? perfilPaginaHtml() : inicioHtml) + b[1];
    })();
    if (ruleta) html += modalRuleta();
    else if (modal && modal.tipo === "stock") html += stkPanelHtml();
    else if (modal) html += modalAviso();
    else if (elegirAbierto && contactos().length > 1) html += modalElegir();
    if (admin.puede && admin.itemForm) html += '<div class="itm-scrim" data-a="itCerrarForm"></div><div class="itm-box" role="dialog" aria-modal="true" aria-label="' + (admin.itemForm.id ? 'Editar item' : 'Nuevo item') + '"><button type="button" class="itm-x" data-a="itCerrarForm" aria-label="Cerrar">✕</button>' + itemFormHtml() + '</div>';
    if (admin.puede && !admin.abierto) html += barraEdicion();
    if (admin.puede && admin.abierto) html += '<div class="scrim" data-a="cerrar"></div>' + panelAdmin();
    if (!admin.puede && cuenta.modo) html += '<div class="scrim" data-a="cerrarCuenta"></div>' + panelCuenta();

    var scrollDrawer = document.querySelector(".drawer-body");
    var top = scrollDrawer ? scrollDrawer.scrollTop : 0;
    var boxPrev = document.querySelector(".itm-box"), boxTop = boxPrev ? boxPrev.scrollTop : 0;
    var atjPrev = document.querySelector(".atj-fila"), atjX = atjPrev ? atjPrev.scrollLeft : 0;   // la fila de atajos no vuelve al inicio al tocar uno
    app.innerHTML = html;
    atajosMontar(atjX);
    mkAjustar();   // si las secciones no caben junto a los botones, pasan a una segunda fila
    var mkOn = document.querySelector(".mk-nav .mk-lk.on"), mkNav = mkOn && mkOn.parentNode;   // en celular, la sección actual a la vista
    if (mkNav && mkNav.scrollWidth > mkNav.clientWidth + 2) mkNav.scrollLeft = Math.max(0, mkOn.offsetLeft - mkNav.offsetLeft - (mkNav.clientWidth - mkOn.offsetWidth) / 2);
    var boxNew = document.querySelector(".itm-box"); if (boxNew && boxTop) boxNew.scrollTop = boxTop;
    document.body.classList.toggle("itm-open", !!(admin.puede && admin.itemForm));
    montarGoogle();
    if (ruleta) { ruletaDibujar(ruleta.fin ? ruleta.rot : 0, 0); if (ruleta.fin) ruletaBrillo(); }
    document.body.classList.toggle("vivo", vivo());
    if (modal && modal.tipo === "stock") pintarStock();
    hidratarImgs();
    aplicarFotos();
    if (vista === "perfil" && cuenta.tab === "trans") pfFiltrar();
    if (window.setsCache) window.setsCache.montar(vista);
    if (window.cajaGratis) window.cajaGratis.montar(vista);
    if (window.ofertasWeb) window.ofertasWeb.montar(vista);
    var nd = document.querySelector(".drawer-body");
    if (nd && top) nd.scrollTop = top;
  }

  /* ================= Panel de administración ================= */
  function barraEdicion() {
    var estadoTxt = admin.msg ? esc(admin.msg) : (sucio ? "Cambios sin publicar · solo tú los ves" : "Todo publicado");
    return '<div class="editbar gutter" role="region" aria-label="Edición de la página"><div class="wrap">' +
      '<button type="button" class="btn ' + (admin.vivo ? 'btn-yellow' : 'btn-ghost') + ' btn-sm" data-a="toggleVivo" aria-pressed="' + admin.vivo + '">' + (admin.vivo ? '✔ Editando' : '✎ Editar página') + '</button>' +
      '<span class="estado ' + (admin.msgTipo || (sucio ? 'pend' : '')) + '" role="status">' + estadoTxt + '</span>' +
      '<span class="sp"></span>' +
      '<button type="button" class="btn btn-ghost btn-sm" data-a="admin">Más opciones</button>' +
      '<button type="button" class="btn btn-fuchsia btn-sm" data-a="publicar"' + (sucio ? '' : ' disabled') + '>Guardar y publicar</button>' +
      '</div></div>';
  }

  // Historial de movimientos: rifas (participaciones) y compras de items. Las recargas aún no se guardan en un registro que el navegador pueda leer.
  function cargarMovs() {
    var uid = uidSesion(); if (!uid || esAdmin()) return;
    // La consulta lleva la sesión del cliente: sin ella Firestore la rechaza y el historial salía siempre vacío.
    token().then(function (tk) { return fetch(BASE.replace("/documents/", "/documents:runQuery"), { method: "POST", headers: { "Content-Type": "application/json", "Authorization": "Bearer " + tk },
      body: JSON.stringify({ structuredQuery: { from: [{ collectionId: "orders" }], where: { fieldFilter: { field: { fieldPath: "uid" }, op: "EQUAL", value: { stringValue: uid } } }, limit: 100 } })
    }); }).then(function (r) { return r.ok ? r.json() : []; }).then(function (j) {
      cuenta.compras = (j || []).filter(function (x) { return x.document; }).map(function (x) {
        var f = x.document.fields || {};
        // Detalle de lo comprado: items[{name, qty, price}] del pedido.
        var its = ((f.items && f.items.arrayValue && f.items.arrayValue.values) || []).map(function (v) {
          var g = (v.mapValue && v.mapValue.fields) || {};
          var num = function (k) { return Number(g[k] && (g[k].integerValue || g[k].doubleValue) || 0); };
          return { id: g.id && g.id.stringValue || "", name: g.name && g.name.stringValue || "Item", qty: num("qty") || 1, price: num("price"), img: g.img && g.img.stringValue || "" };
        });
        var nUni = its.reduce(function (a, i) { return a + i.qty; }, 0);
        return { sets: !(f.origen && f.origen.stringValue === "items"), code: f.code && f.code.stringValue || "", n: Number(f.count && f.count.integerValue || 0) || nUni, monto: Number(f.creditos && (f.creditos.integerValue || f.creditos.doubleValue) || 0), t: f.createdAt && f.createdAt.timestampValue || "", items: its, estado: f.status && f.status.stringValue || "", tienda: f.tienda && f.tienda.stringValue || "", oferta: !!(f.oferta && f.oferta.booleanValue), entregaDesde: f.entregaDesde && f.entregaDesde.timestampValue || "" };
      }).filter(function (c) { return c.monto > 0; });
      if (vistaActual === "perfil") { render(); pfFiltrar(); }
    }).catch(function () { /* sin historial de compras */ });
    if (!TD.esLJ) llamarYape({ accion: "mias" }).then(function (j) { cuenta.recargas = j.recargas || []; if (cuenta.recargas.length && vistaActual === "perfil") { render(); pfFiltrar(); } }).catch(function () { /* sin recargas */ });
    llamarVenta({ accion: "mias" }).then(function (j) { cuenta.ventas = j.ventas || []; if (cuenta.ventas.length && vistaActual === "perfil") { render(); pfFiltrar(); } }).catch(function () { /* sin ventas */ });
  }
  /* ================= Perfil: Información personal · Transacciones · Seguridad ================= */
  var PF_TABS = [["info", "👤", "Información personal"], ["trans", "🔁", "Transacciones"], ["seg", "🔒", "Seguridad"]];
  var PF_EST = { cooldown: "En cooldown", pendiente: "Pendiente", pagado: "Por entregar", entregado: "Entregado", cancelado: "Cancelado", comprando: "Comprando", enviado: "Enviado a tu Steam", devuelto: "Devuelto a tu saldo", revisar: "En revisión" };
  var PF_PUNTO = { comprando: "curso", revisar: "curso", enviado: "entregado", devuelto: "cancelado" };   // color del punto de los estados de 🔥 Ofertas
  function pfMon(n) { return "S/ " + (Math.round(Number(n) * 100) / 100).toFixed(2); }
  // La foto del item no se guarda en el pedido: se busca en el catálogo por id (o por nombre si el id ya no existe).
  function pfImgItem(it) {
    var l = items.lista || [], b = null;
    if (it.id) b = l.filter(function (x) { return x.id === it.id; })[0];
    if (!b) b = l.filter(function (x) { return sinTildes(x.nombre) === sinTildes(it.name); })[0];
    return b ? b.img : "";
  }
  // Foto de un set comprado: la guarda el pedido. Las de LitleJacob son "img/…" (de su web) y las de Rayas "fs:img-…".
  function pfFotoSet(it, tienda) {
    var i = String(it.img || "");
    if (/^img\//.test(i) && tienda !== "rayas") return "https://litlejacob.trade/" + i;
    return i;
  }
  function pfFilas() {
    var uid = uidSesion(), filas = [];
    Object.keys(partes).forEach(function (pid) {
      (partes[pid] || []).forEach(function (x) {
        if (x.uid !== uid) return;
        var k = buscarPremio(pid); if (k < 0) return;
        var p = estado.premios[k], gan = String(p.ganador || "").trim(), est = "curso", txt = "En curso";
        if (p.estado === "cerrada" && gan) {
          var win = p.ganadorUid ? p.ganadorUid === uid : gan.toLowerCase() === String(cuenta.perfil && cuenta.perfil.nombre || "").trim().toLowerCase();
          est = win ? "entregado" : "cancelado"; txt = win ? "¡Ganaste!" : "No ganaste";
        }
        filas.push({ key: "r_" + pid + "_" + (x.creado || ""), t: x.creado || "", tipo: "rifa", titulo: "Rifa: " + p.nombre, code: "", est: est, estTxt: txt, monto: Number(x.costo) || 0,
          det: [{ nombre: p.nombre, img: p.img, qty: x.cantidad, unit: x.cantidad ? (Number(x.costo) || 0) / x.cantidad : 0, sub: Number(x.costo) || 0, unidad: x.cantidad === 1 ? "ticket" : "tickets", estTxt: txt, est: est }], tienda: "" });
      });
    });
    var VEST = { esperando: "Esperando tu trade", aceptando: "Recibiendo", pagada: "Pagada", cancelada: "Cancelada", vencida: "Vencida", fallida: "No se completó", retenida: "Retenida por Steam" };
    (cuenta.ventas || []).forEach(function (v) {
      var est = v.estado === "pagada" ? "entregado" : (v.estado === "esperando" || v.estado === "aceptando") ? "curso" : "cancelado";
      filas.push({ key: "v_" + v.code, t: v.creada, tipo: "venta", titulo: "Venta de skins", code: v.code, est: est, estTxt: VEST[v.estado] || v.estado, monto: Number(v.total) || 0, mas: v.estado === "pagada",
        det: (v.items || []).map(function (i) { return { nombre: i.name, img: "", qty: i.qty, unit: i.price, sub: i.price * i.qty, unidad: "", estTxt: VEST[v.estado] || "", est: est }; }),
        tienda: v.tienda === "litlejacob" ? "LitleJacob Store" : (v.tienda === "rayas" ? "Rayas Store" : "") });
    });
    (cuenta.recargas || []).forEach(function (r) {
      filas.push({ key: "y_" + r.id, t: r.t, tipo: "recarga", titulo: "Recarga con Yape", code: "", est: "entregado", estTxt: "Acreditada", monto: Number(r.monto) || 0, mas: true,
        det: [{ nombre: "Saldo de la tienda", img: "", qty: 1, unit: Number(r.monto) || 0, sub: Number(r.monto) || 0, unidad: "", estTxt: "Acreditada", est: "entregado" }], tienda: "" });
    });
    (cuenta.compras || []).forEach(function (c) {
      var cdTxt = c.estado === "cooldown" ? "En cooldown · lo recibes el " + cdFechaCorta({ cooldownHasta: c.entregaDesde }) : "";
      filas.push({ key: "c_" + (c.code || c.t), t: c.t, tipo: c.sets ? "sets" : "compra", titulo: c.sets ? "Compra de sets" : c.oferta ? "Compra en oferta" : "Compra de items", code: c.code || "", est: PF_PUNTO[c.estado] || c.estado || "pagado", estTxt: cdTxt || PF_EST[c.estado] || c.estado || "Pagado", monto: c.monto,
        det: (c.items || []).map(function (i) { return { nombre: i.name, img: c.sets ? pfFotoSet(i, c.tienda) : pfImgItem(i), qty: i.qty, unit: i.price, sub: i.price * i.qty, unidad: "", estTxt: cdTxt || PF_EST[c.estado] || "", est: PF_PUNTO[c.estado] || c.estado || "pagado" }; }),
        tienda: c.tienda === "litlejacob" ? "LitleJacob Store" : (c.tienda === "rayas" ? "Rayas Store" : "") });
    });
    filas.sort(function (a, b) { return String(b.t).localeCompare(String(a.t)); });
    return filas;
  }
  function pfTransHtml() {
    var filas = pfFilas(), ab = cuenta.abiertos || {};
    var tipoSel = cuenta.tTipo || "";
    var cab = '<div class="pf-tools"><div class="pf-sec-h"><h2>Transacciones</h2><p>Tus compras de items, sets, tickets de rifas y recargas. Toca una fila para ver el detalle.</p></div><div class="pf-filtros">' +
      '<select id="pf-tipo" aria-label="Tipo de transacción"><option value="">Todas</option><option value="compra"' + (tipoSel === "compra" ? " selected" : "") + '>Compras de items</option><option value="sets"' + (tipoSel === "sets" ? " selected" : "") + '>Compras de sets</option><option value="rifa"' + (tipoSel === "rifa" ? " selected" : "") + '>Rifas</option><option value="venta"' + (tipoSel === "venta" ? " selected" : "") + '>Ventas de skins</option><option value="recarga"' + (tipoSel === "recarga" ? " selected" : "") + '>Recargas</option></select>' +
      '<input id="pf-buscar" type="search" placeholder="Buscar por ID o nombre del item" autocomplete="off" value="' + esc(cuenta.tBuscar || "") + '"></div></div>';
    if (!filas.length) return cab + '<div class="pf-vacio pf-vacio-t">Todavía no tienes transacciones. Tus compras de items y tus tickets de rifas aparecerán aquí.</div>';
    var tabla = '<div class="pf-tabla" role="table"><div class="pf-th" role="row"><span>Tipo / Fecha</span><span>ID</span><span>Estado</span><span>Sistema de pago</span><span>Importe</span><span class="r">Saldo</span></div>' +
      filas.map(function (f) {
        var abierto = !!ab[f.key], q = sinTildes(f.code + " " + f.titulo + " " + f.det.map(function (d) { return d.nombre; }).join(" "));
        var det = '<div class="pf-det"><div class="pf-dh"><span>Nombre del item</span><span>Cantidad</span><span>Estado</span><span>Precio unitario</span><span class="r">Subtotal</span></div>' +
          (f.det.length ? f.det.map(function (d) {
            return '<div class="pf-dr"><span class="pf-it"><span class="pf-foto">' + (imgTag(d.img, d.nombre, "") || '<i>🎁</i>') + '</span><b>' + esc(d.nombre) + '</b></span>' +
              '<span data-l="Cantidad">' + d.qty + (d.unidad ? " " + d.unidad : "") + '</span>' +
              '<span data-l="Estado"><i class="pf-dot est-' + esc(d.est) + '"></i>' + esc(d.estTxt) + '</span>' +
              '<span data-l="Precio unitario">' + pfMon(d.unit) + '</span><span class="r" data-l="Subtotal"><b>' + pfMon(d.sub) + '</b></span></div>';
          }).join("") : '<div class="pf-dr"><span class="hint">No hay detalle guardado de esta compra.</span></div>') +
          (f.tienda ? '<div class="pf-pie">' + (f.tipo === "venta" ? 'Vendido a' : 'Comprado en') + ' <b>' + esc(f.tienda) + '</b></div>' : '') + '</div>';
        return '<div class="pf-tx' + (abierto ? ' open' : '') + '" data-tipo="' + f.tipo + '" data-q="' + esc(q) + '">' +
          '<button type="button" class="pf-row" data-a="txAbrir" data-k="' + esc(f.key) + '" aria-expanded="' + abierto + '">' +
          '<span class="c-tipo"><b>' + esc(f.titulo) + '<i class="pf-fl" aria-hidden="true">▾</i></b><small>' + (f.t ? esc(fechaHora(f.t)) : "—") + '</small></span>' +
          '<span class="c-id" data-l="ID">' + (esc(f.code) || "—") + '</span>' +
          '<span class="c-est" data-l="Estado"><i class="pf-dot est-' + esc(f.est) + '"></i>' + esc(f.estTxt) + '</span>' +
          '<span class="c-pago" data-l="Sistema de pago">' + (f.tipo === "venta" ? 'Trade de Steam' : f.tipo === "recarga" ? 'Yape' : 'Saldo') + '</span>' +
          '<span class="c-imp" data-l="Importe">' + pfMon(f.monto) + '</span>' +
          (f.tipo === "venta" || f.tipo === "recarga" ? '<span class="c-sal r' + (f.mas ? ' pos' : '') + '" data-l="Saldo">' + (f.mas ? '+' + pfMon(f.monto) : '—') + '</span></button>' : '<span class="c-sal neg r" data-l="Saldo">−' + pfMon(f.monto) + '</span></button>') + det + '</div>';
      }).join("") + '<p class="pf-nada" hidden>Ninguna transacción coincide con tu búsqueda.</p></div>';
    return cab + tabla;
  }
  // Filtra las filas sin volver a dibujar la página (así no se pierde el foco al escribir).
  function pfFiltrar() {
    var tipo = cuenta.tTipo || "", q = sinTildes(cuenta.tBuscar || "").trim(), n = 0;
    document.querySelectorAll(".pf-tx").forEach(function (el) {
      var ok = (!tipo || el.getAttribute("data-tipo") === tipo) && (!q || (el.getAttribute("data-q") || "").indexOf(q) >= 0);
      el.hidden = !ok; if (ok) n++;
    });
    var nada = document.querySelector(".pf-nada"); if (nada) nada.hidden = n > 0;
  }
  function pfInfoHtml(p) {
    return '<form class="pf-form" id="formTrade">' +
      '<div class="pf-sec-h"><h2>Información personal</h2><p>Estos datos los usamos para enviarte tus items por Steam.</p></div>' +
      '<div class="pf-grid">' +
      '<div class="field"><label for="p-nombre">Nombre de usuario</label><input id="p-nombre" maxlength="40" required value="' + esc(p.nombre) + '"></div>' +
      '<div class="field"><label for="p-email">Correo</label><input id="p-email" value="' + esc(p.email) + '" disabled></div>' +
      '<div class="field"><label for="p-wa">WhatsApp</label><input id="p-wa" inputmode="tel" maxlength="30" required value="' + esc(p.whatsapp) + '"></div>' +
      campoSteam("p-steam", p.steam) +
      '<div class="field pf-ancho"><label for="p-trade">Link de intercambio de Steam</label><input id="p-trade" inputmode="url" placeholder="https://steamcommunity.com/tradeoffer/new/?partner=…&token=…" value="' + esc(p.tradelink) + '">' +
      '<p class="hint">' + TRADE_AYUDA + '</p></div></div>' +
      (p.steam ? '' : '<p class="pf-aviso">Agrega tu ID de Steam para que podamos agregarte y enviarte tus premios.</p>') +
      (p.tradelink ? '' : '<p class="pf-aviso">Sin trade link no podemos enviarte tus items.</p>') +
      '<div class="pf-acciones"><button class="btn btn-yellow" type="submit">Guardar cambios</button><span class="hint" role="status" id="tradeMsg"></span></div></form>';
  }
  function pfSegHtml() {
    var tp = cuenta.tienePass, link = creditoHref(), v = steamVinculado(), abierta = !!cuenta.claveAbierta;
    var clave;
    if (tp === false) {
      clave = '<div class="pf-fila"><div class="pf-fila-tx"><b>Contraseña</b><span>Entras con Steam o Google y aún no tienes contraseña.</span></div>' +
        (cuenta.perfil && cuenta.perfil.email ? '<button class="btn btn-ghost btn-sm" type="button" data-a="pfCrearClave">Crear contraseña</button>' : '') + '</div>';
    } else {
      clave = '<div class="pf-fila' + (abierta ? ' open' : '') + '"><div class="pf-fila-tx"><b>Contraseña</b><span>Cámbiala cuando quieras. Te pediremos la actual.</span></div>' +
        '<button class="btn btn-ghost btn-sm" type="button" data-a="pfClaveToggle" aria-expanded="' + abierta + '">' + (abierta ? 'Cancelar' : 'Cambiar') + '</button>' +
        (abierta ? '<form class="pf-form pf-clave" id="formClave"><div class="pf-grid">' +
          '<div class="field pf-ancho"><label for="k-actual">Contraseña actual</label><input id="k-actual" type="password" autocomplete="current-password" required></div>' +
          '<div class="field"><label for="k-nueva">Nueva (mínimo 6)</label><input id="k-nueva" type="password" minlength="6" autocomplete="new-password" required></div>' +
          '<div class="field"><label for="k-repite">Repite la nueva</label><input id="k-repite" type="password" minlength="6" autocomplete="new-password" required></div></div>' +
          '<div class="pf-acciones"><button class="btn btn-yellow btn-sm" type="submit">Guardar contraseña</button><a href="#" class="hint" data-a="pfCrearClave">¿Olvidaste la actual?</a></div>' +
          '<p class="hint" role="status" id="claveMsg"></p></form>' : '') + '</div>';
    }
    return '<div class="pf-sec-h"><h2>Seguridad</h2><p>Controla cómo entras a tu cuenta.</p></div><div class="pf-lista">' + clave +
      '<div class="pf-fila"><div class="pf-fila-tx"><b>Steam</b><span>' + (v ? '✔ Vinculado (ID ' + esc(v) + '). Puedes entrar con «Entrar con Steam».' : 'Vincúlalo para entrar con un clic, sin contraseña.') + '</span></div>' +
        (v ? '' : '<button type="button" class="btn btn-ghost btn-sm" data-a="steamVincular">Vincular Steam</button>') + '</div>' +
      '<div class="pf-fila"><div class="pf-fila-tx"><b>Sesión</b><span>Cierra tu sesión en este dispositivo.</span></div><button class="btn btn-ghost btn-sm" type="button" data-a="salir">Cerrar sesión</button></div>' +
      '</div>' + (link ? '<p class="hint pf-ayuda">¿Problemas con tu cuenta? <a href="' + esc(link) + '"' + (link === "#elegir" ? ' data-a="elegir"' : ' target="_blank" rel="noopener"') + '>Escríbenos por WhatsApp</a>.</p>' : '');
  }
  var PF_RUTA = { info: "perfil", trans: "perfil/transacciones", seg: "perfil/seguridad" };
  function pfTabDeHash() {
    var h = String(location.hash || "").replace("#", "");
    return h === "perfil/transacciones" ? "trans" : h === "perfil/seguridad" ? "seg" : "info";
  }
  function pfAvatar(p) {
    var a = p && p.steamAvatar && /^https:\/\/(avatars\.(steamstatic|akamai\.steamstatic|cloudflare\.steamstatic)\.com|steamcdn-a\.akamaihd\.net)\//.test(p.steamAvatar) ? p.steamAvatar : "";
    return a ? '<img src="' + esc(a) + '" alt="" width="56" height="56">' : '<span>' + esc(String(p && p.nombre || "?").trim().charAt(0).toUpperCase() || "?") + '</span>';
  }
  // Página de perfil (#perfil, #perfil/transacciones, #perfil/seguridad): ocupa el lugar de la sección, no se superpone.
  function perfilPaginaHtml() {
    var p = cuenta.perfil, tab = pfTabDeHash(), ses = leerSesion();
    cuenta.tab = tab;
    var cuerpo;
    if (!ses) cuerpo = '<div class="pf-card pf-vacio"><b>Entra a tu cuenta para ver tu perfil.</b><div class="pf-acciones" style="justify-content:center"><button class="btn btn-yellow" type="button" data-a="entrar">Entrar</button><button class="btn btn-ghost" type="button" data-a="registro">Crear cuenta</button></div></div>';
    else if (esAdmin()) cuerpo = '<div class="pf-card pf-vacio"><b>Esta es la cuenta de administrador.</b><span>El admin no tiene perfil de cliente. Para ver un perfil, entra con una cuenta de cliente.</span><div class="pf-acciones" style="justify-content:center"><a class="btn btn-ghost" href="#inicio">Ir al inicio</a><button class="btn btn-ghost" type="button" data-a="salir">Cerrar sesión</button></div></div>';
    else if (!p) cuerpo = '<div class="pf-card pf-vacio">' + (cuenta.msg && cuenta.msgTipo === "err" ? esc(cuenta.msg) + '<div class="pf-acciones" style="justify-content:center"><button class="btn btn-yellow" type="button" data-a="pfReintentar">Reintentar</button></div>' : 'Cargando tu cuenta…') + '</div>';
    else {
      var msg = cuenta.msg ? '<p class="pf-msg ' + (cuenta.msgTipo === "err" ? "err" : "ok") + '" role="status">' + esc(cuenta.msg) + '</p>' : '';
      cuerpo = '<div class="pf-top"><div class="pf-user"><span class="pf-av">' + pfAvatar(p) + '</span><div><h1>' + esc(p.nombre || "Mi cuenta") + '</h1><small>' + esc(p.email || "") + '</small></div></div>' +
        '<div class="pf-saldo"><div><small>Saldo</small><b>S/ ' + (Math.round(p.creditos * 100) / 100).toFixed(2) + '</b></div>' + (recargaOn() ? '<button class="btn btn-fuchsia btn-sm" type="button" data-a="recargar">Recargar</button>' : '') + '</div></div>' +
        '<nav class="pf-nav" aria-label="Secciones del perfil">' + PF_TABS.map(function (t) {
          return '<a href="#' + PF_RUTA[t[0]] + '"' + (tab === t[0] ? ' class="on" aria-current="page"' : '') + '>' + (t[0] === "info" ? 'Información<span class="pf-largo"> personal</span>' : t[2]) + '</a>';
        }).join("") + '</nav>' + msg +
        '<div class="pf-card">' + (tab === "trans" ? pfTransHtml() : tab === "seg" ? pfSegHtml() : pfInfoHtml(p)) + '</div>';
    }
    return '<section class="pf-page gutter" id="perfil"><div class="wrap pf-wrap"><nav class="pf-mig" aria-label="Ruta"><a href="#inicio">Inicio</a><span aria-hidden="true">/</span><span>Mi perfil</span></nav>' + cuerpo + '</div></section>';
  }
  // ¿La cuenta tiene contraseña? Las de Steam o Google pueden no tenerla.
  function pfVerPass() {
    if (cuenta.tienePass !== undefined || cuenta.verPass) return;
    cuenta.verPass = true;
    token().then(function (tk) {
      return fetch("https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=" + encodeURIComponent(FB.apiKey), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ idToken: tk }) });
    }).then(function (r) { return r.json(); }).then(function (j) {
      var u = j && j.users && j.users[0]; if (!u) throw new Error("x");
      cuenta.tienePass = (u.providerUserInfo || []).some(function (x) { return x.providerId === "password"; });
      cuenta.emailAuth = u.email || "";
      if (vistaActual === "perfil" && pfTabDeHash() === "seg") render();
    }).catch(function () { cuenta.tienePass = true; }).then(function () { cuenta.verPass = false; });
  }
  function pfCambiarClave(actual, nueva) {
    var s = leerSesion(), em = cuenta.emailAuth || (s && s.email) || (cuenta.perfil && cuenta.perfil.email) || "";
    if (!em) return Promise.reject(new Error("EMAIL_NOT_FOUND"));
    return login(em, actual).then(function (ses) {
      return fetch("https://identitytoolkit.googleapis.com/v1/accounts:update?key=" + encodeURIComponent(FB.apiKey), {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ idToken: ses.id, password: nueva, returnSecureToken: true })
      });
    }).then(function (r) { return r.json(); }).then(function (j) {
      if (!j.idToken) throw new Error((j.error && j.error.message) || "UPDATE_FAILED");
      guardarSesion({ id: j.idToken, ref: j.refreshToken || (s && s.ref), exp: Date.now() + (Number(j.expiresIn) || 3600) * 1000 - 60000, email: em, uid: uidSesion() || (s && s.uid) });
    });
  }
  function pfEnviarClave() {
    var em = (cuenta.perfil && cuenta.perfil.email) || cuenta.emailAuth || "";
    if (!em) { cuenta.msg = "Tu cuenta no tiene un correo registrado."; cuenta.msgTipo = "err"; render(); return; }
    fetch("https://identitytoolkit.googleapis.com/v1/accounts:sendOobCode?key=" + encodeURIComponent(FB.apiKey), {
      method: "POST", headers: { "Content-Type": "application/json", "X-Firebase-Locale": "es" }, body: JSON.stringify({ requestType: "PASSWORD_RESET", email: em })
    }).then(function (r) { return r.json(); }).then(function (j) {
      if (j.error) throw new Error(j.error.message || "ERROR");
      cuenta.msg = "Te enviamos un correo a " + em + " para crear una contraseña nueva. Revisa también spam."; cuenta.msgTipo = "ok";
    }).catch(function (e) { cuenta.msg = "No se pudo enviar el correo (" + (e && e.message) + ")."; cuenta.msgTipo = "err"; }).then(function () { render(); });
  }
  function listaMisRifas() {
    var uid = uidSesion(), yo = cuenta.perfil, g = { gano: [], curso: [], perdio: [] };
    Object.keys(partes).forEach(function (pid) {
      (partes[pid] || []).forEach(function (x) {
        if (x.uid !== uid) return;
        var k = buscarPremio(pid); if (k < 0) return;
        var p = estado.premios[k], gan = String(p.ganador || "").trim(), grupo;
        if (p.estado === "oculta") return;
        if (p.estado !== "cerrada" || !gan) grupo = "curso";
        else {
          var win = p.ganadorUid ? p.ganadorUid === uid : gan.toLowerCase() === String(yo && yo.nombre || "").trim().toLowerCase();
          grupo = win ? "gano" : "perdio";
        }
        g[grupo].push({ p: p, x: x });
      });
    });
    var total = g.gano.length + g.curso.length + g.perdio.length;
    if (!total) return '<p class="hint">Aún no participas en ninguna rifa. ¡Elige una y entra! 🍀</p><button class="btn btn-yellow" type="button" data-a="cerrarCuenta">Ver rifas</button>';
    function item(grupo, it) {
      var p = it.p, x = it.x, f = p.resultado || p.cierre, fr = f ? fechaHora(f) : "";
      var tag = grupo === "gano" ? "🏆 ¡Ganaste!" : (grupo === "perdio" ? "No ganaste" : (p.estado === "cerrada" ? "⏳ Resultado pendiente" : "⏳ En curso"));
      var lineas = '<small>Entraste: ' + esc(x.creado ? fechaHora(x.creado) : "—") + ' · ' + x.cantidad + (x.cantidad === 1 ? ' ticket' : ' tickets') + ' · ' + x.costo + ' soles</small>';
      if (grupo === "curso") lineas += '<small>' + (p.cierre ? 'Cierra: ' + esc(fechaHora(p.cierre)) : 'Aún sin fecha de cierre') + '</small>';
      else lineas += '<small>Resultado: ' + (fr ? esc(fr) : 'sin fecha registrada') + '</small>' +
        '<small>Ganador: <b>' + esc(p.ganador) + '</b></small>' +
        (grupo === "gano" ? '<small class="win">El encargado te enviará el item a tu trade link de Steam.</small>' : '');
      return '<div class="mr mr-' + grupo + '"><div class="mrimg">' + (imgTag(p.img, "", "") || '') + '</div><div class="mrb"><b>' + esc(p.nombre) + '</b><span class="mrtag">' + tag + '</span>' + lineas + '</div></div>';
    }
    function bloque(grupo, titulo) {
      return g[grupo].length ? '<div class="grp"><h3>' + titulo + ' (' + g[grupo].length + ')</h3>' + g[grupo].map(function (it) { return item(grupo, it); }).join("") + '</div>' : '';
    }
    return '<div class="mrsum"><span class="s-gano"><b>' + g.gano.length + '</b>Ganadas</span><span class="s-curso"><b>' + g.curso.length + '</b>En curso</span><span class="s-perdio"><b>' + g.perdio.length + '</b>No ganadas</span></div>' +
      bloque("gano", "🏆 Ganadas") + bloque("curso", "⏳ En curso") + bloque("perdio", "No ganadas");
  }
  function panelCuenta() {
    var m = cuenta.modo, cuerpo, titulo, cabeza = "";
    var msg = '<p class="hint" role="status"' + (cuenta.msgTipo === "err" ? ' style="color:var(--danger)"' : (cuenta.msgTipo === "ok" ? ' style="color:var(--ok)"' : '')) + '>' + esc(cuenta.msg) + '</p>';
    if (m === "registro") {
      titulo = "Crear cuenta";
      cuerpo = '<form class="drawer-body form" id="formRegistro">' +
        '<p class="hint">Crea tu cuenta para recibir saldo y participar en las rifas.</p>' + btnGoogle() +
        '<div class="field"><label for="r-nombre">Nombre o apodo</label><input id="r-nombre" maxlength="40" required autocomplete="nickname"></div>' +
        campoSteam("r-steam") + '<div class="field"><label for="r-trade">Link de intercambio de Steam (trade link)</label><input id="r-trade" inputmode="url" required placeholder="https://steamcommunity.com/tradeoffer/new/?partner=…&token=…">' +
        '<p class="hint">Ahí te enviamos el item si ganas. ' + TRADE_AYUDA + '</p></div>' +
        '<div class="field"><label for="r-wa">WhatsApp</label><input id="r-wa" inputmode="tel" maxlength="20" placeholder="987 654 321" required></div>' +
        '<div class="field"><label for="r-email">Correo</label><input id="r-email" type="email" autocomplete="email" required></div>' +
        '<div class="field"><label for="r-pass">Contraseña (mínimo 6)</label><input id="r-pass" type="password" minlength="6" autocomplete="new-password" required></div>' +
        '<button class="btn btn-fuchsia" type="submit">Crear mi cuenta</button>' + msg +
        '<p class="hint">¿Ya tienes cuenta? <a href="#" data-a="entrar">Entra aquí</a></p></form>';
    } else if (m === "completar") {
      titulo = "Completa tu perfil";
      var ses0 = leerSesion() || {};
      cuerpo = '<form class="drawer-body form" id="formCompletar">' +
        '<p class="hint">' + (ses0.email ? 'Entraste con <b>' + esc(ses0.email) + '</b>, pero aún no tienes perfil en ' + esc(TD.nombre) + '.' : '¡Listo, entraste con Steam!') + ' Completa tu perfil (WhatsApp y trade link) para comprar y participar en las rifas.</p>' +
        '<div class="field"><label for="c-nombre">Nombre o apodo</label><input id="c-nombre" maxlength="40" required autocomplete="nickname"' + (steamPre && steamPre.nom ? ' value="' + esc(steamPre.nom) + '"' : '') + '></div>' +
        campoSteam("c-steam", steamPre && steamPre.sid ? steamPre.sid : "") + '<div class="field"><label for="c-trade">Link de intercambio de Steam (trade link)</label><input id="c-trade" inputmode="url" required placeholder="https://steamcommunity.com/tradeoffer/new/?partner=…&token=…">' +
        '<p class="hint">' + TRADE_AYUDA + '</p></div>' +
        '<div class="field"><label for="c-wa">WhatsApp</label><input id="c-wa" inputmode="tel" maxlength="20" placeholder="987 654 321" required></div>' +
        '<button class="btn btn-fuchsia" type="submit">Guardar mi perfil</button>' + msg +
        '<div class="grp"><button class="btn btn-ghost btn-sm" type="button" data-a="salir">Cerrar sesión</button></div></form>';
    } else if (m === "rifas") {
      titulo = "Mis rifas";
      cuerpo = '<div class="drawer-body">' + listaMisRifas() + '</div>';
    } else {
      titulo = "Entrar";
      cuerpo = '<form class="drawer-body form" id="formLogin">' + btnGoogle() +
        '<div class="field"><label for="l-email">Correo</label><input id="l-email" type="email" autocomplete="username" required></div>' +
        '<div class="field"><label for="l-pass">Contraseña</label><input id="l-pass" type="password" autocomplete="current-password" required></div>' +
        '<button class="btn btn-yellow" type="submit">Entrar</button>' + msg +
        '<p class="hint"><a href="#" data-a="olvide">¿Olvidaste tu contraseña?</a></p>' +
        '<p class="hint">¿No tienes cuenta? <a href="#" data-a="registro">Créala aquí</a></p></form>';
    }
    return '<aside class="drawer" role="dialog" aria-label="' + titulo + '">' +
      (cabeza || '<div class="drawer-head"><h2>' + titulo + '</h2><button class="btn btn-ghost btn-sm" type="button" data-a="cerrarCuenta">Cerrar</button></div>') +
      cuerpo + '</aside>';
  }

  /* ---- Usuarios (solo admin) ---- */
  function cargarUsuarios() {
    admin.uMsg = "Cargando…";
    return fsPedir("rayas_users?pageSize=300").then(function (r) {
      if (!r.ok) throw new Error(r.status === 403 ? "Falta agregar la regla de cuentas en Firebase." : "Error " + r.status);
      return r.json();
    }).then(function (j) {
      admin.usuarios = (j.documents || []).map(leerPerfilDoc).sort(function (a, b) { return ((Number(b.creditos) || 0) - (Number(a.creditos) || 0)) || a.nombre.localeCompare(b.nombre); });
      admin.uMsg = ""; render();
    }).catch(function (e) { admin.usuarios = []; admin.uMsg = e.message; render(); });
  }
  function guardarCreditos(uid, valor) {
    var u = (admin.usuarios || []).filter(function (x) { return x.uid === uid; })[0];
    if (!u) return;
    var antes = u.creditos;
    u.creditos = Math.max(0, Math.round(Number(valor) * 100) / 100); u.guardando = true; render();
    fsPedir("rayas_users/" + encodeURIComponent(uid) + "?updateMask.fieldPaths=creditos&currentDocument.exists=true", {
      method: "PATCH", body: JSON.stringify({ fields: { creditos: (u.creditos % 1 === 0 ? { integerValue: String(u.creditos) } : { doubleValue: u.creditos }) } })
    }).then(function (r) {
      if (!r.ok) throw new Error("Error " + r.status);
      u.guardando = false; u.ok = Date.now(); render();
    }).catch(function (e) { u.creditos = antes; u.guardando = false; admin.uMsg = "No se guardó: " + e.message; render(); });
  }
  function tabUsuarios() {
    if (admin.usuarios === null) { cargarUsuarios(); return '<p class="hint">Cargando usuarios…</p>'; }
    var f = admin.uFiltro.trim().toLowerCase();
    var lista = admin.usuarios.filter(function (u) { return !f || (u.nombre + " " + u.email + " " + u.whatsapp + " " + u.tradelink).toLowerCase().indexOf(f) >= 0; });
    var nc = admin.nc || {};
    var formNueva = '<div class="grp"><h3>Crear cuenta nueva</h3>' +
      '<div class="field"><label for="nc-nombre">Nombre</label><input id="nc-nombre" maxlength="60" value="' + esc(nc.nombre) + '"></div>' +
      '<div class="field"><label for="nc-email">Correo</label><input id="nc-email" type="email" autocomplete="off" value="' + esc(nc.email) + '"></div>' +
      '<div class="field"><label for="nc-pass">Contraseña (mínimo 6)</label><input id="nc-pass" type="text" autocomplete="off" value="' + esc(nc.pass) + '"></div>' +
      '<div class="field"><label for="nc-wsp">WhatsApp</label><input id="nc-wsp" inputmode="tel" placeholder="+51..." value="' + esc(nc.wsp) + '"></div>' +
      '<div class="field"><label for="nc-trade">Trade link de Steam (opcional)</label><input id="nc-trade" value="' + esc(nc.trade) + '"></div>' +
      '<div class="field"><label for="nc-cred">Saldo inicial (S/)</label><input id="nc-cred" type="number" min="0" step="1" value="' + esc(nc.cred || "0") + '"></div>' +
      '<button class="btn btn-yellow btn-sm" type="button" data-a="crearCuenta">+ Crear cuenta</button> <button class="btn btn-ghost btn-sm" type="button" data-a="crearPrueba">🧪 Crear cuenta de prueba</button>' +
      (admin.ncMsg ? '<p class="hint" style="color:var(--' + (admin.ncOk ? 'ok' : 'danger') + ')">' + esc(admin.ncMsg) + '</p>' : '') +
      '<small class="hint">Pásale al usuario su correo y contraseña. Luego puede cambiarla con "¿Olvidaste tu contraseña?".</small></div>';
    var sub = admin.subU === "crear" ? "crear" : "lista";
    var subtabs = '<div class="subtabs" role="tablist">' +
      '<button class="subtab" type="button" role="tab" data-a="subU" data-s="lista" aria-selected="' + (sub === "lista") + '">👥 Usuarios (' + admin.usuarios.length + ')</button>' +
      '<button class="subtab" type="button" role="tab" data-a="subU" data-s="crear" aria-selected="' + (sub === "crear") + '">➕ Crear cuenta</button></div>';
    if (sub === "crear") return subtabs + formNueva;
    var _tot = 0, _con = 0;
    admin.usuarios.forEach(function (u) { var c = Number(u.creditos) || 0; _tot += c; if (c > 0) _con++; });
    var statsU = '<div class="adm-stats">' +
      '<div class="adm-stat"><small>Usuarios</small><b>' + admin.usuarios.length + '</b></div>' +
      '<div class="adm-stat acc"><small>Saldo total</small><b>S/ ' + esc((_tot % 1 ? (Math.round(_tot * 100) / 100).toFixed(2) : _tot)) + '</b></div>' +
      '<div class="adm-stat"><small>Con saldo</small><b>' + _con + '</b></div></div>';
    return subtabs + statsU + '<div class="grp"><h3>Lista de usuarios</h3>' +
      '<div class="field"><label for="u-buscar">Buscar</label><input id="u-buscar" placeholder="Nombre, Steam, correo o WhatsApp" value="' + esc(admin.uFiltro) + '"></div>' +
      (admin.uMsg ? '<p class="hint" style="color:var(--danger)">' + esc(admin.uMsg) + '</p>' : '') +
      '<div class="ulist">' + (lista.length ? lista.map(function (u) {
        var id = esc(u.uid), ab = admin.uAbierto === u.uid;
        var cab = '<button type="button" class="urow-h" data-a="uAbrir" data-uid="' + id + '" aria-expanded="' + ab + '">' + avatarUsuario(u) + '<b>' + esc(u.nombre || "(sin nombre)") + '</b><span class="usal' + ((Number(u.creditos) || 0) > 0 ? '' : ' cero') + '">S/ ' + esc(u.creditos) + '</span><i>' + (ab ? "▴" : "▾") + '</i></button>';
        if (!ab) return '<div class="urow compact">' + cab + '</div>';
        return '<div class="urow open">' + cab + '<div class="t"><span>WhatsApp: ' + esc(u.whatsapp) + '</span><span>' + esc(u.email) + '</span>' +
          (tradeValido(u.tradelink) ? '<span><a href="' + esc(u.tradelink) + '" target="_blank" rel="noopener">Abrir trade link ↗</a></span>' : '<span style="color:var(--fuchsia)">Sin trade link</span>') + '</div>' +
          '<div class="ucred">' +
          '<button class="iconbtn" type="button" data-a="cred" data-uid="' + id + '" data-d="-1" aria-label="Quitar S/ 1">−</button>' +
          '<input class="credset" data-uid="' + id + '" type="number" min="0" step="0.01" inputmode="decimal" value="' + u.creditos + '" aria-label="Saldo de ' + esc(u.nombre) + '">' +
          '<button class="iconbtn" type="button" data-a="cred" data-uid="' + id + '" data-d="1" aria-label="Sumar S/ 1">+</button>' +
          '<button class="iconbtn wide" type="button" data-a="cred" data-uid="' + id + '" data-d="5">+5</button>' +
          '<button class="iconbtn wide" type="button" data-a="cred" data-uid="' + id + '" data-d="10">+10</button>' +
          '<span class="usave">' + (u.guardando ? "Guardando…" : (u.ok && Date.now() - u.ok < 4000 ? "✔ Guardado" : "")) + '</span>' +
          '</div>' +
          '<button type="button" class="btn btn-yellow btn-sm" data-a="editRapido" data-uid="' + id + '">✎ Editar datos</button>' +
          (u.uid === ADMIN_UID ? '' : (admin.delU === u.uid
            ? '<div class="hint" style="color:var(--danger)">¿Eliminar a <b>' + esc(u.nombre || u.email) + '</b> y sus participaciones? <button class="btn btn-ghost btn-sm" type="button" data-a="delUSi" data-uid="' + id + '">Sí, eliminar</button> <button class="btn btn-ghost btn-sm" type="button" data-a="delUNo">No</button></div>'
            : '<button type="button" class="btn btn-ghost btn-sm" data-a="delU" data-uid="' + id + '">🗑 Eliminar cuenta</button>')) +
          '<button type="button" class="pbtn" data-a="verFicha" data-key="u_' + id + '"><span>' + (admin.fichaU === "u_" + u.uid ? "Ocultar ficha" : "Ver ficha completa") + '</span><i>' + (admin.fichaU === "u_" + u.uid ? "▴" : "▾") + '</i></button>' +
          (admin.fichaU === "u_" + u.uid ? detalleUsuario(u.uid) : '') + '</div>';
      }).join("") : '<p class="hint">' + (f ? "Nadie coincide con la búsqueda." : "Todavía nadie se ha registrado.") + '</p>') + '</div>' +
      '<p class="hint">El saldo se guarda al instante (no hace falta "Guardar y publicar").</p>' +
      '<button class="btn btn-ghost btn-sm" type="button" data-a="recargarU">Actualizar lista</button></div>';
  }


  /* ---- Pedidos de items (solo admin) ---- */
  // 🔥 Ofertas (28/12/2026): comprando / enviado / devuelto / revisar los pone comprarOferta (el panel LIS compra solo)
  var PED_ESTADOS = [["cooldown", "🔒 En cooldown"], ["pagado", "💰 Por entregar"], ["entregado", "✅ Entregado"], ["cancelado", "✖ Cancelado"], ["comprando", "⏳ Oferta: comprando"], ["enviado", "🔥 Oferta enviada"], ["revisar", "⚠ Oferta: revisar"], ["devuelto", "↩ Oferta devuelta"]];
  function leerPedidoDoc(d) {
    var f = d.fields || {}, sv = function (k) { return f[k] && f[k].stringValue || ""; }, nv = function (k) { var x = f[k]; return x ? Number(x.doubleValue !== undefined ? x.doubleValue : x.integerValue || 0) : 0; };
    var its = ((f.items && f.items.arrayValue && f.items.arrayValue.values) || []).map(function (v) {
      var m = (v.mapValue && v.mapValue.fields) || {};
      return { id: m.id && m.id.stringValue || "", nombre: m.name && m.name.stringValue || "Item", qty: Number(m.qty && (m.qty.integerValue || m.qty.doubleValue) || 1), precio: Number(m.price && (m.price.doubleValue !== undefined ? m.price.doubleValue : m.price.integerValue) || 0) };
    });
    return { id: d.name.split("/").pop(), code: sv("code") || d.name.split("/").pop(), cliente: sv("customerName"), steam: sv("steamId"), email: sv("email"), tradelink: sv("tradelink"),
      whatsapp: sv("phone"), uid: sv("uid"), correoAdmin: !!(f.correoAdmin && f.correoAdmin.booleanValue), correoCliente: !!(f.correoCliente && f.correoCliente.booleanValue), correoError: sv("correoError"), estado: sv("status") || "pagado", tienda: sv("tienda"), total: nv("total"), creditos: nv("creditos"), items: its,
      fecha: f.createdAt && f.createdAt.timestampValue ? new Date(f.createdAt.timestampValue) : null, entregaDesde: f.entregaDesde && f.entregaDesde.timestampValue || "", liberadoEn: f.liberadoEn && f.liberadoEn.timestampValue || "",
      correoLiberadoAdmin: !!(f.correoLiberadoAdmin && f.correoLiberadoAdmin.booleanValue), correoLiberadoCliente: !!(f.correoLiberadoCliente && f.correoLiberadoCliente.booleanValue), bot: leerBot(f.bot) };
  }
  /* ---- Bot de Steam (entrega automática, solo lo que apruebas) ---- */
  var BOT_EST = { aprobado: "⏳ En cola del bot", enviando: "📤 Enviando oferta…", enviada: "📨 Oferta enviada", aceptada: "✅ Aceptada por el cliente", fallida: "✖ El bot no pudo", retenida: "⏸ Retenida por Steam", cancelar: "🚫 Cancelando…", cancelada: "🚫 Cancelada" };
  function leerBot(v) {
    var m = v && v.mapValue && v.mapValue.fields; if (!m) return null;
    var sv = function (k) { return m[k] && m[k].stringValue || ""; };
    return { estado: sv("estado"), motivo: sv("motivo"), ofertaId: sv("ofertaId") };
  }
  function botVivo(p) { return !!(p.bot && /^(aprobado|enviando|enviada|cancelar|retenida)$/.test(p.bot.estado)); }
  function cargarBotEstado() {
    if (admin.cargandoBot) return; admin.cargandoBot = true;
    fsPedir("bot_estado/steam").then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); }).then(function (d) {
      var f = d.fields || {}, t = f.ultimaVez && f.ultimaVez.timestampValue ? new Date(f.ultimaVez.timestampValue).getTime() : 0;
      admin.botEst = { enLinea: !!(f.enLinea && f.enLinea.booleanValue) && Date.now() - t < 3 * 60000, hace: t, items: Number(f.items && f.items.integerValue || -1), aviso: f.aviso && f.aviso.stringValue || "" };
    }).catch(function () { admin.botEst = { enLinea: false, hace: 0, items: -1, aviso: "", nunca: true }; })
      .then(function () { admin.cargandoBot = false; render(); });
  }
  function botLineaHtml() {
    if (!admin.botEst) { cargarBotEstado(); return '<p class="hint">🤖 Revisando el bot…</p>'; }
    var b = admin.botEst;
    if (b.enLinea) return '<p class="hint">🟢 <b style="display:inline">Bot de Steam en línea</b>' + (b.items >= 0 ? ' · ' + b.items + ' items para entregar' : '') + (b.aviso ? '<br><span style="color:var(--fuchsia)">' + esc(b.aviso) + '</span>' : '') + '</p>';
    return '<p class="hint">🔴 <b style="display:inline">Bot de Steam apagado</b>' + (b.hace ? ' (última señal: ' + esc(fechaHora(b.hace)) + ')' : b.nunca ? ' (todavía no se ha conectado)' : '') + '. Puedes aprobar envíos igual: saldrán cuando se prenda.</p>';
  }
  function botPedidoHtml(p) {
    if (p.estado !== "pagado" && !(p.bot && p.bot.estado)) return "";
    var b = p.bot || {}, est = b.estado || "", h = '<div class="field" style="margin:12px 14px">' + '<label>🤖 Bot de Steam</label>';
    if (est) h += '<p class="hint"><b style="display:inline">' + esc(BOT_EST[est] || est) + '</b>' + (b.ofertaId ? ' · oferta #' + esc(b.ofertaId) : '') + (b.motivo ? '<br>' + esc(b.motivo) : '') + '</p>';
    var puedeEnviar = p.estado === "pagado" && (!est || est === "fallida" || est === "cancelada");
    if (puedeEnviar) h += tradeValido(p.tradelink) ? '<button type="button" class="btn btn-yellow btn-sm" data-a="botEnviar" data-id="' + esc(p.id) + '">' + (est ? "🔁 Reintentar con el bot" : "🤖 Enviar con el bot") + '</button><p class="hint">El bot le manda la oferta a su trade link y, cuando acepte, el pedido pasa solo a Entregado.</p>' : '<p class="hint" style="color:var(--fuchsia)">Para usar el bot, el cliente necesita un trade link válido.</p>';
    if (est === "aprobado" || est === "enviada") h += '<button type="button" class="btn btn-ghost btn-sm" data-a="botCancelar" data-id="' + esc(p.id) + '">' + (est === "enviada" ? "Cancelar la oferta" : "Sacar de la cola") + '</button>';
    return h + '</div>';
  }
  function botAccion(id, accion) {
    var p = (admin.pedidos || []).filter(function (x) { return x.id === id; })[0]; if (!p) return;
    var antes = p.bot, campos = { estado: { stringValue: accion }, motivo: { stringValue: accion === "aprobado" ? "Aprobado desde el panel." : "Cancelación pedida desde el panel." } };
    var mask = ["bot.estado", "bot.motivo"];
    if (accion === "aprobado") { campos.aprobadoEn = { timestampValue: new Date().toISOString() }; mask.push("bot.aprobadoEn", "bot.ofertaId", "bot.assetids"); }
    p.bot = { estado: accion, motivo: campos.motivo.stringValue, ofertaId: accion === "aprobado" ? "" : (antes && antes.ofertaId) || "" }; render();
    fsPedir("orders/" + encodeURIComponent(id) + "?" + mask.map(function (m) { return "updateMask.fieldPaths=" + encodeURIComponent(m); }).join("&"), {
      method: "PATCH", body: JSON.stringify({ fields: { bot: { mapValue: { fields: campos } } } })
    }).then(function (r) { if (!r.ok) throw new Error("Error " + r.status); vigilarBot(); })
      .catch(function (e) { p.bot = antes; admin.pedMsg = "No se guardó: " + e.message; render(); });
  }
  // Mientras haya envíos en curso, refresca la lista cada 10 s para ver cómo avanzan.
  function vigilarBot() {
    clearTimeout(admin.botTimer);
    admin.botTimer = setTimeout(function () {
      if (!admin.abierto || admin.tab !== "pedidos" || !(admin.pedidos || []).some(botVivo)) return;
      admin.botEst = null; cargarPedidos(); vigilarBot();
    }, 10000);
  }
  function cargarPedidos() {
    admin.pedMsg = "Cargando…"; admin.pedCargando = true;
    return token().then(function (tk) {
      return fetch(BASE.replace("/documents/", "/documents:runQuery"), { method: "POST", headers: { "Content-Type": "application/json", "Authorization": "Bearer " + tk },
        body: JSON.stringify({ structuredQuery: { from: [{ collectionId: "orders" }], where: { fieldFilter: { field: { fieldPath: "origen" }, op: "EQUAL", value: { stringValue: "items" } } }, limit: 300 } }) });
    }).then(function (r) { if (!r.ok) throw new Error(r.status === 403 ? "Firebase no te deja leer los pedidos." : "Error " + r.status); return r.json(); })
      .then(function (j) {
        admin.pedidos = (j || []).filter(function (x) { return x.document; }).map(function (x) { return leerPedidoDoc(x.document); })
          .filter(function (p) { return p.tienda !== TD.otra.id; })
          .sort(function (a, b) { return (b.fecha || 0) - (a.fecha || 0); });
        admin.pedMsg = ""; admin.pedCargando = false; render();
        if (admin.pedidos.some(botVivo)) vigilarBot();
      }).catch(function (e) { admin.pedidos = []; admin.pedMsg = e.message; admin.pedCargando = false; render(); });
  }
  function cambiarEstadoPedido(id, estado) {
    var p = (admin.pedidos || []).filter(function (x) { return x.id === id; })[0]; if (!p) return;
    var antes = p.estado; p.estado = estado; render();
    fsPedir("orders/" + encodeURIComponent(id) + "?updateMask.fieldPaths=status&updateMask.fieldPaths=updatedAt", {
      method: "PATCH", body: JSON.stringify({ fields: { status: { stringValue: estado }, updatedAt: { timestampValue: new Date().toISOString() } } })
    }).then(function (r) { if (!r.ok) throw new Error("Error " + r.status); })
      .catch(function (e) { p.estado = antes; admin.pedMsg = "No se guardó: " + e.message; render(); });
  }
  function pedClave(p) { return p.uid || p.steam || (p.cliente || "").toLowerCase(); }
  // Busca en el catálogo el item de una línea del pedido (por id; si no, por nombre).
  function itemDePedido(i) {
    var it = i.id ? itemPorId(i.id) : null;
    if (!it && i.nombre) {
      var k = sinTildes(i.nombre), cand = items.lista.filter(function (x) { return sinTildes(x.nombre) === k; });
      it = cand.filter(function (x) { return x.stock > 0; })[0] || cand[0] || null;
    }
    return it;
  }
  // Enlace de WhatsApp (agrega 51 si es un celular peruano de 9 dígitos).
  function waLink(tel) {
    var d = String(tel || "").replace(/\D/g, "");
    if (d.length === 9 && d.charAt(0) === "9") d = "51" + d;
    return d.length >= 10 && d.length <= 15 ? "https://wa.me/" + d : "";
  }
  function waHtml(tel) {
    var u = waLink(tel);
    return u ? '<a href="' + u + '" target="_blank" rel="noopener" title="Escribirle por WhatsApp">' + esc(tel) + ' ↗</a>' : esc(tel || "—");
  }
  // Línea de item del pedido: foto + nombre con enlace a su página (como se vende).
  function pedItemHtml(i, mini) {
    var it = itemDePedido(i), foto = it ? (imgTag(it.img, it.nombre, ' loading="lazy"') || "") : "";
    var tn = esc(i.qty + " × " + i.nombre);
    return '<span class="ped-it' + (mini ? ' mini' : '') + '"><span class="ped-fo">' + (foto || "🎁") + '</span>' +
      (it ? '<a class="ped-ln" href="#item/' + encodeURIComponent(it.id) + '" target="_blank" rel="noopener" title="Ver el item como se vende ↗">' + tn + ' ↗</a>' : '<span class="ped-ln">' + tn + '</span>') + '</span>';
  }
  function historialPedidosHtml(p) {
    var k = pedClave(p), todos = (admin.pedidos || []).filter(function (x) { return pedClave(x) === k; }), vivos = todos.filter(function (x) { return x.estado !== "cancelado"; });
    var gastado = vivos.reduce(function (a, x) { return a + x.total; }, 0);
    return '<div class="hist"><b>📜 Historial de compras de este cliente</b>' + (p.uid ? '<button class="iconbtn wide" type="button" data-a="informe" data-uid="' + esc(p.uid) + '">🧾 Informe completo</button>' : '') + '<small class="hint">' + vivos.length + (vivos.length === 1 ? ' compra' : ' compras') + ' · ' + fmtPrecio(gastado) + ' en total</small>' +
      todos.map(function (x) {
        var est = (PED_ESTADOS.filter(function (e) { return e[0] === x.estado; })[0] || [0, x.estado])[1], its = x.items.map(function (i) { return pedItemHtml(i, true); }).join("");
        return '<div class="histr' + (x.id === p.id ? ' cur' : '') + '"><span>' + esc(x.fecha ? x.fecha.toLocaleDateString("es-PE") : "") + ' · <b>' + esc(x.code) + '</b></span><span class="hist-its">' + its + '</span><span>' + fmtPrecio(x.total) + ' · ' + esc(est) + '</span></div>';
      }).join("") + '</div>';
  }
  function tabPedidos() {
    if (!items.cargado && !items.cargando) cargarItems();
    if (admin.pedidos === null) { cargarPedidos(); return '<p class="hint">Cargando pedidos…</p>'; }
    var fl = admin.pedFiltro || "pagado", todos = admin.pedidos;
    var cuenta = function (k) { return todos.filter(function (p) { return k === "todos" || p.estado === k; }).length; };
    var chips = [["pagado", "💰 Por entregar"], ["cooldown", "🔒 En cooldown"], ["entregado", "✅ Entregados"], ["cancelado", "✖ Cancelados"], ["enviado", "🔥 Ofertas"], ["revisar", "⚠ Revisar"], ["todos", "Todos"]].map(function (c) {
      return '<button class="subtab" type="button" role="tab" data-a="pedFiltro" data-f="' + c[0] + '" aria-selected="' + (fl === c[0]) + '">' + c[1] + ' (' + cuenta(c[0]) + ')</button>'; }).join("");
    var lista = todos.filter(function (p) { return fl === "todos" || p.estado === fl; });
    var fb = (admin.pedBusca || "").trim().toLowerCase();
    if (fb) lista = lista.filter(function (p) { return ((p.cliente || "") + " " + p.code + " " + (p.steam || "") + " " + (p.whatsapp || "") + " " + p.items.map(function (i) { return i.nombre; }).join(" ")).toLowerCase().indexOf(fb) >= 0; });
    return '<div class="subtabs" role="tablist">' + chips + '</div><div class="grp"><h3>Pedidos de items (' + lista.length + ')</h3>' +
      '<div class="field"><label for="ped-buscar">Buscar</label><input id="ped-buscar" placeholder="Cliente, código, item, Steam o WhatsApp" value="' + esc(admin.pedBusca || "") + '" autocomplete="off"></div>' +
      botLineaHtml() + (admin.pedMsg ? '<p class="hint" style="color:var(--danger)">' + esc(admin.pedMsg) + '</p>' : '') +
      '<div class="ulist">' + (lista.length ? lista.map(function (p) {
        var ab = admin.pedAbierto === p.id, n = p.items.reduce(function (a, i) { return a + i.qty; }, 0);
        var estTx = (PED_ESTADOS.filter(function (e) { return e[0] === p.estado; })[0] || [0, p.estado])[1];
        var cab = '<button type="button" class="urow-h" data-a="pedAbrir" data-id="' + esc(p.id) + '" aria-expanded="' + ab + '"><b>' + esc(p.cliente || "Sin nombre") + ' · ' + n + (n === 1 ? ' item' : ' items') + (p.estado === "cooldown" ? ' <small class="pedcd">🔒 entregar el ' + esc(cdFechaCorta({ cooldownHasta: p.entregaDesde })) + '</small>' : '') + '</b><small class="ped-est e-' + esc(p.estado) + '">' + esc(estTx) + (p.bot && p.bot.estado ? ' · ' + esc((BOT_EST[p.bot.estado] || "").split(" ")[0]) : '') + '</small><span class="usal">' + fmtPrecio(p.total) + '</span><i>' + (ab ? "▴" : "▾") + '</i></button>';
        if (!ab) return '<div class="urow compact">' + cab + '</div>';
        return '<div class="urow open">' + cab + '<div class="t"><span>Pedido <b style="display:inline">' + esc(p.code) + '</b> · ' + (p.fecha ? esc(p.fecha.toLocaleString("es-PE")) : "") + '</span>' +
          p.items.map(function (i) { return '<span class="ped-row">' + pedItemHtml(i) + '<b class="ped-pr">' + fmtPrecio(i.precio * i.qty) + '</b></span>'; }).join("") +
          '<span>ID de Steam: ' + esc(p.steam || "—") + '</span><span>WhatsApp: ' + waHtml(p.whatsapp) + '</span><span>' + esc(p.email) + '</span>' +
          (tradeValido(p.tradelink) ? '<span><a href="' + esc(p.tradelink) + '" target="_blank" rel="noopener">Abrir trade link ↗</a></span>' : '<span style="color:var(--fuchsia)">Sin trade link</span>') +
          '<span>Pagado con saldo: ' + fmtPrecio(p.creditos) + '</span>' +
          (p.entregaDesde ? '<span class="pedcd-l">🔒 ' + (p.estado === "cooldown" ? 'En cooldown de Steam: <b style="display:inline">no lo entregues todavía</b>. Se libera el <b style="display:inline">' + esc(fechaEntrega(p.entregaDesde)) + '</b>' + (enCooldown({ cooldownHasta: p.entregaDesde }) ? ' (faltan ' + esc(cdRestante({ cooldownHasta: p.entregaDesde })) + ')' : ' (ya pasó: en la próxima hora pasa solo a Por entregar)') : 'Estuvo en cooldown hasta el ' + esc(fechaEntrega(p.entregaDesde)) + (p.liberadoEn ? ' · liberado y avisado por correo' : '')) + '</span>' : '') +
          '<span>✉ Correo a ti: ' + (p.correoAdmin ? '✔ enviado' : '✖ no enviado') + ' · Correo al cliente: ' + (p.correoCliente ? '✔ enviado' : '✖ no enviado') + (p.liberadoEn ? ' · Aviso de liberación: ' + (p.correoLiberadoAdmin ? '✔ a ti' : '✖ a ti') + ' / ' + (p.correoLiberadoCliente ? '✔ al cliente' : '✖ al cliente') : '') + '</span>' +
          (p.correoError ? '<span style="color:var(--danger)">Motivo: ' + esc(p.correoError) + '</span>' : '') + '</div>' + botPedidoHtml(p) + historialPedidosHtml(p) +
          '<div class="field"><label>Estado</label><select data-a="pedEstado" data-id="' + esc(p.id) + '">' + PED_ESTADOS.map(function (e) { return '<option value="' + e[0] + '"' + (p.estado === e[0] ? ' selected' : '') + '>' + e[1] + '</option>'; }).join("") + '</select></div>' +
          (p.estado === "cancelado" ? '<p class="hint">Cancelar no devuelve el saldo solo: súmalo en Usuarios y saldo.</p>' : '') + (p.estado === "cooldown" ? '<p class="hint">Cuando el item se libere, el pedido pasa solo a <b>Por entregar</b> y les llega un correo a ti y al cliente.</p>' : '') + '</div>';
      }).join("") : '<p class="hint">No hay pedidos aquí. Cuando alguien compre un item aparecerá y te llegará un correo.</p>') + '</div>' +
      '<button class="btn btn-ghost btn-sm" type="button" data-a="pedRecargar">Actualizar lista</button></div>';
  }

  // ---------- Resumen de ventas (pedidos de items de esta tienda) ----------
  function ventasHtml(pedidos, per) {
    var ahora = new Date(), hoy0 = new Date(ahora); hoy0.setHours(0, 0, 0, 0);
    var dias = per === "hoy" ? 1 : per === "7" ? 7 : per === "30" ? 30 : 0;
    var desde = dias ? new Date(hoy0.getTime() - (dias - 1) * 864e5) : null;
    var vivos = pedidos.filter(function (p) { return p.estado !== "cancelado" && p.fecha; });
    var enPer = vivos.filter(function (p) { return !desde || p.fecha >= desde; });
    var total = enPer.reduce(function (a, p) { return a + (Number(p.total) || 0); }, 0);
    var nItems = enPer.reduce(function (a, p) { return a + p.items.reduce(function (b, i) { return b + (Number(i.qty) || 1); }, 0); }, 0);
    var porEntregar = vivos.filter(function (p) { return p.estado === "pagado" || p.estado === "cooldown"; }).length;
    var r2 = function (n) { return Math.round(n * 100) / 100; };
    var sol = function (n) { n = r2(n); return "S/ " + (n % 1 ? n.toFixed(2) : n); };
    // Comparación con el periodo anterior del mismo largo
    var comp = "";
    if (dias) {
      var desdeAnt = new Date(desde.getTime() - dias * 864e5);
      var ant = vivos.filter(function (p) { return p.fecha >= desdeAnt && p.fecha < desde; }).reduce(function (a, p) { return a + (Number(p.total) || 0); }, 0);
      if (ant > 0) { var pct = Math.round((total - ant) / ant * 100); comp = '<em class="ven-var ' + (pct >= 0 ? 'sube' : 'baja') + '">' + (pct >= 0 ? '▲ ' : '▼ ') + Math.abs(pct) + '% vs. periodo anterior</em>'; }
      else if (total > 0) comp = '<em class="ven-var sube">▲ nuevo (antes S/ 0)</em>';
    }
    var chips = [["hoy", "Hoy"], ["7", "7 días"], ["30", "30 días"], ["todo", "Todo"]].map(function (c) {
      return '<button class="subtab" type="button" role="tab" data-a="venPer" data-p="' + c[0] + '" aria-selected="' + (per === c[0]) + '">' + c[1] + '</button>';
    }).join("");
    var stats = '<div class="adm-stats ven-stats">' +
      '<div class="adm-stat acc"><small>Ventas</small><b>' + sol(total) + '</b>' + comp + '</div>' +
      '<div class="adm-stat"><small>Pedidos</small><b>' + enPer.length + '</b></div>' +
      '<div class="adm-stat"><small>Ticket promedio</small><b>' + (enPer.length ? sol(total / enPer.length) : "—") + '</b></div>' +
      '<div class="adm-stat"><small>Items vendidos</small><b>' + nItems + '</b></div>' +
      '<div class="adm-stat"><small>Por entregar</small><b>' + porEntregar + '</b></div></div>';
    // Gráfico por día
    var nDias = dias === 1 ? 14 : (dias || 30), barras = [], max = 0;
    for (var k = nDias - 1; k >= 0; k--) {
      var d0 = new Date(hoy0.getTime() - k * 864e5), d1 = new Date(d0.getTime() + 864e5);
      var v = vivos.filter(function (p) { return p.fecha >= d0 && p.fecha < d1; }).reduce(function (a, p) { return a + (Number(p.total) || 0); }, 0);
      barras.push({ d: d0, v: r2(v) }); if (v > max) max = v;
    }
    var etq = function (d) { return d.toLocaleDateString("es-PE", { day: "numeric", month: "short" }); };
    var graf = '<div class="ven-chart" role="img" aria-label="Ventas por día">' + barras.map(function (b, i) {
      var h = max ? Math.max(2, Math.round(b.v / max * 100)) : 2;
      return '<div class="ven-col" title="' + esc(etq(b.d) + ': ' + sol(b.v)) + '"><span class="ven-val">' + (b.v && (nDias <= 14 || b.v === r2(max)) ? esc(sol(b.v)) : '') + '</span><span class="ven-bar' + (b.v ? '' : ' cero') + '" style="height:' + h + '%"></span><span class="ven-dia">' + (i === 0 || i === barras.length - 1 || i === Math.floor(barras.length / 2) || nDias <= 7 ? esc(etq(b.d)) : '') + '</span></div>';
    }).join("") + '</div>';
    // Más vendidos
    var mapI = {};
    enPer.forEach(function (p) { p.items.forEach(function (i) { var key = i.id || i.nombre; var o = mapI[key] || (mapI[key] = { id: i.id, nombre: i.nombre, qty: 0, ing: 0 }); o.qty += Number(i.qty) || 1; o.ing += (Number(i.precio) || 0) * (Number(i.qty) || 1); }); });
    var topI = Object.keys(mapI).map(function (k) { return mapI[k]; }).sort(function (a, b) { return b.ing - a.ing || b.qty - a.qty; }).slice(0, 5);
    var listaI = topI.length ? topI.map(function (o, n) { return '<div class="ven-row"><span class="ven-n">' + (n + 1) + '</span>' + pedItemHtml({ id: o.id, nombre: o.nombre, qty: o.qty }, true) + '<b>' + sol(o.ing) + '</b></div>'; }).join("") : '<p class="hint">Sin ventas en este periodo.</p>';
    // Mejores clientes
    var mapC = {};
    enPer.forEach(function (p) { var key = p.uid || (p.cliente || "").toLowerCase(); var o = mapC[key] || (mapC[key] = { uid: p.uid, nombre: p.cliente || "Sin nombre", n: 0, tot: 0 }); o.n++; o.tot += Number(p.total) || 0; });
    var topC = Object.keys(mapC).map(function (k) { return mapC[k]; }).sort(function (a, b) { return b.tot - a.tot; }).slice(0, 5);
    var listaC = topC.length ? topC.map(function (o, n) { return '<div class="ven-row"><span class="ven-n">' + (n + 1) + '</span><span class="ven-cli"><b>' + esc(o.nombre) + '</b><small>' + o.n + (o.n === 1 ? ' compra' : ' compras') + '</small></span><b>' + sol(o.tot) + '</b>' + (o.uid ? '<button class="iconbtn" type="button" data-a="informe" data-uid="' + esc(o.uid) + '" title="Informe de compras">🧾</button>' : '') + '</div>'; }).join("") : '<p class="hint">Sin ventas en este periodo.</p>';
    return '<div class="subtabs" role="tablist">' + chips + '</div>' + stats +
      '<div class="grp"><h3>Ventas por día</h3>' + graf + '<p class="hint">Solo pedidos de items de esta tienda (sin cancelados). Pasa el mouse o toca una barra para ver el monto.</p></div>' +
      '<div class="ven-dos"><div class="grp"><h3>🏆 Más vendidos</h3>' + listaI + '</div><div class="grp"><h3>⭐ Mejores clientes</h3>' + listaC + '</div></div>';
  }
  function tabVentas() {
    if (!items.cargado && !items.cargando) cargarItems();
    if (admin.pedidos === null || admin.pedidos === undefined) { if (!admin.pedCargando) cargarPedidos(); return '<p class="hint">Cargando ventas…</p>'; }
    return ventasHtml(admin.pedidos, admin.venPer || "30");
  }
  // ---------- Libro de Reclamaciones: lista para el admin ----------
  function recLeer(doc) {
    var f = doc.fields || {}, g = function (k) { var v = f[k]; if (!v) return ""; return v.stringValue !== undefined ? v.stringValue : v.timestampValue !== undefined ? v.timestampValue : v.booleanValue !== undefined ? v.booleanValue : v.integerValue !== undefined ? v.integerValue : v.doubleValue !== undefined ? v.doubleValue : ""; };
    var o = { id: doc.name.split("/").pop() };
    ["numero", "tienda", "tipo", "tipoDoc", "numDoc", "nombre", "domicilio", "telefono", "email", "apoderado", "bienTipo", "bien", "monto", "pedidoRef", "detalle", "pedido", "estado", "creado", "vence", "respondido"].forEach(function (k) { o[k] = g(k); });
    o.menor = g("menor") === true; o.numero = o.numero || o.id; o.estado = o.estado || "pendiente";
    return o;
  }
  function cargarReclamos() {
    admin.recCargando = true; admin.recMsg = "";
    token().then(function (tk) {
      return fetch(BASE.replace("/documents/", "/documents:runQuery"), { method: "POST", headers: { "Content-Type": "application/json", "Authorization": "Bearer " + tk }, body: JSON.stringify({ structuredQuery: { from: [{ collectionId: "reclamos" }], orderBy: [{ field: { fieldPath: "creado" }, direction: "DESCENDING" }], limit: 300 } }) });
    }).then(function (r) { if (!r.ok) throw new Error(r.status === 403 ? "Firebase todavía no te deja leer los reclamos: falta publicar la regla nueva (ver documento reclamos-panel)." : "Error " + r.status); return r.json(); })
      .then(function (j) { admin.reclamos = (j || []).filter(function (x) { return x.document; }).map(function (x) { return recLeer(x.document); }); admin.recCargando = false; render(); })
      .catch(function (e) { admin.reclamos = []; admin.recCargando = false; admin.recMsg = e.message; render(); });
  }
  // Días hábiles (lunes a viernes) que faltan hasta la fecha límite; negativo si ya venció.
  function recDiasHabiles(venceIso) {
    if (!venceIso) return null;
    var hoy = new Date(); hoy.setHours(0, 0, 0, 0);
    var v = new Date(venceIso); v.setHours(0, 0, 0, 0);
    var paso = v >= hoy ? 1 : -1, n = 0, d = new Date(hoy);
    while ((paso > 0 && d < v) || (paso < 0 && d > v)) { d.setDate(d.getDate() + paso); var w = d.getDay(); if (w !== 0 && w !== 6) n += paso; }
    return n;
  }
  function recPlazoHtml(r) {
    if (r.estado === "respondido") return '<small class="ped-est rec-est e-entregado">✔ Respondido</small>';
    if (r.estado === "archivado") return '<small class="ped-est rec-est">🗂 Archivado</small>';
    var d = recDiasHabiles(r.vence);
    if (d === null) return '<small class="ped-est rec-est e-pagado">Pendiente</small>';
    if (d < 0) return '<small class="ped-est rec-est e-vencido">⚠ Vencido hace ' + (-d) + (d === -1 ? ' día hábil' : ' días hábiles') + '</small>';
    if (d === 0) return '<small class="ped-est rec-est e-vencido">⚠ Vence hoy</small>';
    return '<small class="ped-est rec-est ' + (d <= 3 ? 'e-vencido' : 'e-pagado') + '">⏳ Quedan ' + d + (d === 1 ? ' día hábil' : ' días hábiles') + '</small>';
  }
  function recGmail(r) {
    var marca = r.tienda === "litlejacob" ? "LitleJacob Store" : "Rayas Store";
    var cuerpo = "Hola " + r.nombre + ":\n\nTe escribimos por tu " + r.tipo + " N° " + r.numero + " del Libro de Reclamaciones de " + marca + ", registrado el " + (r.creado ? new Date(r.creado).toLocaleDateString("es-PE") : "") + ".\n\nTu pedido: " + r.pedido + "\n\nNuestra respuesta:\n\n\n\nAtentamente,\n" + marca + "\nTIRAPO BUSTILLOS BRYAN DARWIN · RUC 10712504761";
    return "https://mail.google.com/mail/?view=cm&fs=1&to=" + encodeURIComponent(r.email) + "&su=" + encodeURIComponent("Respuesta a tu " + r.tipo + " N° " + r.numero + " · " + marca) + "&body=" + encodeURIComponent(cuerpo);
  }
  function recCambiarEstado(id, est) {
    var r = (admin.reclamos || []).filter(function (x) { return x.id === id; })[0]; if (!r) return;
    var antes = r.estado, ahora = new Date().toISOString();
    r.estado = est; r.guardando = true; render();
    var campos = { estado: { stringValue: est } }, mask = "updateMask.fieldPaths=estado";
    if (est === "respondido") { campos.respondido = { timestampValue: ahora }; mask += "&updateMask.fieldPaths=respondido"; }
    fsPedir("reclamos/" + encodeURIComponent(id) + "?" + mask + "&currentDocument.exists=true", { method: "PATCH", body: JSON.stringify({ fields: campos }) })
      .then(function (res) { if (!res.ok) throw new Error(res.status === 403 ? "Firebase no te deja cambiarlo: falta publicar la regla nueva." : "Error " + res.status); r.guardando = false; if (est === "respondido") r.respondido = ahora; render(); })
      .catch(function (e) { r.estado = antes; r.guardando = false; admin.recMsg = "No se guardó: " + e.message; render(); });
  }
  function tabReclamos() {
    if (admin.reclamos === undefined || admin.reclamos === null) { if (!admin.recCargando) cargarReclamos(); return '<p class="hint">Cargando reclamos…</p>'; }
    var esta = "rayas", soloEsta = admin.recTodas ? false : true;
    var base = admin.reclamos.filter(function (r) { return !soloEsta || r.tienda === esta || !r.tienda; });
    var fl = admin.recFiltro || "pendiente";
    var cuenta = function (e) { return base.filter(function (r) { return e === "todos" ? r.estado !== "archivado" : r.estado === e; }).length; };
    var urg = base.filter(function (r) { var d = recDiasHabiles(r.vence); return r.estado === "pendiente" && d !== null && d <= 3; }).length;
    var lista = base.filter(function (r) { return fl === "todos" ? r.estado !== "archivado" : r.estado === fl; });
    var chips = [["pendiente", "⏳ Pendientes"], ["respondido", "✔ Respondidos"], ["archivado", "🗂 Archivados"], ["todos", "Todos"]].map(function (c) {
      return '<button class="subtab" role="tab" type="button" data-a="recFiltro" data-f="' + c[0] + '" aria-selected="' + (fl === c[0]) + '">' + c[1] + ' (' + cuenta(c[0]) + ')</button>';
    }).join("");
    var stats = '<div class="adm-stats"><div class="adm-stat' + (cuenta("pendiente") ? ' acc' : '') + '"><small>Pendientes</small><b>' + cuenta("pendiente") + '</b></div><div class="adm-stat' + (urg ? ' acc' : '') + '"><small>Por vencer (≤ 3 días)</small><b>' + urg + '</b></div><div class="adm-stat"><small>Respondidos</small><b>' + cuenta("respondido") + '</b></div></div>';
    var filas = lista.map(function (r) {
      var ab = admin.recAbierto === r.id, id = esc(r.id);
      var cab = '<button type="button" class="urow-h" data-a="recAbrir" data-id="' + id + '" aria-expanded="' + ab + '"><b>' + esc(r.numero) + ' · ' + esc(r.tipo === "queja" ? "Queja" : "Reclamo") + ' · ' + esc(r.nombre) + '</b>' + recPlazoHtml(r) + '<i>' + (ab ? "▴" : "▾") + '</i></button>';
      if (!ab) return '<div class="urow compact">' + cab + '</div>';
      var fila = function (k, v) { return v ? '<div class="frow"><span>' + k + '</span><div>' + v + '</div></div>' : ''; };
      var det = '<div class="ficha rec-ficha">' +
        fila("Tienda", esc(r.tienda === "litlejacob" ? "LitleJacob Store" : "Rayas Store")) +
        fila("Registrado", esc(r.creado ? fechaHora(r.creado) : "—")) +
        fila("Responder antes del", esc(r.vence ? new Date(r.vence).toLocaleDateString("es-PE") : "—") + ' (15 días hábiles)') +
        (r.respondido ? fila("Respondido el", esc(fechaHora(r.respondido))) : '') +
        fila("Documento", esc(r.tipoDoc + " " + r.numDoc)) +
        fila("Correo", '<a href="mailto:' + esc(r.email) + '">' + esc(r.email) + '</a>') +
        fila("Teléfono", soloDigitos(r.telefono) ? '<a href="https://wa.me/' + esc(waNum(r.telefono)) + '" target="_blank" rel="noopener">' + esc(r.telefono) + ' ↗</a>' : esc(r.telefono)) +
        fila("Domicilio", esc(r.domicilio)) +
        (r.menor ? fila("Menor de edad", "Sí · apoderado: " + esc(r.apoderado)) : '') +
        fila(r.bienTipo === "servicio" ? "Servicio" : "Producto", esc(r.bien)) +
        fila("Monto reclamado", r.monto ? "S/ " + esc(r.monto) : "") +
        fila("Pedido / referencia", esc(r.pedidoRef)) +
        fila("Qué pasó", '<p class="rec-txt">' + esc(r.detalle) + '</p>') +
        fila("Qué pide", '<p class="rec-txt">' + esc(r.pedido) + '</p>') +
        '<div class="fbtns">' +
        '<a class="btn btn-yellow btn-sm" href="' + esc(recGmail(r)) + '" target="_blank" rel="noopener">✉ Responder por correo</a>' +
        (r.estado !== "respondido" ? '<button class="btn btn-ghost btn-sm" type="button" data-a="recEstado" data-e="respondido" data-id="' + id + '"' + (r.guardando ? ' disabled' : '') + '>✔ Marcar respondido</button>' : '<button class="btn btn-ghost btn-sm" type="button" data-a="recEstado" data-e="pendiente" data-id="' + id + '"' + (r.guardando ? ' disabled' : '') + '>↺ Volver a pendiente</button>') +
        (r.estado !== "archivado" ? '<button class="btn btn-ghost btn-sm" type="button" data-a="recEstado" data-e="archivado" data-id="' + id + '" title="Para reclamos de prueba: lo saca de la lista sin borrarlo"' + (r.guardando ? ' disabled' : '') + '>🗂 Archivar (prueba)</button>' : '') +
        '</div></div>';
      return '<div class="urow open">' + cab + det + '</div>';
    }).join("");
    return '<div class="subtabs" role="tablist">' + chips + '</div>' + stats +
      '<div class="grp"><h3>Libro de Reclamaciones</h3>' +
      '<p class="hint">Por ley tienes <b>15 días hábiles</b> para responder cada reclamo o queja al correo del cliente. Responde, y luego marca "Respondido". Los de prueba, archívalos (no se borran).</p>' +
      '<label class="rec-todas"><input type="checkbox" data-a="recTodas"' + (admin.recTodas ? ' checked' : '') + '> Ver también los de LitleJacob Store</label>' +
      (admin.recMsg ? '<p class="hint" style="color:var(--danger)">' + esc(admin.recMsg) + '</p>' : '') +
      '<div class="ulist">' + (filas || '<p class="hint">' + (fl === "pendiente" ? "🎉 No hay reclamos pendientes." : "No hay reclamos aquí.") + '</p>') + '</div>' +
      '<div class="fbtns"><button class="btn btn-ghost btn-sm" type="button" data-a="recRecargar">↻ Actualizar</button></div></div>';
  }
  var TABS_ADMIN = { bot: "🤖 Bot de Steam", setsCat: "🎁 Catálogo de sets", setsStk: "📦 Stock", setsPed: "📋 Pedidos y clientes", config: "⚙ Configuración", premios: "🎟 Premios", parts: "🎫 Participantes", mensual: "🏆 Sorteo del mes", usuarios: "👥 Usuarios y saldo", bonos: "🎁 Bonos y códigos", caja: "📦 Caja gratis", ruleta: "🎡 Ruleta de regalos", items: "🧩 Items", compras: "📥 Compras", pedidos: "🛒 Pedidos", pagina: "📝 Textos y contactos", pub: "🖼 Publicaciones", reclamos: "📕 Reclamos", ventas: "📊 Ventas", vskins: "💰 Vender skins" };
  function seccionAdmin() { var v = vistaActual; return v === "rifas" ? "rifas" : (v === "comprar" || v === "vender") ? "items" : v === "sets" ? "sets" : "inicio"; }
  function tabsDeSeccion(sc) { var l = tabsBase(sc); if (window.cajaGratis && l.indexOf("bonos") >= 0) l.splice(l.indexOf("bonos") + 1, 0, "caja"); if (window.ruletaRegalo && l.indexOf("usuarios") >= 0) l.splice(l.indexOf("usuarios") + 1, 0, "ruleta"); return l; }
  function tabsBase(sc) { return sc === "sets" ? ["setsCat", "setsStk", "setsPed"] : sc === "rifas" ? ["config", "premios", "parts", "mensual", "usuarios", "bonos", "pagina", "reclamos"] : sc === "items" ? ["config", "ventas", "items", "pedidos", "bot", "vskins", "compras", "usuarios", "bonos", "pub", "reclamos"] : ["config", "ventas", "usuarios", "bonos", "pagina", "pub", "reclamos"]; }
  /* ---- Bot de Steam (módulo compartido bot-panel.js) ---- */
  function tabBot() {
    return window.BotPanel ? window.BotPanel.html({ token: token, projectId: FB.projectId, repintar: render, acento: "#ff8a1f", modo: "compacto", url: "bot.html" })
      : '<p class="hint">Cargando el panel del bot…</p>';
  }
  function panelAdmin() {
    var sc = seccionAdmin(), lista = tabsDeSeccion(sc);
    if (lista.indexOf(admin.tab) < 0) admin.tab = lista[0];
    var nomSc = sc === "rifas" ? "Rifas" : sc === "items" ? "Compra y venta de items" : sc === "sets" ? "Sets Caché" : "General";
    var titulo = admin.editando ? (admin.editando.nuevo ? "Nuevo premio" : "Editar premio") : "Panel admin · " + nomSc;
    var cuerpo;
    if (admin.editando) cuerpo = '<div class="drawer-cnt">' + formPremio() + '</div>';
    else cuerpo = '<div class="tabs" role="tablist">' +
      lista.map(function (k) { return '<button class="tab" role="tab" type="button" data-a="tab" data-t="' + k + '" aria-selected="' + (admin.tab === k) + '">' + (k === "config" && sc === "inicio" ? "⚙ Configuraciones principales" : TABS_ADMIN[k]) + '</button>'; }).join("") +
      '</div><div class="drawer-cnt">' + (sc === "sets" ? '<div id="setsAdminSlot" data-t="' + esc(admin.tab) + '"></div>' : admin.tab === "config" ? tabConfig(sc) : admin.tab === "pagina" ? tabPagina() : (admin.tab === "usuarios" ? tabUsuarios() : admin.tab === "bonos" ? tabBonos() : admin.tab === "caja" ? window.cajaGratis.adminHtml() : admin.tab === "ruleta" ? window.ruletaRegalo.adminHtml() : (admin.tab === "items" ? tabItems() : (admin.tab === "compras" ? tabCompras() : admin.tab === "vskins" ? tabVskins() : admin.tab === "pub" ? tabPub() : admin.tab === "bot" ? tabBot() : admin.tab === "pedidos" ? tabPedidos() : admin.tab === "reclamos" ? tabReclamos() : admin.tab === "ventas" ? tabVentas() : admin.tab === "mensual" ? tabMensual() : admin.tab === "parts" ? listaParticipantes() : listaPremios())))) + '</div>';
    return '<aside class="drawer adm" role="dialog" aria-label="Panel de administración">' +
      '<div class="drawer-head"><h2>' + titulo + '</h2><div class="drawer-acts"><button class="btn btn-ghost btn-sm peligro" type="button" data-a="salir" title="Cerrar la sesión de administrador">⎋ Cerrar sesión</button><button class="btn btn-ghost btn-sm" type="button" data-a="cerrar">Cerrar panel</button></div></div>' +
      '<div class="drawer-body' + (admin.editando ? '' : ' rail') + '">' + cuerpo + '</div>' +
      (admin.editando || sc === "sets" ? '' :
        '<div class="drawer-foot">' +
        '<button class="btn btn-fuchsia" type="button" data-a="publicar"' + (sucio ? '' : ' disabled') + '>Guardar y publicar</button>' +
        '<div class="msg ' + admin.msgTipo + '" role="status">' + esc(admin.msg || (sucio ? "Tienes cambios sin publicar." : "Todo está publicado.")) + '</div>' +
        '</div>') +
      '</aside>';
  }

  function guardarUsuario(uid) {
    var u = usuarioPorUid(uid); if (!u) return;
    var nom = document.getElementById("eu-nombre").value.trim(), wa = document.getElementById("eu-wa").value.trim(), tl = document.getElementById("eu-trade").value.trim();
    if (!nom) { admin.uMsg = "El nombre no puede quedar vacío."; render(); return; }
    if (tl && !tradeValido(tl)) { admin.uMsg = "Ese trade link no parece válido."; render(); return; }
    admin.uMsg = "Guardando…"; render();
    fsPedir("rayas_users/" + encodeURIComponent(uid) + "?updateMask.fieldPaths=nombre&updateMask.fieldPaths=whatsapp&updateMask.fieldPaths=tradelink&currentDocument.exists=true", {
      method: "PATCH", body: JSON.stringify({ fields: { nombre: { stringValue: nom }, whatsapp: { stringValue: wa }, tradelink: { stringValue: tl } } })
    }).then(function (r) {
      if (!r.ok) throw new Error("Error " + r.status);
      u.nombre = nom; u.whatsapp = wa; u.tradelink = tl; admin.editU = null; admin.uMsg = ""; render();
    }).catch(function (e) { admin.uMsg = "No se guardó: " + e.message; render(); });
  }
  function quitarParticipacion(pid, uid, devolver) {
    var base = "projects/" + FB.projectId + "/databases/(default)/documents/", lista = partes[pid] || [], x = lista.filter(function (y) { return y.uid === uid; })[0];
    if (!x) { admin.quitarP = null; render(); return; }
    token().then(function (tk) {
      return fetch(BASE.replace(/documents\/$/, "documents:commit"), { method: "POST", headers: { "Content-Type": "application/json", "Authorization": "Bearer " + tk },
        body: JSON.stringify({ writes: [{ delete: base + "rayas_part/" + pid + "_" + uid }].concat(devolver ? [
          { transform: { document: base + "rayas_users/" + uid, fieldTransforms: [{ fieldPath: "creditos", increment: { integerValue: String(x.costo || 0) } }] } }
        ] : []) }) });
    }).then(function (r) {
      if (!r.ok) throw new Error("Error " + r.status);
      partes[pid] = lista.filter(function (y) { return y.uid !== uid; });
      var u = usuarioPorUid(uid); if (u && devolver) u.creditos += (x.costo || 0);
      admin.quitarP = null; admin.fichaU = null; render();
    }).catch(function (e) { admin.quitarP = null; admin.uMsg = "No se pudo quitar: " + e.message; render(); });
  }
  function waNum(n) { n = soloDigitos(n); return n.length === 9 ? "51" + n : n; }
  function usuarioPorUid(uid) { return (admin.usuarios || []).filter(function (x) { return x.uid === uid; })[0]; }
  // Pedidos de un usuario (solo admin, al abrir su ficha): cantidad, total gastado y última compra.
  function cargarPedidosU(uid) {
    admin.pedU = admin.pedU || {}; admin.pedCarg = admin.pedCarg || {}; if (admin.pedU[uid] !== undefined || admin.pedCarg[uid]) return;
    admin.pedCarg[uid] = true;
    token().then(function (tk) { return fetch(BASE.replace("/documents/", "/documents:runQuery"), { method: "POST", headers: { "Content-Type": "application/json", "Authorization": "Bearer " + tk }, body: JSON.stringify({ structuredQuery: { from: [{ collectionId: "orders" }], where: { fieldFilter: { field: { fieldPath: "uid" }, op: "EQUAL", value: { stringValue: uid } } }, limit: 200 } }) }); })
      .then(function (r) { return r.ok ? r.json() : Promise.reject(r.status); })
      .then(function (j) {
        var n = 0, total = 0, ult = "", lista = [];
        (j || []).forEach(function (x) { if (!x.document) return; var f = x.document.fields || {}, m = Number(f.creditos && (f.creditos.integerValue || f.creditos.doubleValue) || 0), t = f.createdAt && f.createdAt.timestampValue || ""; if (m > 0) { n++; total += m; if (t > ult) ult = t; } var pp = leerPedidoDoc(x.document); pp.tienda = f.tienda && f.tienda.stringValue || ""; pp.origen = f.origen && f.origen.stringValue || ""; lista.push(pp); });
        lista.sort(function (a, b) { return (b.fecha ? b.fecha.getTime() : 0) - (a.fecha ? a.fecha.getTime() : 0); });
        admin.pedU[uid] = { n: n, total: Math.round(total * 100) / 100, ult: ult, lista: lista }; render();
      }).catch(function () { admin.pedU[uid] = null; render(); });
  }
  // ---------- Informe de compras del cliente (se abre en una página aparte) ----------
  function infFotoUrl(i) {
    var it = itemDePedido(i); if (!it || !it.img) return "";
    if (/^fs:/.test(it.img)) return "";
    try { return new URL(it.img, location.href).href; } catch (e) { return ""; }
  }
  function informeHtml(u, lista) {
    var EST = { pagado: ["Por entregar", "#ffd34d"], cooldown: ["En cooldown", "#7fb8ff"], entregado: ["Entregado", "#3dd68c"], cancelado: ["Cancelado", "#9aa3b5"], pendiente: ["Pendiente", "#ffd34d"], confirmado: ["Confirmado", "#7fb8ff"] };
    var vivos = lista.filter(function (p) { return p.estado !== "cancelado"; });
    var gastado = vivos.reduce(function (a, p) { return a + (Number(p.total) || 0); }, 0);
    var nItems = vivos.reduce(function (a, p) { return a + p.items.reduce(function (b, i) { return b + (Number(i.qty) || 1); }, 0); }, 0);
    var prim = lista.length ? lista[lista.length - 1].fecha : null, ult = lista.length ? lista[0].fecha : null;
    function chip(est) { var e = EST[est] || [est, "#9aa3b5"]; return '<span class="chip" style="color:' + e[1] + ';border-color:' + e[1] + '55;background:' + e[1] + '1a">' + esc(e[0]) + '</span>'; }
    var filas = lista.map(function (p) {
      var its = p.items.map(function (i) {
        var f = infFotoUrl(i);
        return '<div class="it">' + (f ? '<img src="' + esc(f) + '" alt="" loading="lazy">' : '<span class="nofo">🎁</span>') + '<span class="itn">' + esc(i.nombre) + '</span><span class="itq">×' + (Number(i.qty) || 1) + '</span><span class="itp">' + fmtPrecio((Number(i.precio) || 0) * (Number(i.qty) || 1)) + '</span></div>';
      }).join("");
      var origen = p.origen === "manual" ? "Pedido manual" : (p.origen && p.origen !== "items" ? "Sets Caché" : "Items");
      return '<section class="ped' + (p.estado === "cancelado" ? ' can' : '') + '"><header><div><b>' + esc(p.code) + '</b><small>' + esc(p.fecha ? p.fecha.toLocaleString("es-PE") : "—") + ' · ' + esc(origen) + (p.tienda ? ' · ' + esc(p.tienda === "rayas" ? "Rayas Store" : "LitleJacob Store") : '') + '</small></div>' + chip(p.estado) + '<b class="tot">' + fmtPrecio(p.total) + '</b></header>' + (its || '<p class="sin">Sin detalle de items.</p>') + '</section>';
    }).join("");
    return '<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
      '<title>Informe de compras · ' + esc(u ? u.nombre : "Cliente") + ' · ' + esc(TD.nombre) + '</title><style>' +
      ':root{color-scheme:dark}*{box-sizing:border-box}body{margin:0;font-family:system-ui,Segoe UI,Roboto,sans-serif;background:#0b0e1c;color:#eef1f8;padding:28px 18px 60px}' +
      '.caja{max-width:860px;margin:0 auto}h1{font-size:22px;margin:0}h1 b{color:#ffd34d}.sub{color:#9aa3b5;margin:4px 0 20px;font-size:13px}' +
      '.cli{display:flex;flex-wrap:wrap;gap:8px 22px;border:1px solid rgba(255,255,255,.12);border-radius:14px;padding:14px 16px;background:rgba(255,255,255,.04);margin-bottom:14px;font-size:14px}.cli span{color:#9aa3b5}.cli b{font-weight:700}' +
      '.res{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin-bottom:22px}.res div{border:1px solid rgba(255,255,255,.12);border-radius:13px;padding:11px 13px;background:rgba(255,255,255,.05)}.res small{display:block;font-size:10.5px;font-weight:800;letter-spacing:.09em;text-transform:uppercase;color:#9aa3b5}.res b{font-size:20px}.res .acc b{color:#ffd34d}' +
      '.ped{border:1px solid rgba(255,255,255,.12);border-radius:14px;background:rgba(255,255,255,.03);margin-bottom:12px;overflow:hidden}.ped.can{opacity:.55}' +
      '.ped header{display:flex;align-items:center;gap:12px;padding:12px 16px;border-bottom:1px solid rgba(255,255,255,.1)}.ped header small{display:block;color:#9aa3b5}.ped header .tot{margin-left:auto;color:#ffd34d}' +
      '.chip{padding:3px 10px;border-radius:999px;font-size:11.5px;font-weight:800;border:1px solid}' +
      '.it{display:flex;align-items:center;gap:10px;padding:9px 16px;border-bottom:1px dashed rgba(255,255,255,.08)}.it:last-child{border-bottom:0}' +
      '.it img,.nofo{width:52px;height:35px;border-radius:6px;object-fit:cover;background:rgba(0,0,0,.4);flex:none;display:inline-flex;align-items:center;justify-content:center}' +
      '.itn{flex:1;min-width:0}.itq{color:#9aa3b5}.itp{font-variant-numeric:tabular-nums}.sin{color:#9aa3b5;padding:10px 16px;margin:0}' +
      '.pie{color:#9aa3b5;font-size:12px;margin-top:24px;text-align:center}@media print{body{background:#fff;color:#111}}' +
      '</style></head><body><div class="caja">' +
      '<h1><b>' + esc(TD.nombreMayus) + '</b> · Informe de compras</h1><p class="sub">Generado el ' + esc(new Date().toLocaleString("es-PE")) + '</p>' +
      (u ? '<div class="cli"><b>' + esc(u.nombre || "(sin nombre)") + '</b>' +
        (u.email ? '<span>✉ ' + esc(u.email) + '</span>' : '') +
        (u.whatsapp ? '<span>📱 ' + esc(u.whatsapp) + '</span>' : '') +
        (u.steam ? '<span>Steam: ' + esc(u.steam) + '</span>' : '') +
        '<span>Saldo actual: <b style="color:#3dd68c">S/ ' + esc(fmtSol(u.creditos)) + '</b></span></div>' : '') +
      '<div class="res"><div><small>Compras</small><b>' + vivos.length + '</b></div><div class="acc"><small>Total gastado</small><b>' + fmtPrecio(gastado) + '</b></div><div><small>Items comprados</small><b>' + nItems + '</b></div><div><small>Primera compra</small><b style="font-size:14px">' + esc(prim ? prim.toLocaleDateString("es-PE") : "—") + '</b></div><div><small>Última compra</small><b style="font-size:14px">' + esc(ult ? ult.toLocaleDateString("es-PE") : "—") + '</b></div></div>' +
      (filas || '<p class="sin">Este cliente todavía no tiene compras.</p>') +
      '<p class="pie">' + esc(TD.nombre) + ' · ' + esc(TD.dominio) + ' · Informe para uso del administrador</p></div></body></html>';
  }
  function abrirInforme(uid) {
    var u = usuarioPorUid(uid);
    var d = (admin.pedU || {})[uid];
    var lista = d && d.lista ? d.lista : (admin.pedidos || []).filter(function (p) { return p.uid === uid; });
    var html = informeHtml(u, lista);
    var url = URL.createObjectURL(new Blob([html], { type: "text/html" }));
    window.open(url, "_blank");
    setTimeout(function () { URL.revokeObjectURL(url); }, 60000);
  }
  function detalleUsuario(uid, ctx) {
    var u = usuarioPorUid(uid), id = esc(uid);
    if (!u) return '<div class="ficha"><p class="hint">' + (admin.usuarios === null ? "Cargando datos…" : "No se encontró el perfil de este usuario.") + '</p></div>';
    if (admin.editU === uid) {
      return '<div class="ficha"><h4>Editar datos de ' + esc(u.nombre) + '</h4>' +
        '<div class="field"><label for="eu-nombre">Nombre</label><input id="eu-nombre" maxlength="40" value="' + esc(u.nombre) + '"></div>' +
        '<div class="field"><label for="eu-wa">WhatsApp</label><input id="eu-wa" inputmode="tel" value="' + esc(u.whatsapp) + '"></div>' +
        '<div class="field"><label for="eu-trade">Trade link de Steam</label><input id="eu-trade" inputmode="url" value="' + esc(u.tradelink) + '"></div>' +
        (admin.uMsg ? '<p class="hint" style="color:var(--danger)">' + esc(admin.uMsg) + '</p>' : '') +
        '<div class="fbtns"><button class="btn btn-yellow btn-sm" type="button" data-a="guardarU" data-uid="' + id + '">Guardar</button><button class="btn btn-ghost btn-sm" type="button" data-a="cancelarU">Cancelar</button></div></div>';
    }
    var rifas = [];
    Object.keys(partes).forEach(function (pid) {
      (partes[pid] || []).forEach(function (x) {
        if (x.uid !== uid) return;
        var k = buscarPremio(pid), pr = k >= 0 ? estado.premios[k] : null;
        rifas.push('<li>' + esc(pr ? pr.nombre : (x.premioNombre || pid)) + ' · ' + x.cantidad + (x.cantidad === 1 ? ' ticket' : ' tickets') + ' · ' + x.costo + ' soles · ' + esc(x.creado ? fechaHora(x.creado) : "—") +
          (pr && pr.ganadorUid === uid ? ' · <b>🏆 ganador</b>' : '') + '</li>');
      });
    });
    var ped = (admin.pedU || {})[uid], pedHtml = ped === undefined ? "Cargando…" : (ped === null ? "No se pudo leer (revisa permisos)" : ped.n + (ped.n === 1 ? " pedido" : " pedidos") + (ped.n ? " · S/ " + ped.total + " gastados · última compra " + esc(ped.ult ? fechaHora(ped.ult) : "—") : ""));
    var tienePerfilSteam = u.steamId || u.steamAvatar || u.steamPais || u.steamPublico !== null;
    var h = '<div class="ficha"><div class="fhead">' + avatarUsuario(u, true) + '<div class="fnom"><b>' + esc(u.nombre || "(sin nombre)") + '</b>' +
      (u.steamPais ? '<small>📍 ' + esc(u.steamPais) + '</small>' : '') +
      (urlSteamOk(u.steamPerfilUrl) ? '<a href="' + esc(u.steamPerfilUrl) + '" target="_blank" rel="noopener noreferrer">Ver perfil de Steam ↗</a>' : '') + '</div>' +
      '<span class="fcred">◆ ' + fmtSol(u.creditos) + ' soles</span></div>' +
      (u.steamPublico === false ? '<p class="fpriv">🔒 Perfil de Steam privado: no se puede ver su inventario ni verificar la entrega de antemano.</p>' : '') +
      '<div class="frow"><span>Pedidos</span><div>' + pedHtml + (ped && ped.n ? ' <button class="iconbtn wide" type="button" data-a="informe" data-uid="' + id + '">🧾 Ver informe detallado</button>' : '') + '</div></div>' +
      '<div class="frow"><span>WhatsApp</span><div>' + (soloDigitos(u.whatsapp) ? '<a href="https://wa.me/' + esc(waNum(u.whatsapp)) + '" target="_blank" rel="noopener">' + esc(u.whatsapp) + ' ↗</a>' : '—') + '</div></div>' +
      '<div class="frow"><span>Correo</span><div><a href="mailto:' + esc(u.email) + '">' + esc(u.email) + '</a></div></div>' +
      '<div class="frow"><span>Trade link</span><div>' + (tradeValido(u.tradelink)
        ? '<a href="' + esc(u.tradelink) + '" target="_blank" rel="noopener">Abrir en Steam ↗</a> <button class="iconbtn wide" type="button" data-a="copiar" data-txt="' + esc(u.tradelink) + '">' + (u.copiado && Date.now() - u.copiado < 3000 ? "✔ Copiado" : "Copiar") + '</button>'
        : '<span style="color:var(--fuchsia)">Sin trade link</span>') + '</div></div>' +
      (u.steam ? '<div class="frow"><span>ID de Steam</span><div>' + esc(u.steam) + '</div></div>' : '') +
      (u.steamId && u.steamId !== u.steam ? '<div class="frow"><span>SteamID64</span><div>' + esc(u.steamId) + '</div></div>' : '') +
      '<div class="frow"><span>Registro</span><div>' + (u.creado ? esc(fechaHora(u.creado)) : "—") + '</div></div>' +
      '<div class="frow"><span>Rifas</span><div>' + (rifas.length ? '<ul class="frifas">' + rifas.join("") + '</ul>' : "Ninguna todavía") + '</div></div>';
    if (ctx && ctx.p) {
      var p = ctx.p, esGan = p.ganadorUid === uid;
      if (esGan && soloDigitos(u.whatsapp)) {
        var aviso = "¡Felicidades " + u.nombre + "! 🏆 Ganaste la rifa de " + p.nombre + " en " + TD.nombreMayus + ". Te enviaremos el item por Steam a tu trade link. ¡Gracias por participar! 🎉";
        h += '<div class="fbtns"><a class="btn btn-fuchsia btn-sm" target="_blank" rel="noopener" href="' + esc(waLinkA(waNum(u.whatsapp), aviso)) + '">Avisar al ganador por WhatsApp</a></div>';
      }
      h += '<div class="frow"><span>Tickets</span><div class="adjq"><button class="iconbtn" type="button" data-a="cantPart" data-d="-1" data-uid="' + id + '" data-id="' + esc(p.id) + '"' + ((ctx.cantidad || 1) <= 1 ? ' disabled' : '') + ' aria-label="Quitar un ticket">−</button><b>' + (ctx.cantidad || 1) + '</b><button class="iconbtn" type="button" data-a="cantPart" data-d="1" data-uid="' + id + '" data-id="' + esc(p.id) + '" aria-label="Sumar un ticket">+</button><small>Ajuste manual: no cobra ni devuelve saldo.</small></div></div>';
      var kq = p.id + "_" + uid, dq = ' data-uid="' + id + '" data-id="' + esc(p.id) + '"';
      h += '<div class="fbtns">' + (admin.quitarP === kq
        ? '<button class="btn btn-ghost btn-sm" type="button" data-a="quitarPartSi"' + dq + ' data-dev="' + (admin.quitarDev ? 1 : 0) + '">Sí, ' + (admin.quitarDev ? 'quitar y devolver ' + (ctx.costo || 0) + ' soles' : 'solo quitar (sin devolver)') + '</button><button class="btn btn-ghost btn-sm" type="button" data-a="quitarPartNo">No</button>'
        : '<button class="btn btn-ghost btn-sm" type="button" data-a="quitarPart"' + dq + ' data-dev="1">Quitar y devolver saldo</button><button class="btn btn-ghost btn-sm" type="button" data-a="quitarPart"' + dq + ' data-dev="0">Solo quitar</button>') + '</div>';
    }
    return h + '<div class="fbtns"><button class="btn btn-yellow btn-sm" type="button" data-a="editU" data-uid="' + id + '">✎ Editar datos</button></div></div>';
  }
  /* Panel admin → "🎫 Participantes": una tarjeta por rifa (foto, tickets, barra) que se abre para ver quién participa,
     su probabilidad, su ficha, agregar participantes y sortear. */
  function listaParticipantes() {
    if (!estado.premios.length) return '<div class="grp"><h3>🎫 Participantes</h3><p class="hint">Todavía no hay rifas.</p></div>';
    if (admin.usuarios === null && !admin.cargandoU) { admin.cargandoU = true; cargarUsuarios(); }
    var filtro = admin.rpFiltro || "abiertas";
    function abierta(p) { return p.estado !== "cerrada"; }
    var ps = estado.premios.filter(function (p) { return filtro === "todas" || (filtro === "abiertas" ? abierta(p) : !abierta(p)); });
    var nAb = 0, nPer = {}, nTk = 0, nSol = 0;
    estado.premios.forEach(function (p) { if (!abierta(p)) return; nAb++; (partes[p.id] || []).forEach(function (x) { nPer[x.uid || x.nombre] = 1; nTk += x.cantidad || 1; nSol += Number(x.costo) || 0; }); });
    var EST = { activa: "Abierta", proxima: "Próximamente", cerrada: "Cerrada", oculta: "Oculta" };
    var html = ps.map(function (p) {
      var l = (partes[p.id] || []).slice().sort(function (a, b) { return (b.cantidad || 1) - (a.cantidad || 1) || String(a.creado).localeCompare(String(b.creado)); });
      var pid = esc(p.id), tk = tomados(p.id), cup = num(p.cupos, 0), man = num(p.participantes, 0), on = admin.rpAbierto === p.id;
      var est = EST[p.estado] ? p.estado : "activa", sol = l.reduce(function (a, x) { return a + (Number(x.costo) || 0); }, 0);
      var pct = cup > 0 ? Math.min(100, Math.round(tk / cup * 100)) : (tk ? 100 : 0);
      var libres = (admin.usuarios || []).filter(function (u) { return !l.some(function (x) { return x.uid === u.uid; }); });
      var cab = '<button type="button" class="rp-cab" data-a="rpAbrir" data-id="' + pid + '" aria-expanded="' + on + '">' +
        '<span class="rp-img">' + (p.img ? imgTag(p.img, "") : '<i>🎁</i>') + '</span>' +
        '<span class="rp-t"><b>' + esc(p.nombre || "Premio") + '</b><small><em class="rp-est ' + est + '">' + EST[est] + '</em> S/ ' + num(p.creditos, 0) + ' por ticket' + (sol ? ' · S/ ' + sol + ' recaudado' : '') + '</small>' +
          '<span class="rp-bar' + (cup > 0 && tk >= cup ? ' full' : '') + '"><i style="width:' + pct + '%"></i></span></span>' +
        '<span class="rp-num"><b>' + tk + '</b><small>' + (cup > 0 ? '/ ' + cup + ' tickets' : 'tickets') + '</small><em>' + l.length + (l.length === 1 ? ' persona' : ' personas') + '</em></span>' +
        '<span class="rp-fl" aria-hidden="true">' + (on ? '▲' : '▼') + '</span></button>';
      if (!on) return '<div class="rp">' + cab + '</div>';
      var cuerpo = '';
      if (man > tk) cuerpo += '<p class="rp-av">⚠ La tarjeta muestra <b>' + man + '</b> tickets porque hay un número escrito a mano, pero solo <b>' + tk + '</b> son compras registradas. Solo estas entran a la ruleta. Si vendiste tickets por WhatsApp, agrégalos abajo.</p>';
      if (p.ganador) cuerpo += '<div class="rp-gan">🏆 Ganador: <b>' + esc(p.ganador) + '</b>' + (p.replay ? '<button class="btn btn-ghost btn-sm" type="button" data-a="repeticion" data-id="' + pid + '">🎬 Ver repetición</button>' : '') + '<button class="btn btn-ghost btn-sm" type="button" data-a="quitarGan" data-id="' + pid + '">Quitar ganador</button></div>';
      cuerpo += l.length ? '<div class="rp-lista">' + l.map(function (x) {
        var abierto = admin.fichaU === p.id + "_" + x.uid, gana = p.ganadorUid && p.ganadorUid === x.uid, c = x.cantidad || 1;
        return '<div class="rp-row' + (gana ? ' win' : '') + (abierto ? ' on' : '') + '"><button type="button" class="rp-p" data-a="verFicha" data-key="' + esc(p.id + "_" + x.uid) + '" aria-expanded="' + abierto + '">' +
          '<span class="rp-ini" aria-hidden="true">' + (gana ? '🏆' : esc(String(x.nombre || "?").charAt(0).toUpperCase())) + '</span>' +
          '<span class="rp-n"><b>' + esc(x.nombre || "Cliente") + '</b><small>' + esc(x.creado ? fechaHora(x.creado) : "") + (x.costo ? ' · S/ ' + x.costo : ' · agregado a mano') + '</small></span>' +
          '<span class="rp-tk">×' + c + '</span><span class="rp-pc">' + (tk ? Math.round(c / tk * 100) : 0) + '%</span><span class="rp-fl" aria-hidden="true">' + (abierto ? '▲' : '▼') + '</span></button>' +
          (abierto ? detalleUsuario(x.uid, { p: p, costo: x.costo, cantidad: x.cantidad }) : '') + '</div>';
      }).join("") + '</div>' : '<p class="hint">Todavía nadie participa en esta rifa.</p>';
      if (admin.usuarios && libres.length) cuerpo += '<div class="rp-add"><label for="add-u-' + pid + '">➕ Agregar participante <small>(no descuenta saldo)</small></label><div class="addrow"><select id="add-u-' + pid + '">' +
        libres.map(function (u) { return '<option value="' + esc(u.uid) + '">' + esc(u.nombre || u.email) + '</option>'; }).join("") +
        '</select><input id="add-q-' + pid + '" type="number" min="1" max="100" value="1" aria-label="Tickets"><button class="btn btn-ghost btn-sm" type="button" data-a="addPart" data-id="' + pid + '">Agregar</button></div>' +
        (admin.addPid === p.id && admin.addMsg ? '<p class="hint" style="color:' + (admin.addMsgOk ? 'var(--ok)' : 'var(--danger)') + '" role="status">' + esc(admin.addMsg) + '</p>' : '') + '</div>';
      if (l.length && !p.ganador) cuerpo += '<button class="btn btn-yellow rp-sort" type="button" data-a="sortear" data-id="' + pid + '">🎰 Sortear con ruleta</button>';
      return '<div class="rp on">' + cab + '<div class="rp-in">' + cuerpo + '</div></div>';
    }).join("");
    return '<div class="grp"><h3>🎫 Participantes</h3>' +
      '<div class="rp-res"><span><b>' + nAb + '</b>rifas abiertas</span><span><b>' + Object.keys(nPer).length + '</b>personas</span><span><b>' + nTk + '</b>tickets</span><span><b>S/ ' + nSol + '</b>recaudado</span></div>' +
      '<div class="rp-chips" role="group" aria-label="Filtrar rifas">' + [["abiertas", "Abiertas"], ["cerradas", "Cerradas"], ["todas", "Todas"]].map(function (f) { return '<button type="button" class="chip" data-a="rpFiltro" data-f="' + f[0] + '" aria-pressed="' + (filtro === f[0]) + '">' + f[1] + '</button>'; }).join("") + '</div>' +
      '<p class="hint">Toca una rifa para ver quién participa, su probabilidad de ganar y sortearla.</p>' +
      (html ? '<div class="rp-wrap">' + html + '</div>' : '<p class="hint">No hay rifas en este filtro.</p>') + '</div>';
  }
  function cuposLibresAdmin(pid) {
    var k = buscarPremio(pid); if (k < 0) return 100;
    var p = estado.premios[k], cupos = num(p.cupos, 0);
    return cupos > 0 ? cupos - Math.max(num(p.participantes, 0), tomados(pid)) : 100;
  }
  function guardarCantidad(pid, uid, nueva) {
    var x = (partes[pid] || []).filter(function (y) { return y.uid === uid; })[0]; if (!x || nueva < 1) return;
    if (nueva > x.cantidad && nueva - x.cantidad > cuposLibresAdmin(pid)) { admin.addPid = pid; admin.addMsg = "No hay suficientes tickets libres (quedan " + Math.max(0, cuposLibresAdmin(pid)) + "). Sube el límite de tickets del premio si quieres más."; admin.addMsgOk = false; render(); return; }
    fsPedir("rayas_part/" + encodeURIComponent(pid + "_" + uid) + "?updateMask.fieldPaths=cantidad&currentDocument.exists=true", {
      method: "PATCH", body: JSON.stringify({ fields: { cantidad: { integerValue: String(nueva) } } })
    }).then(function (r) { if (r.status === 403) throw new Error("falta publicar las reglas nuevas de rayas_part"); if (!r.ok) throw new Error("Error " + r.status); x.cantidad = nueva; render(); })
      .catch(function (e) { admin.addPid = pid; admin.addMsg = "No se guardó: " + e.message; admin.addMsgOk = false; render(); });
  }
  function eliminarUsuario(uid) {
    var base = "projects/" + FB.projectId + "/databases/(default)/documents/", ws = [];
    Object.keys(partes).forEach(function (pid) { (partes[pid] || []).forEach(function (x) { if (x.uid === uid) ws.push({ delete: base + "rayas_part/" + pid + "_" + uid }); }); });
    ws.push({ delete: base + "rayas_users/" + uid });
    admin.uMsg = "Eliminando…"; render();
    token().then(function (tk) {
      return fetch(BASE.replace(/documents\/$/, "documents:commit"), { method: "POST", headers: { "Content-Type": "application/json", "Authorization": "Bearer " + tk }, body: JSON.stringify({ writes: ws }) });
    }).then(function (r) {
      if (r.status === 403) throw new Error("Firebase no permite borrar usuarios todavía: falta la regla 'allow delete: if isAdmin();' en rayas_users.");
      if (!r.ok) throw new Error("Error " + r.status);
      admin.delU = null; admin.usuarios = null; admin.uMsg = ""; return cargarParts().catch(function () {});
    }).then(function () { render(); }).catch(function (e) { admin.delU = null; admin.uMsg = e.message; render(); });
  }
  function crearCuentaPrueba() {
    var n = ((admin.usuarios || []).filter(function (u) { return /^Prueba \d+/.test(u.nombre); }).length) + 1, r = Math.random().toString(36).slice(2, 8);
    var d = { nombre: "Prueba " + n, email: "prueba" + n + "." + r + "@" + TD.correoPrueba, pass: "Prueba-" + r + "9", wsp: "+51900000000", trade: "", cred: "100" };
    crearCuentaAdmin(d);
  }
  function crearCuentaAdmin(pre) {
    var g = function (i) { var e = document.getElementById(i); return e ? e.value.trim() : ""; };
    var d = pre || { nombre: g("nc-nombre"), email: g("nc-email").toLowerCase(), pass: document.getElementById("nc-pass") ? document.getElementById("nc-pass").value : "", wsp: g("nc-wsp"), trade: g("nc-trade"), cred: g("nc-cred") };
    admin.nc = d; admin.ncOk = false;
    var cred = Math.max(0, Math.floor(Number(d.cred) || 0));
    if (!d.nombre || !d.email || d.pass.length < 6) { admin.ncMsg = "Falta nombre, correo o la contraseña (mínimo 6 caracteres)."; render(); return; }
    if (d.trade && !tradeValido(d.trade)) { admin.ncMsg = "El trade link no es válido."; render(); return; }
    admin.ncMsg = "Creando cuenta…"; admin.ncOk = true; render();
    fetch("https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=" + encodeURIComponent(FB.apiKey), {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: d.email, password: d.pass, returnSecureToken: true })
    }).then(function (r) { return r.json(); }).then(function (j) {
      if (!j.idToken) throw new Error((j.error && j.error.message) || "SIGNUP_FAILED");
      return fetch(BASE + "rayas_users/" + encodeURIComponent(j.localId) + "?currentDocument.exists=false", {
        method: "PATCH", headers: { "Content-Type": "application/json", "Authorization": "Bearer " + j.idToken },
        body: JSON.stringify({ fields: { nombre: { stringValue: d.nombre }, whatsapp: { stringValue: d.wsp }, email: { stringValue: d.email }, tradelink: { stringValue: d.trade }, creditos: { integerValue: "0" }, creado: { timestampValue: new Date().toISOString() } } })
      }).then(function (r) {
        if (!r.ok) throw new Error("PERFIL_" + r.status);
        if (!cred) return;
        return fsPedir("rayas_users/" + encodeURIComponent(j.localId) + "?updateMask.fieldPaths=creditos&currentDocument.exists=true", { method: "PATCH", body: JSON.stringify({ fields: { creditos: { integerValue: String(cred) } } }) });
      });
    }).then(function () {
      admin.nc = null; admin.ncMsg = pre ? "✔ Cuenta de prueba creada. Correo: " + d.email + " · Contraseña: " + d.pass + " · 100 soles" : "✔ Cuenta creada: " + d.email; admin.ncOk = true; admin.usuarios = null; render();
    }).catch(function (e) {
      var m = String(e && e.message);
      admin.ncOk = false;
      admin.ncMsg = /EMAIL_EXISTS/.test(m) ? "Ese correo ya tiene cuenta." : (/WEAK_PASSWORD/.test(m) ? "Contraseña muy débil." : (/INVALID_EMAIL/.test(m) ? "Correo no válido." : (/^PERFIL_/.test(m) ? "La cuenta se creó pero falló el perfil (" + m + ")." : "No se pudo crear: " + m)));
      render();
    });
  }
  function agregarParticipante(pid) {
    var sel = document.getElementById("add-u-" + pid), qn = document.getElementById("add-q-" + pid); if (!sel || !qn) return;
    var u = usuarioPorUid(sel.value), q = Math.max(1, Math.min(100, Math.floor(Number(qn.value) || 1))), k = buscarPremio(pid); if (!u || k < 0) return;
    var pr = estado.premios[k], lib = cuposLibresAdmin(pid);
    if (q > lib) { admin.addPid = pid; admin.addMsg = lib <= 0 ? "La rifa ya está llena (" + num(pr.cupos, 0) + " tickets). Sube el límite de tickets del premio para agregar más." : "Solo quedan " + lib + " tickets libres."; admin.addMsgOk = false; render(); return; }
    admin.addPid = pid; admin.addMsg = "Agregando…"; admin.addMsgOk = true; render();
    fsPedir("rayas_part/" + encodeURIComponent(pid + "_" + u.uid) + "?currentDocument.exists=false", {
      method: "PATCH", body: JSON.stringify({ fields: { uid: { stringValue: u.uid }, nombre: { stringValue: u.nombre }, premio: { stringValue: pid }, premioNombre: { stringValue: pr.nombre }, costo: { integerValue: "0" }, cantidad: { integerValue: String(q) }, creado: { timestampValue: new Date().toISOString() } } })
    }).then(function (r) {
      if (r.status === 403) throw new Error("Firebase no lo permite: falta publicar las reglas nuevas de rayas_part (las del mensaje anterior).");
      if (r.status === 409) throw new Error("Ese usuario ya participa en esta rifa. Ajusta sus tickets en su ficha.");
      if (!r.ok) throw new Error("Error " + r.status);
      (partes[pid] = partes[pid] || []).push({ uid: u.uid, nombre: u.nombre, costo: 0, cantidad: q, creado: new Date().toISOString(), premioNombre: pr.nombre });
      admin.addMsg = "✔ " + u.nombre + " agregado con " + q + (q === 1 ? " ticket." : " tickets."); admin.addMsgOk = true; render();
    }).catch(function (e) { admin.addMsg = e.message; admin.addMsgOk = false; render(); });
  }
  function listaPremios() {
    var items = estado.premios.map(function (p, i) {
      var est = p.estado === "proxima" ? "Próximamente" : (p.estado === "cerrada" ? "Cerrada" : (p.estado === "oculta" ? "Deshabilitada (oculta)" : "Abierta"));
      return '<div class="aitem"><div class="th">' + imgTag(p.img, "") + '</div>' +
        '<div class="t"><b>' + esc(p.nombre || "Premio") + '</b><span>' + est + ' · ' + num(p.creditos, 0) + ' soles</span></div>' +
        '<div class="acts">' +
        '<button class="iconbtn" type="button" aria-label="Subir" title="Subir" data-a="subir" data-i="' + i + '"' + (i === 0 ? ' disabled' : '') + '>↑</button>' +
        '<button class="iconbtn" type="button" aria-label="Bajar" title="Bajar" data-a="bajar" data-i="' + i + '"' + (i === estado.premios.length - 1 ? ' disabled' : '') + '>↓</button>' +
        '<button class="iconbtn" type="button" aria-label="Editar" title="Editar" data-a="editar" data-i="' + i + '">✎</button>' +
        (admin.borrar === p.id
          ? '<button class="iconbtn confirm" type="button" data-a="borrarSi" data-i="' + i + '">¿Borrar?</button>'
          : '<button class="iconbtn del" type="button" aria-label="Borrar" title="Borrar" data-a="borrar" data-i="' + i + '">✕</button>') +
        '</div></div>';
    }).join("");
    return '<div class="grp"><h3>Premios</h3>' +
      (items ? '<div class="alist">' + items + '</div>' : '<p class="hint">Todavía no hay premios. Agrega el primero.</p>') +
      '<div><button class="btn btn-yellow" type="button" data-a="nuevo">+ Agregar premio</button></div>' +
      '<p class="hint" style="margin-top:14px">Para ver quién participa y sortear, ve a la pestaña <button type="button" class="lnkbtn" data-a="tab" data-t="parts">🎫 Participantes</button>.</p>' +
      '<p class="hint">Los cambios se ven al instante en tu pantalla. Los visitantes los ven cuando pulsas "Guardar y publicar".</p></div>' +
      '<div class="grp"><button class="btn btn-ghost btn-sm" type="button" data-a="salir">Cerrar sesión</button></div>';
  }

  function yapeAdminHtml() {
    var y = estado.yape || {};
    return '<div class="grp"><h3>💜 Yape para recargas' + (TD.esLJ ? ' de LitleJacob' : ' por WhatsApp') + '</h3>' +
      '<p class="hint">Sube tu QR de Yape. Los clientes que elijan <b>Yape / WhatsApp</b> lo ven al recargar (sin comisión) y te mandan la captura por WhatsApp.' +
      (TD.esLJ ? ' <b>Este Yape es solo de LitleJacob</b>: el de Rayas no cambia. Mientras no lo subas, en LitleJacob no sale la opción "Yape con QR".' : '') + '</p>' +
      (y.qr ? '<div class="yapeqr"><img data-fs="' + esc(y.qr.slice(3)) + '" alt="QR de Yape" width="160" height="160"></div>' : '<p class="hint">Aún no subes tu QR.</p>') +
      '<div class="cav"><label class="btn btn-ghost btn-sm" for="yape-file">' + (admin.subiendo === "yape" ? "Subiendo…" : (y.qr ? "Cambiar QR" : "Subir mi QR de Yape")) + '</label>' +
      '<input id="yape-file" class="yapefile" type="file" accept="image/*" hidden>' +
      (y.qr ? '<button type="button" class="btn btn-ghost btn-sm" data-a="yapeQuitar">Quitar QR</button>' : '') + '</div>' +
      '<div class="field"><label for="yape-num">Número de Yape (opcional)</label><input id="yape-num" class="y-num" inputmode="tel" maxlength="12" value="' + esc(y.numero || "") + '"></div>' +
      '<div class="field"><label for="yape-nom">A nombre de (opcional)</label><input id="yape-nom" class="y-nom" maxlength="40" value="' + esc(y.nombre || "") + '"></div>' +
      (TD.esLJ ? '' : '<div class="ya-adm">' + swCfg('y-auto', !!y.auto, '⚡ Recarga automática con Yape', 'El cliente elige cuánto, yapea un monto con céntimos (ej. S/ 50.13) al QR de la recarga automática y su saldo se suma solo cuando te llega el correo del BCP. Desde S/ 10 hasta S/ 500, 10 minutos para pagar. Necesita el script de Google en tu Gmail (ver herramientas/yape-gmail).', 'ACTIVA: el saldo se suma solo', 'APAGADA: no sale en la web') + '</div>') +
      '<p class="hint">Recuerda pulsar <b>Publicar</b> para que los clientes lo vean.</p></div>';
  }
  function swCfg(cls, on, titulo, desc, si, no) {
    return '<label class="cfg-row' + (on ? ' on' : '') + '"><span class="cfg-tx"><b>' + titulo + '</b><small>' + desc + '</small><em>' + (on ? si : no) + '</em></span>' +
      '<input type="checkbox" class="' + cls + '"' + (on ? ' checked' : '') + '><span class="cfg-sw" aria-hidden="true"></span></label>';
  }
  function correosPruebaHtml() {
    return '<div class="grp"><h3>✉️ Correos de pago</h3><p class="hint">Envía a tu correo de administrador 4 correos de ejemplo (pago confirmado y pago pendiente, con el diseño de Rayas y de LitleJacob) para ver cómo les llegan a los clientes. No cobra ni suma nada.</p>' +
      '<button type="button" class="btn btn-ghost btn-sm" data-a="probarCorreos"' + (admin.correoMsg === "Enviando…" ? ' disabled' : '') + '>Enviar correos de prueba</button>' +
      (admin.correoMsg ? '<p class="hint">' + esc(admin.correoMsg) + '</p>' : '') + '</div>';
  }
  function probarCorreos() {
    admin.correoMsg = "Enviando…"; render();
    token().then(function (tk) {
      return fetch(PAGOS.urlProbarCorreos, { method: "POST", headers: { "Content-Type": "application/json", "Authorization": "Bearer " + tk }, body: "{}" });
    }).then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { ok: r.ok, j: j }; }); })
      .then(function (x) {
        admin.correoMsg = x.ok && x.j.ok ? "✔ Enviados " + x.j.enviados + " correos a " + x.j.a + ". Revisa tu bandeja y la carpeta de spam." + (x.j.fallaron ? " Fallaron " + x.j.fallaron + ": " + x.j.error : "") : ((x.j && x.j.error) || "No se pudo enviar.");
        render();
      }).catch(function (e) { admin.correoMsg = (e && e.message === "NO_SESSION") ? "Tu sesión venció. Vuelve a entrar." : "No se pudo conectar. Intenta de nuevo."; render(); });
  }
  function tabConfig(sc) {
    var it = !!(estado.secciones && estado.secciones.items), cq = !!(estado.pagos && estado.pagos.culqi);
    return '<div class="grp cfg"><h3>' + (sc === "rifas" ? 'Configuración de rifas' : sc === "items" ? 'Configuración de compra y venta' : 'Configuraciones principales') + '</h3><p class="hint">Activa o desactiva las secciones de la página. Lo desactivado solo lo ves tú (administrador). Pulsa <b>Guardar y publicar</b> para que lo vean todos. Estas opciones son las mismas en Rayas Store y LitleJacob Store.</p>' +
      (sc === "items" ? "" : swCfg("c-rifas", rifasOn(), "🎟️ Rifas", "Sección de rifas, cómo participar, ganadores y reglas.", "VISIBLE para los clientes", "OCULTA: solo tú la ves")) +
      (sc === "rifas" || !window.ofertasWeb ? "" : swCfg("c-ofertas", ofertasOn(), "🔥 Ofertas", "Apartado de items en oferta (75 % o menos de Steam) con compra automática a su trade link.", "VISIBLE para los clientes", "OCULTA: solo tú la ves")) +
      (sc === "rifas" ? "" : swCfg("c-items", it, "🛒 Compra y venta de items", "Comprar items, Vender skins y Carrito.", "VISIBLE para los clientes", "OCULTA: solo tú la ves")) +
      (sc !== "inicio" ? "" : swCfg("c-pagos", cq, "💳 Culqi (tarjeta / Yape)", "Botón de pago en línea para recargar saldo.", "ACTIVO: pueden recargar con tarjeta o Yape", "APAGADO: solo piden saldo por WhatsApp")) +
      (sc === "rifas" || TD.esLJ ? "" : swCfg("y-auto", !!(estado.yape && estado.yape.auto), "💜 Recarga automática con Yape (solo Rayas)", "El cliente yapea un monto con céntimos al QR y su saldo se suma solo al llegar el correo del BCP. Desde S/ 10 hasta S/ 500, 10 minutos para pagar.", "ACTIVA: sale en el + de recargar", "APAGADA: no sale en la web")) +
      (sc !== "inicio" ? "" : correosPruebaHtml()) +
      (sc === "inicio" ? "" : '<p class="hint">Las demás opciones (Culqi, Yape, contactos) están en el panel de <b>Inicio</b>.</p>') +
      '</div>';
  }
  function tabPagina() {
    var T = estado.textos;
    return yapeAdminHtml() +
      (estado.contactos || []).map(function (c, k) {
      if (!esContactoDeTienda(c)) return "";   // en LitleJacob solo se edita (y se muestra) el contacto LitleJacob
      return '<div class="grp contacto-ed"><h3>Contacto ' + (k + 1) + ' · ' + esc(c.nombre || "sin nombre") + '</h3>' +
        '<div class="cav">' + avatar(c) +
        '<label class="btn btn-ghost btn-sm" for="cf-' + k + '">' + (admin.subiendo === "c" + k ? "Subiendo…" : "Subir foto") + '</label>' +
        '<input id="cf-' + k + '" class="cfile" data-i="' + k + '" type="file" accept="image/*" hidden>' +
        (c.foto ? '<button type="button" class="btn btn-ghost btn-sm" data-a="quitarFoto" data-i="' + k + '">Quitar foto</button>' : '') + '</div>' +
        '<div class="field"><label for="cn-' + k + '">Nombre</label><input id="cn-' + k + '" class="c-nombre" data-i="' + k + '" maxlength="30" value="' + esc(c.nombre) + '"></div>' +
        '<div class="field"><label for="cw-' + k + '">Número con código de país</label><input id="cw-' + k + '" class="c-num" data-i="' + k + '" inputmode="numeric" placeholder="51987654321" value="' + esc(c.numero) + '"></div>' +
        '<label class="chk"><input type="checkbox" class="c-activo" data-i="' + k + '"' + (c.activo ? ' checked' : '') + '> Activo (recibe mensajes de clientes)</label></div>';
    }).join("") +
      (admin.imgErr ? '<p class="hint" style="color:var(--danger)">' + esc(admin.imgErr) + '</p>' : '') +
      (TD.esLJ ? '<p class="hint">En LitleJacob solo sale este contacto: los botones de WhatsApp abren directo su chat. El contacto de Rayas solo se muestra en rayas.trade. Si lo desactivas, se ocultan los botones de WhatsApp en las dos tiendas. Perú: 51 + 9 dígitos.</p>'
        : '<p class="hint">Si los dos están activos, el cliente elige con quién hablar. Si solo hay uno activo, el botón abre directo su WhatsApp. Si ninguno, se ocultan los botones de recarga. En LitleJacob solo sale el contacto LitleJacob. Perú: 51 + 9 dígitos.</p>') +
      '<div class="grp"><h3>Mensajes de WhatsApp</h3>' +
      '<div class="field"><label for="f-msg1">Cuando pide saldo con cuenta</label><textarea id="f-msg1" rows="6" maxlength="600">' + esc(T.msgCredPerfil) + '</textarea></div>' +
      '<p class="hint">Usa {nombre} y {correo} para poner los datos del usuario.</p>' +
      '<div class="field"><label for="f-msg2">Cuando pide saldo sin cuenta</label><textarea id="f-msg2" rows="4" maxlength="600">' + esc(T.msgCredVisita) + '</textarea></div>' +
      '<p class="hint">Puedes usar emojis. En celular se envían tal cual; en PC se quitan solos al enviar, porque WhatsApp para Windows los daña.</p></div>' +
      '<div class="grp"><h3>Portada</h3>' +
      '<div class="field"><label for="f-titulo">Título</label><input id="f-titulo" maxlength="70" value="' + esc(T.titulo) + '"></div>' +
      '<p class="hint">Si escribes "Dota 2" en el título, sale en amarillo.</p>' +
      '<div class="field"><label for="f-sub">Texto debajo del título</label><textarea id="f-sub" maxlength="220">' + esc(T.subtitulo) + '</textarea></div></div>' +
      '<div class="grp"><h3>Reglas</h3>' +
      '<div class="field"><label for="f-reglas">Una regla por línea</label><textarea id="f-reglas" style="min-height:170px">' + esc(T.reglas.join("\n")) + '</textarea></div></div>';
  }

  function formPremio() {
    var p = admin.editando.p;
    var img = imgTag(p.img, "");
    return '<div class="form">' +
      '<div class="field"><label for="f-img">Imagen del premio (pégala con Ctrl + V)</label>' +
      '<div class="imgprev"><div class="box" id="prevBox">' + (img || 'Sin imagen') + '</div>' +
      '<p class="hint">Copia la imagen del item (clic derecho → <b>Copiar imagen</b>) o haz una captura, y pulsa <b>Ctrl + V</b>: se sube sola. También puedes pegar su link (clic derecho → Copiar dirección de imagen).</p></div>' +
      '<input id="f-img" inputmode="url" placeholder="https://… o Ctrl + V con la imagen copiada" value="' + esc(p.img) + '"></div>' +
      '<div class="field"><label for="f-nombre">Nombre del premio</label><input id="f-nombre" maxlength="80" value="' + esc(p.nombre) + '"></div>' +
      '<div class="row2">' +
      '<div class="field"><label for="f-rareza">Rareza</label><select id="f-rareza">' +
      ['', 'ARCANO', 'INMORTAL', 'LEGENDARIO', 'MÍTICO', 'RARO', 'POCO COMÚN', 'COMÚN'].map(function (r) {
        return '<option value="' + esc(r) + '"' + (String(p.rareza || "").toUpperCase() === r ? ' selected' : '') + '>' + (r || "Sin rareza") + '</option>';
      }).join("") + '</select></div>' +
      '<div class="field"><label for="f-creditos">Costo (S/)</label><input id="f-creditos" type="number" min="0" step="1" inputmode="numeric" value="' + num(p.creditos, 0) + '"></div>' +
      '</div>' +
      '<div class="field"><label for="f-desc">Descripción (opcional)</label><textarea id="f-desc" maxlength="240">' + esc(p.descripcion) + '</textarea></div>' +
      '<div class="row2">' +
      '<div class="field"><label for="f-inicio">Fecha y hora de inicio</label><input id="f-inicio" type="datetime-local" value="' + esc(aLocalInput(p.inicio)) + '"></div>' +
      '<div class="field"><label for="f-cierre">Fecha y hora de cierre</label><input id="f-cierre" type="datetime-local"' + (p.cierre ? '' : ' disabled') + ' value="' + esc(aLocalInput(p.cierre)) + '"></div>' +
      '</div>' +
      '<label class="chk"><input type="checkbox" id="f-hasta"' + (p.cierre ? '' : ' checked') + '> Sin fecha: cerrar solo cuando se agoten los tickets</label>' +
      '<p class="hint">Inicio: si lo dejas vacío, la rifa empieza cuando publiques. La rifa se abre y se cierra sola en esas horas.</p>' +
      '<div class="row2">' +
      '<div class="field"><label for="f-estado">Estado</label><select id="f-estado">' +
      [['activa', 'Abierta'], ['proxima', 'Próximamente'], ['cerrada', 'Cerrada'], ['oculta', 'Deshabilitada (oculta)']].map(function (o) {
        return '<option value="' + o[0] + '"' + ((p.estado || "activa") === o[0] ? ' selected' : '') + '>' + o[1] + '</option>';
      }).join("") + '</select></div>' +
      '<div class="field"><label for="f-cupos">Tickets (0 = sin límite)</label><input id="f-cupos" type="number" min="0" step="1" inputmode="numeric" value="' + num(p.cupos, 0) + '"></div>' +
      '</div>' +
      '<div class="row2">' +
      '<div class="field"><label for="f-part">Tickets ya vendidos (manual)</label><input id="f-part" type="number" min="0" step="1" inputmode="numeric" value="' + num(p.participantes, 0) + '"></div>' +
      '<div class="field"><label for="f-max">Máx. tickets por persona (0 = sin límite)</label><input id="f-max" type="number" min="0" step="1" inputmode="numeric" value="' + num(p.maxPorUsuario, 0) + '"></div>' +
      '</div>' +
      '<div class="field"><label for="f-ganador">Ganador (al cerrar)</label><input id="f-ganador" maxlength="60" placeholder="Nombre o usuario de Steam" value="' + esc(p.ganador) + '"></div>' +
      '<p class="hint" id="formErr" style="color:var(--danger)"></p>' +
      '<div style="display:flex;gap:10px;flex-wrap:wrap"><button class="btn btn-yellow" type="button" data-a="listo">Listo</button>' +
      '<button class="btn btn-ghost" type="button" data-a="cancelar">Cancelar</button></div>' +
      '</div>';
  }

  function leerForm() {
    if (!admin.editando) return;
    var p = admin.editando.p;
    var v = function (id) { var el = document.getElementById(id); return el ? el.value : null; };
    if (v("f-img") !== null) p.img = v("f-img").trim();
    if (v("f-nombre") !== null) p.nombre = v("f-nombre").trim();
    if (v("f-rareza") !== null) p.rareza = v("f-rareza");
    if (v("f-creditos") !== null) p.creditos = num(v("f-creditos"), 0);
    if (v("f-desc") !== null) p.descripcion = v("f-desc").trim();
    if (v("f-estado") !== null) p.estado = v("f-estado");
    if (v("f-inicio") !== null) { var ci = v("f-inicio"); var di = ci ? new Date(ci) : null; p.inicio = di && isFinite(di.getTime()) ? di.toISOString() : ""; }
    var hastaEl = document.getElementById("f-hasta");
    if (hastaEl && hastaEl.checked) p.cierre = "";
    else if (v("f-cierre") !== null) { var c = v("f-cierre"); var d = c ? new Date(c) : null; p.cierre = d && isFinite(d.getTime()) ? d.toISOString() : ""; }
    if (v("f-part") !== null) p.participantes = num(v("f-part"), 0);
    if (v("f-max") !== null) p.maxPorUsuario = num(v("f-max"), 0);
    if (v("f-cupos") !== null) { p.cupos = num(v("f-cupos"), 0); var tk = tomados(p.id); if (p.cupos > 0 && p.cupos < tk) { p.cupos = tk; admin.msg = "Ya hay " + tk + " tickets tomados; el límite no puede ser menor."; admin.msgTipo = "err"; } }
    if (v("f-ganador") !== null) p.ganador = v("f-ganador").trim();
  }

  function marcarSucio() {
    sucio = JSON.stringify(estado) !== JSON.stringify(publicado);
    admin.msg = ""; admin.msgTipo = "";
  }

  function actualizarPie() {
    var foot = document.querySelector(".drawer-foot") || document.createElement("div");
    var btn = foot.querySelector('[data-a="publicar"]');
    if (btn) btn.disabled = !sucio;
    var msg = foot.querySelector(".msg");
    if (msg) { msg.className = "msg"; msg.textContent = sucio ? "Tienes cambios sin publicar." : "Todo está publicado."; }
    var eb = document.querySelector(".editbar");
    if (eb) {
      var pb = eb.querySelector('[data-a="publicar"]'); if (pb) pb.disabled = !sucio;
      var es = eb.querySelector(".estado"); if (es) { es.className = "estado" + (sucio ? " pend" : ""); es.textContent = sucio ? "Cambios sin publicar · solo tú los ves" : "Todo publicado"; }
    }
  }

  function publicar() {
    admin.msg = "Publicando…"; admin.msgTipo = ""; render();
    estado.textos.reglas = estado.textos.reglas.filter(function (x) { return x && x.trim(); });
    estado.premios.forEach(function (p) { if (p.estado !== "cerrada" && p.estado !== "oculta" && !p.inicio) p.inicio = new Date().toISOString(); });
    var copia = clone(estado);
    token().then(function (tk) {
      return fetch(DOC_URL + "?updateMask.fieldPaths=json&updateMask.fieldPaths=actualizado" + (estadoVersion ? "&currentDocument.updateTime=" + encodeURIComponent(estadoVersion) : ""), {
        method: "PATCH",
        headers: { "Content-Type": "application/json", "Authorization": "Bearer " + tk },
        body: JSON.stringify({ fields: { json: { stringValue: JSON.stringify(marcaAlPublicar(clone(copia))) }, actualizado: { timestampValue: new Date().toISOString() } } })
      });
    }).then(function (r) {
      if (r.status === 401 || r.status === 403) throw new Error("PERM");
      if (r.status === 400 || r.status === 409 || r.status === 412) return r.json().catch(function () { return {}; }).then(function (j) { throw new Error(/FAILED_PRECONDITION|ABORTED/.test(JSON.stringify(j)) ? "VIEJA" : "HTTP " + r.status); });
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.json().catch(function () { return {}; }).then(function (d) { if (d && d.updateTime) estadoVersion = d.updateTime; });
    }).then(function () {
      publicado = copia; sucio = false;
      admin.msg = "Publicado. Ya lo ven todos los visitantes."; admin.msgTipo = "ok"; render();
    }).catch(function (e) {
      var m = e && e.message;
      if (m === "NO_SESSION") { admin.msg = "Tu sesión venció. Vuelve a entrar."; admin.puede = false; admin.abierto = false; cuenta.modo = "login"; }
      else if (m === "PERM") { admin.msg = "Esta cuenta no tiene permiso para guardar las rifas."; }
      else if (m === "VIEJA") { admin.msg = "⚠️ NO se publicó: alguien (u otra pestaña) publicó cambios después de que abriste esta página. Si publicaras ahora borrarías esos cambios (atajos, textos, rifas…). Recarga la página (F5) y vuelve a hacer tu cambio."; }
      else { admin.msg = "No se pudo publicar (" + (m || "error") + "). Revisa tu internet e intenta de nuevo."; }
      admin.msgTipo = "err"; render();
    });
  }

  function quitarHash() { if (location.hash === "#admin") history.replaceState(null, "", location.pathname + location.search); }

  // WhatsApp: con un solo contacto abre el chat; con varios deja elegir a quién escribir (mismo flujo que el carrito de items).
  function waPedir(texto) {
    var c = contactos();
    if (c.length > 1) { modal = null; elegirMsg = texto; elegirAbierto = true; render(); return true; }
    if (c.length === 1) { window.open(waLinkA(c[0].numero, texto), "_blank", "noopener"); return true; }
    return false;
  }
  // Lo que usa sets.js (Sets Caché) de esta página: sesión, Firestore, fotos, saldo y WhatsApp.
  window.RY = {
    esc: esc, fmtSol: fmtSol, token: token, fsPedir: fsPedir, BASE: BASE, FB: FB, uid: uidSesion, sesion: leerSesion,
    admin: function () { return admin.puede; }, perfil: function () { return cuenta.perfil; }, render: render,
    imgTag: imgTag, hidratar: hidratarImgs, editorFoto: editorFoto, subirImagen: subirImagen, colorRareza: colorRareza,
    entrar: function (msg) { modal = null; cuenta.modo = "login"; cuenta.msg = msg || ""; cuenta.msgTipo = ""; render(); },
    recargar: function () { abrirRecarga(); }, recargaOn: recargaOn, recargarPerfil: function () { return cargarPerfil(); },
    hayWhatsapp: function () { return contactos().length > 0; }, waPedir: waPedir,
    abrirAdmin: function (tab) { if (!admin.puede) return; admin.abierto = true; admin.editando = null; admin.tab = tab; render(); }
  };

  /* ================= Eventos ================= */
  document.addEventListener("click", function (ev) {
    var t = ev.target.closest("[data-a]");
    if (!t) return;
    var a = t.getAttribute("data-a");
    var i = Number(t.getAttribute("data-i"));
    if (atajoClick(a, t)) return;
    switch (a) {
      case "admin":
        if (admin.puede) admin.abierto = true; else { cuenta.modo = "login"; cuenta.msg = ""; cuenta.msgTipo = ""; }
        render(); break;
      case "steamEntrar": steamIr(false); break;
      case "steamVincular": steamIr(true); break;
      case "entrar": ev.preventDefault(); cuenta.modo = "login"; cuenta.msg = ""; cuenta.msgTipo = ""; render(); break;
      case "registro": ev.preventDefault(); cuenta.modo = "registro"; cuenta.msg = t.getAttribute("data-need") ? "Para participar primero crea una cuenta en la página." : ""; cuenta.msgTipo = t.getAttribute("data-need") ? "err" : ""; render(); break;
      case "misRifas": cuenta.modo = "rifas"; cuenta.msg = ""; render(); cargarParts(); break;
      case "udropToggle": { var dd = t.closest(".udrop"), ab = !dd.classList.contains("open"); cerrarMenuUsuario(); cerrarMas(); if (ab) { dd.classList.add("open"); t.setAttribute("aria-expanded", "true"); } break; }
      case "misMovs": cuenta.msg = ""; location.hash = PF_RUTA.trans; break;
      case "miCuenta": cuenta.msg = ""; location.hash = PF_RUTA.info; break;
      case "pfClaveToggle": cuenta.claveAbierta = !cuenta.claveAbierta; render(); if (cuenta.claveAbierta) { var ka = document.getElementById("k-actual"); if (ka) ka.focus(); } break;
      case "txAbrir": { var kk = t.getAttribute("data-k"); cuenta.abiertos = cuenta.abiertos || {}; cuenta.abiertos[kk] = !cuenta.abiertos[kk]; render(); pfFiltrar(); break; }
      case "pfCrearClave": ev.preventDefault(); pfEnviarClave(); break;
      case "verFicha": var kf = t.getAttribute("data-key"); admin.fichaU = admin.fichaU === kf ? null : kf; admin.editU = null; admin.uMsg = ""; if (admin.fichaU && /^u_/.test(admin.fichaU)) cargarPedidosU(admin.fichaU.slice(2)); render(); break;
      case "editRapido": admin.fichaU = "u_" + t.getAttribute("data-uid"); admin.editU = t.getAttribute("data-uid"); admin.uMsg = ""; render(); break;
      case "cantPart": var xq = (partes[t.getAttribute("data-id")] || []).filter(function (y) { return y.uid === t.getAttribute("data-uid"); })[0]; if (xq) guardarCantidad(t.getAttribute("data-id"), xq.uid, xq.cantidad + Number(t.getAttribute("data-d"))); break;
      case "relMov": var rf = t.closest(".ofr").querySelector(".rel-fila"); if (rf) rf.scrollBy({ left: Number(t.getAttribute("data-d")) * Math.max(220, rf.clientWidth * 0.8), behavior: "smooth" }); break;
      case "itTipo": filtros.tipo = t.getAttribute("data-v") || ""; filtros.pag = 0; render(); sincHash(); break;
      case "itQuitar":
        var kq = t.getAttribute("data-k") || "", kv = kq.split(":");
        if (kq === "precio") { filtros.min = ""; filtros.max = ""; }
        else if (kv.length > 1 && Array.isArray(filtros[kv[0]])) { var vq = kq.slice(kv[0].length + 1); filtros[kv[0]] = filtros[kv[0]].filter(function (x) { return x !== vq; }); }
        else if (kq && filtros.hasOwnProperty(kq)) filtros[kq] = "";
        filtros.pag = 0; render(); sincHash(); break;
      case "itReset": avisoNuevoItem = false; var ordenR = filtros.orden; filtros = filtrosVacios(); filtros.orden = ordenR; filtCel = false; render(); sincHash(); break;
      // columna de filtros estilo LIS Skins
      case "fHeroe": if (filtros.heroe) { filtros.heroe = ""; filtros.pag = 0; pintarFiltros(); sincHash(); } else { selHeroe.modo = "comprar"; selHeroe.limpiar = false; abrirHeroes(); } break;
      case "vHeroe": if (ven.f.heroe) { ven.f.heroe = ""; venPintar(); } else { selHeroe.modo = "vender"; abrirHeroes(); } break;
      case "fCel": filtCel = !filtCel; var fa = document.querySelector(".cat .ifilt.ml"); if (fa) fa.classList.toggle("abierto", filtCel); document.body.classList.toggle("ifilt-on", filtCel); break;
      case "hElegir":
        if (selHeroe.modo === "vender") { ven.f.heroe = t.getAttribute("data-v") || ""; cerrarHeroes(); venPintar(); break; }
        if (selHeroe.limpiar) { var ordH = filtros.orden; filtros = filtrosVacios(); filtros.orden = ordH; avisoNuevoItem = false; selHeroe.limpiar = false; render(); }
        filtros.heroe = t.getAttribute("data-v") || ""; filtros.pag = 0; cerrarHeroes(); pintarFiltros(); sincHash(); break;
      case "itRecargar": cargarItems(true); render(); break;
      case "hAttr": selHeroe.attr = t.getAttribute("data-v") || ""; pintarHeroes(); break;
      case "hCerrar": cerrarHeroes(); break;
      case "itPag": filtros.pag = Math.max(0, Number(t.getAttribute("data-p")) || 0); pintarItems(); var gp = document.getElementById("itemsGrid"); if (gp && gp.scrollIntoView) gp.scrollIntoView({ block: "start", behavior: "smooth" }); break;
      case "stRefrescar": steamRefrescar(); break;
      case "irSteam": break; // el enlace se abre solo; no abre la ficha del item
      case "itVer": guardarCatalogo(); location.hash = "item/" + encodeURIComponent(t.getAttribute("data-id")); break;
      case "stkEd": var rEd = t.closest(".stk-row"); if (rEd) stkEdAbrir(rEd.getAttribute("data-id")); break;
      case "stkEdCerrar": stk.ed = null; pintarStock(); break;
      case "stkEdGuardar": stkEdGuardar(); break;
      case "stkQuitarFoto": if (stk.ed) { stk.ed.F.img = ""; pintarStock(); } break;
      case "stkGemaMas": if (stk.ed) { var g1 = gemasDe(stk.ed.F); g1.push({ t: t.getAttribute("data-t") || "", v: "" }); stk.ed.F.descripcion = gemasAString(g1); pintarStock(); } break;
      case "stkGemaDel": if (stk.ed) { var g2 = gemasDe(stk.ed.F); g2.splice(parseInt(t.getAttribute("data-i"), 10), 1); stk.ed.F.descripcion = gemasAString(g2); pintarStock(); } break;
      case "stkAbrir": modal = { tipo: "stock" }; stk.msg = ""; stk.ed = null; render(); break;
      case "stkReset": stk = { q: "", tipo: "", heroe: "", ranura: "", rareza: "", calidad: "", estado: "all", orden: "nombre", pag: 0, msg: "" }; render(); break;
      case "stkPag": stk.pag = Math.max(0, Number(t.getAttribute("data-p")) || 0); pintarStock(); var dsk = document.querySelector(".elegir.stkp"); if (dsk) dsk.scrollTop = 0; break;
      case "stkMas": case "stkMenos": var rsk = t.closest(".stk-row"), isk = rsk && itemPorId(rsk.getAttribute("data-id")); if (isk) stkCambiar(isk, isk.stock + (a === "stkMas" ? 1 : -1)); break;
      case "itWsp":
        var iw = itemPorId(t.getAttribute("data-id")), cw = contactos();
        if (iw && cw.length > 1) { modal = null; elegirMsg = mensajeItem(iw); elegirAbierto = true; render(); }
        else if (iw && cw.length === 1) window.open(waLinkA(cw[0].numero, mensajeItem(iw)), "_blank", "noopener");
        break;
      case "venVer": verInventario(); break;
      case "irWeb": modal = null; location.hash = "paginas-web"; render(); window.scrollTo(0, 0); break;
      case "venVender": venderAhora(); break;
      case "venCopiar":
        if (modal && modal.code) { var cc = modal.code; try { navigator.clipboard.writeText(cc); } catch (e) { /* sin portapapeles */ } modal.copiado = true; render(); }
        break;
      case "venCancelar":
        if (modal && modal.tipo === "ventaCodigo") { var vc = modal.code; llamarVenta({ accion: "cancelar", code: vc }).then(function () { if (modal && modal.code === vc) { modal.estado = "cancelada"; modal.motivo = "La cancelaste tú."; render(); } }).catch(function (e) { if (modal && modal.code === vc) { modal.motivo = e.message; render(); } }); }
        break;
      case "venTipo": ven.f.tipo = t.getAttribute("data-v") || ""; render(); hidratarImgs(); break;
      case "venReset": var ordV = ven.f.orden; ven.f = venFiltrosVacios(); ven.f.orden = ordV; ven.q = ""; filtCel = false; document.body.classList.remove("ifilt-on"); render(); hidratarImgs(); break;
      case "venTocar": var gt = ven.lista && ven.lista[Number(t.getAttribute("data-i"))]; if (gt) { if (ven.sel[gt.k]) delete ven.sel[gt.k]; else ven.sel[gt.k] = 1; ven.aviso = ""; venPintar(); } break;
      case "venTodo": venSeleccionarTodo(); break;
      case "venLimpiar": ven.sel = {}; ven.aviso = ""; venPintar(); break;
      case "venVerOff": ven.verOff = !ven.verOff; venPintar(); break;
      case "venMio": if (cuenta.perfil) { ven.link = cuenta.perfil.tradelink || ""; render(); } break;
      case "venMas": var gm = ven.lista && ven.lista[Number(t.getAttribute("data-i"))]; if (gm) { ven.sel[gm.k] = Math.min(gm.n, (ven.sel[gm.k] || 0) + 1); venPintar(); } break;
      case "venMenos": var gn = ven.lista && ven.lista[Number(t.getAttribute("data-i"))]; if (gn) { var cn = Math.max(0, (ven.sel[gn.k] || 0) - 1); if (cn) ven.sel[gn.k] = cn; else delete ven.sel[gn.k]; venPintar(); } break;
      case "venWsp":
        if (modal && modal.tipo === "error") modal = null;
        var cv = contactos();
        if (cv.length > 1) { modal = null; elegirMsg = mensajeVenta(); elegirAbierto = true; render(); }
        else if (cv.length === 1) window.open(waLinkA(cv[0].numero, mensajeVenta()), "_blank", "noopener");
        break;
      case "vsGuardar": case "vsRecargar": accionVskins(a); break;
      case "cpGuardar": case "cpBulk": case "cpEditar": case "cpCancelar": case "cpBorrar": case "cpBorrarSi": accionCompras(a, t); break;
      case "carAdd": if (carroAgregar(t.getAttribute("data-id"))) render(); break;
      case "carAhora": if (carroAgregar(t.getAttribute("data-id"))) { modal = { tipo: "carrito" }; render(); } break;
      case "carAbrir": cargarItems(); modal = { tipo: "carrito" }; render(); break;
      case "mkMas": { var sw = t.closest(".mk-saldo"), abre = !sw.classList.contains("open"); cerrarMas(); cerrarMenuUsuario(); if (abre) { sw.classList.add("open"); t.setAttribute("aria-expanded", "true"); } break; }
      case "masWsp": { cerrarMas(); montoWsp = 0; var hm = creditoHref(); if (hm === "#elegir") { elegirMsg = null; elegirAbierto = true; render(); } else if (hm) window.open(hm, "_blank", "noopener"); break; }
      case "masYapeAuto": cerrarMas(); abrirYapeAuto(); break;
      case "yaMonto": yaElegir(Number(t.getAttribute("data-s"))); break;
      case "yaOtro": { var yo = document.getElementById("ya-otro"); if (modal && modal.tipo === "yapeAuto") { modal.otro = yo ? yo.value : ""; yaElegir(yo && yo.value !== "" ? Number(yo.value) : NaN); } break; }
      case "yaGenerar": yaGenerar(); break;
      case "yaOtraVez": { var ys = modal && modal.soles; modal = { tipo: "yapeAuto", sel: ys || 0, otro: "" }; render(); break; }
      case "yaWsp": { var yw = modal && (modal.wsp || modal.sel || modal.soles) || 0; yaWhatsapp(yw); break; }
      case "yaCopiar": if (modal && modal.tipo === "yapeAutoPagar") { var ym = modal.monto.toFixed(2); try { navigator.clipboard.writeText(ym); } catch (e) { /* sin portapapeles */ } modal.copiado = true; render(); } break;
      case "masQr": cerrarMas(); modal = { tipo: "yape", sel: 0 }; render(); hidratarImgs(); break;
      case "mmMes": admin.mmMes = t.getAttribute("data-m"); admin.mmBorrar = null; render(); break;
      case "mmSortear": abrirRuletaMes(t.getAttribute("data-m")); break;
      case "mmReplay": abrirRepeticionMes(t.getAttribute("data-m"), t.getAttribute("data-c") === "2"); break;
      case "mmSortear2": abrirRuletaChico(t.getAttribute("data-m")); break;
      case "mmBorrar2": admin.mmBorrar2 = t.getAttribute("data-m"); render(); break;
      case "mmBorrar2Si": { var mb2 = mensualDe(t.getAttribute("data-m")); if (mb2) { delete mb2.ganador2; delete mb2.ganador2Uid; delete mb2.fecha2; delete mb2.replay2; } admin.mmBorrar2 = null; marcarSucio(); render(); break; }
      case "mmBorrar": admin.mmBorrar = t.getAttribute("data-m"); render(); break;
      case "mmVer": { var kv = t.getAttribute("data-k"); admin.mmVer = admin.mmVer === kv ? null : kv; admin.mmMsg = ""; render(); break; }
      case "mmAj": case "mmAjNuevo": {
        var caja = t.closest(".mp-aj"), nIn = caja && caja.querySelector(".mp-n"), mIn = caja && caja.querySelector(".mp-m");
        var cant = Math.floor(Math.abs(Number(nIn && nIn.value) || 0));
        if (!cant) { if (nIn) { nIn.focus(); } admin.mmMsg = "Escribe cuántos puntos."; render(); break; }
        var uidA = t.getAttribute("data-uid") || "", nomA = t.getAttribute("data-n") || "";
        if (a === "mmAjNuevo") { var sel = caja.querySelector(".mp-u-sel"), ua = sel && usuarioPorUid(sel.value); if (!ua) { admin.mmMsg = "Elige un usuario."; render(); break; } uidA = ua.uid; nomA = ua.nombre; }
        var mA = admin.mmMes || mesActual(); mensualDe(mA);
        var infA = estado.mensual[mA] = estado.mensual[mA] || {}; if (infA.ganador) break;
        infA.ajustes = Array.isArray(infA.ajustes) ? infA.ajustes : [];
        var sg = a === "mmAjNuevo" ? 1 : Number(t.getAttribute("data-s")) || 1;
        infA.ajustes.push({ uid: uidA, nombre: nomA, pts: sg * cant, motivo: String(mIn && mIn.value || "").trim().slice(0, 60), fecha: new Date().toISOString() });
        admin.mmVer = claveU(uidA, nomA); admin.mmMsg = (sg > 0 ? "✔ Sumaste " : "✔ Quitaste ") + cant + " puntos a " + nomA + ". Toca Guardar y publicar.";
        marcarSucio(); render(); break;
      }
      case "mmAjQuitar": { var mQ = admin.mmMes || mesActual(), iQ = mensualDe(mQ); if (iQ && Array.isArray(iQ.ajustes) && !iQ.ganador) { iQ.ajustes.splice(Number(t.getAttribute("data-i")), 1); admin.mmMsg = "Ajuste quitado. Toca Guardar y publicar."; marcarSucio(); render(); } break; }
      case "mmBorrarSi": { var mb = mensualDe(t.getAttribute("data-m")); if (mb) { delete mb.ganador; delete mb.ganadorUid; delete mb.puntos; delete mb.total; delete mb.fecha; delete mb.replay; delete mb.congelado; delete mb.topeUsado; delete mb.ganador2; delete mb.ganador2Uid; delete mb.fecha2; delete mb.replay2; } admin.mmBorrar = null; marcarSucio(); render(); break; }
      case "carMas": carroAgregar(t.getAttribute("data-id")); render(); break;
      case "carMenos": var cid = t.getAttribute("data-id"); if ((carro[cid] || 0) > 1) carro[cid]--; else delete carro[cid]; carroGuardar(); render(); break;
      case "carQuitar": delete carro[t.getAttribute("data-id")]; carroGuardar(); render(); break;
      case "carVaciar": carro = {}; carroGuardar(); render(); break;
      case "carCred": pagarCarro(); break;
      case "cdAceptar": if (modal && modal.tipo === "cdAviso") { if (modal.accion === "item") comprarItemCreditos(modal.id, true); else pagarCarro(true); } break;
      case "verCarrito": modal = { tipo: "carrito" }; render(); break;
      case "verFlyer": modal = { tipo: "flyer", desde: modal && modal.tipo === "carrito" ? "carrito" : "" }; render(); break;
      case "verBonos": bonoUI.msg = ""; modal = { tipo: "bonos" }; render(); if (cuenta.perfil) cargarBonos(); var bnIn = document.getElementById("bn-codigo"); if (bnIn && window.innerWidth > 700) bnIn.focus(); break;
      case "bnCanjear": var bnI = document.getElementById("bn-codigo"); if (bnI) bonoUI.codigo = bnI.value; canjearBono(); break;
      case "bnTab": bonoUI.tab = t.getAttribute("data-t") === "pend" ? "pend" : "act"; render(); break;
      case "bnCrear": crearCodigoBono(); break;
      case "bnCopiar": var bnC = t.getAttribute("data-c"), bnB = t; try { navigator.clipboard.writeText(bnC).then(function () { bnB.textContent = "✔ Copiado"; }, function () { bnB.textContent = bnC; }); } catch (e) { bnB.textContent = bnC; } break;
      case "bnActivar": accionBonoAdmin({ accion: "activar", codigo: t.getAttribute("data-c"), activo: t.getAttribute("data-v") === "1" }); break;
      case "bnEntregado": accionBonoAdmin({ accion: "entregado", canje: t.getAttribute("data-id"), entregado: t.getAttribute("data-v") === "1" }); break;
      case "bnVer": bonoAdm.ver = t.getAttribute("data-v") === "pend" ? "pend" : "todos"; render(); break;
      case "bnRecargar": bonoAdm.nuevo = ""; cargarBonosAdmin(); render(); break;
      case "flyerNoMas": try { localStorage.setItem(FLYER_NO, String(Date.now())); } catch (e) { /* nada */ } modal = null; render(); break;
      case "carWsp":
        var ccw = contactos();
        if (ccw.length > 1) { modal = null; elegirMsg = mensajeCarro(); elegirAbierto = true; render(); }
        else if (ccw.length === 1) window.open(waLinkA(ccw[0].numero, mensajeCarro()), "_blank", "noopener");
        break;
      case "itCred": comprarItemCreditos(t.getAttribute("data-id")); break;
      case "impAbrir": impEstado().abierto = true; render(); break;
      case "impCerrar": impEstado().abierto = false; render(); break;
      case "impTraer": impTraer(); break;
      case "impTodos": case "impNinguno": var Ie = impEstado(); var onT = t.getAttribute("data-a") === "impTodos"; Ie.sel = {}; Ie.selR = {}; (Ie.lista || []).forEach(function (g, k) { Ie.sel[k] = onT; }); (Ie.repo || []).forEach(function (r, k) { Ie.selR[k] = onT; }); render(); hidratarImgs(); break;
      case "impSubir": impSubir(); break;
      case "itNuevo": admin.itemForm = nuevoItemForm(); admin.itemMsg = ""; admin.steamInfo = ""; render(); irAlForm(); break;
      case "itEditar": var ie = itemPorId(t.getAttribute("data-id")); if (ie) { var sep = t.getAttribute("data-u") === "1" && ie.stock > 1; admin.itemForm = Object.assign({}, ie, { precio: String(ie.precio), stock: sep ? "1" : String(ie.stock), estilos: String(ie.estilos || 0), estOk: ie.estOk || (ie.estilos ? "1" : "") }, sep ? { id: "", creado: "", desdeId: ie.id, vista: "" } : {}); admin.itemMsg = sep ? "Estás editando solo esta unidad: se guarda aparte con su propio precio y gemas, y las demás unidades no cambian." : ""; render(); hidratarImgs(); irAlForm(); } break;
      case "itCerrarForm": admin.itemForm = null; admin.itemMsg = ""; render(); break;
      case "itGemaMas": if (admin.itemForm) { var gl2 = gemasDe(admin.itemForm); gl2.push({ t: t.getAttribute("data-t") || "", v: "" }); admin.itemForm.descripcion = gemasAString(gl2); render(); hidratarImgs(); } break;
      case "itGemaDel": if (admin.itemForm) { var gl3 = gemasDe(admin.itemForm); gl3.splice(parseInt(t.getAttribute("data-i"), 10), 1); admin.itemForm.descripcion = gemasAString(gl3); render(); hidratarImgs(); } break;
      case "itVariante": if (admin.itemForm) { var fv = Object.assign({}, admin.itemForm, { id: "", precio: "", stock: "1", descripcion: "", creado: "", cooldownHasta: "", steamAct: admin.itemForm.steamAct, previas: [], pvBase: pvLista(admin.itemForm), pvMisma: false }); admin.itemForm = fv; admin.itemMsg = "Versión nueva: pon su gema y su precio."; render(); hidratarImgs(); irAlForm(); } break;
      case "pvIzq": pvMover(i, -1); break;
      case "pvDer": pvMover(i, 1); break;
      case "pvDel": pvMover(i, 0); break;
      case "itQuitarFoto": if (admin.itemForm) { admin.itemForm.img = ""; render(); } break;
      case "itGuardar": guardarItem(); break;
      case "itSteam": rellenarDesdeSteam(); break;
      case "itMas1": cambiarStock(t.getAttribute("data-id"), 1); break;
      case "itVersion": var ib = itemPorId(t.getAttribute("data-id")); if (ib) abrirVersion(ib); break;
      case "itCompleto": if (admin.itemForm) { admin.itemForm.soloCambios = false; render(); hidratarImgs(); } break;
      case "itQuitar1": admin.itemDel = t.getAttribute("data-id"); render(); break;
      case "itQuitarSi": quitarUnidad(t.getAttribute("data-id")); break;
      case "itVendi": (function () { var idv = t.getAttribute("data-id"), o = itemPorId(idv); if (!o || o.stock <= 0) return; var q = "¿Marcar 1 \"" + o.nombre + "\" como vendido fuera de la página?\nEl stock baja de " + o.stock + " a " + (o.stock - 1) + (o.stock === 1 ? " y el item queda como VENDIDO (oculto al cliente, no se borra)." : "."); if (confirm(q)) cambiarStock(idv, -1); })(); break;
      case "informe": abrirInforme(t.getAttribute("data-uid")); break;
      case "itBorrar": admin.itemDel = t.getAttribute("data-id"); render(); break;
      case "itBorrarSi": borrarItem(t.getAttribute("data-id")); break;
      case "crearPrueba": crearCuentaPrueba(); break;
      case "subU": admin.subU = t.getAttribute("data-s"); render(); break;
      case "crearCuenta": crearCuentaAdmin(); break;
      case "addPart": agregarParticipante(t.getAttribute("data-id")); break;
      case "rpAbrir": { var rpi = t.getAttribute("data-id"); admin.rpAbierto = admin.rpAbierto === rpi ? null : rpi; admin.fichaU = null; render(); break; }
      case "rpFiltro": admin.rpFiltro = t.getAttribute("data-f"); admin.rpAbierto = null; render(); break;
      case "editU": admin.editU = t.getAttribute("data-uid"); admin.uMsg = ""; render(); break;
      case "cancelarU": admin.editU = null; admin.uMsg = ""; render(); break;
      case "guardarU": guardarUsuario(t.getAttribute("data-uid")); break;
      case "copiar": var txtc = t.getAttribute("data-txt"), tu = (admin.usuarios || []).filter(function (x) { return x.tradelink === txtc; })[0];
        try { navigator.clipboard.writeText(txtc); } catch (e4) { /* sin portapapeles */ }
        if (tu) tu.copiado = Date.now(); render(); break;
      case "delU": admin.delU = t.getAttribute("data-uid"); render(); break;
      case "delUNo": admin.delU = null; render(); break;
      case "delUSi": eliminarUsuario(t.getAttribute("data-uid")); break;
      case "quitarPart": admin.quitarDev = t.getAttribute("data-dev") === "1"; admin.quitarP = t.getAttribute("data-id") + "_" + t.getAttribute("data-uid"); render(); break;
      case "quitarPartNo": admin.quitarP = null; render(); break;
      case "quitarPartSi": quitarParticipacion(t.getAttribute("data-id"), t.getAttribute("data-uid"), t.getAttribute("data-dev") === "1"); break;
      case "participar": iniciarParticipar(t.getAttribute("data-id")); break;
      case "recargar": abrirRecarga(); break;
      case "monto": if (modal && modal.tipo === "recarga") { modal.sel = Number(t.getAttribute("data-s")); modal.err = ""; render(); } break;
      case "montoOtro":
        if (modal && modal.tipo === "recarga") {
          var inp = document.getElementById("monto-otro"), v = inp ? Number(inp.value) : NaN;
          modal.otro = inp ? inp.value : "";
          if (!isFinite(v) || Math.floor(v) !== v || v < PAGOS.min || v > PAGOS.max) { modal.err = "Escribe un monto entero entre S/ " + PAGOS.min + " y S/ " + PAGOS.max + "."; modal.sel = 0; }
          else { modal.err = ""; modal.sel = v; }
          render();
        } break;
      case "pagarCulqi": if (modal && modal.tipo === "recarga" && modal.sel) iniciarPago(modal.sel); break;
      case "pagarEfectivo": if (modal && modal.tipo === "recarga" && modal.sel) iniciarEfectivo(modal.sel); break;
      case "pfReintentar": cuenta.msg = ""; cuenta.msgTipo = ""; render(); cargarPerfil(); break;
      case "refrescarSaldo": cargarPerfil().then(function () { render(); }); break;
      case "yape": if (modal && modal.tipo === "recarga" && modal.sel) { modal = { tipo: "yape", sel: modal.sel }; render(); hidratarImgs(); } break;
      case "volverRecarga": if (modal && modal.tipo === "yape") { modal = { tipo: "recarga", sel: modal.sel }; render(); } break;
      case "yapeBajar": bajarQr(document.querySelector(".yapeqr img")); break;
      case "yapeAvisar":
        if (modal && modal.tipo === "yape") {
          montoWsp = modal.sel; var hy = creditoHref();
          if (hy === "#elegir") { modal = null; elegirMsg = null; elegirAbierto = true; render(); }
          else { montoWsp = 0; if (hy) window.open(hy, "_blank", "noopener"); }
        } break;
      case "recargaWsp":
        if (modal && modal.tipo === "recarga" && modal.sel) {
          montoWsp = modal.sel; var hw = creditoHref();
          if (hw === "#elegir") { modal = null; elegirMsg = null; elegirAbierto = true; render(); }
          else { montoWsp = 0; if (hw) window.open(hw, "_blank", "noopener"); }
        } break;
      case "confirmarPart": confirmarPart(); break;
      case "zoomImg": var zim = t.querySelector("img"); if (zim && zim.getAttribute("src")) abrirZoom(zim.getAttribute("src"), zim.getAttribute("alt") || ""); break;
      case "qtyMas": if (modal && modal.tipo === "confirmar" && modal.qty < modal.max) { modal.qty++; render(); } break;
      case "qtyMenos": if (modal && modal.tipo === "confirmar" && modal.qty > 1) { modal.qty--; render(); } break;
      case "cerrarModal": modal = null; montoWsp = 0; render(); break;
      case "sortear": abrirRuleta(t.getAttribute("data-id")); break;
      case "ruletaGirar": ruletaGirar(); break;
      case "ruletaOtra": if (ruleta) { ruleta.fin = false; ruleta.run = false; render(); } break;
      case "ruletaCerrar": ruleta = null; render(); break;
      case "ruletaGuardar": ruleta = null; publicar(); break;
      case "repeticion": abrirRepeticion(t.getAttribute("data-id")); break;
      case "olvide": ev.preventDefault(); recuperarClave(); break;
      case "elegir": ev.preventDefault(); modal = null; elegirMsg = null; elegirAbierto = true; render(); break;
      case "cerrarElegir": elegirMsg = null; elegirAbierto = false; montoWsp = 0; render(); break;
      case "editContactos": admin.abierto = true; admin.tab = "pagina"; render(); break;
      case "quitarGan": var kg = buscarPremio(t.getAttribute("data-id")); if (kg >= 0) { estado.premios[kg].ganador = ""; estado.premios[kg].ganadorUid = ""; estado.premios[kg].resultado = ""; delete estado.premios[kg].replay; marcarSucio(); render(); } break;
      case "probarCorreos": probarCorreos(); break;
      case "quitarFoto": estado.contactos[i].foto = ""; marcarSucio(); render(); break;
      case "cerrarCuenta": quitarHash(); cuenta.modo = null; render(); break;
      case "cred": var uu = (admin.usuarios || []).filter(function (x) { return x.uid === t.getAttribute("data-uid"); })[0]; if (uu && !uu.guardando) guardarCreditos(uu.uid, uu.creditos + Number(t.getAttribute("data-d"))); break;
      case "pedAbrir": var pid = t.getAttribute("data-id"); admin.pedAbierto = admin.pedAbierto === pid ? null : pid; render(); break;
      case "pedFiltro": admin.pedFiltro = t.getAttribute("data-f"); render(); break;
      case "pedRecargar": admin.pedidos = null; admin.botEst = null; render(); break;
      case "botEnviar": botAccion(t.getAttribute("data-id"), "aprobado"); break;
      case "botCancelar": botAccion(t.getAttribute("data-id"), "cancelar"); break;
      case "recargarU": admin.usuarios = null; render(); break;
      case "cerrar": leerForm(); quitarHash(); admin.abierto = false; admin.editando = null; render(); break;
      case "tab": admin.tab = t.getAttribute("data-t"); render(); break;
      case "pubAbrir": abrirPub(); break;
      case "venPer": admin.venPer = t.getAttribute("data-p"); render(); break;
      case "recFiltro": admin.recFiltro = t.getAttribute("data-f"); admin.recAbierto = null; render(); break;
      case "recAbrir": var rid = t.getAttribute("data-id"); admin.recAbierto = admin.recAbierto === rid ? null : rid; render(); break;
      case "recEstado": recCambiarEstado(t.getAttribute("data-id"), t.getAttribute("data-e")); break;
      case "recRecargar": admin.reclamos = null; admin.recMsg = ""; render(); break;
      case "recTodas": admin.recTodas = !!t.checked; render(); break;
      case "uAbrir": var uu = t.getAttribute("data-uid"); admin.uAbierto = admin.uAbierto === uu ? null : uu; render(); break;
      case "nuevo":
        admin.editando = { nuevo: true, p: premioBase() };
        render(); var fi = document.getElementById("f-img"); if (fi) fi.focus(); break;
      case "editar": admin.editando = { nuevo: false, i: i, p: clone(estado.premios[i]) }; render(); break;
      case "subir": if (i > 0) { estado.premios.splice(i - 1, 0, estado.premios.splice(i, 1)[0]); marcarSucio(); render(); } break;
      case "bajar": if (i < estado.premios.length - 1) { estado.premios.splice(i + 1, 0, estado.premios.splice(i, 1)[0]); marcarSucio(); render(); } break;
      case "borrar": admin.borrar = estado.premios[i] && estado.premios[i].id; render(); break;
      case "borrarSi": estado.premios.splice(i, 1); admin.borrar = null; marcarSucio(); render(); break;
      case "listo":
        leerForm();
        var ed = admin.editando, err = document.getElementById("formErr");
        if (!ed.p.nombre) { if (err) err.textContent = "Escribe el nombre del premio."; var fn = document.getElementById("f-nombre"); if (fn) fn.focus(); return; }
        if (ed.p.img && !safeImg(ed.p.img) && !esFs(ed.p.img)) { if (err) err.textContent = "El link de la imagen debe empezar con https://"; return; }
        if (ed.nuevo) estado.premios.unshift(ed.p); else estado.premios[ed.i] = ed.p;
        admin.editando = null; marcarSucio(); render(); break;
      case "cancelar": admin.editando = null; render(); break;
      case "publicar": publicar(); break;
      case "toggleVivo": admin.vivo = !admin.vivo; admin.imgEdit = null; admin.borrar = null; admin.msg = ""; admin.msgTipo = ""; render(); break;
      case "nuevoVivo":
        var np = premioBase();
        estado.premios.push(np); admin.imgEdit = np.id; marcarSucio(); render();
        var h = document.querySelector('[data-edit="p:' + np.id + ':nombre"]'); if (h) { h.scrollIntoView({ block: "center" }); h.focus(); }
        break;
      case "foto": var fk = t.getAttribute("data-k"), inp = document.createElement("input"); inp.type = "file"; inp.accept = "image/*";
        inp.onchange = function () {
          if (!inp.files || !inp.files[0]) return;
          admin.fotoSt = { k: fk, txt: "Subiendo…" }; render();
          subirImagen(inp.files[0], fk === "logo" ? 512 : 1920).then(function (ref) {
            estado.fotos[fk] = ref; admin.fotoSt = null; marcarSucio(); render();
          }).catch(function (e) {
            admin.fotoSt = { k: fk, txt: (e && e.message) || "No se pudo subir" }; render();
            setTimeout(function () { admin.fotoSt = null; render(); }, 4500);
          });
        };
        inp.click(); break;
      case "yapeQuitar": estado.yape = estado.yape || {}; estado.yape.qr = ""; marcarSucio(); render(); break;
      case "fotoQuitar": estado.fotos[t.getAttribute("data-k")] = ""; marcarSucio(); render(); break;
      case "imgEdit": admin.imgErr = ""; admin.imgEdit = t.getAttribute("data-id"); render(); var ii = document.getElementById("img-" + admin.imgEdit); if (ii) ii.focus(); break;
      case "imgCancel": admin.imgEdit = null; admin.imgErr = ""; render(); break;
      case "ciclarEstado": var ke = buscarPremio(t.getAttribute("data-id")); if (ke >= 0) { var pe = estado.premios[ke]; pe.estado = ESTADOS[(ESTADOS.indexOf(pe.estado || "activa") + 1) % ESTADOS.length]; if (pe.estado === "cerrada" && !pe.resultado) pe.resultado = new Date().toISOString(); marcarSucio(); render(); } break;
      case "ciclarRareza": var kr = buscarPremio(t.getAttribute("data-id")); if (kr >= 0) { var pr = estado.premios[kr]; pr.rareza = LISTA_RAREZAS[(LISTA_RAREZAS.indexOf(String(pr.rareza || "").toUpperCase()) + 1) % LISTA_RAREZAS.length]; marcarSucio(); render(); } break;
      case "mover":
        var km = buscarPremio(t.getAttribute("data-id")), d = Number(t.getAttribute("data-d")), est0 = km >= 0 ? (estado.premios[km].estado === "cerrada") : false;
        // Busca el vecino visible en la misma sección (abiertas o cerradas).
        var j = km + d;
        while (j >= 0 && j < estado.premios.length && (estado.premios[j].estado === "cerrada") !== est0) j += d;
        if (km >= 0 && j >= 0 && j < estado.premios.length) { var tmp = estado.premios[km]; estado.premios[km] = estado.premios[j]; estado.premios[j] = tmp; marcarSucio(); render(); }
        break;
      case "editarId": var kk = buscarPremio(t.getAttribute("data-id")); if (kk >= 0) { admin.editando = { nuevo: false, i: kk, p: clone(estado.premios[kk]) }; admin.abierto = true; render(); } break;
      case "pedirBorrar": admin.borrar = t.getAttribute("data-id"); render(); break;
      case "borrarId": var kb = buscarPremio(t.getAttribute("data-id")); if (kb >= 0) { estado.premios.splice(kb, 1); admin.borrar = null; marcarSucio(); render(); } break;
      case "nuevaRegla": estado.textos.reglas.push(""); marcarSucio(); render(); var lr = document.querySelector('[data-edit="r:' + (estado.textos.reglas.length - 1) + '"]'); if (lr) lr.focus(); break;
      case "borrarRegla": estado.textos.reglas.splice(i, 1); marcarSucio(); render(); break;
      case "salir": guardarSesion(null); admin.puede = false; admin.abierto = false; admin.vivo = false; admin.usuarios = null; admin.pedidos = null; cuenta.perfil = null; cuenta.bono = null; cuenta.canjes = []; cuenta.modo = null; estado = clone(publicado); sucio = false; render(); break;
    }
  });

  function aplicarEdicion(el) {
    var key = el.getAttribute("data-edit") || "", val = el.textContent.replace(/\s+/g, " ").trim();
    var parts = key.split(":");
    if (parts[0] === "t") estado.textos[parts[1]] = val;
    else if (parts[0] === "r") estado.textos.reglas[Number(parts[1])] = val;
    else if (parts[0] === "w") estado.whatsapp = soloDigitos(val);
    else if (parts[0] === "p") {
      var k = buscarPremio(parts[1]);
      if (k < 0) return;
      var campo = parts[2];
      if (campo === "creditos" || campo === "participantes") estado.premios[k][campo] = num(soloDigitos(val), 0);
      else estado.premios[k][campo] = val;
    }
    marcarSucio(); actualizarPie();
  }
  function formItemEvento(el) {
    var F = admin.itemForm; if (!F || !el.id || el.id.indexOf("it-") !== 0) return false;
    var m = { "it-link": "link", "it-nombre": "nombre", "it-precio": "precio", "it-stock": "stock", "it-tipo": "tipo", "it-heroe": "heroe", "it-ranura": "ranura", "it-desc": "descripcion", "it-rareza": "rareza", "it-calidad": "calidad" };
    if (el.id === "it-activo") { F.activo = el.checked; return true; }
    if (el.id === "it-pvmisma") { if (!!F.pvMisma !== el.checked) { F.pvMisma = el.checked; F.previas = el.checked ? pvLista(F.pvBase) : []; render(); hidratarImgs(); } return true; }
    if (el.id === "it-pvfile") return false;
    if (cdCampoEvento(el, "it-", F, function () { render(); })) return true;
    if (el.id === "it-estilos") {
      F.estilos = el.value;
      var nn = Number(el.value) || 0, oks = estilosOkLista(F).filter(function (x) { return x <= nn; });
      if (nn > 0 && !oks.length) oks = [1];
      F.estOk = oks.join(",");
      render(); return true;
    }
    if (/^it-est-\d+$/.test(el.id)) {
      var num = parseInt(el.id.slice(7), 10), cur = estilosOkLista(F), pos = cur.indexOf(num);
      if (el.checked && pos < 0) cur.push(num); else if (!el.checked && pos >= 0) cur.splice(pos, 1);
      cur.sort(function (a, b) { return a - b; }); F.estOk = cur.join(","); return true;
    }
    var mg = /^it-g([tv])-(\d+)$/.exec(el.id);
    if (mg) { var gl = gemasDe(F), gi = parseInt(mg[2], 10); if (gl[gi]) { gl[gi][mg[1]] = el.value; F.descripcion = gemasAString(gl); } return true; }
    if (m[el.id]) { F[m[el.id]] = el.value; return true; }
    return false;
  }
  document.addEventListener("input", function (ev) {
    if (filtroEvento(ev.target) || stockEvento(ev.target, ev.type) || formItemEvento(ev.target) || ventaEvento(ev.target)) return;
    if (ev.target.classList && ev.target.classList.contains("mm-f")) {   // premio del sorteo del mes (se guarda al publicar)
      var mmK = admin.mmMes || mesActual(); mensualDe(mmK);
      var mmI = estado.mensual[mmK] = estado.mensual[mmK] || {}; mmI.premio = mmI.premio || {};
      var mmV = ev.target.value; if (ev.target.getAttribute("data-k") === "img") mmV = mmV.trim();
      mmI.premio[ev.target.getAttribute("data-k")] = mmV; marcarSucio(); actualizarPie(); return;
    }
    if (ev.target.classList && ev.target.classList.contains("mm-f2")) {   // premio para todos
      var m2K = admin.mmMes || mesActual(); mensualDe(m2K);
      var m2I = estado.mensual[m2K] = estado.mensual[m2K] || {}; m2I.premio2 = m2I.premio2 || {};
      var m2V = ev.target.value; if (ev.target.getAttribute("data-k") === "img") m2V = m2V.trim();
      m2I.premio2[ev.target.getAttribute("data-k")] = m2V; marcarSucio(); actualizarPie(); return;
    }
    if (ev.target.classList && ev.target.classList.contains("mm-c")) {   // ¿Me conviene? (solo en este navegador)
      var mcK = admin.mmMes || mesActual(); mmCostosGuardar(mcK, ev.target.getAttribute("data-k"), ev.target.value);
      var mcR = document.getElementById("mm-conv-res"); if (mcR) mcR.innerHTML = convieneRes(mcK, rankingMes(mcK)); return;
    }
    if (ev.target.closest && ev.target.closest("[data-edit]")) { aplicarEdicion(ev.target.closest("[data-edit]")); return; }
    if (ev.target.id === "pf-buscar") { cuenta.tBuscar = ev.target.value; pfFiltrar(); return; }
    if (ev.target.id === "ped-buscar") {
      admin.pedBusca = ev.target.value;
      var posP = ev.target.selectionStart; render();
      var nbP = document.getElementById("ped-buscar"); if (nbP) { nbP.focus(); try { nbP.setSelectionRange(posP, posP); } catch (e3) { /* nada */ } }
      return;
    }
    if (ev.target.id === "u-buscar") {
      admin.uFiltro = ev.target.value;
      var pos = ev.target.selectionStart; render();
      var nb = document.getElementById("u-buscar"); if (nb) { nb.focus(); try { nb.setSelectionRange(pos, pos); } catch (e2) { /* nada */ } }
      return;
    }
    var t = ev.target;
    if (t.classList && t.classList.contains("y-num")) { estado.yape = estado.yape || {}; estado.yape.numero = t.value.replace(/\D+/g, "").slice(0, 12); marcarSucio(); actualizarPie(); }
    if (t.classList && t.classList.contains("y-nom")) { estado.yape = estado.yape || {}; estado.yape.nombre = t.value.slice(0, 40); marcarSucio(); actualizarPie(); }
    if (t.classList && t.classList.contains("c-nombre")) { estado.contactos[Number(t.getAttribute("data-i"))].nombre = t.value; marcarSucio(); actualizarPie(); }
    else if (t.classList && t.classList.contains("c-num")) { estado.contactos[Number(t.getAttribute("data-i"))].numero = soloDigitos(t.value); marcarSucio(); actualizarPie(); }
    else if (t.id === "f-msg1") { estado.textos.msgCredPerfil = t.value; marcarSucio(); actualizarPie(); }
    else if (t.id === "f-msg2") { estado.textos.msgCredVisita = t.value; marcarSucio(); actualizarPie(); }
    else if (t.id === "f-titulo") { estado.textos.titulo = t.value; marcarSucio(); actualizarPie(); }
    else if (t.id === "f-sub") { estado.textos.subtitulo = t.value; marcarSucio(); actualizarPie(); }
    else if (t.id === "f-reglas") { estado.textos.reglas = t.value.split("\n").map(function (x) { return x.trim(); }).filter(Boolean); marcarSucio(); actualizarPie(); }
    else if (t.id === "f-img") {
      var box = document.getElementById("prevBox"), u = safeImg(t.value);
      if (box) { box.textContent = ""; if (u) { var im = document.createElement("img"); im.src = u; im.alt = ""; box.appendChild(im); } else box.textContent = t.value.trim() ? "Link no válido" : "Sin imagen"; }
    }
  });
  // Al salir de un campo de texto de la página, refresca la vista previa.
  document.addEventListener("change", function (ev) {
    if (ev.target.classList && (ev.target.classList.contains("mm-tope") || ev.target.classList.contains("mm-excl"))) {   // sorteo del mes
      var mtK = admin.mmMes || mesActual(); mensualDe(mtK);
      var mtI = estado.mensual[mtK] = estado.mensual[mtK] || {};
      if (ev.target.classList.contains("mm-tope")) mtI.tope = Number(ev.target.value) || 100; else mtI.excluir = !!ev.target.checked;
      marcarSucio(); render(); return;
    }
    if (ev.target.id === "pf-tipo") { cuenta.tTipo = ev.target.value; pfFiltrar(); return; }
    if (ev.target.id === "it-nombre" && admin.itemForm && !admin.itemForm.id && !admin.itemForm.soloCambios) { admin.itemForm.nombre = ev.target.value; render(); hidratarImgs(); return; }
    if (atajoEvento(ev.target)) return;
    if (filtroEvento(ev.target) || stockEvento(ev.target, ev.type) || formItemEvento(ev.target) || ventaEvento(ev.target)) return;
    if (ev.target.id === "sk-file" && ev.target.files && ev.target.files[0]) { stkFoto(ev.target); return; }
    if (ev.target.id === "it-pvfile" && ev.target.files && ev.target.files.length) { var pvf = ev.target.files; pvSubir(pvf); ev.target.value = ""; return; }
    if (ev.target.classList && ev.target.classList.contains("gemfile") && ev.target.files && ev.target.files[0]) { gemaSubirFoto(ev.target); return; }
    if (ev.target.classList && ev.target.classList.contains("itfile") && ev.target.files && ev.target.files[0]) {
      var fi = ev.target.files[0]; ev.target.value = "";
      editorFoto(fi).then(function (listo) {
        if (!listo) return;
        admin.subiendo = "item"; admin.itemMsg = ""; render();
        return subirImagen(listo, 640).then(function (ref) { if (admin.itemForm) admin.itemForm.img = ref; admin.subiendo = null; render(); hidratarImgs(); });
      }).catch(function (e) { admin.subiendo = null; admin.itemMsg = (e && e.message) || "No se pudo subir la foto."; render(); });
      return;
    }
    if (ev.target.id === "f-hasta") { var fc = document.getElementById("f-cierre"); if (fc) { fc.disabled = ev.target.checked; if (ev.target.checked) fc.value = ""; } return; }
    if (ev.target.getAttribute && ev.target.getAttribute("data-a") === "pedEstado") { cambiarEstadoPedido(ev.target.getAttribute("data-id"), ev.target.value); return; }
    if (ev.target.classList && ev.target.classList.contains("credset")) { guardarCreditos(ev.target.getAttribute("data-uid"), Number(ev.target.value) || 0); return; }
    if (ev.target.classList && ev.target.classList.contains("upfile") && ev.target.files && ev.target.files[0]) {
      subirFotoPremio(ev.target.getAttribute("data-id"), ev.target.files[0]);
      return;
    }
    var tc = ev.target;
    if (tc.classList && tc.classList.contains("yapefile") && tc.files && tc.files[0]) {
      admin.subiendo = "yape"; admin.imgErr = ""; render();
      subirImagen(tc.files[0], 900).then(function (ref) {
        estado.yape = estado.yape || {}; estado.yape.qr = ref; marcarSucio(); admin.subiendo = null; render();
      }).catch(function (e) { admin.subiendo = null; admin.imgErr = (e && e.message) || "No se pudo subir la imagen."; render(); });
      return;
    }
    if (tc.classList && tc.classList.contains("c-rifas")) { estado.secciones = { items: !!estado.secciones.items, rifas: tc.checked, ofertas: !!estado.secciones.ofertas }; marcarSucio(); render(); return; }
    if (tc.classList && tc.classList.contains("c-ofertas")) { estado.secciones = { items: !!estado.secciones.items, rifas: estado.secciones.rifas !== false, ofertas: tc.checked }; marcarSucio(); render(); return; }
    if (tc.classList && tc.classList.contains("c-items")) { estado.secciones = { items: tc.checked, rifas: estado.secciones.rifas !== false, ofertas: !!estado.secciones.ofertas }; marcarSucio(); render(); return; }
    if (tc.classList && tc.classList.contains("c-items2")) { estado.secciones = { items: tc.checked, rifas: estado.secciones.rifas !== false, ofertas: !!estado.secciones.ofertas }; marcarSucio(); publicar(); return; }
    if (tc.classList && tc.classList.contains("y-auto")) { estado.yape = estado.yape || {}; estado.yape.auto = tc.checked; marcarSucio(); render(); return; }
    if (tc.classList && tc.classList.contains("c-pagos")) { estado.pagos = { culqi: tc.checked }; marcarSucio(); render(); return; }
    if (tc.classList && tc.classList.contains("c-activo")) { estado.contactos[Number(tc.getAttribute("data-i"))].activo = tc.checked; marcarSucio(); render(); return; }
    if (tc.classList && (tc.classList.contains("c-nombre") || tc.classList.contains("c-num"))) { render(); return; }
    if (tc.classList && tc.classList.contains("cfile") && tc.files && tc.files[0]) {
      var ci = Number(tc.getAttribute("data-i"));
      admin.subiendo = "c" + ci; admin.imgErr = ""; render();
      subirImagen(tc.files[0], 360).then(function (ref) {
        estado.contactos[ci].foto = ref; marcarSucio(); admin.subiendo = null; render();
      }).catch(function (e) { admin.subiendo = null; admin.imgErr = (e && e.message) || "No se pudo subir la imagen."; render(); });
      return;
    }
    if (["f-titulo", "f-sub", "f-reglas"].indexOf(ev.target.id) >= 0) render();
  });

  function errAuth(m) {
    m = String(m || "");
    if (/EMAIL_EXISTS/.test(m)) return "Ese correo ya tiene cuenta. Entra con tu contraseña.";
    if (/WEAK_PASSWORD/.test(m)) return "La contraseña debe tener al menos 6 caracteres.";
    if (/INVALID_EMAIL/.test(m)) return "Ese correo no es válido.";
    if (/INVALID|PASSWORD|EMAIL_NOT_FOUND|CREDENTIAL/.test(m)) return "Correo o contraseña incorrectos.";
    if (/TOO_MANY/.test(m)) return "Demasiados intentos. Espera unos minutos.";
    if (/OPERATION_NOT_ALLOWED|ADMIN_ONLY/.test(m)) return "El registro está desactivado en Firebase.";
    return "No se pudo (" + m + ").";
  }
  function recuperarClave() {
    var em = (document.getElementById("l-email") || {}).value || "";
    em = em.trim();
    if (!em) { cuenta.msg = "Escribe tu correo arriba y vuelve a pulsar «¿Olvidaste tu contraseña?»."; cuenta.msgTipo = "err"; render(); return; }
    fetch("https://identitytoolkit.googleapis.com/v1/accounts:sendOobCode?key=" + encodeURIComponent(FB.apiKey), {
      method: "POST", headers: { "Content-Type": "application/json", "X-Firebase-Locale": "es" },
      body: JSON.stringify({ requestType: "PASSWORD_RESET", email: em })
    }).then(function (r) { return r.json(); }).then(function (j) {
      if (j.error) throw new Error(j.error.message || "ERROR");
      cuenta.msg = "Te enviamos un correo a " + em + " para crear una contraseña nueva. Revisa también spam."; cuenta.msgTipo = "ok";
    }).catch(function (e) {
      cuenta.msg = /EMAIL_NOT_FOUND/.test(e.message) ? "Ese correo no tiene cuenta. Créala primero." : "No se pudo enviar el correo (" + e.message + ").";
      cuenta.msgTipo = "err";
    }).then(function () { render(); var f = document.getElementById("l-email"); if (f) f.value = em; });
  }
  function trasEntrar() {
    admin.puede = esAdmin();
    cuenta.msg = ""; cuenta.msgTipo = "";
    if (admin.puede) { cuenta.modo = null; admin.abierto = true; render(); return; }
    cuenta.modo = null; cuenta.pfPedido = false; render(); cargarPerfil();
  }
  document.addEventListener("submit", function (ev) {
    if (ev.target.id === "formLogin") {
      ev.preventDefault();
      var em = document.getElementById("l-email").value.trim(), pw = document.getElementById("l-pass").value;
      var st = ev.target.querySelector('[role="status"]'); if (st) { st.style.color = ""; st.textContent = "Entrando…"; }
      login(em, pw).then(trasEntrar).catch(function (e) {
        cuenta.msg = errAuth(e && e.message); cuenta.msgTipo = "err"; render();
        var f = document.getElementById("l-email"); if (f) f.value = em;
      });
    } else if (ev.target.id === "formTrade") {
      ev.preventDefault();
      var inp = document.getElementById("p-trade"), msgEl = document.getElementById("tradeMsg"), val = inp.value.trim();
      var nom = document.getElementById("p-nombre").value.trim(), wa = document.getElementById("p-wa").value.trim();
      if (!nom || !wa) { msgEl.style.color = "var(--danger)"; msgEl.textContent = "Nombre y WhatsApp no pueden quedar vacíos."; return; }
      if (!tradeValido(val)) { msgEl.style.color = "var(--danger)"; msgEl.textContent = "Ese link no parece un trade link de Steam. Cópialo completo."; return; }
      var stm = leerSteam("p-steam", val);
      if (!stm) { msgEl.style.color = "var(--danger)"; msgEl.textContent = stm === null ? "Tu ID de Steam son solo números (ej. 123456789) o el link de tu perfil." : "Escribe tu ID de Steam (código de amigo)."; return; }
      msgEl.style.color = ""; msgEl.textContent = "Guardando…";
      fsPedir("rayas_users/" + encodeURIComponent(uidSesion()) + "?updateMask.fieldPaths=nombre&updateMask.fieldPaths=whatsapp&updateMask.fieldPaths=tradelink&updateMask.fieldPaths=steam&currentDocument.exists=true", {
        method: "PATCH", body: JSON.stringify({ fields: { nombre: { stringValue: nom }, whatsapp: { stringValue: wa }, tradelink: { stringValue: val }, steam: { stringValue: stm } } })
      }).then(function (r) {
        if (!r.ok) throw new Error("Error " + r.status);
        if (cuenta.perfil) { cuenta.perfil.nombre = nom; cuenta.perfil.whatsapp = wa; cuenta.perfil.tradelink = val; cuenta.perfil.steam = stm; }
        render(); var m2 = document.getElementById("tradeMsg"); if (m2) { m2.style.color = "var(--ok)"; m2.textContent = "✔ Cambios guardados."; }
      }).catch(function (e) { msgEl.style.color = "var(--danger)"; msgEl.textContent = "No se pudo guardar (" + e.message + ")."; });
    } else if (ev.target.id === "formClave") {
      ev.preventDefault();
      var kA = document.getElementById("k-actual").value, kN = document.getElementById("k-nueva").value, kR = document.getElementById("k-repite").value, kM = document.getElementById("claveMsg");
      if (kN.length < 6) { kM.style.color = "var(--danger)"; kM.textContent = "La contraseña nueva debe tener al menos 6 caracteres."; return; }
      if (kN !== kR) { kM.style.color = "var(--danger)"; kM.textContent = "Las dos contraseñas nuevas no coinciden."; return; }
      if (kN === kA) { kM.style.color = "var(--danger)"; kM.textContent = "La contraseña nueva debe ser distinta de la actual."; return; }
      kM.style.color = ""; kM.textContent = "Cambiando…";
      pfCambiarClave(kA, kN).then(function () {
        cuenta.claveAbierta = false; cuenta.msg = "✔ Contraseña cambiada. Úsala la próxima vez que entres."; cuenta.msgTipo = "ok"; render();
      }).catch(function (e) {
        var k3 = document.getElementById("claveMsg"); if (!k3) return; k3.style.color = "var(--danger)";
        k3.textContent = /INVALID_PASSWORD|INVALID_LOGIN|CREDENTIAL/.test(String(e && e.message)) ? "La contraseña actual no es correcta." : errAuth(e && e.message);
      });
    } else if (ev.target.id === "formCompletar") {
      ev.preventDefault();
      var ses = leerSesion(), vc = function (id) { return document.getElementById(id).value.trim(); };
      var dc = { nombre: vc("c-nombre"), whatsapp: vc("c-wa"), email: ses && ses.email || "", tradelink: vc("c-trade") };
      if (!tradeValido(dc.tradelink)) {
        var tc = document.getElementById("c-trade");
        tc.setCustomValidity("Pega tu trade link completo: https://steamcommunity.com/tradeoffer/new/?partner=…&token=…"); tc.reportValidity();
        tc.addEventListener("input", function () { tc.setCustomValidity(""); }, { once: true });
        return;
      }
      dc.steam = leerSteam("c-steam", dc.tradelink);
      if (!dc.steam) { avisoSteam("c-steam", dc.steam); return; }
      var sc = ev.target.querySelector('[role="status"]'); if (sc) { sc.style.color = ""; sc.textContent = "Guardando…"; }
      crearPerfil(ses, dc).then(function () {
        cuenta.perfil = { uid: ses.uid, nombre: dc.nombre, whatsapp: dc.whatsapp, email: dc.email, tradelink: dc.tradelink, steam: dc.steam, creditos: 0 };
        cuenta.modo = "perfil"; cuenta.msg = ""; render(); cargarParts();
      }).catch(function (e) { cuenta.msg = "No se pudo guardar tu perfil (" + (e && e.message) + "). Avísale al encargado."; cuenta.msgTipo = "err"; render(); });
    } else if (ev.target.id === "formRegistro") {
      ev.preventDefault();
      var v = function (id) { return document.getElementById(id).value.trim(); };
      var datos = { nombre: v("r-nombre"), whatsapp: v("r-wa"), email: v("r-email"), tradelink: v("r-trade") }, pass = document.getElementById("r-pass").value;
      if (!tradeValido(datos.tradelink)) {
        var ti = document.getElementById("r-trade");
        ti.setCustomValidity("Pega tu trade link completo: https://steamcommunity.com/tradeoffer/new/?partner=…&token=…"); ti.reportValidity();
        ti.addEventListener("input", function () { ti.setCustomValidity(""); }, { once: true });
        return;
      }
      datos.steam = leerSteam("r-steam", datos.tradelink);
      if (!datos.steam) { avisoSteam("r-steam", datos.steam); return; }
      var st2 = ev.target.querySelector('[role="status"]'); if (st2) { st2.style.color = ""; st2.textContent = "Creando tu cuenta…"; }
      function entrarConPerfil(ses) {
        /* El correo ya existía (p. ej. cliente de LitleJacob o registro a medias): si la contraseña coincide, solo completamos el perfil. */
        return fsPedir("rayas_users/" + encodeURIComponent(ses.uid)).then(function (r) {
          if (r.status === 404) return crearPerfil(ses, datos);
          if (!r.ok) throw new Error("PERFIL_" + r.status);
          return "EXISTE";
        });
      }
      registrar(datos.email, pass).then(function (ses) { return crearPerfil(ses, datos); }, function (e) {
        if (!/EMAIL_EXISTS/.test(String(e && e.message))) throw e;
        return login(datos.email, pass).then(entrarConPerfil, function () { throw new Error("EMAIL_EXISTS_PASS"); });
      }).then(function (res) {
        if (res === "EXISTE") { cuenta.modo = "perfil"; cuenta.msg = ""; render(); cargarPerfil(); return; }
        cuenta.perfil = { uid: uidSesion(), nombre: datos.nombre, whatsapp: datos.whatsapp, email: datos.email, tradelink: datos.tradelink, steam: datos.steam, creditos: 0 };
        cuenta.modo = "perfil"; cuenta.msg = ""; render();
      }).catch(function (e) {
        var m = String(e && e.message || "");
        cuenta.msg = /^PERFIL_/.test(m) ? "Tu usuario se creó, pero no se pudo guardar tu perfil (" + m + "). Avísale al encargado." : (m === "EMAIL_EXISTS_PASS" ? "Ese correo ya tiene una cuenta (quizá de LitleJacob Store) y la contraseña no coincide. Entra con tu contraseña o recupérala con «¿Olvidaste tu contraseña?»." : errAuth(m));
        cuenta.msgTipo = "err";
        if (m === "EMAIL_EXISTS_PASS") { cuenta.modo = "login"; render(); var le = document.getElementById("l-email"); if (le) le.value = datos.email; return; }
        render();
        ["r-nombre", "r-wa", "r-email", "r-trade", "r-steam"].forEach(function (id, i) { var el = document.getElementById(id); if (el) el.value = [datos.nombre, datos.whatsapp, datos.email, datos.tradelink, datos.steam || ""][i]; });
      });
    }
  });

  function cargarPerfil() {
    var uid = uidSesion();
    if (!uid || esAdmin()) return Promise.resolve();
    return fsPedir("rayas_users/" + encodeURIComponent(uid)).then(function (r) {
      if (r.status === 404) { cuenta.modo = "completar"; cuenta.msg = ""; cuenta.msgTipo = ""; render(); return null; }
      if (!r.ok) throw new Error("No se pudo cargar tu cuenta. Revisa tu internet e intenta de nuevo.");
      return r.json();
    }).then(function (d) { if (!d) return; cuenta.perfil = leerPerfilDoc(d); cuenta.msg = ""; render(); cargarParts(); cargarMovs(); cargarBonos(); })
      .catch(function (e) {
        if (e && e.message === "NO_SESSION") { guardarSesion(null); cuenta.perfil = null; cuenta.modo = null; render(); return; }
        cuenta.msg = errSimple(e && e.message); cuenta.msgTipo = "err"; render();
      });
  }

  document.addEventListener("keydown", function (ev) {
    var e = ev.target.closest && ev.target.closest("[data-edit]");
    if (e && ev.key === "Enter") { ev.preventDefault(); e.blur(); return; }
    if (ev.key !== "Escape") return;
    if (e) { e.blur(); return; }
    if (admin.itemForm && !admin.itemGuardando) { admin.itemForm = null; admin.itemMsg = ""; render(); return; }
    if (modal && modal.tipo !== "cargando") { modal = null; render(); }
    else if (elegirAbierto) { elegirAbierto = false; render(); }
    else if (cuenta.modo) { cuenta.modo = null; quitarHash(); render(); }
    else if (admin.abierto && !admin.editando) { admin.abierto = false; quitarHash(); render(); }
  });

  // Foto de un premio desde la tarjeta (modo edición): la sube y la deja puesta.
  function subirFotoPremio(pid, file) {
    admin.subiendo = pid; admin.imgErr = ""; render();
    subirImagen(file).then(function (ref) {
      var k = buscarPremio(pid);
      if (k >= 0) { estado.premios[k].img = ref; marcarSucio(); }
      admin.subiendo = null; admin.imgEdit = null; render();
    }).catch(function (e) {
      admin.subiendo = null; admin.imgErr = (e && e.message) || "No se pudo subir la imagen."; render();
    });
  }
  /* Ctrl + V con una imagen copiada (clic derecho → Copiar imagen, o una captura) en las fotos de premios de Rifas:
     se sube igual que "Subir desde mi PC". Si lo copiado trae texto (un link, un nombre), se pega normal. */
  function imgPegada(ev) {
    var cd = ev.clipboardData; if (!cd) return null;
    if (String(cd.getData("text/plain") || "").trim()) return null;
    var it = cd.items || [], fl = cd.files || [], k;
    for (k = 0; k < it.length; k++) if (it[k].kind === "file" && /^image\//.test(it[k].type)) return it[k].getAsFile();
    for (k = 0; k < fl.length; k++) if (/^image\//.test(fl[k].type)) return fl[k];
    return null;
  }
  function pegarFotoPremio(ev) {
    if (!admin.puede) return;
    var pub = document.getElementById("rayasPub"); if (pub && !pub.hidden) return;   // el generador de publicaciones tiene su propio pegado
    var t = ev.target, enCampo = !!(t && /^(INPUT|TEXTAREA)$/.test(t.tagName));
    var ed = admin.editando && document.getElementById("f-img") ? admin.editando : null;                                      // panel → "Editar premio"
    var mm = !ed && enCampo && t.getAttribute("data-k") === "img" && /(^|\s)mm-f2?(\s|$)/.test(t.className) ? t : null;       // panel → "Sorteo del mes"
    var pid = !ed && !mm && vivo() && admin.imgEdit && (!enCampo || (t.closest && t.closest(".imgform"))) ? admin.imgEdit : null;   // sobre la tarjeta
    if (!ed && !mm && !pid) return;
    var file = imgPegada(ev); if (!file) return;
    ev.preventDefault();
    if (pid) { if (admin.subiendo !== pid) subirFotoPremio(pid, file); return; }
    var inp = mm || document.getElementById("f-img"), cid = inp.id;
    if (inp.disabled) return;   // ya hay una subiendo
    var antes = inp.value, ph = inp.getAttribute("placeholder") || "";
    var caja = function (h) { var b = ed && document.getElementById("prevBox"); if (b) b.innerHTML = h; };
    var aviso = function (m) { var fe = ed && document.getElementById("formErr"); if (fe) fe.textContent = m; };
    inp.disabled = true; inp.value = ""; inp.setAttribute("placeholder", "Subiendo la imagen…"); caja("Subiendo…"); aviso("");
    subirImagen(file).then(function (ref) {
      var el = document.getElementById(cid);
      if (el) { el.disabled = false; el.setAttribute("placeholder", ph); }
      if (ed) {
        ed.p.img = ref;
        if (admin.editando === ed) { if (el) el.value = ref; caja(imgTag(ref, "")); hidratarImgs(); }
        else if (estado.premios.indexOf(ed.p) >= 0) { marcarSucio(); render(); }   // tocó "Listo" mientras subía
        return;
      }
      if (el) { el.value = ref; el.dispatchEvent(new Event("input", { bubbles: true })); }
      render(); var el2 = document.getElementById(cid); if (el2) el2.focus();
    }).catch(function (e) {
      var m = (e && e.message) || "No se pudo subir la imagen.";
      var el = document.getElementById(cid);
      if (el) { el.disabled = false; el.setAttribute("placeholder", ph); el.value = antes; }
      if (ed) { if (admin.editando === ed) { caja(imgTag(antes, "") || "Sin imagen"); hidratarImgs(); aviso(m); } return; }
      admin.msg = m; admin.msgTipo = "err"; render();
    });
  }

  document.addEventListener("paste", function (ev) {
    var e = ev.target.closest && ev.target.closest("[data-edit]");
    if (!e) { pegarFotoPremio(ev); return; }
    ev.preventDefault();
    var txt = (ev.clipboardData && ev.clipboardData.getData("text/plain")) || "";
    document.execCommand("insertText", false, txt.replace(/\s+/g, " "));
  });
  // Al terminar de editar un texto, vuelve a dibujar la página (si no pasaste a otro texto editable).
  document.addEventListener("focusout", function (ev) {
    if (!(ev.target.closest && ev.target.closest("[data-edit]"))) return;
    setTimeout(function () {
      var a = document.activeElement;
      if (a && a.closest && (a.closest("[data-edit]") || a.closest(".imgform"))) return;
      render();
    }, 0);
  });
  document.addEventListener("submit", function (ev) {
    if (!ev.target.classList || !ev.target.classList.contains("imgform")) return;
    ev.preventDefault();
    var k = buscarPremio(ev.target.getAttribute("data-id"));
    var inp = ev.target.querySelector("input");
    var u = inp ? inp.value.trim() : "";
    if (u && !safeImg(u)) { inp.setCustomValidity("El link debe empezar con https://"); inp.reportValidity(); inp.setCustomValidity(""); return; }
    if (k >= 0) { estado.premios[k].img = u; marcarSucio(); }
    admin.imgEdit = null; render();
  });

  window.addEventListener("beforeunload", function (ev) {
    if (sucio && admin.puede) { ev.preventDefault(); ev.returnValue = ""; }
  });

  var sigFases = "";
  function firmaFases() { return estado.premios.map(function (p) { return p.id + fase(p); }).join("|"); }
  setInterval(function () {
    var sf = firmaFases();
    if (sigFases && sf !== sigFases && !modal && !vivo()) { sigFases = sf; render(); return; }
    sigFases = sf;
    var els = document.querySelectorAll(".timer[data-cierre]");
    for (var k = 0; k < els.length; k++) {
      var tx = els[k].querySelector(".tx") || els[k], ms = tiempoDe(els[k].getAttribute("data-cierre")) - Date.now();
      tx.textContent = restante(els[k].getAttribute("data-cierre")); els[k].classList.toggle("urg", ms > 0 && ms < 86400000);
    }
  }, 30000);

  /* ================= Inicio ================= */
  function cargarRemoto() {
    return fetch(DOC_URL, { cache: "no-store" }).then(function (r) { return r.ok ? r.json() : null; }).then(function (d) {
      var txt = d && d.fields && d.fields.json && d.fields.json.stringValue;
      if (!txt) return;
      publicado = normalizar(JSON.parse(txt));
      if (!sucio) { estado = clone(publicado); estadoVersion = d.updateTime || ""; render(); }
    }).catch(function () { /* se queda con los datos incluidos en la página */ });
  }
  /* ===== COMPRO (solo LitleJacob): compra de inventarios y cuentas, todo por WhatsApp al número de la tienda ===== */
  function comproPaginaHtml() {
    var wa = function (t) { return waLinkA(TD.wa, t); };
    var tarjeta = function (ico, kicker, titulo, texto, lista, msg, boton, clase) {
      return '<div class="svc frame gold compro-card"><div class="in"><span class="ico">' + ico + '</span><div class="kicker">' + kicker + '</div><h3>' + titulo + '</h3><p>' + texto + '</p>' +
        '<ul class="compro-lista">' + lista.map(function (x) { return '<li>' + x + '</li>'; }).join("") + '</ul>' +
        '<a class="btn ' + clase + '" href="' + esc(wa(msg)) + '" target="_blank" rel="noopener noreferrer">💬 ' + boton + '</a></div></div>';
    };
    var pasos = [["Escríbeme por WhatsApp", "Toca el botón de lo que quieres vender."], ["Muéstrame lo que tienes", "Tu inventario o los exclusivos de tu cuenta."], ["Recibe mi oferta", "Te respondo por el mismo chat."]];
    return '<section class="section gutter" id="compro"><div class="wrap">' +
      '<div class="ipg-crumb"><a href="#inicio">Inicio</a> <span>›</span> <span>Compro inventarios y cuentas</span></div>' +
      '<div class="sec-title"><div class="kicker">Vende con ' + esc(TD.logo1 === "LITLEJACOB" ? "LitleJacob" : TD.nombre) + '</div><h2><span class="t1">Compro</span> <span>inventarios y cuentas</span></h2><div class="orn">◆</div>' +
      '<p class="sub">¿Tienes items o una cuenta de Dota 2 que ya no usas? Escríbeme por WhatsApp y te hago una oferta.</p></div>' +
      '<div class="cards2 compro">' +
      tarjeta("🎒", "Inventarios", "Vende tu inventario", "Compro tus items tradeables de Dota 2. Envíame tu inventario y lo reviso.",
        ["Solo items tradeables", "Envíame el enlace de tu inventario de Steam", "Te respondo por WhatsApp"],
        "Hola " + (TD.logo1 === "LITLEJACOB" ? "LitleJacob" : TD.nombre) + ", estoy interesado en venderte mi inventario de ítems tradeables de Dota 2.", "Quiero vender mi inventario", "btn-yellow") +
      tarjeta("👑", "Cuentas", "Vende tu cuenta", "Compro cuentas de Dota 2 que tengan items exclusivos.",
        ["Arcanas exclusivas", "Sets exclusivos", "Otros cosméticos exclusivos de Dota 2"],
        "Hola " + (TD.logo1 === "LITLEJACOB" ? "LitleJacob" : TD.nombre) + ", quiero venderte mi cuenta de Dota 2, que tiene ítems exclusivos como arcanas y sets exclusivos.", "Quiero vender mi cuenta", "btn-fuchsia") +
      '</div>' +
      '<div class="steps">' + pasos.map(function (p, i) { return '<div class="step frame"><div class="in"><span class="n">' + (i + 1) + '</span><h3>' + p[0] + '</h3><p>' + p[1] + '</p></div></div>'; }).join("") + '</div>' +
      '</div></section>';
  }
  /* ===== RIFAS EN PAUSA (LitleJacob): si el admin apaga las rifas, el cliente ve este aviso en vez de otra sección ===== */
  function rifasPausaHtml() {
    return '<section class="section gutter" id="rifas"><div class="wrap"><div class="sec-title"><div class="kicker">Rifas de Dota 2</div><h2><span class="t1">Rifas</span> <span>en pausa</span></h2><div class="orn">◆</div></div>' +
      '<div class="empty frame"><div class="in"><strong>Por ahora no hay rifas</strong><span>Estamos preparando las próximas. Mientras tanto, mira los Sets Caché y los items.</span>' +
      '<p style="margin-top:16px;display:flex;gap:10px;justify-content:center;flex-wrap:wrap">' + (setsOn() ? '<a class="btn btn-yellow" href="#sets">Ver Sets Caché</a>' : '') + (estado.secciones.items ? '<a class="btn btn-fuchsia" href="#comprar">Ver items</a>' : '') + '</p></div></div></div></section>';
  }
  /* ===== ENLACES VIEJOS de LitleJacob (de cuando tenía varias páginas): se traducen a las rutas de ahora =====
     #items → #comprar · #items/… → #comprar/… · #sets-cache → #sets · #recargar(-wsp/-qr) · #cuenta · #misrifas · ?carrito=1 */
  function enlacesViejos() {
    var h = String(location.hash || "").replace(/^#\/?/, ""), q = location.search, nuevo = null, acc = null;
    if (h === "items") nuevo = "comprar";
    else if (/^items\//.test(h)) nuevo = "comprar/" + h.slice(6);
    else if (h === "sets-cache") nuevo = "sets";
    else if (h === "recargar" || h === "recargar-qr") { nuevo = "inicio"; acc = "recargar"; }
    else if (h === "recargar-wsp") { nuevo = "inicio"; acc = "masWsp"; }
    else if (h === "cuenta") { nuevo = "inicio"; acc = cuenta.perfil ? "miCuenta" : "entrar"; }
    else if (h === "misrifas") { nuevo = "rifas"; acc = "misRifas"; }
    if (/[?&]carrito=1(&|$)/.test(q)) { acc = "carAbrir"; q = q.replace(/([?&])carrito=1(&|$)/, "$1").replace(/[?&]$/, ""); }
    if (nuevo !== null || q !== location.search) try { history.replaceState(null, "", location.pathname + q + "#" + (nuevo !== null ? nuevo : h)); } catch (e) { /* nada */ }
    return acc;
  }
  function hacerAccion(a) {   // dispara la misma acción que un botón con data-a
    if (!a) return;
    setTimeout(function () {
      var raiz = document.getElementById("app"); if (!raiz) return;
      var b = document.createElement("button"); b.type = "button"; b.hidden = true; b.setAttribute("data-a", a);
      raiz.appendChild(b); b.click(); if (b.parentNode) b.parentNode.removeChild(b);
    }, 600);
  }
  var accionInicial = enlacesViejos();

  function revisarHash() {
    if (location.hash !== "#admin") return;
    if (admin.puede) admin.abierto = true; else cuenta.modo = "login";
    render();
  }
  function irASeccion() {
    var h = String(location.hash || "").replace("#", "");
    if (/^item\//.test(h)) { vistaActual = "comprar"; cargarItems(); render(); hidratarImgs(); window.scrollTo(0, 0); var iq = itemPorId(idItemHash()); document.title = iq ? iq.nombre + " • " + TD.nombre : TD.nombre + " · Items, Sets y Rifas de Dota 2 en soles"; return; }
    // Volviendo de un item (botón atrás o la miga "Comprar items"): el catálogo queda en la misma página y altura.
    var deItem = /^#?\/?item\//.test(hashAnterior);
    if (deItem && /^comprar(\/|$)/.test(h)) document.title = TD.nombre + " · Items, Sets y Rifas de Dota 2 en soles";
    if (/^comprar\//.test(h)) { vistaActual = "comprar"; aplicarRutaCatalogo(); var rc = deItem && restaurarCatalogo(); cargarItems(); render(); hidratarImgs(); if (rc) aplicarScrollCatalogo(); else window.scrollTo(0, 0); return; }
    if (h === "comprar" && deItem && restaurarCatalogo("#comprar")) { vistaActual = "comprar"; cargarItems(); render(); hidratarImgs(); aplicarScrollCatalogo(); return; }
    if (h === "comprar" && vistaActual === "comprar") { filtros.tipo = ""; filtros.heroe = ""; filtros.pag = 0; }
    if (!VISTA_HASH[h]) return;
    var antes = vistaActual;
    if (/^perfil/.test(h)) { cuenta.msg = ""; cuenta.msgTipo = ""; cuenta.claveAbierta = false; }
    render();
    if (vistaActual === "perfil") { if (antes !== "perfil") window.scrollTo(0, 0); document.title = "Mi perfil • " + TD.nombre; return; }
    if (vistaActual === "web") { window.scrollTo(0, 0); document.title = "Creación de páginas web • " + TD.nombre; return; }
    if (antes === "perfil" || antes === "web") document.title = TD.nombre + " · Items, Sets y Rifas de Dota 2 en soles";
    var el = (h === "inicio" || h === "rifas" && antes !== vistaActual) ? null : document.getElementById(h);
    if (el) el.scrollIntoView(); else if (antes !== vistaActual || h === "inicio") window.scrollTo(0, 0);
  }
  var hashAnterior = location.hash;
  window.addEventListener("hashchange", function () { var acc = enlacesViejos(); revisarHash(); irASeccion(); hashAnterior = location.hash; hacerAccion(acc); });


  /* Anuncio de promo de primera recarga: quitado (11/11/2026). */
  if (window.cajaGratis) window.cajaGratis.iniciar({ sesion: uidSesion, token: token, perfil: function () { return cuenta.perfil; }, admin: function () { return admin.puede; }, steam: steamIr,
    imgTag: imgTag, hidratar: hidratarImgs, items: function () { return items.lista; }, cargarItems: cargarItems, errSimple: errSimple, render: function () { render(); } });
  // 🎡 Ruleta de regalos (ruleta.js, solo Rayas): sale sola al ganador cuando entra con su cuenta.
  if (window.ruletaRegalo) window.ruletaRegalo.iniciar({ sesion: uidSesion, token: token, perfil: function () { return cuenta.perfil; }, admin: function () { return admin.puede; },
    render: function () { render(); }, errSimple: errSimple, waLink: waLink });
  aplicarRutaCatalogo();
  if (/^#\/?comprar(\/|$)/.test(location.hash)) restaurarCatalogo();   // recargó estando en el catálogo
  render();
  aplicarScrollCatalogo();
  cargarRemoto();
  hacerAccion(accionInicial);
  cargarParts();
  revisarHash();
  (function () { var h = String(location.hash || "").replace("#", ""); var el = (h === "como" || h === "ganadores" || h === "reglas" || h === "sorteo") ? document.getElementById(h) : null; if (el) el.scrollIntoView(); })();
  if (!steamAlCargar() && leerSesion() && !admin.puede) cargarPerfil();
  flyerAlEntrar();
})();
