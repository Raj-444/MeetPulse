import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import type { RealtimeChannel } from '@supabase/supabase-js';
import {
  ArrowLeft,
  BarChart3,
  Camera,
  Check,
  CheckCircle2,
  Circle,
  Dices,
  Download,
  ExternalLink,
  Flame,
  Hand,
  HardDriveDownload,
  Heart,
  HelpCircle,
  KeyRound,
  Loader2,
  Lock,
  Megaphone,
  MessageSquare,
  MessageSquareOff,
  MessageSquarePlus,
  Mic,
  MicOff,
  MonitorOff,
  MonitorUp,
  Pin,
  Plus,
  Power,
  Radio,
  Send,
  Shield,
  Sparkles,
  Square,
  ThumbsUp,
  Trash2,
  Unlock,
  UserMinus,
  Users,
  X,
} from 'lucide-react';
import {
  acquireRoomChannel,
  isSupabaseConfigured,
  releaseRoomChannel,
  supabase,
} from '../lib/supabase';
import {
  broadcastDemoReaction,
  createDemoPoll,
  getDemoRoomBySlug,
  insertDemoMessage,
  listDemoMessages,
  listDemoParticipants,
  listDemoPolls,
  listDemoPollVotes,
  listDemoQuestions,
  subscribeDemoChannel,
  updateDemoParticipant,
  updateDemoPoll,
  updateDemoQuestion,
  updateDemoRoom,
  verifyDemoHostPin,
} from '../lib/demoStore';
import type {
  Message,
  MessageInsert,
  MessageSenderRole,
  Participant,
  PinnedBannerData,
  Poll,
  PollVote,
  Question,
  ReactionBroadcastPayload,
  Room,
} from '../types/database';
import { useSyncedViewers } from '../hooks/useSyncedViewers';
import { useHostStageBroadcaster } from '../hooks/useStageBroadcast';
import { useLocalRecorder } from '../hooks/useLocalRecorder';
import { getSuggestedDisplayName } from '../utils/rosterDirectory';
import { sanitizeHttpsUrl } from '../utils/urlValidation';

type StudioTab = 'controls' | 'participants' | 'engagement';

const STORM_REACTIONS = [
  { emoji: '👏', label: 'Applause', Icon: Sparkles },
  { emoji: '❤️', label: 'Love', Icon: Heart },
  { emoji: '🔥', label: 'Energy', Icon: Flame },
  { emoji: '👍', label: 'Approve', Icon: ThumbsUp },
];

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

