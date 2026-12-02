# Database Schema, ERD & Supabase SQL Migration

## 1. Entity-Relationship Diagram (ERD)

```mermaid
erDiagram
    ROOMS ||--o{ PARTICIPANTS : "has many"
    ROOMS ||--o{ MESSAGES : "has many"

    ROOMS {
        uuid id PK
        text slug UK
        text title
        text stream_url
        int4 base_offset
        boolean is_live
        jsonb pinned_banner
        text host_pin
        timestamptz created_at
    }

    PARTICIPANTS {
        uuid id PK
        uuid room_id FK
        text display_name
        text role
        boolean is_virtual
        boolean is_muted
        boolean hand_raised
        timestamptz joined_at
    }

    MESSAGES {
        uuid id PK
        uuid room_id FK
        text sender_name
        text sender_role
        text content
        timestamptz created_at
    }
```

---

## 2. Production SQL Migration Script (Run in Supabase SQL Editor)

```sql
-- 1. Create `rooms` table
CREATE TABLE public.rooms (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    slug TEXT UNIQUE NOT NULL,
    title TEXT NOT NULL,
    stream_url TEXT,
    base_offset INTEGER NOT NULL DEFAULT 312,
    is_live BOOLEAN NOT NULL DEFAULT true,
    pinned_banner JSONB DEFAULT NULL,
    host_pin TEXT NOT NULL DEFAULT '1234',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 2. Create `participants` table
CREATE TABLE public.participants (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    room_id UUID NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
    display_name TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'attendee' CHECK (role IN ('host', 'cohost', 'attendee')),
    is_virtual BOOLEAN NOT NULL DEFAULT false,
    is_muted BOOLEAN NOT NULL DEFAULT true,
    hand_raised BOOLEAN NOT NULL DEFAULT false,
    joined_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 3. Create `messages` table
CREATE TABLE public.messages (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    room_id UUID NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
    sender_name TEXT NOT NULL,
    sender_role TEXT NOT NULL DEFAULT 'attendee' CHECK (sender_role IN ('host', 'attendee')),
    content TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 4. Indexes for fast room lookups
CREATE INDEX idx_rooms_slug ON public.rooms(slug);
CREATE INDEX idx_participants_room_id ON public.participants(room_id);
CREATE INDEX idx_messages_room_id_created ON public.messages(room_id, created_at ASC);

-- 5. Enable Row Level Security (RLS)
ALTER TABLE public.rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.participants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;

-- 6. RLS Policies (Open for public webinar joining & host updates via app logic)
CREATE POLICY "Public read rooms" ON public.rooms FOR SELECT USING (true);
CREATE POLICY "Public create rooms" ON public.rooms FOR INSERT WITH CHECK (true);
CREATE POLICY "Public update rooms" ON public.rooms FOR UPDATE USING (true);

CREATE POLICY "Public read participants" ON public.participants FOR SELECT USING (true);
CREATE POLICY "Public insert participants" ON public.participants FOR INSERT WITH CHECK (true);
CREATE POLICY "Public update participants" ON public.participants FOR UPDATE USING (true);

CREATE POLICY "Public read messages" ON public.messages FOR SELECT USING (true);
CREATE POLICY "Public insert messages" ON public.messages FOR INSERT WITH CHECK (true);

-- 7. Enable Supabase Realtime on `rooms` and `messages`
ALTER PUBLICATION supabase_realtime ADD TABLE public.rooms;
ALTER PUBLICATION supabase_realtime ADD TABLE public.messages;
```