import type {
  Message,
  MessageInsert,
  Participant,
  ParticipantInsert,
  Poll,
  PollVote,
  Question,
  ReactionBroadcastPayload,
  Room,
  RoomInsert,
  RoomUpdate,
} from '../types/database';

const ROOMS_KEY = 'meetpulse_demo_rooms_v1';
const ROOM_PINS_KEY = 'meetpulse_demo_pins_v1';
const ROOM_CODES_KEY = 'meetpulse_demo_codes_v1';
const MESSAGES_KEY = 'meetpulse_demo_messages_v1';
const PARTICIPANTS_KEY = 'meetpulse_demo_participants_v1';
const POLLS_KEY = 'meetpulse_demo_polls_v1';
const POLL_VOTES_KEY = 'meetpulse_demo_poll_votes_v1';
const QUESTIONS_KEY = 'meetpulse_demo_questions_v1';

export type DemoBroadcastEvent =
  | { type: 'room_updated'; room: Room }
  | { type: 'message_inserted'; message: Message }
  | { type: 'participant_inserted'; participant: Participant }
  | { type: 'participant_updated'; participant: Participant }
  | { type: 'poll_updated'; poll: Poll }
  | { type: 'poll_vote_inserted'; vote: PollVote }
  | { type: 'question_updated'; question: Question }
  | { type: 'reaction'; payload: ReactionBroadcastPayload };

const DEFAULT_DEMO_ROOM: Room = {
  id: '00000000-0000-4000-8000-000000000001',
  slug: 'demo',
  title: 'MeetPulse Live Studio Demo',
  stream_url: null,
  base_offset: 315,
  is_live: true,
  pinned_banner: null,
  created_at: '2026-01-01T00:00:00.000Z',
  scheduled_at: null,
  ended_at: null,
  is_locked: false,
  has_access_code: false,
  chat_enabled: true,
  mic_allowed: false,
  spotlight_name: null,
};

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJson<T>(key: string, value: T): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors
  }
}

function emitEvent(slug: string, event: DemoBroadcastEvent): void {
  if (typeof BroadcastChannel === 'undefined') return;
  try {
    const bc = new BroadcastChannel(`meetpulse:demo:${slug}`);
    bc.postMessage(event);
    bc.close();
  } catch {
    // Ignore channel errors
  }
}

export function subscribeDemoChannel(
  slug: string,
  handler: (event: DemoBroadcastEvent) => void
): () => void {
  if (typeof BroadcastChannel === 'undefined') {
    return () => {};
  }
  const bc = new BroadcastChannel(`meetpulse:demo:${slug}`);
  bc.onmessage = (e: MessageEvent<DemoBroadcastEvent>) => {
    handler(e.data);
  };
  return () => {
    bc.close();
  };
}

export function listDemoRooms(): Room[] {
  const existing = readJson<Room[]>(ROOMS_KEY, []);
  if (existing.length === 0) {
    writeJson(ROOMS_KEY, [DEFAULT_DEMO_ROOM]);
    const pins = readJson<Record<string, string>>(ROOM_PINS_KEY, {});
    if (!pins[DEFAULT_DEMO_ROOM.slug]) {
      writeJson(ROOM_PINS_KEY, { ...pins, [DEFAULT_DEMO_ROOM.slug]: '1234' });
    }
    return [DEFAULT_DEMO_ROOM];
  }
  return existing;
}

export function getDemoRoomBySlug(slug: string): Room | null {
  const rooms = listDemoRooms();
  return rooms.find((r) => r.slug === slug) ?? null;
}

export function verifyDemoHostPin(slug: string, pin: string): boolean {
  const pins = readJson<Record<string, string>>(ROOM_PINS_KEY, { demo: '1234' });
  const expected = pins[slug] ?? '1234';
  return pin.trim() === expected;
}

export function verifyDemoAccessCode(slug: string, code: string): boolean {
  const codes = readJson<Record<string, string>>(ROOM_CODES_KEY, {});
  const expected = codes[slug];
  if (!expected) return true;
  return code.trim() === expected;
}

