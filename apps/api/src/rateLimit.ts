export interface RateLimiter {
  /** Returns false once the key has hit its limit inside the rolling window. */
  check(key: string): boolean
}

export interface RateLimitOptions {
  limit: number
  windowMs: number
  now?: () => number
}

/**
 * In-process sliding window. It is deliberately modest: it dies on restart and is per-instance, so it
 * exists to blunt a scripted password guesser, not to absorb a flood. nginx `limit_req` is the layer
 * that handles volume.
 */
export function createRateLimiter({ limit, windowMs, now = Date.now }: RateLimitOptions): RateLimiter {
  const attempts = new Map<string, number[]>()

  return {
    check(key) {
      const cutoff = now() - windowMs
      const recent = (attempts.get(key) ?? []).filter(at => at > cutoff)
      if (recent.length >= limit) {
        attempts.set(key, recent)
        return false
      }
      recent.push(now())
      attempts.set(key, recent)
      // Bound the map so a spread of unique keys cannot grow it without limit.
      if (attempts.size > 10_000) {
        for (const [candidate, stamps] of attempts) {
          if (!stamps.some(at => at > cutoff)) attempts.delete(candidate)
        }
      }
      return true
    },
  }
}
