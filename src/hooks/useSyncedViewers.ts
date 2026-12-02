import { useEffect, useMemo, useState } from 'react';

/**
 * Deterministic 10-second time-bucket variance in [-3, +5].
 * Every client globally calculates the exact same integer for a given (roomId, T_10s).
 */
export function computeTimeBucketVariance(roomId: string, bucket10s: number): number {
  const input = `${roomId}:${bucket10s}`;
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const normalized = (hash >>> 0) % 9; // 0..8
  return normalized - 3; // -3..+5
}

interface UseSyncedViewersParams {
  roomId: string;
  baseOffset: number;
  realPresenceCount: number;
}

export function useSyncedViewers({
  roomId,
  baseOffset,
  realPresenceCount,
}: UseSyncedViewersParams): {
  syncedCount: number;
  variance: number;
  bucket10s: number;
} {
  const [bucket10s, setBucket10s] = useState<number>(() => Math.floor(Date.now() / 10000));

  useEffect(() => {
    const interval = window.setInterval(() => {
      const nextBucket = Math.floor(Date.now() / 10000);
      setBucket10s((prev) => (prev === nextBucket ? prev : nextBucket));
    }, 1000);

    return () => {
      window.clearInterval(interval);
    };
  }, []);

  const variance = useMemo(
    () => computeTimeBucketVariance(roomId, bucket10s),
    [roomId, bucket10s]
  );

  const syncedCount = useMemo(() => {
    const computed = baseOffset + realPresenceCount + variance;
    return Math.max(Math.max(1, realPresenceCount), computed);
  }, [baseOffset, realPresenceCount, variance]);

  return { syncedCount, variance, bucket10s };
}
