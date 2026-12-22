// Creates .env from .env.example with fresh random secrets. If .env already
// exists, only settings that are missing from it are added.
import { randomBytes, randomInt } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const target = resolve(root, '.env');

const LETTERS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
const text = (length) => Array.from({ length }, () => LETTERS[randomInt(62)]).join('');

const fresh = readFileSync(resolve(root, '.env.example'), 'utf8')
  .replaceAll('replace-with-database-password', randomBytes(18).toString('hex'))
  .replace('replace-with-app-secret', randomBytes(32).toString('base64url'))
  .replace('replace-with-seed-password', randomBytes(9).toString('base64url'))
  .replace('replace-with-admin-password', randomBytes(15).toString('base64url'))
  .replace('replace-with-demo-secret-key', `fp_test_sk_${text(40)}`)
  .replace('replace-with-demo-webhook-secret', `whsec_${text(40)}`);

const nameOf = (line) => /^([A-Z_]+)=/.exec(line)?.[1];

if (existsSync(target)) {
  const current = readFileSync(target, 'utf8');
  const known = new Set(current.split(/\r?\n/).map(nameOf));
  const missing = fresh.split('\n').filter((line) => nameOf(line) && !known.has(nameOf(line)));
  if (missing.length > 0) {
    const gap = current.endsWith('\n') ? '' : '\n';
    writeFileSync(target, `${current}${gap}${missing.join('\n')}\n`);
    console.log(`Added to .env: ${missing.map(nameOf).join(', ')}`);
  } else {
    console.log('.env is already complete, so nothing was changed.');
  }
} else {
  writeFileSync(target, fresh, { mode: 0o600 });
  console.log(`Created .env with new random secrets.
Password for the demo accounts: ${/^SEED_PASSWORD=(.*)$/m.exec(fresh)[1]}
Password for the administrator: ${/^ADMIN_PASSWORD=(.*)$/m.exec(fresh)[1]}
(You can find them again as SEED_PASSWORD and ADMIN_PASSWORD in .env.)`);
}
