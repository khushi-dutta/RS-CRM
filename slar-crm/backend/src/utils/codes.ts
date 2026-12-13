/**
 * Running codes such as LEAD-2026-0007. Two requests can read the same last code, so creation is
 * wrapped in withUniqueRetry: the unique column rejects the loser, which then tries the next number.
 */
export function nextCode(prefix: string, lastCode: string | undefined, attempt: number): string {
  const last = parseInt(lastCode?.slice(prefix.length) || '0', 10) || 0;
  return `${prefix}${String(last + 1 + attempt).padStart(4, '0')}`;
}

export async function withUniqueRetry<T>(run: (attempt: number) => Promise<T>, maxAttempts = 5): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await run(attempt);
    } catch (err: any) {
      if (err?.code !== 'P2002' || attempt + 1 >= maxAttempts) throw err;
    }
  }
}
