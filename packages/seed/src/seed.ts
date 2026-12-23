import { createHash, randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { API_SCOPES } from '@forgepay/contracts';
import { createDatabase, hashPassword, newId, verifyPassword } from '@forgepay/db';
import { createSecretBox } from '@forgepay/queue/secret-box';
import { demoSecrets } from './demo-secrets.ts';
import { seedAdminExamples } from './admin.ts';
import { seedPayments } from './payments.ts';

const rootEnv = resolve(import.meta.dirname, '../../../.env');
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

const {
  DATABASE_URL,
  SEED_PASSWORD,
  ADMIN_PASSWORD,
  DEMO_STORE_SECRET,
  STORE_URL,
  APP_SECRET,
  NODE_ENV,
  ALLOW_DEMO_DATA,
} = process.env;
const made = DEMO_STORE_SECRET ? demoSecrets(DEMO_STORE_SECRET) : undefined;
const { DEMO_SECRET_KEY = made?.apiKey, DEMO_WEBHOOK_SECRET = made?.webhookSecret } = process.env;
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

if (ADMIN_PASSWORD && ADMIN_PASSWORD === SEED_PASSWORD) {
  throw new Error('ADMIN_PASSWORD must differ from SEED_PASSWORD, which many people may know');
}

const db = createDatabase(DATABASE_URL);

/**
 * Creates the account, or gives it this password if the setting has changed. A
 * password that someone chose in the app stays: this script runs at every start.
 */
async function seedUser(
  email: string,
  name: string,
  password: string,
  platformRole: 'USER' | 'ADMIN' = 'USER',
) {
  // Visitors may share the demo accounts, so nobody can change how to log in to them.
  const shared = platformRole === 'USER';
  await db.user.updateMany({ where: { email }, data: { shared } });
  const existing = await db.user.findUnique({ where: { email } });
  const lastSetting = existing?.settingPasswordHash;
  if (existing && lastSetting && (await verifyPassword(lastSetting, password))) return existing;
  const passwordHash = await hashPassword(password);
  if (!existing) {
    return db.user.create({
      data: {
        id: newId('user'),
        email,
        name,
        platformRole,
        shared,
        passwordHash,
        settingPasswordHash: passwordHash,
        emailVerifiedAt: new Date(),
      },
    });
  }
  if (await verifyPassword(existing.passwordHash, password)) {
    const data = { settingPasswordHash: passwordHash };
    return db.user.update({ where: { id: existing.id }, data });
  }
  // The setting changed, for example because the administrator lost their phone.
  // Whoever logged in with the old password is logged out, and two-step login is off.
  await db.session.updateMany({
    where: { userId: existing.id, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  return db.user.update({
    where: { id: existing.id },
    data: {
      passwordHash,
      settingPasswordHash: passwordHash,
      totpEnabledAt: null,
      encryptedTotpSecret: null,
      recoveryCodeHashes: [],
    },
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
    // Keep what people have added in Settings since the last time.
    const all = [...new Set([...existing.returnOrigins, ...returnOrigins])];
    const data = { returnOrigins: all, shared: true };
    return db.merchant.update({ where: { id: existing.id }, data });
  }
  return db.merchant.create({
    data: {
      id: newId('merchant'),
      name,
      returnOrigins,
      shared: true,
      members: { create: members },
    },
  });
}

/** The key itself stays in .env. The database keeps only its hash. */
async function seedApiKey(merchantId: string, createdById: string, secret: string) {
  const keyHash = createHash('sha256').update(secret).digest('hex');
  // After a change of secret, the old key stops working.
  await db.apiKey.updateMany({
    where: { merchantId, protected: true, revokedAt: null, keyHash: { not: keyHash } },
    data: { revokedAt: new Date() },
  });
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
      protected: true,
    },
    update: { scopes: [...API_SCOPES], protected: true, revokedAt: null, expiresAt: null },
  });
}

/** Tells ForgePay where the demo store listens, using a secret that both know. */
async function seedStoreWebhook(merchantId: string, storeUrl: string, secret: string) {
  if (!APP_SECRET) throw new Error('APP_SECRET is missing');
  const url = `${storeUrl}/api/webhooks`;
  const encryptedSecret = createSecretBox(APP_SECRET).seal(secret);
  const existing = await db.webhookEndpoint.findFirst({ where: { merchantId, url } });
  if (existing) {
    const on = { disabledAt: null, disabledByFailures: false, failingSince: null };
    const data = { encryptedSecret, protected: true, ...on };
    await db.webhookEndpoint.update({ where: { id: existing.id }, data });
    return;
  }
  await db.webhookEndpoint.create({
    data: {
      id: newId('webhookEndpoint'),
      merchantId,
      mode: 'TEST',
      url,
      protected: true,
      encryptedSecret,
      events: ['payment.succeeded', 'payment.failed', 'refund.succeeded'],
    },
  });
}

// The demo password may be shared with visitors, so it must never open the admin
// pages. Without a password of its own, the administrator gets one nobody knows.
await seedUser(
  'admin@forgepay.test',
  'Asha Admin',
  ADMIN_PASSWORD || randomBytes(32).toString('base64url'),
  'ADMIN',
);
const owner = await seedUser('owner@chaikart.test', 'Omar Owner', SEED_PASSWORD);
const member = await seedUser('member@chaikart.test', 'Mira Member', SEED_PASSWORD);
const other = await seedUser('owner@bookbazaar.test', 'Bela Books', SEED_PASSWORD);

const storeOrigin = STORE_URL && new URL(STORE_URL).origin;
const chaiKart = await seedMerchant(
  'Chai Kart',
  [
    { userId: owner.id, role: 'OWNER' },
    { userId: member.id, role: 'MEMBER' },
  ],
  storeOrigin ? [storeOrigin] : [],
);
const bookBazaar = await seedMerchant('Book Bazaar', [{ userId: other.id, role: 'OWNER' }]);
if (DEMO_SECRET_KEY) await seedApiKey(chaiKart.id, owner.id, DEMO_SECRET_KEY);
if (storeOrigin && DEMO_WEBHOOK_SECRET) {
  await seedStoreWebhook(chaiKart.id, storeOrigin, DEMO_WEBHOOK_SECRET);
}

const created =
  (await seedPayments(db, chaiKart.id, { count: 90, seed: 7, products: TEA })) +
  (await seedPayments(db, bookBazaar.id, { count: 30, seed: 11, products: BOOKS }));

await seedAdminExamples(db, chaiKart.id);

console.log(`Demo accounts ready. Their password is SEED_PASSWORD in your .env file.
  owner@chaikart.test     owner of Chai Kart
  member@chaikart.test    member of Chai Kart
  owner@bookbazaar.test   owner of Book Bazaar
${
  ADMIN_PASSWORD
    ? 'The administrator is admin@forgepay.test, with ADMIN_PASSWORD.'
    : 'Set ADMIN_PASSWORD to use the administrator, admin@forgepay.test.'
}
Demo payments created: ${created}${created === 0 ? ' (they already exist)' : ' over the last 30 days'}
${DEMO_SECRET_KEY ? "Chai Kart's API key is DEMO_SECRET_KEY in your .env file." : 'No demo API key was set.'}`);
await db.$disconnect();
