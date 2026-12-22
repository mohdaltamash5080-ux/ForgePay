import { EngineError } from './context.ts';

type Row = { id: string; createdAt: Date };

// Lists run newest first. A cursor marks a position in the list rather than a
// page number, so records arriving meanwhile never repeat or hide a row.

function decode(cursor: string): Row {
  const [time = '', id = ''] = Buffer.from(cursor, 'base64url').toString().split('|');
  const createdAt = new Date(time);
  const year = createdAt.getUTCFullYear(); // NaN if the date is nonsense
  if (!(year >= 1970 && year < 2100) || !/^\w{1,64}$/.test(id)) {
    throw new EngineError('VALIDATION_FAILED', 'That page cursor is not valid.');
  }
  return { createdAt, id };
}

export function cursorFilter(cursor: string | undefined) {
  if (!cursor) return {};
  const { createdAt, id } = decode(cursor);
  return { OR: [{ createdAt: { lt: createdAt } }, { createdAt, id: { lt: id } }] };
}

/** Expects one row more than the limit, which shows whether another page exists. */
export function toPage<T extends Row>(rows: T[], limit: number) {
  const items = rows.slice(0, limit);
  const last = items.at(-1);
  const nextCursor =
    last && rows.length > limit
      ? Buffer.from(`${last.createdAt.toISOString()}|${last.id}`).toString('base64url')
      : null;
  return { items, nextCursor };
}
