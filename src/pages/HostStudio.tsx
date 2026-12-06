import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import type { RealtimeChannel } from '@supabase/supabase-js';
import {
  ArrowLeft,
  Check,
  Dices,
  ExternalLink,
  Flame,
  Heart,
  KeyRound,
  Loader2,
  Lock,
  Megaphone,
  MessageSquarePlus,
  Send,
  Shield,
  Sparkles,
  ThumbsUp,
  Trash2,
  Users,
} from 'lucide-react';
import {
  acquireRoomChannel,
  isSupabaseConfigured,
  releaseRoomChannel,
  supabase,
} from '../lib/supabase';
import {
  broadcastDemoReaction,
  getDemoRoomBySlug,
  insertDemoMessage,
  listDemoMessages,
  subscribeDemoChannel,
  updateDemoRoom,
  verifyDemoHostPin,
} from '../lib/demoStore';
import type {
  Message,
  MessageInsert,
  MessageSenderRole,
  PinnedBannerData,
  ReactionBroadcastPayload,
  Room,
} from '../types/database';
import { useSyncedViewers } from '../hooks/useSyncedViewers';
import { getSuggestedDisplayName } from '../utils/rosterDirectory';
import { sanitizeHttpsUrl } from '../utils/urlValidation';

const STORM_REACTIONS = [
  { emoji: '👏', label: 'Applause', Icon: Sparkles },
  { emoji: '❤️', label: 'Love', Icon: Heart },
  { emoji: '🔥', label: 'Energy', Icon: Flame },
  { emoji: '👍', label: 'Approve', Icon: ThumbsUp },
];

