# Diseño de Branchview

Estética sobria y oscura: casi negro, superficies planas, bordes de 1 px y un único acento cian. La fuente de verdad es [`src/styles/tokens.css`](src/styles/tokens.css).

## Principios

1. **El grafo es el protagonista.** Es lo único con color intenso: carriles vivos y nodo de HEAD con anillo. El resto es sobrio.
2. **Un solo acento.** El cian marca foco, selección y la acción principal. No se usa como decoración.
3. **Nunca colores sueltos.** Los componentes solo usan tokens. La paleta por defecto de Tailwind está desactivada (`--color-*: initial`), así que un color fuera del sistema no compila.
4. **Texto claro.** Los botones dicen lo que hacen («Eliminar rama») y el aviso resultante usa el mismo verbo.
5. **Movimiento que responde a acciones.** 150–250 ms al abrir paneles y mostrar avisos; se respeta `prefers-reduced-motion`. Sin animaciones infinitas salvo los indicadores de carga (WebKitGTK las ejecuta a frecuencia completa).

## Color

### Fondos

| Token | Valor | Uso |
|---|---|---|
| `canvas` | `#07090b` | Ventana y campos de texto |
| `mid` | `#0b0e11` | Cabeceras, pestaña activa |
| `surface` | `#0f1317` | Paneles laterales |
| `raised` | `#151a20` | Menús, diálogos, avisos |
| `raised-hover` | `#1b222a` | Hover sobre superficies elevadas |
| `line` / `line-strong` | blanco 7 % / 14 % | Bordes de 1 px |

### Acento (cian)

| Token | Valor | Uso |
|---|---|---|
| `accent` | `#22d3ee` | Primario, foco, selección |
| `accent-hover` / `accent-active` | `#67e8f9` / `#06b6d4` | Estados del primario |
| `accent-soft` / `accent-faint` | 14 % / 7 % | Selección y hover de filas |
| `accent-fg` | `#021014` | Texto sobre el acento |

### Texto

| Token | Valor | Uso |
|---|---|---|
| `fg` | `#f5f7fa` | Títulos, elemento seleccionado |
| `fg-secondary` | `#d3dae0` | Texto principal |
| `fg-muted` | `#8a96a1` | Metadatos |
| `fg-subtle` | `#5b6670` | Placeholders; nunca contenido esencial |

### Semánticos

`success` `#34d399`, `warning` `#fbbf24`, `danger` `#fb7185`, más `diff-add` / `diff-del` con sus fondos al 9 %. Cada semántico tiene variante `-soft` (14 %).

### Carriles del grafo

Ocho colores ordenados para que los vecinos contrasten: `lane-0` cian, `lane-1` violeta, `lane-2` ámbar, `lane-3` esmeralda, `lane-4` rosa, `lane-5` azul, `lane-6` lima, `lane-7` naranja. El canvas los lee en tiempo de ejecución.

## Tipografía

**Inter Variable** para la interfaz y **JetBrains Mono Variable** para hashes, ramas, rutas, diffs y títulos de sección. Ambas van empaquetadas (sin red).

Escala: `2xs` 10, `xs` 11, `sm` 12, `base` 13, `md` 14, `lg` 16, `xl` 20 px.

## Forma y movimiento

`radius-chip` 4 px (chips, teclas), `radius-control` 6 px (botones, campos), `radius-panel` 10 px (diálogos, menús, avisos). `shadow-overlay` para lo que flota. Duraciones `fast` 150, `base` 200, `slow` 250 ms con `ease-out`.

## Componentes base (`src/ui`)

`Button` (primary, secondary, ghost, danger, danger-ghost; sm/md/lg; `loading`), `IconButton` (siempre con `label` y atajo opcional), `Input`/`Textarea`/`Field`, `Checkbox`, `Dialog`, `DropdownMenu`/`ContextMenu`, `Tooltip`, `Kbd` (atajos según plataforma), `Toaster`/`toast` (con acción «Deshacer»), `SectionTitle` (prefijo `>`), `EmptyState`, `Spinner`/`Skeleton`.

## Accesibilidad

- Foco visible en cian en todos los controles.
- Contraste AA para texto de contenido.
- Avisos en región `aria-live`; los errores son `alert`.
- Botones de solo icono con nombre accesible.
