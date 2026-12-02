-- MeetPulse Security Hardening Migration (002)
-- 1. Isolate host PINs in a locked-down table unreachable by anon/authenticated
CREATE TABLE IF NOT EXISTS public.room_secrets (
    room_id UUID PRIMARY KEY REFERENCES public.rooms(id) ON DELETE CASCADE,
    host_pin TEXT NOT NULL DEFAULT '1234',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.room_secrets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.room_secrets FROM PUBLIC, anon, authenticated;

-- Migrate existing PINs into room_secrets and scrub public.rooms.host_pin
INSERT INTO public.room_secrets (room_id, host_pin)
SELECT id, host_pin FROM public.rooms
ON CONFLICT (room_id) DO NOTHING;

UPDATE public.rooms
SET host_pin = 'REDACTED'
WHERE host_pin <> 'REDACTED';

ALTER TABLE public.rooms
ALTER COLUMN host_pin SET DEFAULT 'REDACTED';

-- 2. Public view excluding host_pin (security_invoker = true)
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
    created_at
FROM public.rooms;

GRANT SELECT ON public.rooms_public TO anon, authenticated;

-- 3. Lock down direct table writes for anon & authenticated
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.rooms FROM anon, authenticated;
REVOKE UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.messages FROM anon, authenticated;
REVOKE UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.participants FROM anon, authenticated;

-- 4. Tighten direct INSERT RLS policies for attendees
ALTER POLICY "Public insert messages" ON public.messages
WITH CHECK (
    sender_role = 'attendee'
    AND char_length(btrim(content)) BETWEEN 1 AND 400
    AND char_length(btrim(sender_name)) BETWEEN 1 AND 60
);

ALTER POLICY "Public insert participants" ON public.participants
WITH CHECK (
    role = 'attendee'
    AND is_virtual = false
    AND is_muted = true
    AND char_length(btrim(display_name)) BETWEEN 1 AND 50
);

-- 5. Secure RPC: verify_host_pin(p_room_slug, p_pin)
CREATE OR REPLACE FUNCTION public.verify_host_pin(
    p_room_slug TEXT,
    p_pin TEXT
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_valid BOOLEAN := false;
BEGIN
    SELECT EXISTS (
        SELECT 1
        FROM public.rooms r
        JOIN public.room_secrets s ON s.room_id = r.id
        WHERE r.slug = p_room_slug
          AND s.host_pin = btrim(p_pin)
    ) INTO v_valid;

    RETURN v_valid;
END;
$$;

REVOKE ALL ON FUNCTION public.verify_host_pin(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.verify_host_pin(TEXT, TEXT) TO anon, authenticated;

-- 6. Secure RPC: create_room(...)
CREATE OR REPLACE FUNCTION public.create_room(
    p_slug TEXT,
    p_title TEXT,
    p_stream_url TEXT DEFAULT NULL,
    p_base_offset INTEGER DEFAULT 315,
    p_host_pin TEXT DEFAULT '1234'
)
RETURNS TABLE (
    id UUID,
    slug TEXT,
    title TEXT,
    stream_url TEXT,
    base_offset INTEGER,
    is_live BOOLEAN,
    pinned_banner JSONB,
    created_at TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_clean_slug TEXT := lower(btrim(p_slug));
    v_clean_title TEXT := btrim(p_title);
    v_clean_pin TEXT := btrim(p_host_pin);
    v_clean_stream TEXT := NULLIF(btrim(COALESCE(p_stream_url, '')), '');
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
        RAISE EXCEPTION 'Host PIN must be exactly 4 digits';
    END IF;

    IF v_clean_stream IS NOT NULL AND v_clean_stream !~* '^https://' THEN
        RAISE EXCEPTION 'Stream URL must use https://';
    END IF;

    INSERT INTO public.rooms (slug, title, stream_url, base_offset, is_live, host_pin)
    VALUES (v_clean_slug, v_clean_title, v_clean_stream, v_offset, true, 'REDACTED')
    RETURNING public.rooms.id INTO v_room_id;

    INSERT INTO public.room_secrets (room_id, host_pin)
    VALUES (v_room_id, v_clean_pin);

    RETURN QUERY
    SELECT r.id, r.slug, r.title, r.stream_url, r.base_offset, r.is_live, r.pinned_banner, r.created_at
    FROM public.rooms r
    WHERE r.id = v_room_id;
END;
$$;

REVOKE ALL ON FUNCTION public.create_room(TEXT, TEXT, TEXT, INTEGER, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_room(TEXT, TEXT, TEXT, INTEGER, TEXT) TO anon, authenticated;

-- 7. Secure RPC: host_update_room(...)
CREATE OR REPLACE FUNCTION public.host_update_room(
    p_room_id UUID,
    p_pin TEXT,
    p_base_offset INTEGER DEFAULT NULL,
    p_pinned_banner JSONB DEFAULT NULL,
    p_clear_banner BOOLEAN DEFAULT false,
    p_is_live BOOLEAN DEFAULT NULL
)
RETURNS TABLE (
    id UUID,
    slug TEXT,
    title TEXT,
    stream_url TEXT,
    base_offset INTEGER,
    is_live BOOLEAN,
    pinned_banner JSONB,
    created_at TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_cta_url TEXT;
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM public.room_secrets s
        WHERE s.room_id = p_room_id AND s.host_pin = btrim(p_pin)
    ) THEN
        RAISE EXCEPTION 'Unauthorized: invalid host PIN';
    END IF;

    IF p_pinned_banner IS NOT NULL THEN
        v_cta_url := NULLIF(btrim(COALESCE(p_pinned_banner->>'cta_url', '')), '');
        IF v_cta_url IS NOT NULL AND v_cta_url !~* '^https://' THEN
            RAISE EXCEPTION 'CTA URL must start with https://';
        END IF;
    END IF;

    UPDATE public.rooms r
    SET
        base_offset = CASE
            WHEN p_base_offset IS NOT NULL THEN GREATEST(0, LEAST(2000, p_base_offset))
            ELSE r.base_offset
        END,
        pinned_banner = CASE
            WHEN p_clear_banner THEN NULL
            WHEN p_pinned_banner IS NOT NULL THEN p_pinned_banner
            ELSE r.pinned_banner
        END,
        is_live = COALESCE(p_is_live, r.is_live)
    WHERE r.id = p_room_id;

    RETURN QUERY
    SELECT r.id, r.slug, r.title, r.stream_url, r.base_offset, r.is_live, r.pinned_banner, r.created_at
    FROM public.rooms r
    WHERE r.id = p_room_id;
END;
$$;

REVOKE ALL ON FUNCTION public.host_update_room(UUID, TEXT, INTEGER, JSONB, BOOLEAN, BOOLEAN) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.host_update_room(UUID, TEXT, INTEGER, JSONB, BOOLEAN, BOOLEAN) TO anon, authenticated;

-- 8. Secure RPC: host_send_message(...)
CREATE OR REPLACE FUNCTION public.host_send_message(
    p_room_id UUID,
    p_pin TEXT,
    p_sender_name TEXT,
    p_sender_role TEXT,
    p_content TEXT
)
RETURNS TABLE (
    id UUID,
    room_id UUID,
    sender_name TEXT,
    sender_role TEXT,
    content TEXT,
    created_at TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_clean_name TEXT := btrim(p_sender_name);
    v_clean_content TEXT := btrim(p_content);
    v_clean_role TEXT := CASE WHEN p_sender_role = 'host' THEN 'host' ELSE 'attendee' END;
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM public.room_secrets s
        WHERE s.room_id = p_room_id AND s.host_pin = btrim(p_pin)
    ) THEN
        RAISE EXCEPTION 'Unauthorized: invalid host PIN';
    END IF;

    IF v_clean_name IS NULL OR char_length(v_clean_name) < 1 OR char_length(v_clean_name) > 60 THEN
        RAISE EXCEPTION 'Invalid sender name';
    END IF;

    IF v_clean_content IS NULL OR char_length(v_clean_content) < 1 OR char_length(v_clean_content) > 400 THEN
        RAISE EXCEPTION 'Invalid message content';
    END IF;

    RETURN QUERY
    INSERT INTO public.messages (room_id, sender_name, sender_role, content)
    VALUES (p_room_id, v_clean_name, v_clean_role, v_clean_content)
    RETURNING public.messages.id, public.messages.room_id, public.messages.sender_name, public.messages.sender_role, public.messages.content, public.messages.created_at;
END;
$$;

REVOKE ALL ON FUNCTION public.host_send_message(UUID, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.host_send_message(UUID, TEXT, TEXT, TEXT, TEXT) TO anon, authenticated;

-- 9. Secure RPC: toggle_participant_hand(...)
CREATE OR REPLACE FUNCTION public.toggle_participant_hand(
    p_participant_id UUID,
    p_room_id UUID,
    p_hand_raised BOOLEAN
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    UPDATE public.participants
    SET hand_raised = p_hand_raised
    WHERE id = p_participant_id
      AND room_id = p_room_id
      AND role = 'attendee'
      AND is_virtual = false;

    RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public.toggle_participant_hand(UUID, UUID, BOOLEAN) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.toggle_participant_hand(UUID, UUID, BOOLEAN) TO anon, authenticated;
