import { useMemo, useState, type FormEvent } from 'react';
import { CheckCircle2, ChevronUp, Send, X } from 'lucide-react';
import type { Question } from '../types/database';

interface QaPanelProps {
  questions: Question[];
  upvotedIds: Set<string>;
  onAskQuestion: (content: string) => Promise<void>;
  onUpvote: (questionId: string) => Promise<void>;
  onClose: () => void;
}

export default function QaPanel({
  questions,
  upvotedIds,
  onAskQuestion,
  onUpvote,
  onClose,
}: QaPanelProps) {
  const [input, setInput] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const sortedQuestions = useMemo(() => {
    return [...questions].sort((a, b) => {
      if (a.is_answered !== b.is_answered) return a.is_answered ? 1 : -1;
      if (b.upvotes !== a.upvotes) return b.upvotes - a.upvotes;
      return a.created_at.localeCompare(b.created_at);
    });
  }, [questions]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = input.trim().slice(0, 300);
    if (!trimmed || submitting) return;
    setSubmitting(true);
    setInput('');
    try {
      await onAskQuestion(trimmed);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex flex-col h-full bg-[#141619] text-[#F8FAFC]">
      {/* Header */}
      <div className="h-14 px-4 border-b border-white/[0.08] flex items-center justify-between shrink-0">
        <div className="flex items-center gap-2">
          <h2 className="text-sm font-semibold tracking-[-0.02em]">Q&amp;A</h2>
          <span className="text-xs font-medium tabular-nums px-2 py-0.5 rounded-full bg-[#1C1F24] border border-white/[0.08] text-[#94A3B8]">
            {questions.length}
          </span>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close Q&A"
          className="w-8 h-8 rounded-lg text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-[#1C1F24] flex items-center justify-center transition-colors duration-150 ease-out"
        >
          <X className="w-4 h-4" strokeWidth={1.75} />
        </button>
      </div>

      {/* Questions List */}
      <div className="flex-1 overflow-y-auto px-3.5 py-3 space-y-2">
        {sortedQuestions.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center px-4 text-[#64748B]">
            <p className="text-xs font-medium text-[#94A3B8]">No questions asked yet</p>
            <p className="text-[11px] mt-1">Ask the host a question or upvote existing ones.</p>
          </div>
        ) : (
          sortedQuestions.map((q) => {
            const hasUpvoted = upvotedIds.has(q.id);
            return (
              <div
                key={q.id}
                className={`rounded-xl p-3 text-xs border ${
                  q.is_answered
                    ? 'bg-[#10B981]/[0.06] border-[#10B981]/25'
                    : 'bg-[#0B0C0E]/70 border-white/[0.06]'
                }`}
              >
                <div className="flex items-start justify-between gap-2.5">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-1.5">
                      <span className="font-medium text-[#94A3B8] truncate">{q.author_name}</span>
                      {q.is_answered && (
                        <span className="inline-flex items-center gap-1 text-[10px] font-medium text-[#10B981] bg-[#10B981]/15 px-1.5 py-0.5 rounded shrink-0">
                          <CheckCircle2 className="w-3 h-3" strokeWidth={1.75} />
                          Answered
                        </span>
                      )}
                    </div>
                    <p className="text-[13px] text-[#F8FAFC] leading-relaxed break-words">
                      {q.content}
                    </p>
                  </div>

                  <button
                    type="button"
                    disabled={hasUpvoted}
                    onClick={() => void onUpvote(q.id)}
                    aria-label="Upvote question"
                    className={`min-w-[42px] h-9 rounded-lg border flex flex-col items-center justify-center shrink-0 transition-all duration-150 ease-out active:scale-[0.96] ${
                      hasUpvoted
                        ? 'bg-[#2563EB]/20 border-[#2563EB]/40 text-[#60A5FA]'
                        : 'bg-[#1C1F24] hover:bg-[#23272E] border-white/[0.08] text-[#94A3B8]'
                    }`}
                  >
                    <ChevronUp className="w-3.5 h-3.5 -mb-0.5" strokeWidth={1.75} />
                    <span className="text-[10px] font-semibold tabular-nums">{q.upvotes}</span>
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Ask Composer */}
      <form
        onSubmit={handleSubmit}
        className="p-3 border-t border-white/[0.08] bg-[#141619] shrink-0"
      >
        <div className="flex items-center gap-2 rounded-full bg-[#1C1F24] border border-white/[0.08] focus-within:ring-2 focus-within:ring-blue-500/60 pl-4 pr-1.5 py-1 transition-all duration-150 ease-out">
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask a question..."
            maxLength={300}
            className="flex-1 min-w-0 bg-transparent text-xs sm:text-sm text-[#F8FAFC] placeholder:text-[#64748B] focus:outline-none py-1.5"
          />
          <button
            type="submit"
            disabled={!input.trim() || submitting}
            aria-label="Submit question"
            className="w-8 h-8 rounded-full bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-35 text-[#F8FAFC] flex items-center justify-center transition-all duration-150 ease-out active:scale-[0.95] shrink-0"
          >
            <Send className="w-3.5 h-3.5" strokeWidth={1.75} />
          </button>
        </div>
      </form>
    </div>
  );
}
