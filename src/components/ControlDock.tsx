import { useEffect, useRef, useState } from 'react';
import {
  Camera,
  CameraOff,
  Hand,
  MessageSquare,
  MicOff,
  PhoneOff,
  Smile,
  Users,
} from 'lucide-react';

export type ActivePanel = 'chat' | 'participants' | null;

const REACTION_EMOJIS = ['👏', '❤️', '🔥', '👍'];

interface ControlDockProps {
  cameraOn: boolean;
  onToggleCamera: () => void;
  handRaised: boolean;
  onToggleHand: () => void;
  onSendReaction: (emoji: string) => void;
  activePanel: ActivePanel;
  onTogglePanel: (panel: Exclude<ActivePanel, null>) => void;
  unreadChatCount: number;
  syncedCount: number;
  onLeave: () => void;
}

export default function ControlDock({
  cameraOn,
  onToggleCamera,
  handRaised,
  onToggleHand,
  onSendReaction,
  activePanel,
  onTogglePanel,
  unreadChatCount,
  syncedCount,
  onLeave,
}: ControlDockProps) {
  const [showReactions, setShowReactions] = useState(false);
  const [showMutedTip, setShowMutedTip] = useState(false);
  const mutedTipTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (mutedTipTimerRef.current !== null) {
        window.clearTimeout(mutedTipTimerRef.current);
      }
    };
  }, []);

  const handleMicClick = () => {
    setShowMutedTip(true);
    if (mutedTipTimerRef.current !== null) {
      window.clearTimeout(mutedTipTimerRef.current);
    }
    mutedTipTimerRef.current = window.setTimeout(() => {
      setShowMutedTip(false);
      mutedTipTimerRef.current = null;
    }, 2200);
  };

  return (
    <footer className="shrink-0 w-full px-3 pt-2 pb-safe lg:pb-3 flex items-center justify-center bg-[#111315]">
      <div className="relative flex items-center justify-between sm:justify-center gap-1.5 sm:gap-2.5 w-full sm:w-auto bg-[#1e2024] border border-[#2c2f36] rounded-full px-2.5 sm:px-4 py-2 shadow-2xl">
        {/* Mic (locked/muted by host) */}
        <div className="relative">
          <button
            type="button"
            onClick={handleMicClick}
            title="Muted by host"
            aria-label="Microphone muted by host"
            className="min-w-[44px] min-h-[44px] rounded-full bg-[#2c2f36] text-[#ef4444] hover:bg-[#363a42] flex items-center justify-center transition-colors relative"
          >
            <MicOff className="w-5 h-5" />
          </button>
          {showMutedTip && (
            <div className="absolute bottom-14 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-lg bg-[#111315] border border-[#2c2f36] px-2.5 py-1.5 text-[11px] font-medium text-[#f8fafc] shadow-xl z-40">
              Muted by host
            </div>
          )}
        </div>

        {/* Camera toggle */}
        <button
          type="button"
          onClick={onToggleCamera}
          title={cameraOn ? 'Turn off camera' : 'Turn on camera'}
          aria-label={cameraOn ? 'Turn off camera' : 'Turn on camera'}
          className={`min-w-[44px] min-h-[44px] rounded-full flex items-center justify-center transition-colors ${
            cameraOn
              ? 'bg-[#3b82f6] text-white hover:bg-blue-500'
              : 'bg-[#2c2f36] text-[#f8fafc] hover:bg-[#363a42]'
          }`}
        >
          {cameraOn ? <Camera className="w-5 h-5" /> : <CameraOff className="w-5 h-5" />}
        </button>

        {/* Raise Hand */}
        <button
          type="button"
          onClick={onToggleHand}
          title={handRaised ? 'Lower hand' : 'Raise hand'}
          aria-label={handRaised ? 'Lower hand' : 'Raise hand'}
          className={`min-w-[44px] min-h-[44px] rounded-full flex items-center justify-center transition-colors ${
            handRaised
              ? 'bg-amber-500/20 text-amber-400 border border-amber-500/40'
              : 'bg-[#2c2f36] text-[#f8fafc] hover:bg-[#363a42]'
          }`}
        >
          <Hand className="w-5 h-5" />
        </button>

        {/* Floating Reactions popover */}
        <div className="relative">
          <button
            type="button"
            onClick={() => setShowReactions((prev) => !prev)}
            title="Send reaction"
            aria-label="Send reaction"
            className={`min-w-[44px] min-h-[44px] rounded-full flex items-center justify-center transition-colors ${
              showReactions
                ? 'bg-[#3b82f6] text-white'
                : 'bg-[#2c2f36] text-[#f8fafc] hover:bg-[#363a42]'
            }`}
          >
            <Smile className="w-5 h-5" />
          </button>

          {showReactions && (
            <div className="absolute bottom-14 left-1/2 -translate-x-1/2 flex items-center gap-1.5 rounded-full bg-[#1e2024] border border-[#2c2f36] px-2.5 py-1.5 shadow-2xl z-40">
              {REACTION_EMOJIS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  onClick={() => {
                    onSendReaction(emoji);
                    setShowReactions(false);
                  }}
                  className="w-9 h-9 rounded-full hover:bg-[#2c2f36] flex items-center justify-center text-xl transition-transform active:scale-90"
                  aria-label={`React with ${emoji}`}
                >
                  {emoji}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Chat Toggle */}
        <button
          type="button"
          onClick={() => onTogglePanel('chat')}
          title="Chat"
          aria-label="Toggle chat"
          className={`relative min-w-[44px] min-h-[44px] rounded-full flex items-center justify-center transition-colors ${
            activePanel === 'chat'
              ? 'bg-[#3b82f6] text-white'
              : 'bg-[#2c2f36] text-[#f8fafc] hover:bg-[#363a42]'
          }`}
        >
          <MessageSquare className="w-5 h-5" />
          {unreadChatCount > 0 && activePanel !== 'chat' && (
            <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-[#3b82f6] text-[10px] font-bold text-white flex items-center justify-center tabular-nums border-2 border-[#1e2024]">
              {unreadChatCount > 99 ? '99+' : unreadChatCount}
            </span>
          )}
        </button>

        {/* Participants Toggle */}
        <button
          type="button"
          onClick={() => onTogglePanel('participants')}
          title="Participants"
          aria-label="Toggle participants"
          className={`relative min-w-[44px] min-h-[44px] rounded-full flex items-center justify-center transition-colors ${
            activePanel === 'participants'
              ? 'bg-[#3b82f6] text-white'
              : 'bg-[#2c2f36] text-[#f8fafc] hover:bg-[#363a42]'
          }`}
        >
          <Users className="w-5 h-5" />
          <span className="hidden sm:flex absolute -top-1.5 -right-2 min-w-[24px] h-[18px] px-1 rounded-full bg-[#111315] border border-[#2c2f36] text-[10px] font-bold text-[#f8fafc] items-center justify-center tabular-nums">
            {syncedCount}
          </span>
        </button>

        {/* Red Leave Pill Button */}
        <button
          type="button"
          onClick={onLeave}
          title="Leave call"
          aria-label="Leave meeting"
          className="min-w-[48px] min-h-[44px] sm:px-5 rounded-full bg-[#ef4444] hover:bg-red-500 text-white font-semibold text-xs flex items-center justify-center gap-1.5 transition-colors shadow-lg shadow-red-500/20"
        >
          <PhoneOff className="w-4 h-4" />
          <span className="hidden sm:inline">Leave</span>
        </button>
      </div>
    </footer>
  );
}
