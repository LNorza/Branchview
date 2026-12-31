# Branchview

Cliente git de escritorio, ligero y moderno: **cambios pendientes, grafo de commits, ramas dinámicas, paleta de comandos y ejecución de tus proyectos** en una sola ventana. Hecho con Tauri 2 (Rust + el WebView del sistema) y React; funciona en Linux, macOS y Windows.

![Historial de commits en Branchview](docs/screenshots/graph.webp)

> **Local y privado.** Todo ocurre en tu equipo: Branchview no tiene cuentas ni telemetría, y nunca ve tus credenciales (el `git` de tu sistema se encarga de ellas). La única conexión propia es un aviso opcional de versión nueva a la API pública de GitHub, que se puede desactivar.

## Qué hace

- **Repositorios**: lista lateral con el estado de cada uno en palabras («5 cambios · 2 por subir»), añadir una carpeta o todos los repos de una carpeta, y refresco automático cuando algo cambia desde fuera (terminal, editor).
- **Tablero** (`Ctrl+Shift+B`): todos tus repos en una tabla con rama y estado, y Fetch / Pull / Push por fila. «Buscar cambios en todos» revisa varios a la vez y sigue aunque alguno falle.
- **Grafo de commits**: carriles de colores, merges, etiquetas de ramas, remotos y tags, avatar, hash y fecha relativa. Virtualizado y con caché: fluido con historiales largos. Se recorre con el teclado (`↑` `↓`, `j` `k`, `Inicio`, `Fin`).
- **Ramas dinámicas**: cambia de rama sin ir a una pestaña, con `Ctrl+B`, el selector de la cabecera, doble clic en una rama del grafo o su menú contextual. Si tienes cambios sin guardar, ofrece llevarlos o guardarlos en stash, y si algo falla los restaura.
- **Cambios y commits**: preparar y quitar archivos, mensaje con `Ctrl+Enter`, **Commit y subir**, diff de cada archivo y de cada commit, y **Deshacer** desde el aviso.
- **Sincronizar**: un solo botón que hace lo que toca (Publicar rama, Subir, Traer o Sincronizar), más fetch, pull (con rebase opcional) y push.
- **Stash y merge**: guardar, aplicar y eliminar stashes; fusionar, renombrar y eliminar ramas.
- **Run**: arranca tu proyecto (`npm run dev`, `cargo run`, lo que sea) con Iniciar, Reiniciar y Detener. Detener termina también a los procesos hijos. Log en vivo con colores y botón «Abrir localhost:PUERTO».
- **Env**: edita los `.env*` del proyecto y avisa si no están en `.gitignore`.
- **Errores explicados**: cuando git falla, un diálogo dice qué pasó y qué hacer, con el texto original para copiar.

| | |
|---|---|
| ![Selector de ramas](docs/screenshots/branches.webp) | ![Paleta de comandos](docs/screenshots/palette.webp) |
| `Ctrl+B`: cambiar de rama, o escribir un nombre nuevo para crearla | `Ctrl+Shift+P`: todos los comandos en un mismo lugar |

### Atajos

En macOS, `Ctrl` es `⌘`.

| Atajo | Acción |
|---|---|
| `Ctrl+Shift+P` | Paleta de comandos |
| `Ctrl+B` | Cambiar de rama |
| `Ctrl+Shift+O` | Cambiar de repositorio |
| `Ctrl+Shift+B` | Tablero de repositorios |
| `Ctrl+Shift+R` | Log de Run |
| `Ctrl+Shift+C` | Escribir el mensaje del commit |
| `Ctrl+Shift+U` | Subir (push) |
| `Ctrl+R` | Actualizar |

## Instalación

