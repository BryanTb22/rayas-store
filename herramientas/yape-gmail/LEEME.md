# Recarga automática con Yape — cómo activarla

El cliente elige cuánto recargar (S/ 10 a S/ 500) y la web le da un **monto con céntimos** (ej. S/ 50.13) que vale **10 minutos**.
Lo yapea al QR, al BCP le llega el Yape, el BCP manda el correo "Constancia de recepción de Yapeo" a **valentincondezo3@gmail.com**
y este script lo pasa a la tienda, que suma el saldo sola. Cada recarga avisa a Telegram (@rayas_pedidos_bot).

- Los Yapes **sin céntimos** (ventas por WhatsApp) el script ni los envía.
- Un Yape con céntimos que no coincide con ninguna recarga (pagó tarde u otro monto) **no suma** y llega a Telegram como
  "⚠️ Yape con céntimos sin acreditar" para que lo cargues a mano.
- El script solo acepta correos **firmados por el BCP** (DKIM y DMARC válidos). Un correo falso no carga saldo.
- Si el BCP deja de mandar el correo (por ejemplo, si cambias en la app BCP las "Notificaciones por correo"), la recarga automática deja de funcionar.

## Orden para activarlo (una sola vez)

1. **Clave compartida.** Inventa una clave larga (ej. 40 letras y números al azar) y guárdala en Firebase:
   `npx -y firebase-tools@latest functions:secrets:set YAPE_GMAIL_CLAVE`
2. **Desplegar las funciones nuevas** (solo estas dos):
   `npx -y firebase-tools@latest deploy --only functions:rayas:recargaYape,functions:rayas:pagoYape --non-interactive`
3. **Script en el Gmail** (con la sesión de valentincondezo3@gmail.com):
   1. Abrir https://script.google.com → **Nuevo proyecto** → nombre "Rayas Yape".
   2. Borrar lo que haya y pegar todo `Codigo.gs`. Guardar.
   3. ⚙️ Configuración del proyecto → **Propiedades de la secuencia de comandos** → agregar `CLAVE` = la misma clave del paso 1.
   4. Elegir la función **instalar** → Ejecutar → dar los permisos (leer Gmail y conectarse a servicios externos).
      Marca como "vistos" los correos que ya existen y deja la revisión cada minuto.
4. **Publicar la web** (unir la rama `recarga-yape` a `main`).
5. **Panel admin → Página → 💜 Yape → "⚡ Recarga automática con Yape"** → encender → **Publicar**.
6. **Probar** con una recarga real de S/ 10 desde una cuenta de cliente. En Telegram debe llegar "💜 Recarga con Yape acreditada".

Para apagarla: el interruptor del paso 5 (la opción desaparece de la web). Para detener el script: ejecutar **desinstalar**.

## Dónde mirar si algo falla
- script.google.com → el proyecto → **Ejecuciones**: cada minuto una fila; ahí sale lo que respondió la tienda.
- Firestore: `rayas_yape_recargas` (montos pedidos), `rayas_yape_correos` (Yapes con céntimos recibidos y si se acreditaron).
- Las reglas de Firestore no deben dejar que el navegador lea ni escriba `rayas_yape_*` (solo las funciones). Si hay una regla
  general que lo permita, agregar: `match /rayas_yape_recargas/{d} { allow read, write: if false; }` (igual para `rayas_yape_montos` y `rayas_yape_correos`).
