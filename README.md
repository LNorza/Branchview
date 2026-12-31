# Branchview

Cliente git de escritorio, ligero y moderno: **cambios pendientes, grafo de commits, ramas dinámicas, paleta de comandos y ejecución de tus proyectos** en una sola ventana. Hecho con Tauri 2, un núcleo en Rust y React; funciona en Linux, macOS y Windows.

## Qué hace

| Quiero… | Cómo |
|---|---|
| Ver de un vistazo qué repos tienen trabajo pendiente | Lista lateral con el estado en palabras («2 cambios · 1 por subir») o el **Tablero** (`Ctrl+Shift+B`) con Fetch, Pull y Push por fila |
| Entender el historial | Grafo con carriles de colores, etiquetas de rama/tag, autores y horas relativas; navegable con el teclado |
| Hacer commit | Preparar con `+` / `−`, escribir el mensaje y `Ctrl+Enter`, o **Commit y subir**; el aviso ofrece **Deshacer** |
| Cambiar de rama sin buscar una pestaña | Selector de la cabecera o `Ctrl+B`; doble clic en una rama del grafo; menú contextual |
| No perder cambios al cambiar de rama | Diálogo para guardarlos en stash o llevarlos; si algo falla, se restauran solos |
| Hacerlo todo con el teclado | Paleta de comandos con `Ctrl+Shift+P` (`⌘⇧P` en macOS) |
| Sincronizar | Un botón que hace lo que toca: Publicar rama, Subir, Traer o Sincronizar |
| Arrancar mi proyecto | Pestaña **Run**: Iniciar, Reiniciar y Detener (mata también a los procesos hijos), log en vivo con colores y botón «Abrir localhost:PUERTO» |
| Editar variables de entorno | Pestaña **Env**: edita `.env*` y avisa si no están en `.gitignore` |
| Entender un error de git | Diálogo con qué pasó y qué hacer, y el texto original para copiar |

### Atajos principales

| Atajo | Acción |
|---|---|
| `Ctrl+Shift+P` | Todos los comandos |
| `Ctrl+B` | Cambiar de rama |
| `Ctrl+Shift+O` | Cambiar de repositorio |
| `Ctrl+Shift+B` | Tablero de repositorios |
| `Ctrl+Shift+R` | Log de Run |
| `Ctrl+Shift+C` | Escribir el mensaje del commit |
| `Ctrl+Shift+U` | Subir (push) |
| `Ctrl+R` | Actualizar |
| `↑` `↓` `j` `k` `Inicio` `Fin` | Moverse por el historial (con la lista enfocada) |

## Instalación

Descarga el instalador de tu sistema desde [Releases](https://github.com/LNorza/Branchview/releases): `.dmg` (macOS), `.msi` / `.exe` (Windows), `.AppImage`, `.deb` o `.rpm` (Linux). Necesitas tener `git` instalado.

La app avisa cuando hay una versión nueva (se puede desactivar desde la paleta: «Buscar actualizaciones al iniciar»). Solo abre la página de la release; no descarga ni instala nada por su cuenta.

## Desarrollo

Requisitos: Node ≥ 20, pnpm, Rust estable y las [dependencias de Tauri](https://tauri.app/start/prerequisites/) (en Linux, `webkit2gtk-4.1`).

| Comando | Qué hace |
|---|---|
| `pnpm app:dev` | La app de escritorio con recarga en caliente |
| `pnpm app:build` | Instaladores para tu sistema |
| `pnpm dev` | Solo el frontend en el navegador (sin Tauri no hay acceso a git) |
| `pnpm typecheck` · `pnpm test` | Tipos y pruebas del frontend |
| `pnpm check:versions` | Comprueba que las versiones coincidan en `package.json`, `tauri.conf.json` y `Cargo.toml` |
| `cargo test --workspace` | Pruebas del núcleo (usan repos git temporales reales) |
| `cargo clippy --workspace --all-targets -- -D warnings` | Lints de Rust |

### Estructura

```
crates/branchview-core/   Lógica sin Tauri: git (libgit2 + binario git), grafo, runner, .env
src-tauri/                Comandos IPC, vigilante de archivos y estado de la app
src/                      Interfaz React: ui/ (componentes), features/, stores/, styles/tokens.css
DESIGN.md                 Tokens de diseño y reglas visuales
```

- **Lectura con libgit2** (estado, grafo, diffs) y **escritura con el binario `git`**, para respetar tus credenciales, SSH y los hooks del proyecto.
- El grafo se cachea por huella de referencias; el vigilante (`notify`) refresca la interfaz al cambiar archivos, el índice o las ramas.
- Los tipos de la IPC están en `src/api/types.ts` y reflejan `crates/branchview-core/src/domain.rs`.

### Publicar una versión

1. Sube la versión en `package.json`, `src-tauri/tauri.conf.json` y `Cargo.toml` (`pnpm check:versions` las compara) y actualiza `CHANGELOG.md`.
2. Crea y sube la etiqueta: `git tag v1.0.0 && git push origin v1.0.0`.
3. El flujo **Release** compila los instaladores de los tres sistemas y deja un borrador en GitHub; revísalo y publícalo.

Los instaladores salen **sin firmar**: macOS mostrará el aviso de desarrollador no identificado y Windows el de SmartScreen. Para firmarlos configura los secretos de Apple y Windows descritos en la [documentación de tauri-action](https://github.com/tauri-apps/tauri-action).

## Versión anterior

La 0.5 (Node + Electron) sigue en la rama `legacy-0.5`.

## Licencia

[MIT](LICENSE)
