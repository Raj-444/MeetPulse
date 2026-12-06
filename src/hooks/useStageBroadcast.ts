import { useCallback, useEffect, useRef, useState } from 'react';
import type { RealtimeChannel } from '@supabase/supabase-js';

export type BroadcastMediaMode = 'screen' | 'camera';

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun.cloudflare.com:3478' },
  ],
};

interface SignalAnnouncePayload {
  hostId: string;
  active: boolean;
  mode: BroadcastMediaMode;
}

interface SignalRequestPayload {
  viewerId: string;
  targetHostId: string;
}

interface SignalSdpPayload {
  senderId: string;
  targetId: string;
  sdp: RTCSessionDescriptionInit;
  mode?: BroadcastMediaMode;
}

interface SignalIcePayload {
  senderId: string;
  targetId: string;
  candidate: RTCIceCandidateInit;
}

/**
 * Host-side WebRTC broadcaster for Screen Share (Entire Screen / Window / Tab + Audio)
 * and optional Host Live Camera + Microphone.
 */
export function useHostStageBroadcaster() {
  const [isSharing, setIsSharing] = useState(false);
  const [shareMode, setShareMode] = useState<BroadcastMediaMode>('screen');
  const [hostMicOn, setHostMicOn] = useState(true);
  const [shareError, setShareError] = useState<string | null>(null);
  const [viewerCount, setViewerCount] = useState(0);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);

  const hostIdRef = useRef<string>(
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? `host-${crypto.randomUUID()}`
      : `host-${Math.random().toString(36).slice(2)}`
  );

  const streamRef = useRef<MediaStream | null>(null);
  const rawTracksRef = useRef<MediaStreamTrack[]>([]);
  const micTracksRef = useRef<MediaStreamTrack[]>([]);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const hostMicOnRef = useRef(true);
  const modeRef = useRef<BroadcastMediaMode>('screen');
  const channelRef = useRef<RealtimeChannel | null>(null);

  const peersRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const pendingIceRef = useRef<Map<string, RTCIceCandidateInit[]>>(new Map());

  const closePeer = useCallback((viewerId: string) => {
    const pc = peersRef.current.get(viewerId);
    if (pc) {
      pc.onicecandidate = null;
      pc.onconnectionstatechange = null;
      pc.close();
      peersRef.current.delete(viewerId);
    }
    pendingIceRef.current.delete(viewerId);
    setViewerCount(peersRef.current.size);
  }, []);

  const closeAllPeers = useCallback(() => {
    for (const [, pc] of peersRef.current) {
      pc.onicecandidate = null;
      pc.onconnectionstatechange = null;
      pc.close();
    }
    peersRef.current.clear();
    pendingIceRef.current.clear();
    setViewerCount(0);
  }, []);

  const releaseCaptureHardware = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => {
        track.onended = null;
        track.stop();
      });
      streamRef.current = null;
    }
    rawTracksRef.current.forEach((track) => {
      track.onended = null;
      track.stop();
    });
    rawTracksRef.current = [];
    micTracksRef.current = [];
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
  }, []);

  const toggleHostMic = useCallback(() => {
    const next = !hostMicOnRef.current;
    hostMicOnRef.current = next;
    setHostMicOn(next);
    micTracksRef.current.forEach((t) => {
      t.enabled = next;
    });
  }, []);

  const stopSharing = useCallback(() => {
    releaseCaptureHardware();
    closeAllPeers();
    setLocalStream(null);
    setIsSharing(false);

    const ch = channelRef.current;
    if (ch) {
      void ch.send({
        type: 'broadcast',
        event: 'stage:announce',
        payload: {
          hostId: hostIdRef.current,
          active: false,
          mode: modeRef.current,
        } satisfies SignalAnnouncePayload,
      });
      void ch.track({
        role: 'host-studio',
        is_presenting: false,
        presenter_id: hostIdRef.current,
      });
    }
  }, [closeAllPeers, releaseCaptureHardware]);

  const connectToViewer = useCallback(
    async (viewerId: string) => {
      const stream = streamRef.current;
      const ch = channelRef.current;
      if (!stream || !ch) return;

      closePeer(viewerId);

      const pc = new RTCPeerConnection(RTC_CONFIG);
      peersRef.current.set(viewerId, pc);
      pendingIceRef.current.set(viewerId, []);
      setViewerCount(peersRef.current.size);

      stream.getTracks().forEach((track) => {
        pc.addTrack(track, stream);
      });

      pc.onicecandidate = (e) => {
        if (e.candidate && channelRef.current) {
          void channelRef.current.send({
            type: 'broadcast',
            event: 'stage:ice',
            payload: {
              senderId: hostIdRef.current,
              targetId: viewerId,
              candidate: e.candidate.toJSON(),
            } satisfies SignalIcePayload,
          });
        }
      };

      pc.onconnectionstatechange = () => {
        if (
          pc.connectionState === 'failed' ||
          pc.connectionState === 'closed' ||
          pc.connectionState === 'disconnected'
        ) {
          closePeer(viewerId);
        }
      };

      try {
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);

        await ch.send({
          type: 'broadcast',
          event: 'stage:offer',
          payload: {
            senderId: hostIdRef.current,
            targetId: viewerId,
            sdp: offer,
            mode: modeRef.current,
          } satisfies SignalSdpPayload,
        });
      } catch {
        closePeer(viewerId);
      }
    },
    [closePeer]
  );

  /**
   * Call BEFORE `channel.subscribe()` in HostStudio so broadcast handlers
   * are registered cleanly before joining the topic.
   */
  const bindBroadcasterToChannel = useCallback(
    (channel: RealtimeChannel) => {
      channelRef.current = channel;

      channel
        .on('broadcast', { event: 'stage:request' }, ({ payload }) => {
          const data = payload as SignalRequestPayload;
          if (!data?.viewerId) return;
          if (data.targetHostId && data.targetHostId !== hostIdRef.current) return;
          if (streamRef.current) {
            void connectToViewer(data.viewerId);
          }
        })
        .on('broadcast', { event: 'stage:answer' }, async ({ payload }) => {
          const data = payload as SignalSdpPayload;
          if (!data || data.targetId !== hostIdRef.current) return;
          const pc = peersRef.current.get(data.senderId);
          if (!pc || pc.signalingState !== 'have-local-offer') return;

          try {
            await pc.setRemoteDescription(new RTCSessionDescription(data.sdp));
            const queued = pendingIceRef.current.get(data.senderId) ?? [];
            pendingIceRef.current.set(data.senderId, []);
            for (const candidate of queued) {
              await pc.addIceCandidate(new RTCIceCandidate(candidate)).catch(() => {});
            }
          } catch {
            closePeer(data.senderId);
          }
        })
        .on('broadcast', { event: 'stage:ice' }, async ({ payload }) => {
          const data = payload as SignalIcePayload;
          if (!data || data.targetId !== hostIdRef.current || !data.candidate) return;
          const pc = peersRef.current.get(data.senderId);
          if (!pc) return;

          if (!pc.remoteDescription) {
            const queue = pendingIceRef.current.get(data.senderId) ?? [];
            queue.push(data.candidate);
            pendingIceRef.current.set(data.senderId, queue);
          } else {
            await pc.addIceCandidate(new RTCIceCandidate(data.candidate)).catch(() => {});
          }
        });
    },
    [closePeer, connectToViewer]
  );

  useEffect(() => {
    return () => {
      stopSharing();
    };
  }, [stopSharing]);

  const startSharing = useCallback(
    async (mode: BroadcastMediaMode = 'screen') => {
      setShareError(null);

      try {
        let composedStream: MediaStream;
        const capturedTracks: MediaStreamTrack[] = [];
        let micTracks: MediaStreamTrack[] = [];

        if (mode === 'screen') {
          if (!navigator.mediaDevices?.getDisplayMedia) {
            setShareError(
              'Screen sharing requires a desktop browser (Chrome, Edge, Brave, Safari, or Firefox). On mobile, use Share Camera.'
            );
            return;
          }

          const displayStream = await navigator.mediaDevices.getDisplayMedia({
            video: {
              width: { ideal: 1920, max: 1920 },
              height: { ideal: 1080, max: 1080 },
              frameRate: { ideal: 24, max: 30 },
            },
            audio: true,
          });
          capturedTracks.push(...displayStream.getTracks());

          // Optionally capture Host Microphone so teacher's voice is heard & recorded locally
          let micStream: MediaStream | null = null;
          if (navigator.mediaDevices?.getUserMedia) {
            try {
              micStream = await navigator.mediaDevices.getUserMedia({
                audio: { echoCancellation: true, noiseSuppression: true },
                video: false,
              });
              micTracks = micStream.getAudioTracks();
              micTracks.forEach((t) => {
                t.enabled = hostMicOnRef.current;
              });
              capturedTracks.push(...micTracks);
            } catch {
              // Continue cleanly with screen video if mic permission was skipped
            }
          }

          const hasDisplayAudio = displayStream.getAudioTracks().length > 0;
          const hasMicAudio = Boolean(micStream && micStream.getAudioTracks().length > 0);

          if (hasDisplayAudio && hasMicAudio && micStream && typeof AudioContext !== 'undefined') {
            const ctx = new AudioContext();
            audioCtxRef.current = ctx;
            const dest = ctx.createMediaStreamDestination();
            ctx.createMediaStreamSource(displayStream).connect(dest);
            ctx.createMediaStreamSource(micStream).connect(dest);
            composedStream = new MediaStream([
              ...displayStream.getVideoTracks(),
              ...dest.stream.getAudioTracks(),
            ]);
          } else if (hasMicAudio && micStream) {
            composedStream = new MediaStream([
              ...displayStream.getVideoTracks(),
              ...micStream.getAudioTracks(),
            ]);
          } else {
            composedStream = displayStream;
          }
        } else {
          if (!navigator.mediaDevices?.getUserMedia) {
            setShareError('Camera access is unavailable in this browser.');
            return;
          }

          let camStream: MediaStream;
          try {
            camStream = await navigator.mediaDevices.getUserMedia({
              video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' },
              audio: { echoCancellation: true, noiseSuppression: true },
            });
          } catch {
            camStream = await navigator.mediaDevices.getUserMedia({
              video: true,
              audio: true,
            });
          }
          micTracks = camStream.getAudioTracks();
          micTracks.forEach((t) => {
            t.enabled = hostMicOnRef.current;
          });
          capturedTracks.push(...camStream.getTracks());
          composedStream = camStream;
        }

        releaseCaptureHardware();
        closeAllPeers();

        rawTracksRef.current = capturedTracks;
        micTracksRef.current = micTracks;
        streamRef.current = composedStream;
        modeRef.current = mode;
        setShareMode(mode);
        setLocalStream(composedStream);
        setIsSharing(true);

        const videoTrack = composedStream.getVideoTracks()[0];
        if (videoTrack) {
          videoTrack.onended = () => {
            stopSharing();
          };
        }

        const ch = channelRef.current;
        if (ch) {
          await ch.track({
            role: 'host-studio',
            is_presenting: true,
            presenter_id: hostIdRef.current,
            media_mode: mode,
          });

          await ch.send({
            type: 'broadcast',
            event: 'stage:announce',
            payload: {
              hostId: hostIdRef.current,
              active: true,
              mode,
            } satisfies SignalAnnouncePayload,
          });
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'NotAllowedError') {
          setShareError('Permission cancelled or denied.');
        } else {
          setShareError('Could not start sharing. Please try again.');
        }
      }
    },
    [closeAllPeers, releaseCaptureHardware, stopSharing]
  );

  return {
    hostPresenceKey: hostIdRef.current,
    isSharing,
    shareMode,
    hostMicOn,
    toggleHostMic,
    shareError,
    viewerCount,
    localStream,
    startSharing,
    stopSharing,
    bindBroadcasterToChannel,
  };
}

