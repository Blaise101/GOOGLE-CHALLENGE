import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CalendarPlus,
  Clock,
  Flag,
  LogIn,
  LogOut,
} from 'lucide-react';
import type {
  ReservationRecord,
  RoomReportRecord,
  RoomStatusHistoryRecord,
  RoomView,
} from '../../shared/types';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { api } from '../lib/api';
import {
  formatDateTime,
  formatRelativeTime,
  formatReportStatus,
  formatRoomStatus,
  formatRoomType,
  formatTimeOnly,
} from '../lib/format';
import { ReportModal } from '../components/ReportModal';
import { formatReliabilityLabel, StatusIndicator } from '../components/StatusBadge';

interface RoomDetailsPageProps {
  roomId: string;
  refreshSignal: number;
  onBack: () => void;
  onOpenAuth: () => void;
  onDataMutated: () => void;
}

export function RoomDetailsPage({
  roomId,
  refreshSignal,
  onBack,
  onOpenAuth,
  onDataMutated,
}: RoomDetailsPageProps) {
  const { user, activeCheckIn, setActiveCheckIn } = useAuth();
  const { showToast } = useToast();

  const [room, setRoom] = useState<RoomView | null>(null);
  const [history, setHistory] = useState<RoomStatusHistoryRecord[]>([]);
  const [upcomingReservations, setUpcomingReservations] = useState<
    ReservationRecord[]
  >([]);
  const [recentReports, setRecentReports] = useState<RoomReportRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [durationMinutes, setDurationMinutes] = useState(120);
  const [checkInNote, setCheckInNote] = useState('');
  const [actionBusy, setActionBusy] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);

  // Quick reservation form state
  const [showReserveForm, setShowReserveForm] = useState(false);
  const [resTitle, setResTitle] = useState('');
  const [resPurpose, setResPurpose] = useState('');
  const [resStart, setResStart] = useState('');
  const [resEnd, setResEnd] = useState('');
  const [resBusy, setResBusy] = useState(false);

  const loadDetails = useCallback(async () => {
    setError(null);
    try {
      const data = await api.getRoomDetails(roomId);
      setRoom(data.room);
      setHistory(data.history);
      setUpcomingReservations(data.upcomingReservations);
      setRecentReports(data.recentReports);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to load room details.',
      );
    } finally {
      setLoading(false);
    }
  }, [roomId]);

  useEffect(() => {
    setLoading(true);
    void loadDetails();
  }, [loadDetails, refreshSignal]);

  const isCheckedIntoThisRoom = activeCheckIn?.roomId === roomId;
  const isCheckedIntoOtherRoom =
    Boolean(activeCheckIn) && activeCheckIn?.roomId !== roomId;

  const canCheckIn =
    Boolean(room) &&
    room!.isActive &&
    room!.computedStatus !== 'UNAVAILABLE' &&
    room!.computedStatus !== 'RESERVED' &&
    room!.activeCheckInCount < room!.capacity &&
    !isCheckedIntoOtherRoom;

  const handleCheckIn = async () => {
    if (!user) {
      onOpenAuth();
      return;
    }
    if (!room) return;
    setActionBusy(true);
    try {
      const res = await api.checkIn(room.id, {
        durationMinutes,
        note: checkInNote.trim() || undefined,
      });
      setActiveCheckIn(res.checkIn);
      setRoom(res.room);
      setCheckInNote('');
      showToast(`Checked into ${room.name}`, 'success');
      await loadDetails();
      onDataMutated();
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Unable to check in.',
        'error',
      );
    } finally {
      setActionBusy(false);
    }
  };

  const handleCheckOut = async () => {
    if (!activeCheckIn) return;
    setActionBusy(true);
    try {
      const res = await api.checkOut(activeCheckIn.id);
      setActiveCheckIn(null);
      setRoom(res.room);
      showToast(`Checked out of ${activeCheckIn.roomName}`, 'success');
      await loadDetails();
      onDataMutated();
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Unable to check out.',
        'error',
      );
    } finally {
      setActionBusy(false);
    }
  };

  const handleReserveSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) {
      onOpenAuth();
      return;
    }
    setResBusy(true);
    try {
      await api.createReservation({
        roomId,
        title: resTitle,
        purpose: resPurpose,
        startTime: new Date(resStart).toISOString(),
        endTime: new Date(resEnd).toISOString(),
      });
      showToast('Reservation confirmed.', 'success');
      setShowReserveForm(false);
      setResTitle('');
      setResPurpose('');
      await loadDetails();
      onDataMutated();
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Unable to create reservation.',
        'error',
      );
    } finally {
      setResBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="space-y-6 animate-pulse">
        <div className="h-5 w-32 rounded bg-slate-200 dark:bg-slate-800" />
        <div className="h-44 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900" />
        <div className="h-64 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900" />
      </div>
    );
  }

  if (error || !room) {
    return (
      <div className="space-y-4">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>Back to rooms</span>
        </button>
        <div className="rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50/70 dark:bg-red-950/30 p-6">
          <p className="text-sm text-red-700 dark:text-red-300">
            {error || 'Room not found.'}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <div>
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 transition-colors"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>Back to rooms</span>
        </button>
      </div>

      {/* Room Summary Header */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
        <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
              {room.name}
            </h1>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              {room.buildingName} ({room.buildingCode}) · {room.floorLabel} ·{' '}
              {formatRoomType(room.roomType)} ·{' '}
              <span className="tabular-nums">
                {room.walkingMinutesFromCenter}m walk from central quad
              </span>
            </p>
          </div>
          <div className="shrink-0">
            <StatusIndicator status={room.computedStatus} size="lg" />
          </div>
        </div>

        {room.description && (
          <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed max-w-3xl">
            {room.description}
          </p>
        )}

        {/* Stale / Unknown Warning */}
        {(room.isStale || room.computedStatus === 'UNKNOWN') && (
          <div className="flex items-start gap-3 rounded-lg border border-amber-300 dark:border-amber-800/80 bg-amber-50/70 dark:bg-amber-950/30 p-4 text-sm text-amber-900 dark:text-amber-200">
            <AlertTriangle
              className="h-5 w-5 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5"
              aria-hidden="true"
            />
            <div>
              <div className="font-semibold">
                Availability information is outdated or unverified
              </div>
              <p className="mt-0.5 text-xs text-amber-800 dark:text-amber-300 leading-relaxed">
                {room.reliabilityMessage}. AshesiSpace never assumes a room is
                free without recent verification. Check in when you arrive or
                submit a quick status report.
              </p>
            </div>
          </div>
        )}

        {/* Key Facts Grid */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-2 border-t border-slate-100 dark:border-slate-800">
          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">
              Capacity
            </div>
            <div className="mt-1 text-base font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
              {room.capacity} seats
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">
              Active check-ins
            </div>
            <div className="mt-1 text-base font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
              {room.activeCheckInCount} / {room.capacity}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">
              Last status update
            </div>
            <div className="mt-1 text-sm font-medium font-mono tabular-nums text-slate-900 dark:text-slate-100">
              {formatRelativeTime(room.lastVerifiedAt)}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">
              Reliability
            </div>
            <div className="mt-1 text-sm font-medium text-slate-900 dark:text-slate-100">
              {formatReliabilityLabel(room.reliability)}
            </div>
          </div>
        </div>

        <div className="text-xs text-slate-500 dark:text-slate-400">
          Status basis: {room.reliabilityMessage}
          {room.lastVerifiedAt
            ? ` · Verified ${formatDateTime(room.lastVerifiedAt)}`
            : ''}
        </div>

        {room.facilities.length > 0 && (
          <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Facilities
            </div>
            <p className="mt-1 text-sm text-slate-800 dark:text-slate-200">
              {room.facilities.join(' · ')}
            </p>
          </div>
        )}
      </section>

      {/* Check-in, Check-out, Report & Reservation Actions */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Room check-in & status actions
              </h2>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Checking in reserves your seat against capacity and updates live
                campus occupancy.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setReportOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              <Flag className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Report status</span>
            </button>
          </div>

          {isCheckedIntoThisRoom && activeCheckIn ? (
            <div className="rounded-lg border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/70 dark:bg-emerald-950/25 p-4 space-y-3">
              <div className="text-sm font-semibold text-emerald-900 dark:text-emerald-200">
                You are currently checked into {room.name}
              </div>
              <p className="text-xs text-emerald-800 dark:text-emerald-300 flex items-center gap-1.5 font-mono tabular-nums">
                <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  Checked in {formatTimeOnly(activeCheckIn.checkedInAt)} ·
                  Expires {formatTimeOnly(activeCheckIn.expectedCheckoutAt)}
                </span>
              </p>
              <button
                type="button"
                onClick={handleCheckOut}
                disabled={actionBusy}
                className="inline-flex items-center gap-2 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 px-4 py-2.5 text-xs font-semibold hover:bg-slate-800 dark:hover:bg-white disabled:opacity-60"
              >
                <LogOut className="h-4 w-4" aria-hidden="true" />
                <span>{actionBusy ? 'Checking out...' : 'Check out now'}</span>
              </button>
            </div>
          ) : isCheckedIntoOtherRoom && activeCheckIn ? (
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 p-4 text-sm text-slate-700 dark:text-slate-300 space-y-2">
              <p>
                You currently have an active check-in in{' '}
                <span className="font-semibold">{activeCheckIn.roomName}</span>.
                Students may hold one active check-in at a time.
              </p>
              <button
                type="button"
                onClick={handleCheckOut}
                disabled={actionBusy}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Check out from {activeCheckIn.roomName}</span>
              </button>
            </div>
          ) : room.computedStatus === 'UNAVAILABLE' ||
            room.computedStatus === 'RESERVED' ||
            room.activeCheckInCount >= room.capacity ? (
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 p-4 text-sm text-slate-600 dark:text-slate-400">
              {room.computedStatus === 'UNAVAILABLE' &&
                'Check-in is disabled while this room is marked unavailable.'}
              {room.computedStatus === 'RESERVED' &&
                `Check-in is blocked during active reservation${
                  room.activeReservation
                    ? `: ${room.activeReservation.title} (until ${formatTimeOnly(room.activeReservation.endTime)})`
                    : '.'
                }`}
              {room.computedStatus !== 'UNAVAILABLE' &&
                room.computedStatus !== 'RESERVED' &&
                room.activeCheckInCount >= room.capacity &&
                `This room is currently at full capacity (${room.capacity}/${room.capacity} seats taken).`}
            </div>
          ) : (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="checkin-duration"
                    className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1"
                  >
                    Planned study duration
                  </label>
                  <select
                    id="checkin-duration"
                    value={durationMinutes}
                    onChange={(e) =>
                      setDurationMinutes(Number.parseInt(e.target.value, 10))
                    }
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                  >
                    <option value={60}>1 hour</option>
                    <option value={120}>2 hours (default)</option>
                    <option value={180}>3 hours</option>
                    <option value={240}>4 hours</option>
                  </select>
                </div>
                <div>
                  <label
                    htmlFor="checkin-note"
                    className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1"
                  >
                    Optional study note
                  </label>
                  <input
                    id="checkin-note"
                    type="text"
                    maxLength={120}
                    value={checkInNote}
                    onChange={(e) => setCheckInNote(e.target.value)}
                    placeholder="e.g. Exam review group"
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>

              <button
                type="button"
                disabled={!canCheckIn || actionBusy}
                onClick={handleCheckIn}
                className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 px-5 py-2.5 text-sm font-semibold text-white transition-colors disabled:opacity-50 whitespace-nowrap"
              >
                <LogIn className="h-4 w-4" aria-hidden="true" />
                <span>
                  {!user
                    ? 'Sign in to check in'
                    : actionBusy
                      ? 'Checking in...'
                      : 'Check in to this room'}
                </span>
              </button>
            </div>
          )}
        </section>

        {/* Reservations for this Room */}
        <section className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Upcoming reservations
            </h2>
            <button
              type="button"
              onClick={() => {
                if (!user) {
                  onOpenAuth();
                  return;
                }
                setShowReserveForm((v) => !v);
              }}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:text-emerald-800 whitespace-nowrap"
            >
              <CalendarPlus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{showReserveForm ? 'Close' : 'Reserve room'}</span>
            </button>
          </div>

          {showReserveForm && (
            <form
              onSubmit={handleReserveSubmit}
              className="space-y-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 p-4"
            >
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Session title
                </label>
                <input
                  type="text"
                  required
                  minLength={2}
                  value={resTitle}
                  onChange={(e) => setResTitle(e.target.value)}
                  placeholder="Algorithms study clinic"
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-sm"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Start time
                  </label>
                  <input
                    type="datetime-local"
                    required
                    value={resStart}
                    onChange={(e) => setResStart(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    End time
                  </label>
                  <input
                    type="datetime-local"
                    required
                    value={resEnd}
                    onChange={(e) => setResEnd(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Purpose (optional)
                </label>
                <input
                  type="text"
                  value={resPurpose}
                  onChange={(e) => setResPurpose(e.target.value)}
                  placeholder="Course or study group purpose"
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-sm"
                />
              </div>
              <button
                type="submit"
                disabled={resBusy}
                className="w-full rounded-lg bg-emerald-700 hover:bg-emerald-800 px-4 py-2 text-xs font-semibold text-white disabled:opacity-60"
              >
                {resBusy ? 'Booking...' : 'Confirm reservation'}
              </button>
            </form>
          )}

          {upcomingReservations.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400 py-2">
              No upcoming reservations scheduled for this room.
            </p>
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {upcomingReservations.map((res) => (
                <li key={res.id} className="py-3 first:pt-0 last:pb-0">
                  <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                    {res.title}
                  </div>
                  <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                    {formatDateTime(res.startTime)} –{' '}
                    {formatTimeOnly(res.endTime)} · {res.userName}
                  </div>
                  {res.purpose && (
                    <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                      {res.purpose}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {/* Availability History & Recent Reports */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Availability history
          </h2>
          {history.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              No status transitions recorded yet.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
                    <th className="py-2 pr-4">Time</th>
                    <th className="py-2 pr-4">Status</th>
                    <th className="py-2">Reason</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                  {history.map((item) => (
                    <tr key={item.id}>
                      <td className="py-2.5 pr-4 font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        {formatDateTime(item.createdAt)}
                      </td>
                      <td className="py-2.5 pr-4 font-semibold text-slate-800 dark:text-slate-200 whitespace-nowrap">
                        {formatRoomStatus(item.newStatus)}
                      </td>
                      <td className="py-2.5 text-slate-600 dark:text-slate-300">
                        {item.reason}
                        {item.actorName ? ` · ${item.actorName}` : ''}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Recent student reports
          </h2>
          {recentReports.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              No reports submitted for this room yet.
            </p>
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {recentReports.map((rep) => (
                <li key={rep.id} className="py-3 first:pt-0 last:pb-0 space-y-1">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-slate-900 dark:text-slate-100">
                      {formatReportStatus(rep.reportedStatus)}
                    </span>
                    <span className="text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                      {formatRelativeTime(rep.createdAt)} ·{' '}
                      {rep.verificationStatus.toLowerCase()}
                    </span>
                  </div>
                  {rep.comment && (
                    <p className="text-xs text-slate-600 dark:text-slate-400">
                      {rep.comment}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <ReportModal
        open={reportOpen}
        roomId={room.id}
        roomName={room.name}
        onClose={() => setReportOpen(false)}
        onSubmitted={() => {
          void loadDetails();
          onDataMutated();
        }}
      />
    </div>
  );
}
