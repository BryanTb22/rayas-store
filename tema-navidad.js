/* =====================================================================
   TEMA NAVIDAD · opción A "Nieve ligera": copos pequeños cayendo despacio por toda la página.
   Pocos copos (según el tamaño de la pantalla), no bloquean clics y se pausan si la pestaña no se ve.
   Si el cliente tiene "reducir movimiento" activado en su equipo, no cae nieve.
   ===================================================================== */
(function () {
  "use strict";
  if (window.NV) return;
  try { if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return; } catch (e) { /* sin matchMedia */ }

  var cv = document.createElement("canvas");
  cv.id = "nvNieve"; cv.setAttribute("aria-hidden", "true");
  document.body.appendChild(cv);
  var cx = cv.getContext("2d"), dpr = Math.min(2, window.devicePixelRatio || 1), copos = [], corriendo = false;

  function nuevo(arriba) {
    return { x: Math.random() * cv.width, y: arriba ? -8 * dpr : Math.random() * cv.height,
      r: (0.9 + Math.random() * 1.9) * dpr, v: (0.3 + Math.random() * 0.6) * dpr,
      f: Math.random() * 6.28, a: 0.35 + Math.random() * 0.45 };
  }
  function medir() {
    cv.width = innerWidth * dpr; cv.height = innerHeight * dpr;
    var n = Math.round(Math.min(70, Math.max(18, innerWidth * innerHeight / (1920 * 1080) * 55)));
    copos = []; for (var i = 0; i < n; i++) copos.push(nuevo(false));
  }
  function cuadro() {
    if (!corriendo) return;
    cx.clearRect(0, 0, cv.width, cv.height);
    for (var i = 0; i < copos.length; i++) {
      var c = copos[i];
      c.y += c.v; c.f += 0.012; c.x += Math.sin(c.f) * 0.3 * dpr;
      if (c.y > cv.height + 6 * dpr) copos[i] = c = nuevo(true);
      cx.beginPath(); cx.arc(c.x, c.y, c.r, 0, 6.283);
      cx.fillStyle = "rgba(240,246,255," + c.a + ")"; cx.fill();
    }
    requestAnimationFrame(cuadro);
  }
  function encender() { if (corriendo) return; corriendo = true; cv.style.display = ""; requestAnimationFrame(cuadro); }
  function apagar() { corriendo = false; cv.style.display = "none"; }

  var rt;
  addEventListener("resize", function () { clearTimeout(rt); rt = setTimeout(medir, 150); });
  document.addEventListener("visibilitychange", function () { if (document.hidden) corriendo = false; else if (cv.style.display !== "none") { corriendo = false; encender(); } });

  medir(); encender();
  window.NV = { apagar: apagar, encender: encender };
})();
