# PPM · peaks per minute

App web instalable (PWA) que escucha un sonido repetitivo durante 5 segundos, cuenta los picos y calcula los **PPM** (picos por minuto). Sugiere canciones a ±5 PPM y guarda un historial en el propio móvil.

## Archivos

| Archivo | Para qué sirve |
|---|---|
| `index.html` | Estructura de las pantallas |
| `styles.css` | Diseño (paleta Lavanda, Nunito y Fredoka) |
| `app.js` | Lógica: micrófono, tap, resultado, historial, canciones y ajustes |
| `detector.js` | Cálculo de picos y PPM |
| `songs.js` | **Lista de canciones**: es el archivo que puedes editar |
| `manifest.webmanifest`, `sw.js`, `icons/` | Lo necesario para instalarla y usarla sin conexión |

## Publicarla en GitHub Pages (gratis)

1. Crea una cuenta en [github.com](https://github.com) si no tienes.
2. Pulsa **New repository** (botón verde «New»). Ponle un nombre, por ejemplo `ppm`, déjalo como **Public** y pulsa **Create repository**.
3. En la página del repositorio, pulsa **uploading an existing file** (o *Add file › Upload files*).
4. Arrastra **todo el contenido** de la carpeta `ppm-app` (los archivos y la carpeta `icons`, no la carpeta en sí) y pulsa **Commit changes**.
5. Ve a **Settings › Pages**. En *Source* elige **Deploy from a branch**, rama **main** y carpeta **/ (root)**. Pulsa **Save**.
6. En uno o dos minutos aparecerá la dirección, del tipo `https://TU-USUARIO.github.io/ppm/`. Esa es tu app.

La web tiene que ser `https` para que el navegador deje usar el micrófono; GitHub Pages ya lo es.

## Instalarla en el móvil

- **Android (Chrome):** abre la dirección y pulsa **Instalar app** en el aviso o en el menú ⋮. También aparece un botón «Instalar PPM» en Ajustes.
- **iPhone (Safari):** abre la dirección, pulsa **Compartir** y luego **Añadir a pantalla de inicio**.

La primera vez que pulses «Escuchar 5 s» el móvil pedirá permiso para el micrófono.

## Editar la lista de canciones

Abre `songs.js` (en GitHub: entra en el archivo y pulsa el lápiz ✎). Cada línea es una canción:

```js
{ titulo: "Shape of You", artista: "Ed Sheeran", genero: "Pop", ppm: 96 },
```

- **Revisa los PPM de la lista inicial**: son aproximados y algunos pueden estar mal.
- Respeta las comillas y la coma del final.
- Después de guardar cambios, abre `sw.js` y sube el número de la versión (`ppm-v1` → `ppm-v2`) para que los móviles que ya tienen la app instalada descarguen la lista nueva.

## Cómo funciona la medición

- Escucha 5 s y mide el nivel de sonido unas 190 veces por segundo.
- El umbral se calcula solo a partir del ruido de fondo y del sonido más fuerte (en Ajustes se puede desactivar y hacer un ajuste fino).
- Un pico es un salto de nivel por encima del umbral, con al menos 0,2 s entre picos.
- Los PPM salen de la media de los intervalos regulares entre picos, ignorando los que no encajan. Rango: 40–220 PPM. Hacen falta al menos 3 picos.
- En modo Tap, la cuenta atrás de 5 s empieza con el primer toque.

Los datos (historial y ajustes) se guardan solo en el navegador del móvil. Si se borran los datos del navegador, se pierde el historial.
