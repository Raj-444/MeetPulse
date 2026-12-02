-- MeetPulse Production SQL Migration
-- Run this script in your Supabase Dashboard -> SQL Editor

-- 1. Create `rooms` table
CREATE TABLE IF NOT EXISTS public.rooms (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    slug TEXT UNIQUE NOT NULL,
    title TEXT NOT NULL,
    stream_url TEXT,
    base_offset INTEGER NOT NULL DEFAULT 315,
    is_live BOOLEAN NOT NULL DEFAULT true,
    pinned_banner JSONB DEFAULT NULL,
    host_pin TEXT NOT NULL DEFAULT '1234',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 2. Create `participants` table
CREATE TABLE IF NOT EXISTS public.participants (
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
CREATE TABLE IF NOT EXISTS public.messages (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    room_id UUID NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
    sender_name TEXT NOT NULL,
    sender_role TEXT NOT NULL DEFAULT 'attendee' CHECK (sender_role IN ('host', 'attendee')),
    content TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 4. Indexes for fast room lookups
CREATE INDEX IF NOT EXISTS idx_rooms_slug ON public.rooms(slug);
CREATE INDEX IF NOT EXISTS idx_participants_room_id ON public.participants(room_id);
CREATE INDEX IF NOT EXISTS idx_messages_room_id_created ON public.messages(room_id, created_at ASC);

-- 5. Enable Row Level Security (RLS)
ALTER TABLE public.rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.participants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;

-- 6. RLS Policies (Open for public webinar joining & host updates via app logic)
DROP POLICY IF EXISTS "Public read rooms" ON public.rooms;
CREATE POLICY "Public read rooms" ON public.rooms FOR SELECT USING (true);

DROP POLICY IF EXISTS "Public create rooms" ON public.rooms;
CREATE POLICY "Public create rooms" ON public.rooms FOR INSERT WITH CHECK (true);

DROP POLICY IF EXISTS "Public update rooms" ON public.rooms;
CREATE POLICY "Public update rooms" ON public.rooms FOR UPDATE USING (true);

DROP POLICY IF EXISTS "Public read participants" ON public.participants;
CREATE POLICY "Public read participants" ON public.participants FOR SELECT USING (true);

DROP POLICY IF EXISTS "Public insert participants" ON public.participants;
CREATE POLICY "Public insert participants" ON public.participants FOR INSERT WITH CHECK (true);

DROP POLICY IF EXISTS "Public update participants" ON public.participants;
CREATE POLICY "Public update participants" ON public.participants FOR UPDATE USING (true);

DROP POLICY IF EXISTS "Public read messages" ON public.messages;
CREATE POLICY "Public read messages" ON public.messages FOR SELECT USING (true);

DROP POLICY IF EXISTS "Public insert messages" ON public.messages;
CREATE POLICY "Public insert messages" ON public.messages FOR INSERT WITH CHECK (true);

-- 7. Enable Supabase Realtime on `rooms`, `messages`, and `participants`
DO $$
BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.rooms;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.messages;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.participants;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- 8. Optional Demo Room Seed (PIN: 1234)
INSERT INTO public.rooms (slug, title, stream_url, base_offset, is_live, host_pin)
VALUES (
    'demo',
    'MeetPulse Live Studio Demo',
    NULL,
    315,
    true,
    '1234'
)
ON CONFLICT (slug) DO NOTHING;
