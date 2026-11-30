// Renderiza los SVG de build/variants a PNG con resvg: node scripts/make-icons.js [a|b|c]
// Sin argumento genera todas las variantes y una hoja de comparación (build/variants/preview.png).
// Con una letra, además deja esa variante como icono de la app (build/icon.png y build/icon.svg).
// Siempre regenera build/icons/<n>x<n>.png desde build/icon.svg: Linux necesita los tamaños estándar
// (el tema hicolor no indexa 1024 px, así que un único PNG de 1024 no se vería en el menú de apps).
const fs = require('node:fs');
const path = require('node:path');
const { Resvg } = require('@resvg/resvg-js');

const dir = path.join(__dirname, '..', 'build', 'variants');
const render = (svg, size) => new Resvg(svg, { fitTo: { mode: 'width', value: size } }).render().asPng();
const pick = process.argv[2];

for (const k of ['a', 'b', 'c']) {
  const svg = fs.readFileSync(path.join(dir, `icon-${k}.svg`), 'utf8');
  fs.writeFileSync(path.join(dir, `icon-${k}.png`), render(svg, 1024));
  if (pick === k) {
    fs.writeFileSync(path.join(__dirname, '..', 'build', 'icon.png'), render(svg, 1024));
    fs.writeFileSync(path.join(__dirname, '..', 'build', 'icon.svg'), svg);
    console.log(`Variante ${k.toUpperCase()} instalada como build/icon.png`);
  }
}

const main = path.join(__dirname, '..', 'build', 'icon.svg');
if (fs.existsSync(main)) {
  const out = path.join(__dirname, '..', 'build', 'icons');
  fs.mkdirSync(out, { recursive: true });
  const svg = fs.readFileSync(main, 'utf8');
  for (const n of [16, 24, 32, 48, 64, 128, 256, 512]) fs.writeFileSync(path.join(out, `${n}x${n}.png`), render(svg, n));
  console.log('Tamaños generados en build/icons/');
}
