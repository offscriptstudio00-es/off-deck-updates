# Off Deck Desktop 1.3.4

Off Deck permite abrir dashboards independientes en las pantallas de Windows o conectar una tablet por Wi-Fi mediante el agente local.

## Inicio
- `Abrir Off Deck Desktop.bat`: inicia la aplicación.
- `Crear instalador Off Deck.bat`: genera el instalador de Windows.
- `Detener Off Deck.bat`: detiene el agente y la aplicación.

## OFFI
OFFI vive por defecto dentro de la pantalla Off Deck. En tabletas conectadas por Wi-Fi aparece integrada en el dashboard, no como una ventana flotante sobre el escritorio de Windows. Desde Pet Studio se puede enviar al escritorio principal. El modelo geométrico 3D se incluye en `desktop/assets/offi-model.glb` y su render conceptual en `desktop/assets/offi-3d-concept.png`.

## Biblioteca de widgets
Los widgets existentes están organizados en carpetas: Sistema y PC, Productividad, Multimedia, Accesos y control, Información y Personalización. Usa el buscador para encontrarlos.

## Datos
La configuración del usuario se conserva en `%APPDATA%/off-deck-data` al actualizar la aplicación.


### OFFI 2D (1.3.5)
OFFI ahora incluye tres mascotas seleccionables (Robo, Glim y Foxy) con spritesheets animados de cuatro fotogramas, reacciones y animaciones de reposo, paseo, alegría, baile y sueño. La selección se sincroniza con las pantallas Off Deck y el modo escritorio.


## Actualizaciones integradas

En Ajustes → Actualizaciones puedes configurar el repositorio público de GitHub con el formato `usuario/repositorio`. Off Deck comprueba si hay una Release más reciente al abrir la aplicación y permite descargarla e instalarla. Cada Release debe llevar una etiqueta `vX.Y.Z` y adjuntar el paquete `Off-Deck-Desktop-X.Y.Z.zip`. El actualizador está preparado para la edición portable ejecutada desde su carpeta mediante `Abrir Off Deck Desktop.bat`; conserva `node_modules` y los datos de usuario de `%APPDATA%`.

## Publicar una versión nueva (1.6.0 en adelante)
Es automático con GitHub Actions:
1. Sube la versión en `package.json` con `npm version minor` (o `patch`). Así se sincronizan el agente, el panel y la caché.
2. Añade arriba en `CHANGELOG.md` el apartado `## X.Y.Z` con las novedades.
3. Sube los cambios a `main`. GitHub crea en Windows el instalador y el zip y publica la Release con esas notas en unos 3 minutos (pestaña **Actions**).

Quien tenga Off Deck instalado con el `.exe` recibirá el aviso y se actualizará solo. Las copias portables usan el zip.
Sin GitHub Actions también se puede publicar a mano con **Publicar versión.bat**.
