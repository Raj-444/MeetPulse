import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, Keyboard, Lock, Video } from 'lucide-react';

function extractRoomSlug(rawInput: string): string {
  const trimmed = rawInput.trim();
  if (!trimmed) return '';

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
      setError('Enter a valid room code or meeting link.');
      return;
    }
    setError(null);
    navigate(`/meet/${slug}`);
  };

  return (
    <div className="min-h-[100dvh] w-full overflow-x-hidden bg-[#0B0C0E] text-[#F8FAFC] flex flex-col">
      {/* Header */}
      <header className="w-full h-14 border-b border-white/[0.08] bg-[#0B0C0E]">
        <div className="max-w-4xl mx-auto h-full px-4 sm:px-6 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-[#141619] border border-white/[0.08] flex items-center justify-center">
              <Video className="w-4 h-4 text-[#F8FAFC]" strokeWidth={1.75} />
            </div>
            <div className="flex items-baseline gap-2">
              <span className="text-[15px] font-semibold tracking-[-0.02em] text-[#F8FAFC]">
                MeetPulse
              </span>
              <span className="text-xs text-[#64748B] hidden sm:inline">
                Live Conferencing
              </span>
            </div>
          </div>

          <div className="flex items-center gap-1.5 text-xs text-[#64748B]">
            <Lock className="w-3.5 h-3.5 text-[#10B981]" strokeWidth={1.75} />
            <span className="hidden sm:inline">Encrypted</span>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 flex items-center justify-center px-4 sm:px-6 py-12">
        <div className="w-full max-w-md space-y-8">
          <div className="text-center space-y-3">
            <h1 className="text-[28px] sm:text-[34px] font-semibold tracking-[-0.02em] leading-[1.15] text-[#F8FAFC]">
              Premium video meetings.
              <span className="block text-[#94A3B8] mt-0.5">Now free for everyone.</span>
            </h1>
          </div>

          {/* Join Card */}
          <div className="rounded-2xl bg-[#141619]/80 backdrop-blur-xl border border-white/[0.08] p-4 sm:p-5">
            <form onSubmit={handleJoin} className="space-y-3">
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                <div className="relative flex-1">
                  <Keyboard
                    className="w-4 h-4 text-[#64748B] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                    strokeWidth={1.75}
                  />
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
                    className="w-full min-h-[44px] rounded-xl bg-[#1C1F24] hover:bg-[#23272E] border border-white/[0.08] pl-10 pr-3.5 py-2.5 text-sm text-[#F8FAFC] placeholder:text-[#64748B] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/60 transition-colors duration-150 ease-out"
                  />
                </div>

                <button
                  type="submit"
                  disabled={!roomInput.trim()}
                  className="min-h-[44px] rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-40 disabled:hover:bg-[#2563EB] text-[#F8FAFC] font-medium px-5 py-2.5 text-sm transition-all duration-150 ease-out active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/60 flex items-center justify-center gap-1.5 shrink-0"
                >
                  <span>Join</span>
                  <ArrowRight className="w-4 h-4" strokeWidth={1.75} />
                </button>
              </div>

              {error && (
                <p className="text-xs text-[#EF4444] px-0.5">{error}</p>
              )}
            </form>
          </div>
        </div>
      </main>

      {/* Footer */}
      <footer className="w-full border-t border-white/[0.06] pb-[env(safe-area-inset-bottom)]">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 h-12 flex items-center justify-between text-xs text-[#64748B]">
          <span>&copy; {new Date().getFullYear()} MeetPulse</span>
          <Link
            to="/studio"
            className="text-[#64748B] hover:text-[#94A3B8] transition-colors duration-150 ease-out"
          >
            Host Login
          </Link>
        </div>
      </footer>
    </div>
  );
}
