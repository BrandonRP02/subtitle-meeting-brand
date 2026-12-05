<div align="center">

<img src="assets/logo.svg" width="96" alt="Logo de Subtitle Copilot" />

# Subtitle Copilot

**Copiloto de reuniones para Windows: subtítulos en vivo en español e inglés, sugerencias de qué responder en menos de un segundo y resúmenes que recuerdan lo que quedó pendiente de una llamada a la siguiente.**

![Windows](https://img.shields.io/badge/Windows-10%20%7C%2011-0078D6?logo=windows&logoColor=white)
![Electron](https://img.shields.io/badge/Electron-45-47848F?logo=electron&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)
![Whisper](https://img.shields.io/badge/whisper.cpp-CUDA-76B900?logo=nvidia&logoColor=white)
![Gemini](https://img.shields.io/badge/Google%20Gemini-API-4285F4?logo=google&logoColor=white)
![Ollama](https://img.shields.io/badge/Ollama-respaldo%20local-000000)
![Licencia MIT](https://img.shields.io/badge/licencia-MIT-green)
[![CI](https://github.com/BrandonRP02/subtitle-meeting-brand/actions/workflows/ci.yml/badge.svg)](https://github.com/BrandonRP02/subtitle-meeting-brand/actions/workflows/ci.yml)
[![Descargar](https://img.shields.io/github/v/release/BrandonRP02/subtitle-meeting-brand?label=descargar)](https://github.com/BrandonRP02/subtitle-meeting-brand/releases/latest)

</div>

<p align="center">
  <img src="docs/img/live.png" alt="Pantalla En vivo: subtítulos con el nombre de cada participante, traducción al español y dos sugerencias de respuesta" width="900" />
</p>

## ¿Qué es?

Una aplicación de escritorio, al estilo de Fireflies, pero que **funciona como app de Windows** y añade un **copiloto en tiempo real**:

1. **Escucha** el audio de la llamada (Zoom, Meet, Teams, Discord… lo que suene en tu PC) y tu micrófono.
2. **Transcribe** en vivo en tu propia GPU con Whisper: la voz nunca sale de tu equipo.
3. **Distingue a cada participante** por su voz (Persona 1, Persona 2… a quienes puedes poner nombre) y, si quieres, **traduce en vivo** lo que dicen.
4. Cuando alguien termina de hablar, **te propone dos respuestas** coherentes con el tema de la reunión, para que puedas leerlas en voz alta.
5. Al terminar, **resume la reunión** y guarda una **memoria para la próxima llamada**: qué quedó pendiente, qué preparar y qué mejorar. La siguiente reunión del mismo tema arranca con ese contexto, y puedes **preguntarle a todas tus reuniones** («¿qué le prometí a Juan sobre el presupuesto?»).

## Capturas

| Modo mini (siempre visible) | Reuniones: participantes, exportar y memoria entre sesiones |
|:---:|:---:|
| <img src="docs/img/mini.png" alt="Modo mini con subtítulo traducido y sugerencias" width="300" /> | <img src="docs/img/meetings.png" alt="Detalle de una reunión: exportar a Markdown, PDF, correo o Notion, nombres de participantes y resumen con seguimiento de sesiones anteriores" width="560" /> |

| Preguntar a tus reuniones | Antes de empezar: calendario y primer arranque |
|:---:|:---:|
| <img src="docs/img/ask.png" alt="Respuesta a «¿Qué le prometí a Laura sobre la demo?» con citas a las reuniones de origen" width="430" /> | <img src="docs/img/start.png" alt="Aviso de la próxima reunión del calendario y descarga del motor de voz en el primer arranque" width="430" /> |

<p align="center">
  <img src="docs/img/settings.png" alt="Ajustes: traducción en vivo, distinguir participantes por voz, privacidad con Gemini y contador de cuota" width="760" />
</p>

> Las capturas usan contenido y fondo de demostración.

## Características

### Transcripción
- **Subtítulos en vivo ES/EN** con `whisper.cpp` (`large-v3-turbo`) en GPU NVIDIA (CUDA), con respaldo automático a CPU.
- **Dos fuentes separadas:** audio del sistema ("Otra persona", capturado por loopback WASAPI) y micrófono ("Tú").
- **Detección de voz en dos capas:** energía con histéresis y ruido adaptativo en la app, más Silero VAD en el motor. Así no hay "alucinaciones" con el silencio.
- **Filtro de eco:** si tus altavoces suenan y el micrófono recoge a la otra persona, no se duplica en "Tú".
- **Idioma automático** con corrección: se detecta por intervención y por fuente; si no es ES/EN, se repite forzando el último idioma válido.
- **Vocabulario de la reunión:** los nombres propios del glosario se pasan a Whisper, y sus variantes mal escritas (`anti-gravity` → `Antigravity`) se corrigen solas.
- **Cada participante por separado:** una huella de voz local (MFCC + tono, sin modelos ni GPU) agrupa las frases de la otra parte en **Persona 1, Persona 2…**, cada una con su color. Les pones nombre con un clic y ese nombre se usa en los subtítulos, las sugerencias, el resumen y las búsquedas.
- **Traducción en vivo** ES↔EN debajo de cada frase (también en el overlay), agrupando varias frases por petición para ahorrar cuota.

### Copiloto de respuestas
- **Dos sugerencias**, una directa y una alternativa, en el idioma de la otra persona, que **responden a lo que se preguntó**.
- **En ~0.7 s** desde el subtítulo con `gemini-3.5-flash-lite`, en streaming (depende de la carga del servicio de Google).
- **Ficha viva de la reunión:** tema, contexto, glosario y pendientes, actualizada en segundo plano para que las respuestas **no se salgan del tema**.
- **Tema opcional** antes de empezar, por ejemplo "Antigravity, programar con agentes de IA".
- **Las sugerencias no desaparecen** mientras la otra persona sigue hablando: se atenúan. Solo se quitan **cuando terminas de leer la última palabra**.
- **Con varios participantes**, la sugerencia responde a quien hizo la pregunta (el turno se corta cuando cambia la voz).
- **Atajos:** `Ctrl+Alt+1` / `Ctrl+Alt+2` copian la sugerencia desde cualquier app (Zoom, Meet, Teams…) durante la reunión; `Ctrl+1` / `Ctrl+2` dentro de la ventana.

### Resúmenes con memoria entre sesiones
- **Resumen automático** al terminar: resumen, puntos clave, decisiones, tareas, **seguimiento de sesiones anteriores**, **para la próxima llamada** y **cómo mejorar la próxima vez**.
- **Memoria estructurada** de pendientes, preparación, aprendizajes y palabras clave, que se usa en la siguiente reunión relacionada (mismo tema o glosario), tanto **en vivo** como en su resumen.
- **Pregúntale a tus reuniones:** búsqueda por palabras (BM25 con raíces, en transcripciones, traducciones, resúmenes y memoria) y respuestas de la IA **citando la reunión** de donde sale cada dato. Si no hay coincidencias exactas (otro idioma, sinónimos), la IA lee los resúmenes recientes.
- **Exportar** cada reunión a **Markdown**, **PDF**, **correo** (borrador dirigido a los asistentes del calendario) o **Notion** (con tu integración).

### Calendario
- Conecta **Google Calendar u Outlook** pegando su **enlace privado iCal** (sin cuentas ni permisos de OAuth; se guarda cifrado).
- La pantalla **En vivo** muestra la próxima reunión y la usa como **tema** con un clic (o sola, si empiezas sin tema); sus **asistentes** se guardan para el resumen y el correo.
- **Aviso de Windows** unos minutos antes, con **lo que quedó pendiente** de las reuniones anteriores del mismo tema.
- Soporta zonas horarias (también las de Windows que usa Outlook) y eventos repetidos (`RRULE` diaria/semanal/mensual/anual, `EXDATE`, instancias movidas).

### Privacidad y cuota con Gemini
- **Ocultación reversible:** correos, teléfonos, números largos (cuentas, tarjetas, documentos), enlaces con tokens, las palabras que elijas y, si quieres, los nombres de los participantes se sustituyen por marcadores (`[EMAIL_1]`, `[DATO_2]`…) **antes de salir del PC**. La respuesta llega con esos marcadores y la app pone de nuevo los datos reales: tú los ves, Google no.
- **Contador de cuota diaria** (peticiones y tokens, reiniciado a medianoche hora del Pacífico, como el plan gratuito), con aviso al llegar al 80 % del límite que configures.

### Interfaz
- **Cristal líquido** sobre ventana transparente, con fondo desenfocado simulado en Windows 10.
- **Modo mini** con `Ctrl+Shift+M` y **overlay** de subtítulos flotante, que se pueden **ocultar al compartir pantalla**.
- **Modo ahorro** y transparencia ajustable.
- **Juegos y apps a pantalla completa:** se detectan (la misma señal que usa Windows para silenciar notificaciones) y se pausan el fondo de cristal y los subtítulos provisionales para no restarles rendimiento.

### Instalación y actualizaciones
- **Instalador pequeño:** el motor de voz y el modelo (~0.6–1 GB) se descargan **la primera vez**, con progreso y reanudación. Con GPU NVIDIA se baja la versión CUDA y `large-v3-turbo`; sin ella, la de CPU y `small`, que va fluido.
- **Actualizaciones automáticas** desde GitHub Releases: la app instalada descarga la nueva versión en segundo plano y ofrece **Reiniciar para actualizar**. La copia portátil solo avisa.
- **CI en GitHub Actions:** cada cambio pasa el chequeo de tipos y las pruebas; al publicar una etiqueta `vX.Y.Z` se compila el instalador en Windows y se publica la release.

## Cómo funciona

```mermaid
flowchart LR
  subgraph PC["Tu PC (nada de voz sale de aquí)"]
    SYS["🔊 Audio del sistema<br/>(loopback WASAPI)"] --> SEG
    MIC["🎙️ Micrófono"] --> SEG
    SEG["Segmentador VAD<br/>(AudioWorklet, 100 ms)"] -->|"frases + tiempos"| MAIN
    MAIN["Proceso principal<br/>(Electron)"] -->|"WAV 16 kHz + vocabulario"| WH["whisper.cpp server<br/>large-v3-turbo · CUDA · Silero VAD"]
    WH -->|texto| MAIN
    MAIN -->|"eco, glosario, turnos,<br/>huella de voz"| UI["Interfaz · mini · overlay"]
    MAIN --> DB[("Reuniones JSON<br/>+ memoria + búsqueda")]
    RED["Ocultación de datos<br/>[EMAIL_1]…"]
    CAL["📅 Calendario iCal"] --> MAIN
    OLL["Ollama llama3.2:3b<br/>(respaldo local)"]
  end
  MAIN --> RED -->|"solo texto, sin datos sensibles"| GEM["☁️ Google Gemini<br/>3.5 Flash-Lite"]
  GEM -->|"sugerencias · ficha · traducción<br/>resumen · respuestas"| MAIN
  MAIN -.->|"sin clave / sin cuota / sin internet"| OLL
```

**Ciclo de una intervención:**
1. El **AudioWorklet** entrega bloques de 100 ms a 16 kHz. El segmentador corta la frase tras 0.6 s de silencio y anota cuándo empezó y terminó.
2. El proceso principal **normaliza el volumen** y llama a `whisper-server`: búsqueda por haz en las frases finales, con lo dicho antes y el glosario como contexto.
3. Se aplica el **filtro de eco**, que compara tiempos y palabras con lo que dijo la otra persona, y la **corrección por glosario**. Si la frase es de la otra parte, su **huella de voz** decide qué participante es.
4. Si habló la otra parte, se reúne su **turno** (fragmentos de la misma voz sin pausas de más de 2.5 s) y se piden **2 respuestas** a Gemini con salida JSON estructurada, la ficha de la reunión y las últimas 24 intervenciones. Antes de enviarlo, los datos sensibles se cambian por marcadores. Si la traducción está activada, la frase se traduce en paralelo.
5. Cada 5 frases (o cada minuto), en segundo plano, se actualiza la **ficha** de la reunión. Al terminar se genera el **resumen** y la **memoria** con las reuniones relacionadas.

## Tecnologías

| Parte | Tecnología |
|---|---|
| App de escritorio | Electron 45 (ventana transparente sin marco, `contextIsolation` + `sandbox`) |
| Lenguaje | TypeScript estricto, empaquetado con esbuild |
| Audio | Web Audio API: `getDisplayMedia` con loopback, `AudioWorklet` |
| Transcripción | whisper.cpp `whisper-server` (CUDA 12), modelo `ggml-large-v3-turbo-q5_0`, Silero VAD |
| IA en la nube | Google Gemini API (`streamGenerateContent`, SSE, `responseJsonSchema`, `thinkingLevel: MINIMAL`) |
| IA local | Ollama + `llama3.2:3b` (respaldo, o proveedor principal sin internet) |
| Instalador | electron-builder (NSIS) + electron-updater (GitHub Releases) |
| Pruebas | `node --test` (28 pruebas: segmentador, huella de voz, glosario, turnos, privacidad, calendario, búsqueda, exportación) + GitHub Actions |

## Requisitos

- Windows 10 u 11 (64 bits).
- GPU NVIDIA recomendada: probado en una RTX 3050 de 4 GB. Sin ella funciona en CPU, ~10× más lento.
- Node.js 20 o superior (solo para compilar desde el código).
- Una clave gratuita de la API de Gemini ([Google AI Studio](https://aistudio.google.com/apikey)). Es opcional si usas solo la IA local con [Ollama](https://ollama.com/download).

## Instalación

**Para usarla:** descarga el instalador desde [Releases](https://github.com/BrandonRP02/subtitle-meeting-brand/releases/latest). La primera vez descarga el motor de voz (verás el progreso en **En vivo**). Como el instalador no está firmado con un certificado de pago, Windows SmartScreen puede avisar: **Más información › Ejecutar de todas formas**.

**Para compilarla desde el código:**

```bash
git clone https://github.com/BrandonRP02/subtitle-meeting-brand.git
cd subtitle-meeting-brand
npm install
npm run setup      # descarga whisper-server (CUDA), el modelo large-v3-turbo, Silero VAD y llama3.2:3b (si tienes Ollama)
```

Configura tu clave de Gemini, de una de dos formas:
- **Archivo `.env`:** copia `.env.example` como `.env` y pon `GEMINI_API_KEY=tu_clave`. Va en la raíz del proyecto, o junto a `Subtitle Copilot.exe` en la versión empaquetada.
- **Desde la app:** pégala en **Ajustes › Inteligencia artificial**. Se guarda **cifrada** con DPAPI de Windows.

```bash
npm start          # ejecutar en desarrollo
npm run check      # chequeo de tipos + pruebas
npm run dist       # app portátil en release/win-unpacked/ (con los modelos) e instalador pequeño en Instalador/
```

**Publicar una versión:** sube el número en `package.json`, crea la etiqueta y súbela (`git tag v0.2.1 && git push --tags`). GitHub Actions compila el instalador y lo publica; las apps instaladas se actualizan solas. Para firmarlo, añade los secretos `CSC_LINK` (certificado .pfx en base64) y `CSC_KEY_PASSWORD` al repositorio.

`npm run setup -- --cpu` instala Whisper solo para CPU, mucho más ligero.

## Uso

1. *(Opcional)* Escribe el **tema** de la reunión en la pantalla **En vivo**.
2. Pulsa **Iniciar reunión** y entra a tu llamada.
3. Lee los subtítulos y, cuando la otra persona pregunte algo, **lee una de las dos sugerencias**. Desaparecen al terminar de leerla. Para copiarlas, haz clic o pulsa `Ctrl+Alt+1` / `Ctrl+Alt+2`.
4. Escribe el **nombre** de cada participante en la fila *Participantes* que aparece al detectar sus voces.
5. `Ctrl+Shift+M` alterna el **modo mini**.
6. Pulsa **Detener y guardar**. El resumen y la memoria para la próxima llamada aparecen en **Reuniones**, donde puedes **buscar**, **✨ Preguntar** y **exportar**.

En **Ajustes** puedes conectar el calendario y Notion, activar la traducción, elegir qué datos ocultar a Google y ver la cuota del día.

## Rendimiento medido

Medido en un Ryzen 5 5600H con una RTX 3050 de 4 GB.

| Métrica | Resultado |
|---|---|
| Whisper `large-v3-turbo` (GPU), 9 s de audio | 0.45 – 0.7 s |
| Del subtítulo a la sugerencia en pantalla (Gemini 3.5 Flash-Lite) | **0.64 – 0.89 s** en un día normal; 1 – 3 s cuando el servicio de Google va cargado (la propia API tardaba entonces 0.9 – 2.2 s) |
| Huella de voz de una frase (identificar al participante) | < 40 ms (frase de 14 s) |
| Traducción en vivo de una frase | ~1 s, en paralelo (no retrasa las sugerencias) |
| Preguntar a tus reuniones | 1.4 – 2.7 s |
| Resumen de una reunión corta (Gemini) | ~1 – 4.5 s |
| CPU con la app abierta sin reunión | ~0 % |
| CPU en reunión en silencio | 6 – 8 % |
| VRAM con Gemini (solo Whisper) | ~0.9 GB; liberada al terminar |

Las claves de esa eficiencia:
- Sin animaciones continuas: en ventanas transparentes de Windows, cada fotograma se copia a memoria.
- Un solo desenfoque de fondo.
- Procesos de IA con prioridad baja.
- Modelos descargados de memoria al terminar la reunión.
- Conexión con Google precalentada y reutilizada mediante `net.fetch` de Chromium.

## Privacidad y seguridad

- **La voz se procesa siempre en tu PC** (también la huella de voz de cada participante). A Gemini solo se envía **texto**: la transcripción, la ficha y el tema, **con los datos sensibles sustituidos por marcadores** (correos, teléfonos, números largos y las palabras que elijas).
- ⚠️ **En el plan gratuito de Gemini, Google puede usar lo enviado para mejorar sus productos y puede revisarlo personal humano** ([términos](https://ai.google.dev/gemini-api/terms)). Si tus reuniones son confidenciales, usa el **plan de pago** (no se usa para entrenar) o el proveedor **IA local (Ollama)**, con el que nada sale del equipo.
- **La clave de API, el enlace del calendario y el token de Notion** nunca están en el código ni en el instalador:
  - se lee de `.env`, excluido de Git;
  - o se guardan cifrados con DPAPI;
  - la interfaz nunca la recibe de vuelta.
- **Electron endurecido:**
  - `contextIsolation`, `sandbox` y sin `nodeIntegration`;
  - puente IPC con **lista blanca de canales**;
  - sin navegación ni ventanas nuevas;
  - identificadores de reunión validados (sin *path traversal*);
  - una sola instancia;
  - el PDF se genera en una ventana oculta **sin JavaScript**.
- **Las reuniones se guardan solo en local**, en `%APPDATA%\Subtitle Copilot\data`.

## Estructura del proyecto

```
src/
├─ shared.ts            Tipos y ajustes por defecto compartidos
├─ main/                Proceso principal (Node/Electron)
│  ├─ main.ts           Ventanas, IPC, sesión, eco, sugerencias, ficha, resumen, traducción
│  ├─ whisper.ts        Servidor whisper.cpp: arranque, cola, idioma, confianza
│  ├─ ai.ts             Proveedores Gemini/Ollama: streaming, timeouts, respaldo, ocultación, cuota
│  ├─ llm.ts            Prompts: sugerencias, ficha, resumen con memoria, traducción, preguntas
│  ├─ text.ts           Turnos, glosario, lectura de sugerencias, idioma (puro, con pruebas)
│  ├─ speakers.ts       Huella de voz (MFCC + tono) y agrupación de participantes
│  ├─ privacy.ts        Ocultación reversible de datos sensibles
│  ├─ search.ts         Índice BM25 de reuniones y contexto para "Preguntar"
│  ├─ memory.ts         Relación entre reuniones y memoria para la próxima llamada
│  ├─ ics.ts            Lector de calendarios iCal (zonas horarias, repeticiones)
│  ├─ calendar.ts       Próximas reuniones y avisos
│  ├─ report.ts         Documento de la reunión: Markdown, HTML (PDF) y bloques de Notion
│  ├─ export.ts         Guardar Markdown/PDF, correo y Notion
│  ├─ fullscreen.ts     Detección de juegos/apps a pantalla completa
│  ├─ setup.ts          Descarga del motor de voz en el primer arranque
│  ├─ updater.ts        Actualizaciones automáticas (GitHub Releases)
│  ├─ usage.ts          Contador de cuota diaria de Gemini
│  ├─ store.ts          Ajustes, reuniones y secretos cifrados (DPAPI) / .env
│  └─ preload.ts        Puente seguro con lista blanca de canales
└─ renderer/            Interfaz (navegador aislado)
   ├─ app.ts            Pantallas, sugerencias, reuniones, ajustes
   ├─ capture.ts        Captura de audio del sistema y del micrófono
   ├─ segmenter.ts      Detector de voz y segmentación por frases
   ├─ overlay.ts        Subtítulos flotantes
   └─ static/           HTML, CSS (cristal líquido) y AudioWorklet
tests/                  Pruebas (node --test), compiladas con esbuild sin Electron
scripts/                setup (descarga de motores), pruebas, iconos y post-empaquetado
.github/workflows/      CI: tipos + pruebas en cada cambio; instalador y release con cada etiqueta
```

## Limitaciones conocidas

- La búsqueda en Google (grounding) **no está incluida en el plan gratuito**: la ficha se hace con lo que ya sabe el modelo. Para nombres muy nuevos, escríbelos en el campo **Tema**.
- Los límites del plan gratuito de Gemini no son públicos y pueden cambiar. Si se agotan, la app cambia sola a la IA local.
- La **identificación de participantes** es un método ligero (huella de voz media, sin redes neuronales): distingue bien voces distintas (p. ej. graves y agudas), pero dos voces muy parecidas pueden quedar como la misma persona, y si dos personas hablan a la vez sin pausa la frase se asigna a una. Puedes corregir los nombres después.
- El calendario se lee por su **enlace iCal** (solo lectura). Repeticiones muy complejas (p. ej. "el segundo martes de cada mes") se aproximan.
- La exportación a **Notion** necesita una integración propia; el **correo** abre un borrador con el resumen (los enlaces `mailto:` tienen un límite de longitud, la transcripción no cabe).
- El instalador **no está firmado** con un certificado de pago, así que SmartScreen puede avisar la primera vez.
- El fondo desenfocado de Windows 10 es una **captura simulada** que se refresca al mover o enfocar la ventana, no en tiempo real.

## Licencia

[MIT](LICENSE) © 2026 BrandonRP02
