import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  Calendar,
  Camera,
  CameraOff,
  KeyRound,
  Loader2,
  Lock,
  Mic,
  MicOff,
  Settings2,
  ShieldCheck,
  Video,
} from 'lucide-react';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { insertDemoParticipant, verifyDemoAccessCode } from '../lib/demoStore';
import type { Participant, Room } from '../types/database';
import {
  getAvatarColor,
  getInitials,
  getLobbyRosterPreview,
} from '../utils/rosterDirectory';

interface PreJoinLobbyProps {
  room: Room;
  syncedCount: number;
  selectedVideoDeviceId: string;
  onSelectVideoDevice: (deviceId: string) => void;
  onJoinComplete: (participant: Participant, initialCameraOn: boolean) => void;
}

async function requestUserVideoStream(deviceId?: string): Promise<MediaStream> {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error('Camera API unavailable');
  }
  try {
    return await navigator.mediaDevices.getUserMedia({
      video: deviceId
        ? { deviceId: { exact: deviceId }, width: { ideal: 640 }, height: { ideal: 360 } }
        : { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 360 } },
      audio: false,
    });
  } catch {
    return await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
  }
}

export default function PreJoinLobby({
  room,
  syncedCount,
  selectedVideoDeviceId,
  onSelectVideoDevice,
  onJoinComplete,
}: PreJoinLobbyProps) {
  const [displayName, setDisplayName] = useState('');
  const [accessCode, setAccessCode] = useState('');
  const [cameraOn, setCameraOn] = useState(false);
  const [requestingCamera, setRequestingCamera] = useState(false);
  const [micOn, setMicOn] = useState(false);
  const [permissionState, setPermissionState] = useState<'idle' | 'granted' | 'denied'>('idle');
  const [showDevices, setShowDevices] = useState(false);
  const [videoDevices, setVideoDevices] = useState<MediaDeviceInfo[]>([]);
  const [audioDevices, setAudioDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedAudioId, setSelectedAudioId] = useState('');
  const [isConnecting, setIsConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const joinTimerRef = useRef<number | null>(null);
  const mountedRef = useRef(true);

  const previewNames = useMemo(() => getLobbyRosterPreview(room.id), [room.id]);

  const stopStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const refreshDevices = useCallback(async () => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    try {
      const list = await navigator.mediaDevices.enumerateDevices();
      if (!mountedRef.current) return;
      setVideoDevices(list.filter((d) => d.kind === 'videoinput'));
      setAudioDevices(list.filter((d) => d.kind === 'audioinput'));
    } catch {
      // Ignore device enumeration errors
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    void refreshDevices();
    return () => {
      mountedRef.current = false;
      if (joinTimerRef.current !== null) {
        window.clearTimeout(joinTimerRef.current);
      }
      stopStream();
    };
  }, [refreshDevices, stopStream]);

  const startCameraWithDevice = async (deviceId?: string) => {
    setRequestingCamera(true);
    try {
      const stream = await requestUserVideoStream(deviceId);
      if (!mountedRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      stopStream();
      streamRef.current = stream;
      setPermissionState('granted');
      setCameraOn(true);
      void refreshDevices();

      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }
    } catch {
      if (mountedRef.current) {
        stopStream();
        setPermissionState('denied');
        setCameraOn(false);
      }
    } finally {
      if (mountedRef.current) {
        setRequestingCamera(false);
      }
    }
  };

  const handleToggleCamera = async () => {
    if (requestingCamera) return;
    if (cameraOn) {
      stopStream();
      setCameraOn(false);
      return;
    }
    await startCameraWithDevice(selectedVideoDeviceId || undefined);
  };

  const handleCameraSelectChange = async (nextDeviceId: string) => {
    onSelectVideoDevice(nextDeviceId);
    if (cameraOn) {
      await startCameraWithDevice(nextDeviceId || undefined);
    }
  };

  const handleJoin = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    if (room.ended_at) {
      setError('This session has ended.');
      return;
    }

    if (room.is_locked) {
      setError('This room is currently locked by the host.');
      return;
    }

    const trimmedName = displayName.trim().slice(0, 50);
    if (!trimmedName) {
      setError('Enter your display name to join.');
      return;
    }

    if (room.has_access_code && !accessCode.trim()) {
      setError('Enter the room passcode provided by your host.');
      return;
    }

    const keepCameraOn = cameraOn;
    setIsConnecting(true);
    stopStream();

    const startTime = Date.now();
    let createdParticipant: Participant | null = null;

    if (isSupabaseConfigured) {
      const { data, error: joinError } = await supabase.rpc('join_room_participant', {
        p_room_id: room.id,
        p_display_name: trimmedName,
        p_access_code: room.has_access_code ? accessCode.trim() : null,
      });

      if (joinError) {
        setIsConnecting(false);
        const msg = joinError.message || 'Could not join the room.';
        setError(msg.replace(/^ERROR:\s*/i, ''));
        return;
      }

      const row = Array.isArray(data) ? (data[0] as Participant | undefined) : (data as Participant | null);
      if (!row) {
        setIsConnecting(false);
        setError('Could not join the room right now.');
        return;
      }
      createdParticipant = row;
    } else {
      if (room.has_access_code && !verifyDemoAccessCode(room.slug, accessCode)) {
        setIsConnecting(false);
        setError('Invalid room access code.');
        return;
      }
      createdParticipant = insertDemoParticipant(room.slug, {
        room_id: room.id,
        display_name: trimmedName,
        role: 'attendee',
        is_muted: true,
        hand_raised: false,
      });
    }

    const elapsed = Date.now() - startTime;
    const remaining = Math.max(0, 700 - elapsed);
    joinTimerRef.current = window.setTimeout(() => {
      joinTimerRef.current = null;
      if (createdParticipant) {
        onJoinComplete(createdParticipant, keepCameraOn);
      }
    }, remaining);
  };

  const formattedSchedule = useMemo(() => {
    if (!room.scheduled_at) return null;
    try {
      return new Date(room.scheduled_at).toLocaleString([], {
        dateStyle: 'medium',
        timeStyle: 'short',
      });
    } catch {
      return null;
    }
  }, [room.scheduled_at]);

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
          {/* Left: Camera Preview & Device Selector */}
          <div className="lg:col-span-7 space-y-3">
            <div className="relative aspect-video w-full rounded-2xl bg-[#141619] border border-white/[0.08] overflow-hidden flex items-center justify-center">
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                className={`w-full h-full object-cover scale-x-[-1] ${
                  cameraOn ? 'block' : 'hidden'
                }`}
              />

              {!cameraOn && (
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
                    {permissionState === 'denied' ? 'Camera permission blocked' : 'Camera is off'}
                  </p>
                  <p className="text-xs text-[#64748B] mt-1 max-w-xs">
                    {permissionState === 'denied'
                      ? 'Allow camera access in your browser address bar, or join without video.'
                      : 'Tap the camera button below to preview your video.'}
                  </p>
                </div>
              )}

              {/* Top-left status pill */}
              {room.ended_at ? (
                <div className="absolute top-3 left-3 flex items-center gap-1.5 bg-[#0B0C0E]/80 backdrop-blur-md px-2.5 py-1 rounded-full border border-white/[0.08]">
                  <span className="text-[10px] font-medium uppercase tracking-wider text-[#94A3B8]">
                    Session Ended
                  </span>
                </div>
              ) : room.is_live ? (
                <div className="absolute top-3 left-3 flex items-center gap-1.5 bg-[#0B0C0E]/75 backdrop-blur-md px-2.5 py-1 rounded-full border border-white/[0.08]">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#EF4444] animate-pulse" />
                  <span className="text-[10px] font-semibold tracking-wider uppercase text-[#F8FAFC]">
                    LIVE
                  </span>
                </div>
              ) : null}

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
                  disabled={requestingCamera}
                  onClick={() => void handleToggleCamera()}
                  title={cameraOn ? 'Turn off camera' : 'Turn on camera'}
                  aria-label={cameraOn ? 'Turn off camera' : 'Turn on camera'}
                  className={`min-w-[44px] min-h-[44px] rounded-full flex items-center justify-center border transition-all duration-150 ease-out active:scale-[0.98] ${
                    cameraOn
                      ? 'bg-[#2563EB] border-[#2563EB] text-[#F8FAFC] hover:bg-[#1D4ED8]'
                      : 'bg-[#141619]/80 backdrop-blur-xl border-white/[0.08] text-[#F8FAFC] hover:bg-[#23272E]'
                  }`}
                >
                  {requestingCamera ? (
                    <Loader2 className="w-4 h-4 animate-spin" strokeWidth={1.75} />
                  ) : cameraOn ? (
                    <Camera className="w-4 h-4" strokeWidth={1.75} />
                  ) : (
                    <CameraOff className="w-4 h-4" strokeWidth={1.75} />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setShowDevices((prev) => !prev)}
                  title="Audio & video devices"
                  aria-label="Select audio and video devices"
                  className={`min-w-[44px] min-h-[44px] rounded-full flex items-center justify-center border transition-all duration-150 ease-out active:scale-[0.98] ${
                    showDevices
                      ? 'bg-[#2563EB] border-[#2563EB] text-[#F8FAFC]'
                      : 'bg-[#141619]/80 backdrop-blur-xl border-white/[0.08] text-[#F8FAFC] hover:bg-[#23272E]'
                  }`}
                >
                  <Settings2 className="w-4 h-4" strokeWidth={1.75} />
                </button>
              </div>
            </div>

            {/* Expandable Camera & Mic Selector */}
            {showDevices && (
              <div className="rounded-xl bg-[#141619] border border-white/[0.08] p-3.5 grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="camera-select" className="block text-[11px] text-[#94A3B8] mb-1">
                    Camera
                  </label>
                  <select
                    id="camera-select"
                    value={selectedVideoDeviceId}
                    onChange={(e) => void handleCameraSelectChange(e.target.value)}
                    className="w-full h-9 rounded-lg bg-[#1C1F24] border border-white/[0.08] px-2.5 text-xs text-[#F8FAFC] focus:outline-none"
                  >
                    <option value="">Default Camera</option>
                    {videoDevices.map((d, i) => (
                      <option key={d.deviceId || i} value={d.deviceId}>
                        {d.label || `Camera ${i + 1}`}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="mic-select" className="block text-[11px] text-[#94A3B8] mb-1">
                    Microphone
                  </label>
                  <select
                    id="mic-select"
                    value={selectedAudioId}
                    onChange={(e) => setSelectedAudioId(e.target.value)}
                    className="w-full h-9 rounded-lg bg-[#1C1F24] border border-white/[0.08] px-2.5 text-xs text-[#F8FAFC] focus:outline-none"
                  >
                    <option value="">Default Microphone</option>
                    {audioDevices.map((d, i) => (
                      <option key={d.deviceId || i} value={d.deviceId}>
                        {d.label || `Microphone ${i + 1}`}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}
          </div>

          {/* Right: Join Card */}
          <div className="lg:col-span-5 rounded-2xl bg-[#141619] border border-white/[0.08] p-5 sm:p-6 space-y-5">
            <div className="space-y-1.5">
              <h1 className="text-lg sm:text-xl font-semibold tracking-[-0.02em] leading-snug text-[#F8FAFC]">
                {room.title}
              </h1>
              {formattedSchedule ? (
                <p className="text-xs text-[#94A3B8] flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5 text-[#64748B]" strokeWidth={1.75} />
                  <span>Scheduled: {formattedSchedule}</span>
                </p>
              ) : (
                <p className="text-xs text-[#64748B]">
                  {room.ended_at
                    ? 'This session has concluded'
                    : room.is_locked
                    ? 'Room is currently locked by the host'
                    : 'Ready to join the session'}
                </p>
              )}
            </div>

            {/* Minimalist Avatar Stack + Live Count Pill */}
            {!room.ended_at && (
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
                  in this session
                </p>
              </div>
            )}

            <form onSubmit={handleJoin} className="space-y-3.5">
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
                  disabled={isConnecting || Boolean(room.ended_at) || Boolean(room.is_locked)}
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Enter your name"
                  maxLength={50}
                  className="w-full min-h-[44px] rounded-xl bg-[#1C1F24] hover:bg-[#23272E] disabled:opacity-50 border border-white/[0.08] px-3.5 py-2.5 text-sm text-[#F8FAFC] placeholder:text-[#64748B] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/60 transition-colors duration-150 ease-out"
                />
              </div>

              {room.has_access_code && (
                <div>
                  <label
                    htmlFor="room-passcode"
                    className="block text-xs font-medium text-[#94A3B8] mb-1.5"
                  >
                    Room Passcode
                  </label>
                  <div className="relative">
                    <KeyRound
                      className="w-4 h-4 text-[#64748B] absolute left-3.5 top-1/2 -translate-y-1/2"
                      strokeWidth={1.75}
                    />
                    <input
                      id="room-passcode"
                      type="password"
                      required
                      disabled={isConnecting || Boolean(room.ended_at) || Boolean(room.is_locked)}
                      value={accessCode}
                      onChange={(e) => setAccessCode(e.target.value)}
                      placeholder="Enter passcode"
                      maxLength={24}
                      className="w-full min-h-[44px] rounded-xl bg-[#1C1F24] hover:bg-[#23272E] disabled:opacity-50 border border-white/[0.08] pl-10 pr-3.5 py-2.5 text-sm text-[#F8FAFC] placeholder:text-[#64748B] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/60 transition-colors duration-150 ease-out"
                    />
                  </div>
                </div>
              )}

              {error && (
                <p className="text-xs text-[#EF4444] bg-[#EF4444]/10 border border-[#EF4444]/20 rounded-xl px-3 py-2">
                  {error}
                </p>
              )}

              <button
                type="submit"
                disabled={isConnecting || Boolean(room.ended_at) || Boolean(room.is_locked)}
                className="w-full min-h-[44px] rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-45 text-[#F8FAFC] font-medium py-2.5 px-5 text-sm transition-all duration-150 ease-out active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/60 flex items-center justify-center gap-2"
              >
                {isConnecting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" strokeWidth={1.75} />
                    <span>Connecting...</span>
                  </>
                ) : room.ended_at ? (
                  <span>Session Ended</span>
                ) : room.is_locked ? (
                  <span>Room Locked</span>
                ) : (
                  <span>Join Now</span>
                )}
              </button>

              <p className="text-[11px] text-center text-[#64748B] flex items-center justify-center gap-1.5">
                <Lock className="w-3 h-3" strokeWidth={1.75} />
                <span>
                  {room.mic_allowed
                    ? 'Joined muted — you can unmute inside the room'
                    : 'Microphones are managed by the host'}
                </span>
              </p>
            </form>
          </div>
        </div>
      </main>
    </div>
  );
}
