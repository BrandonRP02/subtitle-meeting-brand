# Cambios

## v0.2.1

**Descarga:** `Subtitle-Copilot-Setup-0.2.1.exe`. Si ya tienes la v0.2.0 instalada, la app te ofrece la actualización sola (descarga solo los cambios).

- **Corregido:** el reloj de grabación («00:00») se veía en la barra de título sin reunión en curso, y la barra de descarga del motor de voz y la fila de participantes podían quedar visibles vacías: el estilo de esos elementos anulaba el atributo `hidden`.
- README con capturas nuevas: participantes, traducción, preguntar a tus reuniones, exportar, calendario, primer arranque y privacidad.

## v0.2.0

**Descarga:** `Subtitle-Copilot-Setup-0.2.0.exe` (≈109 MB). La primera vez descarga el motor de voz (versión GPU con NVIDIA, CPU sin ella). Windows SmartScreen puede avisar porque el instalador no está firmado: *Más información › Ejecutar de todas formas*.

- **Participantes:** cada voz de la otra parte se identifica como Persona 1, 2… (huella de voz local) y puedes ponerles nombre. Las sugerencias responden a quien hizo la pregunta.
- **Pregúntale a tus reuniones:** búsqueda en transcripciones, traducciones, resúmenes y memoria, y respuestas de la IA citando la reunión de origen.
- **Calendario** (Google Calendar u Outlook por enlace iCal privado): la próxima reunión como tema con un clic, sus asistentes y un aviso previo con lo pendiente de la última vez.
- **Exportar** a Markdown, PDF, correo o Notion.
- **Privacidad con Gemini:** correos, teléfonos, números largos, las palabras que elijas y (opcional) los nombres se ocultan antes de enviar el texto a Google y se restauran en la respuesta. Contador de cuota diaria.
- **Traducción en vivo** ES↔EN y **atajos** `Ctrl+Alt+1` / `Ctrl+Alt+2` para copiar sugerencias desde cualquier app.
- **Juegos y apps a pantalla completa:** se pausan el fondo de cristal y los subtítulos provisionales.
- **Instalador de 109 MB** (antes 919 MB) y **actualizaciones automáticas**.
- Corregido: sin Ollama instalado, la app podía bloquearse con un error al iniciar una reunión.

## v0.1.0

Primera versión: subtítulos en vivo ES/EN con Whisper en GPU, dos sugerencias de respuesta con Gemini u Ollama, resúmenes con memoria entre sesiones, modo mini y overlay.
