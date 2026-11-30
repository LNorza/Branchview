'use strict';
// Asigna carriles (columnas) a cada commit a partir de sus padres.
// Cada fila trae `edges` para dibujar: 
//   pass: línea vertical que atraviesa la fila (lane from -> from)
//   in:   línea que llega al commit desde arriba (lane from, arriba -> col, centro)
//   out:  línea que sale del commit hacia abajo (col, centro -> lane to, abajo)
const PALETTE = 8;

function layout(commits) {
  let lanes = [];
  let colors = [];
  let next = 0;
  let maxCols = 1;
  const rows = [];

  for (const c of commits) {
    const before = lanes.slice();
    const beforeColors = colors.slice();
    const incoming = [];
    before.forEach((h, i) => { if (h === c.hash) incoming.push(i); });

    let col;
    if (incoming.length) col = incoming[0];
    else {
      col = lanes.indexOf(null);
      if (col === -1) col = lanes.length;
      colors[col] = next++ % PALETTE;
    }
    const color = incoming.length ? beforeColors[col] : colors[col];
    const edges = [];

    before.forEach((h, i) => {
      if (h && h !== c.hash) edges.push({ t: 'pass', from: i, to: i, color: beforeColors[i] });
    });
    for (const i of incoming) {
      edges.push({ t: 'in', from: i, to: col, color: beforeColors[i] });
      lanes[i] = null;
    }

    c.parents.forEach((p, k) => {
      let target;
      if (k === 0) {
        target = col;
        lanes[col] = p;
        colors[col] = color;
      } else {
        const existing = lanes.indexOf(p);
        if (existing !== -1) target = existing;
        else {
          target = lanes.indexOf(null);
          if (target === -1) target = lanes.length;
          lanes[target] = p;
          colors[target] = next++ % PALETTE;
        }
      }
      edges.push({ t: 'out', from: col, to: target, color: colors[target] });
    });

    while (lanes.length && lanes[lanes.length - 1] === null) { lanes.pop(); colors.pop(); }
    maxCols = Math.max(maxCols, before.length, lanes.length, col + 1, ...edges.map((e) => e.to + 1));
    rows.push({ ...c, col, color, edges });
  }
  return { rows, maxCols };
}

module.exports = { layout, PALETTE };
