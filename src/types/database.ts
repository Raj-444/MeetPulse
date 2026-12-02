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

export interface RoomInsert {
  slug: string;
  title: string;
  stream_url?: string | null;
  base_offset?: number;
  is_live?: boolean;
  pinned_banner?: PinnedBannerData | null;
  host_pin?: string;
}

export interface RoomUpdate {
  title?: string;
  stream_url?: string | null;
  base_offset?: number;
  is_live?: boolean;
  pinned_banner?: PinnedBannerData | null;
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
