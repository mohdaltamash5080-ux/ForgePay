import { ForgePay } from '@forgepay/sdk';
import { createDatabase } from './database.ts';
import { loadSettings } from './settings.ts';
import { createStore } from './store.ts';

function open() {
  const settings = loadSettings();
  const forgepay = new ForgePay(settings.FORGEPAY_SECRET_KEY, { baseUrl: settings.FORGEPAY_URL });
  const store = createStore(
    createDatabase(settings.STORE_DATABASE_URL),
    forgepay,
    settings.STORE_URL,
  );
  return { store, webhookSecret: settings.FORGEPAY_WEBHOOK_SECRET };
}

let shop: ReturnType<typeof open> | undefined;
/** Opened on first use, so the site can be built without any settings. */
export const getShop = () => (shop ??= open());
