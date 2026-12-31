# Cambios

## 1.0.0

Primera versión estable de la reescritura: Tauri 2 + núcleo Rust + React, con un diseño nuevo, ramas dinámicas y paleta de comandos.

- **Tablero:** todos los repos en una tabla (`Ctrl+Shift+B`) con rama, estado en palabras y **Fetch / Pull / Push** por fila; **Buscar cambios en todos** (con 3 repos a la vez y sin detenerse si uno falla) y filtro «solo con pendientes». Pull solo avanza si no hay divergencia; Push publica la rama si aún no tiene servidor.
- **Rendimiento:** el grafo se guarda en caché mientras ninguna rama, etiqueta ni HEAD se mueva (el vigilante avisa con cada archivo que cambia); el estado de varios repos se lee con pocas lecturas a la vez; compilación de release con LTO y optimización máxima en el núcleo.
- **Accesibilidad:** el historial es una lista enfocable que se recorre con `↑` `↓`, `j` `k`, `Inicio`, `Fin` y `Re Pág`/`Av Pág`, y anuncia el commit activo a los lectores de pantalla; la tabla del tablero tiene título y cabeceras; los avisos se anuncian en una región `aria-live` y `Esc` cierra el tablero.
- **Aviso de versión nueva:** unos segundos después de abrir consulta la última release publicada y ofrece abrir sus novedades. Se desactiva desde la paleta; no descarga ni instala nada.
- **Instaladores:** flujo de **Release** que, al subir una etiqueta `v*`, compila `.dmg` (Apple Silicon e Intel), `.msi`/`.exe`, `.AppImage`, `.deb` y `.rpm` y deja un borrador de release. Antes verifica que la etiqueta coincida con la versión del proyecto (`pnpm check:versions`, también en el CI).
- **Seguridad:** la política de contenido solo permite conectarse a la API de GitHub (para el aviso de versión) y el permiso de abrir enlaces se limita a `localhost`, `127.0.0.1` y las releases del proyecto.
- **Documentación:** README reescrito con atajos, estructura y cómo publicar.

## 0.10.0

Run y Env, ahora en el núcleo Rust.

- **Run:** pestaña con el comando del repo (se sugiere `npm/pnpm/yarn/bun run dev`, `cargo run` o `go run .` según el proyecto), **Iniciar**, **Reiniciar** y **Detener**, estado («en ejecución desde hace 3 min», «terminó con error (código 1)»), botón **Abrir localhost:PUERTO** cuando el proceso imprime una dirección local, filtro, **Copiar** y **Limpiar**. Al guardar un comando nuevo se pide confirmación porque se ejecuta en tu equipo.
- **Controles en la lista de repos:** Iniciar, Reiniciar y Detener al pasar el cursor, y `▶ :PUERTO` mientras corre; varios repos a la vez, uno por repo.
- **Log en vivo con colores:** la salida llega por eventos en lotes (sin sondeo), con los colores ANSI de la terminal adaptados al tema, hasta 5000 líneas por repo y renderizado virtualizado.
- **Detener de verdad:** el proceso corre en su propio grupo y se detiene con todos sus hijos (SIGTERM y, si no cede en 5 s, SIGKILL; `taskkill /T` en Windows), así no queda nada ocupando el puerto. Todos se cierran al salir de la app.
- **PATH del shell de login:** `node`, `npm`, `pnpm`, `cargo` o el `git` de Homebrew se encuentran aunque abras la app desde el menú.
- **Env:** editor de archivos `.env` (raíz y hasta 3 niveles), crear archivos nuevos, avisa si no están en `.gitignore`, `Ctrl+S` para guardar. Guarda de forma atómica conservando permisos (0600 si es nuevo); rechaza rutas fuera del repo, nombres que no sean `.env*` y enlaces simbólicos.
- **Paleta:** comandos para iniciar, detener y reiniciar el proyecto y para cambiar de vista (`Ctrl+Shift+R` abre Run).
- **Vistas centrales:** Historial, Run y Env en pestañas sobre la columna central.

## 0.9.0

Ramas dinámicas y paleta de comandos.

- **Paleta de comandos (`Ctrl+Shift+P`, `⌘⇧P` en macOS):** minimodal con búsqueda difusa y los atajos a la derecha. Comandos de ramas, sincronización (fetch, pull, pull --rebase, push, sincronizar), cambios (preparar todo, escribir el mensaje del commit), stash, repositorios y actualizar. Cada comando se declara una vez y alimenta la paleta y los atajos.
- **Cambio de rama sin pestañas:** el selector de la cabecera y `Ctrl+B` abren la lista de ramas con búsqueda (locales y remotas sin copia local, con ↑↓ y antigüedad); escribir un nombre nuevo ofrece crearla. **Doble clic** en una rama del grafo (o en su etiqueta) cambia a ella.
- **Menú contextual en el grafo:** cambiar a una rama, fusionarla en la actual, eliminarla, crear rama o etiqueta en ese commit, ir a un commit sin rama, eliminar etiquetas y copiar el hash.
- **Cambios sin guardar al cambiar:** diálogo con «Guardarlos en stash y cambiar» o «Llevarlos conmigo». Si el cambio falla, el stash se restaura solo; al volver a la rama se ofrece recuperarlos. El aviso tras cambiar ofrece **Volver a «rama»**.
- **Ramas:** crear (y cambiar), renombrar, fusionar y eliminar; si git avisa de commits sin fusionar, se pide una segunda confirmación antes de forzar.
- **Mejorado:** el historial se adapta a ventanas estrechas (oculta hash y avatar) y las horas son más cortas («hace 3 sem.»).

## 0.8.0

