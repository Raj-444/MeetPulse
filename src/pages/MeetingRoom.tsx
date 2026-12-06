import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { ArrowLeft, Loader2, LogIn, Users, Video } from 'lucide-react';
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
  listDemoParticipants,
  subscribeDemoChannel,
  updateDemoParticipantHand,
} from '../lib/demoStore';
import type {
  Message,
  MessageInsert,
  Participant,
  ReactionBroadcastPayload,
  Room,
} from '../types/database';
import { useSyncedViewers } from '../hooks/useSyncedViewers';
import { useWakeLock } from '../hooks/useWakeLock';
import PreJoinLobby from '../components/PreJoinLobby';
import VideoStage from '../components/VideoStage';
import ControlDock, { type ActivePanel } from '../components/ControlDock';
import ChatPanel from '../components/ChatPanel';
import ParticipantsPanel from '../components/ParticipantsPanel';
import InstallAppBanner from '../components/InstallAppBanner';
import type { FloatingEmojiItem } from '../components/FloatingReactions';

type MeetingPhase = 'lobby' | 'active' | 'left';

function toPublicRoom(raw: Record<string, unknown>): Room {
  return {
    id: String(raw.id),
    slug: String(raw.slug),
    title: String(raw.title),
    stream_url: (raw.stream_url as string | null) ?? null,
    base_offset: Number(raw.base_offset ?? 0),
    is_live: Boolean(raw.is_live),
    pinned_banner: (raw.pinned_banner as Room['pinned_banner']) ?? null,
    created_at: String(raw.created_at ?? ''),
  };
}

