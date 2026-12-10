# Off Deck — novedades

## 1.15.0
- **Rango TFT · modo partida**: mientras juegas, el widget cambia solo a una vista grande con tu oro, el **interés** que llevas (+1 por cada 10, hasta +5), lo que te falta para el siguiente, tu nivel y el tiempo de partida. Se puede desactivar en sus ajustes.
- **Rango TFT · sesión de hoy**: debajo de tu liga sale cuántas partidas llevas hoy, los LP ganados o perdidos y tu posición media.
- **Rango TFT · estadísticas**: al tocar el widget se abre una ficha con:
  - lo de hoy y lo de las últimas partidas (posición media, % de top 4, % de victorias y racha);
  - una gráfica de LP ganados y perdidos, y cuántas veces has quedado en cada puesto;
  - un aviso amistoso si llevas 3 seguidas por debajo del 4º.
- **Widget nuevo «Objetos TFT»**: chuleta de recetas del set actual. Tocas un componente y te enseña todos los objetos que salen con él; tocando uno, su descripción. También se abre desde el botón «⚔ Objetos» del modo partida.

## 1.14.0
- **Widget «Baterías»**: muestra la batería de ratón, teclado, auriculares y mandos, con una barra de color y un ⚡ si se están cargando.
  - Lee los aparatos **Bluetooth** que enseñan su batería en Windows y los de **Logitech** a través de G HUB (receptor Lightspeed incluido).
  - Avisa en el panel cuando un aparato baja del 20 % y del 10 %, y OFFI te lo recuerda.
- **Widget «Estado de servicios»**: dice si Discord, League/TFT, Steam, Spotify, YouTube, WhatsApp y otros 14 servicios funcionan.
  - Usa las páginas de estado oficiales cuando las hay. Si no, comprueba si el servicio responde desde tu PC, y si no responde nada avisa de que el problema es tu conexión.
  - Al tocar un servicio se abre su página de **Downdetector** en el PC, con los reportes de la gente. Downdetector solo da sus datos con un plan de empresa de pago, por eso no se leen dentro del panel.
  - Puedes añadir otras webs de estado.
- Dos disparadores nuevos en *Automatizar*: **batería baja de un periférico** y **un servicio se cae**.

## 1.13.0
- **Cinco máscaras nuevas** (ya son ocho):
  - **Terminal**: consola verde de las de antes, con barras de texto, cursor parpadeante y líneas de barrido.
  - **Carbono**: salpicadero de coche de carreras, con fibra de carbono, luces de cambio según la CPU y un cuentarrevoluciones naranja.
  - **Minimal**: negro y blanco, solo letras grandes (hora, fecha y cuatro datos).
  - **Aurora**: luces de aurora que se mueven despacio detrás de un cristal, con saludo y cuatro anillos.
  - **Sakura**: tonos pastel claros, acogedora, con saludo, pétalos cayendo y barras suaves.
- **Asistente de máscaras** (menú → *Máscaras*, o *Páginas* → botón de la máscara): eliges el diseño en una galería y después **qué widgets van dentro** (hasta 4).
- **Widgets integrados en la máscara**: los widgets elegidos van en huecos propios de la máscara, con su mismo estilo y marco: esquinas rojas en Reactor, cristal en Neón, borde naranja en Carbono, «>» en Terminal… Nada queda flotando encima. En pantallas alargadas tipo barra los huecos se ponen a la derecha, y en la tablet en vertical, de dos en dos.
- **Todo el panel a juego**: con «Usar este estilo en todas las páginas», el resto de páginas toman el fondo, las tarjetas, la letra y los colores de la máscara, así la segunda página parece parte del mismo diseño. Si luego eliges un tema en *Tema*, se quita ese estilo.
- Al poner una máscara en una página que ya tenía widgets sueltos, se pueden pasar a una página nueva (con el mismo estilo) para que no queden encima del diseño.

## 1.12.2
- **Widgets encima de las máscaras**: en una página con máscara ya puedes añadir widgets (botones, música, Discord…). Se colocan encima del diseño con fondo de cristal translúcido y se mueven y redimensionan igual que siempre.

