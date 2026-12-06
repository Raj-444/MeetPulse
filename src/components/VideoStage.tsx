import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import Hls from 'hls.js';
import { Maximize2, Monitor, Pin, Radio, Volume2, VolumeX } from 'lucide-react';
import type { PinnedBannerData } from '../types/database';
import type { BroadcastMediaMode } from '../hooks/useStageBroadcast';
import {
  getAvatarColor,
  getInitials,
  getLobbyRosterPreview,
} from '../utils/rosterDirectory';
import { sanitizeHttpsUrl } from '../utils/urlValidation';
import PinnedBanner from './PinnedBanner';
import FloatingReactions, { type FloatingEmojiItem } from './FloatingReactions';

interface VideoStageProps {
  roomId: string;
  roomTitle: string;
  streamUrl: string | null;
  isLive: boolean;
  syncedCount: number;
  pinnedBanner: PinnedBannerData | null;
  bannerDismissed: boolean;
  onDismissBanner: () => void;
  reactions: FloatingEmojiItem[];
  localCameraOn: boolean;
  localDisplayName: string;
  selectedVideoDeviceId?: string;
  spotlightName?: string | null;
  pollOverlay?: ReactNode;
  liveHostStream?: MediaStream | null;
  liveHostMode?: BroadcastMediaMode;
}

function isHlsUrl(url: string): boolean {
  return /\.m3u8(\?.*)?$/i.test(url.trim());
}

function toCleanEmbedUrl(rawUrl: string): string | null {
  const safe = sanitizeHttpsUrl(rawUrl);
  if (!safe) return null;

  try {
    const parsed = new URL(safe);

    if (parsed.hostname.includes('youtube.com') || parsed.hostname.includes('youtu.be')) {
      let videoId = '';
      if (parsed.hostname.includes('youtu.be')) {
        videoId = parsed.pathname.replace('/', '');
      } else if (parsed.pathname.startsWith('/embed/')) {
        videoId = parsed.pathname.replace('/embed/', '').split('/')[0];
      } else if (parsed.pathname.startsWith('/live/')) {
        videoId = parsed.pathname.replace('/live/', '').split('/')[0];
      } else {
        videoId = parsed.searchParams.get('v') || '';
      }

      if (videoId && /^[a-zA-Z0-9_-]{6,20}$/.test(videoId)) {
        const embed = new URL(`https://www.youtube-nocookie.com/embed/${videoId}`);
        embed.searchParams.set('autoplay', '1');
        embed.searchParams.set('mute', '1');
        embed.searchParams.set('controls', '0');
        embed.searchParams.set('modestbranding', '1');
        embed.searchParams.set('rel', '0');
        embed.searchParams.set('iv_load_policy', '3');
        embed.searchParams.set('playsinline', '1');
        embed.searchParams.set('disablekb', '1');
        return embed.toString();
      }
    }

    return parsed.toString();
  } catch {
    return null;
  }
}

