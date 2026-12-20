// A bounded in-memory buffer that ships log documents in batches. It has no
// imports so it can be unit-tested without Elasticsearch or the database.

export type LogDocument = Record<string, unknown> & { "@timestamp": string };

export type SendBatch = (documents: LogDocument[]) => Promise<{ rejected: number }>;

export type LogQueueOptions = {
  send: SendBatch;
  maxBuffered?: number;
  batchSize?: number;
  flushIntervalMs?: number;
  maxBackoffMs?: number;
  onFailure?: (error: unknown) => void;
};

export class LogQueue {
  private buffer: LogDocument[] = [];
  private flushing: Promise<void> | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private failures = 0;
  readonly stats = { shipped: 0, dropped: 0, rejected: 0, lastError: null as string | null };
  private readonly maxBuffered: number;
  private readonly batchSize: number;
  private readonly flushIntervalMs: number;
  private readonly maxBackoffMs: number;

  constructor(private readonly options: LogQueueOptions) {
    this.maxBuffered = options.maxBuffered ?? 5000;
    this.batchSize = options.batchSize ?? 500;
    this.flushIntervalMs = options.flushIntervalMs ?? 2000;
    this.maxBackoffMs = options.maxBackoffMs ?? 60_000;
  }

  get pending() {
    return this.buffer.length;
  }

  // Never throws and never waits: a slow or absent Elasticsearch must not
  // affect requests. When the buffer is full the oldest entries are dropped.
  push(document: LogDocument) {
    this.buffer.push(document);
    if (this.buffer.length > this.maxBuffered) {
      const overflow = this.buffer.length - this.maxBuffered;
      this.buffer.splice(0, overflow);
      this.stats.dropped += overflow;
    }
    if (this.buffer.length >= this.batchSize && this.failures === 0) void this.flush();
    else this.schedule(this.flushIntervalMs);
  }

  private schedule(delay: number) {
    if (this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.flush();
    }, delay);
    this.timer.unref?.();
  }

  // Sends everything buffered, one batch at a time. Only one flush runs at once.
  flush(): Promise<void> {
    if (!this.flushing) {
      this.flushing = this.drain().finally(() => {
        this.flushing = null;
      });
    }
    return this.flushing;
  }

  private async drain() {
    while (this.buffer.length) {
      // Take the batch out first: pushes during the send may trim the buffer.
      const batch = this.buffer.splice(0, this.batchSize);
      try {
        const { rejected } = await this.options.send(batch);
        this.stats.shipped += batch.length - rejected;
        this.stats.rejected += rejected;
        this.failures = 0;
        this.stats.lastError = null;
      } catch (error) {
        // Put the batch back (oldest first) for a retry with exponential backoff.
        this.buffer.unshift(...batch);
        if (this.buffer.length > this.maxBuffered) {
          const overflow = this.buffer.length - this.maxBuffered;
          this.buffer.splice(0, overflow);
          this.stats.dropped += overflow;
        }
        this.failures++;
        this.stats.lastError = error instanceof Error ? error.message : "Log shipping failed.";
        if (this.failures === 1) this.options.onFailure?.(error);
        this.schedule(Math.min(this.flushIntervalMs * 2 ** this.failures, this.maxBackoffMs));
        return;
      }
    }
  }

  stop() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }
}