Acciones: ya se puede trabajar con git desde la app.

- **Preparar y commit:** preparar/quitar archivos o grupos, descartar cambios y borrar archivos nuevos (con confirmación), mensaje de commit con borrador por repo, **Commit** (`Ctrl+Enter`) y **Commit y subir**. Tras un commit, el aviso ofrece **Deshacer** (solo si HEAD no cambió).
- **Sincronización:** un botón en la cabecera que hace lo que toca (Publicar rama, Subir, Traer o Sincronizar) y otro para buscar cambios. Sincronizar trae, reaplica tus commits y sube, pidiendo confirmación.
- **Stash:** pestaña para guardar (con o sin archivos nuevos), aplicar, aplicar y quitar, y eliminar.
- **Merge:** aviso de merge en curso con conflictos y botón para cancelarlo; el núcleo ya expone merge, etiquetas (crear/borrar) y cancelar merge (su interfaz llega en la 0.9).
- **Errores explicados:** los fallos de git se muestran en un diálogo con qué pasó y qué hacer, y el texto original copiable.
- **Seguridad de operaciones:** un cerrojo por repo evita que dos operaciones de escritura se pisen; los botones se bloquean mientras corre una; git nunca pide nada por terminal; hooks con límite de 15 minutos.

## 0.7.0

Núcleo Rust de lectura: la app ya lista repos, muestra su estado, el grafo y los diffs.

- **`branchview-core` (libgit2):** estado (preparados, modificados, nuevos, conflictos, rama, ↑↓ frente al servidor), grafo con carriles estables y etiquetas de rama/etiqueta/HEAD, diff de archivo y detalle de commit, huella de referencias, lista de repos en JSON y descubrimiento de repos dentro de una carpeta.
- **Vigilante de archivos** (`notify`): avisa a la interfaz al cambiar archivos, índice o ramas, sin vigilar `node_modules`/`target`. La ventana también se relee al recuperar el foco.
- **Interfaz:** lista de repos con estado en palabras, grafo virtualizado con carriles y chips de ramas, panel de cambios, diff y detalle de commit.
- **IPC:** comandos asíncronos fuera del hilo de la interfaz; errores tipados `{ code, message }`.
- **Dependencias:** Rust mínimo 1.100; versiones de Tauri y sus plugins alineadas con los paquetes de npm.

## 0.6.0

Inicio de la reescritura hacia la 1.0: Tauri 2 + núcleo Rust + React. La app anterior (0.5) queda en la rama `legacy-0.5`.

- **Nuevo stack:** workspace de Cargo con `crates/branchview-core` (lógica sin Tauri) y `src-tauri` (IPC); frontend con Vite, React 19 y Tailwind 4; pnpm.
- **Sistema de diseño:** tema oscuro casi negro con acento cian; todos los tokens en `src/styles/tokens.css` y documentados en `DESIGN.md`.
- **Componentes base:** botones, campos, casilla, diálogo, menús, tooltip con atajo, avisos con acción, estados vacíos y de carga.
- **CI:** tipos, pruebas y build del frontend; pruebas y clippy de Rust en Linux, Windows y macOS.
- **Retirado:** servidor Node, interfaz anterior y empaquetado con Electron (siguen en `legacy-0.5`).

## 0.5.0

Interfaz pensada para entenderse sin saber git de memoria.

- **Barra de estado con Sincronizar:** bajo el nombre del repo, una frase dice cómo está tu rama frente al servidor (al día, commits por subir, cambios por traer, cambios en los dos lados, rama sin publicar o sin servidor) y cuándo se revisó por última vez. Un solo botón hace lo que toca (**Subir**, **Traer**, **Sincronizar** o **Publicar rama**); siempre consulta el servidor primero y pide confirmación antes de reaplicar tus commits. Fetch, Pull, Pull --rebase y Push pasan al menú **Más**, con nombres claros y el comando git debajo.
- **Panel de Cambios con casillas:** una sola lista de archivos; marcados = entran en el commit. Cada archivo dice si está editado, nuevo o borrado. Selector de **tipo de commit** (feat, fix, docs…) con explicación, ámbito opcional y vista previa del mensaje, y botón **Commit y subir**. Los conflictos tienen su propia sección con **Resuelto**.
- **Run:** barra sobre el log con el estado (en ejecución y desde cuándo, detenido, falló) e **Iniciar**, **Reiniciar** y **Detener**. Las direcciones del log (`localhost:3000`, `http://…`) se abren con un clic en el navegador y aparece el botón **Abrir localhost:PUERTO**; en la lista de repos se ve **● :PUERTO** mientras corre. Filtro del log, **Copiar** y panel **Cómo arrancar este proyecto**.
- **Historial más legible:** separadores por día, horas relativas («hace 3 h», «ayer 14:21»), el tipo de commit como etiqueta de color e interruptor **Mi rama / Todas**.
- **Errores explicados:** se muestran en un diálogo con scroll que se puede copiar (antes era un aviso que no dejaba leer ni copiar), con una explicación de qué pasó y qué hacer para los errores comunes (alguien subió antes, credenciales, sin conexión, hooks que fallan, conflictos…).
- **Lista de repos y tablero en palabras:** «2 cambios · 1 por subir · 3 por traer» en lugar de símbolos, y columna **Estado** en el tablero.
- **Mejorado:** pestañas en una sola línea con contador, más contraste en el texto secundario y foco visible al usar el teclado.
- **Corregido:** commit, push, pull, merge y rebase se cancelaban a los 2 minutos aunque un hook (p. ej. pruebas en pre-push) siguiera trabajando; ahora el límite es de 15 minutos y, si se alcanza, el error lo dice claramente.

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