export default function VideoStage({
  roomId,
  roomTitle,
  streamUrl,
  isLive,
  syncedCount,
  pinnedBanner,
  bannerDismissed,
  onDismissBanner,
  reactions,
  localCameraOn,
  localDisplayName,
  selectedVideoDeviceId,
  spotlightName,
  pollOverlay,
  liveHostStream,
  liveHostMode = 'screen',
}: VideoStageProps) {
  const stageContainerRef = useRef<HTMLDivElement | null>(null);
  const liveWebrtcVideoRef = useRef<HTMLVideoElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const selfVideoRef = useRef<HTMLVideoElement | null>(null);
  const selfStreamRef = useRef<MediaStream | null>(null);

  const [isMuted, setIsMuted] = useState(true);
  const [webrtcMuted, setWebrtcMuted] = useState(false);
  const [hlsError, setHlsError] = useState<string | null>(null);

  const overflowCount = Math.max(0, syncedCount - 3);
  const miniAvatarNames = useMemo(() => getLobbyRosterPreview(roomId).slice(0, 3), [roomId]);

  const safeStreamUrl = useMemo(() => sanitizeHttpsUrl(streamUrl), [streamUrl]);
  const useHls = Boolean(!liveHostStream && safeStreamUrl && isHlsUrl(safeStreamUrl));
  const cleanEmbedUrl = useMemo(
    () => (!liveHostStream && safeStreamUrl && !useHls ? toCleanEmbedUrl(safeStreamUrl) : null),
    [liveHostStream, safeStreamUrl, useHls]
  );

  // Attach incoming Host Screen Share / Live Camera WebRTC stream
  useEffect(() => {
    const el = liveWebrtcVideoRef.current;
    if (!el || !liveHostStream) return;

    el.srcObject = liveHostStream;
    const hasAudio = liveHostStream.getAudioTracks().length > 0;

    const startPlay = async () => {
      if (hasAudio) {
        try {
          el.muted = false;
          setWebrtcMuted(false);
          await el.play();
          return;
        } catch {
          // Autoplay with sound blocked by browser — fall back to muted with Unmute pill
        }
      }
      el.muted = true;
      setWebrtcMuted(hasAudio);
      await el.play().catch(() => {});
    };

    void startPlay();

    return () => {
      el.srcObject = null;
    };
  }, [liveHostStream]);

  // HLS playback lifecycle with strict cleanup
  useEffect(() => {
    if (!useHls || !safeStreamUrl || !videoRef.current) return;

    const videoEl = videoRef.current;
    let hlsInstance: Hls | null = null;
    setHlsError(null);

    if (Hls.isSupported()) {
      hlsInstance = new Hls({
        enableWorker: true,
        lowLatencyMode: true,
      });
      hlsInstance.loadSource(safeStreamUrl);
      hlsInstance.attachMedia(videoEl);
      hlsInstance.on(Hls.Events.MANIFEST_PARSED, () => {
        void videoEl.play().catch(() => {});
      });
      hlsInstance.on(Hls.Events.ERROR, (_event, data) => {
        if (data.fatal) {
          setHlsError('Stream signal interrupted. Attempting to reconnect...');
          if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
            hlsInstance?.startLoad();
          } else if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
            hlsInstance?.recoverMediaError();
          }
        }
      });
    } else if (videoEl.canPlayType('application/vnd.apple.mpegurl')) {
      videoEl.src = safeStreamUrl;
      void videoEl.play().catch(() => {});
    } else {
      setHlsError('HLS playback is not supported in this browser.');
    }

    return () => {
      if (hlsInstance) {
        hlsInstance.destroy();
        hlsInstance = null;
      }
      videoEl.removeAttribute('src');
      videoEl.load();
    };
  }, [safeStreamUrl, useHls]);

  // Local self-view camera PiP
  useEffect(() => {
    let cancelled = false;

    const stopSelfStream = () => {
      if (selfStreamRef.current) {
        selfStreamRef.current.getTracks().forEach((t) => t.stop());
        selfStreamRef.current = null;
      }
    };

    if (!localCameraOn) {
      stopSelfStream();
      if (selfVideoRef.current) {
        selfVideoRef.current.srcObject = null;
      }
      return;
    }

    const startSelfCamera = async () => {
      if (!navigator.mediaDevices?.getUserMedia) return;
      try {
        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: selectedVideoDeviceId
              ? { deviceId: { exact: selectedVideoDeviceId }, width: { ideal: 320 }, height: { ideal: 180 } }
              : { facingMode: 'user', width: { ideal: 320 }, height: { ideal: 180 } },
            audio: false,
          });
        } catch {
          stream = await navigator.mediaDevices.getUserMedia({
            video: true,
            audio: false,
          });
        }
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        selfStreamRef.current = stream;
        if (selfVideoRef.current) {
          selfVideoRef.current.srcObject = stream;
          await selfVideoRef.current.play().catch(() => {});
        }
      } catch {
        // Ignore if user denied camera
      }
    };

    void startSelfCamera();

    return () => {
      cancelled = true;
      stopSelfStream();
    };
  }, [localCameraOn, selectedVideoDeviceId]);

  const toggleHlsAudio = () => {
    if (!videoRef.current) return;
    const nextMuted = !isMuted;
    videoRef.current.muted = nextMuted;
    setIsMuted(nextMuted);
    if (!nextMuted) {
      void videoRef.current.play().catch(() => {});
    }
  };

  const toggleWebrtcAudio = () => {
    if (!liveWebrtcVideoRef.current) return;
    const next = !webrtcMuted;
    liveWebrtcVideoRef.current.muted = next;
    setWebrtcMuted(next);
    if (!next) {
      void liveWebrtcVideoRef.current.play().catch(() => {});
    }
  };

  const handleFullscreen = () => {
    const el = stageContainerRef.current;
    if (!el) return;
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {});
    } else if (el.requestFullscreen) {
      void el.requestFullscreen().catch(() => {});
    }
  };

  const hasWebrtcAudio = Boolean(liveHostStream && liveHostStream.getAudioTracks().length > 0);

  return (
    <div
      className="flex-1 relative flex items-center justify-center p-2 sm:p-4 overflow-hidden select-none"
      onContextMenu={(e) => e.preventDefault()}
    >
      {/* 16:9 Centered Video Stage Container */}
      <div
        ref={stageContainerRef}
        className="relative w-full max-w-6xl aspect-video max-h-full rounded-2xl bg-[#141619] border border-white/[0.08] overflow-hidden flex items-center justify-center"
        onContextMenu={(e) => e.preventDefault()}
      >
        {liveHostStream ? (
          <>
            <video
              ref={liveWebrtcVideoRef}
              autoPlay
              playsInline
              controlsList="nodownload noplaybackrate"
              disablePictureInPicture
              onContextMenu={(e) => e.preventDefault()}
              className={`w-full h-full bg-black ${
                liveHostMode === 'screen' ? 'object-contain' : 'object-cover'
              }`}
            />
            <div className="absolute top-3 right-3 z-20 flex items-center gap-1.5">
              {hasWebrtcAudio && (
                <button
                  type="button"
                  onClick={toggleWebrtcAudio}
                  className="flex items-center gap-1.5 rounded-full bg-[#141619]/80 hover:bg-[#1C1F24] backdrop-blur-xl border border-white/[0.08] px-3 py-1.5 text-xs font-medium text-[#F8FAFC] transition-colors duration-150 active:scale-[0.98]"
                >
                  {webrtcMuted ? (
                    <>
                      <VolumeX className="w-3.5 h-3.5 text-[#94A3B8]" strokeWidth={1.75} />
                      <span>Unmute</span>
                    </>
                  ) : (
                    <>
                      <Volume2 className="w-3.5 h-3.5 text-[#10B981]" strokeWidth={1.75} />
                      <span>Audio on</span>
                    </>
                  )}
                </button>
              )}
              <button
                type="button"
                onClick={handleFullscreen}
                title="Toggle fullscreen"
                aria-label="Toggle fullscreen"
                className="w-8 h-8 rounded-full bg-[#141619]/80 hover:bg-[#1C1F24] backdrop-blur-xl border border-white/[0.08] text-[#F8FAFC] flex items-center justify-center transition-colors duration-150 active:scale-[0.98]"
              >
                <Maximize2 className="w-3.5 h-3.5" strokeWidth={1.75} />
              </button>
            </div>
          </>
        ) : useHls ? (
          <>
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted={isMuted}
              controlsList="nodownload noplaybackrate"
              disablePictureInPicture
              onContextMenu={(e) => e.preventDefault()}
              className="w-full h-full object-cover bg-black"
            />
            <div className="absolute top-3 right-3 z-20 flex items-center gap-1.5">
              <button
                type="button"
                onClick={toggleHlsAudio}
                className="flex items-center gap-1.5 rounded-full bg-[#141619]/80 hover:bg-[#1C1F24] backdrop-blur-xl border border-white/[0.08] px-3 py-1.5 text-xs font-medium text-[#F8FAFC] transition-colors duration-150 ease-out active:scale-[0.98]"
              >
                {isMuted ? (
                  <>
                    <VolumeX className="w-3.5 h-3.5 text-[#94A3B8]" strokeWidth={1.75} />
                    <span>Unmute</span>
                  </>
                ) : (
                  <>
                    <Volume2 className="w-3.5 h-3.5 text-[#10B981]" strokeWidth={1.75} />
                    <span>Audio on</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={handleFullscreen}
                title="Toggle fullscreen"
                aria-label="Toggle fullscreen"
                className="w-8 h-8 rounded-full bg-[#141619]/80 hover:bg-[#1C1F24] backdrop-blur-xl border border-white/[0.08] text-[#F8FAFC] flex items-center justify-center transition-colors duration-150 active:scale-[0.98]"
              >
                <Maximize2 className="w-3.5 h-3.5" strokeWidth={1.75} />
              </button>
            </div>
            {hlsError && (
              <div className="absolute inset-0 bg-black/75 flex items-center justify-center p-4 text-center">
                <p className="text-xs sm:text-sm text-[#94A3B8]">{hlsError}</p>
              </div>
            )}
          </>
        ) : cleanEmbedUrl ? (
          <div className="relative w-full h-full overflow-hidden bg-black">
            <iframe
              src={cleanEmbedUrl}
              title={roomTitle}
              allow="autoplay; fullscreen; encrypted-media; picture-in-picture"
              allowFullScreen
              className="w-full h-full border-0 pointer-events-auto"
              referrerPolicy="no-referrer"
            />
            <div
              className="absolute inset-x-0 top-0 h-14 z-10"
              onContextMenu={(e) => e.preventDefault()}
            />
            <div
              className="absolute right-0 bottom-0 w-36 h-12 z-10"
              onContextMenu={(e) => e.preventDefault()}
            />
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center text-center px-6 py-8">
            <div className="w-16 h-16 rounded-2xl bg-[#1C1F24] border border-white/[0.08] flex items-center justify-center mb-4">
              <Radio className="w-7 h-7 text-[#10B981]" strokeWidth={1.75} />
            </div>
            <p className="text-sm sm:text-base font-semibold tracking-[-0.02em] text-[#F8FAFC]">
              {roomTitle}
            </p>
            <p className="text-xs text-[#94A3B8] mt-1 max-w-sm">
              {isLive ? 'Host broadcast is active.' : 'Waiting for the host to start.'}
            </p>
          </div>
        )}

        {/* Host & Spotlight speaker badges (top-left inside stage) */}
        <div className="absolute top-3 left-3 z-20 flex items-center gap-2 flex-wrap">
          <div className="flex items-center gap-2 rounded-full bg-[#141619]/80 backdrop-blur-xl border border-white/[0.08] px-3 py-1">
            <span className="w-1.5 h-1.5 rounded-full bg-[#10B981]" />
            {liveHostStream && liveHostMode === 'screen' ? (
              <span className="text-xs font-medium text-[#F8FAFC] flex items-center gap-1.5">
                <Monitor className="w-3.5 h-3.5 text-[#10B981]" strokeWidth={1.75} />
                <span>Host Screen</span>
              </span>
            ) : (
              <span className="text-xs font-medium text-[#F8FAFC]">Host</span>
            )}
          </div>
          {spotlightName && (
            <div className="flex items-center gap-1.5 rounded-full bg-[#2563EB]/20 backdrop-blur-xl border border-[#2563EB]/40 px-2.5 py-1 text-xs font-medium text-[#60A5FA]">
              <Pin className="w-3 h-3" strokeWidth={1.75} />
              <span>{spotlightName}</span>
            </div>
          )}
        </div>

        {/* Live Poll / MCQ Overlay */}
        {pollOverlay}

        {/* Self-view PiP tile when user camera is enabled */}
        {localCameraOn && (
          <div className="block absolute top-12 sm:top-14 right-3 z-20 w-24 sm:w-36 aspect-video rounded-xl overflow-hidden bg-[#0B0C0E] border border-white/[0.08]">
            <video
              ref={selfVideoRef}
              autoPlay
              playsInline
              muted
              className="w-full h-full object-cover scale-x-[-1]"
            />
            <span className="absolute bottom-1 left-1.5 text-[9px] sm:text-[10px] font-medium bg-[#0B0C0E]/75 backdrop-blur-md text-[#F8FAFC] px-1.5 py-0.5 rounded truncate max-w-[calc(100%-0.75rem)]">
              {localDisplayName}
            </span>
          </div>
        )}

        {/* Compact "+N" overflow tile (bottom-right) */}
        <div className="absolute right-3 bottom-3 sm:right-4 sm:bottom-4 z-20 flex items-center gap-2 rounded-full bg-[#141619]/80 backdrop-blur-xl border border-white/[0.08] px-2.5 py-1.5">
          <div className="flex -space-x-1.5">
            {miniAvatarNames.map((name) => (
              <div
                key={name}
                className="w-6 h-6 rounded-full border border-[#141619] flex items-center justify-center text-[9px] font-medium text-[#E2E8F0]"
                style={{ backgroundColor: getAvatarColor(name) }}
              >
                {getInitials(name)}
              </div>
            ))}
          </div>
          <span className="text-[11px] font-medium text-[#F8FAFC] tabular-nums whitespace-nowrap pr-0.5">
            +{overflowCount}
          </span>
        </div>

        {/* Floating Dismissible Pinned Banner (bottom-left) */}
        {pinnedBanner && !bannerDismissed && (
          <PinnedBanner banner={pinnedBanner} onDismiss={onDismissBanner} />
        )}

        {/* Floating Emoji Reactions Overlay */}
        <FloatingReactions items={reactions} />
      </div>
    </div>
  );
}