Necesitas tener [Git](https://git-scm.com) instalado y en el `PATH`: Branchview lo usa para fetch, pull, push, commits y hooks.

### Instaladores

Cada versión publica sus instaladores en [Releases](https://github.com/LNorza/Branchview/releases):

| Sistema | Archivo | Cómo instalarlo |
|---|---|---|
| Windows 10 / 11 | `.exe` o `.msi` | Doble clic |
| macOS (Apple Silicon e Intel) | `.dmg` | Abrir y arrastrar a Aplicaciones |
| Ubuntu, Debian, Mint | `.deb` | `sudo apt install ./Branchview_*.deb` |
| Fedora, openSUSE | `.rpm` | `sudo dnf install ./Branchview-*.rpm` |
| Cualquier Linux | `.AppImage` | `chmod +x Branchview_*.AppImage && ./Branchview_*.AppImage` |

Los instaladores **no están firmados** todavía:

- **Windows**: SmartScreen puede avisar de un editor desconocido. Pulsa «Más información» → «Ejecutar de todas formas». WebView2 ya viene con Windows 10 y 11.
- **macOS**: si dice que no se puede verificar al desarrollador, abre la app con clic derecho → Abrir, o desde «Ajustes del Sistema» → «Privacidad y seguridad» → «Abrir de todos modos».
- **Linux**: el AppImage puede pedir FUSE 2 (`libfuse2`).

### Arch, CachyOS y otras (compilando)

Si prefieres compilarlo (o tu distribución no usa `.deb`/`.rpm`), instala los [requisitos](#requisitos) y:

```bash
git clone https://github.com/LNorza/Branchview.git && cd Branchview
pnpm install
pnpm tauri build --no-bundle          # deja el binario en target/release/branchview

# instalarlo solo para tu usuario (sin sudo)
install -Dm755 target/release/branchview ~/.local/bin/branchview
install -Dm644 src-tauri/icons/128x128.png ~/.local/share/icons/hicolor/128x128/apps/branchview.png
cat > ~/.local/share/applications/branchview.desktop <<'EOF'
[Desktop Entry]
Type=Application
Name=Branchview
Comment=Cliente git de escritorio ligero y moderno
Exec=branchview
Icon=branchview
Terminal=false
Categories=Development;
EOF
```

Para desinstalar, borra esos tres archivos. Tu lista de repositorios y los comandos de Run se guardan en la carpeta de configuración de tu usuario (en Linux, `~/.config/com.branchview.app/`) y se conservan al actualizar.

## Primeros pasos

1. Abre Branchview y pulsa **+** para añadir un repositorio (o el icono de carpeta para añadir todos los repos de una carpeta).
2. Haz cambios desde tu editor: aparecen solos en **Cambios**. Prepáralos, escribe el mensaje y pulsa `Ctrl+Enter`.
3. Pulsa el botón de la esquina superior derecha para subir, o `Ctrl+Shift+P` y escribe «push».
4. Para cambiar de rama, `Ctrl+B`. Si escribes un nombre que no existe, te ofrece crearla.
5. En la pestaña **Run**, guarda el comando de tu proyecto y pulsa Iniciar.

La app avisa cuando hay una versión nueva y solo abre la página de la release; no descarga ni instala nada por su cuenta. Se desactiva desde la paleta («Buscar actualizaciones al iniciar»).

## Requisitos

Para usar la app solo hace falta Git. Para compilarla:

| Herramienta | Versión |
|---|---|
| [Git](https://git-scm.com) | 2.30 o superior |
| [Rust](https://rustup.rs) | 1.100 o superior |
| [Node.js](https://nodejs.org) | 20 o superior |
| [pnpm](https://pnpm.io) | 9 o superior |

Y las [dependencias de sistema de Tauri](https://v2.tauri.app/start/prerequisites/):

```bash
# Arch / CachyOS
sudo pacman -S webkit2gtk-4.1 gtk3 libsoup3 librsvg base-devel

# Debian / Ubuntu
sudo apt install libwebkit2gtk-4.1-dev libgtk-3-dev libsoup-3.0-dev \
  libjavascriptcoregtk-4.1-dev librsvg2-dev build-essential

# Fedora
sudo dnf install webkit2gtk4.1-devel gtk3-devel libsoup3-devel \
  javascriptcoregtk4.1-devel librsvg2-devel gcc
```

macOS: Xcode Command Line Tools (`xcode-select --install`). Windows: Microsoft C++ Build Tools (WebView2 viene incluido).

## Desarrollo

```bash
pnpm install
pnpm app:dev      # app de escritorio con recarga en caliente
pnpm app:build    # instaladores para tu sistema
```

| Comando | Qué hace |
|---|---|
| `pnpm typecheck` · `pnpm test` | Tipos y pruebas del frontend |
| `pnpm check:versions` | Comprueba que las versiones coincidan en `package.json`, `tauri.conf.json` y `Cargo.toml` |
| `cargo test --workspace` | Pruebas del núcleo (usan repos git temporales reales) |
| `cargo clippy --workspace --all-targets -- -D warnings` | Lints de Rust |

### Cómo está hecho

```
crates/branchview-core/   Lógica sin Tauri: git (libgit2 + binario git), grafo, runner, .env
src-tauri/                Comandos IPC, vigilante de archivos y estado de la app
src/                      Interfaz React: ui/ (componentes), features/, stores/, styles/tokens.css
DESIGN.md                 Tokens de diseño y reglas visuales
```

- **Lectura con libgit2** (estado, grafo, diffs) y **escritura con el binario `git`**, para respetar tus credenciales, SSH y los hooks del proyecto. No hace falta OpenSSL ni libssh2.
- Los carriles del grafo se calculan en Rust, se cachean por huella de referencias y la lista está virtualizada.
- Un vigilante de archivos (`notify`) refresca la interfaz al cambiar archivos, el índice o las ramas.
- Los tipos de la IPC están en `src/api/types.ts` y reflejan `crates/branchview-core/src/domain.rs`.
- Tema oscuro con tokens de color en `src/styles/tokens.css` (ver [DESIGN.md](DESIGN.md)).

### Publicar una versión

1. Sube la versión en `package.json`, `src-tauri/tauri.conf.json` y `Cargo.toml` (`pnpm check:versions` las compara) y actualiza [CHANGELOG.md](CHANGELOG.md).
2. Crea y sube la etiqueta: `git tag v1.0.0 && git push origin v1.0.0`.
3. El flujo **Release** compila los instaladores de los tres sistemas y deja un borrador en GitHub; revísalo y publícalo.

## Estado y límites

Se desarrolla y prueba en Linux. Las compilaciones de Windows y macOS salen del CI y aún no se han probado a mano; si encuentras un fallo, abre un issue. Aún no hay actualización automática ni instaladores firmados.

## Versión anterior

La 0.5 (Node + Electron) sigue en la rama `legacy-0.5`.

## Licencia

[MIT](LICENSE)
