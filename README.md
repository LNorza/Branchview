# Branchview

Un panel local y ligero para ver el estado de tus repositorios git desde el navegador: **cambios pendientes, grafo de commits y qué falta por subir o bajar**, parecido al *Source Control* de VS Code pero sin abrir VS Code.

- Sin dependencias en ejecución: solo **Node.js ≥ 18** y `git`. El código está en **TypeScript** (`typescript` es solo una herramienta de desarrollo).
- Corre en tu máquina, no manda nada a terceros.
- Solo escribe cuando tú pulsas un botón: preparar/quitar archivos, commit, push, pull (*fast-forward* o `--rebase`), fetch, ramas, merge, rebase, stash y edición de archivos `.env` y ejecución del proyecto (pestaña Run). El rebase reescribe tus commits locales, así que siempre pide confirmación y exige el árbol limpio; no hay `reset --hard`.

## ¿Por qué existe?

El panel de Source Control de VS Code es muy cómodo para dar seguimiento a un repo: muestra los cambios sin commit, el grafo con las ramas y qué commits ya están en el remoto. Pero obliga a abrir un editor completo solo para eso, y trabajando con varios repos se vuelve repetitivo abrir uno por uno.

Las alternativas existentes (lazygit, Sublime Merge, GitKraken, etc.) son buenas, pero son terminal, de pago o más pesadas de lo que hacía falta. Este proyecto nació para tener una herramienta **propia, mínima y fácil de llevar a otro equipo**: se clona, se ejecuta y listo.

## ¿Qué problema resuelve?

| Necesidad | Cómo la resuelve |
|---|---|
| Ver de un vistazo en qué repos tengo trabajo pendiente | Lista lateral con `●` cambios sin commit, `↑` commits por subir y `↓` por bajar |
| Saber qué commits **no he hecho push** | Se marcan en el grafo con un **anillo naranja** |
| Saber qué hay en el remoto que **aún no tengo** | Se marcan con un círculo **punteado azul** |
| Entender cómo se bifurcaron y unieron las ramas | Grafo con carriles de colores, merges, ramas, tags y `origin/*` |
| Revisar cambios antes de commitear | Conflictos, preparados (staged), modificados y sin seguimiento, con su diff |
| Trabajar solo con los repos que me interesan | Tú eliges qué repos seguir; la lista se guarda localmente |

## Instalación

