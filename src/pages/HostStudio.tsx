import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import type { RealtimeChannel } from '@supabase/supabase-js';
import {
  ArrowLeft,
  Check,
  Dices,
  ExternalLink,
  KeyRound,
  Loader2,
  Lock,
  Megaphone,
  MessageSquarePlus,
  Send,
  Shield,
  Sparkles,
  Trash2,
  Users,
} from 'lucide-react';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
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

const STORM_EMOJIS = [
  { emoji: '👏', label: 'Applause' },
  { emoji: '❤️', label: 'Love' },
  { emoji: '🔥', label: 'Fire' },
  { emoji: '👍', label: 'Thumbs Up' },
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

  // Connect to room's Realtime channel once unlocked (or local BroadcastChannel in Demo Mode)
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

    const channel = supabase.channel(`room:${room.slug}`, {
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
      void supabase.removeChannel(channel);
    };
  }, [unlocked, room?.id, room?.slug]);

  const handleUnlock = async (e: FormEvent) => {
    e.preventDefault();
    if (!room || verifyingPin) return;

    const cleanPin = pinInput.trim();
    if (!/^\d{4}$/.test(cleanPin)) {
      setPinError('Please enter a 4-digit Host PIN.');
      return;
    }

    if (!isSupabaseConfigured) {
      if (verifyDemoHostPin(room.slug, cleanPin)) {
        verifiedPinRef.current = cleanPin;
        setUnlocked(true);
        setPinError(null);
      } else {
        setPinError('Incorrect Host PIN. Please try again.');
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
        setPinError('Could not verify PIN right now. Please try again.');
        return;
      }

      if (data === true) {
        verifiedPinRef.current = cleanPin;
        setUnlocked(true);
      } else {
        setPinError('Incorrect Host PIN. Please try again.');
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

  const triggerReactionStorm = async (emoji: string) => {
    if (!room) return;
    const burstCount = 3 + Math.floor(Math.random() * 4); // 3..6 floating emojis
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
    setStormFeedback(`Sent ${burstCount}× ${emoji} wave to all attendees`);
    window.setTimeout(() => setStormFeedback(null), 2000);
  };

  const triggerMixedStorm = async () => {
    if (!room) return;
    for (const item of STORM_EMOJIS) {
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
    setStormFeedback('Sent mixed emoji storm to all attendees');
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
      setBannerError('Target URL must be a valid https:// link.');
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
        setBannerStatus('Pinned banner is now live for all attendees.');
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
      setBannerStatus('Pinned banner is now live for all attendees.');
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
      <div className="min-h-[100dvh] bg-[#111315] text-[#f8fafc] flex flex-col items-center justify-center gap-3">
        <Loader2 className="w-8 h-8 text-[#10b981] animate-spin" />
        <p className="text-sm text-[#94a3b8]">Loading Host Studio...</p>
      </div>
    );
  }

  if (loadError || !room) {
    return (
      <div className="min-h-[100dvh] bg-[#111315] text-[#f8fafc] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-[#1e2024] border border-[#2c2f36] rounded-2xl p-6 text-center space-y-4">
          <Shield className="w-10 h-10 text-[#ef4444] mx-auto" />
          <h1 className="text-lg font-semibold">Host Studio Unavailable</h1>
          <p className="text-sm text-[#94a3b8]">{loadError ?? 'Room not found.'}</p>
          <Link
            to="/"
            className="inline-flex items-center gap-2 rounded-xl bg-[#3b82f6] hover:bg-blue-500 text-white text-sm font-medium px-4 py-2.5 transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to Home</span>
          </Link>
        </div>
      </div>
    );
  }

  // PIN Gate Screen
  if (!unlocked) {
    return (
      <div className="min-h-[100dvh] bg-[#111315] text-[#f8fafc] flex items-center justify-center p-4">
        <div className="w-full max-w-sm bg-[#1e2024] border border-[#2c2f36] rounded-2xl p-6 shadow-2xl space-y-5">
          <div className="text-center space-y-2">
            <div className="w-12 h-12 rounded-2xl bg-[#10b981]/15 border border-[#10b981]/35 text-[#10b981] flex items-center justify-center mx-auto">
              <Lock className="w-6 h-6" />
            </div>
            <h1 className="text-lg font-semibold">Secret Host Studio</h1>
            <p className="text-xs text-[#94a3b8] truncate">{room.title}</p>
          </div>

          <form onSubmit={handleUnlock} className="space-y-4">
            <div>
              <label htmlFor="pin-input" className="block text-xs font-medium text-[#94a3b8] mb-1.5">
                Enter 4-Digit Host PIN
              </label>
              <div className="relative">
                <KeyRound className="w-4 h-4 text-[#94a3b8] absolute left-3.5 top-1/2 -translate-y-1/2" />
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
                  className="w-full rounded-xl bg-[#111315] border border-[#2c2f36] pl-10 pr-4 py-3 text-center text-lg tracking-[0.5em] tabular-nums text-[#f8fafc] focus:outline-none focus:border-[#10b981] transition-colors"
                />
              </div>
            </div>

            {pinError && (
              <p className="text-xs text-red-400 bg-[#ef4444]/10 border border-[#ef4444]/30 rounded-lg px-3 py-2 text-center">
                {pinError}
              </p>
            )}

            <button
              type="submit"
              disabled={verifyingPin}
              className="w-full rounded-xl bg-[#10b981] hover:bg-emerald-400 disabled:opacity-60 text-[#052e16] font-semibold py-3 text-sm transition-colors"
            >
              {verifyingPin ? 'Verifying PIN...' : 'Unlock Control Studio'}
            </button>
          </form>

          <div className="text-center">
            <Link to="/" className="text-xs text-[#94a3b8] hover:text-white transition-colors">
              Return to Room Creator
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-[100dvh] bg-[#111315] text-[#f8fafc] pb-12">
      {/* Header */}
      <header className="sticky top-0 z-20 border-b border-[#2c2f36] bg-[#111315]/95 backdrop-blur-md">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#10b981]/15 border border-[#10b981]/35 text-[#10b981] flex items-center justify-center shrink-0">
              <Shield className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="text-sm sm:text-base font-semibold truncate">{room.title}</h1>
                <span className="hidden sm:inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-[#10b981]/15 text-[#10b981]">
                  Host Studio
                </span>
              </div>
              <p className="text-xs text-[#94a3b8] truncate">/meet/{room.slug}</p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div className="flex items-center gap-1.5 rounded-full bg-[#1e2024] border border-[#2c2f36] px-3 py-1.5">
              <Users className="w-3.5 h-3.5 text-[#10b981]" />
              <span className="text-xs font-bold tabular-nums">{syncedCount}</span>
              <span className="text-[11px] text-[#94a3b8] hidden sm:inline">live</span>
            </div>
            <Link
              to={`/meet/${room.slug}`}
              target="_blank"
              className="rounded-xl bg-[#2c2f36] hover:bg-[#383c45] px-3 py-1.5 text-xs font-medium flex items-center gap-1.5 transition-colors"
            >
              <span className="hidden sm:inline">Attendee View</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </Link>
          </div>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 sm:px-6 py-6 grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left Column: Viewer Count Controller + Reaction Storm */}
        <div className="lg:col-span-6 space-y-6">
          {/* 1. Live Viewer Count Controller */}
          <section className="bg-[#1e2024] border border-[#2c2f36] rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4 text-[#3b82f6]" />
                <h2 className="text-sm font-semibold">Live Viewer Count Controller</h2>
              </div>
              {offsetSaved && (
                <span className="inline-flex items-center gap-1 text-xs text-[#10b981]">
                  <Check className="w-3.5 h-3.5" />
                  Synced
                </span>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-xl bg-[#111315] border border-[#2c2f36] p-3">
                <p className="text-[11px] text-[#94a3b8]">Displayed to Attendees</p>
                <p className="text-2xl font-bold tabular-nums text-[#f8fafc] mt-0.5">
                  {syncedCount}
                </p>
              </div>
              <div className="rounded-xl bg-[#111315] border border-[#2c2f36] p-3">
                <p className="text-[11px] text-[#94a3b8]">Base Offset (DB)</p>
                <p className="text-2xl font-bold tabular-nums text-[#3b82f6] mt-0.5">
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
                className="w-full accent-[#3b82f6] cursor-pointer"
                aria-label="Viewer base offset slider"
              />
              <div className="flex justify-between text-[11px] text-[#94a3b8] tabular-nums">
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
                className="flex-1 rounded-xl bg-[#2c2f36] hover:bg-[#383c45] py-2 text-xs font-semibold tabular-nums transition-colors"
              >
                -5
              </button>
              <button
                type="button"
                disabled={savingOffset}
                onClick={() => void persistBaseOffset(offsetDraft + 5)}
                className="flex-1 rounded-xl bg-[#2c2f36] hover:bg-[#383c45] py-2 text-xs font-semibold tabular-nums transition-colors"
              >
                +5
              </button>
              <button
                type="button"
                disabled={savingOffset}
                onClick={() => void persistBaseOffset(offsetDraft + 10)}
                className="flex-1 rounded-xl bg-[#3b82f6]/20 hover:bg-[#3b82f6]/30 border border-[#3b82f6]/40 text-[#3b82f6] py-2 text-xs font-semibold tabular-nums transition-colors"
              >
                +10
              </button>
            </div>
          </section>

          {/* 2. Reaction Storm */}
          <section className="bg-[#1e2024] border border-[#2c2f36] rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-amber-400" />
                <h2 className="text-sm font-semibold">Reaction Storm</h2>
              </div>
              <span className="text-[11px] text-[#94a3b8]">Broadcasts 3–6 emojis live</span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {STORM_EMOJIS.map((item) => (
                <button
                  key={item.emoji}
                  type="button"
                  onClick={() => void triggerReactionStorm(item.emoji)}
                  className="rounded-xl bg-[#111315] hover:bg-[#2c2f36] border border-[#2c2f36] py-3 flex flex-col items-center gap-1 transition-all active:scale-95"
                >
                  <span className="text-2xl">{item.emoji}</span>
                  <span className="text-[11px] text-[#94a3b8]">{item.label}</span>
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => void triggerMixedStorm()}
              className="w-full rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/35 text-amber-300 text-xs font-semibold py-2.5 transition-colors"
            >
              Trigger Mixed Reaction Wave (👏 ❤️ 🔥 👍)
            </button>

            {stormFeedback && (
              <p className="text-xs text-[#10b981] text-center">{stormFeedback}</p>
            )}
          </section>

          {/* 3. Pinned Offer Broadcaster */}
          <section className="bg-[#1e2024] border border-[#2c2f36] rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Megaphone className="w-4 h-4 text-[#10b981]" />
                <h2 className="text-sm font-semibold">Pinned Offer Broadcaster</h2>
              </div>
              {room.pinned_banner && (
                <span className="text-[10px] font-semibold uppercase px-2 py-0.5 rounded-full bg-[#10b981]/15 text-[#10b981]">
                  Active
                </span>
              )}
            </div>

            <form onSubmit={handlePublishBanner} className="space-y-3">
              <div>
                <label htmlFor="banner-text" className="block text-xs text-[#94a3b8] mb-1">
                  Offer / Announcement Text *
                </label>
                <textarea
                  id="banner-text"
                  rows={2}
                  required
                  value={bannerText}
                  onChange={(e) => setBannerText(e.target.value)}
                  placeholder="🔥 Early-bird VIP access closes in 15 minutes — claim 40% off now!"
                  className="w-full rounded-xl bg-[#111315] border border-[#2c2f36] px-3 py-2 text-xs text-[#f8fafc] placeholder:text-[#64748b] focus:outline-none focus:border-[#10b981] resize-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="banner-cta" className="block text-xs text-[#94a3b8] mb-1">
                    CTA Button Label
                  </label>
                  <input
                    id="banner-cta"
                    type="text"
                    value={bannerCtaLabel}
                    onChange={(e) => setBannerCtaLabel(e.target.value)}
                    placeholder="Claim Offer"
                    className="w-full rounded-xl bg-[#111315] border border-[#2c2f36] px-3 py-2 text-xs text-[#f8fafc] placeholder:text-[#64748b] focus:outline-none focus:border-[#10b981]"
                  />
                </div>
                <div>
                  <label htmlFor="banner-url" className="block text-xs text-[#94a3b8] mb-1">
                    Target URL
                  </label>
                  <input
                    id="banner-url"
                    type="url"
                    value={bannerCtaUrl}
                    onChange={(e) => setBannerCtaUrl(e.target.value)}
                    placeholder="https://yourdomain.com/offer"
                    className="w-full rounded-xl bg-[#111315] border border-[#2c2f36] px-3 py-2 text-xs text-[#f8fafc] placeholder:text-[#64748b] focus:outline-none focus:border-[#10b981]"
                  />
                </div>
              </div>

              <div className="flex items-center gap-2 pt-1">
                <button
                  type="submit"
                  disabled={savingBanner || !bannerText.trim()}
                  className="flex-1 rounded-xl bg-[#10b981] hover:bg-emerald-400 disabled:opacity-50 text-[#052e16] font-semibold text-xs py-2.5 transition-colors"
                >
                  {room.pinned_banner ? 'Update Live Banner' : 'Publish Pinned Banner'}
                </button>
                {room.pinned_banner && (
                  <button
                    type="button"
                    disabled={savingBanner}
                    onClick={() => void handleClearBanner()}
                    className="rounded-xl bg-[#ef4444]/15 hover:bg-[#ef4444]/25 border border-[#ef4444]/35 text-red-400 px-3.5 py-2.5 text-xs font-medium flex items-center gap-1.5 transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Clear</span>
                  </button>
                )}
              </div>

              {bannerError && (
                <p className="text-xs text-red-400 bg-[#ef4444]/10 border border-[#ef4444]/30 rounded-lg px-3 py-2">
                  {bannerError}
                </p>
              )}
              {bannerStatus && <p className="text-xs text-[#10b981]">{bannerStatus}</p>}
            </form>
          </section>
        </div>

        {/* Right Column: Live Chat Composer + Live Chat Monitor */}
        <div className="lg:col-span-6 space-y-6">
          <section className="bg-[#1e2024] border border-[#2c2f36] rounded-2xl p-5 space-y-4">
            <div className="flex items-center gap-2">
              <MessageSquarePlus className="w-4 h-4 text-[#3b82f6]" />
              <h2 className="text-sm font-semibold">Live Chat Composer</h2>
            </div>

            <form onSubmit={handleSendStudioMessage} className="space-y-3.5">
              {/* Role Selector */}
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setSenderRole('attendee');
                    if (senderName === 'Host' || senderName === 'Meeting Host') {
                      setSenderName(getSuggestedDisplayName());
                    }
                  }}
                  className={`rounded-xl py-2 text-xs font-semibold border transition-colors ${
                    senderRole === 'attendee'
                      ? 'bg-[#3b82f6]/15 border-[#3b82f6] text-[#3b82f6]'
                      : 'bg-[#111315] border-[#2c2f36] text-[#94a3b8]'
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
                  className={`rounded-xl py-2 text-xs font-semibold border transition-colors ${
                    senderRole === 'host'
                      ? 'bg-[#10b981]/15 border-[#10b981] text-[#10b981]'
                      : 'bg-[#111315] border-[#2c2f36] text-[#94a3b8]'
                  }`}
                >
                  Host (Emerald Badge)
                </button>
              </div>

              {/* Sender Name + Random Generator */}
              <div>
                <label htmlFor="studio-sender" className="block text-xs text-[#94a3b8] mb-1">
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
                    placeholder="e.g. Rahat Chowdhury"
                    className="flex-1 rounded-xl bg-[#111315] border border-[#2c2f36] px-3 py-2 text-xs text-[#f8fafc] focus:outline-none focus:border-[#3b82f6]"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setSenderRole('attendee');
                      setSenderName(getSuggestedDisplayName());
                    }}
                    title="Pick Suggested Name"
                    className="rounded-xl bg-[#2c2f36] hover:bg-[#383c45] px-3 py-2 text-xs font-medium flex items-center gap-1.5 shrink-0 transition-colors"
                  >
                    <Dices className="w-3.5 h-3.5 text-[#3b82f6]" />
                    <span>Random</span>
                  </button>
                </div>
              </div>

              {/* Message Text */}
              <div>
                <label htmlFor="studio-message" className="block text-xs text-[#94a3b8] mb-1">
                  Message Content
                </label>
                <textarea
                  id="studio-message"
                  rows={3}
                  required
                  maxLength={400}
                  value={messageText}
                  onChange={(e) => setMessageText(e.target.value)}
                  placeholder="This breakdown is super clear! Does this also work for beginners?"
                  className="w-full rounded-xl bg-[#111315] border border-[#2c2f36] px-3 py-2 text-xs text-[#f8fafc] placeholder:text-[#64748b] focus:outline-none focus:border-[#3b82f6] resize-none"
                />
              </div>

              <button
                type="submit"
                disabled={sendingMsg || !messageText.trim()}
                className="w-full rounded-xl bg-[#3b82f6] hover:bg-blue-500 disabled:opacity-50 text-white font-semibold text-xs py-2.5 flex items-center justify-center gap-1.5 transition-colors"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{sendingMsg ? 'Sending...' : 'Push Message to Live Chat'}</span>
              </button>
            </form>
          </section>

          {/* Live Room Chat Feed Monitor */}
          <section className="bg-[#1e2024] border border-[#2c2f36] rounded-2xl p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold">Live Chat Feed</h3>
              <span className="text-[11px] text-[#94a3b8] tabular-nums">
                Last {recentMessages.length} messages
              </span>
            </div>

            <div className="max-h-72 overflow-y-auto space-y-2 pr-1">
              {recentMessages.length === 0 ? (
                <p className="text-xs text-[#94a3b8] text-center py-6">
                  No chat messages yet in this room.
                </p>
              ) : (
                recentMessages.map((msg) => (
                  <div
                    key={msg.id}
                    className={`rounded-xl px-3 py-2 text-xs ${
                      msg.sender_role === 'host'
                        ? 'bg-[#10b981]/10 border-l-2 border-[#10b981]'
                        : 'bg-[#111315] border border-[#2c2f36]/70'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-0.5">
                      <span className="font-semibold text-[#f8fafc]">
                        {msg.sender_name}
                        {msg.sender_role === 'host' && (
                          <span className="ml-1.5 text-[10px] uppercase px-1.5 py-0.5 rounded bg-[#10b981]/20 text-[#10b981]">
                            Host
                          </span>
                        )}
                      </span>
                      <span className="text-[10px] text-[#94a3b8] tabular-nums">
                        {new Date(msg.created_at).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    </div>
                    <p className="text-[#f8fafc]/90 break-words">{msg.content}</p>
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
