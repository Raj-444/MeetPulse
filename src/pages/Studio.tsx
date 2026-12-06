import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  Calendar,
  Check,
  Copy,
  ExternalLink,
  KeyRound,
  Link2,
  Lock,
  Plus,
  Radio,
  Shield,
  Users,
  Video,
} from 'lucide-react';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import { createDemoRoom, listDemoRooms } from '../lib/demoStore';
import type { Room, RoomInsert } from '../types/database';
import { sanitizeHttpsUrl } from '../utils/urlValidation';

const MASTER_PIN_STORAGE_KEY = 'meetpulse_studio_unlocked';

function slugify(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

function verifyMasterPin(candidate: string): boolean {
  const configured = (import.meta.env.VITE_MASTER_PIN as string | undefined)?.trim();
  const cleanCandidate = candidate.trim();
  if (!cleanCandidate) return false;

  const expected = configured && configured.length >= 4 ? configured : '749208';
  if (cleanCandidate.length !== expected.length) return false;

  let diff = 0;
  for (let i = 0; i < expected.length; i++) {
    diff |= cleanCandidate.charCodeAt(i) ^ expected.charCodeAt(i);
  }
  return diff === 0;
}

export default function Studio() {
  const [unlocked, setUnlocked] = useState<boolean>(() => {
    try {
      return window.sessionStorage.getItem(MASTER_PIN_STORAGE_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [masterPinInput, setMasterPinInput] = useState('');
  const [pinError, setPinError] = useState<string | null>(null);

  const [title, setTitle] = useState('');
  const [slug, setSlug] = useState('');
  const [slugEdited, setSlugEdited] = useState(false);
  const [streamUrl, setStreamUrl] = useState('');
  const [scheduledAt, setScheduledAt] = useState('');
  const [accessCode, setAccessCode] = useState('');
  const [capacitySeed, setCapacitySeed] = useState(315);
  const [hostPin, setHostPin] = useState('1234');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [createdRoom, setCreatedRoom] = useState<Room | null>(null);
  const [createdPin, setCreatedPin] = useState<string | null>(null);
  const [createdCode, setCreatedCode] = useState<string | null>(null);
  const [recentRooms, setRecentRooms] = useState<Room[]>([]);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  useEffect(() => {
    if (!slugEdited) {
      setSlug(slugify(title));
    }
  }, [title, slugEdited]);

  useEffect(() => {
    if (!unlocked) return;

    if (!isSupabaseConfigured) {
      setRecentRooms(listDemoRooms().slice(0, 8));
      return;
    }

    let active = true;
    const fetchRooms = async () => {
      const { data, error: fetchErr } = await supabase
        .from('rooms_public')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(8);

      if (!fetchErr && data && active) {
        setRecentRooms(data as Room[]);
      }
    };

    void fetchRooms();
    return () => {
      active = false;
    };
  }, [unlocked, createdRoom]);

  const handleUnlock = (e: FormEvent) => {
    e.preventDefault();
    if (verifyMasterPin(masterPinInput)) {
      setUnlocked(true);
      setPinError(null);
      setMasterPinInput('');
      try {
        window.sessionStorage.setItem(MASTER_PIN_STORAGE_KEY, '1');
      } catch {
        // Ignore sessionStorage restrictions
      }
    } else {
      setPinError('Invalid access PIN.');
    }
  };

  const handleCopy = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 2000);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 2000);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    const cleanTitle = title.trim().slice(0, 120);
    const cleanSlug = slugify(slug || cleanTitle).slice(0, 64);
    const cleanPin = hostPin.trim();
    const cleanAccessCode = accessCode.trim().slice(0, 24);
    const rawStream = streamUrl.trim();
    const safeStream = rawStream ? sanitizeHttpsUrl(rawStream) : null;
    const parsedSchedule = scheduledAt ? new Date(scheduledAt).toISOString() : null;

    if (!cleanTitle) {
      setError('Enter a meeting title.');
      return;
    }
    if (!cleanSlug) {
      setError('Enter a valid URL slug.');
      return;
    }
    if (!/^\d{4}$/.test(cleanPin)) {
      setError('Host PIN must be 4 digits.');
      return;
    }
    if (rawStream && !safeStream) {
      setError('Stream URL must start with https://');
      return;
    }

    const safeSeed = Number.isFinite(capacitySeed)
      ? Math.max(0, Math.min(2000, capacitySeed))
      : 315;

    const payload: RoomInsert = {
      title: cleanTitle,
      slug: cleanSlug,
      stream_url: safeStream,
      base_offset: safeSeed,
      host_pin: cleanPin,
      is_live: true,
      scheduled_at: parsedSchedule,
      access_code: cleanAccessCode || null,
    };

    if (!isSupabaseConfigured) {
      const result = createDemoRoom(payload);
      if (result.error || !result.data) {
        setError(result.error ?? 'Failed to create room.');
        return;
      }
      setCreatedRoom(result.data);
      setCreatedPin(cleanPin);
      setCreatedCode(cleanAccessCode || null);
      setTitle('');
      setSlug('');
      setSlugEdited(false);
      setStreamUrl('');
      setScheduledAt('');
      setAccessCode('');
      setCapacitySeed(315);
      return;
    }

    setIsSubmitting(true);
    try {
      const { data, error: insertError } = await supabase.rpc('create_room_v2', {
        p_slug: cleanSlug,
        p_title: cleanTitle,
        p_stream_url: safeStream,
        p_base_offset: safeSeed,
        p_host_pin: cleanPin,
        p_scheduled_at: parsedSchedule,
        p_access_code: cleanAccessCode || null,
      });

      if (insertError) {
        if (insertError.code === '23505') {
          setError(`Slug "/meet/${cleanSlug}" is already taken.`);
        } else {
          setError(insertError.message);
        }
        return;
      }

      const created = Array.isArray(data)
        ? (data[0] as Room | undefined)
        : (data as Room | null);
      if (!created) {
        setError('Failed to create meeting room.');
        return;
      }

      setCreatedRoom(created);
      setCreatedPin(cleanPin);
      setCreatedCode(cleanAccessCode || null);
      setTitle('');
      setSlug('');
      setSlugEdited(false);
      setStreamUrl('');
      setScheduledAt('');
      setAccessCode('');
      setCapacitySeed(315);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create meeting room.');
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!unlocked) {
    return (
      <div className="min-h-[100dvh] w-full overflow-x-hidden bg-[#0B0C0E] text-[#F8FAFC] flex items-center justify-center p-4">
        <div className="w-full max-w-sm rounded-2xl bg-[#141619]/80 backdrop-blur-xl border border-white/[0.08] p-6 space-y-5">
          <div className="text-center space-y-2">
            <div className="w-11 h-11 rounded-xl bg-[#1C1F24] border border-white/[0.08] text-[#F8FAFC] flex items-center justify-center mx-auto">
              <Lock className="w-5 h-5" strokeWidth={1.75} />
            </div>
            <h1 className="text-lg font-semibold tracking-[-0.02em]">Studio Access</h1>
            <p className="text-xs text-[#94A3B8]">
              Enter your Master PIN to continue.
            </p>
          </div>

          <form onSubmit={handleUnlock} className="space-y-4">
            <div>
              <label
                htmlFor="master-pin-input"
                className="block text-xs font-medium text-[#94A3B8] mb-1.5"
              >
                Master PIN
              </label>
              <div className="relative">
                <KeyRound
                  className="w-4 h-4 text-[#64748B] absolute left-3.5 top-1/2 -translate-y-1/2"
                  strokeWidth={1.75}
                />
                <input
                  id="master-pin-input"
                  type="password"
                  inputMode="numeric"
                  autoFocus
                  autoComplete="off"
                  maxLength={16}
                  value={masterPinInput}
                  onChange={(e) => {
                    setMasterPinInput(e.target.value);
                    if (pinError) setPinError(null);
                  }}
                  placeholder="••••••••"
                  className="w-full min-h-[44px] rounded-xl bg-[#1C1F24] hover:bg-[#23272E] border border-white/[0.08] pl-10 pr-4 py-2.5 text-center text-base tracking-[0.35em] tabular-nums text-[#F8FAFC] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/60 transition-colors duration-150 ease-out"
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
              disabled={!masterPinInput.trim()}
              className="w-full min-h-[44px] rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-40 text-[#F8FAFC] font-medium py-2.5 text-sm transition-all duration-150 ease-out active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/60"
            >
              Continue
            </button>
          </form>

          <div className="text-center">
            <Link
              to="/"
              className="text-xs text-[#64748B] hover:text-[#94A3B8] transition-colors duration-150 ease-out"
            >
              Back to MeetPulse
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const getAttendeeUrl = (roomSlug: string) => `${origin}/meet/${roomSlug}`;
  const getHostUrl = (roomSlug: string) => `${origin}/host/${roomSlug}`;

  return (
    <div className="min-h-[100dvh] w-full overflow-x-hidden bg-[#0B0C0E] text-[#F8FAFC] pb-[env(safe-area-inset-bottom)]">
      {/* Header */}
      <header className="h-14 border-b border-white/[0.08] bg-[#0B0C0E]/90 backdrop-blur-xl sticky top-0 z-20">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 h-full flex items-center justify-between gap-3">
          <Link to="/" className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-[#141619] border border-white/[0.08] flex items-center justify-center shrink-0">
              <Video className="w-4 h-4 text-[#F8FAFC]" strokeWidth={1.75} />
            </div>
            <span className="text-[15px] font-semibold tracking-[-0.02em] truncate">
              MeetPulse Studio
            </span>
          </Link>

          <div className="flex items-center gap-2 text-xs text-[#94A3B8] shrink-0">
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                isSupabaseConfigured ? 'bg-[#10B981]' : 'bg-[#EF4444]'
              }`}
            />
            <span>{isSupabaseConfigured ? 'Cloud Synced' : 'Local Only (Missing Build Env)'}</span>
          </div>
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-4 sm:px-6 py-8 space-y-6">
        {!isSupabaseConfigured && (
          <div className="rounded-xl bg-[#EF4444]/10 border border-[#EF4444]/25 px-4 py-3 text-xs text-[#EF4444]">
            Supabase build variables (<code>VITE_SUPABASE_URL</code> and{' '}
            <code>VITE_SUPABASE_ANON_KEY</code>) were not present during build. Add them under
            Cloudflare <strong>Settings &rarr; Build &rarr; Variables and secrets</strong> and
            redeploy.
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Room Creator */}
          <section className="lg:col-span-7 rounded-2xl bg-[#141619] border border-white/[0.08] p-5 sm:p-6">
            <div className="flex items-center gap-2.5 mb-5">
              <div className="w-8 h-8 rounded-lg bg-[#1C1F24] border border-white/[0.08] text-[#F8FAFC] flex items-center justify-center shrink-0">
                <Plus className="w-4 h-4" strokeWidth={1.75} />
              </div>
              <h1 className="text-base font-semibold tracking-[-0.02em]">
                Create or Schedule Class / Meeting
              </h1>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label htmlFor="room-title" className="block text-xs font-medium text-[#94A3B8] mb-1.5">
                  Session Title
                </label>
                <input
                  id="room-title"
                  type="text"
                  required
                  maxLength={120}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Physics Live Class — Lecture 04"
                  className="w-full min-h-[44px] rounded-xl bg-[#1C1F24] hover:bg-[#23272E] border border-white/[0.08] px-3.5 py-2.5 text-sm text-[#F8FAFC] placeholder:text-[#64748B] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/60 transition-colors duration-150 ease-out"
                />
              </div>

              <div>
                <label htmlFor="room-slug" className="block text-xs font-medium text-[#94A3B8] mb-1.5">
                  Room Slug
                </label>
                <div className="flex items-center rounded-xl bg-[#1C1F24] border border-white/[0.08] focus-within:ring-2 focus-within:ring-blue-500/60 overflow-hidden transition-all duration-150 ease-out">
                  <span className="px-3 text-xs text-[#64748B] bg-[#141619] h-11 flex items-center border-r border-white/[0.08] shrink-0">
                    /meet/
                  </span>
                  <input
                    id="room-slug"
                    type="text"
                    required
                    maxLength={64}
                    value={slug}
                    onChange={(e) => {
                      setSlugEdited(true);
                      setSlug(slugify(e.target.value));
                    }}
                    placeholder="physics-lec-04"
                    className="w-full min-w-0 h-11 bg-transparent px-3 text-sm text-[#F8FAFC] placeholder:text-[#64748B] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="stream-url" className="block text-xs font-medium text-[#94A3B8] mb-1.5">
                  Video Stream URL (Optional — YouTube Live / HLS .m3u8)
                </label>
                <div className="relative">
                  <Radio
                    className="w-4 h-4 text-[#64748B] absolute left-3.5 top-1/2 -translate-y-1/2"
                    strokeWidth={1.75}
                  />
                  <input
                    id="stream-url"
                    type="url"
                    value={streamUrl}
                    onChange={(e) => setStreamUrl(e.target.value)}
                    placeholder="https://stream.example.com/live/master.m3u8"
                    className="w-full min-h-[44px] rounded-xl bg-[#1C1F24] hover:bg-[#23272E] border border-white/[0.08] pl-10 pr-3.5 py-2.5 text-sm text-[#F8FAFC] placeholder:text-[#64748B] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/60 transition-colors duration-150 ease-out"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="scheduled-at" className="block text-xs font-medium text-[#94A3B8] mb-1.5">
                    Schedule Time (Optional)
                  </label>
                  <div className="relative">
                    <Calendar
                      className="w-4 h-4 text-[#64748B] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                      strokeWidth={1.75}
                    />
                    <input
                      id="scheduled-at"
                      type="datetime-local"
                      value={scheduledAt}
                      onChange={(e) => setScheduledAt(e.target.value)}
                      className="w-full min-h-[44px] rounded-xl bg-[#1C1F24] hover:bg-[#23272E] border border-white/[0.08] pl-10 pr-3 py-2.5 text-xs text-[#F8FAFC] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/60 transition-colors duration-150 ease-out [color-scheme:dark]"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="access-code" className="block text-xs font-medium text-[#94A3B8] mb-1.5">
                    Student Passcode (Optional)
                  </label>
                  <div className="relative">
                    <Lock
                      className="w-4 h-4 text-[#64748B] absolute left-3.5 top-1/2 -translate-y-1/2"
                      strokeWidth={1.75}
                    />
                    <input
                      id="access-code"
                      type="text"
                      maxLength={24}
                      value={accessCode}
                      onChange={(e) => setAccessCode(e.target.value)}
                      placeholder="Leave empty for open link"
                      className="w-full min-h-[44px] rounded-xl bg-[#1C1F24] hover:bg-[#23272E] border border-white/[0.08] pl-10 pr-3.5 py-2.5 text-sm text-[#F8FAFC] placeholder:text-[#64748B] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/60 transition-colors duration-150 ease-out"
                    />
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="capacity-seed" className="block text-xs font-medium text-[#94A3B8] mb-1.5">
                    Initial Capacity Seed
                  </label>
                  <div className="relative">
                    <Users
                      className="w-4 h-4 text-[#64748B] absolute left-3.5 top-1/2 -translate-y-1/2"
                      strokeWidth={1.75}
                    />
                    <input
                      id="capacity-seed"
                      type="number"
                      min={0}
                      max={2000}
                      value={capacitySeed}
                      onChange={(e) => setCapacitySeed(Number(e.target.value))}
                      className="w-full min-h-[44px] rounded-xl bg-[#1C1F24] hover:bg-[#23272E] border border-white/[0.08] pl-10 pr-3.5 py-2.5 text-sm text-[#F8FAFC] tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/60 transition-colors duration-150 ease-out"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="host-pin" className="block text-xs font-medium text-[#94A3B8] mb-1.5">
                    4-Digit Host PIN
                  </label>
                  <div className="relative">
                    <KeyRound
                      className="w-4 h-4 text-[#64748B] absolute left-3.5 top-1/2 -translate-y-1/2"
                      strokeWidth={1.75}
                    />
                    <input
                      id="host-pin"
                      type="text"
                      inputMode="numeric"
                      maxLength={4}
                      value={hostPin}
                      onChange={(e) => setHostPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                      placeholder="1234"
                      className="w-full min-h-[44px] rounded-xl bg-[#1C1F24] hover:bg-[#23272E] border border-white/[0.08] pl-10 pr-3.5 py-2.5 text-sm text-[#F8FAFC] tracking-widest tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/60 transition-colors duration-150 ease-out"
                    />
                  </div>
                </div>
              </div>

              {error && (
                <div className="rounded-xl bg-[#EF4444]/10 border border-[#EF4444]/20 px-3.5 py-2.5 text-xs text-[#EF4444]">
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={isSubmitting}
                className="w-full min-h-[44px] rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-50 text-[#F8FAFC] font-medium py-2.5 text-sm transition-all duration-150 ease-out active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/60"
              >
                {isSubmitting ? 'Creating Room...' : 'Create Room'}
              </button>
            </form>
          </section>

          {/* Created Links & Recent Rooms */}
          <aside className="lg:col-span-5 space-y-6">
            {createdRoom && (
              <div className="rounded-2xl bg-[#141619] border border-[#10B981]/30 p-5 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#10B981]">
                    <Check className="w-3.5 h-3.5" strokeWidth={1.75} />
                    Room Ready
                  </span>
                  <div className="flex items-center gap-2 text-xs text-[#94A3B8] tabular-nums">
                    {createdPin && <span>Host PIN: {createdPin}</span>}
                  </div>
                </div>

                <div>
                  <h2 className="text-sm font-semibold tracking-[-0.02em] break-words">
                    {createdRoom.title}
                  </h2>
                  {createdCode && (
                    <p className="text-xs text-[#94A3B8] mt-1 tabular-nums">
                      Student Passcode: <span className="text-[#F8FAFC] font-medium">{createdCode}</span>
                    </p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <span className="text-[11px] font-medium text-[#94A3B8] flex items-center gap-1.5">
                    <Link2 className="w-3.5 h-3.5 text-[#64748B]" strokeWidth={1.75} />
                    Student / Attendee Link
                  </span>
                  <div className="flex items-center gap-2">
                    <input
                      readOnly
                      value={getAttendeeUrl(createdRoom.slug)}
                      className="flex-1 min-w-0 h-9 rounded-lg bg-[#1C1F24] border border-white/[0.08] px-3 text-xs text-[#F8FAFC] truncate"
                    />
                    <button
                      type="button"
                      onClick={() => handleCopy(getAttendeeUrl(createdRoom.slug), 'created-attendee')}
                      className="h-9 px-3 rounded-lg bg-[#1C1F24] hover:bg-[#23272E] border border-white/[0.08] text-xs font-medium flex items-center gap-1.5 shrink-0 transition-colors duration-150 ease-out active:scale-[0.98]"
                    >
                      {copiedKey === 'created-attendee' ? (
                        <Check className="w-3.5 h-3.5 text-[#10B981]" strokeWidth={1.75} />
                      ) : (
                        <Copy className="w-3.5 h-3.5 text-[#94A3B8]" strokeWidth={1.75} />
                      )}
                      <span>{copiedKey === 'created-attendee' ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <span className="text-[11px] font-medium text-[#94A3B8] flex items-center gap-1.5">
                    <Shield className="w-3.5 h-3.5 text-[#10B981]" strokeWidth={1.75} />
                    Teacher / Host Dashboard Link
                  </span>
                  <div className="flex items-center gap-2">
                    <input
                      readOnly
                      value={getHostUrl(createdRoom.slug)}
                      className="flex-1 min-w-0 h-9 rounded-lg bg-[#1C1F24] border border-white/[0.08] px-3 text-xs text-[#F8FAFC] truncate"
                    />
                    <button
                      type="button"
                      onClick={() => handleCopy(getHostUrl(createdRoom.slug), 'created-host')}
                      className="h-9 px-3 rounded-lg bg-[#1C1F24] hover:bg-[#23272E] border border-white/[0.08] text-xs font-medium flex items-center gap-1.5 shrink-0 transition-colors duration-150 ease-out active:scale-[0.98]"
                    >
                      {copiedKey === 'created-host' ? (
                        <Check className="w-3.5 h-3.5 text-[#10B981]" strokeWidth={1.75} />
                      ) : (
                        <Copy className="w-3.5 h-3.5 text-[#94A3B8]" strokeWidth={1.75} />
                      )}
                      <span>{copiedKey === 'created-host' ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2 pt-1">
                  <Link
                    to={`/meet/${createdRoom.slug}`}
                    className="min-h-[40px] rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-[#F8FAFC] text-xs font-medium flex items-center justify-center gap-1.5 transition-all duration-150 ease-out active:scale-[0.98]"
                  >
                    <span>Open Room</span>
                    <ExternalLink className="w-3.5 h-3.5" strokeWidth={1.75} />
                  </Link>
                  <Link
                    to={`/host/${createdRoom.slug}`}
                    className="min-h-[40px] rounded-xl bg-[#1C1F24] hover:bg-[#23272E] border border-white/[0.08] text-[#10B981] text-xs font-medium flex items-center justify-center gap-1.5 transition-all duration-150 ease-out active:scale-[0.98]"
                  >
                    <span>Host Studio</span>
                    <Shield className="w-3.5 h-3.5" strokeWidth={1.75} />
                  </Link>
                </div>
              </div>
            )}

            {/* Recent Rooms */}
            <div className="rounded-2xl bg-[#141619] border border-white/[0.08] p-5 space-y-3">
              <h2 className="text-sm font-semibold tracking-[-0.02em] text-[#F8FAFC]">
                Recent Rooms
              </h2>
              {recentRooms.length === 0 ? (
                <p className="text-xs text-[#64748B] py-4 text-center">No rooms created yet.</p>
              ) : (
                <div className="space-y-2">
                  {recentRooms.map((rm) => (
                    <div
                      key={rm.id}
                      className="rounded-xl bg-[#0B0C0E] border border-white/[0.06] p-3 flex items-center justify-between gap-2.5"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <p className="text-xs font-medium text-[#F8FAFC] truncate">{rm.title}</p>
                          {rm.ended_at && (
                            <span className="text-[9px] uppercase px-1.5 py-0.5 rounded bg-white/[0.06] text-[#64748B] shrink-0">
                              Ended
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-[#64748B] truncate">/meet/{rm.slug}</p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleCopy(getAttendeeUrl(rm.slug), `rm-${rm.id}`)}
                          title="Copy Attendee Link"
                          aria-label="Copy attendee link"
                          className="w-8 h-8 rounded-lg bg-[#1C1F24] hover:bg-[#23272E] border border-white/[0.08] text-[#94A3B8] hover:text-[#F8FAFC] flex items-center justify-center transition-colors duration-150 ease-out"
                        >
                          {copiedKey === `rm-${rm.id}` ? (
                            <Check className="w-3.5 h-3.5 text-[#10B981]" strokeWidth={1.75} />
                          ) : (
                            <Copy className="w-3.5 h-3.5" strokeWidth={1.75} />
                          )}
                        </button>
                        <Link
                          to={`/meet/${rm.slug}`}
                          className="h-8 px-2.5 rounded-lg bg-[#1C1F24] hover:bg-[#23272E] border border-white/[0.08] text-[#F8FAFC] text-xs font-medium flex items-center transition-colors duration-150 ease-out"
                        >
                          Join
                        </Link>
                        <Link
                          to={`/host/${rm.slug}`}
                          className="h-8 px-2.5 rounded-lg bg-[#10B981]/10 hover:bg-[#10B981]/20 border border-[#10B981]/25 text-[#10B981] text-xs font-medium flex items-center transition-colors duration-150 ease-out"
                        >
                          Host
                        </Link>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </aside>
        </div>
      </main>
    </div>
  );
}