## 1.12.1
- **Temperatura de la gráfica**: Off Deck reconoce mejor qué sensor es de la gráfica y cuál del procesador (gráficas AMD Radeon, Intel Arc o integradas). Antes, con algunos iconos de LibreHardwareMonitor, la gráfica se confundía con la CPU y salía «–».
- Si falta algún valor, el widget de Temperaturas tiene un botón **«¿Por qué sale «–»?»** con la lista de sensores que ve Off Deck.

## 1.12.0
- **Automatizaciones** (menú → *Automatizar*): reglas del tipo «cuando pase esto, haz aquello» que Off Deck vigila solo.
  - Disparadores: a una hora, al abrir o dejar una app, al empezar o parar la música (Spotify o YouTube), con la temperatura alta, con la CPU muy cargada, al terminar un bloque de Pomodoro, al acabar una partida de TFT (también solo si quedas top 1 o top 4), al llegar una notificación o al encender el PC. Se pueden limitar a ciertos días.
  - Acciones: ir a una página, cambiar el tema, modo reposo, un aviso en pantalla, que OFFI diga algo, el brillo del monitor y todo lo de las macros (apps, webs, música, audio, Discord, OBS, ventanas, atajos, luces…).
  - Trae ideas listas para usar (modo noche a las 23:00, buenos días, aviso de CPU caliente…) y un botón ▶ para probar cada una.
- **Máscaras de visualización**: diseños de pantalla completa con todo integrado, en vez de widgets sueltos. Se eligen por página en *Páginas → Diseño*:
  - **Reactor**: dos esferas grandes de CPU y gráfica con su temperatura, frecuencia y uso; en el centro RAM, disco, red y VRAM.
  - **Neón**: tres paneles (CPU, gráfica y memoria) con anillos de uso y temperatura, consumo, ventilador y una gráfica de la red.
  - **Órbita**: un reloj central con órbitas animadas, CPU y gráfica a los lados y fichas con RAM, disco, red y ventilador.
  - Se adaptan a la tablet, a monitores y a pantallas alargadas tipo barra. En modo edición, el botón ⚙ de la máscara cambia el color principal o vuelve a los widgets.
- Las temperaturas leen también frecuencias, carga y memoria de la gráfica, ventilador y consumo (con LibreHardwareMonitor, o con la gráfica NVIDIA sin instalar nada).

## 1.11.1
- **Prior y Hoi**: ya se puede entrar también desde la tablet (antes solo desde el PC, y desde la tablet no se veía claro por qué fallaba). Si el email o la contraseña no son correctos, se muestra el motivo.
- **Rango TFT**: Off Deck entiende el rango tal como lo devuelve MetaTFT (texto tipo «GOLD II 45 LP»). El diagnóstico muestra una muestra de la respuesta para poder ajustarlo si hiciera falta.

## 1.11.0
- **Prior en el panel**: el widget enseña lo que toca hacer ahora, igual que la pantalla «Ahora» de la app, con el motivo («Vence hoy», «Ya la tienes empezada», «Rápida y con mucho impacto…») y el proyecto. Desde la tablet puedes empezar una tarea, marcarla como hecha o apuntar algo nuevo, que va a la bandeja de Prior. Arriba se ven los pendientes, los que están en marcha y los hechos hoy.
- **Hoi en el panel**: tus chats ordenados por los que tienen mensajes sin leer, con el número de no leídos, el último mensaje y hace cuánto llegó. Al tocar un chat puedes responder, mandar un zumbido 📳 o marcarlo como leído. Hay una opción para ocultar el texto de los mensajes, y OFFI avisa cuando alguien te escribe.
- Para conectar cada app se entra una vez con tu cuenta, desde el PC. Off Deck guarda solo la sesión, nunca la contraseña, y todo pasa por los mismos permisos de seguridad de la app.

