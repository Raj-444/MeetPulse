import { useEffect, useRef, useState } from 'react';
import {
  Camera,
  CameraOff,
  Flame,
  Hand,
  Heart,
  HelpCircle,
  MessageSquare,
  Mic,
  MicOff,
  PhoneOff,
  Smile,
  Sparkles,
  ThumbsUp,
  Users,
} from 'lucide-react';

export type ActivePanel = 'chat' | 'qa' | 'participants' | null;

const REACTIONS = [
  { emoji: '👏', label: 'Applause', Icon: Sparkles },
  { emoji: '❤️', label: 'Love', Icon: Heart },
  { emoji: '🔥', label: 'Energy', Icon: Flame },
  { emoji: '👍', label: 'Thumbs up', Icon: ThumbsUp },
];

interface ControlDockProps {
  micOn: boolean;
  micAllowed: boolean;
  onToggleMic: () => void;
  cameraOn: boolean;
  onToggleCamera: () => void;
  handRaised: boolean;
  onToggleHand: () => void;
  onSendReaction: (emoji: string) => void;
  activePanel: ActivePanel;
  onTogglePanel: (panel: Exclude<ActivePanel, null>) => void;
  unreadChatCount: number;
  openQaCount: number;
  syncedCount: number;
  onLeave: () => void;
}

