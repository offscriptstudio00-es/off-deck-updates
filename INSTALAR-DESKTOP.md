# Off Deck Desktop 1.3.4

1. Cierra Off Deck completamente desde el icono de la bandeja del sistema.
2. Extrae el ZIP en una carpeta nueva.
3. Ejecuta `Abrir Off Deck Desktop.bat`.
4. Abre Pet Studio para mostrar OFFI en la pantalla Off Deck o enviarla al escritorio principal.
5. En Widgets encontrarás la biblioteca agrupada por categorías y con buscador.

Los dashboards y la configuración del usuario siguen guardándose en `%APPDATA%/off-deck-data`.

## OFFI
- Por defecto vive dentro del dashboard Off Deck (incluido el cliente Wi-Fi de la tablet).
- Es pequeña, se desplaza dentro del área visible del dashboard y reacciona al tocarla.
- Desde Pet Studio o el menú de la bandeja se puede enviar al escritorio principal.
- `desktop/assets/offi-model.glb` contiene el modelo 3D geométrico exportado; `offi-3d-concept.png` es el render de referencia mostrado en la interfaz.

## Instalador
Ejecuta `Crear instalador Off Deck.bat` en Windows para generar el instalador NSIS en `release`.


OFFI 1.3.5 incorpora tres mascotas 2D animadas seleccionables desde Pet Studio.


## Actualizaciones integradas

En Ajustes → Actualizaciones puedes configurar el repositorio público de GitHub con el formato `usuario/repositorio`. Off Deck comprueba si hay una Release más reciente al abrir la aplicación y permite descargarla e instalarla. Cada Release debe llevar una etiqueta `vX.Y.Z` y adjuntar el paquete `Off-Deck-Desktop-X.Y.Z.zip`. El actualizador está preparado para la edición portable ejecutada desde su carpeta mediante `Abrir Off Deck Desktop.bat`; conserva `node_modules` y los datos de usuario de `%APPDATA%`.