export function createDemoRoom(insert: RoomInsert): { data?: Room; error?: string } {
  const rooms = listDemoRooms();
  if (rooms.some((r) => r.slug === insert.slug)) {
    return { error: `Slug "/meet/${insert.slug}" is already taken.` };
  }

  const cleanCode = insert.access_code?.trim() || null;

  const room: Room = {
    id: crypto.randomUUID(),
    slug: insert.slug,
    title: insert.title,
    stream_url: insert.stream_url ?? null,
    base_offset: insert.base_offset ?? 315,
    is_live: insert.is_live ?? true,
    pinned_banner: insert.pinned_banner ?? null,
    created_at: new Date().toISOString(),
    scheduled_at: insert.scheduled_at ?? null,
    ended_at: null,
    is_locked: false,
    has_access_code: Boolean(cleanCode),
    chat_enabled: true,
    mic_allowed: false,
    spotlight_name: null,
  };

  writeJson(ROOMS_KEY, [room, ...rooms]);
  const pins = readJson<Record<string, string>>(ROOM_PINS_KEY, { demo: '1234' });
  writeJson(ROOM_PINS_KEY, { ...pins, [room.slug]: insert.host_pin ?? '1234' });
  if (cleanCode) {
    const codes = readJson<Record<string, string>>(ROOM_CODES_KEY, {});
    writeJson(ROOM_CODES_KEY, { ...codes, [room.slug]: cleanCode });
  }
  return { data: room };
}

export function updateDemoRoom(roomId: string, patch: RoomUpdate): Room | null {
  const rooms = listDemoRooms();
  let updated: Room | null = null;
  const next = rooms.map((r) => {
    if (r.id !== roomId) return r;
    updated = { ...r, ...patch };
    return updated;
  });
  if (!updated) return null;
  writeJson(ROOMS_KEY, next);
  emitEvent((updated as Room).slug, { type: 'room_updated', room: updated });
  return updated;
}

export function listDemoMessages(roomId: string): Message[] {
  const all = readJson<Message[]>(MESSAGES_KEY, []);
  return all.filter((m) => m.room_id === roomId);
}

export function insertDemoMessage(slug: string, insert: MessageInsert): Message {
  const all = readJson<Message[]>(MESSAGES_KEY, []);
  const msg: Message = {
    id: crypto.randomUUID(),
    room_id: insert.room_id,
    sender_name: insert.sender_name,
    sender_role: insert.sender_role ?? 'attendee',
    content: insert.content,
    created_at: new Date().toISOString(),
  };
  writeJson(MESSAGES_KEY, [...all.slice(-300), msg]);
  emitEvent(slug, { type: 'message_inserted', message: msg });
  return msg;
}

export function listDemoParticipants(roomId: string): Participant[] {
  const all = readJson<Participant[]>(PARTICIPANTS_KEY, []);
  return all.filter((p) => p.room_id === roomId);
}

export function insertDemoParticipant(slug: string, insert: ParticipantInsert): Participant {
  const all = readJson<Participant[]>(PARTICIPANTS_KEY, []);
  const participant: Participant = {
    id: crypto.randomUUID(),
    room_id: insert.room_id,
    display_name: insert.display_name,
    role: insert.role ?? 'attendee',
    is_muted: insert.is_muted ?? true,
    hand_raised: insert.hand_raised ?? false,
    joined_at: new Date().toISOString(),
    left_at: null,
    is_removed: false,
  };
  writeJson(PARTICIPANTS_KEY, [participant, ...all.slice(0, 250)]);
  emitEvent(slug, { type: 'participant_inserted', participant });
  return participant;
}

export function updateDemoParticipant(
  slug: string,
  participantId: string,
  patch: Partial<Participant>
): Participant | null {
  const all = readJson<Participant[]>(PARTICIPANTS_KEY, []);
  let updated: Participant | null = null;
  const next = all.map((p) => {
    if (p.id !== participantId) return p;
    updated = { ...p, ...patch };
    return updated;
  });
  if (!updated) return null;
  writeJson(PARTICIPANTS_KEY, next);
  emitEvent(slug, { type: 'participant_updated', participant: updated });
  return updated;
}