function calcDurationMinutes(joinedAt: string, leftAt?: string | null): number {
  const start = new Date(joinedAt).getTime();
  const end = leftAt ? new Date(leftAt).getTime() : Date.now();
  if (Number.isNaN(start) || Number.isNaN(end) || end < start) return 0;
  return Math.max(1, Math.round((end - start) / 60000));
}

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

  const [activeTab, setActiveTab] = useState<StudioTab>('controls');

  // Live metrics & room controls
  const [realPresenceCount, setRealPresenceCount] = useState(1);
  const [offsetDraft, setOffsetDraft] = useState(315);
  const [savingOffset, setSavingOffset] = useState(false);
  const [offsetSaved, setOffsetSaved] = useState(false);
  const [streamDraft, setStreamDraft] = useState('');
  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsNotice, setSettingsNotice] = useState<string | null>(null);

  // Participants & Attendance
  const [allParticipants, setAllParticipants] = useState<Participant[]>([]);

  // Polls / MCQ & Q&A
  const [polls, setPolls] = useState<Poll[]>([]);
  const [pollVotes, setPollVotes] = useState<PollVote[]>([]);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [isQuizMode, setIsQuizMode] = useState(false);
  const [pollQuestion, setPollQuestion] = useState('');
  const [pollOptions, setPollOptions] = useState<string[]>(['', '']);
  const [correctOptionIdx, setCorrectOptionIdx] = useState<number>(0);
  const [creatingPoll, setCreatingPoll] = useState(false);

  // Studio Chat Composer state
  const [senderName, setSenderName] = useState(() => getSuggestedDisplayName());
  const [senderRole, setSenderRole] = useState<MessageSenderRole>('host');
  const [messageText, setMessageText] = useState('');
  const [sendingMsg, setSendingMsg] = useState(false);
  const [recentMessages, setRecentMessages] = useState<Message[]>([]);

  // Reaction Wave state
  const [stormFeedback, setStormFeedback] = useState<string | null>(null);

  // Pinned Banner state
  const [bannerText, setBannerText] = useState('');
  const [bannerCtaLabel, setBannerCtaLabel] = useState('');
  const [bannerCtaUrl, setBannerCtaUrl] = useState('');
  const [savingBanner, setSavingBanner] = useState(false);
  const [bannerStatus, setBannerStatus] = useState<string | null>(null);
  const [bannerError, setBannerError] = useState<string | null>(null);

  const channelRef = useRef<RealtimeChannel | null>(null);
  const hostPreviewRef = useRef<HTMLVideoElement | null>(null);

  const {
    hostPresenceKey,
    isSharing,
    shareMode,
    hostMicOn,
    toggleHostMic,
    shareError,
    viewerCount: webrtcPeerCount,
    localStream: hostLocalStream,
    startSharing,
    stopSharing,
    bindBroadcasterToChannel,
  } = useHostStageBroadcaster();

  const {
    isRecording,
    recordingSeconds,
    savedNotice,
    recordError,
    startRecording,
    stopRecording,
  } = useLocalRecorder(slug);

  // Auto-save recording if screen sharing stops via browser native bar
  useEffect(() => {
    if (!isSharing && isRecording) {
      stopRecording();
    }
  }, [isSharing, isRecording, stopRecording]);

  const formatRecTime = (secs: number): string => {
    const m = String(Math.floor(secs / 60)).padStart(2, '0');
    const s = String(secs % 60).padStart(2, '0');
    return `${m}:${s}`;
  };

  useEffect(() => {
    const el = hostPreviewRef.current;
    if (!el) return;
    if (hostLocalStream) {
      el.srcObject = hostLocalStream;
      void el.play().catch(() => {});
    } else {
      el.srcObject = null;
    }
  }, [hostLocalStream]);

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
        setStreamDraft(demoRoom.stream_url ?? '');
        if (demoRoom.pinned_banner) {
          setBannerText(demoRoom.pinned_banner.text ?? '');
          setBannerCtaLabel(demoRoom.pinned_banner.cta_label ?? '');
          setBannerCtaUrl(demoRoom.pinned_banner.cta_url ?? '');
        }
        setRecentMessages(listDemoMessages(demoRoom.id).slice(-30));
        setAllParticipants(listDemoParticipants(demoRoom.id));
        setPolls(listDemoPolls(demoRoom.id));
        setPollVotes(listDemoPollVotes(demoRoom.id));
        setQuestions(listDemoQuestions(demoRoom.id));
        setLoading(false);
        return;
      }

      const { data, error } = await supabase
        .from('rooms_public')
        .select('*')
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
      setStreamDraft(typed.stream_url ?? '');
      if (typed.pinned_banner) {
        setBannerText(typed.pinned_banner.text ?? '');
        setBannerCtaLabel(typed.pinned_banner.cta_label ?? '');
        setBannerCtaUrl(typed.pinned_banner.cta_url ?? '');
      }

      const [msgRes, partRes, pollRes, voteRes, qaRes] = await Promise.all([
        supabase
          .from('messages')
          .select('id, room_id, sender_name, sender_role, content, created_at')
          .eq('room_id', typed.id)
          .order('created_at', { ascending: false })
          .limit(30),
        supabase
          .from('participants')
          .select('id, room_id, display_name, role, is_muted, hand_raised, joined_at, left_at, is_removed')
          .eq('room_id', typed.id)
          .order('joined_at', { ascending: false })
          .limit(300),
        supabase
          .from('polls')
          .select('*')
          .eq('room_id', typed.id)
          .order('created_at', { ascending: false })
          .limit(10),
        supabase
          .from('poll_votes')
          .select('*')
          .eq('room_id', typed.id)
          .limit(500),
        supabase
          .from('questions')
          .select('*')
          .eq('room_id', typed.id)
          .order('upvotes', { ascending: false })
          .limit(100),
      ]);

      if (!cancelled) {
        if (msgRes.data) setRecentMessages((msgRes.data as Message[]).reverse());
        if (partRes.data) setAllParticipants(partRes.data as Participant[]);
        if (pollRes.data) {
          setPolls((pollRes.data as Record<string, unknown>[]).map(normalizePoll));
        }
        if (voteRes.data) setPollVotes(voteRes.data as PollVote[]);
        if (qaRes.data) setQuestions(qaRes.data as Question[]);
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
            return [...prev.slice(-29), event.message];
          });
        } else if (event.type === 'participant_inserted') {
          setAllParticipants((prev) => {
            if (prev.some((p) => p.id === event.participant.id)) return prev;
            return [event.participant, ...prev];
          });
        } else if (event.type === 'participant_updated') {
          setAllParticipants((prev) =>
            prev.map((p) => (p.id === event.participant.id ? event.participant : p))
          );
        } else if (event.type === 'poll_updated') {
          setPolls((prev) => {
            const exists = prev.some((p) => p.id === event.poll.id);
            if (!exists) return [event.poll, ...prev.map((p) => ({ ...p, is_active: false }))];
            return prev.map((p) => (p.id === event.poll.id ? event.poll : p));
          });
        } else if (event.type === 'poll_vote_inserted') {
          setPollVotes((prev) =>
            prev.some((v) => v.id === event.vote.id) ? prev : [...prev, event.vote]
          );
        } else if (event.type === 'question_updated') {
          setQuestions((prev) => {
            const exists = prev.some((q) => q.id === event.question.id);
            if (!exists) return [...prev, event.question];
            return prev.map((q) => (q.id === event.question.id ? event.question : q));
          });
        }
      });
    }

    const channel = acquireRoomChannel(`room:${room.slug}`, {
      config: {
        presence: { key: hostPresenceKey },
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
        { event: 'UPDATE', schema: 'public', table: 'rooms', filter: `id=eq.${room.id}` },
        (payload) => {
          const updated = payload.new as Room;
          setRoom(updated);
          setOffsetDraft(updated.base_offset);
        }
      )
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'messages', filter: `room_id=eq.${room.id}` },
        (payload) => {
          const incoming = payload.new as Message;
          setRecentMessages((prev) => {
            if (prev.some((m) => m.id === incoming.id)) return prev;
            return [...prev.slice(-29), incoming];
          });
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'participants', filter: `room_id=eq.${room.id}` },
        (payload) => {
          if (payload.eventType === 'INSERT') {
            const incoming = payload.new as Participant;
            setAllParticipants((prev) =>
              prev.some((p) => p.id === incoming.id) ? prev : [incoming, ...prev]
            );
          } else if (payload.eventType === 'UPDATE') {
            const updated = payload.new as Participant;
            setAllParticipants((prev) =>
              prev.map((p) => (p.id === updated.id ? updated : p))
            );
          }
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'polls', filter: `room_id=eq.${room.id}` },
        (payload) => {
          if (payload.eventType === 'INSERT') {
            const created = normalizePoll(payload.new as Record<string, unknown>);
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
          setPollVotes((prev) =>
            prev.some((v) => v.id === incoming.id) ? prev : [...prev, incoming]
          );
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'questions', filter: `room_id=eq.${room.id}` },
        (payload) => {
          if (payload.eventType === 'INSERT') {
            const created = payload.new as Question;
            setQuestions((prev) => (prev.some((q) => q.id === created.id) ? prev : [...prev, created]));
          } else if (payload.eventType === 'UPDATE') {
            const updated = payload.new as Question;
            setQuestions((prev) => prev.map((q) => (q.id === updated.id ? updated : q)));
          }
        }
      );

    bindBroadcasterToChannel(channel);

    channel.subscribe();

    return () => {
      channelRef.current = null;
      stopSharing();
      releaseRoomChannel(channel);
    };
  }, [unlocked, room?.id, room?.slug, hostPresenceKey, bindBroadcasterToChannel, stopSharing]);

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
        setSenderName('Meeting Host');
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
        setSenderName('Meeting Host');
        setUnlocked(true);
      } else {
        setPinError('Incorrect Host PIN.');
      }
    } finally {
      setVerifyingPin(false);
    }
  };

  const flashNotice = (msg: string) => {
    setSettingsNotice(msg);
    window.setTimeout(() => setSettingsNotice(null), 2200);
  };

  const applyRoomSettings = async (params: {
    is_live?: boolean;
    end_session?: boolean;
    restart_session?: boolean;
    is_locked?: boolean;
    chat_enabled?: boolean;
    mic_allowed?: boolean;
    mute_all?: boolean;
    lower_all_hands?: boolean;
    stream_url?: string | null;
    update_stream?: boolean;
    spotlight_name?: string | null;
    update_spotlight?: boolean;
    notice?: string;
  }) => {
    if (!room) return;
    setSavingSettings(true);

    if (!isSupabaseConfigured) {
      const patch: Partial<Room> = {};
      if (params.end_session) {
        patch.is_live = false;
        patch.ended_at = new Date().toISOString();
      } else if (params.restart_session) {
        patch.is_live = true;
        patch.ended_at = null;
      } else if (params.is_live !== undefined) {
        patch.is_live = params.is_live;
      }
      if (params.is_locked !== undefined) patch.is_locked = params.is_locked;
      if (params.chat_enabled !== undefined) patch.chat_enabled = params.chat_enabled;
      if (params.mic_allowed !== undefined) patch.mic_allowed = params.mic_allowed;
      if (params.update_stream) patch.stream_url = params.stream_url ?? null;
      if (params.update_spotlight) patch.spotlight_name = params.spotlight_name ?? null;

      const updated = updateDemoRoom(room.id, patch);
      if (updated) setRoom(updated);
      setSavingSettings(false);
      if (params.notice) flashNotice(params.notice);
      return;
    }

    const { data, error } = await supabase.rpc('host_update_room_settings', {
      p_room_id: room.id,
      p_pin: verifiedPinRef.current,
      p_is_live: params.is_live ?? null,
      p_end_session: params.end_session ?? false,
      p_restart_session: params.restart_session ?? false,
      p_is_locked: params.is_locked ?? null,
      p_chat_enabled: params.chat_enabled ?? null,
      p_mic_allowed: params.mic_allowed ?? null,
      p_mute_all: params.mute_all ?? false,
      p_lower_all_hands: params.lower_all_hands ?? false,
      p_stream_url: params.stream_url ?? null,
      p_update_stream: params.update_stream ?? false,
      p_spotlight_name: params.spotlight_name ?? null,
      p_update_spotlight: params.update_spotlight ?? false,
    });

    setSavingSettings(false);
    const updated = Array.isArray(data) ? (data[0] as Room | undefined) : (data as Room | null);
    if (!error && updated) {
      setRoom(updated);
      if (params.mute_all || params.mic_allowed === false) {
        setAllParticipants((prev) => prev.map((p) => ({ ...p, is_muted: true })));
      }
      if (params.lower_all_hands) {
        setAllParticipants((prev) => prev.map((p) => ({ ...p, hand_raised: false })));
      }
      if (params.notice) flashNotice(params.notice);
    }
  };

  const handleSaveStreamUrl = async (e: FormEvent) => {
    e.preventDefault();
    const raw = streamDraft.trim();
    const safe = raw ? sanitizeHttpsUrl(raw) : null;
    if (raw && !safe) {
      flashNotice('Stream URL must start with https://');
      return;
    }
    await applyRoomSettings({
      stream_url: safe,
      update_stream: true,
      notice: safe ? 'Live stream URL updated.' : 'Stream URL cleared.',
    });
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

  const handleManageParticipant = async (
    participantId: string,
    patch: {
      is_muted?: boolean;
      hand_raised?: boolean;
      role?: 'attendee' | 'cohost';
      is_removed?: boolean;
    }
  ) => {
    if (!room) return;

    setAllParticipants((prev) =>
      prev.map((p) =>
        p.id === participantId
          ? {
              ...p,
              ...patch,
              left_at: patch.is_removed ? p.left_at ?? new Date().toISOString() : p.left_at,
            }
          : p
      )
    );

    if (!isSupabaseConfigured) {
      updateDemoParticipant(room.slug, participantId, {
        ...patch,
        left_at: patch.is_removed ? new Date().toISOString() : undefined,
      });
      return;
    }

    await supabase.rpc('host_manage_participant', {
      p_room_id: room.id,
      p_pin: verifiedPinRef.current,
      p_participant_id: participantId,
      p_is_muted: patch.is_muted ?? null,
      p_hand_raised: patch.hand_raised ?? null,
      p_role: patch.role ?? null,
      p_is_removed: patch.is_removed ?? null,
    });
  };

  const handleDownloadAttendanceCsv = () => {
    if (!room) return;
    const header = ['Name', 'Role', 'Status', 'Joined At', 'Left At', 'Duration (Minutes)'];
    const rows = allParticipants.map((p) => {
      const status = p.is_removed ? 'Removed' : p.left_at ? 'Left' : 'In Session';
      const joined = new Date(p.joined_at).toLocaleString();
      const left = p.left_at ? new Date(p.left_at).toLocaleString() : 'Active';
      const mins = calcDurationMinutes(p.joined_at, p.left_at);
      return [p.display_name, p.role, status, joined, left, String(mins)]
        .map((cell) => `"${String(cell).replace(/"/g, '""')}"`)
        .join(',');
    });

    const csv = [header.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `attendance-${room.slug}-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleCreatePoll = async (e: FormEvent) => {
    e.preventDefault();
    if (!room || creatingPoll) return;

    const cleanQ = pollQuestion.trim();
    const cleanOpts = pollOptions.map((o) => o.trim()).filter(Boolean);
    if (cleanQ.length < 2 || cleanOpts.length < 2) return;

    const validCorrect =
      isQuizMode && correctOptionIdx >= 0 && correctOptionIdx < cleanOpts.length
        ? correctOptionIdx
        : null;

    setCreatingPoll(true);
    try {
      if (!isSupabaseConfigured) {
        const created = createDemoPoll(room.slug, room.id, cleanQ, cleanOpts, validCorrect);
        setPolls((prev) => [created, ...prev.map((p) => ({ ...p, is_active: false }))]);
        setPollQuestion('');
        setPollOptions(['', '']);
        return;
      }

      const { data, error } = await supabase.rpc('host_create_poll', {
        p_room_id: room.id,
        p_pin: verifiedPinRef.current,
        p_question: cleanQ,
        p_options: cleanOpts,
        p_correct_index: validCorrect,
      });

      if (!error && data) {
        const created = normalizePoll(data as Record<string, unknown>);
        setPolls((prev) => [
          created,
          ...prev.filter((p) => p.id !== created.id).map((p) => ({ ...p, is_active: false })),
        ]);
        setPollQuestion('');
        setPollOptions(['', '']);
      }
    } finally {
      setCreatingPoll(false);
    }
  };

  const handleUpdatePoll = async (
    pollId: string,
    patch: { is_active?: boolean; show_results?: boolean }
  ) => {
    if (!room) return;

    setPolls((prev) => prev.map((p) => (p.id === pollId ? { ...p, ...patch } : p)));

    if (!isSupabaseConfigured) {
      updateDemoPoll(room.slug, pollId, patch);
      return;
    }

    await supabase.rpc('host_update_poll', {
      p_room_id: room.id,
      p_pin: verifiedPinRef.current,
      p_poll_id: pollId,
      p_is_active: patch.is_active ?? null,
      p_show_results: patch.show_results ?? null,
    });
  };

  const handleMarkQuestionAnswered = async (questionId: string, answered: boolean) => {
    if (!room) return;

    setQuestions((prev) =>
      prev.map((q) => (q.id === questionId ? { ...q, is_answered: answered } : q))
    );

    if (!isSupabaseConfigured) {
      updateDemoQuestion(room.slug, questionId, { is_answered: answered });
      return;
    }

    await supabase.rpc('host_mark_question_answered', {
      p_room_id: room.id,
      p_pin: verifiedPinRef.current,
      p_question_id: questionId,
      p_is_answered: answered,
    });
  };

  const handleSendStudioMessage = async (e: FormEvent) => {
    e.preventDefault();
    if (!room) return;

    const cleanContent = messageText.trim().slice(0, 400);
    const cleanSender = (
      senderRole === 'host' ? senderName.trim() || 'Meeting Host' : senderName.trim()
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
        setRecentMessages((prev) =>
          prev.some((m) => m.id === inserted.id) ? prev : [...prev.slice(-29), inserted]
        );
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
        setRecentMessages((prev) =>
          prev.some((m) => m.id === inserted.id) ? prev : [...prev.slice(-29), inserted]
        );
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

  const liveAttendees = useMemo(
    () =>
      [...allParticipants]
        .filter((p) => !p.is_removed && !p.left_at)
        .sort((a, b) => Number(b.hand_raised) - Number(a.hand_raised)),
    [allParticipants]
  );

  const raisedHandsCount = useMemo(
    () => liveAttendees.filter((p) => p.hand_raised).length,
    [liveAttendees]
  );

  const unansweredQuestionsCount = useMemo(
    () => questions.filter((q) => !q.is_answered).length,
    [questions]
  );

  const sortedQuestions = useMemo(() => {
    return [...questions].sort((a, b) => {
      if (a.is_answered !== b.is_answered) return a.is_answered ? 1 : -1;
      return b.upvotes - a.upvotes;
    });
  }, [questions]);

  const currentPoll = polls[0] ?? null;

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
      <header className="sticky top-0 z-20 border-b border-white/[0.08] bg-[#0B0C0E]/90 backdrop-blur-xl">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-[#141619] border border-white/[0.08] text-[#10B981] flex items-center justify-center shrink-0">
              <Shield className="w-4 h-4" strokeWidth={1.75} />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="text-sm font-semibold tracking-[-0.02em] truncate">{room.title}</h1>
                {room.ended_at ? (
                  <span className="text-[10px] font-medium uppercase px-2 py-0.5 rounded-full bg-white/[0.06] text-[#94A3B8] shrink-0">
                    Ended
                  </span>
                ) : (
                  <span className="text-[10px] font-medium uppercase px-2 py-0.5 rounded-full bg-[#10B981]/15 text-[#10B981] shrink-0">
                    Live
                  </span>
                )}
              </div>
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

        {/* Navigation Tabs */}
        <div className="max-w-4xl mx-auto px-4 sm:px-6 flex items-center gap-1 border-t border-white/[0.06] overflow-x-auto">
          <button
            type="button"
            onClick={() => setActiveTab('controls')}
            className={`px-3.5 py-2.5 text-xs font-medium border-b-2 whitespace-nowrap transition-colors duration-150 ${
              activeTab === 'controls'
                ? 'border-[#2563EB] text-[#F8FAFC]'
                : 'border-transparent text-[#64748B] hover:text-[#94A3B8]'
            }`}
          >
            Controls &amp; Chat
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('participants')}
            className={`px-3.5 py-2.5 text-xs font-medium border-b-2 whitespace-nowrap flex items-center gap-1.5 transition-colors duration-150 ${
              activeTab === 'participants'
                ? 'border-[#2563EB] text-[#F8FAFC]'
                : 'border-transparent text-[#64748B] hover:text-[#94A3B8]'
            }`}
          >
            <span>Participants &amp; Attendance</span>
            <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-[#1C1F24] text-[#94A3B8] tabular-nums">
              {liveAttendees.length}
            </span>
            {raisedHandsCount > 0 && (
              <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-[#2563EB]/20 text-[#60A5FA] tabular-nums">
                {raisedHandsCount} hand{raisedHandsCount > 1 ? 's' : ''}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('engagement')}
            className={`px-3.5 py-2.5 text-xs font-medium border-b-2 whitespace-nowrap flex items-center gap-1.5 transition-colors duration-150 ${
              activeTab === 'engagement'
                ? 'border-[#2563EB] text-[#F8FAFC]'
                : 'border-transparent text-[#64748B] hover:text-[#94A3B8]'
            }`}
          >
            <span>Polls, MCQ &amp; Q&amp;A</span>
            {unansweredQuestionsCount > 0 && (
              <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-[#10B981]/20 text-[#10B981] tabular-nums">
                {unansweredQuestionsCount}
              </span>
            )}
          </button>
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-4 sm:px-6 py-6 space-y-6">
        {settingsNotice && (
          <div className="rounded-xl bg-[#10B981]/10 border border-[#10B981]/25 px-4 py-2.5 text-xs text-[#10B981]">
            {settingsNotice}
          </div>
        )}

        {/* TAB 1: CONTROLS & CHAT */}
        {activeTab === 'controls' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-6 space-y-6">
              {/* Live Screen Share & Camera Broadcaster */}
              <section className="rounded-2xl bg-[#141619] border border-white/[0.08] p-5 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <MonitorUp className="w-4 h-4 text-[#10B981]" strokeWidth={1.75} />
                    <h2 className="text-sm font-semibold tracking-[-0.02em]">
                      Live Screen &amp; Camera Share
                    </h2>
                  </div>
                  {isSharing && (
                    <span className="inline-flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-[#EF4444]/15 text-[#EF4444] tabular-nums">
                      <span className="w-1.5 h-1.5 rounded-full bg-[#EF4444] animate-pulse" />
                      {shareMode === 'screen' ? 'Sharing Screen' : 'Sharing Camera'} · {webrtcPeerCount} connected
                    </span>
                  )}
                </div>

                {isSharing ? (
                  <div className="space-y-3">
                    <div className="relative aspect-video w-full rounded-xl bg-[#0B0C0E] border border-white/[0.08] overflow-hidden">
                      <video
                        ref={hostPreviewRef}
                        autoPlay
                        playsInline
                        muted
                        className="w-full h-full object-contain bg-black"
                      />
                      {isRecording && (
                        <div className="absolute top-2.5 left-2.5 flex items-center gap-1.5 rounded-full bg-[#0B0C0E]/85 backdrop-blur-md border border-[#EF4444]/40 px-2.5 py-1 text-[11px] font-semibold text-[#F8FAFC] tabular-nums">
                          <span className="w-2 h-2 rounded-full bg-[#EF4444] animate-pulse" />
                          <span>REC {formatRecTime(recordingSeconds)}</span>
                          <span className="text-[#94A3B8] font-normal">· Local</span>
                        </div>
                      )}
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      {/* Host Mic Mute/Unmute */}
                      <button
                        type="button"
                        onClick={toggleHostMic}
                        className={`min-h-[40px] rounded-xl border text-xs font-medium flex items-center justify-center gap-1.5 transition-all duration-150 active:scale-[0.98] ${
                          hostMicOn
                            ? 'bg-[#10B981]/15 border-[#10B981]/35 text-[#10B981]'
                            : 'bg-[#1C1F24] hover:bg-[#23272E] border-white/[0.08] text-[#EF4444]'
                        }`}
                      >
                        {hostMicOn ? (
                          <>
                            <Mic className="w-3.5 h-3.5" strokeWidth={1.75} />
                            <span>Host Mic On</span>
                          </>
                        ) : (
                          <>
                            <MicOff className="w-3.5 h-3.5" strokeWidth={1.75} />
                            <span>Host Mic Muted</span>
                          </>
                        )}
                      </button>

                      {/* Local Device Recording Toggle */}
                      {isRecording ? (
                        <button
                          type="button"
                          onClick={stopRecording}
                          className="min-h-[40px] rounded-xl bg-[#EF4444]/15 hover:bg-[#EF4444]/25 border border-[#EF4444]/40 text-[#EF4444] text-xs font-medium flex items-center justify-center gap-1.5 transition-all duration-150 active:scale-[0.98] tabular-nums"
                        >
                          <Square className="w-3 h-3 fill-current" strokeWidth={1.75} />
                          <span>Save to Device ({formatRecTime(recordingSeconds)})</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => startRecording(hostLocalStream)}
                          className="min-h-[40px] rounded-xl bg-[#1C1F24] hover:bg-[#23272E] border border-white/[0.08] text-[#F8FAFC] text-xs font-medium flex items-center justify-center gap-1.5 transition-all duration-150 active:scale-[0.98]"
                        >
                          <Circle className="w-3 h-3 text-[#EF4444] fill-[#EF4444]" strokeWidth={1.75} />
                          <span>Record to Device</span>
                        </button>
                      )}

                      {/* Switch Screen / Camera */}
                      <button
                        type="button"
                        onClick={() => void startSharing(shareMode === 'screen' ? 'camera' : 'screen')}
                        className="min-h-[40px] rounded-xl bg-[#1C1F24] hover:bg-[#23272E] border border-white/[0.08] text-xs font-medium text-[#F8FAFC] flex items-center justify-center gap-1.5 transition-all duration-150 active:scale-[0.98]"
                      >
                        {shareMode === 'screen' ? (
                          <>
                            <Camera className="w-3.5 h-3.5 text-[#94A3B8]" strokeWidth={1.75} />
                            <span>Switch to Camera</span>
                          </>
                        ) : (
                          <>
                            <MonitorUp className="w-3.5 h-3.5 text-[#94A3B8]" strokeWidth={1.75} />
                            <span>Switch to Screen</span>
                          </>
                        )}
                      </button>

                      {/* Stop Sharing */}
                      <button
                        type="button"
                        onClick={() => {
                          if (isRecording) stopRecording();
                          stopSharing();
                        }}
                        className="min-h-[40px] rounded-xl bg-[#EF4444] hover:bg-[#DC2626] text-[#F8FAFC] text-xs font-medium flex items-center justify-center gap-1.5 transition-all duration-150 active:scale-[0.98]"
                      >
                        <MonitorOff className="w-3.5 h-3.5" strokeWidth={1.75} />
                        <span>Stop Sharing</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <p className="text-xs text-[#94A3B8] leading-relaxed">
                      Stream your screen, slides, or camera peer-to-peer with zero cloud storage. Recordings download directly to your own device.
                    </p>
                    <div className="grid grid-cols-2 gap-2.5">
                      <button
                        type="button"
                        onClick={() => void startSharing('screen')}
                        className="min-h-[44px] rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-[#F8FAFC] text-xs font-medium flex items-center justify-center gap-2 transition-all duration-150 active:scale-[0.98]"
                      >
                        <MonitorUp className="w-4 h-4" strokeWidth={1.75} />
                        <span>Share Screen</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void startSharing('camera')}
                        className="min-h-[44px] rounded-xl bg-[#1C1F24] hover:bg-[#23272E] border border-white/[0.08] text-[#F8FAFC] text-xs font-medium flex items-center justify-center gap-2 transition-all duration-150 active:scale-[0.98]"
                      >
                        <Camera className="w-4 h-4 text-[#10B981]" strokeWidth={1.75} />
                        <span>Share Camera</span>
                      </button>
                    </div>
                  </div>
                )}

                <div className="flex items-center gap-1.5 text-[11px] text-[#64748B]">
                  <HardDriveDownload className="w-3.5 h-3.5 text-[#10B981] shrink-0" strokeWidth={1.75} />
                  <span>100% peer-to-peer &amp; local device storage — zero video saved to cloud or DB.</span>
                </div>

                {savedNotice && (
                  <p className="text-xs text-[#10B981] bg-[#10B981]/10 border border-[#10B981]/25 rounded-xl px-3 py-2">
                    {savedNotice}
                  </p>
                )}

                {(shareError || recordError) && (
                  <p className="text-xs text-[#EF4444] bg-[#EF4444]/10 border border-[#EF4444]/20 rounded-xl px-3 py-2">
                    {shareError ?? recordError}
                  </p>
                )}
              </section>

              {/* Session Lifecycle & Security */}
              <section className="rounded-2xl bg-[#141619] border border-white/[0.08] p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Shield className="w-4 h-4 text-[#94A3B8]" strokeWidth={1.75} />
                    <h2 className="text-sm font-semibold tracking-[-0.02em]">
                      Session &amp; Security Controls
                    </h2>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  {/* Lock / Unlock Room */}
                  <button
                    type="button"
                    disabled={savingSettings}
                    onClick={() =>
                      void applyRoomSettings({
                        is_locked: !room.is_locked,
                        notice: !room.is_locked ? 'Room locked for new joins.' : 'Room unlocked.',
                      })
                    }
                    className={`min-h-[42px] rounded-xl border px-3 text-xs font-medium flex items-center justify-center gap-1.5 transition-all duration-150 active:scale-[0.98] ${
                      room.is_locked
                        ? 'bg-[#EF4444]/15 border-[#EF4444]/35 text-[#EF4444]'
                        : 'bg-[#1C1F24] hover:bg-[#23272E] border-white/[0.08] text-[#F8FAFC]'
                    }`}
                  >
                    {room.is_locked ? (
                      <>
                        <Lock className="w-3.5 h-3.5" strokeWidth={1.75} />
                        <span>Locked</span>
                      </>
                    ) : (
                      <>
                        <Unlock className="w-3.5 h-3.5 text-[#94A3B8]" strokeWidth={1.75} />
                        <span>Lock Room</span>
                      </>
                    )}
                  </button>

                  {/* Enable / Disable Chat */}
                  <button
                    type="button"
                    disabled={savingSettings}
                    onClick={() =>
                      void applyRoomSettings({
                        chat_enabled: room.chat_enabled === false,
                        notice:
                          room.chat_enabled === false
                            ? 'Student chat enabled.'
                            : 'Student chat disabled.',
                      })
                    }
                    className={`min-h-[42px] rounded-xl border px-3 text-xs font-medium flex items-center justify-center gap-1.5 transition-all duration-150 active:scale-[0.98] ${
                      room.chat_enabled === false
                        ? 'bg-[#EF4444]/15 border-[#EF4444]/35 text-[#EF4444]'
                        : 'bg-[#1C1F24] hover:bg-[#23272E] border-white/[0.08] text-[#F8FAFC]'
                    }`}
                  >
                    {room.chat_enabled === false ? (
                      <>
                        <MessageSquareOff className="w-3.5 h-3.5" strokeWidth={1.75} />
                        <span>Chat Disabled</span>
                      </>
                    ) : (
                      <>
                        <MessageSquare className="w-3.5 h-3.5 text-[#10B981]" strokeWidth={1.75} />
                        <span>Chat Enabled</span>
                      </>
                    )}
                  </button>

                  {/* Allow / Lock Student Microphones */}
                  <button
                    type="button"
                    disabled={savingSettings}
                    onClick={() =>
                      void applyRoomSettings({
                        mic_allowed: !room.mic_allowed,
                        notice: !room.mic_allowed
                          ? 'Students allowed to unmute.'
                          : 'All student microphones locked.',
                      })
                    }
                    className={`min-h-[42px] rounded-xl border px-3 text-xs font-medium flex items-center justify-center gap-1.5 transition-all duration-150 active:scale-[0.98] ${
                      room.mic_allowed
                        ? 'bg-[#10B981]/15 border-[#10B981]/35 text-[#10B981]'
                        : 'bg-[#1C1F24] hover:bg-[#23272E] border-white/[0.08] text-[#F8FAFC]'
                    }`}
                  >
                    {room.mic_allowed ? (
                      <>
                        <Mic className="w-3.5 h-3.5" strokeWidth={1.75} />
                        <span>Mic Allowed</span>
                      </>
                    ) : (
                      <>
                        <MicOff className="w-3.5 h-3.5 text-[#94A3B8]" strokeWidth={1.75} />
                        <span>Mic Locked</span>
                      </>
                    )}
                  </button>

                  {/* Start / End Meeting for Everyone */}
                  {room.ended_at ? (
                    <button
                      type="button"
                      disabled={savingSettings}
                      onClick={() =>
                        void applyRoomSettings({
                          restart_session: true,
                          notice: 'Session resumed live.',
                        })
                      }
                      className="min-h-[42px] rounded-xl bg-[#10B981] hover:bg-[#059669] text-[#052E16] text-xs font-semibold flex items-center justify-center gap-1.5 transition-all duration-150 active:scale-[0.98]"
                    >
                      <Power className="w-3.5 h-3.5" strokeWidth={1.75} />
                      <span>Restart Session</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={savingSettings}
                      onClick={() =>
                        void applyRoomSettings({
                          end_session: true,
                          notice: 'Session ended for all participants.',
                        })
                      }
                      className="min-h-[42px] rounded-xl bg-[#EF4444]/15 hover:bg-[#EF4444]/25 border border-[#EF4444]/35 text-[#EF4444] text-xs font-medium flex items-center justify-center gap-1.5 transition-all duration-150 active:scale-[0.98]"
                    >
                      <Power className="w-3.5 h-3.5" strokeWidth={1.75} />
                      <span>End for Everyone</span>
                    </button>
                  )}
                </div>

                {/* Live Stream URL Switcher */}
                <form onSubmit={handleSaveStreamUrl} className="pt-2 border-t border-white/[0.06] space-y-2">
                  <label htmlFor="live-stream-url" className="block text-xs text-[#94A3B8]">
                    Live Stream / Presentation Feed URL
                  </label>
                  <div className="flex items-center gap-2">
                    <div className="relative flex-1">
                      <Radio
                        className="w-3.5 h-3.5 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2"
                        strokeWidth={1.75}
                      />
                      <input
                        id="live-stream-url"
                        type="url"
                        value={streamDraft}
                        onChange={(e) => setStreamDraft(e.target.value)}
                        placeholder="https://youtube.com/live/... or .m3u8"
                        className="w-full h-9 rounded-xl bg-[#1C1F24] border border-white/[0.08] pl-9 pr-3 text-xs text-[#F8FAFC] placeholder:text-[#64748B] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/60"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={savingSettings}
                      className="h-9 px-3.5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-[#F8FAFC] text-xs font-medium shrink-0 transition-colors duration-150"
                    >
                      Save
                    </button>
                  </div>
                </form>
              </section>

              {/* Audience Capacity */}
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
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={savingOffset}
                    onClick={() => void persistBaseOffset(offsetDraft - 5)}
                    className="flex-1 min-h-[38px] rounded-xl bg-[#1C1F24] hover:bg-[#23272E] border border-white/[0.08] text-xs font-medium tabular-nums transition-all duration-150 active:scale-[0.98]"
                  >
                    -5
                  </button>
                  <button
                    type="button"
                    disabled={savingOffset}
                    onClick={() => void persistBaseOffset(offsetDraft + 5)}
                    className="flex-1 min-h-[38px] rounded-xl bg-[#1C1F24] hover:bg-[#23272E] border border-white/[0.08] text-xs font-medium tabular-nums transition-all duration-150 active:scale-[0.98]"
                  >
                    +5
                  </button>
                  <button
                    type="button"
                    disabled={savingOffset}
                    onClick={() => void persistBaseOffset(offsetDraft + 10)}
                    className="flex-1 min-h-[38px] rounded-xl bg-[#2563EB]/15 hover:bg-[#2563EB]/25 border border-[#2563EB]/30 text-[#60A5FA] text-xs font-medium tabular-nums transition-all duration-150 active:scale-[0.98]"
                  >
                    +10
                  </button>
                </div>
              </section>

              {/* Reaction Wave & Pinned Announcement */}
              <section className="rounded-2xl bg-[#141619] border border-white/[0.08] p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-[#94A3B8]" strokeWidth={1.75} />
                    <h2 className="text-sm font-semibold tracking-[-0.02em]">Reaction Wave</h2>
                  </div>
                </div>

                <div className="grid grid-cols-4 gap-2">
                  {STORM_REACTIONS.map(({ emoji, label, Icon }) => (
                    <button
                      key={label}
                      type="button"
                      onClick={() => void triggerReactionStorm(emoji, label)}
                      className="min-h-[52px] rounded-xl bg-[#1C1F24] hover:bg-[#23272E] border border-white/[0.08] py-2 flex flex-col items-center justify-center gap-1 transition-all duration-150 active:scale-[0.98]"
                    >
                      <Icon className="w-4 h-4 text-[#F8FAFC]" strokeWidth={1.75} />
                      <span className="text-[10px] text-[#94A3B8]">{label}</span>
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() => void triggerMixedStorm()}
                  className="w-full min-h-[38px] rounded-xl bg-[#1C1F24] hover:bg-[#23272E] border border-white/[0.08] text-[#F8FAFC] text-xs font-medium transition-all duration-150 active:scale-[0.98]"
                >
                  Send Mixed Wave
                </button>

                {stormFeedback && (
                  <p className="text-xs text-[#10B981] text-center">{stormFeedback}</p>
                )}
              </section>

              {/* Pinned Announcement */}
              <section className="rounded-2xl bg-[#141619] border border-white/[0.08] p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Megaphone className="w-4 h-4 text-[#10B981]" strokeWidth={1.75} />
                    <h2 className="text-sm font-semibold tracking-[-0.02em]">Pinned Announcement</h2>
                  </div>
                  {room.pinned_banner && (
                    <span className="text-[10px] font-medium uppercase px-2 py-0.5 rounded-full bg-[#10B981]/15 text-[#10B981]">
                      Live
                    </span>
                  )}
                </div>

                <form onSubmit={handlePublishBanner} className="space-y-3">
                  <textarea
                    rows={2}
                    required
                    maxLength={280}
                    value={bannerText}
                    onChange={(e) => setBannerText(e.target.value)}
                    placeholder="Share a class announcement, resource link, or notice..."
                    className="w-full rounded-xl bg-[#1C1F24] border border-white/[0.08] px-3 py-2 text-xs text-[#F8FAFC] placeholder:text-[#64748B] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/60 resize-none"
                  />

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <input
                      type="text"
                      maxLength={40}
                      value={bannerCtaLabel}
                      onChange={(e) => setBannerCtaLabel(e.target.value)}
                      placeholder="Button label (optional)"
                      className="w-full h-9 rounded-xl bg-[#1C1F24] border border-white/[0.08] px-3 text-xs text-[#F8FAFC] placeholder:text-[#64748B] focus:outline-none"
                    />
                    <input
                      type="url"
                      value={bannerCtaUrl}
                      onChange={(e) => setBannerCtaUrl(e.target.value)}
                      placeholder="https://..."
                      className="w-full h-9 rounded-xl bg-[#1C1F24] border border-white/[0.08] px-3 text-xs text-[#F8FAFC] placeholder:text-[#64748B] focus:outline-none"
                    />
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="submit"
                      disabled={savingBanner || !bannerText.trim()}
                      className="flex-1 min-h-[38px] rounded-xl bg-[#10B981] hover:bg-[#059669] disabled:opacity-40 text-[#052E16] font-semibold text-xs transition-all duration-150 active:scale-[0.98]"
                    >
                      {room.pinned_banner ? 'Update Banner' : 'Publish Banner'}
                    </button>
                    {room.pinned_banner && (
                      <button
                        type="button"
                        disabled={savingBanner}
                        onClick={() => void handleClearBanner()}
                        className="min-h-[38px] rounded-xl bg-[#EF4444]/10 hover:bg-[#EF4444]/20 border border-[#EF4444]/25 text-[#EF4444] px-3 text-xs font-medium flex items-center gap-1.5"
                      >
                        <Trash2 className="w-3.5 h-3.5" strokeWidth={1.75} />
                        <span>Clear</span>
                      </button>
                    )}
                  </div>

                  {bannerError && <p className="text-xs text-[#EF4444]">{bannerError}</p>}
                  {bannerStatus && <p className="text-xs text-[#10B981]">{bannerStatus}</p>}
                </form>
              </section>
            </div>

            {/* Right Column: Live Chat Composer & Feed */}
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
                        setSenderRole('host');
                        setSenderName('Meeting Host');
                      }}
                      className={`min-h-[38px] rounded-xl text-xs font-medium border transition-colors duration-150 ${
                        senderRole === 'host'
                          ? 'bg-[#10B981]/15 border-[#10B981]/40 text-[#10B981]'
                          : 'bg-[#1C1F24] border-white/[0.08] text-[#94A3B8]'
                      }`}
                    >
                      Host
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSenderRole('attendee');
                        if (senderName === 'Host' || senderName === 'Meeting Host') {
                          setSenderName(getSuggestedDisplayName());
                        }
                      }}
                      className={`min-h-[38px] rounded-xl text-xs font-medium border transition-colors duration-150 ${
                        senderRole === 'attendee'
                          ? 'bg-[#2563EB]/15 border-[#2563EB]/40 text-[#60A5FA]'
                          : 'bg-[#1C1F24] border-white/[0.08] text-[#94A3B8]'
                      }`}
                    >
                      Attendee
                    </button>
                  </div>

                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      required
                      maxLength={60}
                      value={senderName}
                      onChange={(e) => setSenderName(e.target.value)}
                      placeholder="Sender name"
                      className="flex-1 min-w-0 min-h-[40px] rounded-xl bg-[#1C1F24] border border-white/[0.08] px-3 text-xs text-[#F8FAFC] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        setSenderRole('attendee');
                        setSenderName(getSuggestedDisplayName());
                      }}
                      className="min-h-[40px] rounded-xl bg-[#1C1F24] hover:bg-[#23272E] border border-white/[0.08] px-3 text-xs font-medium flex items-center gap-1.5 shrink-0"
                    >
                      <Dices className="w-3.5 h-3.5 text-[#94A3B8]" strokeWidth={1.75} />
                      <span>Random</span>
                    </button>
                  </div>

                  <textarea
                    rows={3}
                    required
                    maxLength={400}
                    value={messageText}
                    onChange={(e) => setMessageText(e.target.value)}
                    placeholder="Write a message to the live chat..."
                    className="w-full rounded-xl bg-[#1C1F24] border border-white/[0.08] px-3 py-2 text-xs text-[#F8FAFC] placeholder:text-[#64748B] focus:outline-none resize-none"
                  />

                  <button
                    type="submit"
                    disabled={sendingMsg || !messageText.trim()}
                    className="w-full min-h-[40px] rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-40 text-[#F8FAFC] font-medium text-xs flex items-center justify-center gap-1.5 transition-all duration-150 active:scale-[0.98]"
                  >
                    <Send className="w-3.5 h-3.5" strokeWidth={1.75} />
                    <span>{sendingMsg ? 'Sending...' : 'Send to Chat'}</span>
                  </button>
                </form>
              </section>

              <section className="rounded-2xl bg-[#141619] border border-white/[0.08] p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold tracking-[-0.02em]">Live Chat Feed</h3>
                  <span className="text-[11px] text-[#64748B] tabular-nums">
                    {recentMessages.length} recent
                  </span>
                </div>

                <div className="max-h-96 overflow-y-auto space-y-2 pr-1">
                  {recentMessages.length === 0 ? (
                    <p className="text-xs text-[#64748B] text-center py-8">No messages yet.</p>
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
                              <span className="text-[10px] font-medium uppercase px-1.5 py-0.5 rounded bg-[#10B981]/15 text-[#10B981] shrink-0">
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
          </div>
        )}

        {/* TAB 2: PARTICIPANTS & ATTENDANCE */}
        {activeTab === 'participants' && (
          <div className="space-y-6">
            {/* Summary & Quick Actions */}
            <div className="rounded-2xl bg-[#141619] border border-white/[0.08] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-center gap-6">
                <div>
                  <p className="text-[11px] text-[#64748B]">Active Joined</p>
                  <p className="text-xl font-semibold tabular-nums text-[#F8FAFC]">
                    {liveAttendees.length}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-[#64748B]">Total Attendance</p>
                  <p className="text-xl font-semibold tabular-nums text-[#F8FAFC]">
                    {allParticipants.length}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-[#64748B]">Raised Hands</p>
                  <p className="text-xl font-semibold tabular-nums text-[#60A5FA]">
                    {raisedHandsCount}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    void applyRoomSettings({
                      mute_all: true,
                      notice: 'Muted all participants.',
                    })
                  }
                  className="h-9 px-3 rounded-xl bg-[#1C1F24] hover:bg-[#23272E] border border-white/[0.08] text-xs font-medium flex items-center gap-1.5"
                >
                  <MicOff className="w-3.5 h-3.5 text-[#94A3B8]" strokeWidth={1.75} />
                  <span>Mute All</span>
                </button>

                {raisedHandsCount > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      void applyRoomSettings({
                        lower_all_hands: true,
                        notice: 'Lowered all raised hands.',
                      })
                    }
                    className="h-9 px-3 rounded-xl bg-[#1C1F24] hover:bg-[#23272E] border border-white/[0.08] text-xs font-medium flex items-center gap-1.5"
                  >
                    <Hand className="w-3.5 h-3.5 text-[#60A5FA]" strokeWidth={1.75} />
                    <span>Lower All Hands</span>
                  </button>
                )}

                <button
                  type="button"
                  disabled={allParticipants.length === 0}
                  onClick={handleDownloadAttendanceCsv}
                  className="h-9 px-3.5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-40 text-[#F8FAFC] text-xs font-medium flex items-center gap-1.5 transition-colors duration-150"
                >
                  <Download className="w-3.5 h-3.5" strokeWidth={1.75} />
                  <span>Export Attendance CSV</span>
                </button>
              </div>
            </div>

            {/* Active Student Moderation List */}
            <section className="rounded-2xl bg-[#141619] border border-white/[0.08] p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold tracking-[-0.02em]">
                  Participant Management &amp; Attendance Log
                </h2>
                {room.spotlight_name && (
                  <button
                    type="button"
                    onClick={() =>
                      void applyRoomSettings({
                        spotlight_name: null,
                        update_spotlight: true,
                        notice: 'Cleared spotlight.',
                      })
                    }
                    className="text-xs text-[#60A5FA] hover:underline flex items-center gap-1"
                  >
                    <X className="w-3 h-3" strokeWidth={1.75} />
                    <span>Clear spotlight ({room.spotlight_name})</span>
                  </button>
                )}
              </div>

              {allParticipants.length === 0 ? (
                <p className="text-xs text-[#64748B] text-center py-8">
                  No students have joined this session yet.
                </p>
              ) : (
                <div className="space-y-2">
                  {allParticipants.map((p) => {
                    const isOffline = Boolean(p.left_at) || Boolean(p.is_removed);
                    const isSpotlighted = room.spotlight_name === p.display_name;
                    const mins = calcDurationMinutes(p.joined_at, p.left_at);

                    return (
                      <div
                        key={p.id}
                        className={`rounded-xl border p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                          isOffline
                            ? 'bg-[#0B0C0E]/50 border-white/[0.04] opacity-65'
                            : 'bg-[#0B0C0E] border-white/[0.06]'
                        }`}
                      >
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-xs font-medium text-[#F8FAFC] truncate">
                              {p.display_name}
                            </span>
                            {p.role === 'cohost' && (
                              <span className="text-[10px] font-medium uppercase px-1.5 py-0.5 rounded bg-[#2563EB]/15 text-[#60A5FA]">
                                Co-host
                              </span>
                            )}
                            {p.hand_raised && !isOffline && (
                              <span className="inline-flex items-center gap-1 text-[10px] font-medium px-1.5 py-0.5 rounded bg-[#2563EB]/20 text-[#60A5FA]">
                                <Hand className="w-3 h-3" strokeWidth={1.75} />
                                Hand Raised
                              </span>
                            )}
                            {p.is_removed ? (
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#EF4444]/15 text-[#EF4444]">
                                Removed
                              </span>
                            ) : p.left_at ? (
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-white/[0.06] text-[#94A3B8]">
                                Left
                              </span>
                            ) : null}
                          </div>
                          <p className="text-[11px] text-[#64748B] tabular-nums">
                            Joined {new Date(p.joined_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                            {' · '}
                            {mins} min
                          </p>
                        </div>

                        {!isOffline && (
                          <div className="flex items-center gap-1.5 flex-wrap shrink-0">
                            {p.hand_raised && (
                              <button
                                type="button"
                                onClick={() =>
                                  void handleManageParticipant(p.id, { hand_raised: false })
                                }
                                className="h-8 px-2.5 rounded-lg bg-[#1C1F24] hover:bg-[#23272E] border border-white/[0.08] text-[11px] text-[#94A3B8] hover:text-[#F8FAFC]"
                              >
                                Lower Hand
                              </button>
                            )}

                            <button
                              type="button"
                              onClick={() =>
                                void handleManageParticipant(p.id, { is_muted: !p.is_muted })
                              }
                              title={p.is_muted ? 'Unmute' : 'Mute'}
                              className="h-8 px-2.5 rounded-lg bg-[#1C1F24] hover:bg-[#23272E] border border-white/[0.08] text-[11px] flex items-center gap-1"
                            >
                              {p.is_muted ? (
                                <>
                                  <MicOff className="w-3.5 h-3.5 text-[#64748B]" strokeWidth={1.75} />
                                  <span>Muted</span>
                                </>
                              ) : (
                                <>
                                  <Mic className="w-3.5 h-3.5 text-[#10B981]" strokeWidth={1.75} />
                                  <span>Live Mic</span>
                                </>
                              )}
                            </button>

                            <button
                              type="button"
                              onClick={() =>
                                void applyRoomSettings({
                                  spotlight_name: isSpotlighted ? null : p.display_name,
                                  update_spotlight: true,
                                  notice: isSpotlighted
                                    ? 'Removed spotlight.'
                                    : `Spotlighted ${p.display_name}.`,
                                })
                              }
                              className={`h-8 px-2.5 rounded-lg border text-[11px] flex items-center gap-1 ${
                                isSpotlighted
                                  ? 'bg-[#2563EB]/20 border-[#2563EB]/40 text-[#60A5FA]'
                                  : 'bg-[#1C1F24] hover:bg-[#23272E] border-white/[0.08] text-[#94A3B8]'
                              }`}
                            >
                              <Pin className="w-3 h-3" strokeWidth={1.75} />
                              <span>Spotlight</span>
                            </button>

                            <button
                              type="button"
                              onClick={() =>
                                void handleManageParticipant(p.id, {
                                  role: p.role === 'cohost' ? 'attendee' : 'cohost',
                                })
                              }
                              className="h-8 px-2.5 rounded-lg bg-[#1C1F24] hover:bg-[#23272E] border border-white/[0.08] text-[11px] text-[#94A3B8] hover:text-[#F8FAFC]"
                            >
                              {p.role === 'cohost' ? 'Remove Co-host' : 'Make Co-host'}
                            </button>

                            <button
                              type="button"
                              onClick={() =>
                                void handleManageParticipant(p.id, { is_removed: true })
                              }
                              title="Remove from session"
                              className="h-8 px-2.5 rounded-lg bg-[#EF4444]/10 hover:bg-[#EF4444]/20 border border-[#EF4444]/25 text-[#EF4444] text-[11px] flex items-center gap-1"
                            >
                              <UserMinus className="w-3.5 h-3.5" strokeWidth={1.75} />
                              <span>Remove</span>
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        )}

        {/* TAB 3: POLLS, MCQ QUIZ & Q&A */}
        {activeTab === 'engagement' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Left: Create Poll / MCQ Quiz + Live Results */}
            <div className="lg:col-span-6 space-y-6">
              <section className="rounded-2xl bg-[#141619] border border-white/[0.08] p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <BarChart3 className="w-4 h-4 text-[#60A5FA]" strokeWidth={1.75} />
                    <h2 className="text-sm font-semibold tracking-[-0.02em]">
                      Launch Poll or MCQ Quiz
                    </h2>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setIsQuizMode(false)}
                    className={`min-h-[36px] rounded-xl text-xs font-medium border ${
                      !isQuizMode
                        ? 'bg-[#2563EB]/15 border-[#2563EB]/40 text-[#60A5FA]'
                        : 'bg-[#1C1F24] border-white/[0.08] text-[#94A3B8]'
                    }`}
                  >
                    Live Poll
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsQuizMode(true)}
                    className={`min-h-[36px] rounded-xl text-xs font-medium border ${
                      isQuizMode
                        ? 'bg-[#10B981]/15 border-[#10B981]/40 text-[#10B981]'
                        : 'bg-[#1C1F24] border-white/[0.08] text-[#94A3B8]'
                    }`}
                  >
                    MCQ Quiz (Graded)
                  </button>
                </div>

                <form onSubmit={handleCreatePoll} className="space-y-3">
                  <input
                    type="text"
                    required
                    maxLength={240}
                    value={pollQuestion}
                    onChange={(e) => setPollQuestion(e.target.value)}
                    placeholder={
                      isQuizMode
                        ? 'Enter your MCQ question...'
                        : 'Ask the audience a poll question...'
                    }
                    className="w-full min-h-[40px] rounded-xl bg-[#1C1F24] border border-white/[0.08] px-3 text-xs text-[#F8FAFC] placeholder:text-[#64748B] focus:outline-none"
                  />

                  <div className="space-y-2">
                    {pollOptions.map((opt, idx) => (
                      <div key={idx} className="flex items-center gap-2">
                        {isQuizMode && (
                          <input
                            type="radio"
                            name="correct-mcq"
                            checked={correctOptionIdx === idx}
                            onChange={() => setCorrectOptionIdx(idx)}
                            title="Mark as correct answer"
                            className="accent-[#10B981]"
                          />
                        )}
                        <input
                          type="text"
                          required={idx < 2}
                          maxLength={100}
                          value={opt}
                          onChange={(e) => {
                            const copy = [...pollOptions];
                            copy[idx] = e.target.value;
                            setPollOptions(copy);
                          }}
                          placeholder={`Option ${idx + 1}${
                            isQuizMode && correctOptionIdx === idx ? ' (Correct)' : ''
                          }`}
                          className="flex-1 h-9 rounded-xl bg-[#1C1F24] border border-white/[0.08] px-3 text-xs text-[#F8FAFC] placeholder:text-[#64748B] focus:outline-none"
                        />
                        {pollOptions.length > 2 && (
                          <button
                            type="button"
                            onClick={() => {
                              const next = pollOptions.filter((_, i) => i !== idx);
                              setPollOptions(next);
                              if (correctOptionIdx >= next.length) setCorrectOptionIdx(0);
                            }}
                            className="w-8 h-8 rounded-lg bg-[#1C1F24] text-[#64748B] hover:text-[#EF4444] flex items-center justify-center"
                          >
                            <X className="w-3.5 h-3.5" strokeWidth={1.75} />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>

                  {pollOptions.length < 5 && (
                    <button
                      type="button"
                      onClick={() => setPollOptions([...pollOptions, ''])}
                      className="text-xs text-[#60A5FA] hover:underline inline-flex items-center gap-1"
                    >
                      <Plus className="w-3.5 h-3.5" strokeWidth={1.75} />
                      <span>Add Option</span>
                    </button>
                  )}

                  <button
                    type="submit"
                    disabled={creatingPoll}
                    className="w-full min-h-[40px] rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-40 text-[#F8FAFC] text-xs font-medium transition-all duration-150 active:scale-[0.98]"
                  >
                    {creatingPoll
                      ? 'Launching...'
                      : isQuizMode
                      ? 'Launch Live MCQ Quiz'
                      : 'Launch Live Poll'}
                  </button>
                </form>
              </section>

              {/* Current Poll Monitor */}
              {currentPoll && (
                <section className="rounded-2xl bg-[#141619] border border-white/[0.08] p-5 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#F8FAFC]">
                      {currentPoll.correct_index !== null ? 'Active MCQ Quiz' : 'Active Poll'}
                    </span>
                    <span className="text-[11px] text-[#64748B] tabular-nums">
                      {pollVotes.filter((v) => v.poll_id === currentPoll.id).length} votes
                    </span>
                  </div>

                  <p className="text-xs text-[#E2E8F0]">{currentPoll.question}</p>

                  <div className="space-y-1.5">
                    {currentPoll.options.map((opt, idx) => {
                      const pVotes = pollVotes.filter((v) => v.poll_id === currentPoll.id);
                      const count = pVotes.filter((v) => v.option_index === idx).length;
                      const pct = pVotes.length > 0 ? Math.round((count / pVotes.length) * 100) : 0;
                      const isCorrect = currentPoll.correct_index === idx;
                      return (
                        <div
                          key={idx}
                          className="rounded-xl bg-[#0B0C0E] border border-white/[0.06] px-3 py-2 text-xs flex items-center justify-between gap-2"
                        >
                          <span className="truncate flex items-center gap-1.5">
                            <span>{opt}</span>
                            {isCorrect && (
                              <CheckCircle2 className="w-3.5 h-3.5 text-[#10B981] shrink-0" strokeWidth={1.75} />
                            )}
                          </span>
                          <span className="text-[11px] text-[#94A3B8] tabular-nums shrink-0">
                            {count} ({pct}%)
                          </span>
                        </div>
                      );
                    })}
                  </div>

                  <div className="flex items-center gap-2 pt-1">
                    {!currentPoll.show_results && (
                      <button
                        type="button"
                        onClick={() =>
                          void handleUpdatePoll(currentPoll.id, { show_results: true })
                        }
                        className="flex-1 min-h-[36px] rounded-xl bg-[#10B981]/15 hover:bg-[#10B981]/25 border border-[#10B981]/35 text-[#10B981] text-xs font-medium"
                      >
                        Reveal Answer / Results
                      </button>
                    )}
                    {currentPoll.is_active && (
                      <button
                        type="button"
                        onClick={() =>
                          void handleUpdatePoll(currentPoll.id, {
                            is_active: false,
                            show_results: true,
                          })
                        }
                        className="flex-1 min-h-[36px] rounded-xl bg-[#EF4444]/10 hover:bg-[#EF4444]/20 border border-[#EF4444]/25 text-[#EF4444] text-xs font-medium"
                      >
                        Close Poll
                      </button>
                    )}
                  </div>
                </section>
              )}
            </div>

            {/* Right: Student Q&A Queue */}
            <div className="lg:col-span-6">
              <section className="rounded-2xl bg-[#141619] border border-white/[0.08] p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <HelpCircle className="w-4 h-4 text-[#10B981]" strokeWidth={1.75} />
                    <h2 className="text-sm font-semibold tracking-[-0.02em]">Student Q&amp;A Queue</h2>
                  </div>
                  <span className="text-[11px] text-[#64748B] tabular-nums">
                    {unansweredQuestionsCount} open
                  </span>
                </div>

                {sortedQuestions.length === 0 ? (
                  <p className="text-xs text-[#64748B] text-center py-10">
                    No student questions submitted yet.
                  </p>
                ) : (
                  <div className="space-y-2.5 max-h-[540px] overflow-y-auto pr-1">
                    {sortedQuestions.map((q) => (
                      <div
                        key={q.id}
                        className={`rounded-xl p-3 border text-xs space-y-2 ${
                          q.is_answered
                            ? 'bg-[#10B981]/[0.05] border-[#10B981]/25 opacity-75'
                            : 'bg-[#0B0C0E] border-white/[0.06]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-medium text-[#94A3B8]">{q.author_name}</span>
                          <span className="text-[11px] font-semibold text-[#60A5FA] tabular-nums">
                            {q.upvotes} upvote{q.upvotes === 1 ? '' : 's'}
                          </span>
                        </div>
                        <p className="text-[#F8FAFC] leading-relaxed break-words">{q.content}</p>
                        <div className="flex justify-end">
                          <button
                            type="button"
                            onClick={() =>
                              void handleMarkQuestionAnswered(q.id, !q.is_answered)
                            }
                            className={`h-7 px-2.5 rounded-lg text-[11px] font-medium flex items-center gap-1 border ${
                              q.is_answered
                                ? 'bg-[#1C1F24] border-white/[0.08] text-[#94A3B8]'
                                : 'bg-[#10B981]/15 border-[#10B981]/35 text-[#10B981]'
                            }`}
                          >
                            <CheckCircle2 className="w-3 h-3" strokeWidth={1.75} />
                            <span>{q.is_answered ? 'Reopen' : 'Mark Answered'}</span>
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