/**
 * Student / Viewer-side WebRTC receiver.
 * Automatically discovers active Host Screen Share via both Broadcast AND Presence!
 */
export function useViewerStageReceiver(viewerId: string) {
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [remoteMode, setRemoteMode] = useState<BroadcastMediaMode>('screen');

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const activeHostIdRef = useRef<string | null>(null);
  const pendingIceRef = useRef<RTCIceCandidateInit[]>([]);
  const channelRef = useRef<RealtimeChannel | null>(null);

  const cleanupPeer = useCallback(() => {
    if (pcRef.current) {
      pcRef.current.ontrack = null;
      pcRef.current.onicecandidate = null;
      pcRef.current.onconnectionstatechange = null;
      pcRef.current.close();
      pcRef.current = null;
    }
    pendingIceRef.current = [];
    activeHostIdRef.current = null;
    setRemoteStream(null);
  }, []);

  const requestStreamFromHost = useCallback(
    (ch: RealtimeChannel, hostId: string) => {
      if (activeHostIdRef.current === hostId && pcRef.current) return;
      activeHostIdRef.current = hostId;
      void ch.send({
        type: 'broadcast',
        event: 'stage:request',
        payload: {
          viewerId,
          targetHostId: hostId,
        } satisfies SignalRequestPayload,
      });
    },
    [viewerId]
  );

  const bindReceiverToChannel = useCallback(
    (channel: RealtimeChannel) => {
      channelRef.current = channel;

      const checkPresenceForPresenter = () => {
        const state = channel.presenceState();
        let foundPresenterId: string | null = null;
        let foundMode: BroadcastMediaMode = 'screen';

        for (const key of Object.keys(state)) {
          const entries = state[key] as Array<Record<string, unknown>>;
          for (const item of entries) {
            if (item.is_presenting === true && typeof item.presenter_id === 'string') {
              foundPresenterId = item.presenter_id;
              if (item.media_mode === 'camera' || item.media_mode === 'screen') {
                foundMode = item.media_mode;
              }
              break;
            }
          }
          if (foundPresenterId) break;
        }

        if (foundPresenterId) {
          setRemoteMode(foundMode);
          requestStreamFromHost(channel, foundPresenterId);
        } else if (activeHostIdRef.current) {
          cleanupPeer();
        }
      };

      channel
        .on('presence', { event: 'sync' }, checkPresenceForPresenter)
        .on('presence', { event: 'join' }, checkPresenceForPresenter)
        .on('presence', { event: 'leave' }, checkPresenceForPresenter)
        .on('broadcast', { event: 'stage:announce' }, ({ payload }) => {
          const data = payload as SignalAnnouncePayload;
          if (!data?.hostId) return;
          if (data.active) {
            setRemoteMode(data.mode ?? 'screen');
            cleanupPeer();
            requestStreamFromHost(channel, data.hostId);
          } else if (activeHostIdRef.current === data.hostId) {
            cleanupPeer();
          }
        })
        .on('broadcast', { event: 'stage:offer' }, async ({ payload }) => {
          const data = payload as SignalSdpPayload;
          if (!data || data.targetId !== viewerId || !data.sdp) return;

          cleanupPeer();
          activeHostIdRef.current = data.senderId;
          if (data.mode) setRemoteMode(data.mode);

          const pc = new RTCPeerConnection(RTC_CONFIG);
          pcRef.current = pc;
          pendingIceRef.current = [];

          const inboundStream = new MediaStream();

          pc.ontrack = (e) => {
            if (e.streams && e.streams[0]) {
              setRemoteStream(e.streams[0]);
            } else {
              inboundStream.addTrack(e.track);
              setRemoteStream(new MediaStream(inboundStream.getTracks()));
            }
          };

          pc.onicecandidate = (e) => {
            if (e.candidate && channelRef.current) {
              void channelRef.current.send({
                type: 'broadcast',
                event: 'stage:ice',
                payload: {
                  senderId: viewerId,
                  targetId: data.senderId,
                  candidate: e.candidate.toJSON(),
                } satisfies SignalIcePayload,
              });
            }
          };

          pc.onconnectionstatechange = () => {
            if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
              cleanupPeer();
            }
          };

          try {
            await pc.setRemoteDescription(new RTCSessionDescription(data.sdp));
            const queued = pendingIceRef.current;
            pendingIceRef.current = [];
            for (const c of queued) {
              await pc.addIceCandidate(new RTCIceCandidate(c)).catch(() => {});
            }

            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);

            await channel.send({
              type: 'broadcast',
              event: 'stage:answer',
              payload: {
                senderId: viewerId,
                targetId: data.senderId,
                sdp: answer,
              } satisfies SignalSdpPayload,
            });
          } catch {
            cleanupPeer();
          }
        })
        .on('broadcast', { event: 'stage:ice' }, async ({ payload }) => {
          const data = payload as SignalIcePayload;
          if (!data || data.targetId !== viewerId || !data.candidate) return;
          const pc = pcRef.current;
          if (!pc) {
            pendingIceRef.current.push(data.candidate);
            return;
          }
          if (!pc.remoteDescription) {
            pendingIceRef.current.push(data.candidate);
          } else {
            await pc.addIceCandidate(new RTCIceCandidate(data.candidate)).catch(() => {});
          }
        });
    },
    [cleanupPeer, requestStreamFromHost, viewerId]
  );

  useEffect(() => {
    return () => {
      cleanupPeer();
    };
  }, [cleanupPeer]);

  return {
    remoteStream,
    remoteMode,
    bindReceiverToChannel,
    cleanupReceiver: cleanupPeer,
  };
}
