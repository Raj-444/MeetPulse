import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import type { RealtimeChannel } from '@supabase/supabase-js';
import {
  ArrowLeft,
  BarChart3,
  Check,
  Copy,
  Info,
  Loader2,
  LogIn,
  Users,
  Video,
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
  insertDemoPollVote,
  insertDemoQuestion,
  listDemoMessages,
  listDemoParticipants,
  listDemoPolls,
  listDemoPollVotes,
  listDemoQuestions,
  subscribeDemoChannel,
  updateDemoParticipant,
  updateDemoParticipantHand,
  updateDemoQuestion,
} from '../lib/demoStore';
import type {
  Message,
  MessageInsert,
  Participant,
  Poll,
  PollVote,
  Question,
  ReactionBroadcastPayload,
  Room,
} from '../types/database';
import { useSyncedViewers } from '../hooks/useSyncedViewers';
import { useWakeLock } from '../hooks/useWakeLock';
import { useViewerStageReceiver } from '../hooks/useStageBroadcast';
import PreJoinLobby from '../components/PreJoinLobby';
import VideoStage from '../components/VideoStage';
import ControlDock, { type ActivePanel } from '../components/ControlDock';
import ChatPanel from '../components/ChatPanel';
import QaPanel from '../components/QaPanel';
import ParticipantsPanel from '../components/ParticipantsPanel';
import PollOverlay from '../components/PollOverlay';
import InstallAppBanner from '../components/InstallAppBanner';
import type { FloatingEmojiItem } from '../components/FloatingReactions';

type MeetingPhase = 'lobby' | 'active' | 'left' | 'ended' | 'removed';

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
    scheduled_at: (raw.scheduled_at as string | null) ?? null,
    ended_at: (raw.ended_at as string | null) ?? null,
    is_locked: Boolean(raw.is_locked ?? false),
    has_access_code: Boolean(raw.has_access_code ?? false),
    chat_enabled: raw.chat_enabled === undefined ? true : Boolean(raw.chat_enabled),
    mic_allowed: Boolean(raw.mic_allowed ?? false),
    spotlight_name: (raw.spotlight_name as string | null) ?? null,
  };
}