## 1.10.0
- **Modo reposo**: si nadie toca la pantalla durante un rato, aparece un reloj grande con tus fotos pasando suavemente y el tiempo; al tocar vuelves al panel. Se configura en el menú → **Reposo**, donde también se puede probar.
- **Notificaciones**: nuevo widget con los avisos de Windows (WhatsApp, Discord, correo, Telegram…), con icono, remitente y hace cuánto llegó. Opciones para ocultar el texto de los mensajes y para mostrar un aviso flotante.
- **Hoy**: widget con saludo, fecha, el tiempo, las citas de hoy, tus 3 prioridades, los minutos de concentración y las partidas de TFT del día.
- **Prioridades**: lista corta con prioridad alta, media o baja (toca la etiqueta para cambiarla) y proyecto con #etiqueta. Las tareas hechas se tachan y desaparecen a los 2 días. Se comparte entre la tablet y las pantallas.
- **Clip de OBS**: botón 🎬 Clip que guarda los últimos segundos con el búfer de repetición de OBS (si está apagado, lo enciende). También disponible como paso de macro.
- **Ventanas**: widget para mandar la ventana que estabas usando al otro monitor, ponerla a la izquierda o a la derecha, maximizarla, minimizarla, centrarla, cerrarla (con confirmación) o mostrar el escritorio. Siempre actúa sobre tu última ventana, no sobre Off Deck. También disponible como paso de macro.
- **6 mascotas nuevas**: Miau (gato), Blub (slime), Drako (dragón), Polo (pingüino), Croac (rana) y Nok (búho). Se eligen en Pet Studio o, en la tablet, desde la ficha de OFFI.

## 1.9.3
- **Rango TFT con el cliente nuevo**: el cliente nuevo de TFT no tiene la API local que tenía el de League, así que el rango, los LP y las últimas partidas se consultan ahora en MetaTFT con tu Riot ID. Off Deck intenta sacar el Riot ID y la región del lanzador de Riot; si no lo consigue, el widget te los pide una vez. Se actualiza cada 3 minutos mientras TFT está abierto, y OFFI sigue reaccionando a cada partida nueva.
- En el diagnóstico ya no aparece "powershell" como programa de Riot.

## 1.9.2
- **Rango TFT con el cliente nuevo**: Off Deck ya busca también el cliente propio de TFT (no solo el de League): mira los programas abiertos, la carpeta de cada ejecutable y todas las carpetas de Riot Games en las unidades C:, D:, E: y F:. Si aun así no conecta, el widget tiene un botón **"¿Lo tienes abierto y no sale?"** que enseña lo que ha encontrado.
- **Códigos del Set 19**: lee el formato nuevo de 3 cifras. Riot aún no ha publicado la tabla de códigos del Set 19, así que Off Deck intenta leerla del cliente de TFT abierto. Si no puede, te pregunta una sola vez qué campeón es cada código nuevo y lo recuerda, de modo que los siguientes códigos se importan solos. Cuando CommunityDragon publique la tabla oficial, se usará automáticamente.

## 1.9.1
- **Cambiar el tamaño desde cualquier lado**: en modo edición los widgets tienen tiradores arriba, abajo, a la izquierda, a la derecha y en las dos esquinas de abajo. Los widgets pegados al borde inferior se pueden estirar hacia arriba.
- **Barra de edición movible**: el botón ⇅ la pasa arriba o abajo y se recuerda. Mientras arrastras un widget, la barra se vuelve casi transparente para no estorbar.

