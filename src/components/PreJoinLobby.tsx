import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  Camera,
  CameraOff,
  Loader2,
  Lock,
  Mic,
  MicOff,
  ShieldCheck,
  Video,
} from 'lucide-react';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { insertDemoParticipant } from '../lib/demoStore';
import type { Participant, ParticipantInsert, Room } from '../types/database';
import {
  getAvatarColor,
  getInitials,
  getLobbyRosterPreview,
} from '../utils/rosterDirectory';

interface PreJoinLobbyProps {
  room: Room;
  syncedCount: number;
  onJoinComplete: (participant: Participant, initialCameraOn: boolean) => void;
}

export default function PreJoinLobby({
  room,
  syncedCount,
  onJoinComplete,
}: PreJoinLobbyProps) {
  const [displayName, setDisplayName] = useState('');
  const [cameraOn, setCameraOn] = useState(true);
  const [micOn, setMicOn] = useState(false);
  const [permissionState, setPermissionState] = useState<'pending' | 'granted' | 'denied'>('pending');
  const [isConnecting, setIsConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const joinTimerRef = useRef<number | null>(null);

  const previewNames = useMemo(() => getLobbyRosterPreview(room.id), [room.id]);

  useEffect(() => {
    return () => {
      if (joinTimerRef.current !== null) {
        window.clearTimeout(joinTimerRef.current);
      }
    };
  }, []);

  // Acquire local camera/mic preview with graceful fallback on permission denial
  useEffect(() => {
    let cancelled = false;

    const stopStream = () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
      }
    };

    const startPreview = async () => {
      if (!cameraOn) {
        stopStream();
        if (videoRef.current) {
          videoRef.current.srcObject = null;
        }
        return;
      }

      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setPermissionState('denied');
        setCameraOn(false);
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 360 } },
          audio: false,
        });

        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        streamRef.current = stream;
        setPermissionState('granted');
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
        }
      } catch {
        if (!cancelled) {
          setPermissionState('denied');
          setCameraOn(false);
        }
      }
    };

    void startPreview();

    return () => {
      cancelled = true;
      stopStream();
    };
  }, [cameraOn]);

  const handleJoin = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    const trimmedName = displayName.trim().slice(0, 50);
    if (!trimmedName) {
      setError('Please enter your display name to join.');
      return;
    }

    setIsConnecting(true);

    // Stop preview stream cleanly before transitioning to the conference stage
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }

    const startTime = Date.now();
    let createdParticipant: Participant | null = null;

    if (isSupabaseConfigured) {
      const insertPayload: ParticipantInsert = {
        room_id: room.id,
        display_name: trimmedName,
        role: 'attendee',
        is_muted: true,
        hand_raised: false,
      };

      const { data, error: insertError } = await supabase
        .from('participants')
        .insert(insertPayload)
        .select('id, room_id, display_name, role, is_muted, hand_raised, joined_at')
        .single();

      if (insertError) {
        setIsConnecting(false);
        setError('Could not join the room right now. Please try again.');
        return;
      }

      createdParticipant = data as Participant;
    } else {
      createdParticipant = insertDemoParticipant(room.slug, {
        room_id: room.id,
        display_name: trimmedName,
        role: 'attendee',
        is_muted: true,
        hand_raised: false,
      });
    }

    // Ensure smooth 1.5s "Connecting to encrypted room..." transition state
    const elapsed = Date.now() - startTime;
    const remaining = Math.max(0, 1500 - elapsed);
    joinTimerRef.current = window.setTimeout(() => {
      joinTimerRef.current = null;
      if (createdParticipant) {
        onJoinComplete(createdParticipant, cameraOn);
      }
    }, remaining);
  };

  return (
    <div className="min-h-[100dvh] w-full overflow-x-hidden bg-[#0B0C0E] text-[#F8FAFC] flex flex-col">
      {/* Top branding bar */}
      <header className="h-14 px-4 sm:px-6 flex items-center justify-between border-b border-white/[0.08]">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-[#141619] border border-white/[0.08] flex items-center justify-center">
            <Video className="w-4 h-4 text-[#F8FAFC]" strokeWidth={1.75} />
          </div>
          <span className="font-semibold text-[15px] tracking-[-0.02em]">MeetPulse</span>
        </div>
        <div className="flex items-center gap-1.5 text-xs text-[#64748B]">
          <ShieldCheck className="w-3.5 h-3.5 text-[#10B981]" strokeWidth={1.75} />
          <span className="hidden sm:inline">Encrypted</span>
        </div>
      </header>

      {/* Main Pre-Join Grid */}
      <main className="flex-1 flex items-center justify-center p-4 sm:p-8">
        <div className="w-full max-w-4xl grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
          {/* Left: Camera Preview */}
          <div className="lg:col-span-7">
            <div className="relative aspect-video w-full rounded-2xl bg-[#141619] border border-white/[0.08] overflow-hidden flex items-center justify-center">
              {cameraOn && permissionState !== 'denied' ? (
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  className="w-full h-full object-cover scale-x-[-1]"
                />
              ) : (
                <div className="flex flex-col items-center justify-center text-center px-6">
                  <div
                    className="w-16 h-16 rounded-full border border-white/[0.08] flex items-center justify-center text-lg font-semibold text-[#F8FAFC] mb-3"
                    style={{
                      backgroundColor: displayName.trim()
                        ? getAvatarColor(displayName)
                        : '#1C1F24',
                    }}
                  >
                    {displayName.trim() ? (
                      getInitials(displayName)
                    ) : (
                      <CameraOff className="w-6 h-6 text-[#64748B]" strokeWidth={1.75} />
                    )}
                  </div>
                  <p className="text-sm font-medium text-[#F8FAFC]">
                    {permissionState === 'denied' ? 'Camera unavailable' : 'Camera is off'}
                  </p>
                  <p className="text-xs text-[#64748B] mt-1">
                    {permissionState === 'denied'
                      ? 'You can still join the session without video.'
                      : 'Toggle below to preview your camera.'}
                  </p>
                </div>
              )}

              {/* Top-left live pill */}
              {room.is_live && (
                <div className="absolute top-3 left-3 flex items-center gap-1.5 bg-[#0B0C0E]/75 backdrop-blur-md px-2.5 py-1 rounded-full border border-white/[0.08]">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#EF4444] animate-pulse" />
                  <span className="text-[10px] font-semibold tracking-wider uppercase text-[#F8FAFC]">
                    LIVE
                  </span>
                </div>
              )}

              {/* Bottom preview controls */}
              <div className="absolute bottom-3.5 inset-x-0 flex items-center justify-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setMicOn((prev) => !prev)}
                  title={micOn ? 'Mute microphone' : 'Microphone muted on entry'}
                  aria-label={micOn ? 'Mute microphone' : 'Unmute microphone'}
                  className={`min-w-[44px] min-h-[44px] rounded-full flex items-center justify-center border transition-all duration-150 ease-out active:scale-[0.98] ${
                    micOn
                      ? 'bg-[#141619]/80 backdrop-blur-xl border-white/[0.08] text-[#F8FAFC] hover:bg-[#23272E]'
                      : 'bg-[#EF4444] border-[#EF4444] text-[#F8FAFC] hover:bg-[#DC2626]'
                  }`}
                >
                  {micOn ? (
                    <Mic className="w-4 h-4" strokeWidth={1.75} />
                  ) : (
                    <MicOff className="w-4 h-4" strokeWidth={1.75} />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (permissionState === 'denied') {
                      setPermissionState('pending');
                    }
                    setCameraOn((prev) => !prev);
                  }}
                  title={cameraOn ? 'Turn off camera' : 'Turn on camera'}
                  aria-label={cameraOn ? 'Turn off camera' : 'Turn on camera'}
                  className={`min-w-[44px] min-h-[44px] rounded-full flex items-center justify-center border transition-all duration-150 ease-out active:scale-[0.98] ${
                    cameraOn
                      ? 'bg-[#141619]/80 backdrop-blur-xl border-white/[0.08] text-[#F8FAFC] hover:bg-[#23272E]'
                      : 'bg-[#EF4444] border-[#EF4444] text-[#F8FAFC] hover:bg-[#DC2626]'
                  }`}
                >
                  {cameraOn ? (
                    <Camera className="w-4 h-4" strokeWidth={1.75} />
                  ) : (
                    <CameraOff className="w-4 h-4" strokeWidth={1.75} />
                  )}
                </button>
              </div>
            </div>
          </div>

          {/* Right: Join Card */}
          <div className="lg:col-span-5 rounded-2xl bg-[#141619] border border-white/[0.08] p-5 sm:p-6 space-y-5">
            <div className="space-y-1">
              <h1 className="text-lg sm:text-xl font-semibold tracking-[-0.02em] leading-snug text-[#F8FAFC]">
                {room.title}
              </h1>
              <p className="text-xs text-[#64748B]">Ready to join the session</p>
            </div>

            {/* Minimalist Avatar Stack + Live Count Pill */}
            <div className="flex items-center gap-3 rounded-xl bg-[#0B0C0E] border border-white/[0.06] px-3 py-2.5">
              <div className="flex -space-x-2 shrink-0">
                {previewNames.slice(0, 4).map((name) => (
                  <div
                    key={name}
                    className="w-7 h-7 rounded-full border border-[#0B0C0E] flex items-center justify-center text-[10px] font-medium text-[#E2E8F0]"
                    style={{ backgroundColor: getAvatarColor(name) }}
                    title={name}
                  >
                    {getInitials(name)}
                  </div>
                ))}
              </div>
              <p className="text-xs text-[#94A3B8]">
                <span className="text-[#F8FAFC] font-semibold tabular-nums">{syncedCount}</span>{' '}
                in this call
              </p>
            </div>

            <form onSubmit={handleJoin} className="space-y-4">
              <div>
                <label
                  htmlFor="display-name"
                  className="block text-xs font-medium text-[#94A3B8] mb-1.5"
                >
                  Display Name
                </label>
                <input
                  id="display-name"
                  type="text"
                  required
                  autoFocus
                  disabled={isConnecting}
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Enter your name"
                  maxLength={50}
                  className="w-full min-h-[44px] rounded-xl bg-[#1C1F24] hover:bg-[#23272E] border border-white/[0.08] px-3.5 py-2.5 text-sm text-[#F8FAFC] placeholder:text-[#64748B] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/60 transition-colors duration-150 ease-out"
                />
              </div>

              {error && (
                <p className="text-xs text-[#EF4444] bg-[#EF4444]/10 border border-[#EF4444]/20 rounded-xl px-3 py-2">
                  {error}
                </p>
              )}

              <button
                type="submit"
                disabled={isConnecting}
                className="w-full min-h-[44px] rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-60 text-[#F8FAFC] font-medium py-2.5 px-5 text-sm transition-all duration-150 ease-out active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/60 flex items-center justify-center gap-2"
              >
                {isConnecting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" strokeWidth={1.75} />
                    <span>Connecting...</span>
                  </>
                ) : (
                  <span>Join Now</span>
                )}
              </button>

              <p className="text-[11px] text-center text-[#64748B] flex items-center justify-center gap-1.5">
                <Lock className="w-3 h-3" strokeWidth={1.75} />
                <span>Microphones are muted on entry</span>
              </p>
            </form>
          </div>
        </div>
      </main>
    </div>
  );
}
