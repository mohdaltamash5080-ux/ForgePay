import { ForgePay } from '@forgepay/sdk';
import { createDatabase } from './database.ts';
import { loadSettings } from './settings.ts';
import { createStore } from './store.ts';

function open() {
  const settings = loadSettings();
  const forgepayUrl = new URL(settings.FORGEPAY_URL).origin;
  const forgepay = new ForgePay(settings.FORGEPAY_SECRET_KEY, {
    baseUrl: forgepayUrl,
    // Long enough for a free server that has to wake up first.
    timeoutMs: 55_000,
    maxRetries: 1,
  });
  const store = createStore(
    createDatabase(settings.STORE_DATABASE_URL),
    forgepay,
    settings.STORE_URL,
  );
  let wokenAt = 0;
  return {
    store,
    forgepayUrl,
    webhookSecret: settings.FORGEPAY_WEBHOOK_SECRET,
    /** Starts ForgePay if it sleeps, at most once every five minutes. */
    async wakeForgePay() {
      if (Date.now() - wokenAt < 300_000) return;
      wokenAt = Date.now();
      await fetch(`${forgepayUrl}/api/v1/openapi.json`, { signal: AbortSignal.timeout(60_000) })
        .then((response) => response.body?.cancel())
        .catch(() => {}); // only a head start, so a failure changes nothing
    },
  };
}

let shop: ReturnType<typeof open> | undefined;
/** Opened on first use, so the site can be built without any settings. */
export const getShop = () => (shop ??= open());
