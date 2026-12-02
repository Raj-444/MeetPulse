import { useEffect, useMemo, useRef, useState } from 'react';
import Hls from 'hls.js';
import { Radio, Volume2, VolumeX } from 'lucide-react';
import type { PinnedBannerData } from '../types/database';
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
}

function isHlsUrl(url: string): boolean {
  return /\.m3u8(\?.*)?$/i.test(url.trim());
}

function toCleanEmbedUrl(rawUrl: string): string | null {
  const safe = sanitizeHttpsUrl(rawUrl);
  if (!safe) return null;

  try {
    const parsed = new URL(safe);

    // Convert standard YouTube watch/short links into clean, minimal-branding embed links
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
}: VideoStageProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const selfVideoRef = useRef<HTMLVideoElement | null>(null);
  const selfStreamRef = useRef<MediaStream | null>(null);

  const [isMuted, setIsMuted] = useState(true);
  const [hlsError, setHlsError] = useState<string | null>(null);

  const overflowCount = Math.max(0, syncedCount - 3);
  const miniAvatarNames = useMemo(() => getLobbyRosterPreview(roomId).slice(0, 3), [roomId]);

  const safeStreamUrl = useMemo(() => sanitizeHttpsUrl(streamUrl), [streamUrl]);
  const useHls = Boolean(safeStreamUrl && isHlsUrl(safeStreamUrl));
  const cleanEmbedUrl = useMemo(
    () => (safeStreamUrl && !useHls ? toCleanEmbedUrl(safeStreamUrl) : null),
    [safeStreamUrl, useHls]
  );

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
        void videoEl.play().catch(() => {
          // Autoplay blocked until user interaction
        });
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
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'user', width: { ideal: 320 }, height: { ideal: 180 } },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        selfStreamRef.current = stream;
        if (selfVideoRef.current) {
          selfVideoRef.current.srcObject = stream;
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
  }, [localCameraOn]);

  const toggleAudio = () => {
    if (!videoRef.current) return;
    const nextMuted = !isMuted;
    videoRef.current.muted = nextMuted;
    setIsMuted(nextMuted);
    if (!nextMuted) {
      void videoRef.current.play().catch(() => {});
    }
  };

  return (
    <div
      className="flex-1 relative flex items-center justify-center p-2 sm:p-4 overflow-hidden select-none"
      onContextMenu={(e) => e.preventDefault()}
    >
      {/* 16:9 Centered Video Stage Container */}
      <div
        className="relative w-full max-w-6xl aspect-video max-h-full rounded-2xl bg-[#181a1f] border border-[#2c2f36] overflow-hidden shadow-2xl flex items-center justify-center"
        onContextMenu={(e) => e.preventDefault()}
      >
        {useHls ? (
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
            {/* Unmute prompt button for HLS */}
            <button
              type="button"
              onClick={toggleAudio}
              className="absolute top-3 right-3 z-20 flex items-center gap-1.5 rounded-full bg-black/65 hover:bg-black/80 backdrop-blur-md border border-white/15 px-3 py-1.5 text-xs font-medium text-white transition-colors"
            >
              {isMuted ? (
                <>
                  <VolumeX className="w-3.5 h-3.5 text-amber-400" />
                  <span>Tap to unmute</span>
                </>
              ) : (
                <>
                  <Volume2 className="w-3.5 h-3.5 text-[#10b981]" />
                  <span>Audio on</span>
                </>
              )}
            </button>
            {hlsError && (
              <div className="absolute inset-0 bg-black/75 flex items-center justify-center p-4 text-center">
                <p className="text-xs sm:text-sm text-[#94a3b8]">{hlsError}</p>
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
            {/* Zero-branding protective masks preventing third-party title/watermark clicks */}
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
          /* Clean Host Stage Standby when no stream URL is configured */
          <div className="flex flex-col items-center justify-center text-center px-6 py-8">
            <div className="w-20 h-20 rounded-full bg-[#10b981]/15 border border-[#10b981]/40 flex items-center justify-center mb-4">
              <Radio className="w-9 h-9 text-[#10b981] animate-pulse" />
            </div>
            <p className="text-base sm:text-lg font-semibold text-[#f8fafc]">{roomTitle}</p>
            <p className="text-xs sm:text-sm text-[#94a3b8] mt-1 max-w-md">
              {isLive
                ? 'Host broadcast is live. Audio & presentation feed is active.'
                : 'Waiting for the host to start the broadcast.'}
            </p>
          </div>
        )}

        {/* Host speaker nameplate (top-left inside stage) */}
        <div className="absolute top-3 left-3 z-20 flex items-center gap-2 rounded-full bg-black/55 backdrop-blur-md border border-white/10 px-3 py-1">
          <span className="w-2 h-2 rounded-full bg-[#10b981]" />
          <span className="text-xs font-medium text-white">Host</span>
        </div>

        {/* Self-view PiP tile when user camera is enabled */}
        {localCameraOn && (
          <div className="hidden sm:block absolute top-14 right-3 z-20 w-36 aspect-video rounded-xl overflow-hidden bg-[#111315] border border-[#2c2f36] shadow-xl">
            <video
              ref={selfVideoRef}
              autoPlay
              playsInline
              muted
              className="w-full h-full object-cover scale-x-[-1]"
            />
            <span className="absolute bottom-1 left-1.5 text-[10px] font-medium bg-black/60 text-white px-1.5 py-0.5 rounded">
              {localDisplayName} (You)
            </span>
          </div>
        )}

        {/* Google Meet-style compact "+N others" overflow tile (bottom-right) */}
        <div className="absolute right-3 bottom-3 sm:right-4 sm:bottom-4 z-20 flex items-center gap-2.5 rounded-2xl bg-[#1e2024]/90 backdrop-blur-md border border-[#2c2f36] px-3 py-2 shadow-xl">
          <div className="flex -space-x-2">
            {miniAvatarNames.map((name) => (
              <div
                key={name}
                className="w-7 h-7 rounded-full border-2 border-[#1e2024] flex items-center justify-center text-[10px] font-semibold text-white"
                style={{ backgroundColor: getAvatarColor(name) }}
              >
                {getInitials(name)}
              </div>
            ))}
          </div>
          <span className="text-xs font-semibold text-[#f8fafc] tabular-nums whitespace-nowrap">
            +{overflowCount} others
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
