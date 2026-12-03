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

</div>

<p align="center">
  <img src="docs/img/live.png" alt="Pantalla En vivo: subtítulos de la reunión y dos sugerencias de respuesta" width="900" />
</p>

## ¿Qué es?

Una aplicación de escritorio, al estilo de Fireflies, pero que **funciona como app de Windows** y añade un **copiloto en tiempo real**:

1. **Escucha** el audio de la llamada (Zoom, Meet, Teams, Discord… lo que suene en tu PC) y tu micrófono.
2. **Transcribe** en vivo en tu propia GPU con Whisper: la voz nunca sale de tu equipo.
3. Cuando la otra persona termina de hablar, **te propone dos respuestas** coherentes con el tema de la reunión, para que puedas leerlas en voz alta.
4. Al terminar, **resume la reunión** y guarda una **memoria para la próxima llamada**: qué quedó pendiente, qué preparar y qué mejorar. La siguiente reunión del mismo tema arranca con ese contexto.

## Capturas

| Modo mini (siempre visible) | Reuniones: resumen con memoria entre sesiones |
|:---:|:---:|
| <img src="docs/img/mini.png" alt="Modo mini" width="300" /> | <img src="docs/img/meetings.png" alt="Resumen con seguimiento de sesiones anteriores" width="560" /> |

<p align="center">
  <img src="docs/img/settings.png" alt="Ajustes: proveedor de IA, clave de API y aviso de privacidad" width="760" />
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

### Copiloto de respuestas
- **Dos sugerencias**, una directa y una alternativa, en el idioma de la otra persona, que **responden a lo que se preguntó**.
- **En ~0.7 s** desde el subtítulo con `gemini-3.5-flash-lite`, en streaming.
- **Ficha viva de la reunión:** tema, contexto, glosario y pendientes, actualizada en segundo plano para que las respuestas **no se salgan del tema**.
- **Tema opcional** antes de empezar, por ejemplo "Antigravity, programar con agentes de IA".
- **Las sugerencias no desaparecen** mientras la otra persona sigue hablando: se atenúan. Solo se quitan **cuando terminas de leer la última palabra**.

### Resúmenes con memoria entre sesiones
- **Resumen automático** al terminar: resumen, puntos clave, decisiones, tareas, **seguimiento de sesiones anteriores**, **para la próxima llamada** y **cómo mejorar la próxima vez**.
- **Memoria estructurada** de pendientes, preparación, aprendizajes y palabras clave, que se usa en la siguiente reunión relacionada (mismo tema o glosario), tanto **en vivo** como en su resumen.

### Interfaz
- **Cristal líquido** sobre ventana transparente, con fondo desenfocado simulado en Windows 10.
- **Modo mini** con `Ctrl+Shift+M` y **overlay** de subtítulos flotante, que se pueden **ocultar al compartir pantalla**.
- **Modo ahorro** y transparencia ajustable.

## Cómo funciona

```mermaid
flowchart LR
  subgraph PC["Tu PC (nada de voz sale de aquí)"]
    SYS["🔊 Audio del sistema<br/>(loopback WASAPI)"] --> SEG
    MIC["🎙️ Micrófono"] --> SEG
    SEG["Segmentador VAD<br/>(AudioWorklet, 100 ms)"] -->|"frases + tiempos"| MAIN
    MAIN["Proceso principal<br/>(Electron)"] -->|"WAV 16 kHz + vocabulario"| WH["whisper.cpp server<br/>large-v3-turbo · CUDA · Silero VAD"]
    WH -->|texto| MAIN
    MAIN -->|"eco, glosario, turnos"| UI["Interfaz · mini · overlay"]
    MAIN --> DB[("Reuniones JSON<br/>+ memoria")]
    OLL["Ollama llama3.2:3b<br/>(respaldo local)"]
  end
  MAIN -->|"solo texto"| GEM["☁️ Google Gemini<br/>3.5 Flash-Lite"]
  GEM -->|"2 sugerencias · ficha · resumen"| MAIN
  MAIN -.->|"sin clave / sin cuota / sin internet"| OLL
```

**Ciclo de una intervención:**
1. El **AudioWorklet** entrega bloques de 100 ms a 16 kHz. El segmentador corta la frase tras 0.6 s de silencio y anota cuándo empezó y terminó.
2. El proceso principal **normaliza el volumen** y llama a `whisper-server`: búsqueda por haz en las frases finales, con lo dicho antes y el glosario como contexto.
3. Se aplica el **filtro de eco**, que compara tiempos y palabras con lo que dijo la otra persona, y la **corrección por glosario**.
4. Si habló la otra persona, se reúne su **turno** (fragmentos sin pausas de más de 2.5 s) y se piden **2 respuestas** a Gemini con salida JSON estructurada, la ficha de la reunión y las últimas 24 intervenciones.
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
| Instalador | electron-builder (NSIS) |

