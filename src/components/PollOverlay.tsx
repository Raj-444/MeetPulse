import { BarChart3, CheckCircle2, X } from 'lucide-react';
import type { Poll, PollVote } from '../types/database';

interface PollOverlayProps {
  poll: Poll;
  votes: PollVote[];
  selectedOption: number | null;
  onVote: (optionIndex: number) => void;
  onDismiss: () => void;
}

export default function PollOverlay({
  poll,
  votes,
  selectedOption,
  onVote,
  onDismiss,
}: PollOverlayProps) {
  const pollVotes = votes.filter((v) => v.poll_id === poll.id);
  const totalVotes = pollVotes.length;
  const hasVoted = selectedOption !== null;
  const isQuiz = poll.correct_index !== null;
  const canSeeStats = hasVoted || poll.show_results || !poll.is_active;
  const revealCorrect = isQuiz && (poll.show_results || !poll.is_active);

  return (
    <div
      className="animate-slide-in-banner absolute left-3 top-14 sm:left-4 sm:top-14 z-30 w-[calc(100%-1.5rem)] max-w-xs sm:max-w-sm rounded-2xl bg-[#141619]/92 backdrop-blur-xl border border-white/[0.08] p-4 space-y-3"
      role="region"
      aria-label={isQuiz ? 'Live MCQ Quiz' : 'Live Poll'}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-lg bg-[#2563EB]/15 text-[#60A5FA] flex items-center justify-center shrink-0">
            <BarChart3 className="w-3.5 h-3.5" strokeWidth={1.75} />
          </div>
          <div>
            <span className="text-[10px] font-semibold uppercase tracking-wider text-[#60A5FA]">
              {isQuiz ? 'Live MCQ Quiz' : 'Live Poll'}
              {!poll.is_active ? ' · Closed' : ''}
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={onDismiss}
          aria-label="Minimize poll"
          className="text-[#64748B] hover:text-[#F8FAFC] p-1 rounded-lg hover:bg-white/[0.06] transition-colors duration-150 ease-out"
        >
          <X className="w-3.5 h-3.5" strokeWidth={1.75} />
        </button>
      </div>

      <p className="text-xs sm:text-[13px] font-medium text-[#F8FAFC] leading-snug">
        {poll.question}
      </p>

      <div className="space-y-1.5">
        {poll.options.map((option, idx) => {
          const count = pollVotes.filter((v) => v.option_index === idx).length;
          const pct = totalVotes > 0 ? Math.round((count / totalVotes) * 100) : 0;
          const isMine = selectedOption === idx;
          const isCorrect = revealCorrect && poll.correct_index === idx;

          if (!canSeeStats && poll.is_active) {
            return (
              <button
                key={idx}
                type="button"
                onClick={() => onVote(idx)}
                className="w-full min-h-[38px] text-left rounded-xl bg-[#1C1F24] hover:bg-[#23272E] border border-white/[0.08] px-3 py-2 text-xs text-[#F8FAFC] transition-all duration-150 ease-out active:scale-[0.99]"
              >
                {option}
              </button>
            );
          }

          return (
            <div
              key={idx}
              className={`relative overflow-hidden rounded-xl border px-3 py-2 text-xs ${
                isCorrect
                  ? 'border-[#10B981]/50 bg-[#10B981]/10'
                  : isMine
                  ? 'border-[#2563EB]/50 bg-[#1C1F24]'
                  : 'border-white/[0.08] bg-[#0B0C0E]/70'
              }`}
            >
              <div
                className={`absolute inset-y-0 left-0 transition-all duration-300 ${
                  isCorrect ? 'bg-[#10B981]/20' : 'bg-[#2563EB]/20'
                }`}
                style={{ width: `${pct}%` }}
              />
              <div className="relative flex items-center justify-between gap-2">
                <span className="font-medium text-[#F8FAFC] flex items-center gap-1.5 min-w-0">
                  <span className="truncate">{option}</span>
                  {isCorrect && (
                    <CheckCircle2 className="w-3.5 h-3.5 text-[#10B981] shrink-0" strokeWidth={1.75} />
                  )}
                </span>
                <span className="text-[11px] text-[#94A3B8] tabular-nums shrink-0">{pct}%</span>
              </div>
            </div>
          );
        })}
      </div>

      <div className="flex items-center justify-between text-[11px] text-[#64748B] tabular-nums">
        <span>{totalVotes} response{totalVotes === 1 ? '' : 's'}</span>
        {hasVoted && !revealCorrect && isQuiz && poll.is_active && (
          <span>Waiting for host to reveal answer</span>
        )}
      </div>
    </div>
  );
}
