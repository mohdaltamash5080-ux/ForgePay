import type { Database } from './client.ts';
import type { Mode } from './generated/client.ts';

export type TenantScope = { merchantId: string; mode: Mode };

/** Every model that holds one merchant's data in one mode. */
export const TENANT_MODELS = [
  'ApiKey',
  'Customer',
  'PaymentLink',
  'Order',
  'CheckoutSession',
  'Payment',
  'PaymentStatusChange',
  'PaymentAttempt',
  'Refund',
  'Dispute',
  'RiskFlag',
  'LedgerAccount',
  'LedgerTransaction',
  'LedgerEntry',
  'ReconciliationRun',
  'ReconciliationIssue',
  'WebhookEndpoint',
  'WebhookEvent',
  'WebhookDelivery',
  'IdempotencyRecord',
] as const;

export class TenantScopeError extends Error {
  override name = 'TenantScopeError';
}

type Args = Record<string, unknown>;

const isTenantModel = (model: string) => (TENANT_MODELS as readonly string[]).includes(model);

function assertInScope(values: Args, scope: TenantScope) {
  for (const key of ['merchantId', 'mode'] as const) {
    const value = values[key];
    if (value !== undefined && value !== scope[key]) {
      throw new TenantScopeError(`Refused: ${key} does not match the current merchant scope`);
    }
  }
}

function scopeRow(row: Args, scope: TenantScope): Args {
  assertInScope(row, scope);
  if ('merchant' in row) {
    throw new TenantScopeError('Set merchantId, not a nested merchant, in a scoped write');
  }
  return { ...row, ...scope };
}

function scopeArgs(operation: string, input: Args, scope: TenantScope): Args {
  const args = { ...input };
  const scopeData = () => {
    const data = args.data as Args | Args[];
    args.data = Array.isArray(data)
      ? data.map((row) => scopeRow(row, scope))
      : scopeRow(data, scope);
  };

  switch (operation) {
    case 'create':
    case 'createMany':
    case 'createManyAndReturn':
      scopeData();
      return args;

    case 'findUnique':
    case 'findUniqueOrThrow':
    case 'delete': {
      const where = args.where as Args;
      assertInScope(where, scope);
      args.where = { ...where, ...scope };
      return args;
    }

    case 'update': {
      const where = args.where as Args;
      assertInScope(where, scope);
      args.where = { ...where, ...scope };
      scopeData();
      return args;
    }

    case 'updateMany':
    case 'updateManyAndReturn':
      args.where = { AND: [args.where ?? {}, scope] };
      scopeData();
      return args;

    case 'findFirst':
    case 'findFirstOrThrow':
    case 'findMany':
    case 'deleteMany':
    case 'count':
    case 'aggregate':
    case 'groupBy':
      args.where = { AND: [args.where ?? {}, scope] };
      return args;

    // Anything not listed (upsert included) is refused rather than run unscoped.
    default:
      throw new TenantScopeError(`"${operation}" is not supported by the scoped client`);
  }
}

/**
 * Returns a database client that can only see and change one merchant's data in
 * one mode. Request handlers use this instead of the raw client, so forgetting
 * a "where merchantId = ..." cannot leak another merchant's records.
 *
 * Raw SQL ($queryRaw) is NOT scoped; it must filter by merchant itself.
 */
export function forTenant(db: Database, scope: TenantScope) {
  const { merchantId, mode } = scope;
  return db.$extends({
    name: 'tenant-scope',
    query: {
      $allModels: {
        async $allOperations({ model, operation, args, query }) {
          if (!isTenantModel(model)) {
            throw new TenantScopeError(`${model} is not merchant data; use the unscoped client`);
          }
          const scoped = scopeArgs(operation, (args ?? {}) as Args, { merchantId, mode });
          return query(scoped as typeof args);
        },
      },
    },
  });
}

export type TenantDatabase = ReturnType<typeof forTenant>;