## Requisitos

- Windows 10 u 11 (64 bits).
- GPU NVIDIA recomendada: probado en una RTX 3050 de 4 GB. Sin ella funciona en CPU, ~10× más lento.
- Node.js 20 o superior (solo para compilar desde el código).
- Una clave gratuita de la API de Gemini ([Google AI Studio](https://aistudio.google.com/apikey)). Es opcional si usas solo la IA local con [Ollama](https://ollama.com/download).

## Instalación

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
npm run dist       # app lista en release/win-unpacked/ e instalador en Instalador/
```

`npm run setup -- --cpu` instala Whisper solo para CPU, mucho más ligero.

## Uso

1. *(Opcional)* Escribe el **tema** de la reunión en la pantalla **En vivo**.
2. Pulsa **Iniciar reunión** y entra a tu llamada.
3. Lee los subtítulos y, cuando la otra persona pregunte algo, **lee una de las dos sugerencias**. Desaparecen al terminar de leerla. Para copiarlas, haz clic.
4. `Ctrl+Shift+M` alterna el **modo mini**.
5. Pulsa **Detener y guardar**. El resumen y la memoria para la próxima llamada aparecen en **Reuniones**.

## Rendimiento medido

Medido en un Ryzen 5 5600H con una RTX 3050 de 4 GB.

| Métrica | Resultado |
|---|---|
| Whisper `large-v3-turbo` (GPU), 9 s de audio | 0.45 – 0.7 s |
| Del subtítulo a la sugerencia en pantalla (Gemini 3.5 Flash-Lite) | **0.64 – 0.89 s** |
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

- **La voz se procesa siempre en tu PC.** A Gemini solo se envía **texto**: la transcripción, la ficha y el tema.
- ⚠️ **En el plan gratuito de Gemini, Google puede usar lo enviado para mejorar sus productos y puede revisarlo personal humano** ([términos](https://ai.google.dev/gemini-api/terms)). Si tus reuniones son confidenciales, usa el **plan de pago** (no se usa para entrenar) o el proveedor **IA local (Ollama)**, con el que nada sale del equipo.
- **La clave de API** nunca está en el código ni en el instalador:
  - se lee de `.env`, excluido de Git;
  - o se guarda cifrada con DPAPI;
  - la interfaz nunca la recibe de vuelta.
- **Electron endurecido:**
  - `contextIsolation`, `sandbox` y sin `nodeIntegration`;
  - puente IPC con **lista blanca de canales**;
  - sin navegación ni ventanas nuevas;
  - identificadores de reunión validados (sin *path traversal*);
  - una sola instancia.
- **Las reuniones se guardan solo en local**, en `%APPDATA%\Subtitle Copilot\data`.

## Estructura del proyecto

```
src/
├─ shared.ts            Tipos y ajustes por defecto compartidos
├─ main/                Proceso principal (Node/Electron)
│  ├─ main.ts           Ventanas, IPC, sesión, eco, sugerencias, ficha, resumen
│  ├─ whisper.ts        Servidor whisper.cpp: arranque, cola, idioma, confianza
│  ├─ ai.ts             Proveedores Gemini/Ollama: streaming, timeouts, respaldo, cuotas
│  ├─ llm.ts            Prompts: sugerencias, ficha de la reunión, resumen con memoria
│  ├─ memory.ts         Relación entre reuniones y memoria para la próxima llamada
│  ├─ store.ts          Ajustes, reuniones y clave cifrada (DPAPI) / .env
│  └─ preload.ts        Puente seguro con lista blanca de canales
└─ renderer/            Interfaz (navegador aislado)
   ├─ app.ts            Pantallas, sugerencias, reuniones, ajustes
   ├─ capture.ts        Captura de audio del sistema y del micrófono
   ├─ segmenter.ts      Detector de voz y segmentación por frases
   ├─ overlay.ts        Subtítulos flotantes
   └─ static/           HTML, CSS (cristal líquido) y AudioWorklet
scripts/                setup (descarga de motores), iconos y post-empaquetado
```

## Limitaciones conocidas

- La búsqueda en Google (grounding) **no está incluida en el plan gratuito**: la ficha se hace con lo que ya sabe el modelo. Para nombres muy nuevos, escríbelos en el campo **Tema**.
- Los límites del plan gratuito de Gemini no son públicos y pueden cambiar. Si se agotan, la app cambia sola a la IA local.
- Separa "Tú" de "Otra persona" por la fuente de audio. **No identifica a varios participantes** remotos (sin diarización).
- El fondo desenfocado de Windows 10 es una **captura simulada** que se refresca al mover o enfocar la ventana, no en tiempo real.

## Licencia

[MIT](LICENSE) © 2026 BrandonRP02
