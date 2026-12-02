import { useState, type FormEvent } from 'react';
import {
  ArrowRight,
  Building2,
  Clock,
  LogOut,
  Search,
} from 'lucide-react';
import type {
  DashboardSummary,
  RoomType,
  RoomView,
} from '../../shared/types';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { api } from '../lib/api';
import { formatRelativeTime, formatRoomType, formatTimeOnly } from '../lib/format';
import { RoomCard } from '../components/RoomCard';
import { StatusIndicator } from '../components/StatusBadge';

interface HomePageProps {
  summary: DashboardSummary | null;
  availableRooms: RoomView[];
  recentRooms: RoomView[];
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  onNavigateDiscover: (opts?: { search?: string; roomType?: RoomType | '' }) => void;
  onSelectRoom: (roomId: string) => void;
  onDataMutated: () => void;
}

const QUICK_FILTERS: Array<{ label: string; value: RoomType | '' }> = [
  { label: 'All spaces', value: '' },
  { label: 'Study rooms', value: 'STUDY_ROOM' },
  { label: 'Classrooms', value: 'CLASSROOM' },
  { label: 'Computer labs', value: 'COMPUTER_LAB' },
];

export function HomePage({
  summary,
  availableRooms,
  recentRooms,
  loading,
  error,
  onRetry,
  onNavigateDiscover,
  onSelectRoom,
  onDataMutated,
}: HomePageProps) {
  const { activeCheckIn, setActiveCheckIn } = useAuth();
  const { showToast } = useToast();
  const [searchInput, setSearchInput] = useState('');
  const [quickType, setQuickType] = useState<RoomType | ''>('');
  const [checkingOut, setCheckingOut] = useState(false);

  const handleSearchSubmit = (e: FormEvent) => {
    e.preventDefault();
    onNavigateDiscover({ search: searchInput.trim(), roomType: quickType });
  };

  const handleQuickCheckout = async () => {
    if (!activeCheckIn) return;
    setCheckingOut(true);
    try {
      await api.checkOut(activeCheckIn.id);
      setActiveCheckIn(null);
      showToast(`Checked out of ${activeCheckIn.roomName}`, 'success');
      onDataMutated();
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Unable to check out.',
        'error',
      );
    } finally {
      setCheckingOut(false);
    }
  };

  const filteredAvailable = quickType
    ? availableRooms.filter((r) => r.roomType === quickType)
    : availableRooms;

  return (
    <div className="space-y-10">
      {/* Hero & Search */}
      <section className="space-y-6 pt-2">
        <div className="max-w-2xl">
          <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 dark:text-slate-100 [text-wrap:balance]">
            Find your space. Focus on your work.
          </h1>
          <p className="mt-2.5 text-base text-slate-600 dark:text-slate-400 leading-relaxed">
            Check verified campus room availability across study rooms,
            classrooms, and computer laboratories before walking across campus.
          </p>
        </div>

        <form
          onSubmit={handleSearchSubmit}
          className="flex flex-col sm:flex-row gap-3 max-w-3xl"
        >
          <div className="relative flex-1">
            <Search
              className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search by room number, building, or facility (e.g. NMH 104, Projector, Lab)..."
              aria-label="Search campus rooms"
              className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 pl-10 pr-4 py-3 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
            />
          </div>
          <button
            type="submit"
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 px-6 py-3 text-sm font-semibold text-white transition-colors whitespace-nowrap shrink-0"
          >
            <span>Find rooms</span>
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </form>

        {/* Quick type filters */}
        <div
          className="inline-flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-1"
          role="group"
          aria-label="Quick room type filters"
        >
          {QUICK_FILTERS.map((f) => (
            <button
              key={f.label}
              type="button"
              onClick={() => setQuickType(f.value)}
              className={`rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                quickType === f.value
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </section>

      {/* Active Student Check-in Banner */}
      {activeCheckIn && (
        <section className="rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/70 dark:bg-emerald-950/25 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="text-xs font-medium text-emerald-800 dark:text-emerald-300">
              Your active check-in
            </div>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-semibold text-slate-900 dark:text-slate-100">
              <button
                type="button"
                onClick={() => onSelectRoom(activeCheckIn.roomId)}
                className="underline decoration-emerald-600/40 hover:decoration-emerald-600 underline-offset-4"
              >
                {activeCheckIn.roomName}
              </button>
              <span className="font-normal text-slate-600 dark:text-slate-400">
                {activeCheckIn.buildingName} · {activeCheckIn.floorLabel}
              </span>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400 flex items-center gap-1.5 font-mono tabular-nums">
              <Clock className="h-3.5 w-3.5" aria-hidden="true" />
              <span>
                Auto-expires at {formatTimeOnly(activeCheckIn.expectedCheckoutAt)}
              </span>
            </p>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => onSelectRoom(activeCheckIn.roomId)}
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              View room
            </button>
            <button
              type="button"
              onClick={handleQuickCheckout}
              disabled={checkingOut}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 px-4 py-2 text-xs font-semibold hover:bg-slate-800 dark:hover:bg-white disabled:opacity-60 whitespace-nowrap"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{checkingOut ? 'Checking out...' : 'Check out'}</span>
            </button>
          </div>
        </section>
      )}

      {/* Live Availability Summary Strip */}
      <section aria-label="Live campus availability summary">
        <div className="grid grid-cols-2 sm:grid-cols-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800">
          {[
            {
              label: 'Total rooms',
              value: summary?.totalRooms ?? 0,
              accent: 'text-slate-900 dark:text-slate-100',
              statusFilter: '' as const,
            },
            {
              label: 'Available',
              value: summary?.availableRooms ?? 0,
              accent: 'text-emerald-700 dark:text-emerald-400',
              statusFilter: 'AVAILABLE' as const,
            },
            {
              label: 'Occupied',
              value: summary?.occupiedRooms ?? 0,
              accent: 'text-red-700 dark:text-red-400',
              statusFilter: 'OCCUPIED' as const,
            },
            {
              label: 'Reserved',
              value: summary?.reservedRooms ?? 0,
              accent: 'text-amber-700 dark:text-amber-400',
              statusFilter: 'RESERVED' as const,
            },
            {
              label: 'Unknown',
              value: summary?.unknownRooms ?? 0,
              accent: 'text-neutral-600 dark:text-neutral-400',
              statusFilter: 'UNKNOWN' as const,
            },
          ].map((stat, idx) => (
            <button
              key={stat.label}
              type="button"
              onClick={() =>
                onNavigateDiscover(
                  stat.statusFilter ? { roomType: quickType } : undefined,
                )
              }
              className={`p-4 sm:p-5 text-left hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors ${
                idx === 4 ? 'col-span-2 sm:col-span-1' : ''
              }`}
            >
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                {stat.label}
              </div>
              <div
                className={`mt-1.5 text-2xl font-bold font-mono tabular-nums ${stat.accent}`}
              >
                {loading && !summary ? '—' : stat.value}
              </div>
            </button>
          ))}
        </div>
      </section>

      {error && (
        <div className="rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50/70 dark:bg-red-950/30 p-4 flex items-center justify-between gap-4">
          <p className="text-sm text-red-700 dark:text-red-300">{error}</p>
          <button
            type="button"
            onClick={onRetry}
            className="rounded-lg border border-red-300 dark:border-red-800 px-3 py-1.5 text-xs font-medium text-red-800 dark:text-red-200 hover:bg-red-100 dark:hover:bg-red-900/40 whitespace-nowrap"
          >
            Retry
          </button>
        </div>
      )}

      {/* Currently Available Rooms */}
      <section className="space-y-4">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              Currently available rooms
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Rooms recently verified as open for study.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigateDiscover({ roomType: quickType })}
            className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:text-emerald-800 dark:hover:text-emerald-300 whitespace-nowrap"
          >
            <span>Browse all rooms</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>

        {loading && availableRooms.length === 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {[1, 2, 3].map((n) => (
              <div
                key={n}
                className="h-44 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 animate-pulse"
              >
                <div className="h-4 w-2/3 rounded bg-slate-200 dark:bg-slate-800" />
                <div className="mt-2 h-3 w-1/2 rounded bg-slate-100 dark:bg-slate-800/70" />
                <div className="mt-6 h-3 w-full rounded bg-slate-100 dark:bg-slate-800/70" />
              </div>
            ))}
          </div>
        ) : filteredAvailable.length === 0 ? (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center">
            <Building2
              className="mx-auto h-7 w-7 text-slate-400"
              aria-hidden="true"
            />
            <h3 className="mt-3 text-sm font-semibold text-slate-900 dark:text-slate-100">
              No verified available rooms match this filter right now
            </h3>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Rooms without recent verification appear as Unknown in the full
              directory until checked in or reported.
            </p>
            <button
              type="button"
              onClick={() => onNavigateDiscover({ roomType: quickType })}
              className="mt-4 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 px-4 py-2 text-xs font-medium hover:bg-slate-800 dark:hover:bg-white"
            >
              View all rooms
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {filteredAvailable.slice(0, 6).map((room) => (
              <RoomCard key={room.id} room={room} onSelect={onSelectRoom} />
            ))}
          </div>
        )}
      </section>

      {/* Recently Updated Rooms */}
      <section className="space-y-4">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              Recently updated rooms
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Latest verified check-ins, checkouts, reservations, and status
              expirations.
            </p>
          </div>
        </div>

        <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
                  <th className="py-3 px-4">Room</th>
                  <th className="py-3 px-4">Type</th>
                  <th className="py-3 px-4 text-right">Seats</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 hidden md:table-cell">Verification</th>
                  <th className="py-3 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody>
                {recentRooms.slice(0, 6).map((room) => (
                  <tr
                    key={room.id}
                    className="border-b last:border-b-0 border-slate-100 dark:border-slate-800/80 hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                  >
                    <td className="py-3 px-4">
                      <button
                        type="button"
                        onClick={() => onSelectRoom(room.id)}
                        className="font-medium text-sm text-slate-900 dark:text-slate-100 hover:text-emerald-700 dark:hover:text-emerald-400 text-left"
                      >
                        {room.name}
                      </button>
                      <div className="text-xs text-slate-500 dark:text-slate-400">
                        {room.buildingName} · {room.floorLabel}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                      {formatRoomType(room.roomType)}
                    </td>
                    <td className="py-3 px-4 text-xs text-right font-mono tabular-nums text-slate-700 dark:text-slate-200 whitespace-nowrap">
                      {room.activeCheckInCount > 0
                        ? `${room.remainingSeats}/${room.capacity}`
                        : room.capacity}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <StatusIndicator status={room.computedStatus} />
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-500 dark:text-slate-400 hidden md:table-cell">
                      <span className="font-mono tabular-nums">
                        {formatRelativeTime(room.lastVerifiedAt)}
                      </span>
                      <span aria-hidden="true"> · </span>
                      <span>{room.reliabilityMessage}</span>
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => onSelectRoom(room.id)}
                        className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:text-emerald-800 dark:hover:text-emerald-300"
                      >
                        Details
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* Transparent Demo Data Notice */}
      <p className="text-xs text-slate-500 dark:text-slate-400">
        Sample campus buildings and rooms are seeded for local evaluation and do
        not reflect live physical sensor telemetry.
      </p>
    </div>
  );
}
