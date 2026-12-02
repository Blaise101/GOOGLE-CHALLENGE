import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { CalendarPlus, Trash2 } from 'lucide-react';
import type { ReservationRecord, RoomView } from '../../shared/types';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { api } from '../lib/api';
import { formatDateTime, formatTimeOnly } from '../lib/format';
import { ConfirmDialog } from '../components/ConfirmDialog';

interface ReservationsPageProps {
  refreshSignal: number;
  onOpenAuth: () => void;
  onSelectRoom: (roomId: string) => void;
  onDataMutated: () => void;
}

export function ReservationsPage({
  refreshSignal,
  onOpenAuth,
  onSelectRoom,
  onDataMutated,
}: ReservationsPageProps) {
  const { user } = useAuth();
  const { showToast } = useToast();

  const [scope, setScope] = useState<'upcoming' | 'mine'>('upcoming');
  const [reservations, setReservations] = useState<ReservationRecord[]>([]);
  const [rooms, setRooms] = useState<RoomView[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);

  const [roomId, setRoomId] = useState('');
  const [title, setTitle] = useState('');
  const [purpose, setPurpose] = useState('');
  const [startTime, setStartTime] = useState('');
  const [endTime, setEndTime] = useState('');
  const [busy, setBusy] = useState(false);

  const [cancelTarget, setCancelTarget] = useState<ReservationRecord | null>(
    null,
  );
  const [cancelBusy, setCancelBusy] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [resList, roomList] = await Promise.all([
        api.getReservations({
          upcoming: scope === 'upcoming',
          mine: scope === 'mine' && Boolean(user),
        }),
        api.getRooms({ pageSize: 100 }),
      ]);
      setReservations(resList.items);
      setRooms(roomList.items);
      if (!roomId && roomList.items.length > 0) {
        setRoomId(roomList.items[0].id);
      }
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Unable to load reservations.',
        'error',
      );
    } finally {
      setLoading(false);
    }
  }, [scope, user, roomId, showToast]);

  useEffect(() => {
    if (scope === 'mine' && !user) {
      setReservations([]);
      setLoading(false);
      return;
    }
    void loadData();
  }, [loadData, refreshSignal, scope, user]);

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) {
      onOpenAuth();
      return;
    }
    setBusy(true);
    try {
      await api.createReservation({
        roomId,
        title,
        purpose,
        startTime: new Date(startTime).toISOString(),
        endTime: new Date(endTime).toISOString(),
      });
      showToast('Reservation created.', 'success');
      setShowForm(false);
      setTitle('');
      setPurpose('');
      await loadData();
      onDataMutated();
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Reservation failed.',
        'error',
      );
    } finally {
      setBusy(false);
    }
  };

  const handleCancelConfirm = async () => {
    if (!cancelTarget) return;
    setCancelBusy(true);
    try {
      await api.updateReservation(cancelTarget.id, { status: 'CANCELLED' });
      showToast(`Cancelled "${cancelTarget.title}"`, 'success');
      setCancelTarget(null);
      await loadData();
      onDataMutated();
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Failed to cancel reservation.',
        'error',
      );
    } finally {
      setCancelBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Reservations
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Upcoming scheduled sessions across campus. Rooms automatically show
            as Reserved while a booking is active.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            if (!user) {
              onOpenAuth();
              return;
            }
            setShowForm((v) => !v);
          }}
          className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 px-4 py-2.5 text-xs font-semibold text-white whitespace-nowrap shrink-0"
        >
          <CalendarPlus className="h-4 w-4" aria-hidden="true" />
          <span>{showForm ? 'Close form' : 'New reservation'}</span>
        </button>
      </div>

      {showForm && (
        <form
          onSubmit={handleCreate}
          className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4"
        >
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Schedule a room reservation
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Room
              </label>
              <select
                required
                value={roomId}
                onChange={(e) => setRoomId(e.target.value)}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              >
                {rooms.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name} — {r.buildingName} ({r.capacity} seats)
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Session title
              </label>
              <input
                type="text"
                required
                minLength={2}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. CS 214 Exam Review"
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Start time
              </label>
              <input
                type="datetime-local"
                required
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                End time
              </label>
              <input
                type="datetime-local"
                required
                value={endTime}
                onChange={(e) => setEndTime(e.target.value)}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Purpose (optional)
            </label>
            <input
              type="text"
              value={purpose}
              onChange={(e) => setPurpose(e.target.value)}
              placeholder="Brief description of study session or review clinic"
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
            />
          </div>
          <div className="flex justify-end gap-3">
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="rounded-lg border border-slate-200 dark:border-slate-700 px-4 py-2 text-xs font-medium"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="rounded-lg bg-emerald-700 hover:bg-emerald-800 px-5 py-2 text-xs font-semibold text-white disabled:opacity-60"
            >
              {busy ? 'Confirming...' : 'Confirm reservation'}
            </button>
          </div>
        </form>
      )}

      <div className="inline-flex items-center gap-1 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-1">
        <button
          type="button"
          onClick={() => setScope('upcoming')}
          className={`rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
            scope === 'upcoming'
              ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-sm'
              : 'text-slate-600 dark:text-slate-400'
          }`}
        >
          All upcoming
        </button>
        <button
          type="button"
          onClick={() => setScope('mine')}
          className={`rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
            scope === 'mine'
              ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-sm'
              : 'text-slate-600 dark:text-slate-400'
          }`}
        >
          My reservations
        </button>
      </div>

      {scope === 'mine' && !user ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center">
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Sign in to view and manage your reservations.
          </p>
          <button
            type="button"
            onClick={onOpenAuth}
            className="mt-4 rounded-lg bg-emerald-700 hover:bg-emerald-800 px-4 py-2 text-xs font-semibold text-white"
          >
            Sign in
          </button>
        </div>
      ) : loading ? (
        <div className="h-44 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 animate-pulse" />
      ) : reservations.length === 0 ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center text-sm text-slate-500 dark:text-slate-400">
          No reservations found for this view.
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
                  <th className="py-3 px-4">Session</th>
                  <th className="py-3 px-4">Room</th>
                  <th className="py-3 px-4">Schedule</th>
                  <th className="py-3 px-4">Reserved by</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-sm">
                {reservations.map((res) => {
                  const canCancel =
                    res.status === 'CONFIRMED' &&
                    user &&
                    (user.id === res.userId || user.role === 'ADMIN');
                  return (
                    <tr key={res.id}>
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900 dark:text-slate-100">
                          {res.title}
                        </div>
                        {res.purpose && (
                          <div className="text-xs text-slate-500 dark:text-slate-400">
                            {res.purpose}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => onSelectRoom(res.roomId)}
                          className="font-medium text-emerald-700 dark:text-emerald-400 hover:underline"
                        >
                          {res.roomName}
                        </button>
                        <div className="text-xs text-slate-500 dark:text-slate-400">
                          {res.buildingName}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-xs font-mono tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap">
                        {formatDateTime(res.startTime)} –{' '}
                        {formatTimeOnly(res.endTime)}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        {res.userName}
                      </td>
                      <td className="py-3 px-4 text-xs font-medium text-slate-700 dark:text-slate-300 whitespace-nowrap">
                        {res.status}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        {canCancel ? (
                          <button
                            type="button"
                            onClick={() => setCancelTarget(res)}
                            className="inline-flex items-center gap-1 text-xs font-medium text-red-600 dark:text-red-400 hover:text-red-700"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Cancel</span>
                          </button>
                        ) : (
                          <span className="text-xs text-slate-400">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(cancelTarget)}
        title="Cancel reservation"
        description={`Cancel "${cancelTarget?.title}" for ${cancelTarget?.roomName}?`}
        confirmLabel="Cancel reservation"
        destructive
        busy={cancelBusy}
        onConfirm={handleCancelConfirm}
        onCancel={() => setCancelTarget(null)}
      />
    </div>
  );
}
