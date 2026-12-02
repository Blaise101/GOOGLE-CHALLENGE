import { useCallback, useEffect, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  LayoutGrid,
  List,
  RotateCcw,
  Search,
  SlidersHorizontal,
} from 'lucide-react';
import type {
  Building,
  Floor,
  PaginatedResponse,
  RoomStatus,
  RoomType,
  RoomView,
} from '../../shared/types';
import { api } from '../lib/api';
import { COMMON_FACILITIES } from '../lib/format';
import { RoomCard, RoomTableRow } from '../components/RoomCard';

interface DiscoverPageProps {
  buildings: Building[];
  initialSearch?: string;
  initialRoomType?: RoomType | '';
  initialStatus?: RoomStatus | '';
  refreshSignal: number;
  onSelectRoom: (roomId: string) => void;
}

export function DiscoverPage({
  buildings,
  initialSearch = '',
  initialRoomType = '',
  initialStatus = '',
  refreshSignal,
  onSelectRoom,
}: DiscoverPageProps) {
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [showFiltersMobile, setShowFiltersMobile] = useState(false);

  const [search, setSearch] = useState(initialSearch);
  const [buildingId, setBuildingId] = useState('');
  const [floorId, setFloorId] = useState('');
  const [roomType, setRoomType] = useState<RoomType | ''>(initialRoomType);
  const [status, setStatus] = useState<RoomStatus | ''>(initialStatus);
  const [minCapacity, setMinCapacity] = useState<number>(0);
  const [selectedFacilities, setSelectedFacilities] = useState<string[]>([]);
  const [sort, setSort] = useState<'verified' | 'capacity' | 'name' | 'distance'>(
    'verified',
  );
  const [page, setPage] = useState(1);

  const [floors, setFloors] = useState<Floor[]>([]);
  const [data, setData] = useState<PaginatedResponse<RoomView> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setSearch(initialSearch);
  }, [initialSearch]);

  useEffect(() => {
    setRoomType(initialRoomType);
  }, [initialRoomType]);

  useEffect(() => {
    setStatus(initialStatus);
  }, [initialStatus]);

  useEffect(() => {
    if (!buildingId) {
      setFloors([]);
      setFloorId('');
      return;
    }
    api
      .getFloors(buildingId)
      .then((res) => setFloors(res.items))
      .catch(() => setFloors([]));
  }, [buildingId]);

  const fetchRooms = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getRooms({
        search: search.trim() || undefined,
        buildingId: buildingId || undefined,
        floorId: floorId || undefined,
        roomType,
        status,
        minCapacity: minCapacity > 0 ? minCapacity : undefined,
        facilities: selectedFacilities,
        sort,
        page,
        pageSize: 9,
      });
      setData(res);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to load campus rooms.',
      );
    } finally {
      setLoading(false);
    }
  }, [
    search,
    buildingId,
    floorId,
    roomType,
    status,
    minCapacity,
    selectedFacilities,
    sort,
    page,
  ]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void fetchRooms();
    }, 120);
    return () => window.clearTimeout(timer);
  }, [fetchRooms, refreshSignal]);

  const toggleFacility = (facility: string) => {
    setPage(1);
    setSelectedFacilities((prev) =>
      prev.includes(facility)
        ? prev.filter((f) => f !== facility)
        : [...prev, facility],
    );
  };

  const resetFilters = () => {
    setSearch('');
    setBuildingId('');
    setFloorId('');
    setRoomType('');
    setStatus('');
    setMinCapacity(0);
    setSelectedFacilities([]);
    setSort('verified');
    setPage(1);
  };

  const hasActiveFilters =
    Boolean(search) ||
    Boolean(buildingId) ||
    Boolean(floorId) ||
    Boolean(roomType) ||
    Boolean(status) ||
    minCapacity > 0 ||
    selectedFacilities.length > 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Room directory
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Filter campus study rooms, classrooms, and computer labs by building,
            capacity, facilities, and verified availability.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowFiltersMobile((v) => !v)}
            className="lg:hidden inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Filters</span>
          </button>

          <div
            className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-0.5"
            role="group"
            aria-label="View mode"
          >
            <button
              type="button"
              onClick={() => setViewMode('grid')}
              aria-label="Grid view"
              aria-pressed={viewMode === 'grid'}
              className={`rounded-md p-1.5 transition-colors ${
                viewMode === 'grid'
                  ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                  : 'text-slate-500 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <LayoutGrid className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setViewMode('list')}
              aria-label="List view"
              aria-pressed={viewMode === 'list'}
              className={`rounded-md p-1.5 transition-colors ${
                viewMode === 'list'
                  ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                  : 'text-slate-500 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <List className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Search & Sort Toolbar */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search
            className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400"
            aria-hidden="true"
          />
          <input
            type="search"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search room number, building name, type, or facility..."
            aria-label="Search rooms"
            className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 pl-10 pr-4 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
          />
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <label
            htmlFor="room-sort"
            className="text-xs font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap"
          >
            Sort by
          </label>
          <select
            id="room-sort"
            value={sort}
            onChange={(e) => {
              setSort(
                e.target.value as 'verified' | 'capacity' | 'name' | 'distance',
              );
              setPage(1);
            }}
            className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2.5 text-sm text-slate-900 dark:text-slate-100 focus:border-emerald-600 focus:outline-none"
          >
            <option value="verified">Recently verified</option>
            <option value="capacity">Largest capacity</option>
            <option value="name">Room name</option>
            <option value="distance">Walking distance</option>
          </select>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Filter Sidebar */}
        <aside
          className={`lg:col-span-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-5 ${
            showFiltersMobile ? 'block' : 'hidden lg:block'
          }`}
        >
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Filters
            </h2>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-900 dark:hover:text-slate-100"
              >
                <RotateCcw className="h-3 w-3" aria-hidden="true" />
                <span>Reset</span>
              </button>
            )}
          </div>

          <div className="space-y-4">
            <div>
              <label
                htmlFor="filter-status"
                className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5"
              >
                Availability status
              </label>
              <select
                id="filter-status"
                value={status}
                onChange={(e) => {
                  setStatus(e.target.value as RoomStatus | '');
                  setPage(1);
                }}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
              >
                <option value="">All statuses</option>
                <option value="AVAILABLE">Available</option>
                <option value="OCCUPIED">Occupied</option>
                <option value="RESERVED">Reserved</option>
                <option value="UNKNOWN">Unknown</option>
                <option value="UNAVAILABLE">Unavailable</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="filter-building"
                className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5"
              >
                Building
              </label>
              <select
                id="filter-building"
                value={buildingId}
                onChange={(e) => {
                  setBuildingId(e.target.value);
                  setFloorId('');
                  setPage(1);
                }}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
              >
                <option value="">All buildings</option>
                {buildings.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} ({b.code})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="filter-floor"
                className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5"
              >
                Floor
              </label>
              <select
                id="filter-floor"
                value={floorId}
                disabled={!buildingId}
                onChange={(e) => {
                  setFloorId(e.target.value);
                  setPage(1);
                }}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 disabled:opacity-50"
              >
                <option value="">
                  {buildingId ? 'All floors' : 'Select building first'}
                </option>
                {floors.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="filter-type"
                className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5"
              >
                Room type
              </label>
              <select
                id="filter-type"
                value={roomType}
                onChange={(e) => {
                  setRoomType(e.target.value as RoomType | '');
                  setPage(1);
                }}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
              >
                <option value="">All types</option>
                <option value="STUDY_ROOM">Study Room</option>
                <option value="CLASSROOM">Classroom</option>
                <option value="COMPUTER_LAB">Computer Lab</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="filter-capacity"
                className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5"
              >
                Minimum capacity
              </label>
              <input
                id="filter-capacity"
                type="number"
                min={0}
                max={200}
                value={minCapacity || ''}
                onChange={(e) => {
                  setMinCapacity(Number.parseInt(e.target.value, 10) || 0);
                  setPage(1);
                }}
                placeholder="Any size"
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono tabular-nums text-slate-900 dark:text-slate-100"
              />
            </div>

            <div>
              <div className="text-xs font-medium text-slate-600 dark:text-slate-400 mb-2">
                Facilities
              </div>
              <div className="space-y-1.5">
                {COMMON_FACILITIES.map((facility) => {
                  const checked = selectedFacilities.includes(facility);
                  return (
                    <label
                      key={facility}
                      className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer py-0.5"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleFacility(facility)}
                        className="rounded border-slate-300 accent-emerald-700"
                      />
                      <span>{facility}</span>
                    </label>
                  );
                })}
              </div>
            </div>
          </div>
        </aside>

        {/* Results */}
        <div className="lg:col-span-9 space-y-4">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span className="tabular-nums">
              {data
                ? `Showing ${data.items.length} of ${data.total} rooms`
                : 'Loading rooms...'}
            </span>
          </div>

          {error && (
            <div className="rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50/70 dark:bg-red-950/30 p-4 flex items-center justify-between gap-4">
              <p className="text-sm text-red-700 dark:text-red-300">{error}</p>
              <button
                type="button"
                onClick={fetchRooms}
                className="rounded-lg border border-red-300 dark:border-red-800 px-3 py-1.5 text-xs font-medium text-red-800 dark:text-red-200"
              >
                Retry
              </button>
            </div>
          )}

          {loading && !data ? (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {[1, 2, 3, 4, 5, 6].map((n) => (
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
          ) : data && data.items.length === 0 ? (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center">
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                No matching rooms found
              </h3>
              <p className="mt-1.5 text-sm text-slate-500 dark:text-slate-400">
                Try broadening your capacity requirement or clearing active
                facility filters.
              </p>
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={resetFilters}
                  className="mt-4 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 px-4 py-2 text-xs font-medium"
                >
                  Reset all filters
                </button>
              )}
            </div>
          ) : data ? (
            <>
              {viewMode === 'grid' ? (
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                  {data.items.map((room) => (
                    <RoomCard
                      key={room.id}
                      room={room}
                      onSelect={onSelectRoom}
                    />
                  ))}
                </div>
              ) : (
                <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
                          <th className="py-3 px-4">Room</th>
                          <th className="py-3 px-4">Type</th>
                          <th className="py-3 px-4 text-right">Seats</th>
                          <th className="py-3 px-4">Status</th>
                          <th className="py-3 px-4 hidden lg:table-cell">
                            Facilities
                          </th>
                          <th className="py-3 px-4">Verified</th>
                          <th className="py-3 px-4 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.items.map((room) => (
                          <RoomTableRow
                            key={room.id}
                            room={room}
                            onSelect={onSelectRoom}
                          />
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Pagination */}
              {data.totalPages > 1 && (
                <div className="flex items-center justify-between pt-2">
                  <button
                    type="button"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 disabled:opacity-40"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Previous</span>
                  </button>
                  <span className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                    Page {data.page} of {data.totalPages}
                  </span>
                  <button
                    type="button"
                    disabled={page >= data.totalPages}
                    onClick={() =>
                      setPage((p) => Math.min(data.totalPages, p + 1))
                    }
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 disabled:opacity-40"
                  >
                    <span>Next</span>
                    <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              )}
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}