## 1.9.0
- **Importar comps de MetaTFT**: en *Mis comps* → **📋 Importar código**, pega el código del equipo (MetaTFT, tactics.tools, Mobalytics o el propio juego) y Off Deck crea la comp con sus campeones. El botón *Pegar desde el PC* lo coge directamente del portapapeles del ordenador.
- **Exportar al juego**: desde cualquier comp, **Copiar código para el juego** deja el código en el portapapeles del PC, listo para pegarlo en el planificador de TFT.
- **Guía de cuándo subir de nivel**: cada comp puede llevar su plan (Fast 8, Fast 9, reroll de nivel 5, 6 o 7, o uno propio) con la ronda de cada nivel y notas como "Rolldown". Se muestra en el widget y, durante la partida, se marca el siguiente paso.
- **Nuevo widget "Rango TFT"**: emblema de tu liga, LP con barra de progreso, LP ganados o perdidos en la última partida, top 4, posición media y tus últimas 8 posiciones en colores. Puedes elegir cola: clasificatoria, Doble o Hiperrápida. Se lee del cliente de Riot abierto en el PC, sin claves ni cuentas.
- **OFFI reacciona a tus partidas**: celebra los top 1, te anima si quedas abajo y gana experiencia con los top 4.

## 1.8.1
- **Discord sin configurar nada**: el widget funciona nada más ponerlo. *Micro* silencia el micrófono del PC y *Sonido* silencia el audio de Discord, y los dos muestran su estado real. Los atajos de teclado y la API oficial quedan como opciones en los ajustes del widget.
- Las macros con pasos de Discord usan el modo que tengas elegido en el widget.
- Al conectar la API de Discord ahora se ve en todo momento qué está pasando, y los errores aparecen en pantalla.

## 1.8.0
- **Macros**: un botón puede hacer varias cosas seguidas. Por ejemplo, abrir TFT, abrir Discord, pasar el audio a los auriculares e ir a la página TFT. Pasos disponibles: abrir apps, webs o carpetas; atajos; música; salida de audio; Discord; OBS; ir a una página; petición web o luces; esperar; bloquear o suspender. Muchos de estos pasos también sirven como botón suelto.
- **Perfiles automáticos por app**: en *Páginas* puedes elegir con un toque, entre las apps que has usado hace poco, cuáles abren cada página. Nueva opción para volver a la página en la que estabas al dejar de usar esa app.
- **Temperaturas**: widget con la CPU y la gráfica en °C, en verde, ámbar o rojo, y la máxima del día. La gráfica NVIDIA funciona sin instalar nada. Para la CPU (y gráficas AMD o Intel) hay que tener abierto LibreHardwareMonitor con su Remote Web Server activado. OFFI se queja si algo pasa de 88 °C.
- **Pomodoro con estadísticas**: bloques de concentración y descansos (también largos), compartidos entre la tablet y las pantallas. Muestra los minutos de hoy, el gráfico de la semana y la racha de días. OFFI te felicita y gana experiencia con cada bloque.
- **Luces**: widget para encender, apagar y regular el brillo con Home Assistant (Hue, Tapo, Govee, Yeelight, Tuya…). Queda listo para cuando tengas luces. El paso "Petición web" de las macros sirve para otros sistemas.
- **Arreglo importante**: los botones y Discord no encontraban su widget en las pantallas de Windows creadas desde la app de escritorio ("Ese botón ya no existe" o "Atajo no disponible"). Ya funcionan en todas las pantallas.

## 1.7.0
- **Discord con la API oficial**: los botones silencian y ensordecen de verdad y muestran el estado real (también si lo cambias desde Discord). Además ves tu canal de voz con los avatares de quien está dentro, que se iluminan en verde cuando hablan. Se conecta una vez desde el PC en los ajustes del widget (Client ID y Client Secret de tu aplicación de Discord). Los atajos de teclado siguen disponibles como alternativa.
- **Ventanas integradas**: la app de escritorio y el editor ya no tienen la barra blanca de Windows; los botones de minimizar, maximizar y cerrar van sobre fondo oscuro.
- **OFFI más tranquilo**: respira despacio en lugar de botar, reacciona con un gesto suave, pasea cada uno o dos minutos y comenta la música solo al cambiar de canción. Baile nuevo: se balancea de lado a lado. Con música suena se mece suavemente.
- **Música**: con YouTube ya no se muestra la carátula, solo título, canal y botones, así no se deforma al encoger el widget. Nueva opción para ocultar la carátula siempre.
- **Reloj adaptable**: la hora y la fecha se ajustan al ancho y al alto del widget; en tamaños pequeños se oculta la fecha.

