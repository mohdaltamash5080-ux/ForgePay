/* eslint-disable no-console -- a command people run by hand */
import { createDatabase } from '@forgepay/db';
import { reconcileAll } from '@forgepay/engine';
import { createProviders } from '@forgepay/providers';
import { loadConfig } from './config.ts';

const db = createDatabase(loadConfig().DATABASE_URL);
const results = await reconcileAll({
  db,
  providers: createProviders(db),
  clock: () => new Date(),
});
console.table(
  results.map(({ merchantId, status, checked, issues }) => ({
    merchant: merchantId,
    result: status,
    'payments checked': checked,
    differences: issues,
  })),
);
await db.$disconnect();
process.exitCode = results.every((r) => r.status === 'CLEAN') ? 0 : 1;
