# Cambios

## 0.4.1

- **Corregido:** en la app de escritorio, Run no encontraba `node`, `npm`, `pnpm` ni `yarn` instalados con nvm, fnm o volta, porque al abrirla desde el menú no heredaba el PATH de la terminal. Ahora toma el PATH de tu shell de login.

## 0.4.0

- **Run desde la lista de repos:** cada repo muestra sus botones de iniciar, detener y reiniciar (o configurar el comando) a la derecha de la rama y los indicadores de cambios, subir y bajar. También hay un botón para restablecer el comando.
- **Iconos de Lucide** en lugar de caracteres sueltos, con icono y texto centrados en todos los botones.
- **Mejorado:** el log de Run se limita y agrupa para que no se trabe con procesos muy verbosos.

## 0.3.0

- **Rebase y Pull --rebase:** en la pestaña Ramas, **Rebase** sobre otra rama; junto a Pull, **Pull --rebase**. Piden confirmación y exigen el árbol limpio. Si hay conflictos queda un aviso con **Continuar rebase**, **Omitir commit** y **Abortar rebase**. Tras rebasar commits ya subidos, el push requiere force (la app no lo hace).
- **Editor de `.env`:** pestaña **Env** para listar, editar y crear archivos `.env*` del repo, con aviso si git no los ignora. Guarda de forma atómica y solo acepta archivos `.env*` dentro del repo.
- **Run:** pestaña **Run** para ejecutar el proyecto (p. ej. `npm run dev`), ver sus logs en vivo y **Detener** (con sus procesos hijos), **Reiniciar** o limpiar. Los procesos se cierran al salir de la app.
- **Corregido:** `npm start` y `npm run dev` no arrancaban el servidor (ejecutaban `dist/server.js` en lugar de `dist/cli.js`).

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
