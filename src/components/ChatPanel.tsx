import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ArrowDown, Send, X } from 'lucide-react';
import type { Message } from '../types/database';
import { getAvatarColor, getInitials } from '../utils/rosterDirectory';

interface ChatPanelProps {
  messages: Message[];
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

export default function ChatPanel({ messages, onSendMessage, onClose }: ChatPanelProps) {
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
    <div className="flex flex-col h-full bg-[#1e2024] text-[#f8fafc]">
      {/* Header */}
      <div className="h-14 px-4 border-b border-[#2c2f36] flex items-center justify-between shrink-0">
        <div>
          <h2 className="text-sm font-semibold">In-call messages</h2>
          <p className="text-[11px] text-[#94a3b8]">Messages are visible to everyone in the room</p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close chat"
          className="p-1.5 rounded-lg text-[#94a3b8] hover:text-white hover:bg-[#2c2f36] transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Messages Feed */}
      <div
        ref={listRef}
        onScroll={handleScroll}
        className="flex-1 overflow-y-auto px-4 py-3 space-y-3 relative"
      >
        {messages.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center px-4 text-[#94a3b8]">
            <p className="text-sm font-medium text-[#f8fafc]">Welcome to the live chat</p>
            <p className="text-xs mt-1">Ask questions or share your thoughts with the session.</p>
          </div>
        ) : (
          messages.map((msg) => {
            const isHost = msg.sender_role === 'host';
            return (
              <div
                key={msg.id}
                className={`rounded-xl p-2.5 text-sm leading-[1.45] ${
                  isHost
                    ? 'bg-[#10b981]/10 border-l-2 border-[#10b981]'
                    : 'bg-[#111315]/70 border border-[#2c2f36]/60'
                }`}
              >
                <div className="flex items-center justify-between gap-2 mb-1">
                  <div className="flex items-center gap-2 min-w-0">
                    <div
                      className="w-5 h-5 rounded-full flex items-center justify-center text-[9px] font-bold text-white shrink-0"
                      style={{
                        backgroundColor: isHost ? '#10b981' : getAvatarColor(msg.sender_name),
                      }}
                    >
                      {getInitials(msg.sender_name)}
                    </div>
                    <span className="text-xs font-semibold truncate text-[#f8fafc]">
                      {msg.sender_name}
                    </span>
                    {isHost && (
                      <span className="text-[10px] font-semibold uppercase tracking-wide px-1.5 py-0.5 rounded bg-[#10b981]/20 text-[#10b981] shrink-0">
                        Host
                      </span>
                    )}
                  </div>
                  <span className="text-[10px] text-[#94a3b8] shrink-0 tabular-nums">
                    {formatTime(msg.created_at)}
                  </span>
                </div>
                <p className="text-[14px] text-[#f8fafc]/95 break-words whitespace-pre-wrap">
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
            className="sticky bottom-2 left-1/2 -translate-x-1/2 mx-auto flex items-center gap-1.5 rounded-full bg-[#3b82f6] hover:bg-blue-500 text-white text-xs font-medium px-3 py-1.5 shadow-xl transition-colors"
          >
            <ArrowDown className="w-3.5 h-3.5" />
            <span>New messages</span>
          </button>
        )}
      </div>

      {/* Composer */}
      <form
        onSubmit={handleSubmit}
        className="p-3 border-t border-[#2c2f36] bg-[#1e2024] shrink-0 space-y-1.5"
      >
        {cooldownMs > 0 && (
          <p className="text-[11px] text-amber-400 px-2">
            Please wait a moment before sending another message.
          </p>
        )}
        <div className="flex items-center gap-2 rounded-full bg-[#111315] border border-[#2c2f36] focus-within:border-[#3b82f6] pl-4 pr-1.5 py-1.5 transition-colors">
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Send a message to everyone..."
            maxLength={MAX_MESSAGE_LENGTH}
            className="flex-1 bg-transparent text-sm text-[#f8fafc] placeholder:text-[#64748b] focus:outline-none"
          />
          <button
            type="submit"
            disabled={!input.trim() || isSending}
            aria-label="Send message"
            className="w-8 h-8 rounded-full bg-[#3b82f6] hover:bg-blue-500 disabled:opacity-40 text-white flex items-center justify-center transition-colors shrink-0"
          >
            <Send className="w-4 h-4" />
          </button>
        </div>
      </form>
    </div>
  );
}
