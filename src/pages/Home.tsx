import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, Keyboard, Lock, ShieldCheck, Sparkles, Video } from 'lucide-react';

function extractRoomSlug(rawInput: string): string {
  const trimmed = rawInput.trim();
  if (!trimmed) return '';

  // Handle full URLs or /meet/<slug> paths
  try {
    if (/^https?:\/\//i.test(trimmed)) {
      const parsed = new URL(trimmed);
      const match = parsed.pathname.match(/\/meet\/([^/?#]+)/i);
      if (match?.[1]) {
        return decodeURIComponent(match[1]).toLowerCase().replace(/[^a-z0-9-]/g, '');
      }
      const lastSegment = parsed.pathname.split('/').filter(Boolean).pop() ?? '';
      return decodeURIComponent(lastSegment).toLowerCase().replace(/[^a-z0-9-]/g, '');
    }
  } catch {
    // Fall through to path/slug parsing
  }

  const pathMatch = trimmed.match(/\/?meet\/([^/?#]+)/i);
  const candidate = pathMatch?.[1] ?? trimmed;
  return candidate
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

export default function Home() {
  const navigate = useNavigate();
  const [roomInput, setRoomInput] = useState('');
  const [error, setError] = useState<string | null>(null);

  const handleJoin = (e: FormEvent) => {
    e.preventDefault();
    const slug = extractRoomSlug(roomInput);
    if (!slug) {
      setError('Please enter a valid room code or meeting link.');
      return;
    }
    setError(null);
    navigate(`/meet/${slug}`);
  };

  return (
    <div className="min-h-[100dvh] w-full overflow-x-hidden bg-[#111315] text-[#f8fafc] flex flex-col relative">
      {/* Subtle ambient background glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 overflow-hidden"
      >
        <div className="absolute -top-40 left-1/2 -translate-x-1/2 w-[38rem] h-[22rem] rounded-full bg-[#3b82f6]/10 blur-[120px]" />
        <div className="absolute bottom-0 right-1/4 w-[24rem] h-[18rem] rounded-full bg-[#10b981]/5 blur-[110px]" />
      </div>

      {/* Brand Header */}
      <header className="relative z-10 w-full border-b border-[#2c2f36]/60 bg-[#111315]/80 backdrop-blur-md">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-[#1e2024] border border-[#2c2f36] flex items-center justify-center shadow-inner">
              <Video className="w-5 h-5 text-[#3b82f6]" />
            </div>
            <div>
              <span className="block text-base font-semibold tracking-tight leading-none text-[#f8fafc]">
                MeetPulse
              </span>
              <span className="block text-[11px] text-[#94a3b8] mt-0.5">
                Live Conferencing
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 text-xs text-[#94a3b8]">
            <ShieldCheck className="w-4 h-4 text-[#10b981]" />
            <span className="hidden sm:inline">Encrypted HD Sessions</span>
          </div>
        </div>
      </header>

      {/* Hero & Join Card */}
      <main className="relative z-10 flex-1 flex items-center justify-center px-4 sm:px-6 py-12">
        <div className="w-full max-w-xl text-center space-y-8">
          <div className="space-y-4">
            <div className="inline-flex items-center gap-2 rounded-full bg-[#1e2024]/80 border border-[#2c2f36] px-3.5 py-1.5 text-xs text-[#94a3b8] backdrop-blur-md">
              <Sparkles className="w-3.5 h-3.5 text-[#3b82f6]" />
              <span>Instant browser-based HD video meetings</span>
            </div>

            <h1 className="text-3xl sm:text-5xl font-semibold tracking-tight leading-[1.12] text-[#f8fafc]">
              Premium video meetings.
              <span className="block text-[#94a3b8] mt-1">Now free for everyone.</span>
            </h1>

            <p className="text-sm sm:text-base text-[#94a3b8] max-w-md mx-auto leading-relaxed">
              Join secure, low-latency live sessions from any device with zero downloads required.
            </p>
          </div>

          {/* Glassmorphic Join Card */}
          <div className="rounded-3xl bg-[#1e2024]/70 backdrop-blur-xl border border-[#2c2f36]/90 p-5 sm:p-6 shadow-2xl shadow-black/40">
            <form onSubmit={handleJoin} className="space-y-3">
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                <div className="relative flex-1">
                  <Keyboard className="w-4 h-4 text-[#94a3b8] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="room-code-input"
                    type="text"
                    value={roomInput}
                    onChange={(e) => {
                      setRoomInput(e.target.value);
                      if (error) setError(null);
                    }}
                    placeholder="Enter a room code or link"
                    aria-label="Enter a room code or link"
                    maxLength={200}
                    autoComplete="off"
                    className="w-full rounded-2xl bg-[#111315]/90 border border-[#2c2f36] pl-10 pr-4 py-3.5 text-sm text-[#f8fafc] placeholder:text-[#64748b] focus:outline-none focus:border-[#3b82f6] transition-colors"
                  />
                </div>

                <button
                  type="submit"
                  disabled={!roomInput.trim()}
                  className="rounded-2xl bg-[#3b82f6] hover:bg-blue-500 disabled:opacity-45 disabled:hover:bg-[#3b82f6] text-white font-semibold px-7 py-3.5 text-sm transition-all flex items-center justify-center gap-2 shadow-lg shadow-blue-500/20 shrink-0"
                >
                  <span>Join</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>

              {error && (
                <p className="text-xs text-red-400 text-left px-1">{error}</p>
              )}
            </form>

            <div className="mt-4 pt-4 border-t border-[#2c2f36]/70 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-[11px] text-[#94a3b8]">
              <span className="inline-flex items-center gap-1.5">
                <Lock className="w-3 h-3 text-[#10b981]" />
                End-to-end encrypted
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-1.5 h-1.5 rounded-full bg-[#3b82f6]" />
                Works on Web, iOS &amp; Android
              </span>
            </div>
          </div>
        </div>
      </main>

      {/* Subtle Footer */}
      <footer className="relative z-10 w-full border-t border-[#2c2f36]/50">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 py-4 flex items-center justify-between text-[11px] text-[#64748b]">
          <span>&copy; {new Date().getFullYear()} MeetPulse</span>
          <Link
            to="/studio"
            className="text-[#64748b] hover:text-[#94a3b8] transition-colors"
          >
            Host Login
          </Link>
        </div>
      </footer>
    </div>
  );
}