Requisitos: [Node.js](https://nodejs.org) 18 o superior y `git`.

```bash
git clone https://github.com/LNorza/Branchview.git
cd Branchview
npm install      # instala TypeScript y compila
npm start        # arranca en http://localhost:4577
```

**Como aplicación de escritorio** (no necesita Node instalado, solo `git`): descarga el instalador de tu sistema desde *Releases* — `.exe` (Windows), `.dmg` (macOS), `.AppImage` o `.deb` (Linux) — ábrela como cualquier programa y listo. En Windows y macOS puedes activar *Archivo → Abrir al iniciar sesión*. Los instaladores aún no están firmados:
- **Windows:** SmartScreen avisa; pulsa *Más información → Ejecutar de todas formas*.
- **macOS:** clic derecho sobre la app → *Abrir* (o `xattr -cr /Applications/Branchview.app` si dice que está dañada).

**Como comando global** (para usarlo desde cualquier carpeta):

```bash
npm install -g .          # desde el clon; también: npm pack  →  npm i -g branchview-*.tgz
branchview --open         # arranca y abre el navegador
```

Opciones: `-p, --port <n>`, `-o, --open`, `-v, --version`, `-h, --help`.

## Uso

1. Pulsa **＋** y escribe la ruta de un repo, o la de una carpeta (por ejemplo `~/proyectos`) y pulsa *Buscar repos dentro* para marcar varios.
2. Elige un repo en la lista: a la izquierda verás el grafo y a la derecha los cambios pendientes. Haz clic en un archivo para ver su diff.
3. Pulsa **Fetch** para actualizar lo que se sabe del remoto (`git fetch --all --prune`) y que los indicadores `↑`/`↓` sean reales. No toca tu código local.
4. **Preparar y commitear:** pasa el cursor sobre un archivo y pulsa **+** (stage) o **−** (unstage); cada sección tiene un botón para hacerlo con todos. Escribe el mensaje y pulsa **Commit** (o `Ctrl+Enter`). Solo se commitea lo preparado.
5. **Push / Pull:** *Push* sube la rama (si no tiene upstream, la publica con `git push -u origin HEAD`). *Pull* usa `git pull --ff-only`: solo avanza si no hay divergencia; si las ramas divergieron te avisa; entonces usa **Pull --rebase** (reaplica tus commits encima del remoto) o fusiona desde la pestaña **Ramas**.
6. **Detalle de commit:** haz clic en un commit del grafo para ver su mensaje completo, autor, fecha, padres y los archivos que tocó; al elegir un archivo ves su diff dentro de ese commit. Vuelves con **← Grafo** o `Esc`. En merges se compara contra el primer padre.
7. **Ramas** (pestaña del panel derecho): crea una rama desde la actual, cambia de rama (una remota crea su rama local con seguimiento), **fusiona** otra rama en la actual con confirmación y elimina ramas locales (`git branch -d`; si tiene commits sin fusionar te lo advierte antes de forzar).
8. **Merge con conflictos:** queda un aviso arriba con **Abortar merge**. Resuelve los archivos en tu editor, márcalos como resueltos (**+**) y haz **Commit del merge** (el mensaje ya viene propuesto).
   **Rebase:** en la pestaña **Ramas**, **Rebase** sobre otra rama (pide confirmación y exige no tener cambios sin commitear). Si hay conflictos queda un aviso con **Continuar rebase**, **Omitir commit** y **Abortar rebase**: resuelve en tu editor, marca con **+** y continúa. Tras un rebase de commits ya subidos, el push requerirá force (la app no lo hace por ti).
9. **Stash** (pestaña): guarda tus cambios con mensaje (opcionalmente los archivos sin seguimiento), y luego **Aplicar** (conserva el stash), **Pop** (lo elimina) o **×**; **Vaciar** elimina todos (con confirmación). Clic en un stash para ver qué contiene.
    **Env** (pestaña): lista los `.env*` del repo (raíz y subcarpetas), los abre en un editor de texto y guarda con **Guardar** / `Ctrl+S`; también crea archivos nuevos. Marca los que git **no** ignora para que no subas secretos. Solo edita archivos llamados `.env`/`.env.*` dentro del repo (sin symlinks), guarda de forma atómica conservando permisos, y no hace copias de respaldo en el repo (un `.env.bak` podría acabar en un commit).
    **Run** (pestaña, atajo `5`): guarda un comando por repo (se sugiere `npm run dev`/`npm start` según `package.json`; al guardarlo pide confirmación porque se ejecuta en tu máquina) y lo lanza en la carpeta del repo. **Iniciar, Detener (mata también a los procesos hijos) y Reiniciar están en la lista lateral, en cada repo**, así controlas varios a la vez; en la pestaña editas el comando (**Guardar** y **Restablecer** al valor guardado, `Esc`) y puedes limpiar el log. El log aparece en vivo en el panel central (con colores ANSI). Hay un proceso por repo, ▶ en la lista lateral indica cuáles corren, y todos se cierran al salir de la app. Es un ejecutor de logs, no una terminal interactiva: el proceso no recibe teclado (stdin).
10. **Búsqueda de commits:** escribe en el cuadro de arriba (o pulsa `/`) y Enter. Busca por mensaje, autor o hash en todas las ramas, remotas y tags (sin distinguir mayúsculas, texto literal). Clic en un resultado para ver su detalle.
11. **Tablero** (▦ o `b`): todos tus repos en una tabla con rama, cambios, `↑` y `↓`, y botones **Fetch / Pull / Push** por fila; **Fetch todos** y filtro «solo con pendientes».
12. **Refresco automático:** cada 5 s revisa tus repos y recarga el abierto solo si algo cambió (también lo que edites fuera del panel). Se puede apagar con **Auto**; no actúa si la pestaña está oculta ni mientras operas. El cuadro de arriba del listado filtra repos por nombre o rama.
13. **Atajos:** pulsa `?` para verlos (`/` buscar, `r` releer, `f` fetch, `b` tablero, `[` `]` cambiar de repo, `1` `2` `3` pestañas, `Esc` volver).
14. **Versión nueva:** al abrir (y cada 6 h) la app mira en GitHub si hay una release más reciente; si la hay, aparece un aviso en la barra lateral con **Descargar** (abre la página en tu navegador) y **Ahora no**. No descarga ni instala nada: actualizas instalando el nuevo paquete encima (en `.deb`: `sudo apt install ./Branchview-X.Y.Z-linux-amd64.deb`). Solo se envía la consulta pública de la última release, sin datos tuyos. Se desactiva en `?` → *Avisarme cuando haya una versión nueva* o con `BRANCHVIEW_NO_UPDATE_CHECK=1`.
15. El botón **⟳** relee el estado al instante. También se actualiza al volver a la ventana.

Quitar un repo de la lista (`×`) **no borra nada** en disco.

### Configuración (opcional)

Los repos que eliges se guardan en un archivo local, que se busca en este orden: `BRANCHVIEW_CONFIG`; `config.json` en la raíz del proyecto (si existe, p. ej. al usar un clon); y si no, la carpeta de configuración del usuario (`~/.config/branchview` en Linux, `~/Library/Application Support/branchview` en macOS, `%APPDATA%\branchview` en Windows). Al arrancar se imprime cuál se usa. Puedes partir de `config.example.json`.

| Variable | Uso |
|---|---|
| `PORT=5000 npm start` o `--port 5000` | Cambiar el puerto (por defecto 4577) |
| `BRANCHVIEW_CONFIG=/ruta/config.json` | Usar otro archivo de configuración |

## Seguridad

- Escucha solo en `127.0.0.1` y rechaza cualquier cabecera `Host` distinta (protege contra DNS rebinding).
- Solo opera sobre repos de tu lista y ejecuta `git` sin shell (`execFile`), sin interpolar comandos.
- Las rutas de archivos se validan dentro del repo y se pasan a git como nombres literales (sin globs ni opciones).
- Las peticiones que modifican algo exigen una cabecera propia (`X-Requested-With`).
- La interfaz no usa `innerHTML`: mensajes de commit y nombres de archivo nunca se interpretan como HTML.

## App de escritorio (Electron)

La app envuelve el mismo servidor local en una ventana propia (`src/electron/main.ts`): escucha solo en `127.0.0.1`, no abre ventanas externas ni pide permisos del navegador, y comparte la configuración con el comando `branchview`.

| Comando | Qué hace |
|---|---|
| `npm run app` | Compila y abre la app en modo desarrollo |
| `npm run dist:dir` | Genera la app sin instalador en `release/` (para probar) |
| `npm run dist` | Genera los instaladores del sistema donde lo ejecutes |

Cada sistema se compila en su propio sistema (un `.dmg` solo se genera en macOS); para eso `.github/workflows/release.yml` construye los tres al subir una etiqueta `v*` y adjunta los instaladores a una release en borrador. En Linux la app se lanza con `--no-sandbox` (el AppImage y el `.deb` lo incluyen): solo carga su propia interfaz local. El icono es `build/icon.svg` (variante A; las alternativas B y C están en `build/variants/`); `node scripts/make-icons.js <a|b|c>` lo renderiza a `build/icon.png`.

## Publicar una versión

1. Anota los cambios en `CHANGELOG.md` y commitea.
2. `npm version patch -m "chore(release): %s"` (o `minor`/`major`): sube la versión en `package.json`, commitea y crea la etiqueta `vX.Y.Z`.
3. `git push --follow-tags`: GitHub Actions compila los instaladores de Windows, macOS y Linux y los reúne en una **release en borrador**; revísala en *Releases* y publícala.

`.github/workflows/ci.yml` corre el typecheck y las pruebas en los tres sistemas en cada push.

## Desarrollo

```text
src/        servidor (Node) y lógica de git  → compila a dist/
public/     interfaz: app.ts → app.js, más index.html y style.css
```

| Comando | Qué hace |
|---|---|
| `npm start` | Compila y arranca el servidor |
| `npm run dev` | Compila y arranca reiniciando al cambiar `dist/` |
| `npm run build` | Solo compila (servidor y cliente) |
| `npm run typecheck` | Verifica tipos sin generar archivos |
| `npm test` | Compila y ejecuta las pruebas |

Tras editar código hay que volver a compilar (`npm start` ya lo hace) y reiniciar el servidor.

## Hoja de ruta

- [x] **Fase 1:** visualización (repos, cambios pendientes, grafo, fetch)
- [x] **Fase 2:** acciones básicas (stage/unstage, commit, push, pull)
- [x] **Fase 3:** ramas, merge, stash y detalle de commit
- [x] **Fase 4:** refresco automático, tablero multi-repo, búsqueda, atajos y empaquetado

## Licencia

[MIT](LICENSE)
