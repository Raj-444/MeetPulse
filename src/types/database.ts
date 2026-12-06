export interface PinnedBannerData {
  text: string;
  cta_label?: string;
  cta_url?: string;
}

export interface Room {
  id: string;
  slug: string;
  title: string;
  stream_url: string | null;
  base_offset: number;
  is_live: boolean;
  pinned_banner: PinnedBannerData | null;
  created_at: string;
  scheduled_at?: string | null;
  ended_at?: string | null;
  is_locked?: boolean;
  has_access_code?: boolean;
  chat_enabled?: boolean;
  mic_allowed?: boolean;
  spotlight_name?: string | null;
}

export type ParticipantRole = 'host' | 'cohost' | 'attendee';

export interface Participant {
  id: string;
  room_id: string;
  display_name: string;
  role: ParticipantRole;
  is_muted: boolean;
  hand_raised: boolean;
  joined_at: string;
  left_at?: string | null;
  is_removed?: boolean;
}

export type MessageSenderRole = 'host' | 'attendee';

export interface Message {
  id: string;
  room_id: string;
  sender_name: string;
  sender_role: MessageSenderRole;
  content: string;
  created_at: string;
}

export interface Poll {
  id: string;
  room_id: string;
  question: string;
  options: string[];
  correct_index: number | null;
  is_active: boolean;
  show_results: boolean;
  created_at: string;
}

export interface PollVote {
  id: string;
  poll_id: string;
  room_id: string;
  voter_key: string;
  option_index: number;
  created_at: string;
}

export interface Question {
  id: string;
  room_id: string;
  author_name: string;
  content: string;
  upvotes: number;
  is_answered: boolean;
  created_at: string;
}

export interface RoomInsert {
  slug: string;
  title: string;
  stream_url?: string | null;
  base_offset?: number;
  is_live?: boolean;
  pinned_banner?: PinnedBannerData | null;
  host_pin?: string;
  scheduled_at?: string | null;
  access_code?: string | null;
}

export interface RoomUpdate {
  title?: string;
  stream_url?: string | null;
  base_offset?: number;
  is_live?: boolean;
  pinned_banner?: PinnedBannerData | null;
  scheduled_at?: string | null;
  ended_at?: string | null;
  is_locked?: boolean;
  chat_enabled?: boolean;
  mic_allowed?: boolean;
  spotlight_name?: string | null;
}

export interface ParticipantInsert {
  room_id: string;
  display_name: string;
  role?: ParticipantRole;
  is_muted?: boolean;
  hand_raised?: boolean;
}

export interface MessageInsert {
  room_id: string;
  sender_name: string;
  sender_role?: MessageSenderRole;
  content: string;
}

export interface ReactionBroadcastPayload {
  emoji: string;
  count?: number;
  sender?: string;
}