function normalizePoll(raw: Record<string, unknown>): Poll {
  const rawOptions = Array.isArray(raw.options) ? raw.options : [];
  return {
    id: String(raw.id),
    room_id: String(raw.room_id),
    question: String(raw.question ?? ''),
    options: rawOptions.map((o) => String(o)),
    correct_index:
      raw.correct_index === null || raw.correct_index === undefined
        ? null
        : Number(raw.correct_index),
    is_active: Boolean(raw.is_active),
    show_results: Boolean(raw.show_results),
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
  const [questions, setQuestions] = useState<Question[]>([]);
  const [upvotedIds, setUpvotedIds] = useState<Set<string>>(() => {
    try {
      const saved = window.sessionStorage.getItem(`meetpulse_upvotes_${slug}`);
      return saved ? new Set(JSON.parse(saved) as string[]) : new Set();
    } catch {
      return new Set();
    }
  });

  const [polls, setPolls] = useState<Poll[]>([]);
  const [pollVotes, setPollVotes] = useState<PollVote[]>([]);
  const [dismissedPollId, setDismissedPollId] = useState<string | null>(null);

  const [activePanel, setActivePanel] = useState<ActivePanel>(null);
  const [showInfo, setShowInfo] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  const [cameraOn, setCameraOn] = useState(false);
  const [selectedVideoDeviceId, setSelectedVideoDeviceId] = useState('');
  const [micOn, setMicOn] = useState(false);
  const [handRaised, setHandRaised] = useState(false);
  const [bannerDismissed, setBannerDismissed] = useState(false);
  const [reactions, setReactions] = useState<FloatingEmojiItem[]>([]);

  const channelRef = useRef<RealtimeChannel | null>(null);
  const channelSubscribedRef = useRef(false);
  const currentParticipantRef = useRef<Participant | null>(currentParticipant);
  currentParticipantRef.current = currentParticipant;
  const roomRef = useRef<Room | null>(room);
  roomRef.current = room;
  const reactionTimersRef = useRef<Set<number>>(new Set());
  const activePanelRef = useRef<ActivePanel>(activePanel);
  activePanelRef.current = activePanel;

  const clientPresenceKeyRef = useRef<string>(
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `client-${Math.random().toString(36).slice(2)}`
  );

  const {
    remoteStream,
    remoteMode,
    bindReceiverToChannel,
    cleanupReceiver,
  } = useViewerStageReceiver(clientPresenceKeyRef.current);

  // Activate Screen Wake Lock while actively inside the conference room
  useWakeLock(phase === 'active');

  useEffect(() => {
    const timers = reactionTimersRef.current;
    return () => {
      timers.forEach((timerId) => window.clearTimeout(timerId));
      timers.clear();
    };
  }, []);

  // Record attendance leave timestamp on tab close / unload
  const markParticipantLeft = useCallback(() => {
    const participant = currentParticipantRef.current;
    const activeRoom = roomRef.current;
    if (!participant || !activeRoom) return;

    if (isSupabaseConfigured && !participant.id.startsWith('local-')) {
      void supabase.rpc('leave_participant', {
        p_participant_id: participant.id,
        p_room_id: activeRoom.id,
      });
    } else {
      updateDemoParticipant(activeRoom.slug, participant.id, {
        left_at: new Date().toISOString(),
        hand_raised: false,
        is_muted: true,
      });
    }
  }, []);

  useEffect(() => {
    const onPageHide = () => {
      markParticipantLeft();
    };
    window.addEventListener('pagehide', onPageHide);
    return () => {
      window.removeEventListener('pagehide', onPageHide);
      markParticipantLeft();
    };
  }, [markParticipantLeft]);

  const { syncedCount } = useSyncedViewers({
    roomId: room?.id ?? slug,
    baseOffset: room?.base_offset ?? 0,
    realPresenceCount,
  });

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

  // Load room, messages, participants, polls, votes, and Q&A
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
        setActiveAttendees(
          listDemoParticipants(demoRoom.id).filter((p) => !p.is_removed && !p.left_at)
        );
        setPolls(listDemoPolls(demoRoom.id));
        setPollVotes(listDemoPollVotes(demoRoom.id));
        setQuestions(listDemoQuestions(demoRoom.id));
        setLoadingRoom(false);
        return;
      }

      const { data: roomData, error: fetchError } = await supabase
        .from('rooms_public')
        .select('*')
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

      const typedRoom = toPublicRoom(roomData as Record<string, unknown>);
      setRoom(typedRoom);

      const [messagesRes, participantsRes, pollsRes, votesRes, questionsRes] = await Promise.all([
        supabase
          .from('messages')
          .select('id, room_id, sender_name, sender_role, content, created_at')
          .eq('room_id', typedRoom.id)
          .order('created_at', { ascending: true })
          .limit(150),
        supabase
          .from('participants')
          .select('id, room_id, display_name, role, is_muted, hand_raised, joined_at, left_at, is_removed')
          .eq('room_id', typedRoom.id)
          .eq('is_removed', false)
          .is('left_at', null)
          .order('joined_at', { ascending: false })
          .limit(100),
        supabase
          .from('polls')
          .select('*')
          .eq('room_id', typedRoom.id)
          .order('created_at', { ascending: false })
          .limit(5),
        supabase
          .from('poll_votes')
          .select('*')
          .eq('room_id', typedRoom.id)
          .limit(500),
        supabase
          .from('questions')
          .select('*')
          .eq('room_id', typedRoom.id)
          .order('upvotes', { ascending: false })
          .limit(100),
      ]);

      if (cancelled) return;

      if (!messagesRes.error && messagesRes.data) {
        setMessages(messagesRes.data as Message[]);
      }
      if (!participantsRes.error && participantsRes.data) {
        setActiveAttendees(participantsRes.data as Participant[]);
      }
      if (!pollsRes.error && pollsRes.data) {
        setPolls((pollsRes.data as Record<string, unknown>[]).map(normalizePoll));
      }
      if (!votesRes.error && votesRes.data) {
        setPollVotes(votesRes.data as PollVote[]);
      }
      if (!questionsRes.error && questionsRes.data) {
        setQuestions(questionsRes.data as Question[]);
      }

      setLoadingRoom(false);
    };

    void loadRoom();

    return () => {
      cancelled = true;
    };
  }, [slug]);

  const isDisconnectedPhase = phase === 'left' || phase === 'ended' || phase === 'removed';

  // Single multiplexed Supabase Realtime channel
  useEffect(() => {
    if (!room || isDisconnectedPhase) return;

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
            if (event.room.ended_at) {
              setCameraOn(false);
              setMicOn(false);
              setPhase('ended');
            }
            if (event.room.mic_allowed === false) {
              setMicOn(false);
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
          const updated = event.participant;
          if (currentParticipantRef.current?.id === updated.id) {
            if (updated.is_removed) {
              setCameraOn(false);
              setMicOn(false);
              setPhase('removed');
              return;
            }
            setHandRaised(updated.hand_raised);
            setMicOn(!updated.is_muted);
            setCurrentParticipant(updated);
          }
          setActiveAttendees((prev) => {
            if (updated.is_removed || updated.left_at) {
              return prev.filter((p) => p.id !== updated.id);
            }
            return prev.map((p) => (p.id === updated.id ? updated : p));
          });
        } else if (event.type === 'poll_updated') {
          setPolls((prev) => {
            const exists = prev.some((p) => p.id === event.poll.id);
            if (!exists) {
              setDismissedPollId(null);
              return [event.poll, ...prev.map((p) => ({ ...p, is_active: false }))];
            }
            return prev.map((p) => (p.id === event.poll.id ? event.poll : p));
          });
        } else if (event.type === 'poll_vote_inserted') {
          setPollVotes((prev) => {
            if (prev.some((v) => v.id === event.vote.id)) return prev;
            return [...prev, event.vote];
          });
        } else if (event.type === 'question_updated') {
          setQuestions((prev) => {
            const exists = prev.some((q) => q.id === event.question.id);
            if (!exists) return [...prev, event.question];
            return prev.map((q) => (q.id === event.question.id ? event.question : q));
          });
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
        { event: 'UPDATE', schema: 'public', table: 'rooms', filter: `id=eq.${room.id}` },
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
          if (updated.ended_at) {
            setCameraOn(false);
            setMicOn(false);
            setPhase((prev) => (prev === 'active' ? 'ended' : prev));
          }
          if (!updated.mic_allowed) {
            setMicOn(false);
          }
        }
      )
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'messages', filter: `room_id=eq.${room.id}` },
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
            left_at: (raw.left_at as string | null) ?? null,
            is_removed: Boolean(raw.is_removed ?? false),
          };
          if (incoming.is_removed || incoming.left_at) return;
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
            left_at: (raw.left_at as string | null) ?? null,
            is_removed: Boolean(raw.is_removed ?? false),
          };

          if (currentParticipantRef.current?.id === updated.id) {
            if (updated.is_removed) {
              setCameraOn(false);
              setMicOn(false);
              setPhase('removed');
              return;
            }
            setHandRaised(updated.hand_raised);
            setMicOn(!updated.is_muted);
            setCurrentParticipant(updated);
          }

          setActiveAttendees((prev) => {
            if (updated.is_removed || updated.left_at) {
              return prev.filter((p) => p.id !== updated.id);
            }
            const exists = prev.some((p) => p.id === updated.id);
            if (!exists) return [updated, ...prev];
            return prev.map((p) => (p.id === updated.id ? updated : p));
          });
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'polls', filter: `room_id=eq.${room.id}` },
        (payload) => {
          if (payload.eventType === 'INSERT') {
            const created = normalizePoll(payload.new as Record<string, unknown>);
            setDismissedPollId(null);
            setPolls((prev) => [
              created,
              ...prev.filter((p) => p.id !== created.id).map((p) => ({ ...p, is_active: false })),
            ]);
          } else if (payload.eventType === 'UPDATE') {
            const updated = normalizePoll(payload.new as Record<string, unknown>);
            setPolls((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
          }
        }
      )
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'poll_votes', filter: `room_id=eq.${room.id}` },
        (payload) => {
          const incoming = payload.new as PollVote;
          setPollVotes((prev) => {
            if (prev.some((v) => v.id === incoming.id)) return prev;
            return [...prev, incoming];
          });
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'questions', filter: `room_id=eq.${room.id}` },
        (payload) => {
          if (payload.eventType === 'INSERT') {
            const created = payload.new as Question;
            setQuestions((prev) => {
              if (prev.some((q) => q.id === created.id)) return prev;
              return [...prev, created];
            });
          } else if (payload.eventType === 'UPDATE') {
            const updated = payload.new as Question;
            setQuestions((prev) => prev.map((q) => (q.id === updated.id ? updated : q)));
          }
        }
      )
      .on('broadcast', { event: 'reaction' }, ({ payload }) => {
        const data = payload as ReactionBroadcastPayload;
        if (data?.emoji) {
          spawnFloatingEmojis(data.emoji, data.count ?? 1);
        }
      });

    bindReceiverToChannel(channel);

    channel.subscribe(async (status) => {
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
      cleanupReceiver();
      releaseRoomChannel(channel);
    };
  }, [room?.id, room?.slug, isDisconnectedPhase, spawnFloatingEmojis, bindReceiverToChannel, cleanupReceiver]);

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
    setMicOn(!participant.is_muted);
    setHandRaised(participant.hand_raised);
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

  const handleToggleMic = async () => {
    if (!room?.mic_allowed || !currentParticipant) return;
    const nextMicOn = !micOn;
    setMicOn(nextMicOn);

    setActiveAttendees((prev) =>
      prev.map((p) =>
        p.id === currentParticipant.id ? { ...p, is_muted: !nextMicOn } : p
      )
    );

    if (isSupabaseConfigured && !currentParticipant.id.startsWith('local-')) {
      const { error } = await supabase.rpc('toggle_participant_mic', {
        p_participant_id: currentParticipant.id,
        p_room_id: room.id,
        p_is_muted: !nextMicOn,
      });
      if (error) {
        setMicOn(false);
      }
    } else {
      updateDemoParticipant(room.slug, currentParticipant.id, { is_muted: !nextMicOn });
    }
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
    if (!room || !currentParticipant || room.chat_enabled === false) return;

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

  const handleAskQuestion = async (content: string) => {
    if (!room || !currentParticipant) return;

    if (isSupabaseConfigured) {
      const { data, error } = await supabase
        .from('questions')
        .insert({
          room_id: room.id,
          author_name: currentParticipant.display_name,
          content,
        })
        .select('*')
        .single();

      if (!error && data) {
        const created = data as Question;
        setQuestions((prev) => (prev.some((q) => q.id === created.id) ? prev : [...prev, created]));
      }
    } else {
      const q = insertDemoQuestion(room.slug, room.id, currentParticipant.display_name, content);
      setQuestions((prev) => (prev.some((item) => item.id === q.id) ? prev : [...prev, q]));
    }
  };

  const handleUpvoteQuestion = async (questionId: string) => {
    if (!room || upvotedIds.has(questionId)) return;

    const nextSet = new Set(upvotedIds);
    nextSet.add(questionId);
    setUpvotedIds(nextSet);
    try {
      window.sessionStorage.setItem(
        `meetpulse_upvotes_${slug}`,
        JSON.stringify([...nextSet])
      );
    } catch {
      // ignore storage errors
    }

    setQuestions((prev) =>
      prev.map((q) => (q.id === questionId ? { ...q, upvotes: q.upvotes + 1 } : q))
    );

    if (isSupabaseConfigured) {
      await supabase.rpc('upvote_question', { p_question_id: questionId });
    } else {
      const target = questions.find((q) => q.id === questionId);
      if (target) {
        updateDemoQuestion(room.slug, questionId, { upvotes: target.upvotes + 1 });
      }
    }
  };

  const voterKey = currentParticipant?.id ?? clientPresenceKeyRef.current;

  const activePoll = useMemo(() => {
    return polls.find((p) => p.is_active) ?? polls[0] ?? null;
  }, [polls]);

  const mySelectedPollOption = useMemo(() => {
    if (!activePoll) return null;
    const mine = pollVotes.find(
      (v) => v.poll_id === activePoll.id && v.voter_key === voterKey
    );
    return mine ? mine.option_index : null;
  }, [activePoll, pollVotes, voterKey]);

  const handleVotePoll = async (optionIndex: number) => {
    if (!room || !activePoll || !activePoll.is_active || mySelectedPollOption !== null) return;

    if (isSupabaseConfigured) {
      const { data, error } = await supabase
        .from('poll_votes')
        .insert({
          poll_id: activePoll.id,
          room_id: room.id,
          voter_key: voterKey,
          option_index: optionIndex,
        })
        .select('*')
        .single();

      if (!error && data) {
        const created = data as PollVote;
        setPollVotes((prev) => (prev.some((v) => v.id === created.id) ? prev : [...prev, created]));
      }
    } else {
      const vote = insertDemoPollVote(
        room.slug,
        activePoll.id,
        room.id,
        voterKey,
        optionIndex
      );
      if (vote) {
        setPollVotes((prev) => [...prev, vote]);
      }
    }
  };

  const handleLeave = () => {
    markParticipantLeft();
    setCameraOn(false);
    setMicOn(false);
    setActivePanel(null);
    setPhase('left');
  };

  const handleCopyInvite = async () => {
    if (!room) return;
    const url = `${window.location.origin}/meet/${room.slug}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      // ignore
    }
  };

  const openQaCount = useMemo(
    () => questions.filter((q) => !q.is_answered).length,
    [questions]
  );

  if (loadingRoom) {
    return (
      <div className="h-[100dvh] w-full bg-[#0B0C0E] text-[#F8FAFC] flex flex-col items-center justify-center gap-3">
        <Loader2 className="w-6 h-6 text-[#94A3B8] animate-spin" strokeWidth={1.75} />
        <p className="text-xs text-[#64748B]">Loading room...</p>
      </div>
    );
  }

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

  if (phase === 'ended' || phase === 'removed') {
    return (
      <div className="min-h-[100dvh] w-full bg-[#0B0C0E] text-[#F8FAFC] flex items-center justify-center p-6">
        <div className="max-w-sm w-full rounded-2xl bg-[#141619] border border-white/[0.08] p-7 text-center space-y-5">
          <div className="w-12 h-12 rounded-xl bg-[#1C1F24] border border-white/[0.08] flex items-center justify-center mx-auto">
            <Video className="w-5 h-5 text-[#94A3B8]" strokeWidth={1.75} />
          </div>
          <div className="space-y-1">
            <h1 className="text-lg font-semibold tracking-[-0.02em]">
              {phase === 'removed' ? 'Removed from session' : 'Session ended'}
            </h1>
            <p className="text-xs text-[#94A3B8]">
              {phase === 'removed'
                ? 'The host has removed you from this meeting.'
                : 'The host has ended this session for everyone.'}
            </p>
          </div>
          <Link
            to="/"
            className="min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-[#F8FAFC] text-xs font-medium px-5 py-2.5 transition-all duration-150 ease-out active:scale-[0.98]"
          >
            Return Home
          </Link>
        </div>
      </div>
    );
  }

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

  if (phase === 'lobby') {
    return (
      <div className="min-h-[100dvh] w-full overflow-x-hidden flex flex-col bg-[#0B0C0E]">
        <InstallAppBanner />
        <div className="flex-1">
          <PreJoinLobby
            room={room}
            syncedCount={syncedCount}
            selectedVideoDeviceId={selectedVideoDeviceId}
            onSelectVideoDevice={setSelectedVideoDeviceId}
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
        chatEnabled={room.chat_enabled !== false}
        onSendMessage={handleSendMessage}
        onClose={() => setActivePanel(null)}
      />
    ) : activePanel === 'qa' ? (
      <QaPanel
        questions={questions}
        upvotedIds={upvotedIds}
        onAskQuestion={handleAskQuestion}
        onUpvote={handleUpvoteQuestion}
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

  const showPollCard =
    activePoll &&
    (activePoll.is_active || activePoll.show_results) &&
    dismissedPollId !== activePoll.id;

  return (
    <div className="h-[100dvh] w-full overflow-hidden flex flex-col bg-[#0B0C0E] text-[#F8FAFC] pb-[env(safe-area-inset-bottom)]">
      <InstallAppBanner />

      {/* Top Header (56px) */}
      <header className="relative h-14 shrink-0 px-3 sm:px-5 border-b border-white/[0.08] bg-[#0B0C0E] flex items-center justify-between gap-3 z-30">
        <div className="flex items-center gap-2 min-w-0">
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
          <button
            type="button"
            onClick={() => setShowInfo((prev) => !prev)}
            aria-label="Meeting information"
            title="Meeting information"
            className="w-7 h-7 rounded-lg text-[#64748B] hover:text-[#F8FAFC] hover:bg-[#141619] flex items-center justify-center shrink-0 transition-colors duration-150 ease-out"
          >
            <Info className="w-4 h-4" strokeWidth={1.75} />
          </button>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {activePoll && activePoll.is_active && dismissedPollId === activePoll.id && (
            <button
              type="button"
              onClick={() => setDismissedPollId(null)}
              className="min-h-[34px] flex items-center gap-1.5 rounded-full bg-[#2563EB]/15 hover:bg-[#2563EB]/25 border border-[#2563EB]/35 px-2.5 py-1 text-xs font-medium text-[#60A5FA] transition-colors duration-150 ease-out"
            >
              <BarChart3 className="w-3.5 h-3.5" strokeWidth={1.75} />
              <span className="hidden sm:inline">Live Poll</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => handleTogglePanel('participants')}
            className="min-h-[36px] flex items-center gap-2 rounded-full bg-[#141619] hover:bg-[#1C1F24] border border-white/[0.08] px-3 py-1 transition-colors duration-150 ease-out active:scale-[0.98]"
            aria-label="Show participants"
          >
            <Users className="w-3.5 h-3.5 text-[#94A3B8]" strokeWidth={1.75} />
            <span className="text-xs font-semibold tabular-nums text-[#F8FAFC]">{syncedCount}</span>
          </button>
        </div>

        {/* Meeting Info Popover */}
        {showInfo && (
          <div className="absolute left-3 sm:left-5 top-14 w-72 rounded-2xl bg-[#141619]/95 backdrop-blur-xl border border-white/[0.08] p-4 space-y-3 z-50">
            <div>
              <p className="text-xs font-semibold text-[#F8FAFC] truncate">{room.title}</p>
              <p className="text-[11px] text-[#64748B] mt-0.5">Room code: {room.slug}</p>
            </div>
            <div className="flex items-center gap-2">
              <input
                readOnly
                value={`${window.location.origin}/meet/${room.slug}`}
                className="flex-1 min-w-0 h-8 rounded-lg bg-[#1C1F24] border border-white/[0.08] px-2.5 text-[11px] text-[#94A3B8] truncate"
              />
              <button
                type="button"
                onClick={() => void handleCopyInvite()}
                className="h-8 px-2.5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-[#F8FAFC] text-xs font-medium flex items-center gap-1 shrink-0 transition-colors duration-150 ease-out"
              >
                {copiedLink ? (
                  <Check className="w-3.5 h-3.5" strokeWidth={1.75} />
                ) : (
                  <Copy className="w-3.5 h-3.5" strokeWidth={1.75} />
                )}
                <span>{copiedLink ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
          </div>
        )}
      </header>

      {/* Stage + Desktop Right Sidebar */}
      <div className="flex-1 flex overflow-hidden relative" onClick={() => showInfo && setShowInfo(false)}>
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
          selectedVideoDeviceId={selectedVideoDeviceId}
          spotlightName={room.spotlight_name}
          liveHostStream={remoteStream}
          liveHostMode={remoteMode}
          pollOverlay={
            showPollCard && activePoll ? (
              <PollOverlay
                poll={activePoll}
                votes={pollVotes}
                selectedOption={mySelectedPollOption}
                onVote={(idx) => void handleVotePoll(idx)}
                onDismiss={() => setDismissedPollId(activePoll.id)}
              />
            ) : null
          }
        />

        {activePanel && (
          <aside className="hidden lg:flex w-[340px] shrink-0 border-l border-white/[0.08] bg-[#141619] flex-col overflow-hidden">
            {panelContent}
          </aside>
        )}
      </div>

      {/* Bottom Floating Control Dock */}
      <ControlDock
        micOn={micOn}
        micAllowed={Boolean(room.mic_allowed)}
        onToggleMic={() => void handleToggleMic()}
        cameraOn={cameraOn}
        onToggleCamera={() => setCameraOn((prev) => !prev)}
        handRaised={handRaised}
        onToggleHand={() => void handleToggleHand()}
        onSendReaction={handleSendReaction}
        activePanel={activePanel}
        onTogglePanel={handleTogglePanel}
        unreadChatCount={unreadChatCount}
        openQaCount={openQaCount}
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
