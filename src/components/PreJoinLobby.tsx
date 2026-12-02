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
    <div className="min-h-[100dvh] bg-[#111315] text-[#f8fafc] flex flex-col">
      {/* Top branding bar */}
      <header className="h-16 px-4 sm:px-8 flex items-center justify-between border-b border-[#2c2f36]/60">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-[#1e2024] border border-[#2c2f36] flex items-center justify-center">
            <Video className="w-4 h-4 text-[#3b82f6]" />
          </div>
          <span className="font-semibold text-base tracking-tight">MeetPulse</span>
        </div>
        <div className="flex items-center gap-1.5 text-xs text-[#94a3b8]">
          <ShieldCheck className="w-4 h-4 text-[#10b981]" />
          <span>End-to-end encrypted</span>
        </div>
      </header>

      {/* Main Pre-Join Grid */}
      <main className="flex-1 flex items-center justify-center p-4 sm:p-8">
        <div className="w-full max-w-4xl grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-center">
          {/* Left: Google Meet-style Camera Preview Card */}
          <div className="lg:col-span-7">
            <div className="relative aspect-video w-full rounded-2xl bg-[#1e2024] border border-[#2c2f36] overflow-hidden shadow-2xl flex items-center justify-center">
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
                    className="w-20 h-20 rounded-full flex items-center justify-center text-2xl font-semibold text-white shadow-lg mb-3"
                    style={{
                      backgroundColor: displayName.trim()
                        ? getAvatarColor(displayName)
                        : '#2c2f36',
                    }}
                  >
                    {displayName.trim() ? getInitials(displayName) : <CameraOff className="w-8 h-8 text-[#94a3b8]" />}
                  </div>
                  <p className="text-sm font-medium text-[#f8fafc]">
                    {permissionState === 'denied'
                      ? 'Camera permission unavailable'
                      : 'Camera is off'}
                  </p>
                  <p className="text-xs text-[#94a3b8] mt-1">
                    {permissionState === 'denied'
                      ? 'You can still join the session normally without a camera.'
                      : 'Toggle the camera button below to preview your video.'}
                  </p>
                </div>
              )}

              {/* Top-left live pill */}
              {room.is_live && (
                <div className="absolute top-3.5 left-3.5 flex items-center gap-1.5 bg-black/60 backdrop-blur-md px-2.5 py-1 rounded-full border border-white/10">
                  <span className="w-2 h-2 rounded-full bg-[#ef4444] animate-pulse" />
                  <span className="text-[11px] font-semibold tracking-wider uppercase">LIVE</span>
                </div>
              )}

              {/* Bottom preview controls */}
              <div className="absolute bottom-4 inset-x-0 flex items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={() => setMicOn((prev) => !prev)}
                  title={micOn ? 'Mute microphone' : 'Unmute microphone (muted on entry by host)'}
                  className={`w-12 h-12 rounded-full flex items-center justify-center border transition-all ${
                    micOn
                      ? 'bg-[#2c2f36]/90 border-white/15 text-white hover:bg-[#3a3e47]'
                      : 'bg-[#ef4444] border-[#ef4444] text-white hover:bg-red-500'
                  }`}
                >
                  {micOn ? <Mic className="w-5 h-5" /> : <MicOff className="w-5 h-5" />}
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
                  className={`w-12 h-12 rounded-full flex items-center justify-center border transition-all ${
                    cameraOn
                      ? 'bg-[#2c2f36]/90 border-white/15 text-white hover:bg-[#3a3e47]'
                      : 'bg-[#ef4444] border-[#ef4444] text-white hover:bg-red-500'
                  }`}
                >
                  {cameraOn ? <Camera className="w-5 h-5" /> : <CameraOff className="w-5 h-5" />}
                </button>
              </div>
            </div>
          </div>

          {/* Right: Ready to Join Card */}
          <div className="lg:col-span-5 bg-[#1e2024] border border-[#2c2f36] rounded-2xl p-6 shadow-xl space-y-5">
            <div>
              <p className="text-xs font-medium uppercase tracking-wider text-[#3b82f6] mb-1">
                Ready to join?
              </p>
              <h1 className="text-xl font-semibold leading-snug text-[#f8fafc]">{room.title}</h1>
            </div>

            {/* Social Proof Indicator */}
            <div className="flex items-center gap-3 bg-[#111315] border border-[#2c2f36] rounded-xl p-3">
              <div className="flex -space-x-2.5 shrink-0">
                {previewNames.map((name) => (
                  <div
                    key={name}
                    className="w-8 h-8 rounded-full border-2 border-[#111315] flex items-center justify-center text-[11px] font-semibold text-white"
                    style={{ backgroundColor: getAvatarColor(name) }}
                    title={name}
                  >
                    {getInitials(name)}
                  </div>
                ))}
              </div>
              <p className="text-xs text-[#94a3b8] leading-snug">
                <span className="text-[#f8fafc] font-bold tabular-nums">{syncedCount}</span> people
                are already in this call
              </p>
            </div>

            <form onSubmit={handleJoin} className="space-y-4">
              <div>
                <label
                  htmlFor="display-name"
                  className="block text-xs font-medium text-[#94a3b8] mb-1.5"
                >
                  Your Display Name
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
                  className="w-full rounded-xl bg-[#111315] border border-[#2c2f36] px-3.5 py-3 text-sm text-[#f8fafc] placeholder:text-[#64748b] focus:outline-none focus:border-[#3b82f6] transition-colors"
                />
              </div>

              {error && (
                <p className="text-xs text-red-400 bg-[#ef4444]/10 border border-[#ef4444]/30 rounded-lg px-3 py-2">
                  {error}
                </p>
              )}

              <button
                type="submit"
                disabled={isConnecting}
                className="w-full rounded-full bg-[#3b82f6] hover:bg-blue-500 disabled:opacity-80 text-white font-semibold py-3.5 px-6 text-sm transition-all flex items-center justify-center gap-2 shadow-lg shadow-blue-500/25"
              >
                {isConnecting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Connecting to encrypted room...</span>
                  </>
                ) : (
                  <span>Join Now</span>
                )}
              </button>

              <p className="text-[11px] text-center text-[#94a3b8] flex items-center justify-center gap-1.5">
                <Lock className="w-3 h-3" />
                <span>Microphones are muted by the host upon entry.</span>
              </p>
            </form>
          </div>
        </div>
      </main>
    </div>
  );
}
