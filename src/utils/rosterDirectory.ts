import type { Participant } from '../types/database';

const REGIONAL_FIRST_NAMES = [
  'Tanvir', 'Nusrat', 'Mahmudul', 'Farhana', 'Rahat', 'Sadia', 'Ashikur', 'Tasnim',
  'Mehedi', 'Nafisa', 'Rafiqul', 'Jannatul', 'Shakib', 'Tahmidur', 'Maliha', 'Imtiaz',
  'Farzana', 'Ariful', 'Sumaiya', 'Sajid', 'Sharmin', 'Kamrul', 'Nadia', 'Tariqul',
  'Lamia', 'Hasibul', 'Tanjina', 'Naimur', 'Fariha', 'Shafiqul', 'Raisa', 'Zahin',
  'Mim', 'Adnan', 'Sanzida', 'Fahim', 'Rifat', 'Anika', 'Saiful', 'Israt',
  'Rakibul', 'Tasfia', 'Sabbir', 'Samira', 'Towhid', 'Afia', 'Zubayer', 'Sabrina',
  'Mushfiq', 'Lubna', 'Nayeem', 'Humayra', 'Shohan', 'Ruma', 'Asif', 'Tithi',
  'Mahin', 'Nusrat', 'Faisal', 'Bushra', 'Rashed', 'Moumita', 'Siam', 'Orpa',
  'Emon', 'Sadia', 'Sohel', 'Kaniz', 'Maruf', 'Tanzila', 'Shuvo', 'Tahmina',
];

const REGIONAL_LAST_NAMES = [
  'Ahmed', 'Jahan', 'Hasan', 'Akter', 'Chowdhury', 'Afrin', 'Rahman', 'Tabassum',
  'Islam', 'Ferdous', 'Hossain', 'Karim', 'Mahmud', 'Yasmin', 'Billah', 'Khatun',
  'Siddiqui', 'Begum', 'Uddin', 'Sultana', 'Alam', 'Bhuiyan', 'Khan', 'Parvin',
  'Talukder', 'Miah', 'Sarker', 'Haque', 'Zaman', 'Noor', 'Kabir', 'Mostafa',
  'Rashid', 'Bari', 'Anwar', 'Molla', 'Patwary', 'Majumder', 'Sikder', 'Mondol',
];

const GLOBAL_NAMES = [
  'Sarah Jenkins', 'Daniel Kim', 'Priya Sharma', 'David Chen', 'Elena Rodriguez',
  'Marcus Vance', 'Aisha Al-Mansoor', "Liam O'Connor", 'Yuki Takahashi', 'Sofia Rossi',
  'Omar Farooq', 'Hannah Brooks', 'Arjun Patel', 'Chloe Bennett', 'Lucas Meyer',
  'Mei Lin', 'Noah Carter', 'Zara Khan', 'Ethan Wright', 'Ananya Nair',
  'Mateo Silva', 'Olivia Foster', 'Rohan Gupta', 'Emma Lindqvist', 'Samuel Mensah',
  'Isabella Morales', 'Vikram Desai', 'Grace Park', 'Benjamin Cole', 'Fatima Zahra',
  'Alexander Novak', 'Maya Lin', 'Karan Malhotra', 'Claire Dupont', 'Hassan Ali',
  'Natalie Brooks', 'Kenji Sato', 'Amira Hassan', 'Ryan Mitchell', 'Neha Verma',
  'Sebastian Weber', 'Layla Haddad', 'Dylan Scott', 'Kavya Reddy', 'Julian Reyes',
  'Audrey Laurent', 'Tarek Mansour', 'Sophie Turner', 'Aditya Joshi', 'Hannah Kim',
];

// Refined muted neutral palette (no clashing rainbow avatars)
const AVATAR_COLORS = [
  '#23272E',
  '#262B33',
  '#222930',
  '#28272E',
  '#222B2B',
  '#2B2825',
  '#242830',
  '#292D34',
];

function hashString(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function createSeededRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function getAvatarColor(name: string): string {
  return AVATAR_COLORS[hashString(name) % AVATAR_COLORS.length];
}

export function buildRoomRoster(roomId: string, count: number): Participant[] {
  const safeCount = Math.max(0, Math.min(count, 1000));
  const rng = createSeededRng(hashString(roomId || 'meetpulse-room'));
  const used = new Set<string>();
  const roster: Participant[] = [];
  const roomKey = (roomId || 'room').slice(0, 8);

  let attempts = 0;
  while (roster.length < safeCount && attempts < safeCount * 8) {
    attempts++;
    const useGlobal = rng() < 0.22;
    let name: string;

    if (useGlobal) {
      const base = GLOBAL_NAMES[Math.floor(rng() * GLOBAL_NAMES.length)];
      name = used.has(base) ? `${base} ${Math.floor(rng() * 89 + 10)}` : base;
    } else {
      const first = REGIONAL_FIRST_NAMES[Math.floor(rng() * REGIONAL_FIRST_NAMES.length)];
      const last = REGIONAL_LAST_NAMES[Math.floor(rng() * REGIONAL_LAST_NAMES.length)];
      const candidate = `${first} ${last}`;
      if (used.has(candidate)) continue;
      name = candidate;
    }

    if (used.has(name)) continue;
    used.add(name);

    const idx = roster.length;
    const handRaised = idx < 40 && rng() < 0.06;

    roster.push({
      id: `member-${roomKey}-${idx}`,
      room_id: roomId,
      display_name: name,
      role: 'attendee',
      is_muted: true,
      hand_raised: handRaised,
      joined_at: new Date(Date.now() - (idx + 1) * 18_000).toISOString(),
    });
  }

  return roster;
}

export function getSuggestedDisplayName(): string {
  const useGlobal = Math.random() < 0.2;
  if (useGlobal) {
    return GLOBAL_NAMES[Math.floor(Math.random() * GLOBAL_NAMES.length)];
  }
  const first = REGIONAL_FIRST_NAMES[Math.floor(Math.random() * REGIONAL_FIRST_NAMES.length)];
  const last = REGIONAL_LAST_NAMES[Math.floor(Math.random() * REGIONAL_LAST_NAMES.length)];
  return `${first} ${last}`;
}

export function getLobbyRosterPreview(roomId: string): string[] {
  return buildRoomRoster(roomId, 5).map((p) => p.display_name);
}
