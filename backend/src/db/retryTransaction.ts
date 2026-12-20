/** Retry only explicit deadlock/write-conflict errors from a rolled-back transaction.
 * Never retry an ambiguous connection/commit failure. The caller must enclose all
 * mutations in one transaction and avoid irreversible external side effects.
 */
export async function retryTransaction<T>(transaction: () => Promise<T>, maxAttempts = 3): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try { return await transaction(); }
    catch (error) {
      const code = (error as { code?: string } | null)?.code;
      if (attempt >= maxAttempts || (code !== "P2034" && code !== "ER_LOCK_DEADLOCK")) throw error;
      await new Promise(resolve => setTimeout(resolve, 20 * attempt));
    }
  }
}
