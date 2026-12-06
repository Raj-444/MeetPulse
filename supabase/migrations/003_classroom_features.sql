-- MeetPulse Essential Classroom & Host Features Migration (003)

ALTER TABLE public.rooms
    ADD COLUMN IF NOT EXISTS scheduled_at TIMESTAMPTZ DEFAULT NULL,
    ADD COLUMN IF NOT EXISTS ended_at TIMESTAMPTZ DEFAULT NULL,
    ADD COLUMN IF NOT EXISTS is_locked BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS has_access_code BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS chat_enabled BOOLEAN NOT NULL DEFAULT true,
    ADD COLUMN IF NOT EXISTS mic_allowed BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS spotlight_name TEXT DEFAULT NULL;

ALTER TABLE public.room_secrets
    ADD COLUMN IF NOT EXISTS access_code TEXT DEFAULT NULL;

ALTER TABLE public.participants
    ADD COLUMN IF NOT EXISTS left_at TIMESTAMPTZ DEFAULT NULL,
    ADD COLUMN IF NOT EXISTS is_removed BOOLEAN NOT NULL DEFAULT false;

CREATE OR REPLACE VIEW public.rooms_public
WITH (security_invoker = true) AS
SELECT
    id,
    slug,
    title,
    stream_url,
    base_offset,
    is_live,
    pinned_banner,
    created_at,
    scheduled_at,
    ended_at,
    is_locked,
    has_access_code,
    chat_enabled,
    mic_allowed,
    spotlight_name
FROM public.rooms;

GRANT SELECT ON public.rooms_public TO anon, authenticated;

CREATE TABLE IF NOT EXISTS public.polls (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    room_id UUID NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
    question TEXT NOT NULL,
    options JSONB NOT NULL DEFAULT '[]'::jsonb,
    correct_index INTEGER DEFAULT NULL,
    is_active BOOLEAN NOT NULL DEFAULT true,
    show_results BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.poll_votes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    poll_id UUID NOT NULL REFERENCES public.polls(id) ON DELETE CASCADE,
    room_id UUID NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
    voter_key TEXT NOT NULL,
    option_index INTEGER NOT NULL CHECK (option_index >= 0 AND option_index < 10),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (poll_id, voter_key)
);

