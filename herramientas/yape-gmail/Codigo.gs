/**
 * Rayas Store — Recarga automática con Yape.
 * Va en script.google.com con la cuenta de Gmail que recibe los correos del BCP (valentincondezo3@gmail.com).
 *
 * Cada minuto busca los correos "Constancia de recepción de Yapeo" del BCP, comprueba que de verdad
 * los mandó el BCP (firma DKIM que pone Gmail) y manda a la tienda solo los que tienen céntimos
 * (los de las recargas). Los Yapes redondos (ventas por WhatsApp) ni se envían.
 *
 * Instalación: ver LEEME.md (pegar este código, guardar la clave y ejecutar "instalar" una vez).
 */

var URL_TIENDA = "https://us-central1-litlejacob-store.cloudfunctions.net/pagoYape";
var BUSQUEDA = 'from:notificaciones@notificacionesbcp.com.pe subject:"recepción de Yapeo" newer_than:1d';
var MAX_VISTOS = 400;   // cuántos correos ya procesados se recuerdan

function revisarYapes() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) return;   // ya hay otra revisión corriendo
  try {
    var props = PropertiesService.getScriptProperties();
    var clave = props.getProperty("CLAVE");
    if (!clave) throw new Error("Falta la CLAVE en Configuración del proyecto → Propiedades de la secuencia de comandos.");
    var vistos = JSON.parse(props.getProperty("VISTOS") || "[]");
    var nuevos = false;

    var hilos = GmailApp.search(BUSQUEDA, 0, 30);
    hilos.forEach(function (hilo) {
      hilo.getMessages().forEach(function (m) {
        var id = m.getId();
        if (vistos.indexOf(id) >= 0) return;
        if (!/recepci[oó]n de Yapeo/i.test(m.getSubject())) return;           // en el mismo hilo puede haber otros correos
        if (!esDelBcp(m)) { marcar(vistos, id); nuevos = true; console.warn("Correo NO firmado por el BCP, ignorado: " + id); return; }

        var texto = m.getPlainBody() || "";
        var monto = /Recibiste un yapeo de S\/\s*([\d,]+\.(\d{2}))/i.exec(texto);
        if (!monto || monto[2] === "00") { marcar(vistos, id); nuevos = true; return; }   // sin céntimos: venta por WhatsApp

        var r = UrlFetchApp.fetch(URL_TIENDA, {
          method: "post", contentType: "application/json", muteHttpExceptions: true,
          headers: { "X-Yape-Clave": clave },
          payload: JSON.stringify({ correoId: id, texto: texto.slice(0, 1500), fechaCorreo: m.getDate().getTime() })
        });
        if (r.getResponseCode() === 200) { marcar(vistos, id); nuevos = true; console.log("Enviado " + monto[1] + " → " + r.getContentText()); }
        else console.error("La tienda respondió " + r.getResponseCode() + ": " + r.getContentText() + " (se reintenta en 1 minuto)");
      });
    });
    if (nuevos) props.setProperty("VISTOS", JSON.stringify(vistos.slice(-MAX_VISTOS)));
  } finally {
    lock.releaseLock();
  }
}

// Gmail anota en la cabecera Authentication-Results si la firma del remitente es válida.
// Así un correo falso que diga "Recibiste un yapeo de S/ 500" no sirve para cargar saldo.
function esDelBcp(m) {
  var de = String(m.getFrom() || "");
  if (!/<?notificaciones@notificacionesbcp\.com\.pe>?\s*$/i.test(de)) return false;
  var ar = String(m.getHeader("Authentication-Results") || "");
  return /dkim=pass[^;]*header\.i=@notificacionesbcp\.com\.pe/i.test(ar) && /dmarc=pass/i.test(ar);
}

function marcar(vistos, id) { if (vistos.indexOf(id) < 0) vistos.push(id); }

// Ejecutar UNA vez: crea la revisión automática cada minuto (y quita las anteriores para no duplicar).
function instalar() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === "revisarYapes") ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger("revisarYapes").timeBased().everyMinutes(1).create();
  // Los correos que ya están en la bandeja se marcan como vistos para no mandar Yapes viejos.
  var props = PropertiesService.getScriptProperties();
  var vistos = [];
  GmailApp.search(BUSQUEDA, 0, 50).forEach(function (h) { h.getMessages().forEach(function (m) { vistos.push(m.getId()); }); });
  props.setProperty("VISTOS", JSON.stringify(vistos.slice(-MAX_VISTOS)));
  console.log("Listo: revisión cada minuto. Correos anteriores marcados como vistos: " + vistos.length);
}

// Para apagarlo.
function desinstalar() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === "revisarYapes") ScriptApp.deleteTrigger(t); });
  console.log("Revisión automática apagada.");
}
