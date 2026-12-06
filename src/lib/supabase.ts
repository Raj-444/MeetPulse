import {
  createClient,
  type RealtimeChannel,
  type RealtimeChannelOptions,
  type SupabaseClient,
} from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const isSupabaseConfigured = Boolean(
  supabaseUrl &&
    supabaseAnonKey &&
    !supabaseUrl.includes('your-project-ref') &&
    !supabaseAnonKey.includes('your-supabase-anon-key')
);

const fallbackUrl = 'https://placeholder.supabase.co';
const fallbackKey = 'placeholder-anon-key';

export const supabase: SupabaseClient = createClient(
  supabaseUrl || fallbackUrl,
  supabaseAnonKey || fallbackKey,
  {
    realtime: {
      params: {
        eventsPerSecond: 10,
      },
    },
  }
);

/**
 * Safely creates a fresh RealtimeChannel, synchronously evicting any lingering
 * channel instance with the same topic so `.on('postgres_changes', ...)` never
 * throws under React StrictMode or fast rejoin transitions.
 */
export function acquireRoomChannel(
  topic: string,
  options?: RealtimeChannelOptions
): RealtimeChannel {
  const fullTopic = `realtime:${topic}`;
  const realtimeInternal = supabase.realtime as unknown as {
    _remove?: (ch: RealtimeChannel) => void;
  };

  for (const existing of [...supabase.getChannels()]) {
    if (existing.topic === fullTopic) {
      void supabase.removeChannel(existing);
      realtimeInternal._remove?.(existing);
    }
  }

  return supabase.channel(topic, options);
}

export function releaseRoomChannel(channel: RealtimeChannel): void {
  const realtimeInternal = supabase.realtime as unknown as {
    _remove?: (ch: RealtimeChannel) => void;
  };
  void supabase.removeChannel(channel);
  realtimeInternal._remove?.(channel);
}
