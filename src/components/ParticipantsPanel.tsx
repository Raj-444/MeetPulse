import { useMemo, useState } from 'react';
import { Hand, Mic, MicOff, Search, X } from 'lucide-react';
import type { Participant } from '../types/database';
import {
  buildRoomRoster,
  getAvatarColor,
  getInitials,
} from '../utils/rosterDirectory';

interface ParticipantsPanelProps {
  roomId: string;
  syncedCount: number;
  activeAttendees: Participant[];
  currentParticipantId: string | null;
  onClose: () => void;
}

const PAGE_SIZE = 30;

export default function ParticipantsPanel({
  roomId,
  syncedCount,
  activeAttendees,
  currentParticipantId,
  onClose,
}: ParticipantsPanelProps) {
  const [search, setSearch] = useState('');
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

  const rosterCount = Math.max(0, syncedCount - 1 - activeAttendees.length);
  const poolCapacity = Math.max(400, Math.ceil(rosterCount / 100) * 100);

  const rosterPool = useMemo(
    () => buildRoomRoster(roomId, poolCapacity),
    [roomId, poolCapacity]
  );

  const activeRoster = useMemo(
    () => rosterPool.slice(0, rosterCount),
    [rosterPool, rosterCount]
  );

  const normalizedQuery = search.trim().toLowerCase();

  const filteredAttendees = useMemo(() => {
    if (!normalizedQuery) return activeAttendees;
    return activeAttendees.filter((p) =>
      p.display_name.toLowerCase().includes(normalizedQuery)
    );
  }, [activeAttendees, normalizedQuery]);

  const filteredRoster = useMemo(() => {
    if (!normalizedQuery) return activeRoster;
    return activeRoster.filter((p) =>
      p.display_name.toLowerCase().includes(normalizedQuery)
    );
  }, [activeRoster, normalizedQuery]);

  const paginatedRoster = useMemo(
    () => filteredRoster.slice(0, visibleCount),
    [filteredRoster, visibleCount]
  );

  const remainingRoster = Math.max(0, filteredRoster.length - paginatedRoster.length);
  const showHost =
    !normalizedQuery || 'host'.includes(normalizedQuery) || 'presenter'.includes(normalizedQuery);

  return (
    <div className="flex flex-col h-full bg-[#141619] text-[#F8FAFC]">
      {/* Header */}
      <div className="h-14 px-4 border-b border-white/[0.08] flex items-center justify-between shrink-0">
        <div className="flex items-center gap-2">
          <h2 className="text-sm font-semibold tracking-[-0.02em]">People</h2>
          <span className="text-xs font-medium tabular-nums px-2 py-0.5 rounded-full bg-[#1C1F24] border border-white/[0.08] text-[#94A3B8]">
            {syncedCount}
          </span>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close participants"
          className="w-8 h-8 rounded-lg text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-[#1C1F24] flex items-center justify-center transition-colors duration-150 ease-out"
        >
          <X className="w-4 h-4" strokeWidth={1.75} />
        </button>
      </div>

      {/* Search */}
      <div className="p-3 border-b border-white/[0.08] shrink-0">
        <div className="relative">
          <Search
            className="w-3.5 h-3.5 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2"
            strokeWidth={1.75}
          />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setVisibleCount(PAGE_SIZE);
            }}
            placeholder="Search people..."
            maxLength={60}
            className="w-full h-9 rounded-xl bg-[#1C1F24] hover:bg-[#23272E] border border-white/[0.08] pl-8 pr-3 text-xs text-[#F8FAFC] placeholder:text-[#64748B] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/60 transition-colors duration-150 ease-out"
          />
        </div>
      </div>

      {/* Paginated Participant List */}
      <div className="flex-1 overflow-y-auto px-3 py-2 space-y-0.5">
        {/* 1. Pinned Host */}
        {showHost && (
          <div className="flex items-center justify-between gap-2.5 px-2.5 py-2 rounded-xl bg-[#10B981]/[0.07] border border-[#10B981]/20 mb-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-7 h-7 rounded-full bg-[#10B981] flex items-center justify-center text-[11px] font-semibold text-[#052E16] shrink-0">
                H
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-medium truncate">Meeting Host</span>
                  <span className="text-[10px] font-medium uppercase tracking-wide px-1.5 py-0.5 rounded bg-[#10B981]/15 text-[#10B981]">
                    Host
                  </span>
                </div>
              </div>
            </div>
            <Mic className="w-3.5 h-3.5 text-[#10B981] shrink-0" strokeWidth={1.75} />
          </div>
        )}

        {/* 2. Active Attendees */}
        {filteredAttendees.map((person) => {
          const isMe = person.id === currentParticipantId;
          return (
            <div
              key={person.id}
              className="flex items-center justify-between gap-2.5 px-2.5 py-2 rounded-xl hover:bg-[#1C1F24]/70 transition-colors duration-150 ease-out"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <div
                  className="w-7 h-7 rounded-full border border-white/[0.08] flex items-center justify-center text-[10px] font-medium text-[#E2E8F0] shrink-0"
                  style={{ backgroundColor: getAvatarColor(person.display_name) }}
                >
                  {getInitials(person.display_name)}
                </div>
                <p className="text-xs font-medium text-[#F8FAFC] truncate flex items-center gap-1.5">
                  <span className="truncate">{person.display_name}</span>
                  {isMe && <span className="text-[#64748B] shrink-0">(You)</span>}
                  {person.role === 'cohost' && (
                    <span className="text-[9px] font-medium uppercase px-1.5 py-0.5 rounded bg-[#2563EB]/15 text-[#60A5FA] shrink-0">
                      Co-host
                    </span>
                  )}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {person.hand_raised && (
                  <Hand
                    className="w-3.5 h-3.5 text-[#60A5FA]"
                    strokeWidth={1.75}
                    aria-label="Hand raised"
                  />
                )}
                {person.is_muted ? (
                  <MicOff className="w-3.5 h-3.5 text-[#64748B]" strokeWidth={1.75} />
                ) : (
                  <Mic className="w-3.5 h-3.5 text-[#10B981]" strokeWidth={1.75} />
                )}
              </div>
            </div>
          );
        })}

        {/* 3. Paginated Room Roster */}
        {paginatedRoster.map((person) => (
          <div
            key={person.id}
            className="flex items-center justify-between gap-2.5 px-2.5 py-2 rounded-xl hover:bg-[#1C1F24]/70 transition-colors duration-150 ease-out"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <div
                className="w-7 h-7 rounded-full border border-white/[0.08] flex items-center justify-center text-[10px] font-medium text-[#E2E8F0] shrink-0"
                style={{ backgroundColor: getAvatarColor(person.display_name) }}
              >
                {getInitials(person.display_name)}
              </div>
              <p className="text-xs font-normal text-[#E2E8F0] truncate">{person.display_name}</p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {person.hand_raised && (
                <Hand
                  className="w-3.5 h-3.5 text-[#60A5FA]"
                  strokeWidth={1.75}
                  aria-label="Hand raised"
                />
              )}
              <MicOff className="w-3.5 h-3.5 text-[#64748B]" strokeWidth={1.75} />
            </div>
          </div>
        ))}

        {/* Pagination Loader */}
        {remainingRoster > 0 && (
          <div className="pt-2 pb-4">
            <button
              type="button"
              onClick={() => setVisibleCount((prev) => prev + PAGE_SIZE)}
              className="w-full min-h-[38px] rounded-xl bg-[#1C1F24] hover:bg-[#23272E] border border-white/[0.08] text-xs font-medium text-[#94A3B8] hover:text-[#F8FAFC] transition-colors duration-150 ease-out active:scale-[0.98]"
            >
              Load more ({remainingRoster})
            </button>
          </div>
        )}

        {!showHost && filteredAttendees.length === 0 && filteredRoster.length === 0 && (
          <p className="text-center text-xs text-[#64748B] py-8">
            No results for &ldquo;{search}&rdquo;
          </p>
        )}
      </div>
    </div>
  );
}
