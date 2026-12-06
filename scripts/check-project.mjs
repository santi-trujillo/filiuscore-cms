#!/usr/bin/env node
/**
 * Verifica sintaxis JS/MJS/GS, validez de JSONs, rutas críticas del MVP
 * y cumplimiento del límite de 300 líneas (<250 para scripts/dev-server.mjs).
 */

import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { execFileSync } from 'node:child_process';

const ROOT = process.cwd();
const MAX_LINES = 300;
const DEV_SERVER_REL = path.join('scripts', 'dev-server.mjs');
const DEV_SERVER_MAX_LINES = 250;
const CODE_EXTENSIONS = new Set(['.js', '.mjs', '.css', '.gs']);
const IGNORED_DIRS = new Set(['.git', 'node_modules']);

const REQUIRED_PATHS = [
  'public/index.html',
  'public/schema.json',
  'public/data/content.json',
  'public/robots.txt',
  'public/sitemap.xml',
  'public/_headers',
  'public/assets/css/tokens.css',
  'public/assets/css/site.css',
  'public/assets/js/site-render.js',
  'scripts/dev-server.mjs',
  'README.md'
];

function walk(dir, files = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (IGNORED_DIRS.has(entry.name)) continue;
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(fullPath, files);
    } else {
      files.push(fullPath);
    }
  }
  return files;
}

const allFiles = walk(ROOT);
let hasError = false;
let assetsChecked = 0;

console.log('=== Verificación de rutas críticas, sintaxis y límite de líneas ===');

for (const reqRel of REQUIRED_PATHS) {
  if (!fs.existsSync(path.join(ROOT, reqRel))) {
    console.error(`FALTA ARCHIVO REQUERIDO: ${reqRel}`);
    hasError = true;
  }
}

for (const filePath of allFiles.sort()) {
  const rel = path.relative(ROOT, filePath);
  const ext = path.extname(filePath);

  if (rel.startsWith(`public${path.sep}assets${path.sep}`)) {
    assetsChecked += 1;
  }

  if (ext === '.json') {
    try {
      JSON.parse(fs.readFileSync(filePath, 'utf8'));
      console.log(`JSON OK: ${rel}`);
    } catch (err) {
      console.error(`JSON ERROR en ${rel}: ${err.message}`);
      hasError = true;
    }
  }

  if (CODE_EXTENSIONS.has(ext)) {
    const content = fs.readFileSync(filePath, 'utf8');
    const lines = content.split('\n').length;
    const limit = rel === DEV_SERVER_REL ? DEV_SERVER_MAX_LINES : MAX_LINES;

    if (lines > limit) {
      console.error(`LÍMITE EXCEDIDO (${lines} líneas > ${limit}): ${rel}`);
      hasError = true;
    } else {
      console.log(`Líneas OK (${String(lines).padStart(3, ' ')}/${limit}): ${rel}`);
    }

    if (ext === '.js' || ext === '.mjs') {
      try {
        execFileSync(process.execPath, ['--check', filePath], { stdio: 'pipe' });
      } catch (err) {
        console.error(`SINTAXIS ERROR en ${rel}: ${err.stderr?.toString() || err.message}`);
        hasError = true;
      }
    } else if (ext === '.gs') {
      try {
        new vm.Script(content, { filename: rel });
      } catch (err) {
        console.error(`SINTAXIS GS ERROR en ${rel}: ${err.message}`);
        hasError = true;
      }
    }
  }
}

if (assetsChecked === 0) {
  console.error('ERROR: No se encontraron archivos bajo public/assets/.');
  hasError = true;
} else {
  console.log(`Cobertura public/assets/**: ${assetsChecked} archivos verificados.`);
}

if (hasError) {
  process.exit(1);
}
console.log('Todo verificado sin errores.');
