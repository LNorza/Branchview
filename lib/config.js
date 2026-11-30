'use strict';
const fs = require('node:fs');
const path = require('node:path');

const FILE = process.env.GITPANEL_CONFIG || path.join(__dirname, '..', 'config.json');

function load() {
  try {
    const raw = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    return { port: raw.port, repos: Array.isArray(raw.repos) ? raw.repos.filter((r) => typeof r === 'string') : [] };
  } catch {
    return { port: undefined, repos: [] };
  }
}

function save(cfg) {
  const tmp = FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(cfg, null, 2) + '\n');
  fs.renameSync(tmp, FILE);
}

module.exports = { load, save, FILE };
