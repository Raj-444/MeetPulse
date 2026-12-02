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

  // Compute remaining roster entries so total matches syncedCount (minus Host + active attendees)
  const rosterCount = Math.max(0, syncedCount - 1 - activeAttendees.length);

  // Quantize pool size in 100-entry buckets so 10-second variance ticks do not regenerate the roster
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
    <div className="flex flex-col h-full bg-[#1e2024] text-[#f8fafc]">
      {/* Header */}
      <div className="h-14 px-4 border-b border-[#2c2f36] flex items-center justify-between shrink-0">
        <div className="flex items-center gap-2">
          <h2 className="text-sm font-semibold">People</h2>
          <span className="text-xs font-bold tabular-nums px-2 py-0.5 rounded-full bg-[#2c2f36] text-[#f8fafc]">
            {syncedCount}
          </span>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close participants"
          className="p-1.5 rounded-lg text-[#94a3b8] hover:text-white hover:bg-[#2c2f36] transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Search */}
      <div className="p-3 border-b border-[#2c2f36] shrink-0">
        <div className="relative">
          <Search className="w-4 h-4 text-[#94a3b8] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setVisibleCount(PAGE_SIZE);
            }}
            placeholder="Search for people..."
            maxLength={60}
            className="w-full rounded-xl bg-[#111315] border border-[#2c2f36] pl-9 pr-3 py-2 text-xs text-[#f8fafc] placeholder:text-[#64748b] focus:outline-none focus:border-[#3b82f6] transition-colors"
          />
        </div>
      </div>

      {/* Participant List (Paginated for 60 FPS on mobile WebViews) */}
      <div className="flex-1 overflow-y-auto px-3 py-2 space-y-1">
        {/* 1. Pinned Host */}
        {showHost && (
          <div className="flex items-center justify-between gap-2.5 px-2 py-2 rounded-xl bg-[#10b981]/10 border border-[#10b981]/25 mb-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-full bg-[#10b981] flex items-center justify-center text-xs font-bold text-[#052e16] shrink-0">
                H
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-semibold truncate">Meeting Host</span>
                  <span className="text-[10px] font-semibold uppercase px-1.5 py-0.5 rounded bg-[#10b981]/20 text-[#10b981]">
                    Host
                  </span>
                </div>
                <p className="text-[10px] text-[#94a3b8]">Presenting</p>
              </div>
            </div>
            <Mic className="w-4 h-4 text-[#10b981] shrink-0" />
          </div>
        )}

        {/* 2. Active Attendees */}
        {filteredAttendees.map((person) => {
          const isMe = person.id === currentParticipantId;
          return (
            <div
              key={person.id}
              className="flex items-center justify-between gap-2.5 px-2 py-2 rounded-xl hover:bg-[#2c2f36]/40 transition-colors"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <div
                  className="w-8 h-8 rounded-full flex items-center justify-center text-xs font-semibold text-white shrink-0"
                  style={{ backgroundColor: getAvatarColor(person.display_name) }}
                >
                  {getInitials(person.display_name)}
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-medium truncate">
                    {person.display_name}
                    {isMe && <span className="text-[#94a3b8] ml-1">(You)</span>}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {person.hand_raised && (
                  <Hand className="w-3.5 h-3.5 text-amber-400" aria-label="Hand raised" />
                )}
                <MicOff className="w-3.5 h-3.5 text-[#94a3b8]" />
              </div>
            </div>
          );
        })}

        {/* 3. Paginated Room Roster */}
        {paginatedRoster.map((person) => (
          <div
            key={person.id}
            className="flex items-center justify-between gap-2.5 px-2 py-2 rounded-xl hover:bg-[#2c2f36]/40 transition-colors"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <div
                className="w-8 h-8 rounded-full flex items-center justify-center text-xs font-semibold text-white shrink-0"
                style={{ backgroundColor: getAvatarColor(person.display_name) }}
              >
                {getInitials(person.display_name)}
              </div>
              <p className="text-xs font-medium truncate">{person.display_name}</p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {person.hand_raised && (
                <Hand className="w-3.5 h-3.5 text-amber-400" aria-label="Hand raised" />
              )}
              <MicOff className="w-3.5 h-3.5 text-[#94a3b8]" />
            </div>
          </div>
        ))}

        {/* Pagination Loader */}
        {remainingRoster > 0 && (
          <div className="pt-2 pb-4">
            <button
              type="button"
              onClick={() => setVisibleCount((prev) => prev + PAGE_SIZE)}
              className="w-full rounded-xl bg-[#2c2f36] hover:bg-[#383c45] py-2 text-xs font-medium text-[#f8fafc] transition-colors"
            >
              Load more ({remainingRoster} remaining)
            </button>
          </div>
        )}

        {!showHost && filteredAttendees.length === 0 && filteredRoster.length === 0 && (
          <p className="text-center text-xs text-[#94a3b8] py-8">
            No participants match &ldquo;{search}&rdquo;
          </p>
        )}
      </div>
    </div>
  );
}
