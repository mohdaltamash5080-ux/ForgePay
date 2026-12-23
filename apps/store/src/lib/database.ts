import pg from 'pg';

// The shop's own tables, in their own schema. They hold what the shop needs to
// know, and ForgePay never reads them.
const TABLES = `
  CREATE SCHEMA IF NOT EXISTS demo_store;

  CREATE TABLE IF NOT EXISTS demo_store.purchases (
    id text PRIMARY KEY,
    cart_key text NOT NULL UNIQUE,       -- one basket makes one purchase
    lines jsonb NOT NULL,
    amount integer NOT NULL CHECK (amount > 0),
    name text NOT NULL,
    email text NOT NULL,
    forgepay_order_id text UNIQUE,
    payment_id text UNIQUE,              -- set once ForgePay confirms the payment
    refunded integer NOT NULL DEFAULT 0,
    asked_at timestamptz,                -- when we last asked ForgePay about it
    created_at timestamptz NOT NULL DEFAULT now()
  );

  CREATE INDEX IF NOT EXISTS purchases_created ON demo_store.purchases (created_at);

  CREATE TABLE IF NOT EXISTS demo_store.parcels (
    purchase_id text PRIMARY KEY REFERENCES demo_store.purchases, -- never two parcels
    code text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
  );

  CREATE TABLE IF NOT EXISTS demo_store.webhook_events (
    id text PRIMARY KEY,                 -- never the same event twice
    type text NOT NULL,
    received_at timestamptz NOT NULL DEFAULT now()
  );

  CREATE TABLE IF NOT EXISTS demo_store.diary (
    id bigserial PRIMARY KEY,
    purchase_id text NOT NULL REFERENCES demo_store.purchases,
    who text NOT NULL,
    what text NOT NULL,
    at timestamptz NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS diary_purchase ON demo_store.diary (purchase_id, id);
`;

export type Tx = pg.PoolClient;

export function createDatabase(connectionString: string) {
  const pool = new pg.Pool({ connectionString, max: 5 });
  // An idle connection can be closed by the server. The pool replaces it.
  pool.on('error', () => {});

  async function run<T>(work: (tx: Tx) => Promise<T>): Promise<T> {
    const tx = await pool.connect();
    try {
      await tx.query('BEGIN');
      const result = await work(tx);
      await tx.query('COMMIT');
      return result;
    } catch (error) {
      await tx.query('ROLLBACK').catch(() => {});
      throw error;
    } finally {
      tx.release();
    }
  }

  let ready: Promise<unknown> | undefined;
  return {
    /** Runs work as one unit. The tables are created the first time. */
    async transaction<T>(work: (tx: Tx) => Promise<T>): Promise<T> {
      ready ??= run(async (tx) => {
        await tx.query('SELECT pg_advisory_xact_lock(6032026)'); // one at a time
        await tx.query(TABLES);
      });
      try {
        await ready;
      } catch (error) {
        ready = undefined; // try again next time
        throw error;
      }
      return run(work);
    },
    close: () => pool.end(),
  };
}

export type StoreDatabase = ReturnType<typeof createDatabase>;
