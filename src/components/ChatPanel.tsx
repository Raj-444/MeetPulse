import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ArrowDown, Send, X } from 'lucide-react';
import type { Message } from '../types/database';
import { getAvatarColor, getInitials } from '../utils/rosterDirectory';

interface ChatPanelProps {
  messages: Message[];
  chatEnabled?: boolean;
  onSendMessage: (content: string) => Promise<void>;
  onClose: () => void;
}

const CHAT_RATE_LIMIT_MS = 2000;
const MAX_MESSAGE_LENGTH = 400;

function formatTime(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

export default function ChatPanel({
  messages,
  chatEnabled = true,
  onSendMessage,
  onClose,
}: ChatPanelProps) {
  const [input, setInput] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [cooldownMs, setCooldownMs] = useState(0);
  const [isAtBottom, setIsAtBottom] = useState(true);
  const [hasNewBelow, setHasNewBelow] = useState(false);

  const listRef = useRef<HTMLDivElement | null>(null);
  const prevCountRef = useRef(messages.length);
  const lastSentAtRef = useRef(0);
  const cooldownTimerRef = useRef<number | null>(null);

  const scrollToBottom = (smooth = true) => {
    const el = listRef.current;
    if (!el) return;
    el.scrollTo({
      top: el.scrollHeight,
      behavior: smooth ? 'smooth' : 'auto',
    });
    setHasNewBelow(false);
    setIsAtBottom(true);
  };

  useEffect(() => {
    scrollToBottom(false);
    return () => {
      if (cooldownTimerRef.current !== null) {
        window.clearTimeout(cooldownTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (messages.length > prevCountRef.current) {
      if (isAtBottom) {
        scrollToBottom(true);
      } else {
        setHasNewBelow(true);
      }
    }
    prevCountRef.current = messages.length;
  }, [messages.length, isAtBottom]);

  const handleScroll = () => {
    const el = listRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const nearBottom = distanceFromBottom < 48;
    setIsAtBottom(nearBottom);
    if (nearBottom) {
      setHasNewBelow(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = input.trim().slice(0, MAX_MESSAGE_LENGTH);
    if (!trimmed || isSending) return;

    const now = Date.now();
    const elapsed = now - lastSentAtRef.current;
    if (elapsed < CHAT_RATE_LIMIT_MS) {
      const remaining = CHAT_RATE_LIMIT_MS - elapsed;
      setCooldownMs(remaining);
      if (cooldownTimerRef.current !== null) {
        window.clearTimeout(cooldownTimerRef.current);
      }
      cooldownTimerRef.current = window.setTimeout(() => {
        setCooldownMs(0);
        cooldownTimerRef.current = null;
      }, remaining);
      return;
    }

    lastSentAtRef.current = now;
    setCooldownMs(0);
    setIsSending(true);
    setInput('');
    try {
      await onSendMessage(trimmed);
      scrollToBottom(true);
    } finally {
      setIsSending(false);
    }
  };

  return (
    <div className="flex flex-col h-full bg-[#141619] text-[#F8FAFC]">
      {/* Header */}
      <div className="h-14 px-4 border-b border-white/[0.08] flex items-center justify-between shrink-0">
        <h2 className="text-sm font-semibold tracking-[-0.02em]">Chat</h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close chat"
          className="w-8 h-8 rounded-lg text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-[#1C1F24] flex items-center justify-center transition-colors duration-150 ease-out"
        >
          <X className="w-4 h-4" strokeWidth={1.75} />
        </button>
      </div>

      {/* Messages Feed */}
      <div
        ref={listRef}
        onScroll={handleScroll}
        className="flex-1 overflow-y-auto px-3.5 py-3 space-y-2 relative"
      >
        {messages.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center px-4 text-[#64748B]">
            <p className="text-xs font-medium text-[#94A3B8]">No messages yet</p>
            <p className="text-[11px] mt-1">Start the conversation below.</p>
          </div>
        ) : (
          messages.map((msg) => {
            const isHost = msg.sender_role === 'host';
            return (
              <div
                key={msg.id}
                className={`rounded-xl px-3 py-2 text-xs leading-relaxed ${
                  isHost
                    ? 'bg-[#10B981]/[0.07] border-l-2 border-[#10B981]'
                    : 'bg-[#0B0C0E]/70 border border-white/[0.06]'
                }`}
              >
                <div className="flex items-center justify-between gap-2 mb-1">
                  <div className="flex items-center gap-2 min-w-0">
                    <div
                      className="w-5 h-5 rounded-full border border-white/[0.08] flex items-center justify-center text-[9px] font-medium text-[#E2E8F0] shrink-0"
                      style={{
                        backgroundColor: isHost ? '#10B981' : getAvatarColor(msg.sender_name),
                        color: isHost ? '#052E16' : '#E2E8F0',
                      }}
                    >
                      {getInitials(msg.sender_name)}
                    </div>
                    <span className="text-xs font-medium truncate text-[#F8FAFC]">
                      {msg.sender_name}
                    </span>
                    {isHost && (
                      <span className="text-[10px] font-medium uppercase tracking-wide px-1.5 py-0.5 rounded bg-[#10B981]/15 text-[#10B981] shrink-0">
                        Host
                      </span>
                    )}
                  </div>
                  <span className="text-[10px] text-[#64748B] shrink-0 tabular-nums">
                    {formatTime(msg.created_at)}
                  </span>
                </div>
                <p className="text-[13px] text-[#E2E8F0] break-words whitespace-pre-wrap">
                  {msg.content}
                </p>
              </div>
            );
          })
        )}

        {hasNewBelow && (
          <button
            type="button"
            onClick={() => scrollToBottom(true)}
            className="sticky bottom-2 left-1/2 -translate-x-1/2 mx-auto flex items-center gap-1.5 rounded-full bg-[#2563EB] hover:bg-[#1D4ED8] text-[#F8FAFC] text-xs font-medium px-3 py-1.5 transition-all duration-150 ease-out active:scale-[0.98]"
          >
            <ArrowDown className="w-3.5 h-3.5" strokeWidth={1.75} />
            <span>New messages</span>
          </button>
        )}
      </div>

      {/* Composer */}
      <form
        onSubmit={handleSubmit}
        className="p-3 border-t border-white/[0.08] bg-[#141619] shrink-0 space-y-1.5"
      >
        {cooldownMs > 0 && (
          <p className="text-[11px] text-[#94A3B8] px-2">
            Wait a moment before sending another message.
          </p>
        )}
        <div className="flex items-center gap-2 rounded-full bg-[#1C1F24] border border-white/[0.08] focus-within:ring-2 focus-within:ring-blue-500/60 pl-4 pr-1.5 py-1 transition-all duration-150 ease-out">
          <input
            type="text"
            disabled={!chatEnabled}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={chatEnabled ? 'Message everyone...' : 'Chat is disabled by the host'}
            maxLength={MAX_MESSAGE_LENGTH}
            className="flex-1 min-w-0 bg-transparent text-xs sm:text-sm text-[#F8FAFC] placeholder:text-[#64748B] disabled:opacity-60 focus:outline-none py-1.5"
          />
          <button
            type="submit"
            disabled={!chatEnabled || !input.trim() || isSending}
            aria-label="Send message"
            className="w-8 h-8 rounded-full bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-35 text-[#F8FAFC] flex items-center justify-center transition-all duration-150 ease-out active:scale-[0.95] shrink-0"
          >
            <Send className="w-3.5 h-3.5" strokeWidth={1.75} />
          </button>
        </div>
      </form>
    </div>
  );
}
