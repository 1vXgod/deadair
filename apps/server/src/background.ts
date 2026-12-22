import type { FastifyBaseLogger } from 'fastify';

/**
 * Runs work after the response has been sent (e.g. emails), logging failures.
 * Tracks pending tasks so shutdown and tests can wait for them with `idle()`.
 */
export class BackgroundTasks {
  private readonly pending = new Set<Promise<void>>();

  constructor(private readonly log: FastifyBaseLogger) {}

  run(name: string, task: () => Promise<unknown>): void {
    const promise = (async () => {
      try {
        await task();
      } catch (error) {
        this.log.error({ err: error, task: name }, 'background task failed');
      }
    })();
    this.pending.add(promise);
    void promise.finally(() => this.pending.delete(promise));
  }

  async idle(): Promise<void> {
    while (this.pending.size > 0) {
      await Promise.all([...this.pending]);
    }
  }
}
