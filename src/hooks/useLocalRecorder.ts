import { useCallback, useEffect, useRef, useState } from 'react';

function pickSupportedMimeType(): { mimeType: string; extension: string } {
  if (typeof MediaRecorder === 'undefined') {
    return { mimeType: '', extension: 'webm' };
  }

  const candidates: Array<{ mimeType: string; extension: string }> = [
    { mimeType: 'video/webm;codecs=vp9,opus', extension: 'webm' },
    { mimeType: 'video/webm;codecs=vp8,opus', extension: 'webm' },
    { mimeType: 'video/webm', extension: 'webm' },
    { mimeType: 'video/mp4', extension: 'mp4' },
  ];

  for (const item of candidates) {
    if (MediaRecorder.isTypeSupported(item.mimeType)) {
      return item;
    }
  }

  return { mimeType: '', extension: 'webm' };
}

function downloadBlobToDevice(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.style.display = 'none';
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  window.setTimeout(() => {
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }, 1500);
}

/**
 * Records a MediaStream 100% locally in the browser and downloads the file
 * directly to the user's device. Zero bytes are ever uploaded to cloud or DB.
 */
export function useLocalRecorder(roomSlug: string) {
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [recordError, setRecordError] = useState<string | null>(null);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const formatRef = useRef<{ mimeType: string; extension: string }>({
    mimeType: '',
    extension: 'webm',
  });

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const stopRecording = useCallback(() => {
    clearTimer();
    const rec = recorderRef.current;
    if (rec && rec.state !== 'inactive') {
      rec.stop();
    }
    setIsRecording(false);
  }, [clearTimer]);

  const startRecording = useCallback(
    (stream: MediaStream | null) => {
      setRecordError(null);
      setSavedNotice(null);

      if (!stream || stream.getVideoTracks().length === 0) {
        setRecordError('Start screen or camera sharing first to record.');
        return;
      }

      if (typeof MediaRecorder === 'undefined') {
        setRecordError('Local recording is not supported in this browser.');
        return;
      }

      try {
        const format = pickSupportedMimeType();
        formatRef.current = format;
        chunksRef.current = [];

        const recorder = format.mimeType
          ? new MediaRecorder(stream, {
              mimeType: format.mimeType,
              videoBitsPerSecond: 2_500_000,
            })
          : new MediaRecorder(stream);

        recorderRef.current = recorder;

        recorder.ondataavailable = (event: BlobEvent) => {
          if (event.data && event.data.size > 0) {
            chunksRef.current.push(event.data);
          }
        };

        recorder.onstop = () => {
          clearTimer();
          setIsRecording(false);
          const parts = chunksRef.current;
          chunksRef.current = [];
          if (parts.length === 0) return;

          const blob = new Blob(parts, {
            type: formatRef.current.mimeType || 'video/webm',
          });
          const stamp = new Date()
            .toISOString()
            .replace(/[:.]/g, '-')
            .slice(0, 19);
          const filename = `meetpulse-${roomSlug || 'session'}-${stamp}.${formatRef.current.extension}`;
          downloadBlobToDevice(blob, filename);
          setSavedNotice(`Saved ${filename} directly to your device.`);
          window.setTimeout(() => setSavedNotice(null), 4000);
        };

        // Collect chunks every 1s in local memory
        recorder.start(1000);
        setRecordingSeconds(0);
        setIsRecording(true);

        clearTimer();
        timerRef.current = window.setInterval(() => {
          setRecordingSeconds((prev) => prev + 1);
        }, 1000);
      } catch {
        setRecordError('Could not start local recorder.');
      }
    },
    [clearTimer, roomSlug]
  );

  useEffect(() => {
    return () => {
      clearTimer();
      const rec = recorderRef.current;
      if (rec && rec.state !== 'inactive') {
        rec.onstop = null;
        rec.stop();
      }
    };
  }, [clearTimer]);

  return {
    isRecording,
    recordingSeconds,
    savedNotice,
    recordError,
    startRecording,
    stopRecording,
  };
}
