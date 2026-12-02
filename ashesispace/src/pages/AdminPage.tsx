import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Check,
  Edit3,
  Plus,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import type {
  Building,
  DashboardSummary,
  Floor,
  PaginatedResponse,
  PublicUser,
  ReservationRecord,
  RoomReportRecord,
  RoomStatus,
  RoomType,
  RoomView,
  SystemSettings,
} from '../../shared/types';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { api } from '../lib/api';
import {
  COMMON_FACILITIES,
  formatDateTime,
  formatRelativeTime,
  formatReportStatus,
  formatRoomType,
  formatTimeOnly,
} from '../lib/format';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { StatusIndicator } from '../components/StatusBadge';

type AdminTab = 'overview' | 'rooms' | 'buildings' | 'reservations' | 'settings';

interface AdminPageProps {
  refreshSignal: number;
  onOpenAuth: (mode?: 'login' | 'register' | 'claim-admin') => void;
  onSelectRoom: (roomId: string) => void;
  onDataMutated: () => void;
}

export function AdminPage({
  refreshSignal,
  onOpenAuth,
  onSelectRoom,
  onDataMutated,
}: AdminPageProps) {
  const { user, adminExists } = useAuth();
  const { showToast } = useToast();

  const [tab, setTab] = useState<AdminTab>('overview');
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [reports, setReports] = useState<RoomReportRecord[]>([]);
  const [settings, setSettings] = useState<SystemSettings | null>(null);
  const [buildings, setBuildings] = useState<Building[]>([]);
  const [floors, setFloors] = useState<Floor[]>([]);
  const [roomsPage, setRoomsPage] = useState<PaginatedResponse<RoomView> | null>(
    null,
  );
  const [reservations, setReservations] = useState<ReservationRecord[]>([]);
  const [users, setUsers] = useState<PublicUser[]>([]);
  const [loading, setLoading] = useState(true);

  // Room filters & modals
  const [roomSearch, setRoomSearch] = useState('');
  const [roomPageNum, setRoomPageNum] = useState(1);
  const [roomModalOpen, setRoomModalOpen] = useState(false);
  const [editingRoom, setEditingRoom] = useState<RoomView | null>(null);
  const [statusTargetRoom, setStatusTargetRoom] = useState<RoomView | null>(null);
  const [statusOverrideValue, setStatusOverrideValue] = useState<
    'AVAILABLE' | 'OCCUPIED' | 'UNAVAILABLE' | 'UNKNOWN'
  >('AVAILABLE');
  const [statusOverrideNote, setStatusOverrideNote] = useState('');

  // Room form fields
  const [rmFloorId, setRmFloorId] = useState('');
  const [rmName, setRmName] = useState('');
  const [rmNumber, setRmNumber] = useState('');
  const [rmType, setRmType] = useState<RoomType>('STUDY_ROOM');
  const [rmCapacity, setRmCapacity] = useState(8);
  const [rmDescription, setRmDescription] = useState('');
  const [rmFacilities, setRmFacilities] = useState<string[]>([]);
  const [rmInitialStatus, setRmInitialStatus] = useState<
    'AVAILABLE' | 'OCCUPIED' | 'UNAVAILABLE' | 'UNKNOWN'
  >('AVAILABLE');
  const [rmActive, setRmActive] = useState(true);

  // Building & Floor forms
  const [bldName, setBldName] = useState('');
  const [bldCode, setBldCode] = useState('');
  const [bldLocation, setBldLocation] = useState('');
  const [bldWalk, setBldWalk] = useState(2);
  const [bldDesc, setBldDesc] = useState('');

  const [flBuildingId, setFlBuildingId] = useState('');
  const [flNumber, setFlNumber] = useState(0);
  const [flLabel, setFlLabel] = useState('Ground Floor');

  // Confirm delete dialog
  const [confirmState, setConfirmState] = useState<{
    open: boolean;
    title: string;
    description: string;
    onConfirm: () => Promise<void>;
  }>({
    open: false,
    title: '',
    description: '',
    onConfirm: async () => {},
  });
  const [confirmBusy, setConfirmBusy] = useState(false);

  const isAdmin = user?.role === 'ADMIN';

  const loadAdminData = useCallback(async () => {
    if (!isAdmin) return;
    setLoading(true);
    try {
      const [ov, bldRes, flRes, rmRes, resRes, usrRes] = await Promise.all([
        api.getAdminOverview(),
        api.getAdminBuildings(),
        api.getFloors(),
        api.getAdminRooms({
          search: roomSearch.trim() || undefined,
          page: roomPageNum,
          pageSize: 10,
        }),
        api.getReservations({}),
        api.getAdminUsers(),
      ]);
      setSummary(ov.summary);
      setReports(ov.recentReports);
      setSettings(ov.settings);
      setBuildings(bldRes.items);
      setFloors(flRes.items);
      setRoomsPage(rmRes);
      setReservations(resRes.items);
      setUsers(usrRes.items);
      if (!flBuildingId && bldRes.items.length > 0) {
        setFlBuildingId(bldRes.items[0].id);
      }
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Failed to load admin console.',
        'error',
      );
    } finally {
      setLoading(false);
    }
  }, [isAdmin, roomSearch, roomPageNum, flBuildingId, showToast]);

  useEffect(() => {
    if (isAdmin) {
      void loadAdminData();
    } else {
      setLoading(false);
    }
  }, [isAdmin, loadAdminData, refreshSignal]);

  if (!user || !isAdmin) {
    return (
      <div className="mx-auto max-w-lg rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center space-y-4">
        <ShieldAlert
          className="mx-auto h-8 w-8 text-amber-600 dark:text-amber-400"
          aria-hidden="true"
        />
        <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
          Administrator console
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
          {!adminExists
            ? 'No administrator account has been set up yet. Complete the one-time administrator setup to manage campus buildings, rooms, reports, and reservations.'
            : user
              ? `Signed in as ${user.name} (${user.role}). Administrator privileges are required to access campus management tools.`
              : 'Sign in with an administrator account to manage buildings, floors, rooms, reservations, and verification rules.'}
        </p>
        <div className="pt-2 flex justify-center gap-3">
          {!adminExists ? (
            <button
              type="button"
              onClick={() => onOpenAuth('claim-admin')}
              className="rounded-lg bg-emerald-700 hover:bg-emerald-800 px-5 py-2.5 text-sm font-semibold text-white"
            >
              Setup Administrator Account
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onOpenAuth('login')}
              className="rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 px-5 py-2.5 text-sm font-semibold"
            >
              Sign in as Administrator
            </button>
          )}
        </div>
      </div>
    );
  }

  const openCreateRoom = () => {
    setEditingRoom(null);
    setRmFloorId(floors[0]?.id ?? '');
    setRmName('');
    setRmNumber('');
    setRmType('STUDY_ROOM');
    setRmCapacity(8);
    setRmDescription('');
    setRmFacilities(['Whiteboard', 'Power Outlets', 'High-Speed Wi-Fi']);
    setRmInitialStatus('AVAILABLE');
    setRmActive(true);
    setRoomModalOpen(true);
  };

  const openEditRoom = (room: RoomView) => {
    setEditingRoom(room);
    setRmFloorId(room.floorId);
    setRmName(room.name);
    setRmNumber(room.roomNumber);
    setRmType(room.roomType);
    setRmCapacity(room.capacity);
    setRmDescription(room.description);
    setRmFacilities(room.facilities);
    setRmActive(room.isActive);
    setRoomModalOpen(true);
  };

  const handleSaveRoom = async (e: FormEvent) => {
    e.preventDefault();
    try {
      if (editingRoom) {
        await api.updateRoom(editingRoom.id, {
          floorId: rmFloorId,
          name: rmName,
          roomNumber: rmNumber,
          roomType: rmType,
          capacity: rmCapacity,
          description: rmDescription,
          facilities: rmFacilities,
          isActive: rmActive,
        });
        showToast(`Updated ${rmName}`, 'success');
      } else {
        await api.createRoom({
          floorId: rmFloorId,
          name: rmName,
          roomNumber: rmNumber,
          roomType: rmType,
          capacity: rmCapacity,
          description: rmDescription,
          facilities: rmFacilities,
          initialStatus: rmInitialStatus,
        });
        showToast(`Created ${rmName}`, 'success');
      }
      setRoomModalOpen(false);
      await loadAdminData();
      onDataMutated();
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Unable to save room.',
        'error',
      );
    }
  };

  const handleApplyStatusOverride = async (e: FormEvent) => {
    e.preventDefault();
    if (!statusTargetRoom) return;
    try {
      await api.setRoomStatus(statusTargetRoom.id, {
        status: statusOverrideValue,
        note: statusOverrideNote.trim() || undefined,
      });
      showToast(
        `${statusTargetRoom.name} status set to ${statusOverrideValue}`,
        'success',
      );
      setStatusTargetRoom(null);
      setStatusOverrideNote('');
      await loadAdminData();
      onDataMutated();
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Unable to update status.',
        'error',
      );
    }
  };

  const handleReviewReport = async (
    reportId: string,
    decision: 'ACCEPTED' | 'REJECTED',
    applyRoomStatus?: 'AVAILABLE' | 'OCCUPIED' | 'UNAVAILABLE',
  ) => {
    try {
      await api.reviewReport(reportId, { decision, applyRoomStatus });
      showToast(
        decision === 'ACCEPTED'
          ? 'Report accepted and room status updated.'
          : 'Report dismissed.',
        'success',
      );
      await loadAdminData();
      onDataMutated();
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Failed to review report.',
        'error',
      );
    }
  };

  const handleCreateBuilding = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await api.createBuilding({
        name: bldName,
        code: bldCode,
        locationNote: bldLocation,
        walkingMinutesFromCenter: bldWalk,
        description: bldDesc,
      });
      showToast(`Added building ${bldName}`, 'success');
      setBldName('');
      setBldCode('');
      setBldLocation('');
      setBldDesc('');
      await loadAdminData();
      onDataMutated();
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Unable to add building.',
        'error',
      );
    }
  };

  const handleCreateFloor = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await api.createFloor({
        buildingId: flBuildingId,
        floorNumber: flNumber,
        label: flLabel,
      });
      showToast(`Added floor ${flLabel}`, 'success');
      await loadAdminData();
      onDataMutated();
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Unable to add floor.',
        'error',
      );
    }
  };

  const handleSaveSettings = async (e: FormEvent) => {
    e.preventDefault();
    if (!settings) return;
    try {
      await api.updateAdminSettings(settings);
      showToast('Availability & check-in settings saved.', 'success');
      await loadAdminData();
      onDataMutated();
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Unable to save settings.',
        'error',
      );
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Campus administration
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Manage buildings, floors, room capacities, verification rules,
            reservations, and student reports.
          </p>
        </div>
      </div>

      {/* Admin Sub-Navigation */}
      <div
        className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-1"
        role="tablist"
      >
        {(
          [
            ['overview', 'Overview & Reports'],
            ['rooms', 'Rooms'],
            ['buildings', 'Buildings & Floors'],
            ['reservations', 'Reservations'],
            ['settings', 'Settings & Users'],
          ] as Array<[AdminTab, string]>
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            onClick={() => setTab(key)}
            className={`rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              tab === key
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {loading && !summary ? (
        <div className="h-48 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 animate-pulse" />
      ) : null}

      {/* TAB 1: Overview & Reports */}
      {tab === 'overview' && summary && (
        <div className="space-y-8">
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800">
            {[
              ['Buildings', summary.totalBuildings],
              ['Total rooms', summary.totalRooms],
              ['Available', summary.availableRooms],
              ['Occupied', summary.occupiedRooms],
              ['Unknown', summary.unknownRooms],
              ['Active check-ins', summary.activeCheckIns],
              ['Utilization', `${summary.utilizationPercent}%`],
            ].map(([label, val]) => (
              <div key={String(label)} className="p-4">
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  {label}
                </div>
                <div className="mt-1 text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                  {val}
                </div>
              </div>
            ))}
          </div>

          <section className="space-y-3">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Recent room reports ({summary.pendingReports} pending)
            </h2>
            <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
                      <th className="py-3 px-4">Room</th>
                      <th className="py-3 px-4">Reported</th>
                      <th className="py-3 px-4">Comment</th>
                      <th className="py-3 px-4">Submitted</th>
                      <th className="py-3 px-4">Review state</th>
                      <th className="py-3 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                    {reports.length === 0 ? (
                      <tr>
                        <td
                          colSpan={6}
                          className="py-6 px-4 text-center text-slate-500"
                        >
                          No room reports submitted yet.
                        </td>
                      </tr>
                    ) : (
                      reports.map((rep) => (
                        <tr key={rep.id}>
                          <td className="py-3 px-4">
                            <button
                              type="button"
                              onClick={() => onSelectRoom(rep.roomId)}
                              className="font-semibold text-slate-900 dark:text-slate-100 hover:underline text-left"
                            >
                              {rep.roomName}
                            </button>
                            <div className="text-slate-500">
                              {rep.buildingName}
                            </div>
                          </td>
                          <td className="py-3 px-4 font-medium text-slate-800 dark:text-slate-200 whitespace-nowrap">
                            {formatReportStatus(rep.reportedStatus)}
                          </td>
                          <td className="py-3 px-4 text-slate-600 dark:text-slate-300 max-w-xs">
                            {rep.comment || '—'}
                          </td>
                          <td className="py-3 px-4 text-slate-500 font-mono tabular-nums whitespace-nowrap">
                            {formatRelativeTime(rep.createdAt)} ·{' '}
                            {rep.userName || 'Guest'}
                          </td>
                          <td className="py-3 px-4 font-medium whitespace-nowrap">
                            {rep.verificationStatus}
                          </td>
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            {rep.verificationStatus === 'PENDING' ? (
                              <div className="inline-flex items-center gap-2">
                                {rep.reportedStatus !== 'INCORRECT_INFO' && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleReviewReport(
                                        rep.id,
                                        'ACCEPTED',
                                        rep.reportedStatus as
                                          | 'AVAILABLE'
                                          | 'OCCUPIED'
                                          | 'UNAVAILABLE',
                                      )
                                    }
                                    className="inline-flex items-center gap-1 rounded bg-emerald-700 hover:bg-emerald-800 px-2.5 py-1 text-white font-medium"
                                  >
                                    <Check className="h-3 w-3" />
                                    <span>Accept & Apply</span>
                                  </button>
                                )}
                                {rep.reportedStatus === 'INCORRECT_INFO' && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleReviewReport(rep.id, 'ACCEPTED')
                                    }
                                    className="inline-flex items-center gap-1 rounded bg-emerald-700 hover:bg-emerald-800 px-2.5 py-1 text-white font-medium"
                                  >
                                    <Check className="h-3 w-3" />
                                    <span>Mark Resolved</span>
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleReviewReport(rep.id, 'REJECTED')
                                  }
                                  className="rounded border border-slate-200 dark:border-slate-700 px-2.5 py-1 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                                >
                                  Dismiss
                                </button>
                              </div>
                            ) : (
                              <span className="text-slate-400">Reviewed</span>
                            )}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </section>
        </div>
      )}

      {/* TAB 2: Rooms Management */}
      {tab === 'rooms' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <input
              type="search"
              value={roomSearch}
              onChange={(e) => {
                setRoomSearch(e.target.value);
                setRoomPageNum(1);
              }}
              placeholder="Search rooms by name, building, or facility..."
              className="w-full sm:max-w-sm rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3.5 py-2 text-sm"
            />
            <button
              type="button"
              onClick={openCreateRoom}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 px-4 py-2 text-xs font-semibold text-white whitespace-nowrap"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Add room</span>
            </button>
          </div>

          <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
                    <th className="py-3 px-4">Room</th>
                    <th className="py-3 px-4">Type</th>
                    <th className="py-3 px-4 text-right">Cap</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4">Active</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                  {roomsPage?.items.map((rm) => (
                    <tr key={rm.id}>
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-900 dark:text-slate-100">
                          {rm.name}
                        </div>
                        <div className="text-slate-500">
                          {rm.buildingName} · {rm.floorLabel}
                        </div>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        {formatRoomType(rm.roomType)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">
                        {rm.capacity}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <StatusIndicator status={rm.computedStatus} />
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        {rm.isActive ? 'Yes' : 'Disabled'}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setStatusTargetRoom(rm);
                              setStatusOverrideValue(
                                rm.computedStatus === 'RESERVED'
                                  ? 'AVAILABLE'
                                  : (rm.computedStatus as
                                      | 'AVAILABLE'
                                      | 'OCCUPIED'
                                      | 'UNAVAILABLE'
                                      | 'UNKNOWN'),
                              );
                            }}
                            className="rounded border border-slate-200 dark:border-slate-700 px-2.5 py-1 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                          >
                            Set status
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditRoom(rm)}
                            aria-label={`Edit ${rm.name}`}
                            className="p-1.5 text-slate-500 hover:text-slate-900 dark:hover:text-slate-100"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            aria-label={`Delete ${rm.name}`}
                            onClick={() =>
                              setConfirmState({
                                open: true,
                                title: `Delete ${rm.name}`,
                                description:
                                  'This will permanently remove the room and its check-in and reservation history.',
                                onConfirm: async () => {
                                  await api.deleteRoom(rm.id);
                                  showToast(`Deleted ${rm.name}`, 'success');
                                  await loadAdminData();
                                  onDataMutated();
                                },
                              })
                            }
                            className="p-1.5 text-red-500 hover:text-red-700"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {roomsPage && roomsPage.totalPages > 1 && (
            <div className="flex items-center justify-between text-xs">
              <button
                type="button"
                disabled={roomPageNum <= 1}
                onClick={() => setRoomPageNum((p) => p - 1)}
                className="rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-1.5 disabled:opacity-40"
              >
                Previous
              </button>
              <span className="font-mono tabular-nums text-slate-500">
                Page {roomsPage.page} of {roomsPage.totalPages}
              </span>
              <button
                type="button"
                disabled={roomPageNum >= roomsPage.totalPages}
                onClick={() => setRoomPageNum((p) => p + 1)}
                className="rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-1.5 disabled:opacity-40"
              >
                Next
              </button>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: Buildings & Floors */}
      {tab === 'buildings' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 space-y-4">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Campus buildings & floors
            </h2>
            <div className="space-y-3">
              {buildings.map((b) => {
                const bFloors = floors.filter((f) => f.buildingId === b.id);
                return (
                  <div
                    key={b.id}
                    className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {b.name} ({b.code})
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400">
                          {b.locationNote || 'Campus'} ·{' '}
                          {b.walkingMinutesFromCenter}m walk · {b.roomCount ?? 0}{' '}
                          rooms
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setConfirmState({
                            open: true,
                            title: `Delete ${b.name}`,
                            description:
                              'Deleting this building will also delete all of its floors and rooms.',
                            onConfirm: async () => {
                              await api.deleteBuilding(b.id);
                              showToast(`Deleted ${b.name}`, 'success');
                              await loadAdminData();
                              onDataMutated();
                            },
                          })
                        }
                        className="text-xs text-red-600 hover:text-red-700"
                      >
                        Delete
                      </button>
                    </div>

                    <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-1.5">
                      <div className="text-xs font-medium text-slate-500">
                        Floors
                      </div>
                      {bFloors.length === 0 ? (
                        <p className="text-xs text-slate-400">
                          No floors configured.
                        </p>
                      ) : (
                        <div className="flex flex-wrap gap-3">
                          {bFloors.map((f) => (
                            <div
                              key={f.id}
                              className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300"
                            >
                              <span>
                                {f.label} ({f.roomCount ?? 0})
                              </span>
                              <button
                                type="button"
                                aria-label={`Delete ${f.label}`}
                                onClick={() =>
                                  setConfirmState({
                                    open: true,
                                    title: `Delete ${f.label}`,
                                    description: `Delete ${f.label} from ${b.name} and any rooms on it?`,
                                    onConfirm: async () => {
                                      await api.deleteFloor(f.id);
                                      showToast(`Deleted ${f.label}`, 'success');
                                      await loadAdminData();
                                      onDataMutated();
                                    },
                                  })
                                }
                                className="text-red-500 hover:text-red-700"
                              >
                                <X className="h-3 w-3" />
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="lg:col-span-5 space-y-6">
            <form
              onSubmit={handleCreateBuilding}
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3"
            >
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Add building
              </h3>
              <div className="grid grid-cols-3 gap-2">
                <input
                  type="text"
                  required
                  value={bldName}
                  onChange={(e) => setBldName(e.target.value)}
                  placeholder="Building name"
                  className="col-span-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                />
                <input
                  type="text"
                  required
                  maxLength={10}
                  value={bldCode}
                  onChange={(e) => setBldCode(e.target.value)}
                  placeholder="Code"
                  className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm uppercase"
                />
              </div>
              <div className="grid grid-cols-3 gap-2">
                <input
                  type="text"
                  value={bldLocation}
                  onChange={(e) => setBldLocation(e.target.value)}
                  placeholder="Location zone"
                  className="col-span-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                />
                <input
                  type="number"
                  min={1}
                  max={30}
                  value={bldWalk}
                  onChange={(e) =>
                    setBldWalk(Number.parseInt(e.target.value, 10) || 2)
                  }
                  placeholder="Walk min"
                  className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                />
              </div>
              <input
                type="text"
                value={bldDesc}
                onChange={(e) => setBldDesc(e.target.value)}
                placeholder="Description (optional)"
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              />
              <button
                type="submit"
                className="w-full rounded-lg bg-emerald-700 hover:bg-emerald-800 px-4 py-2 text-xs font-semibold text-white"
              >
                Create building
              </button>
            </form>

            <form
              onSubmit={handleCreateFloor}
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3"
            >
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Add floor
              </h3>
              <select
                required
                value={flBuildingId}
                onChange={(e) => setFlBuildingId(e.target.value)}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              >
                {buildings.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
              <div className="grid grid-cols-3 gap-2">
                <input
                  type="number"
                  required
                  value={flNumber}
                  onChange={(e) =>
                    setFlNumber(Number.parseInt(e.target.value, 10) || 0)
                  }
                  placeholder="Floor #"
                  className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                />
                <input
                  type="text"
                  required
                  value={flLabel}
                  onChange={(e) => setFlLabel(e.target.value)}
                  placeholder="Label (e.g. 2nd Floor)"
                  className="col-span-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                />
              </div>
              <button
                type="submit"
                className="w-full rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 px-4 py-2 text-xs font-semibold"
              >
                Add floor
              </button>
            </form>
          </div>
        </div>
      )}

      {/* TAB 4: Reservations */}
      {tab === 'reservations' && (
        <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
                  <th className="py-3 px-4">Title</th>
                  <th className="py-3 px-4">Room</th>
                  <th className="py-3 px-4">Window</th>
                  <th className="py-3 px-4">User</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                {reservations.map((res) => (
                  <tr key={res.id}>
                    <td className="py-3 px-4 font-medium text-slate-900 dark:text-slate-100">
                      {res.title}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      {res.roomName}
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums whitespace-nowrap">
                      {formatDateTime(res.startTime)} –{' '}
                      {formatTimeOnly(res.endTime)}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      {res.userName}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      {res.status}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      {res.status === 'CONFIRMED' ? (
                        <button
                          type="button"
                          onClick={() =>
                            setConfirmState({
                              open: true,
                              title: 'Cancel reservation',
                              description: `Cancel "${res.title}" in ${res.roomName}?`,
                              onConfirm: async () => {
                                await api.updateReservation(res.id, {
                                  status: 'CANCELLED',
                                });
                                showToast('Reservation cancelled.', 'success');
                                await loadAdminData();
                                onDataMutated();
                              },
                            })
                          }
                          className="text-red-600 hover:text-red-700 font-medium"
                        >
                          Cancel
                        </button>
                      ) : (
                        '—'
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 5: Settings & Users */}
      {tab === 'settings' && settings && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={handleSaveSettings}
            className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4"
          >
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Availability & check-in rules
            </h2>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Default check-in duration (minutes)
              </label>
              <input
                type="number"
                min={15}
                max={480}
                value={settings.defaultCheckinDurationMinutes}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    defaultCheckinDurationMinutes:
                      Number.parseInt(e.target.value, 10) || 120,
                  })
                }
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Verification expiration (minutes before Unknown)
              </label>
              <input
                type="number"
                min={10}
                max={720}
                value={settings.verificationExpirationMinutes}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    verificationExpirationMinutes:
                      Number.parseInt(e.target.value, 10) || 90,
                  })
                }
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Corroborating reports trust threshold
              </label>
              <input
                type="number"
                min={1}
                max={10}
                value={settings.reportTrustThreshold}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    reportTrustThreshold:
                      Number.parseInt(e.target.value, 10) || 2,
                  })
                }
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Report expiration window (minutes)
              </label>
              <input
                type="number"
                min={10}
                max={240}
                value={settings.reportExpirationMinutes}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    reportExpirationMinutes:
                      Number.parseInt(e.target.value, 10) || 45,
                  })
                }
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono tabular-nums"
              />
            </div>
            <button
              type="submit"
              className="rounded-lg bg-emerald-700 hover:bg-emerald-800 px-5 py-2 text-xs font-semibold text-white"
            >
              Save configuration
            </button>
          </form>

          <div className="lg:col-span-7 overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Users & permissions
              </h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
                    <th className="py-3 px-4">User</th>
                    <th className="py-3 px-4">Role</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                  {users.map((u) => (
                    <tr key={u.id}>
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900 dark:text-slate-100">
                          {u.name}
                        </div>
                        <div className="text-slate-500">{u.email}</div>
                      </td>
                      <td className="py-3 px-4 font-mono">{u.role}</td>
                      <td className="py-3 px-4">
                        {u.isActive ? 'Active' : 'Suspended'}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap space-x-2">
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await api.updateAdminUser(u.id, {
                                role: u.role === 'ADMIN' ? 'STUDENT' : 'ADMIN',
                              });
                              showToast(`Updated role for ${u.name}`, 'success');
                              await loadAdminData();
                            } catch (err) {
                              showToast(
                                err instanceof Error
                                  ? err.message
                                  : 'Update failed.',
                                'error',
                              );
                            }
                          }}
                          className="rounded border border-slate-200 dark:border-slate-700 px-2.5 py-1 hover:bg-slate-50 dark:hover:bg-slate-800"
                        >
                          Make {u.role === 'ADMIN' ? 'Student' : 'Admin'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Room Create / Edit Modal */}
      {roomModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-lg rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                {editingRoom ? `Edit ${editingRoom.name}` : 'Add new room'}
              </h2>
              <button
                type="button"
                onClick={() => setRoomModalOpen(false)}
                aria-label="Close room modal"
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleSaveRoom} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Building & Floor
                  </label>
                  <select
                    required
                    value={rmFloorId}
                    onChange={(e) => setRmFloorId(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                  >
                    {floors.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.buildingName} — {f.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Room type
                  </label>
                  <select
                    value={rmType}
                    onChange={(e) => setRmType(e.target.value as RoomType)}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                  >
                    <option value="STUDY_ROOM">Study Room</option>
                    <option value="CLASSROOM">Classroom</option>
                    <option value="COMPUTER_LAB">Computer Lab</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div className="col-span-2">
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Room name
                  </label>
                  <input
                    type="text"
                    required
                    value={rmName}
                    onChange={(e) => setRmName(e.target.value)}
                    placeholder="NMH Study Room 204"
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Room #
                  </label>
                  <input
                    type="text"
                    required
                    value={rmNumber}
                    onChange={(e) => setRmNumber(e.target.value)}
                    placeholder="204"
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Capacity
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={500}
                    required
                    value={rmCapacity}
                    onChange={(e) =>
                      setRmCapacity(Number.parseInt(e.target.value, 10) || 1)
                    }
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono tabular-nums"
                  />
                </div>
                {!editingRoom ? (
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                      Initial status
                    </label>
                    <select
                      value={rmInitialStatus}
                      onChange={(e) =>
                        setRmInitialStatus(
                          e.target.value as
                            | 'AVAILABLE'
                            | 'OCCUPIED'
                            | 'UNAVAILABLE'
                            | 'UNKNOWN',
                        )
                      }
                      className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                    >
                      <option value="AVAILABLE">Available</option>
                      <option value="OCCUPIED">Occupied</option>
                      <option value="UNAVAILABLE">Unavailable</option>
                      <option value="UNKNOWN">Unknown</option>
                    </select>
                  </div>
                ) : (
                  <div className="flex items-end pb-2">
                    <label className="flex items-center gap-2 text-sm cursor-pointer">
                      <input
                        type="checkbox"
                        checked={rmActive}
                        onChange={(e) => setRmActive(e.target.checked)}
                        className="accent-emerald-700"
                      />
                      <span>Room active</span>
                    </label>
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Description
                </label>
                <textarea
                  rows={2}
                  value={rmDescription}
                  onChange={(e) => setRmDescription(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                />
              </div>

              <div>
                <div className="text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                  Facilities
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {COMMON_FACILITIES.map((fac) => (
                    <label
                      key={fac}
                      className="flex items-center gap-2 text-xs cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={rmFacilities.includes(fac)}
                        onChange={() =>
                          setRmFacilities((prev) =>
                            prev.includes(fac)
                              ? prev.filter((x) => x !== fac)
                              : [...prev, fac],
                          )
                        }
                        className="accent-emerald-700"
                      />
                      <span>{fac}</span>
                    </label>
                  ))}
                </div>
              </div>

              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setRoomModalOpen(false)}
                  className="rounded-lg border border-slate-200 dark:border-slate-700 px-4 py-2 text-xs font-medium"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-emerald-700 hover:bg-emerald-800 px-5 py-2 text-xs font-semibold text-white"
                >
                  {editingRoom ? 'Save changes' : 'Create room'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Status Override Modal */}
      {statusTargetRoom && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-xl">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Update status: {statusTargetRoom.name}
            </h2>
            <form onSubmit={handleApplyStatusOverride} className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Verified status
                </label>
                <select
                  value={statusOverrideValue}
                  onChange={(e) =>
                    setStatusOverrideValue(
                      e.target.value as
                        | 'AVAILABLE'
                        | 'OCCUPIED'
                        | 'UNAVAILABLE'
                        | 'UNKNOWN',
                    )
                  }
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                >
                  <option value="AVAILABLE">Available</option>
                  <option value="OCCUPIED">Occupied</option>
                  <option value="UNAVAILABLE">Unavailable (Maintenance)</option>
                  <option value="UNKNOWN">Unknown (Clear verification)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Reason / Note
                </label>
                <input
                  type="text"
                  value={statusOverrideNote}
                  onChange={(e) => setStatusOverrideNote(e.target.value)}
                  placeholder="Optional explanation recorded in history"
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                />
              </div>
              <div className="flex justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setStatusTargetRoom(null)}
                  className="rounded-lg border border-slate-200 dark:border-slate-700 px-4 py-2 text-xs font-medium"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-emerald-700 hover:bg-emerald-800 px-5 py-2 text-xs font-semibold text-white"
                >
                  Update status
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={confirmState.open}
        title={confirmState.title}
        description={confirmState.description}
        confirmLabel="Delete"
        destructive
        busy={confirmBusy}
        onConfirm={async () => {
          setConfirmBusy(true);
          try {
            await confirmState.onConfirm();
            setConfirmState((prev) => ({ ...prev, open: false }));
          } catch (err) {
            showToast(
              err instanceof Error ? err.message : 'Action failed.',
              'error',
            );
          } finally {
            setConfirmBusy(false);
          }
        }}
        onCancel={() => setConfirmState((prev) => ({ ...prev, open: false }))}
      />
    </div>
  );
}
