; Personalización del instalador: pantalla de bienvenida con textos propios (en inglés y en español, según el idioma de Windows).
; Se carga desde package.json > build > nsis > include. Las imágenes laterales y de cabecera salen de scripts/make-installer-art.mjs.
LangString subWelcomeTitle 1033 "Welcome to Subtitle Copilot"
LangString subWelcomeTitle 3082 "Te damos la bienvenida a Subtitle Copilot"
LangString subWelcomeText 1033 "Live English/Spanish captions, AI suggestions and summaries with your own key, and offline tools for interviews, studying, teaching and meetings.$\r$\n$\r$\nThis wizard installs Subtitle Copilot on your computer. Click Next to continue."
LangString subWelcomeText 3082 "Subtítulos en vivo en inglés y español, sugerencias y resúmenes con tu propia clave de IA, y herramientas sin conexión para entrevistas, estudio, clases y reuniones.$\r$\n$\r$\nEste asistente instalará Subtitle Copilot en tu equipo. Pulsa Siguiente para continuar."
!define MUI_WELCOMEPAGE_TITLE "$(subWelcomeTitle)"
!define MUI_WELCOMEPAGE_TEXT "$(subWelcomeText)"

!macro customWelcomePage
  !insertmacro skipPageIfUpdated
  !insertmacro MUI_PAGE_WELCOME
!macroend
