import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  Check,
  Copy,
  ExternalLink,
  KeyRound,
  Link2,
  Plus,
  Radio,
  Shield,
  Users,
  Video,
  AlertTriangle,
} from 'lucide-react';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import { createDemoRoom, listDemoRooms } from '../lib/demoStore';
import type { Room, RoomInsert } from '../types/database';
import { sanitizeHttpsUrl } from '../utils/urlValidation';

function slugify(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

export default function Home() {
  const [title, setTitle] = useState('');
  const [slug, setSlug] = useState('');
  const [slugEdited, setSlugEdited] = useState(false);
  const [streamUrl, setStreamUrl] = useState('');
  const [baseOffset, setBaseOffset] = useState(315);
  const [hostPin, setHostPin] = useState('1234');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [createdRoom, setCreatedRoom] = useState<Room | null>(null);
  const [createdPin, setCreatedPin] = useState<string | null>(null);
  const [recentRooms, setRecentRooms] = useState<Room[]>([]);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  useEffect(() => {
    if (!slugEdited) {
      setSlug(slugify(title));
    }
  }, [title, slugEdited]);

  useEffect(() => {
    if (!isSupabaseConfigured) {
      setRecentRooms(listDemoRooms().slice(0, 6));
      return;
    }

    let active = true;
    const fetchRooms = async () => {
      const { data, error: fetchErr } = await supabase
        .from('rooms_public')
        .select('id, slug, title, stream_url, base_offset, is_live, pinned_banner, created_at')
        .order('created_at', { ascending: false })
        .limit(6);

      if (!fetchErr && data && active) {
        setRecentRooms(data as Room[]);
      }
    };

    void fetchRooms();
    return () => {
      active = false;
    };
  }, [createdRoom]);

  const handleCopy = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 2000);
    } catch {
      // Fallback copy for restricted contexts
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
    const rawStream = streamUrl.trim();
    const safeStream = rawStream ? sanitizeHttpsUrl(rawStream) : null;

    if (!cleanTitle) {
      setError('Please enter a meeting title.');
      return;
    }
    if (!cleanSlug) {
      setError('Please enter a valid URL slug.');
      return;
    }
    if (!/^\d{4}$/.test(cleanPin)) {
      setError('Host PIN must be exactly 4 digits.');
      return;
    }
    if (rawStream && !safeStream) {
      setError('Video Stream URL must be a valid https:// URL.');
      return;
    }

    const safeOffset = Number.isFinite(baseOffset) ? Math.max(0, Math.min(2000, baseOffset)) : 315;

    const payload: RoomInsert = {
      title: cleanTitle,
      slug: cleanSlug,
      stream_url: safeStream,
      base_offset: safeOffset,
      host_pin: cleanPin,
      is_live: true,
    };

    if (!isSupabaseConfigured) {
      const result = createDemoRoom(payload);
      if (result.error || !result.data) {
        setError(result.error ?? 'Failed to create room.');
        return;
      }
      setCreatedRoom(result.data);
      setCreatedPin(cleanPin);
      setTitle('');
      setSlug('');
      setSlugEdited(false);
      setStreamUrl('');
      setBaseOffset(315);
      return;
    }

    setIsSubmitting(true);
    try {
      const { data, error: insertError } = await supabase.rpc('create_room', {
        p_slug: cleanSlug,
        p_title: cleanTitle,
        p_stream_url: safeStream,
        p_base_offset: safeOffset,
        p_host_pin: cleanPin,
      });

      if (insertError) {
        if (insertError.code === '23505') {
          setError(`Slug "/meet/${cleanSlug}" is already taken. Choose another slug.`);
        } else {
          setError(insertError.message);
        }
        return;
      }

      const created = Array.isArray(data) ? (data[0] as Room | undefined) : (data as Room | null);
      if (!created) {
        setError('Failed to create meeting room.');
        return;
      }

      setCreatedRoom(created);
      setCreatedPin(cleanPin);
      setTitle('');
      setSlug('');
      setSlugEdited(false);
      setStreamUrl('');
      setBaseOffset(315);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create meeting room.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const getAttendeeUrl = (roomSlug: string) => `${origin}/meet/${roomSlug}`;
  const getHostUrl = (roomSlug: string) => `${origin}/host/${roomSlug}`;

  return (
    <div className="min-h-[100dvh] bg-[#111315] text-[#f8fafc]">
      {/* Header */}
      <header className="border-b border-[#2c2f36] bg-[#111315]/90 backdrop-blur-md sticky top-0 z-20">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-[#1e2024] border border-[#2c2f36] flex items-center justify-center">
              <Video className="w-5 h-5 text-[#3b82f6]" />
            </div>
            <div>
              <h1 className="text-base font-semibold tracking-tight leading-none">MeetPulse</h1>
              <p className="text-xs text-[#94a3b8] mt-0.5">Live Conferencing & Webinar Studio</p>
            </div>
          </div>

          <div className="flex items-center gap-2 text-xs text-[#94a3b8] bg-[#1e2024] border border-[#2c2f36] px-3 py-1.5 rounded-full">
            <span className="w-2 h-2 rounded-full bg-[#10b981] animate-pulse" />
            <span>Studio Ready</span>
          </div>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 sm:px-6 py-8 sm:py-12 space-y-8">
        {!isSupabaseConfigured && (
          <div className="rounded-2xl bg-blue-500/10 border border-blue-500/30 p-4 flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-blue-400 shrink-0 mt-0.5" />
            <div className="text-sm">
              <p className="font-medium text-blue-200">Local Demo Mode active (cross-tab sync enabled)</p>
              <p className="text-blue-200/80 mt-0.5">
                You can create rooms and test <code className="px-1.5 py-0.5 rounded bg-black/30">/meet/demo</code> +{' '}
                <code className="px-1.5 py-0.5 rounded bg-black/30">/host/demo</code> (PIN <code className="px-1.5 py-0.5 rounded bg-black/30">1234</code>) right now.
                Add your keys to <code className="px-1.5 py-0.5 rounded bg-black/30">.env</code> to switch to live Supabase Realtime.
              </p>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Room Creator Card */}
          <section className="lg:col-span-7 bg-[#1e2024] border border-[#2c2f36] rounded-2xl p-6 shadow-xl">
            <div className="flex items-center gap-2.5 mb-6">
              <div className="w-8 h-8 rounded-lg bg-[#3b82f6]/15 text-[#3b82f6] flex items-center justify-center">
                <Plus className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-lg font-semibold">Create Meeting Room</h2>
                <p className="text-xs text-[#94a3b8]">
                  Generate clean shareable attendee links and a PIN-protected Host Studio.
                </p>
              </div>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label htmlFor="room-title" className="block text-xs font-medium text-[#94a3b8] mb-1.5">
                  Meeting Title *
                </label>
                <input
                  id="room-title"
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. VIP Masterclass: Scaling to 7 Figures"
                  className="w-full rounded-xl bg-[#111315] border border-[#2c2f36] px-3.5 py-2.5 text-sm text-[#f8fafc] placeholder:text-[#64748b] focus:outline-none focus:border-[#3b82f6] transition-colors"
                />
              </div>

              <div>
                <label htmlFor="room-slug" className="block text-xs font-medium text-[#94a3b8] mb-1.5">
                  Custom URL Slug *
                </label>
                <div className="flex items-center rounded-xl bg-[#111315] border border-[#2c2f36] focus-within:border-[#3b82f6] overflow-hidden transition-colors">
                  <span className="px-3 text-xs text-[#94a3b8] bg-[#2c2f36]/40 h-10 flex items-center border-r border-[#2c2f36] shrink-0">
                    /meet/
                  </span>
                  <input
                    id="room-slug"
                    type="text"
                    required
                    value={slug}
                    onChange={(e) => {
                      setSlugEdited(true);
                      setSlug(slugify(e.target.value));
                    }}
                    placeholder="vip-session"
                    className="w-full bg-transparent px-3 py-2 text-sm text-[#f8fafc] placeholder:text-[#64748b] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="stream-url" className="block text-xs font-medium text-[#94a3b8] mb-1.5">
                  Video Stream URL (HLS .m3u8, Cloudflare Stream, or Embed URL)
                </label>
                <div className="relative">
                  <Radio className="w-4 h-4 text-[#94a3b8] absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    id="stream-url"
                    type="url"
                    value={streamUrl}
                    onChange={(e) => setStreamUrl(e.target.value)}
                    placeholder="https://stream.example.com/live/master.m3u8"
                    className="w-full rounded-xl bg-[#111315] border border-[#2c2f36] pl-10 pr-3.5 py-2.5 text-sm text-[#f8fafc] placeholder:text-[#64748b] focus:outline-none focus:border-[#3b82f6] transition-colors"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="base-offset" className="block text-xs font-medium text-[#94a3b8] mb-1.5">
                    Initial Sync Base Offset
                  </label>
                  <div className="relative">
                    <Users className="w-4 h-4 text-[#94a3b8] absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      id="base-offset"
                      type="number"
                      min={0}
                      max={2000}
                      value={baseOffset}
                      onChange={(e) => setBaseOffset(Number(e.target.value))}
                      className="w-full rounded-xl bg-[#111315] border border-[#2c2f36] pl-10 pr-3.5 py-2.5 text-sm text-[#f8fafc] tabular-nums focus:outline-none focus:border-[#3b82f6] transition-colors"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="host-pin" className="block text-xs font-medium text-[#94a3b8] mb-1.5">
                    4-Digit Host Studio PIN
                  </label>
                  <div className="relative">
                    <KeyRound className="w-4 h-4 text-[#94a3b8] absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      id="host-pin"
                      type="text"
                      inputMode="numeric"
                      maxLength={4}
                      value={hostPin}
                      onChange={(e) => setHostPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                      placeholder="1234"
                      className="w-full rounded-xl bg-[#111315] border border-[#2c2f36] pl-10 pr-3.5 py-2.5 text-sm text-[#f8fafc] tracking-widest tabular-nums focus:outline-none focus:border-[#3b82f6] transition-colors"
                    />
                  </div>
                </div>
              </div>

              {error && (
                <div className="rounded-xl bg-[#ef4444]/10 border border-[#ef4444]/30 px-3.5 py-2.5 text-xs text-red-300">
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={isSubmitting}
                className="w-full rounded-xl bg-[#3b82f6] hover:bg-blue-500 disabled:opacity-60 text-white font-medium py-3 text-sm transition-colors flex items-center justify-center gap-2 shadow-lg shadow-blue-500/20"
              >
                {isSubmitting ? 'Creating Room...' : 'Create Meeting Room'}
              </button>
            </form>
          </section>

          {/* Generated Links & Recent Rooms */}
          <aside className="lg:col-span-5 space-y-6">
            {createdRoom ? (
              <div className="bg-[#1e2024] border border-[#10b981]/40 rounded-2xl p-6 shadow-xl space-y-4">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#10b981] bg-[#10b981]/15 px-2.5 py-1 rounded-full">
                    <Check className="w-3.5 h-3.5" />
                    Room Created
                  </span>
                  {createdPin && (
                    <span className="text-xs text-[#94a3b8] tabular-nums">PIN: {createdPin}</span>
                  )}
                </div>

                <div>
                  <h3 className="text-base font-semibold">{createdRoom.title}</h3>
                  <p className="text-xs text-[#94a3b8] mt-0.5">
                    Share the attendee link publicly and keep the Host Studio link private.
                  </p>
                </div>

                {/* Attendee Link */}
                <div className="space-y-1.5">
                  <span className="text-xs font-medium text-[#94a3b8] flex items-center gap-1.5">
                    <Link2 className="w-3.5 h-3.5 text-[#3b82f6]" />
                    Attendee Meeting Link
                  </span>
                  <div className="flex items-center gap-2">
                    <input
                      readOnly
                      value={getAttendeeUrl(createdRoom.slug)}
                      className="flex-1 rounded-lg bg-[#111315] border border-[#2c2f36] px-3 py-2 text-xs text-[#f8fafc] truncate"
                    />
                    <button
                      type="button"
                      onClick={() => handleCopy(getAttendeeUrl(createdRoom.slug), 'created-attendee')}
                      className="px-3 py-2 rounded-lg bg-[#2c2f36] hover:bg-[#383c45] text-xs font-medium flex items-center gap-1.5 shrink-0 transition-colors"
                    >
                      {copiedKey === 'created-attendee' ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-[#10b981]" />
                          Copied
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          Copy
                        </>
                      )}
                    </button>
                  </div>
                </div>

                {/* Host Studio Link */}
                <div className="space-y-1.5">
                  <span className="text-xs font-medium text-[#94a3b8] flex items-center gap-1.5">
                    <Shield className="w-3.5 h-3.5 text-[#10b981]" />
                    Secret Host Studio Link
                  </span>
                  <div className="flex items-center gap-2">
                    <input
                      readOnly
                      value={getHostUrl(createdRoom.slug)}
                      className="flex-1 rounded-lg bg-[#111315] border border-[#2c2f36] px-3 py-2 text-xs text-[#f8fafc] truncate"
                    />
                    <button
                      type="button"
                      onClick={() => handleCopy(getHostUrl(createdRoom.slug), 'created-host')}
                      className="px-3 py-2 rounded-lg bg-[#2c2f36] hover:bg-[#383c45] text-xs font-medium flex items-center gap-1.5 shrink-0 transition-colors"
                    >
                      {copiedKey === 'created-host' ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-[#10b981]" />
                          Copied
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          Copy
                        </>
                      )}
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5 pt-2">
                  <Link
                    to={`/meet/${createdRoom.slug}`}
                    className="rounded-xl bg-[#3b82f6] hover:bg-blue-500 text-white text-xs font-medium py-2.5 flex items-center justify-center gap-1.5 transition-colors"
                  >
                    Open Room
                    <ExternalLink className="w-3.5 h-3.5" />
                  </Link>
                  <Link
                    to={`/host/${createdRoom.slug}`}
                    className="rounded-xl bg-[#10b981]/15 hover:bg-[#10b981]/25 border border-[#10b981]/40 text-[#10b981] text-xs font-medium py-2.5 flex items-center justify-center gap-1.5 transition-colors"
                  >
                    Open Host Studio
                    <Shield className="w-3.5 h-3.5" />
                  </Link>
                </div>
              </div>
            ) : (
              <div className="bg-[#1e2024] border border-[#2c2f36] rounded-2xl p-6 text-sm text-[#94a3b8] space-y-2">
                <h3 className="text-[#f8fafc] font-semibold text-base">Quick Start</h3>
                <p>
                  Create a room to get instant shareable links for your attendees and a private
                  PIN-protected Host Control Studio.
                </p>
                <ul className="space-y-1.5 pt-2 text-xs">
                  <li className="flex items-center gap-2">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#3b82f6]" />
                    Deterministic globally synced viewer counter
                  </li>
                  <li className="flex items-center gap-2">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#10b981]" />
                    Hybrid live chat, reaction storms &amp; pinned CTA offers
                  </li>
                  <li className="flex items-center gap-2">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#3b82f6]" />
                    PWA + Android APK ready with 100dvh mobile UX
                  </li>
                </ul>
              </div>
            )}

            {/* Recent Rooms */}
            {recentRooms.length > 0 && (
              <div className="bg-[#1e2024] border border-[#2c2f36] rounded-2xl p-5 space-y-3">
                <h3 className="text-sm font-semibold text-[#f8fafc]">Recent Rooms</h3>
                <div className="space-y-2.5">
                  {recentRooms.map((rm) => (
                    <div
                      key={rm.id}
                      className="rounded-xl bg-[#111315] border border-[#2c2f36] p-3 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-medium truncate">{rm.title}</p>
                        <p className="text-xs text-[#94a3b8] truncate">/meet/{rm.slug}</p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleCopy(getAttendeeUrl(rm.slug), `rm-${rm.id}`)}
                          title="Copy Attendee Link"
                          className="p-2 rounded-lg bg-[#2c2f36] hover:bg-[#383c45] text-[#f8fafc] transition-colors"
                        >
                          {copiedKey === `rm-${rm.id}` ? (
                            <Check className="w-3.5 h-3.5 text-[#10b981]" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                        </button>
                        <Link
                          to={`/meet/${rm.slug}`}
                          className="px-2.5 py-1.5 rounded-lg bg-[#3b82f6]/15 hover:bg-[#3b82f6]/25 text-[#3b82f6] text-xs font-medium transition-colors"
                        >
                          Join
                        </Link>
                        <Link
                          to={`/host/${rm.slug}`}
                          className="px-2.5 py-1.5 rounded-lg bg-[#10b981]/15 hover:bg-[#10b981]/25 text-[#10b981] text-xs font-medium transition-colors"
                        >
                          Host
                        </Link>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </aside>
        </div>
      </main>
    </div>
  );
}