CREATE INDEX IF NOT EXISTS idx_polls_room_id ON public.polls(room_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_poll_votes_poll_id ON public.poll_votes(poll_id);
CREATE INDEX IF NOT EXISTS idx_poll_votes_room_id ON public.poll_votes(room_id);

ALTER TABLE public.polls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.poll_votes ENABLE ROW LEVEL SECURITY;

REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.polls FROM anon, authenticated;
REVOKE UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.poll_votes FROM anon, authenticated;

DO $$
BEGIN
    CREATE POLICY "Public read polls" ON public.polls FOR SELECT USING (true);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
    CREATE POLICY "Public read poll_votes" ON public.poll_votes FOR SELECT USING (true);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
    CREATE POLICY "Public insert poll_votes" ON public.poll_votes
    FOR INSERT WITH CHECK (
        char_length(btrim(voter_key)) BETWEEN 4 AND 80
        AND option_index >= 0 AND option_index < 10
        AND EXISTS (
            SELECT 1 FROM public.polls p
            WHERE p.id = poll_id AND p.room_id = poll_votes.room_id AND p.is_active = true
        )
    );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS public.questions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    room_id UUID NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
    author_name TEXT NOT NULL,
    content TEXT NOT NULL,
    upvotes INTEGER NOT NULL DEFAULT 0,
    is_answered BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_questions_room_id ON public.questions(room_id, upvotes DESC, created_at ASC);

ALTER TABLE public.questions ENABLE ROW LEVEL SECURITY;
REVOKE UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.questions FROM anon, authenticated;

DO $$
BEGIN
    CREATE POLICY "Public read questions" ON public.questions FOR SELECT USING (true);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
    CREATE POLICY "Public insert questions" ON public.questions
    FOR INSERT WITH CHECK (
        char_length(btrim(author_name)) BETWEEN 1 AND 60
        AND char_length(btrim(content)) BETWEEN 2 AND 300
        AND upvotes = 0
        AND is_answered = false
    );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

ALTER POLICY "Public insert messages" ON public.messages
WITH CHECK (
    sender_role = 'attendee'
    AND char_length(btrim(content)) BETWEEN 1 AND 400
    AND char_length(btrim(sender_name)) BETWEEN 1 AND 60
    AND EXISTS (
        SELECT 1 FROM public.rooms r
        WHERE r.id = messages.room_id
          AND r.chat_enabled = true
          AND r.ended_at IS NULL
    )
);

DO $$
BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.polls;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.poll_votes;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.questions;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE OR REPLACE FUNCTION public.create_room_v2(
    p_slug TEXT,
    p_title TEXT,
    p_stream_url TEXT DEFAULT NULL,
    p_base_offset INTEGER DEFAULT 315,
    p_host_pin TEXT DEFAULT '1234',
    p_scheduled_at TIMESTAMPTZ DEFAULT NULL,
    p_access_code TEXT DEFAULT NULL
)
RETURNS SETOF public.rooms_public
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_clean_slug TEXT := lower(btrim(p_slug));
    v_clean_title TEXT := btrim(p_title);
    v_clean_pin TEXT := btrim(p_host_pin);
    v_clean_stream TEXT := NULLIF(btrim(COALESCE(p_stream_url, '')), '');
    v_clean_code TEXT := NULLIF(btrim(COALESCE(p_access_code, '')), '');
    v_offset INTEGER := GREATEST(0, LEAST(2000, COALESCE(p_base_offset, 315)));
    v_room_id UUID;
BEGIN
    IF v_clean_title IS NULL OR char_length(v_clean_title) < 1 OR char_length(v_clean_title) > 120 THEN
        RAISE EXCEPTION 'Invalid room title';
    END IF;
    IF v_clean_slug IS NULL OR v_clean_slug !~ '^[a-z0-9-]{1,64}$' THEN
        RAISE EXCEPTION 'Invalid room slug';
    END IF;
    IF v_clean_pin IS NULL OR v_clean_pin !~ '^\d{4}$' THEN
        RAISE EXCEPTION 'Host PIN must be 4 digits';
    END IF;
    IF v_clean_stream IS NOT NULL AND v_clean_stream !~* '^https://' THEN
        RAISE EXCEPTION 'Stream URL must start with https://';
    END IF;
    IF v_clean_code IS NOT NULL AND char_length(v_clean_code) > 24 THEN
        RAISE EXCEPTION 'Access code must be 24 characters or fewer';
    END IF;

    INSERT INTO public.rooms (
        slug, title, stream_url, base_offset, is_live, host_pin, scheduled_at, has_access_code
    )
    VALUES (
        v_clean_slug, v_clean_title, v_clean_stream, v_offset, true, 'REDACTED', p_scheduled_at, (v_clean_code IS NOT NULL)
    )
    RETURNING public.rooms.id INTO v_room_id;

    INSERT INTO public.room_secrets (room_id, host_pin, access_code)
    VALUES (v_room_id, v_clean_pin, v_clean_code);

    RETURN QUERY
    SELECT * FROM public.rooms_public rp WHERE rp.id = v_room_id;
END;
$$;

REVOKE ALL ON FUNCTION public.create_room_v2(TEXT, TEXT, TEXT, INTEGER, TEXT, TIMESTAMPTZ, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_room_v2(TEXT, TEXT, TEXT, INTEGER, TEXT, TIMESTAMPTZ, TEXT) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.join_room_participant(
    p_room_id UUID,
    p_display_name TEXT,
    p_access_code TEXT DEFAULT NULL
)
RETURNS TABLE (
    id UUID,
    room_id UUID,
    display_name TEXT,
    role TEXT,
    is_muted BOOLEAN,
    hand_raised BOOLEAN,
    joined_at TIMESTAMPTZ,
    left_at TIMESTAMPTZ,
    is_removed BOOLEAN
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_clean_name TEXT := btrim(p_display_name);
    v_is_locked BOOLEAN;
    v_ended_at TIMESTAMPTZ;
    v_has_code BOOLEAN;
    v_expected_code TEXT;
BEGIN
    IF v_clean_name IS NULL OR char_length(v_clean_name) < 1 OR char_length(v_clean_name) > 50 THEN
        RAISE EXCEPTION 'Display name must be between 1 and 50 characters.';
    END IF;

    SELECT r.is_locked, r.ended_at, r.has_access_code, s.access_code
    INTO v_is_locked, v_ended_at, v_has_code, v_expected_code
    FROM public.rooms r
    LEFT JOIN public.room_secrets s ON s.room_id = r.id
    WHERE r.id = p_room_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Meeting room not found.';
    END IF;
    IF v_ended_at IS NOT NULL THEN
        RAISE EXCEPTION 'This session has ended.';
    END IF;
    IF v_is_locked THEN
        RAISE EXCEPTION 'This room is currently locked by the host.';
    END IF;
    IF v_has_code AND v_expected_code IS NOT NULL THEN
        IF btrim(COALESCE(p_access_code, '')) <> v_expected_code THEN
            RAISE EXCEPTION 'Invalid room access code.';
        END IF;
    END IF;

    RETURN QUERY
    INSERT INTO public.participants (room_id, display_name, role, is_virtual, is_muted, hand_raised)
    VALUES (p_room_id, v_clean_name, 'attendee', false, true, false)
    RETURNING
        public.participants.id,
        public.participants.room_id,
        public.participants.display_name,
        public.participants.role,
        public.participants.is_muted,
        public.participants.hand_raised,
        public.participants.joined_at,
        public.participants.left_at,
        public.participants.is_removed;
END;
$$;

REVOKE ALL ON FUNCTION public.join_room_participant(UUID, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.join_room_participant(UUID, TEXT, TEXT) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.leave_participant(
    p_participant_id UUID,
    p_room_id UUID
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    UPDATE public.participants
    SET left_at = COALESCE(left_at, now()),
        hand_raised = false,
        is_muted = true
    WHERE id = p_participant_id
      AND room_id = p_room_id;
    RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public.leave_participant(UUID, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.leave_participant(UUID, UUID) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.toggle_participant_mic(
    p_participant_id UUID,
    p_room_id UUID,
    p_is_muted BOOLEAN
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_mic_allowed BOOLEAN := false;
BEGIN
    SELECT r.mic_allowed INTO v_mic_allowed FROM public.rooms r WHERE r.id = p_room_id;
    IF NOT p_is_muted AND NOT COALESCE(v_mic_allowed, false) THEN
        RAISE EXCEPTION 'Microphones are locked by the host.';
    END IF;

    UPDATE public.participants
    SET is_muted = p_is_muted
    WHERE id = p_participant_id
      AND room_id = p_room_id
      AND is_removed = false;
    RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public.toggle_participant_mic(UUID, UUID, BOOLEAN) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.toggle_participant_mic(UUID, UUID, BOOLEAN) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.upvote_question(
    p_question_id UUID
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    UPDATE public.questions
    SET upvotes = upvotes + 1
    WHERE id = p_question_id;
    RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public.upvote_question(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.upvote_question(UUID) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.host_update_room_settings(
    p_room_id UUID,
    p_pin TEXT,
    p_is_live BOOLEAN DEFAULT NULL,
    p_end_session BOOLEAN DEFAULT false,
    p_restart_session BOOLEAN DEFAULT false,
    p_is_locked BOOLEAN DEFAULT NULL,
    p_chat_enabled BOOLEAN DEFAULT NULL,
    p_mic_allowed BOOLEAN DEFAULT NULL,
    p_mute_all BOOLEAN DEFAULT false,
    p_lower_all_hands BOOLEAN DEFAULT false,
    p_stream_url TEXT DEFAULT NULL,
    p_update_stream BOOLEAN DEFAULT false,
    p_spotlight_name TEXT DEFAULT NULL,
    p_update_spotlight BOOLEAN DEFAULT false
)
RETURNS SETOF public.rooms_public
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_clean_stream TEXT := NULLIF(btrim(COALESCE(p_stream_url, '')), '');
    v_clean_spotlight TEXT := NULLIF(btrim(COALESCE(p_spotlight_name, '')), '');
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM public.room_secrets s
        WHERE s.room_id = p_room_id AND s.host_pin = btrim(p_pin)
    ) THEN
        RAISE EXCEPTION 'Unauthorized: invalid host PIN';
    END IF;

    IF p_update_stream AND v_clean_stream IS NOT NULL AND v_clean_stream !~* '^https://' THEN
        RAISE EXCEPTION 'Stream URL must start with https://';
    END IF;

    UPDATE public.rooms r
    SET
        is_live = CASE
            WHEN p_end_session THEN false
            WHEN p_restart_session THEN true
            ELSE COALESCE(p_is_live, r.is_live)
        END,
        ended_at = CASE
            WHEN p_end_session THEN now()
            WHEN p_restart_session THEN NULL
            ELSE r.ended_at
        END,
        is_locked = COALESCE(p_is_locked, r.is_locked),
        chat_enabled = COALESCE(p_chat_enabled, r.chat_enabled),
        mic_allowed = COALESCE(p_mic_allowed, r.mic_allowed),
        stream_url = CASE
            WHEN p_update_stream THEN v_clean_stream
            ELSE r.stream_url
        END,
        spotlight_name = CASE
            WHEN p_update_spotlight THEN v_clean_spotlight
            ELSE r.spotlight_name
        END
    WHERE r.id = p_room_id;

    IF p_mute_all OR (p_mic_allowed IS NOT NULL AND p_mic_allowed = false) THEN
        UPDATE public.participants
        SET is_muted = true
        WHERE room_id = p_room_id AND is_muted = false;
    END IF;

    IF p_lower_all_hands THEN
        UPDATE public.participants
        SET hand_raised = false
        WHERE room_id = p_room_id AND hand_raised = true;
    END IF;

    RETURN QUERY
    SELECT * FROM public.rooms_public rp WHERE rp.id = p_room_id;
END;
$$;

REVOKE ALL ON FUNCTION public.host_update_room_settings(UUID, TEXT, BOOLEAN, BOOLEAN, BOOLEAN, BOOLEAN, BOOLEAN, BOOLEAN, BOOLEAN, BOOLEAN, TEXT, BOOLEAN, TEXT, BOOLEAN) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.host_update_room_settings(UUID, TEXT, BOOLEAN, BOOLEAN, BOOLEAN, BOOLEAN, BOOLEAN, BOOLEAN, BOOLEAN, BOOLEAN, TEXT, BOOLEAN, TEXT, BOOLEAN) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.host_manage_participant(
    p_room_id UUID,
    p_pin TEXT,
    p_participant_id UUID,
    p_is_muted BOOLEAN DEFAULT NULL,
    p_hand_raised BOOLEAN DEFAULT NULL,
    p_role TEXT DEFAULT NULL,
    p_is_removed BOOLEAN DEFAULT NULL
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM public.room_secrets s
        WHERE s.room_id = p_room_id AND s.host_pin = btrim(p_pin)
    ) THEN
        RAISE EXCEPTION 'Unauthorized: invalid host PIN';
    END IF;

    UPDATE public.participants p
    SET
        is_muted = COALESCE(p_is_muted, p.is_muted),
        hand_raised = COALESCE(p_hand_raised, p.hand_raised),
        role = CASE
            WHEN p_role IN ('attendee', 'cohost') THEN p_role
            ELSE p.role
        END,
        is_removed = COALESCE(p_is_removed, p.is_removed),
        left_at = CASE
            WHEN p_is_removed = true THEN COALESCE(p.left_at, now())
            ELSE p.left_at
        END
    WHERE p.id = p_participant_id AND p.room_id = p_room_id;

    RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public.host_manage_participant(UUID, TEXT, UUID, BOOLEAN, BOOLEAN, TEXT, BOOLEAN) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.host_manage_participant(UUID, TEXT, UUID, BOOLEAN, BOOLEAN, TEXT, BOOLEAN) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.host_create_poll(
    p_room_id UUID,
    p_pin TEXT,
    p_question TEXT,
    p_options JSONB,
    p_correct_index INTEGER DEFAULT NULL
)
RETURNS public.polls
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_clean_q TEXT := btrim(p_question);
    v_created public.polls;
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM public.room_secrets s
        WHERE s.room_id = p_room_id AND s.host_pin = btrim(p_pin)
    ) THEN
        RAISE EXCEPTION 'Unauthorized: invalid host PIN';
    END IF;

    IF v_clean_q IS NULL OR char_length(v_clean_q) < 2 OR char_length(v_clean_q) > 240 THEN
        RAISE EXCEPTION 'Invalid poll question';
    END IF;

    IF jsonb_typeof(p_options) <> 'array' OR jsonb_array_length(p_options) < 2 OR jsonb_array_length(p_options) > 6 THEN
        RAISE EXCEPTION 'Poll must have between 2 and 6 options';
    END IF;

    UPDATE public.polls
    SET is_active = false
    WHERE room_id = p_room_id AND is_active = true;

    INSERT INTO public.polls (room_id, question, options, correct_index, is_active, show_results)
    VALUES (p_room_id, v_clean_q, p_options, p_correct_index, true, (p_correct_index IS NULL))
    RETURNING * INTO v_created;

    RETURN v_created;
END;
$$;

REVOKE ALL ON FUNCTION public.host_create_poll(UUID, TEXT, TEXT, JSONB, INTEGER) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.host_create_poll(UUID, TEXT, TEXT, JSONB, INTEGER) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.host_update_poll(
    p_room_id UUID,
    p_pin TEXT,
    p_poll_id UUID,
    p_is_active BOOLEAN DEFAULT NULL,
    p_show_results BOOLEAN DEFAULT NULL
)
RETURNS public.polls
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_updated public.polls;
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM public.room_secrets s
        WHERE s.room_id = p_room_id AND s.host_pin = btrim(p_pin)
    ) THEN
        RAISE EXCEPTION 'Unauthorized: invalid host PIN';
    END IF;

    UPDATE public.polls p
    SET
        is_active = COALESCE(p_is_active, p.is_active),
        show_results = COALESCE(p_show_results, p.show_results)
    WHERE p.id = p_poll_id AND p.room_id = p_room_id
    RETURNING * INTO v_updated;

    RETURN v_updated;
END;
$$;

REVOKE ALL ON FUNCTION public.host_update_poll(UUID, TEXT, UUID, BOOLEAN, BOOLEAN) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.host_update_poll(UUID, TEXT, UUID, BOOLEAN, BOOLEAN) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.host_mark_question_answered(
    p_room_id UUID,
    p_pin TEXT,
    p_question_id UUID,
    p_is_answered BOOLEAN DEFAULT true
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM public.room_secrets s
        WHERE s.room_id = p_room_id AND s.host_pin = btrim(p_pin)
    ) THEN
        RAISE EXCEPTION 'Unauthorized: invalid host PIN';
    END IF;

    UPDATE public.questions
    SET is_answered = p_is_answered
    WHERE id = p_question_id AND room_id = p_room_id;

    RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public.host_mark_question_answered(UUID, TEXT, UUID, BOOLEAN) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.host_mark_question_answered(UUID, TEXT, UUID, BOOLEAN) TO anon, authenticated;
