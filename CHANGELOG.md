# Cambios

## 0.2.0

- **Aviso de versión nueva:** al abrir (y cada 6 h) la app consulta en GitHub si hay una release más reciente y lo muestra en la barra lateral, con un botón para abrir la página de descarga. No descarga ni instala nada. Se desactiva desde la ayuda (`?`) o con `BRANCHVIEW_NO_UPDATE_CHECK=1`.
- **Corregido:** el icono de la app no aparecía en el menú de aplicaciones de Linux. El `.deb` solo traía un PNG de 1024 px, un tamaño que el tema de iconos no indexa; ahora se instalan los tamaños estándar de 16 a 512 px.

## 0.1.0

Primera versión.

- Panel local de repos git: cambios pendientes, grafo de commits y qué falta por subir o bajar.
- Acciones: stage/unstage, commit, push, pull (solo fast-forward), fetch.
- Ramas (crear, cambiar, borrar, fusionar), merge con conflictos y stash.
- Detalle de commit: archivos tocados y diff por archivo.
- Refresco automático, tablero multi-repo, búsqueda de commits y atajos de teclado.
- Comando `branchview` y app de escritorio (Windows, macOS y Linux).
