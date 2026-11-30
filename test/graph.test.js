'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { layout } = require('../lib/graph');

const c = (hash, ...parents) => ({ hash, parents, refs: [], state: 'synced' });

test('historia lineal usa un solo carril', () => {
  const { rows, maxCols } = layout([c('c', 'b'), c('b', 'a'), c('a')]);
  assert.strictEqual(maxCols, 1);
  assert.deepStrictEqual(rows.map((r) => r.col), [0, 0, 0]);
});

test('ramas divergentes abren un segundo carril', () => {
  // x e y son hijos de m (divergencia)
  const { rows, maxCols } = layout([c('x', 'm'), c('y', 'm'), c('m', 'a'), c('a')]);
  assert.strictEqual(maxCols, 2);
  assert.deepStrictEqual(rows.map((r) => r.col), [0, 1, 0, 0]);
  assert.strictEqual(rows[2].edges.filter((e) => e.t === 'in').length, 2);
});

test('merge crea una línea de salida hacia el segundo padre', () => {
  const { rows } = layout([c('m', 'a', 'f'), c('f', 'a'), c('a')]);
  const outs = rows[0].edges.filter((e) => e.t === 'out');
  assert.strictEqual(outs.length, 2);
  assert.deepStrictEqual(outs.map((e) => e.to).sort(), [0, 1]);
});