export function updateDemoParticipantHand(
  slug: string,
  participantId: string,
  handRaised: boolean
): Participant | null {
  return updateDemoParticipant(slug, participantId, { hand_raised: handRaised });
}

export function listDemoPolls(roomId: string): Poll[] {
  const all = readJson<Poll[]>(POLLS_KEY, []);
  return all.filter((p) => p.room_id === roomId);
}

export function createDemoPoll(
  slug: string,
  roomId: string,
  question: string,
  options: string[],
  correctIndex: number | null
): Poll {
  const all = readJson<Poll[]>(POLLS_KEY, []).map((p) =>
    p.room_id === roomId ? { ...p, is_active: false } : p
  );
  const poll: Poll = {
    id: crypto.randomUUID(),
    room_id: roomId,
    question,
    options,
    correct_index: correctIndex,
    is_active: true,
    show_results: correctIndex === null,
    created_at: new Date().toISOString(),
  };
  writeJson(POLLS_KEY, [poll, ...all]);
  emitEvent(slug, { type: 'poll_updated', poll });
  return poll;
}

export function updateDemoPoll(
  slug: string,
  pollId: string,
  patch: Partial<Poll>
): Poll | null {
  const all = readJson<Poll[]>(POLLS_KEY, []);
  let updated: Poll | null = null;
  const next = all.map((p) => {
    if (p.id !== pollId) return p;
    updated = { ...p, ...patch };
    return updated;
  });
  if (!updated) return null;
  writeJson(POLLS_KEY, next);
  emitEvent(slug, { type: 'poll_updated', poll: updated });
  return updated;
}

export function listDemoPollVotes(roomId: string): PollVote[] {
  const all = readJson<PollVote[]>(POLL_VOTES_KEY, []);
  return all.filter((v) => v.room_id === roomId);
}

export function insertDemoPollVote(
  slug: string,
  pollId: string,
  roomId: string,
  voterKey: string,
  optionIndex: number
): PollVote | null {
  const all = readJson<PollVote[]>(POLL_VOTES_KEY, []);
  if (all.some((v) => v.poll_id === pollId && v.voter_key === voterKey)) {
    return null;
  }
  const vote: PollVote = {
    id: crypto.randomUUID(),
    poll_id: pollId,
    room_id: roomId,
    voter_key: voterKey,
    option_index: optionIndex,
    created_at: new Date().toISOString(),
  };
  writeJson(POLL_VOTES_KEY, [...all, vote]);
  emitEvent(slug, { type: 'poll_vote_inserted', vote });
  return vote;
}

export function listDemoQuestions(roomId: string): Question[] {
  const all = readJson<Question[]>(QUESTIONS_KEY, []);
  return all.filter((q) => q.room_id === roomId);
}

export function insertDemoQuestion(
  slug: string,
  roomId: string,
  authorName: string,
  content: string
): Question {
  const all = readJson<Question[]>(QUESTIONS_KEY, []);
  const question: Question = {
    id: crypto.randomUUID(),
    room_id: roomId,
    author_name: authorName,
    content,
    upvotes: 0,
    is_answered: false,
    created_at: new Date().toISOString(),
  };
  writeJson(QUESTIONS_KEY, [...all, question]);
  emitEvent(slug, { type: 'question_updated', question });
  return question;
}

export function updateDemoQuestion(
  slug: string,
  questionId: string,
  patch: Partial<Question>
): Question | null {
  const all = readJson<Question[]>(QUESTIONS_KEY, []);
  let updated: Question | null = null;
  const next = all.map((q) => {
    if (q.id !== questionId) return q;
    updated = { ...q, ...patch };
    return updated;
  });
  if (!updated) return null;
  writeJson(QUESTIONS_KEY, next);
  emitEvent(slug, { type: 'question_updated', question: updated });
  return updated;
}

export function broadcastDemoReaction(slug: string, payload: ReactionBroadcastPayload): void {
  emitEvent(slug, { type: 'reaction', payload });
}
