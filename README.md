# Branchview

Cliente git de escritorio ligero y moderno: cambios pendientes, grafo de commits, ramas y ejecución de tus proyectos, en una sola ventana.

> **Reescritura hacia la 1.0 en curso** (Tauri 2 + Rust + React). La versión estable anterior (0.5, Node + Electron) vive en la rama `legacy-0.5`.

## Desarrollo

Requisitos: Node ≥ 20, pnpm, Rust estable y las [dependencias de Tauri](https://tauri.app/start/prerequisites/) (en Linux, `webkit2gtk-4.1`).

| Comando | Qué hace |
|---|---|
| `pnpm dev` | Solo el frontend en el navegador (http://localhost:1420) |
| `pnpm app:dev` | La app de escritorio con recarga |
| `pnpm app:build` | Instaladores |
| `pnpm typecheck` / `pnpm test` | Tipos y pruebas del frontend |
| `cargo test --workspace` | Pruebas del núcleo Rust |

Estructura: `crates/branchview-core` (lógica sin Tauri), `src-tauri` (IPC), `src` (interfaz). El diseño está en [DESIGN.md](DESIGN.md).

## Hoja de ruta

- [x] 0.6 Cimientos: Tauri, tokens y componentes base
- [x] 0.7 Núcleo Rust (lectura): repos, estado, grafo, diff
- [x] 0.8 Acciones: stage, commit, push/pull, stash, merge
- [ ] 0.9 Ramas dinámicas y paleta de comandos
- [ ] 0.10 Run y Env
- [ ] 1.0 Pulido, tablero, instaladores

## Licencia

[MIT](LICENSE)
