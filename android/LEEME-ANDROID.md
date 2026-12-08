# Off Deck para la tablet (app de Android)

Una app mínima que abre el panel de tu PC a pantalla completa, sin barras ni avisos de Chrome
y con la pantalla siempre encendida. No hace falta tocar `chrome://flags`.

## Crear la app (una vez, unos 5 minutos)

1. Android Studio → **New Project** → **Empty Views Activity**.
   - Name: `Off Deck`
   - Package name: `com.offscript.offdeck`
   - Language: **Kotlin** · Minimum SDK: **API 26**
2. Sustituye estos dos archivos del proyecto por los de esta carpeta:
   - `app/src/main/java/com/offscript/offdeck/MainActivity.kt`
   - `app/src/main/AndroidManifest.xml`
   (Si usaste otro package, cambia la primera línea de `MainActivity.kt`.)
3. Icono (opcional): clic derecho en `res` → New → **Image Asset** → elige `icono-off-deck.png`.
4. Conecta la tablet por USB (con Depuración USB activada) y pulsa **Run ▶**.
   O bien: Build → **Build APK(s)** y pasa el APK a la tablet.

## Usarla

- La primera vez te pide la dirección del PC (la de `http://localhost:7420/pc.html`) y luego el PIN.
- Para cambiar de PC: menú ⋯ del panel → **Cambiar PC**.
- Si el PC está apagado, muestra "Esperando a tu PC…" y reintenta sola.
- Para salir: desliza desde el borde para ver las barras y usa el botón de inicio.
