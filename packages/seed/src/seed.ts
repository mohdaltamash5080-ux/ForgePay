import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { API_SCOPES } from '@forgepay/contracts';
import { createDatabase, hashPassword, newId } from '@forgepay/db';
import { seedPayments } from './payments.ts';

const rootEnv = resolve(import.meta.dirname, '../../../.env');
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

const { DATABASE_URL, SEED_PASSWORD, DEMO_SECRET_KEY, NODE_ENV, ALLOW_DEMO_DATA } = process.env;
if (NODE_ENV === 'production' && ALLOW_DEMO_DATA !== 'true') {
  throw new Error('Demo data is refused in production unless ALLOW_DEMO_DATA=true');
}
if (!DATABASE_URL || !SEED_PASSWORD) {
  throw new Error('Some settings are missing from .env. Run "pnpm env:create" first.');
}

const TEA: [string, number][] = [
  ['Masala chai, 250 g', 34_900],
  ['Assam breakfast tea, 500 g', 52_900],
  ['Brass kettle', 189_900],
  ['Clay cups, set of six', 44_900],
];
const BOOKS: [string, number][] = [
  ['Paperback novel', 39_900],
  ['Cookbook, hardcover', 129_900],
  ['Picture book', 29_900],
];

const db = createDatabase(DATABASE_URL);
const passwordHash = await hashPassword(SEED_PASSWORD);

async function seedUser(email: string, name: string, platformRole: 'USER' | 'ADMIN' = 'USER') {
  return db.user.upsert({
    where: { email },
    create: {
      id: newId('user'),
      email,
      name,
      platformRole,
      passwordHash,
      emailVerifiedAt: new Date(),
    },
    update: { passwordHash, platformRole },
  });
}

async function seedMerchant(
  name: string,
  members: { userId: string; role: 'OWNER' | 'MEMBER' }[],
  returnOrigins: string[] = [],
) {
  const existing = await db.merchant.findFirst({
    where: { name, members: { some: { userId: members[0]!.userId } } },
  });
  if (existing) {
    return db.merchant.update({ where: { id: existing.id }, data: { returnOrigins } });
  }
  return db.merchant.create({
    data: { id: newId('merchant'), name, returnOrigins, members: { create: members } },
  });
}

/** The key itself stays in .env. The database keeps only its hash. */
async function seedApiKey(merchantId: string, createdById: string, secret: string) {
  const keyHash = createHash('sha256').update(secret).digest('hex');
  await db.apiKey.upsert({
    where: { keyHash },
    create: {
      id: newId('apiKey'),
      merchantId,
      mode: 'TEST',
      kind: 'SECRET',
      name: 'Demo key',
      prefix: secret.slice(0, 15),
      keyHash,
      scopes: [...API_SCOPES],
      createdById,
    },
    update: { scopes: [...API_SCOPES] },
  });
}

await seedUser('admin@forgepay.test', 'Asha Admin', 'ADMIN');
const owner = await seedUser('owner@chaikart.test', 'Omar Owner');
const member = await seedUser('member@chaikart.test', 'Mira Member');
const other = await seedUser('owner@bookbazaar.test', 'Bela Books');

const chaiKart = await seedMerchant(
  'Chai Kart',
  [
    { userId: owner.id, role: 'OWNER' },
    { userId: member.id, role: 'MEMBER' },
  ],
  ['http://localhost:3001'], // where the demo store will run
);
const bookBazaar = await seedMerchant('Book Bazaar', [{ userId: other.id, role: 'OWNER' }]);
if (DEMO_SECRET_KEY) await seedApiKey(chaiKart.id, owner.id, DEMO_SECRET_KEY);

const created =
  (await seedPayments(db, chaiKart.id, { count: 90, seed: 7, products: TEA })) +
  (await seedPayments(db, bookBazaar.id, { count: 30, seed: 11, products: BOOKS }));

console.log(`Demo accounts ready. The password for all of them is SEED_PASSWORD in your .env file.
  admin@forgepay.test     platform administrator
  owner@chaikart.test     owner of Chai Kart
  member@chaikart.test    member of Chai Kart
  owner@bookbazaar.test   owner of Book Bazaar
Demo payments created: ${created}${created === 0 ? ' (they already exist)' : ' over the last 30 days'}
${DEMO_SECRET_KEY ? "Chai Kart's API key is DEMO_SECRET_KEY in your .env file." : 'No demo API key was set.'}`);
await db.$disconnect();