export default function ControlDock({
  micOn,
  micAllowed,
  onToggleMic,
  cameraOn,
  onToggleCamera,
  handRaised,
  onToggleHand,
  onSendReaction,
  activePanel,
  onTogglePanel,
  unreadChatCount,
  openQaCount,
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

  const handleMicButton = () => {
    if (!micAllowed) {
      setShowMutedTip(true);
      if (mutedTipTimerRef.current !== null) {
        window.clearTimeout(mutedTipTimerRef.current);
      }
      mutedTipTimerRef.current = window.setTimeout(() => {
        setShowMutedTip(false);
        mutedTipTimerRef.current = null;
      }, 2200);
      return;
    }
    onToggleMic();
  };

  return (
    <footer className="shrink-0 w-full px-2.5 sm:px-3 py-2.5 flex items-center justify-center bg-[#0B0C0E]">
      <div className="relative flex items-center justify-between sm:justify-center gap-1 sm:gap-2 w-full sm:w-auto max-w-lg sm:max-w-none bg-[#141619]/80 backdrop-blur-xl border border-white/[0.08] rounded-full px-2 sm:px-3 py-1.5">
        {/* Microphone */}
        <div className="relative">
          <button
            type="button"
            onClick={handleMicButton}
            title={micAllowed ? (micOn ? 'Mute microphone' : 'Unmute microphone') : 'Muted by host'}
            aria-label={
              micAllowed ? (micOn ? 'Mute microphone' : 'Unmute microphone') : 'Microphone muted by host'
            }
            className={`min-w-[44px] min-h-[44px] rounded-full flex items-center justify-center transition-all duration-150 ease-out active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/60 ${
              micOn && micAllowed
                ? 'bg-[#2563EB] hover:bg-[#1D4ED8] text-[#F8FAFC]'
                : 'bg-[#1C1F24] hover:bg-[#23272E] text-[#EF4444]'
            }`}
          >
            {micOn && micAllowed ? (
              <Mic className="w-[18px] h-[18px]" strokeWidth={1.75} />
            ) : (
              <MicOff className="w-[18px] h-[18px]" strokeWidth={1.75} />
            )}
          </button>
          {showMutedTip && (
            <div className="absolute bottom-14 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-lg bg-[#141619]/95 backdrop-blur-xl border border-white/[0.08] px-2.5 py-1.5 text-[11px] font-medium text-[#F8FAFC] z-40">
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
          className={`min-w-[44px] min-h-[44px] rounded-full flex items-center justify-center transition-all duration-150 ease-out active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/60 ${
            cameraOn
              ? 'bg-[#2563EB] hover:bg-[#1D4ED8] text-[#F8FAFC]'
              : 'bg-[#1C1F24] hover:bg-[#23272E] text-[#F8FAFC]'
          }`}
        >
          {cameraOn ? (
            <Camera className="w-[18px] h-[18px]" strokeWidth={1.75} />
          ) : (
            <CameraOff className="w-[18px] h-[18px]" strokeWidth={1.75} />
          )}
        </button>

        {/* Raise Hand */}
        <button
          type="button"
          onClick={onToggleHand}
          title={handRaised ? 'Lower hand' : 'Raise hand'}
          aria-label={handRaised ? 'Lower hand' : 'Raise hand'}
          className={`min-w-[44px] min-h-[44px] rounded-full flex items-center justify-center transition-all duration-150 ease-out active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/60 ${
            handRaised
              ? 'bg-[#2563EB]/20 text-[#60A5FA] border border-[#2563EB]/40'
              : 'bg-[#1C1F24] hover:bg-[#23272E] text-[#F8FAFC]'
          }`}
        >
          <Hand className="w-[18px] h-[18px]" strokeWidth={1.75} />
        </button>

        {/* Reactions popover */}
        <div className="relative">
          <button
            type="button"
            onClick={() => setShowReactions((prev) => !prev)}
            title="Send reaction"
            aria-label="Send reaction"
            className={`min-w-[44px] min-h-[44px] rounded-full flex items-center justify-center transition-all duration-150 ease-out active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/60 ${
              showReactions
                ? 'bg-[#2563EB] text-[#F8FAFC]'
                : 'bg-[#1C1F24] hover:bg-[#23272E] text-[#F8FAFC]'
            }`}
          >
            <Smile className="w-[18px] h-[18px]" strokeWidth={1.75} />
          </button>

          {showReactions && (
            <div className="absolute bottom-14 left-1/2 -translate-x-1/2 flex items-center gap-1 rounded-full bg-[#141619]/90 backdrop-blur-xl border border-white/[0.08] p-1.5 z-40">
              {REACTIONS.map(({ emoji, label, Icon }) => (
                <button
                  key={label}
                  type="button"
                  onClick={() => {
                    onSendReaction(emoji);
                    setShowReactions(false);
                  }}
                  className="w-9 h-9 rounded-full hover:bg-[#23272E] text-[#F8FAFC] flex items-center justify-center transition-all duration-150 ease-out active:scale-[0.92]"
                  aria-label={`React with ${label}`}
                  title={label}
                >
                  <Icon className="w-4 h-4" strokeWidth={1.75} />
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
          className={`relative min-w-[44px] min-h-[44px] rounded-full flex items-center justify-center transition-all duration-150 ease-out active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/60 ${
            activePanel === 'chat'
              ? 'bg-[#2563EB] text-[#F8FAFC]'
              : 'bg-[#1C1F24] hover:bg-[#23272E] text-[#F8FAFC]'
          }`}
        >
          <MessageSquare className="w-[18px] h-[18px]" strokeWidth={1.75} />
          {unreadChatCount > 0 && activePanel !== 'chat' && (
            <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[#2563EB] text-[10px] font-semibold text-[#F8FAFC] flex items-center justify-center tabular-nums border-2 border-[#141619]">
              {unreadChatCount > 99 ? '99+' : unreadChatCount}
            </span>
          )}
        </button>

        {/* Q&A Toggle */}
        <button
          type="button"
          onClick={() => onTogglePanel('qa')}
          title="Q&A"
          aria-label="Toggle Q&A"
          className={`relative min-w-[44px] min-h-[44px] rounded-full flex items-center justify-center transition-all duration-150 ease-out active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/60 ${
            activePanel === 'qa'
              ? 'bg-[#2563EB] text-[#F8FAFC]'
              : 'bg-[#1C1F24] hover:bg-[#23272E] text-[#F8FAFC]'
          }`}
        >
          <HelpCircle className="w-[18px] h-[18px]" strokeWidth={1.75} />
          {openQaCount > 0 && activePanel !== 'qa' && (
            <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[#10B981] text-[10px] font-semibold text-[#052E16] flex items-center justify-center tabular-nums border-2 border-[#141619]">
              {openQaCount > 99 ? '99+' : openQaCount}
            </span>
          )}
        </button>

        {/* Participants Toggle */}
        <button
          type="button"
          onClick={() => onTogglePanel('participants')}
          title="Participants"
          aria-label="Toggle participants"
          className={`relative min-w-[44px] min-h-[44px] rounded-full flex items-center justify-center transition-all duration-150 ease-out active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/60 ${
            activePanel === 'participants'
              ? 'bg-[#2563EB] text-[#F8FAFC]'
              : 'bg-[#1C1F24] hover:bg-[#23272E] text-[#F8FAFC]'
          }`}
        >
          <Users className="w-[18px] h-[18px]" strokeWidth={1.75} />
          <span className="hidden sm:flex absolute -top-1 -right-1.5 min-w-[22px] h-[17px] px-1 rounded-full bg-[#0B0C0E] border border-white/[0.08] text-[10px] font-semibold text-[#F8FAFC] items-center justify-center tabular-nums">
            {syncedCount}
          </span>
        </button>

        {/* Leave Call */}
        <button
          type="button"
          onClick={onLeave}
          title="Leave call"
          aria-label="Leave meeting"
          className="min-w-[46px] min-h-[44px] sm:px-4 rounded-full bg-[#EF4444] hover:bg-[#DC2626] text-[#F8FAFC] font-medium text-xs flex items-center justify-center gap-1.5 transition-all duration-150 ease-out active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500/60"
        >
          <PhoneOff className="w-[17px] h-[17px]" strokeWidth={1.75} />
          <span className="hidden sm:inline">Leave</span>
        </button>
      </div>
    </footer>
  );
}