export default function HostStudio() {
  const { slug = '' } = useParams<{ slug: string }>();

  const [room, setRoom] = useState<Room | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // PIN gate state
  const [pinInput, setPinInput] = useState('');
  const [unlocked, setUnlocked] = useState(false);
  const [verifyingPin, setVerifyingPin] = useState(false);
  const [pinError, setPinError] = useState<string | null>(null);
  const verifiedPinRef = useRef<string>('');

  // Live metrics
  const [realPresenceCount, setRealPresenceCount] = useState(1);
  const [offsetDraft, setOffsetDraft] = useState(315);
  const [savingOffset, setSavingOffset] = useState(false);
  const [offsetSaved, setOffsetSaved] = useState(false);

  // Studio Chat Composer state
  const [senderName, setSenderName] = useState(() => getSuggestedDisplayName());
  const [senderRole, setSenderRole] = useState<MessageSenderRole>('attendee');
  const [messageText, setMessageText] = useState('');
  const [sendingMsg, setSendingMsg] = useState(false);
  const [recentMessages, setRecentMessages] = useState<Message[]>([]);

  // Reaction Storm state
  const [stormFeedback, setStormFeedback] = useState<string | null>(null);

  // Pinned Offer Broadcaster state
  const [bannerText, setBannerText] = useState('');
  const [bannerCtaLabel, setBannerCtaLabel] = useState('');
  const [bannerCtaUrl, setBannerCtaUrl] = useState('');
  const [savingBanner, setSavingBanner] = useState(false);
  const [bannerStatus, setBannerStatus] = useState<string | null>(null);
  const [bannerError, setBannerError] = useState<string | null>(null);

  const channelRef = useRef<RealtimeChannel | null>(null);

  const { syncedCount } = useSyncedViewers({
    roomId: room?.id ?? slug,
    baseOffset: room?.base_offset ?? offsetDraft,
    realPresenceCount,
  });

  // Fetch room data
  useEffect(() => {
    if (!slug) {
      setLoadError('Invalid room slug.');
      setLoading(false);
      return;
    }

    let cancelled = false;

    const load = async () => {
      setLoading(true);
      setLoadError(null);

      if (!isSupabaseConfigured) {
        const demoRoom = getDemoRoomBySlug(slug);
        if (!demoRoom) {
          setLoadError(`Room "/host/${slug}" does not exist.`);
          setLoading(false);
          return;
        }
        setRoom(demoRoom);
        setOffsetDraft(demoRoom.base_offset);
        if (demoRoom.pinned_banner) {
          setBannerText(demoRoom.pinned_banner.text ?? '');
          setBannerCtaLabel(demoRoom.pinned_banner.cta_label ?? '');
          setBannerCtaUrl(demoRoom.pinned_banner.cta_url ?? '');
        }
        setRecentMessages(listDemoMessages(demoRoom.id).slice(-25));
        setLoading(false);
        return;
      }

      const { data, error } = await supabase
        .from('rooms_public')
        .select('id, slug, title, stream_url, base_offset, is_live, pinned_banner, created_at')
        .eq('slug', slug)
        .maybeSingle();

      if (cancelled) return;

      if (error) {
        setLoadError(error.message);
        setLoading(false);
        return;
      }

      if (!data) {
        setLoadError(`Room "/host/${slug}" does not exist.`);
        setLoading(false);
        return;
      }

      const typed = data as Room;
      setRoom(typed);
      setOffsetDraft(typed.base_offset);
      if (typed.pinned_banner) {
        setBannerText(typed.pinned_banner.text ?? '');
        setBannerCtaLabel(typed.pinned_banner.cta_label ?? '');
        setBannerCtaUrl(typed.pinned_banner.cta_url ?? '');
      }

      const { data: msgData } = await supabase
        .from('messages')
        .select('id, room_id, sender_name, sender_role, content, created_at')
        .eq('room_id', typed.id)
        .order('created_at', { ascending: false })
        .limit(25);

      if (!cancelled && msgData) {
        setRecentMessages((msgData as Message[]).reverse());
      }

      setLoading(false);
    };

    void load();

    return () => {
      cancelled = true;
    };
  }, [slug]);

  // Connect to room's Realtime channel once unlocked
  useEffect(() => {
    if (!unlocked || !room) return;

    if (!isSupabaseConfigured) {
      return subscribeDemoChannel(room.slug, (event) => {
        if (event.type === 'room_updated') {
          setRoom(event.room);
          setOffsetDraft(event.room.base_offset);
        } else if (event.type === 'message_inserted') {
          setRecentMessages((prev) => {
            if (prev.some((m) => m.id === event.message.id)) return prev;
            return [...prev.slice(-24), event.message];
          });
        }
      });
    }

    const channel = acquireRoomChannel(`room:${room.slug}`, {
      config: {
        broadcast: { self: false },
      },
    });

    channelRef.current = channel;

    const syncPresence = () => {
      const count = Object.keys(channel.presenceState()).length;
      setRealPresenceCount(Math.max(1, count));
    };

    channel
      .on('presence', { event: 'sync' }, syncPresence)
      .on('presence', { event: 'join' }, syncPresence)
      .on('presence', { event: 'leave' }, syncPresence)
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'rooms',
          filter: `id=eq.${room.id}`,
        },
        (payload) => {
          const updated = payload.new as Room;
          setRoom(updated);
          setOffsetDraft(updated.base_offset);
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'messages',
          filter: `room_id=eq.${room.id}`,
        },
        (payload) => {
          const incoming = payload.new as Message;
          setRecentMessages((prev) => {
            if (prev.some((m) => m.id === incoming.id)) return prev;
            return [...prev.slice(-24), incoming];
          });
        }
      )
      .subscribe();

    return () => {
      channelRef.current = null;
      releaseRoomChannel(channel);
    };
  }, [unlocked, room?.id, room?.slug]);

  const handleUnlock = async (e: FormEvent) => {
    e.preventDefault();
    if (!room || verifyingPin) return;

    const cleanPin = pinInput.trim();
    if (!/^\d{4}$/.test(cleanPin)) {
      setPinError('Enter a 4-digit Host PIN.');
      return;
    }

    if (!isSupabaseConfigured) {
      if (verifyDemoHostPin(room.slug, cleanPin)) {
        verifiedPinRef.current = cleanPin;
        setUnlocked(true);
        setPinError(null);
      } else {
        setPinError('Incorrect Host PIN.');
      }
      return;
    }

    setVerifyingPin(true);
    setPinError(null);
    try {
      const { data, error } = await supabase.rpc('verify_host_pin', {
        p_room_slug: room.slug,
        p_pin: cleanPin,
      });

      if (error) {
        setPinError('Verification failed. Try again.');
        return;
      }

      if (data === true) {
        verifiedPinRef.current = cleanPin;
        setUnlocked(true);
      } else {
        setPinError('Incorrect Host PIN.');
      }
    } finally {
      setVerifyingPin(false);
    }
  };

  const persistBaseOffset = async (nextOffset: number) => {
    if (!room) return;
    const clamped = Math.max(50, Math.min(1000, Math.round(nextOffset)));
    setOffsetDraft(clamped);
    setSavingOffset(true);
    setOffsetSaved(false);

    if (!isSupabaseConfigured) {
      const updated = updateDemoRoom(room.id, { base_offset: clamped });
      setSavingOffset(false);
      if (updated) {
        setRoom(updated);
        setOffsetSaved(true);
        window.setTimeout(() => setOffsetSaved(false), 1500);
      }
      return;
    }

    const { data, error } = await supabase.rpc('host_update_room', {
      p_room_id: room.id,
      p_pin: verifiedPinRef.current,
      p_base_offset: clamped,
    });

    setSavingOffset(false);
    const updated = Array.isArray(data) ? (data[0] as Room | undefined) : (data as Room | null);
    if (!error && updated) {
      setRoom(updated);
      setOffsetSaved(true);
      window.setTimeout(() => setOffsetSaved(false), 1500);
    }
  };

  const handleSendStudioMessage = async (e: FormEvent) => {
    e.preventDefault();
    if (!room) return;

    const cleanContent = messageText.trim().slice(0, 400);
    const cleanSender = (
      senderRole === 'host' ? senderName.trim() || 'Host' : senderName.trim()
    ).slice(0, 60);
    if (!cleanContent || !cleanSender) return;

    setSendingMsg(true);
    try {
      const payload: MessageInsert = {
        room_id: room.id,
        sender_name: cleanSender,
        sender_role: senderRole,
        content: cleanContent,
      };

      if (!isSupabaseConfigured) {
        const inserted = insertDemoMessage(room.slug, payload);
        setRecentMessages((prev) => {
          if (prev.some((m) => m.id === inserted.id)) return prev;
          return [...prev.slice(-24), inserted];
        });
        setMessageText('');
        return;
      }

      const { data, error } = await supabase.rpc('host_send_message', {
        p_room_id: room.id,
        p_pin: verifiedPinRef.current,
        p_sender_name: cleanSender,
        p_sender_role: senderRole,
        p_content: cleanContent,
      });

      const inserted = Array.isArray(data)
        ? (data[0] as Message | undefined)
        : (data as Message | null);
      if (!error && inserted) {
        setRecentMessages((prev) => {
          if (prev.some((m) => m.id === inserted.id)) return prev;
          return [...prev.slice(-24), inserted];
        });
        setMessageText('');
      }
    } finally {
      setSendingMsg(false);
    }
  };

  const triggerReactionStorm = async (emoji: string, label: string) => {
    if (!room) return;
    const burstCount = 3 + Math.floor(Math.random() * 4);
    const payload: ReactionBroadcastPayload = {
      emoji,
      count: burstCount,
      sender: 'studio',
    };
    if (!isSupabaseConfigured) {
      broadcastDemoReaction(room.slug, payload);
    } else if (channelRef.current) {
      await channelRef.current.send({
        type: 'broadcast',
        event: 'reaction',
        payload,
      });
    } else {
      return;
    }
    setStormFeedback(`Sent ${burstCount} ${label.toLowerCase()} reactions`);
    window.setTimeout(() => setStormFeedback(null), 2000);
  };

  const triggerMixedStorm = async () => {
    if (!room) return;
    for (const item of STORM_REACTIONS) {
      const payload: ReactionBroadcastPayload = {
        emoji: item.emoji,
        count: 2,
        sender: 'studio',
      };
      if (!isSupabaseConfigured) {
        broadcastDemoReaction(room.slug, payload);
      } else if (channelRef.current) {
        await channelRef.current.send({
          type: 'broadcast',
          event: 'reaction',
          payload,
        });
      }
    }
    setStormFeedback('Sent mixed reaction wave');
    window.setTimeout(() => setStormFeedback(null), 2000);
  };

  const handlePublishBanner = async (e: FormEvent) => {
    e.preventDefault();
    if (!room) return;

    const cleanText = bannerText.trim().slice(0, 280);
    if (!cleanText) return;

    const rawCtaUrl = bannerCtaUrl.trim();
    const safeCtaUrl = rawCtaUrl ? sanitizeHttpsUrl(rawCtaUrl) : null;
    if (rawCtaUrl && !safeCtaUrl) {
      setBannerError('Target URL must start with https://');
      return;
    }

    setBannerError(null);
    setSavingBanner(true);
    setBannerStatus(null);

    const payload: PinnedBannerData = {
      text: cleanText,
      cta_label: bannerCtaLabel.trim().slice(0, 40) || undefined,
      cta_url: safeCtaUrl || undefined,
    };

    if (!isSupabaseConfigured) {
      const updated = updateDemoRoom(room.id, { pinned_banner: payload });
      setSavingBanner(false);
      if (updated) {
        setRoom(updated);
        setBannerStatus('Pinned banner published.');
        window.setTimeout(() => setBannerStatus(null), 2500);
      }
      return;
    }

    const { data, error } = await supabase.rpc('host_update_room', {
      p_room_id: room.id,
      p_pin: verifiedPinRef.current,
      p_pinned_banner: payload,
      p_clear_banner: false,
    });

    setSavingBanner(false);
    const updated = Array.isArray(data) ? (data[0] as Room | undefined) : (data as Room | null);
    if (!error && updated) {
      setRoom(updated);
      setBannerStatus('Pinned banner published.');
      window.setTimeout(() => setBannerStatus(null), 2500);
    } else if (error) {
      setBannerError(error.message);
    }
  };

  const handleClearBanner = async () => {
    if (!room) return;
    setSavingBanner(true);
    setBannerError(null);

    if (!isSupabaseConfigured) {
      const updated = updateDemoRoom(room.id, { pinned_banner: null });
      setSavingBanner(false);
      if (updated) {
        setRoom(updated);
        setBannerText('');
        setBannerCtaLabel('');
        setBannerCtaUrl('');
        setBannerStatus('Pinned banner cleared.');
        window.setTimeout(() => setBannerStatus(null), 2500);
      }
      return;
    }

    const { data, error } = await supabase.rpc('host_update_room', {
      p_room_id: room.id,
      p_pin: verifiedPinRef.current,
      p_clear_banner: true,
    });

    setSavingBanner(false);
    const updated = Array.isArray(data) ? (data[0] as Room | undefined) : (data as Room | null);
    if (!error && updated) {
      setRoom(updated);
      setBannerText('');
      setBannerCtaLabel('');
      setBannerCtaUrl('');
      setBannerStatus('Pinned banner cleared.');
      window.setTimeout(() => setBannerStatus(null), 2500);
    }
  };

  if (loading) {
    return (
      <div className="min-h-[100dvh] bg-[#0B0C0E] text-[#F8FAFC] flex flex-col items-center justify-center gap-3">
        <Loader2 className="w-6 h-6 text-[#94A3B8] animate-spin" strokeWidth={1.75} />
        <p className="text-xs text-[#64748B]">Loading studio...</p>
      </div>
    );
  }

  if (loadError || !room) {
    return (
      <div className="min-h-[100dvh] bg-[#0B0C0E] text-[#F8FAFC] flex items-center justify-center p-6">
        <div className="max-w-sm w-full rounded-2xl bg-[#141619] border border-white/[0.08] p-6 text-center space-y-4">
          <Shield className="w-8 h-8 text-[#EF4444] mx-auto" strokeWidth={1.75} />
          <h1 className="text-base font-semibold tracking-[-0.02em]">Host Studio Unavailable</h1>
          <p className="text-xs text-[#94A3B8]">{loadError ?? 'Room not found.'}</p>
          <Link
            to="/studio"
            className="inline-flex items-center gap-2 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-[#F8FAFC] text-xs font-medium px-4 py-2.5 transition-colors duration-150 ease-out"
          >
            <ArrowLeft className="w-4 h-4" strokeWidth={1.75} />
            <span>Back to Studio</span>
          </Link>
        </div>
      </div>
    );
  }

  // PIN Gate Screen
  if (!unlocked) {
    return (
      <div className="min-h-[100dvh] w-full overflow-x-hidden bg-[#0B0C0E] text-[#F8FAFC] flex items-center justify-center p-4">
        <div className="w-full max-w-sm rounded-2xl bg-[#141619]/80 backdrop-blur-xl border border-white/[0.08] p-6 space-y-5">
          <div className="text-center space-y-2">
            <div className="w-11 h-11 rounded-xl bg-[#1C1F24] border border-white/[0.08] text-[#10B981] flex items-center justify-center mx-auto">
              <Lock className="w-5 h-5" strokeWidth={1.75} />
            </div>
            <h1 className="text-lg font-semibold tracking-[-0.02em]">Host Studio</h1>
            <p className="text-xs text-[#94A3B8] truncate">{room.title}</p>
          </div>

          <form onSubmit={handleUnlock} className="space-y-4">
            <div>
              <label htmlFor="pin-input" className="block text-xs font-medium text-[#94A3B8] mb-1.5">
                4-Digit Host PIN
              </label>
              <div className="relative">
                <KeyRound
                  className="w-4 h-4 text-[#64748B] absolute left-3.5 top-1/2 -translate-y-1/2"
                  strokeWidth={1.75}
                />
                <input
                  id="pin-input"
                  type="password"
                  inputMode="numeric"
                  autoFocus
                  maxLength={4}
                  value={pinInput}
                  onChange={(e) => {
                    setPinInput(e.target.value.replace(/\D/g, '').slice(0, 4));
                    setPinError(null);
                  }}
                  placeholder="••••"
                  className="w-full min-h-[44px] rounded-xl bg-[#1C1F24] hover:bg-[#23272E] border border-white/[0.08] pl-10 pr-4 py-2.5 text-center text-lg tracking-[0.5em] tabular-nums text-[#F8FAFC] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/60 transition-colors duration-150 ease-out"
                />
              </div>
            </div>

            {pinError && (
              <p className="text-xs text-[#EF4444] bg-[#EF4444]/10 border border-[#EF4444]/20 rounded-xl px-3 py-2 text-center">
                {pinError}
              </p>
            )}

            <button
              type="submit"
              disabled={verifyingPin}
              className="w-full min-h-[44px] rounded-xl bg-[#10B981] hover:bg-[#059669] disabled:opacity-50 text-[#052E16] font-semibold py-2.5 text-sm transition-all duration-150 ease-out active:scale-[0.98]"
            >
              {verifyingPin ? 'Verifying...' : 'Unlock Studio'}
            </button>
          </form>

          <div className="text-center">
            <Link
              to="/studio"
              className="text-xs text-[#64748B] hover:text-[#94A3B8] transition-colors duration-150 ease-out"
            >
              Return to Studio
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-[100dvh] w-full overflow-x-hidden bg-[#0B0C0E] text-[#F8FAFC] pb-12">
      {/* Header */}
      <header className="sticky top-0 z-20 h-14 border-b border-white/[0.08] bg-[#0B0C0E]/90 backdrop-blur-xl">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 h-full flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-[#141619] border border-white/[0.08] text-[#10B981] flex items-center justify-center shrink-0">
              <Shield className="w-4 h-4" strokeWidth={1.75} />
            </div>
            <div className="min-w-0">
              <h1 className="text-sm font-semibold tracking-[-0.02em] truncate">{room.title}</h1>
              <p className="text-[11px] text-[#64748B] truncate">/meet/{room.slug}</p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div className="flex items-center gap-1.5 rounded-full bg-[#141619] border border-white/[0.08] px-3 py-1">
              <Users className="w-3.5 h-3.5 text-[#10B981]" strokeWidth={1.75} />
              <span className="text-xs font-semibold tabular-nums">{syncedCount}</span>
            </div>
            <Link
              to={`/meet/${room.slug}`}
              target="_blank"
              className="h-8 rounded-lg bg-[#1C1F24] hover:bg-[#23272E] border border-white/[0.08] px-3 text-xs font-medium flex items-center gap-1.5 transition-colors duration-150 ease-out"
            >
              <span className="hidden sm:inline">Room</span>
              <ExternalLink className="w-3.5 h-3.5 text-[#94A3B8]" strokeWidth={1.75} />
            </Link>
          </div>
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-4 sm:px-6 py-6 grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left Column */}
        <div className="lg:col-span-6 space-y-6">
          {/* 1. Live Audience Control */}
          <section className="rounded-2xl bg-[#141619] border border-white/[0.08] p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4 text-[#94A3B8]" strokeWidth={1.75} />
                <h2 className="text-sm font-semibold tracking-[-0.02em]">Audience Capacity</h2>
              </div>
              {offsetSaved && (
                <span className="inline-flex items-center gap-1 text-xs text-[#10B981]">
                  <Check className="w-3.5 h-3.5" strokeWidth={1.75} />
                  Synced
                </span>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-xl bg-[#0B0C0E] border border-white/[0.06] p-3">
                <p className="text-[11px] text-[#64748B]">Displayed</p>
                <p className="text-2xl font-semibold tabular-nums text-[#F8FAFC] mt-0.5">
                  {syncedCount}
                </p>
              </div>
              <div className="rounded-xl bg-[#0B0C0E] border border-white/[0.06] p-3">
                <p className="text-[11px] text-[#64748B]">Capacity Seed</p>
                <p className="text-2xl font-semibold tabular-nums text-[#2563EB] mt-0.5">
                  {offsetDraft}
                </p>
              </div>
            </div>

            <div className="space-y-2">
              <input
                type="range"
                min={50}
                max={1000}
                step={1}
                value={offsetDraft}
                onChange={(e) => setOffsetDraft(Number(e.target.value))}
                onMouseUp={() => void persistBaseOffset(offsetDraft)}
                onTouchEnd={() => void persistBaseOffset(offsetDraft)}
                className="w-full accent-[#2563EB] cursor-pointer"
                aria-label="Capacity seed slider"
              />
              <div className="flex justify-between text-[11px] text-[#64748B] tabular-nums">
                <span>50</span>
                <span>500</span>
                <span>1000</span>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={savingOffset}
                onClick={() => void persistBaseOffset(offsetDraft - 5)}
                className="flex-1 min-h-[40px] rounded-xl bg-[#1C1F24] hover:bg-[#23272E] border border-white/[0.08] text-xs font-medium tabular-nums transition-all duration-150 ease-out active:scale-[0.98]"
              >
                -5
              </button>
              <button
                type="button"
                disabled={savingOffset}
                onClick={() => void persistBaseOffset(offsetDraft + 5)}
                className="flex-1 min-h-[40px] rounded-xl bg-[#1C1F24] hover:bg-[#23272E] border border-white/[0.08] text-xs font-medium tabular-nums transition-all duration-150 ease-out active:scale-[0.98]"
              >
                +5
              </button>
              <button
                type="button"
                disabled={savingOffset}
                onClick={() => void persistBaseOffset(offsetDraft + 10)}
                className="flex-1 min-h-[40px] rounded-xl bg-[#2563EB]/15 hover:bg-[#2563EB]/25 border border-[#2563EB]/30 text-[#60A5FA] text-xs font-medium tabular-nums transition-all duration-150 ease-out active:scale-[0.98]"
              >
                +10
              </button>
            </div>
          </section>

          {/* 2. Reaction Wave */}
          <section className="rounded-2xl bg-[#141619] border border-white/[0.08] p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[#94A3B8]" strokeWidth={1.75} />
                <h2 className="text-sm font-semibold tracking-[-0.02em]">Reaction Wave</h2>
              </div>
              <span className="text-[11px] text-[#64748B]">Live broadcast</span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {STORM_REACTIONS.map(({ emoji, label, Icon }) => (
                <button
                  key={label}
                  type="button"
                  onClick={() => void triggerReactionStorm(emoji, label)}
                  className="min-h-[56px] rounded-xl bg-[#1C1F24] hover:bg-[#23272E] border border-white/[0.08] py-2.5 flex flex-col items-center justify-center gap-1 transition-all duration-150 ease-out active:scale-[0.98]"
                >
                  <Icon className="w-4 h-4 text-[#F8FAFC]" strokeWidth={1.75} />
                  <span className="text-[11px] text-[#94A3B8]">{label}</span>
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => void triggerMixedStorm()}
              className="w-full min-h-[40px] rounded-xl bg-[#1C1F24] hover:bg-[#23272E] border border-white/[0.08] text-[#F8FAFC] text-xs font-medium transition-all duration-150 ease-out active:scale-[0.98]"
            >
              Send Mixed Wave
            </button>

            {stormFeedback && (
              <p className="text-xs text-[#10B981] text-center">{stormFeedback}</p>
            )}
          </section>

          {/* 3. Pinned Banner */}
          <section className="rounded-2xl bg-[#141619] border border-white/[0.08] p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Megaphone className="w-4 h-4 text-[#10B981]" strokeWidth={1.75} />
                <h2 className="text-sm font-semibold tracking-[-0.02em]">Pinned Announcement</h2>
              </div>
              {room.pinned_banner && (
                <span className="text-[10px] font-medium uppercase tracking-wider px-2 py-0.5 rounded-full bg-[#10B981]/15 text-[#10B981]">
                  Live
                </span>
              )}
            </div>

            <form onSubmit={handlePublishBanner} className="space-y-3">
              <div>
                <label htmlFor="banner-text" className="block text-xs text-[#94A3B8] mb-1">
                  Announcement Text
                </label>
                <textarea
                  id="banner-text"
                  rows={2}
                  required
                  maxLength={280}
                  value={bannerText}
                  onChange={(e) => setBannerText(e.target.value)}
                  placeholder="Share a live announcement or offer..."
                  className="w-full rounded-xl bg-[#1C1F24] hover:bg-[#23272E] border border-white/[0.08] px-3 py-2 text-xs text-[#F8FAFC] placeholder:text-[#64748B] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/60 resize-none transition-colors duration-150 ease-out"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="banner-cta" className="block text-xs text-[#94A3B8] mb-1">
                    Button Label
                  </label>
                  <input
                    id="banner-cta"
                    type="text"
                    maxLength={40}
                    value={bannerCtaLabel}
                    onChange={(e) => setBannerCtaLabel(e.target.value)}
                    placeholder="Learn More"
                    className="w-full min-h-[40px] rounded-xl bg-[#1C1F24] hover:bg-[#23272E] border border-white/[0.08] px-3 py-2 text-xs text-[#F8FAFC] placeholder:text-[#64748B] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/60 transition-colors duration-150 ease-out"
                  />
                </div>
                <div>
                  <label htmlFor="banner-url" className="block text-xs text-[#94A3B8] mb-1">
                    Target URL
                  </label>
                  <input
                    id="banner-url"
                    type="url"
                    value={bannerCtaUrl}
                    onChange={(e) => setBannerCtaUrl(e.target.value)}
                    placeholder="https://yourdomain.com/offer"
                    className="w-full min-h-[40px] rounded-xl bg-[#1C1F24] hover:bg-[#23272E] border border-white/[0.08] px-3 py-2 text-xs text-[#F8FAFC] placeholder:text-[#64748B] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/60 transition-colors duration-150 ease-out"
                  />
                </div>
              </div>

              <div className="flex items-center gap-2 pt-1">
                <button
                  type="submit"
                  disabled={savingBanner || !bannerText.trim()}
                  className="flex-1 min-h-[40px] rounded-xl bg-[#10B981] hover:bg-[#059669] disabled:opacity-40 text-[#052E16] font-semibold text-xs transition-all duration-150 ease-out active:scale-[0.98]"
                >
                  {room.pinned_banner ? 'Update Banner' : 'Publish Banner'}
                </button>
                {room.pinned_banner && (
                  <button
                    type="button"
                    disabled={savingBanner}
                    onClick={() => void handleClearBanner()}
                    className="min-h-[40px] rounded-xl bg-[#EF4444]/10 hover:bg-[#EF4444]/20 border border-[#EF4444]/25 text-[#EF4444] px-3.5 text-xs font-medium flex items-center gap-1.5 transition-all duration-150 ease-out active:scale-[0.98]"
                  >
                    <Trash2 className="w-3.5 h-3.5" strokeWidth={1.75} />
                    <span>Clear</span>
                  </button>
                )}
              </div>

              {bannerError && (
                <p className="text-xs text-[#EF4444] bg-[#EF4444]/10 border border-[#EF4444]/20 rounded-xl px-3 py-2">
                  {bannerError}
                </p>
              )}
              {bannerStatus && <p className="text-xs text-[#10B981]">{bannerStatus}</p>}
            </form>
          </section>
        </div>

        {/* Right Column */}
        <div className="lg:col-span-6 space-y-6">
          <section className="rounded-2xl bg-[#141619] border border-white/[0.08] p-5 space-y-4">
            <div className="flex items-center gap-2">
              <MessageSquarePlus className="w-4 h-4 text-[#94A3B8]" strokeWidth={1.75} />
              <h2 className="text-sm font-semibold tracking-[-0.02em]">Live Chat Composer</h2>
            </div>

            <form onSubmit={handleSendStudioMessage} className="space-y-3.5">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setSenderRole('attendee');
                    if (senderName === 'Host' || senderName === 'Meeting Host') {
                      setSenderName(getSuggestedDisplayName());
                    }
                  }}
                  className={`min-h-[38px] rounded-xl text-xs font-medium border transition-colors duration-150 ease-out ${
                    senderRole === 'attendee'
                      ? 'bg-[#2563EB]/15 border-[#2563EB]/40 text-[#60A5FA]'
                      : 'bg-[#1C1F24] border-white/[0.08] text-[#94A3B8] hover:bg-[#23272E]'
                  }`}
                >
                  Attendee
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSenderRole('host');
                    setSenderName('Meeting Host');
                  }}
                  className={`min-h-[38px] rounded-xl text-xs font-medium border transition-colors duration-150 ease-out ${
                    senderRole === 'host'
                      ? 'bg-[#10B981]/15 border-[#10B981]/40 text-[#10B981]'
                      : 'bg-[#1C1F24] border-white/[0.08] text-[#94A3B8] hover:bg-[#23272E]'
                  }`}
                >
                  Host
                </button>
              </div>

              <div>
                <label htmlFor="studio-sender" className="block text-xs text-[#94A3B8] mb-1">
                  Sender Name
                </label>
                <div className="flex items-center gap-2">
                  <input
                    id="studio-sender"
                    type="text"
                    required
                    maxLength={60}
                    value={senderName}
                    onChange={(e) => setSenderName(e.target.value)}
                    placeholder="Display name"
                    className="flex-1 min-w-0 min-h-[40px] rounded-xl bg-[#1C1F24] hover:bg-[#23272E] border border-white/[0.08] px-3 py-2 text-xs text-[#F8FAFC] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/60 transition-colors duration-150 ease-out"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setSenderRole('attendee');
                      setSenderName(getSuggestedDisplayName());
                    }}
                    title="Pick Suggested Name"
                    className="min-h-[40px] rounded-xl bg-[#1C1F24] hover:bg-[#23272E] border border-white/[0.08] px-3 text-xs font-medium flex items-center gap-1.5 shrink-0 transition-all duration-150 ease-out active:scale-[0.98]"
                  >
                    <Dices className="w-3.5 h-3.5 text-[#94A3B8]" strokeWidth={1.75} />
                    <span>Random</span>
                  </button>
                </div>
              </div>

              <div>
                <label htmlFor="studio-message" className="block text-xs text-[#94A3B8] mb-1">
                  Message
                </label>
                <textarea
                  id="studio-message"
                  rows={3}
                  required
                  maxLength={400}
                  value={messageText}
                  onChange={(e) => setMessageText(e.target.value)}
                  placeholder="Write a message to the live chat..."
                  className="w-full rounded-xl bg-[#1C1F24] hover:bg-[#23272E] border border-white/[0.08] px-3 py-2 text-xs text-[#F8FAFC] placeholder:text-[#64748B] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/60 resize-none transition-colors duration-150 ease-out"
                />
              </div>

              <button
                type="submit"
                disabled={sendingMsg || !messageText.trim()}
                className="w-full min-h-[40px] rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-40 text-[#F8FAFC] font-medium text-xs flex items-center justify-center gap-1.5 transition-all duration-150 ease-out active:scale-[0.98]"
              >
                <Send className="w-3.5 h-3.5" strokeWidth={1.75} />
                <span>{sendingMsg ? 'Sending...' : 'Send to Chat'}</span>
              </button>
            </form>
          </section>

          {/* Live Room Chat Feed */}
          <section className="rounded-2xl bg-[#141619] border border-white/[0.08] p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold tracking-[-0.02em]">Live Chat Feed</h3>
              <span className="text-[11px] text-[#64748B] tabular-nums">
                {recentMessages.length} recent
              </span>
            </div>

            <div className="max-h-72 overflow-y-auto space-y-2 pr-1">
              {recentMessages.length === 0 ? (
                <p className="text-xs text-[#64748B] text-center py-6">No messages yet.</p>
              ) : (
                recentMessages.map((msg) => (
                  <div
                    key={msg.id}
                    className={`rounded-xl px-3 py-2 text-xs ${
                      msg.sender_role === 'host'
                        ? 'bg-[#10B981]/[0.07] border-l-2 border-[#10B981]'
                        : 'bg-[#0B0C0E] border border-white/[0.06]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-0.5">
                      <span className="font-medium text-[#F8FAFC] flex items-center gap-1.5 min-w-0">
                        <span className="truncate">{msg.sender_name}</span>
                        {msg.sender_role === 'host' && (
                          <span className="text-[10px] font-medium uppercase tracking-wide px-1.5 py-0.5 rounded bg-[#10B981]/15 text-[#10B981] shrink-0">
                            Host
                          </span>
                        )}
                      </span>
                      <span className="text-[10px] text-[#64748B] tabular-nums shrink-0">
                        {new Date(msg.created_at).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    </div>
                    <p className="text-[#94A3B8] break-words">{msg.content}</p>
                  </div>
                ))
              )}
            </div>
          </section>
        </div>
      </main>
    </div>
  );
}