## 1.6.1
- **Actualizar ya no es a ciegas**: al pulsar *Descargar e instalar* aparece una ventana con la barra de progreso de la descarga y el aviso de que se está instalando. El progreso también se ve en el icono de la barra de tareas.
- Al volver a abrirse, Off Deck confirma con una notificación que se ha actualizado. Si la actualización no se completó, lo dice y abre la página de descarga del instalador.

## 1.6.0
- **Actualizador nuevo con instalador**: si instalas Off Deck con `Off-Deck-Setup-X.Y.Z.exe`, las actualizaciones se descargan desde GitHub, se verifican con su huella sha512 y se instalan solas al reiniciar, también si está en Archivos de programa. Al arrancar y cada 6 horas comprueba en segundo plano si hay versión nueva y te avisa con una notificación de Windows, pero nunca instala nada sin que lo pidas.
- El repositorio de actualizaciones viene configurado por defecto.
- La copia portable (carpeta con .bat) sigue actualizándose con el zip, que ahora comprueba que la descarga esté completa. Si una versión solo trae instalador, Off Deck lo descarga para que lo abras.
- Nuevo `Publicar versión.bat`: crea el instalador y deja en una carpeta todo lo que hay que subir a la Release, junto con las notas, y abre la página de GitHub ya rellenada.

## 1.5.0
- **OFFI 2.0**: la mascota tiene comida, energía y diversión, y su estado se guarda en el PC: tablet, pantallas y escritorio ven la misma mascota. Gana experiencia si la cuidas y evoluciona en 5 niveles (Bebé → Explorador → Compañero → Veterano → Leyenda), con accesorios y aura.
  - En el panel: tócala para ver su ficha (mimar, comer, jugar a la pelota, dormir, cambiar el nombre), arrástrala a donde quieras (recuerda el sitio) o haz doble toque para mimarla. Se pasea y se sienta encima de los widgets.
  - Reacciona a lo que pasa en el PC: baila con la música y dice qué suena, se queja si la CPU pasa del 85 %, avisa de las notas nuevas de Posdata y saluda a los dispositivos que se emparejan. Pide comida o juego cuando lo necesita y se duerme si se queda sin energía. Nunca "muere": con el PC apagado solo cuentan 8 horas como máximo.
  - En el escritorio también recibe estas reacciones: clic para mimar y clic derecho para dar de comer.
- **Música adaptativa**: el widget cambia de color y diseño según suene Spotify (verde, carátula cuadrada) o YouTube (rojo, miniatura panorámica), con el fondo difuminado de la carátula. Hay una opción de diseño neutro.
- **Cambio de página por música**: en los ajustes del widget eliges a qué página ir cuando empieza a sonar Spotify o YouTube.
- Arreglo: la carátula ya no se sale del widget de música cuando es pequeño.

## 1.4.0
- **Emparejar con QR**: la app de escritorio y `pc.html` muestran un código QR. La tablet lo escanea con la cámara o Google Lens y queda emparejada sin escribir IP ni PIN. El código sirve una sola vez y caduca a los 10 minutos. El PIN sigue disponible como alternativa.
- **Discord arreglado**: las teclas se envían con SendInput, código de escaneo y pulsación sostenida, que Discord sí detecta. Los atajos por defecto pasan a ser **F13 / F14**, teclas que no existen en el teclado físico: no chocan con juegos ni con AltGr (Ctrl+Alt) del teclado español. En los ajustes del widget hay un botón *Enviar a Discord* para que Discord grabe la tecla. Hay que volver a grabar los atajos en Discord una vez.
- **Inicio con Windows opcional**: nuevo interruptor en Configuración (antes se activaba siempre a la fuerza).
- **Datos personales fuera del instalador y del repositorio**: `data/` ya no se empaqueta ni se sube a Git. Los datos de TFT se descargan en el primer arranque.
- **Una sola versión**: app, agente, panel y caché del panel usan la versión de `package.json` (`npm run sync-version`, o automático con `npm version`).
