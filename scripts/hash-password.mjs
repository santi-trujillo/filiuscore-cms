#!/usr/bin/env node
/**
 * CLI local para generar ADMIN_PASSWORD_HASH (PBKDF2-SHA256, 100,000 iteraciones).
 * Uso: node scripts/hash-password.mjs
 */

import readline from 'node:readline';
import { hashPassword, MAX_PASSWORD_LENGTH } from '../functions/api/_lib/crypto.js';

function promptHidden(question) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
      terminal: process.stdin.isTTY
    });

    if (process.stdin.isTTY) {
      process.stdout.write(question);
      const onData = (char) => {
        const str = char.toString('utf8');
        if (str === '\r' || str === '\n' || str === '\u0004') {
          process.stdin.removeListener('data', onData);
          process.stdout.write('\n');
        } else if (str === '\u0003') {
          process.exit(130);
        } else {
          readline.clearLine(process.stdout, 0);
          readline.cursorTo(process.stdout, 0);
          process.stdout.write(question + '*'.repeat(rl.line.length));
        }
      };
      process.stdin.on('data', onData);
    }

    rl.question(process.stdin.isTTY ? '' : question, (answer) => {
      rl.close();
      resolve(answer);
    });
  });
}

async function main() {
  const argPassword = process.argv[2];
  const password = argPassword !== undefined
    ? argPassword
    : await promptHidden('Ingresa la contraseña del cliente (mín. 8, máx. 128 caracteres): ');

  if (!password || password.length < 8) {
    console.error('Error: la contraseña debe tener al menos 8 caracteres.');
    process.exit(1);
  }
  if (password.length > MAX_PASSWORD_LENGTH) {
    console.error(`Error: la contraseña no debe superar ${MAX_PASSWORD_LENGTH} caracteres.`);
    process.exit(1);
  }

  const hash = await hashPassword(password);
  console.log('\nHash generado (cópialo en ADMIN_PASSWORD_HASH de Cloudflare Pages):\n');
  console.log(`ADMIN_PASSWORD_HASH="${hash}"\n`);
}

main().catch((err) => {
  console.error('Error generando hash:', err.message);
  process.exit(1);
});
