/* =====================================================================
   TEMA AÑO NUEVO 2027 · fuegos artificiales dorados detrás del contenido de la página.
   Pocos y suaves (uno cada 2 a 4 segundos), no bloquean clics y se pausan si la pestaña no se ve.
   Si el cliente tiene "reducir movimiento" activado en su equipo, no hay fuegos.
   ===================================================================== */
(function () {
  "use strict";
  if (window.AN) return;
  try { if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return; } catch (e) { /* sin matchMedia */ }

  var cv = document.createElement("canvas");
  cv.id = "anFuegos"; cv.setAttribute("aria-hidden", "true");
  // Va justo después del fondo del tema (detrás de todo el contenido); si no existe, al inicio de la página.
  var ref = document.getElementById("tnParticulas") || document.getElementById("tnFondo");
  if (ref && ref.parentNode) ref.parentNode.insertBefore(cv, ref.nextSibling); else document.body.insertBefore(cv, document.body.firstChild);

  var cx = cv.getContext("2d"), dpr = Math.min(2, window.devicePixelRatio || 1), W = 0, H = 0;
  var chispas = [], cohetes = [], corriendo = false, proximo = 0;
  var COL = ["#ffd760", "#fff3c4", "#ffc93c", "#ffb020", "#ffe9a8"];

  function medir() { W = innerWidth; H = innerHeight; cv.width = W * dpr; cv.height = H * dpr; cx.setTransform(dpr, 0, 0, dpr, 0, 0); }
  function lanzar() {
    var x = W * (0.12 + Math.random() * 0.76);
    cohetes.push({ x: x, y: H + 10, vy: -(H * 0.011 + Math.random() * 3), meta: H * (0.12 + Math.random() * 0.33), c: COL[Math.floor(Math.random() * COL.length)] });
  }
  function explotar(x, y, c) {
    var n = W < 700 ? 34 : 52;
    for (var i = 0; i < n; i++) {
      var a = (i / n) * Math.PI * 2 + Math.random() * 0.2, v = 1.2 + Math.random() * 2.4;
      chispas.push({ x: x, y: y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vida: 1, c: Math.random() < 0.18 ? "#ffffff" : c });
    }
  }
  function cuadro(t) {
    if (!corriendo) return;
    if (t > proximo) { lanzar(); proximo = t + 2000 + Math.random() * 2200; }
    // borra dejando una estela corta
    cx.globalCompositeOperation = "destination-out"; cx.fillStyle = "rgba(0,0,0,.22)"; cx.fillRect(0, 0, W, H);
    cx.globalCompositeOperation = "lighter";
    for (var j = cohetes.length - 1; j >= 0; j--) {
      var r = cohetes[j]; r.y += r.vy; r.vy *= 0.985;
      cx.globalAlpha = 0.7; cx.fillStyle = r.c; cx.beginPath(); cx.arc(r.x, r.y, 1.6, 0, 6.283); cx.fill();
      if (r.y <= r.meta || r.vy > -1.2) { explotar(r.x, r.y, r.c); cohetes.splice(j, 1); }
    }
    for (var i = chispas.length - 1; i >= 0; i--) {
      var p = chispas[i]; p.x += p.vx; p.y += p.vy; p.vy += 0.03; p.vx *= 0.986; p.vy *= 0.986; p.vida -= 0.011;
      if (p.vida <= 0) { chispas.splice(i, 1); continue; }
      cx.globalAlpha = p.vida * 0.9; cx.fillStyle = p.c; cx.beginPath(); cx.arc(p.x, p.y, 2, 0, 6.283); cx.fill();
    }
    cx.globalAlpha = 1;
    requestAnimationFrame(cuadro);
  }
  function encender() { if (corriendo) return; corriendo = true; cv.style.display = ""; requestAnimationFrame(cuadro); }
  function apagar() { corriendo = false; cv.style.display = "none"; }

  var rt;
  addEventListener("resize", function () { clearTimeout(rt); rt = setTimeout(medir, 150); });
  document.addEventListener("visibilitychange", function () { if (document.hidden) corriendo = false; else if (cv.style.display !== "none") encender(); });

  medir(); encender();
  window.AN = { apagar: apagar, encender: encender };
})();
