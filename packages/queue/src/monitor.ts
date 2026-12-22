import { Queue } from 'bullmq';
import type { Redis } from 'ioredis';
import { QUEUES } from './names.ts';

const LAST_SEEN = 'worker:last-seen';

/** The worker leaves the time here at the end of every regular round. */
export const reportWorkerAlive = (connection: Redis, now: Date) =>
  connection.set(LAST_SEEN, now.toISOString());

/** Lets administrators see how the background work is going. */
export function createMonitor(connection: Redis) {
  const queues = Object.values(QUEUES).map((name) => new Queue(name, { connection }));
  const maintenance = queues.find((queue) => queue.name === QUEUES.maintenance)!;
  return {
    async read() {
      const [workerLastSeen, ...counts] = await Promise.all([
        connection.get(LAST_SEEN),
        ...queues.map((queue) => queue.getJobCounts('waiting', 'active', 'delayed', 'failed')),
      ]);
      const byName = queues.map(({ name }, index) => {
        const { waiting = 0, active = 0, delayed = 0, failed = 0 } = counts[index]!;
        return [name, { waiting, active, delayed, failed }] as const;
      });
      return { workerLastSeen, queues: Object.fromEntries(byName) };
    },
    /** Asking again while one is waiting changes nothing. */
    async requestReconciliation() {
      await maintenance.add(
        'reconcile',
        {},
        { jobId: 'reconcile-now', removeOnComplete: true, removeOnFail: true },
      );
    },
    async close() {
      await Promise.all(queues.map((queue) => queue.close()));
    },
  };
}

export type Monitor = ReturnType<typeof createMonitor>;