export default function MeetingRoom() {
  const { slug = '' } = useParams<{ slug: string }>();

  const [room, setRoom] = useState<Room | null>(null);
  const [loadingRoom, setLoadingRoom] = useState(true);
  const [roomError, setRoomError] = useState<string | null>(null);

  const [phase, setPhase] = useState<MeetingPhase>('lobby');
  const [currentParticipant, setCurrentParticipant] = useState<Participant | null>(null);
  const [activeAttendees, setActiveAttendees] = useState<Participant[]>([]);
  const [realPresenceCount, setRealPresenceCount] = useState(1);

  const [messages, setMessages] = useState<Message[]>([]);
  const [unreadChatCount, setUnreadChatCount] = useState(0);
  const [activePanel, setActivePanel] = useState<ActivePanel>(null);

  const [cameraOn, setCameraOn] = useState(false);
  const [handRaised, setHandRaised] = useState(false);
  const [bannerDismissed, setBannerDismissed] = useState(false);
  const [reactions, setReactions] = useState<FloatingEmojiItem[]>([]);

  const channelRef = useRef<RealtimeChannel | null>(null);
  const channelSubscribedRef = useRef(false);
  const currentParticipantRef = useRef<Participant | null>(currentParticipant);
  currentParticipantRef.current = currentParticipant;
  const reactionTimersRef = useRef<Set<number>>(new Set());
  const activePanelRef = useRef<ActivePanel>(activePanel);
  activePanelRef.current = activePanel;

  const clientPresenceKeyRef = useRef<string>(
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `client-${Math.random().toString(36).slice(2)}`
  );

  // Activate Screen Wake Lock while actively inside the conference room
  useWakeLock(phase === 'active');

  // Clear any pending reaction animation timers on unmount
  useEffect(() => {
    const timers = reactionTimersRef.current;
    return () => {
      timers.forEach((timerId) => window.clearTimeout(timerId));
      timers.clear();
    };
  }, []);

  // Globally synced viewer counter (base_offset + presence + deterministic 10s variance)
  const { syncedCount } = useSyncedViewers({
    roomId: room?.id ?? slug,
    baseOffset: room?.base_offset ?? 0,
    realPresenceCount,
  });

  // Spawn 1..6 floating emoji animations and auto-cleanup after 2.5s
  const spawnFloatingEmojis = useCallback((emoji: string, count = 1) => {
    const safeCount = Math.max(1, Math.min(count, 8));

    for (let i = 0; i < safeCount; i++) {
      const delay = i * 160;
      const spawnTimer = window.setTimeout(() => {
        reactionTimersRef.current.delete(spawnTimer);
        const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        const item: FloatingEmojiItem = {
          id,
          emoji,
          leftPercent: 10 + Math.random() * 75,
          swayA: (Math.random() - 0.5) * 26,
          swayB: (Math.random() - 0.5) * 32,
          swayC: (Math.random() - 0.5) * 26,
          swayD: (Math.random() - 0.5) * 20,
          sizePx: 26 + Math.floor(Math.random() * 12),
        };

        setReactions((prev) => [...prev.slice(-30), item]);

        const removeTimer = window.setTimeout(() => {
          reactionTimersRef.current.delete(removeTimer);
          setReactions((prev) => prev.filter((r) => r.id !== id));
        }, 2500);
        reactionTimersRef.current.add(removeTimer);
      }, delay);
      reactionTimersRef.current.add(spawnTimer);
    }
  }, []);

  // Load room, initial messages, and initial real participants
  useEffect(() => {
    if (!slug) {
      setRoomError('Invalid meeting link.');
      setLoadingRoom(false);
      return;
    }

    let cancelled = false;

    const loadRoom = async () => {
      setLoadingRoom(true);
      setRoomError(null);

      if (!isSupabaseConfigured) {
        const demoRoom = getDemoRoomBySlug(slug);
        if (!demoRoom) {
          setRoomError(`Meeting room "/meet/${slug}" was not found.`);
          setLoadingRoom(false);
          return;
        }
        setRoom(demoRoom);
        setMessages(listDemoMessages(demoRoom.id));
        setActiveAttendees(listDemoParticipants(demoRoom.id));
        setLoadingRoom(false);
        return;
      }

      const { data: roomData, error: fetchError } = await supabase
        .from('rooms_public')
        .select('id, slug, title, stream_url, base_offset, is_live, pinned_banner, created_at')
        .eq('slug', slug)
        .maybeSingle();

      if (cancelled) return;

      if (fetchError) {
        setRoomError(fetchError.message);
        setLoadingRoom(false);
        return;
      }

      if (!roomData) {
        setRoomError(`Meeting room "/meet/${slug}" was not found.`);
        setLoadingRoom(false);
        return;
      }

      const typedRoom = roomData as Room;
      setRoom(typedRoom);

      const [messagesRes, participantsRes] = await Promise.all([
        supabase
          .from('messages')
          .select('id, room_id, sender_name, sender_role, content, created_at')
          .eq('room_id', typedRoom.id)
          .order('created_at', { ascending: true })
          .limit(150),
        supabase
          .from('participants')
          .select('id, room_id, display_name, role, is_muted, hand_raised, joined_at')
          .eq('room_id', typedRoom.id)
          .order('joined_at', { ascending: false })
          .limit(100),
      ]);

      if (cancelled) return;

      if (!messagesRes.error && messagesRes.data) {
        setMessages(messagesRes.data as Message[]);
      }
      if (!participantsRes.error && participantsRes.data) {
        setActiveAttendees(participantsRes.data as Participant[]);
      }

      setLoadingRoom(false);
    };

    void loadRoom();

    return () => {
      cancelled = true;
    };
  }, [slug]);

  // Single multiplexed Supabase Realtime channel (or BroadcastChannel fallback in Local Demo Mode)
  useEffect(() => {
    const isLeft = phase === 'left';
    if (!room || isLeft) return;

    if (!isSupabaseConfigured) {
      return subscribeDemoChannel(room.slug, (event) => {
        if (event.type === 'room_updated') {
          setRoom((prev) => {
            if (
              prev &&
              JSON.stringify(prev.pinned_banner) !== JSON.stringify(event.room.pinned_banner)
            ) {
              setBannerDismissed(false);
            }
            return event.room;
          });
        } else if (event.type === 'message_inserted') {
          setMessages((prev) => {
            if (prev.some((m) => m.id === event.message.id)) return prev;
            return [...prev, event.message];
          });
          if (activePanelRef.current !== 'chat') {
            setUnreadChatCount((c) => c + 1);
          }
        } else if (event.type === 'participant_inserted') {
          setActiveAttendees((prev) => {
            if (prev.some((p) => p.id === event.participant.id)) return prev;
            return [event.participant, ...prev];
          });
        } else if (event.type === 'participant_updated') {
          setActiveAttendees((prev) =>
            prev.map((p) => (p.id === event.participant.id ? event.participant : p))
          );
        } else if (event.type === 'reaction') {
          spawnFloatingEmojis(event.payload.emoji, event.payload.count ?? 1);
        }
      });
    }

    const channel = acquireRoomChannel(`room:${room.slug}`, {
      config: {
        presence: { key: clientPresenceKeyRef.current },
        broadcast: { self: false },
      },
    });

    channelRef.current = channel;
    channelSubscribedRef.current = false;

    const updatePresenceCount = () => {
      const state = channel.presenceState();
      const count = Object.keys(state).length;
      setRealPresenceCount(Math.max(1, count));
    };

    channel
      .on('presence', { event: 'sync' }, updatePresenceCount)
      .on('presence', { event: 'join' }, updatePresenceCount)
      .on('presence', { event: 'leave' }, updatePresenceCount)
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'rooms',
          filter: `id=eq.${room.id}`,
        },
        (payload) => {
          const updated = toPublicRoom(payload.new as Record<string, unknown>);
          setRoom((prev) => {
            if (
              prev &&
              JSON.stringify(prev.pinned_banner) !== JSON.stringify(updated.pinned_banner)
            ) {
              setBannerDismissed(false);
            }
            return updated;
          });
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
          setMessages((prev) => {
            if (prev.some((m) => m.id === incoming.id)) return prev;
            return [...prev, incoming];
          });
          if (activePanelRef.current !== 'chat') {
            setUnreadChatCount((c) => c + 1);
          }
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'participants',
          filter: `room_id=eq.${room.id}`,
        },
        (payload) => {
          const raw = payload.new as Record<string, unknown>;
          const incoming: Participant = {
            id: String(raw.id),
            room_id: String(raw.room_id),
            display_name: String(raw.display_name),
            role: (raw.role as Participant['role']) ?? 'attendee',
            is_muted: Boolean(raw.is_muted),
            hand_raised: Boolean(raw.hand_raised),
            joined_at: String(raw.joined_at ?? ''),
          };
          setActiveAttendees((prev) => {
            if (prev.some((p) => p.id === incoming.id)) return prev;
            return [incoming, ...prev];
          });
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'participants',
          filter: `room_id=eq.${room.id}`,
        },
        (payload) => {
          const raw = payload.new as Record<string, unknown>;
          const updated: Participant = {
            id: String(raw.id),
            room_id: String(raw.room_id),
            display_name: String(raw.display_name),
            role: (raw.role as Participant['role']) ?? 'attendee',
            is_muted: Boolean(raw.is_muted),
            hand_raised: Boolean(raw.hand_raised),
            joined_at: String(raw.joined_at ?? ''),
          };
          setActiveAttendees((prev) =>
            prev.map((p) => (p.id === updated.id ? updated : p))
          );
        }
      )
      .on('broadcast', { event: 'reaction' }, ({ payload }) => {
        const data = payload as ReactionBroadcastPayload;
        if (data?.emoji) {
          spawnFloatingEmojis(data.emoji, data.count ?? 1);
        }
      })
      .subscribe(async (status) => {
        if (status === 'SUBSCRIBED') {
          channelSubscribedRef.current = true;
          const activeUser = currentParticipantRef.current;
          await channel.track({
            user_id: activeUser?.id ?? clientPresenceKeyRef.current,
            display_name: activeUser?.display_name ?? 'Guest',
            joined_at: new Date().toISOString(),
          });
        }
      });

    return () => {
      channelRef.current = null;
      channelSubscribedRef.current = false;
      releaseRoomChannel(channel);
    };
  }, [room?.id, room?.slug, phase === 'left', spawnFloatingEmojis]);

  // Update presence metadata seamlessly in-place once attendee joins from lobby
  useEffect(() => {
    if (!currentParticipant || !channelRef.current || !channelSubscribedRef.current) return;
    void channelRef.current.track({
      user_id: currentParticipant.id,
      display_name: currentParticipant.display_name,
      joined_at: new Date().toISOString(),
    });
  }, [currentParticipant?.id, currentParticipant?.display_name]);

  const handleJoinComplete = (participant: Participant, initialCameraOn: boolean) => {
    setCurrentParticipant(participant);
    setCameraOn(initialCameraOn);
    setActiveAttendees((prev) => {
      if (prev.some((p) => p.id === participant.id)) return prev;
      return [participant, ...prev];
    });
    setPhase('active');
  };

  const handleTogglePanel = (panel: Exclude<ActivePanel, null>) => {
    setActivePanel((prev) => {
      const next = prev === panel ? null : panel;
      if (next === 'chat') {
        setUnreadChatCount(0);
      }
      return next;
    });
  };

  const handleToggleHand = async () => {
    const nextHand = !handRaised;
    setHandRaised(nextHand);

    if (currentParticipant && room) {
      setActiveAttendees((prev) =>
        prev.map((p) =>
          p.id === currentParticipant.id ? { ...p, hand_raised: nextHand } : p
        )
      );

      if (isSupabaseConfigured && !currentParticipant.id.startsWith('local-')) {
        await supabase.rpc('toggle_participant_hand', {
          p_participant_id: currentParticipant.id,
          p_room_id: room.id,
          p_hand_raised: nextHand,
        });
      } else {
        updateDemoParticipantHand(room.slug, currentParticipant.id, nextHand);
      }
    }
  };

  const handleSendReaction = (emoji: string) => {
    // Immediate local animation + Realtime broadcast to all connected clients
    spawnFloatingEmojis(emoji, 1);
    const payload: ReactionBroadcastPayload = {
      emoji,
      count: 1,
      sender: currentParticipant?.display_name ?? 'Attendee',
    };
    if (channelRef.current) {
      void channelRef.current.send({
        type: 'broadcast',
        event: 'reaction',
        payload,
      });
    } else if (!isSupabaseConfigured && room) {
      broadcastDemoReaction(room.slug, payload);
    }
  };

  const handleSendMessage = async (content: string) => {
    if (!room || !currentParticipant) return;

    if (isSupabaseConfigured) {
      const payload: MessageInsert = {
        room_id: room.id,
        sender_name: currentParticipant.display_name,
        sender_role: 'attendee',
        content,
      };
      const { data, error } = await supabase
        .from('messages')
        .insert(payload)
        .select('*')
        .single();

      if (!error && data) {
        const inserted = data as Message;
        setMessages((prev) => {
          if (prev.some((m) => m.id === inserted.id)) return prev;
          return [...prev, inserted];
        });
      }
    } else {
      const localMsg = insertDemoMessage(room.slug, {
        room_id: room.id,
        sender_name: currentParticipant.display_name,
        sender_role: 'attendee',
        content,
      });
      setMessages((prev) => {
        if (prev.some((m) => m.id === localMsg.id)) return prev;
        return [...prev, localMsg];
      });
    }
  };

  const handleLeave = () => {
    setCameraOn(false);
    setActivePanel(null);
    setPhase('left');
  };

  // Loading state
  if (loadingRoom) {
    return (
      <div className="h-[100dvh] w-full bg-[#0B0C0E] text-[#F8FAFC] flex flex-col items-center justify-center gap-3">
        <Loader2 className="w-6 h-6 text-[#94A3B8] animate-spin" strokeWidth={1.75} />
        <p className="text-xs text-[#64748B]">Loading room...</p>
      </div>
    );
  }

  // Error / 404 state
  if (roomError || !room) {
    return (
      <div className="min-h-[100dvh] w-full bg-[#0B0C0E] text-[#F8FAFC] flex items-center justify-center p-6">
        <div className="max-w-sm w-full rounded-2xl bg-[#141619] border border-white/[0.08] p-6 text-center space-y-4">
          <div className="w-11 h-11 rounded-xl bg-[#1C1F24] border border-white/[0.08] text-[#EF4444] flex items-center justify-center mx-auto">
            <Video className="w-5 h-5" strokeWidth={1.75} />
          </div>
          <h1 className="text-base font-semibold tracking-[-0.02em]">Unable to join room</h1>
          <p className="text-xs text-[#94A3B8]">{roomError ?? 'Meeting room not found.'}</p>
          <Link
            to="/"
            className="inline-flex items-center gap-2 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-[#F8FAFC] text-xs font-medium px-4 py-2.5 transition-all duration-150 ease-out active:scale-[0.98]"
          >
            <ArrowLeft className="w-4 h-4" strokeWidth={1.75} />
            <span>Back to Home</span>
          </Link>
        </div>
      </div>
    );
  }

  // Phase: Left Meeting Screen
  if (phase === 'left') {
    return (
      <div className="min-h-[100dvh] w-full bg-[#0B0C0E] text-[#F8FAFC] flex items-center justify-center p-6">
        <div className="max-w-sm w-full rounded-2xl bg-[#141619] border border-white/[0.08] p-7 text-center space-y-5">
          <div className="w-12 h-12 rounded-xl bg-[#1C1F24] border border-white/[0.08] flex items-center justify-center mx-auto">
            <Video className="w-5 h-5 text-[#94A3B8]" strokeWidth={1.75} />
          </div>
          <div className="space-y-1">
            <h1 className="text-lg font-semibold tracking-[-0.02em]">You left the meeting</h1>
            <p className="text-xs text-[#94A3B8] truncate">{room.title}</p>
          </div>
          <div className="flex flex-col sm:flex-row items-center justify-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => setPhase('lobby')}
              className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-[#F8FAFC] text-xs font-medium px-5 py-2.5 transition-all duration-150 ease-out active:scale-[0.98]"
            >
              <LogIn className="w-4 h-4" strokeWidth={1.75} />
              <span>Rejoin</span>
            </button>
            <Link
              to="/"
              className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-[#1C1F24] hover:bg-[#23272E] border border-white/[0.08] text-[#F8FAFC] text-xs font-medium px-5 py-2.5 transition-all duration-150 ease-out active:scale-[0.98]"
            >
              Return Home
            </Link>
          </div>
        </div>
      </div>
    );
  }

  // Phase: Pre-Join Lobby
  if (phase === 'lobby') {
    return (
      <div className="min-h-[100dvh] w-full overflow-x-hidden flex flex-col bg-[#0B0C0E]">
        <InstallAppBanner />
        <div className="flex-1">
          <PreJoinLobby
            room={room}
            syncedCount={syncedCount}
            onJoinComplete={handleJoinComplete}
          />
        </div>
      </div>
    );
  }

  const panelContent =
    activePanel === 'chat' ? (
      <ChatPanel
        messages={messages}
        onSendMessage={handleSendMessage}
        onClose={() => setActivePanel(null)}
      />
    ) : (
      <ParticipantsPanel
        roomId={room.id}
        syncedCount={syncedCount}
        activeAttendees={activeAttendees}
        currentParticipantId={currentParticipant?.id ?? null}
        onClose={() => setActivePanel(null)}
      />
    );

  // Phase: Active Conference Stage (strict 100dvh lock)
  return (
    <div className="h-[100dvh] w-full overflow-hidden flex flex-col bg-[#0B0C0E] text-[#F8FAFC] pb-[env(safe-area-inset-bottom)]">
      {/* Mobile PWA Smart Install Banner */}
      <InstallAppBanner />

      {/* Top Header (56px / h-14) */}
      <header className="h-14 shrink-0 px-3 sm:px-5 border-b border-white/[0.08] bg-[#0B0C0E] flex items-center justify-between gap-3 z-20">
        <div className="flex items-center gap-2.5 min-w-0">
          {room.is_live && (
            <div className="flex items-center gap-1.5 rounded-full bg-[#EF4444]/10 border border-[#EF4444]/25 px-2.5 py-0.5 shrink-0">
              <span className="w-1.5 h-1.5 rounded-full bg-[#EF4444] animate-pulse" />
              <span className="text-[10px] font-semibold tracking-wider text-[#EF4444] uppercase">
                LIVE
              </span>
            </div>
          )}
          <h1 className="text-[15px] sm:text-base font-semibold tracking-[-0.02em] truncate text-[#F8FAFC]">
            {room.title}
          </h1>
        </div>

        <button
          type="button"
          onClick={() => handleTogglePanel('participants')}
          className="min-h-[36px] flex items-center gap-2 rounded-full bg-[#141619] hover:bg-[#1C1F24] border border-white/[0.08] px-3 py-1 transition-colors duration-150 ease-out active:scale-[0.98] shrink-0"
          aria-label="Show participants"
        >
          <Users className="w-3.5 h-3.5 text-[#94A3B8]" strokeWidth={1.75} />
          <span className="text-xs font-semibold tabular-nums text-[#F8FAFC]">{syncedCount}</span>
        </button>
      </header>

      {/* Middle Area: Stage + Desktop Docked Sidebar (>= 1024px) */}
      <div className="flex-1 flex overflow-hidden relative">
        <VideoStage
          roomId={room.id}
          roomTitle={room.title}
          streamUrl={room.stream_url}
          isLive={room.is_live}
          syncedCount={syncedCount}
          pinnedBanner={room.pinned_banner}
          bannerDismissed={bannerDismissed}
          onDismissBanner={() => setBannerDismissed(true)}
          reactions={reactions}
          localCameraOn={cameraOn}
          localDisplayName={currentParticipant?.display_name ?? 'You'}
        />

        {/* Desktop Docked Right Panel (>= 1024px) */}
        {activePanel && (
          <aside className="hidden lg:flex w-[340px] shrink-0 border-l border-white/[0.08] bg-[#141619] flex-col overflow-hidden">
            {panelContent}
          </aside>
        )}
      </div>

      {/* Bottom Floating Control Dock */}
      <ControlDock
        cameraOn={cameraOn}
        onToggleCamera={() => setCameraOn((prev) => !prev)}
        handRaised={handRaised}
        onToggleHand={() => void handleToggleHand()}
        onSendReaction={handleSendReaction}
        activePanel={activePanel}
        onTogglePanel={handleTogglePanel}
        unreadChatCount={unreadChatCount}
        syncedCount={syncedCount}
        onLeave={handleLeave}
      />

      {/* Tablet Slide-Over Right Drawer (768px - 1023px) */}
      {activePanel && (
        <div className="hidden md:flex lg:hidden fixed inset-0 z-40 justify-end">
          <div
            className="absolute inset-0 bg-black/50 backdrop-blur-sm"
            onClick={() => setActivePanel(null)}
            aria-hidden="true"
          />
          <aside className="animate-slide-in-right relative z-10 w-[340px] h-full bg-[#141619]/95 backdrop-blur-xl border-l border-white/[0.08] flex flex-col overflow-hidden">
            {panelContent}
          </aside>
        </div>
      )}

      {/* Mobile Slide-Up Bottom Sheet (< 768px) */}
      {activePanel && (
        <div className="md:hidden fixed inset-0 z-50 flex flex-col justify-end">
          <div
            className="absolute inset-0 bg-black/60 backdrop-blur-sm"
            onClick={() => setActivePanel(null)}
            aria-hidden="true"
          />
          <div className="animate-slide-up-sheet fixed inset-x-0 bottom-0 h-[78dvh] rounded-t-2xl bg-[#141619]/95 backdrop-blur-xl border-t border-white/[0.08] flex flex-col overflow-hidden z-10 pb-[env(safe-area-inset-bottom)]">
            <div className="w-full pt-2.5 pb-1 flex justify-center shrink-0">
              <div className="w-9 h-1 rounded-full bg-white/20" />
            </div>
            <div className="flex-1 overflow-hidden">{panelContent}</div>
          </div>
        </div>
      )}
    </div>
  );
}
