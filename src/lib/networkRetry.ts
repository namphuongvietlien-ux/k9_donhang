/** Timeout + retry cho tải/lưu phiếu khi mạng kho chập chờn. */

export function isTransientNetworkError(error: unknown): boolean {
  const message =
    error instanceof Error
      ? error.message
      : typeof error === "string"
        ? error
        : String((error as { message?: string } | null)?.message || error || "");
  return /failed to fetch|network|timeout|timed out|abort|econnreset|etimedout|503|502|504|load failed|fetch/i.test(
    message,
  );
}

export async function withTimeout<T>(
  promise: Promise<T>,
  ms: number,
  message: string,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => reject(new Error(message)), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function withRetry<T>(
  run: () => Promise<T>,
  options?: { attempts?: number; delayMs?: number; timeoutMs?: number; timeoutMessage?: string },
): Promise<T> {
  const attempts = options?.attempts ?? 3;
  const delayMs = options?.delayMs ?? 600;
  let lastError: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      const task = run();
      if (options?.timeoutMs) {
        return await withTimeout(
          task,
          options.timeoutMs,
          options.timeoutMessage || "Kết nối quá lâu. Thử lại.",
        );
      }
      return await task;
    } catch (error) {
      lastError = error;
      if (i === attempts - 1 || !isTransientNetworkError(error)) throw error;
      await new Promise((resolve) => setTimeout(resolve, delayMs * (i + 1)));
    }
  }
  throw lastError;
}
