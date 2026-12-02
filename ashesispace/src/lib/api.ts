import type {
  Building,
  CheckInRecord,
  DashboardSummary,
  Floor,
  PaginatedResponse,
  PublicUser,
  ReportStatus,
  ReservationRecord,
  RoomReportRecord,
  RoomStatus,
  RoomStatusHistoryRecord,
  RoomType,
  RoomView,
  SystemSettings,
} from '../../shared/types';

// Session token held in memory (never localStorage/sessionStorage)
let inMemoryToken: string | null = null;

export function setAuthToken(token: string | null): void {
  inMemoryToken = token;
}

export function getAuthToken(): string | null {
  return inMemoryToken;
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers);
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (inMemoryToken) {
    headers.set('Authorization', `Bearer ${inMemoryToken}`);
  }

  const response = await fetch(`/api${path}`, {
    ...options,
    headers,
  });

  const text = await response.text();
  let parsed: unknown = null;
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = { error: text };
    }
  }

  if (!response.ok) {
    const errObj = parsed as { error?: string } | null;
    throw new ApiError(
      errObj?.error || `Request failed (${response.status})`,
      response.status,
    );
  }

  return parsed as T;
}

export interface RoomQueryFilters {
  search?: string;
  buildingId?: string;
  floorId?: string;
  roomType?: RoomType | '';
  status?: RoomStatus | '';
  minCapacity?: number;
  facilities?: string[];
  sort?: 'verified' | 'capacity' | 'name' | 'distance';
  page?: number;
  pageSize?: number;
}

function buildQuery(params: Record<string, string | number | undefined>): string {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== '' && v !== 0) {
      qs.set(k, String(v));
    }
  }
  const str = qs.toString();
  return str ? `?${str}` : '';
}

export const api = {
  getBootstrapStatus: () =>
    request<{ adminExists: boolean; demoMode: boolean }>('/auth/bootstrap-status'),

  claimAdmin: (payload: { name: string; email: string; password: string }) =>
    request<{ token: string; user: PublicUser }>('/auth/claim-admin', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  register: (payload: {
    name: string;
    email: string;
    password: string;
    studentId?: string;
  }) =>
    request<{ token: string; user: PublicUser }>('/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  login: (payload: { email: string; password: string }) =>
    request<{
      token: string;
      user: PublicUser;
      activeCheckIn: CheckInRecord | null;
    }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getMe: () =>
    request<{ user: PublicUser; activeCheckIn: CheckInRecord | null }>('/auth/me'),

  getSummary: () => request<DashboardSummary>('/summary'),

  getBuildings: () => request<{ items: Building[] }>('/buildings'),

  getFloors: (buildingId?: string) =>
    request<{ items: Floor[] }>(
      `/floors${buildQuery({ buildingId })}`,
    ),

  getRooms: (filters: RoomQueryFilters = {}) =>
    request<PaginatedResponse<RoomView>>(
      `/rooms${buildQuery({
        search: filters.search,
        buildingId: filters.buildingId,
        floorId: filters.floorId,
        roomType: filters.roomType,
        status: filters.status,
        minCapacity: filters.minCapacity,
        facilities:
          filters.facilities && filters.facilities.length > 0
            ? filters.facilities.join(',')
            : undefined,
        sort: filters.sort,
        page: filters.page,
        pageSize: filters.pageSize,
      })}`,
    ),

  getRoomDetails: (id: string) =>
    request<{
      room: RoomView;
      history: RoomStatusHistoryRecord[];
      upcomingReservations: ReservationRecord[];
      recentReports: RoomReportRecord[];
    }>(`/rooms/${encodeURIComponent(id)}`),

  getActiveCheckIn: () =>
    request<{ activeCheckIn: CheckInRecord | null }>('/check-ins/active'),

  checkIn: (
    roomId: string,
    payload: { durationMinutes?: number; note?: string } = {},
  ) =>
    request<{ checkIn: CheckInRecord; room: RoomView }>(
      `/rooms/${encodeURIComponent(roomId)}/check-in`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    ),

  checkOut: (checkInId: string) =>
    request<{ checkIn: CheckInRecord; room: RoomView }>(
      `/check-ins/${encodeURIComponent(checkInId)}/check-out`,
      { method: 'POST' },
    ),

  submitReport: (
    roomId: string,
    payload: { reportedStatus: ReportStatus; comment?: string },
  ) =>
    request<{
      report: RoomReportRecord;
      consensusApplied: boolean;
      roomStatus: RoomStatus;
      room: RoomView;
    }>(`/rooms/${encodeURIComponent(roomId)}/reports`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getReservations: (opts: { roomId?: string; upcoming?: boolean; mine?: boolean } = {}) =>
    request<{ items: ReservationRecord[] }>(
      `/reservations${buildQuery({
        roomId: opts.roomId,
        upcoming: opts.upcoming ? 'true' : undefined,
        mine: opts.mine ? 'true' : undefined,
      })}`,
    ),

  createReservation: (payload: {
    roomId: string;
    title: string;
    purpose?: string;
    startTime: string;
    endTime: string;
  }) =>
    request<{ reservation: ReservationRecord; room: RoomView }>('/reservations', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateReservation: (
    id: string,
    payload: {
      title?: string;
      purpose?: string;
      startTime?: string;
      endTime?: string;
      status?: 'CONFIRMED' | 'CANCELLED';
    },
  ) =>
    request<{ ok: boolean }>(`/reservations/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  // Admin endpoints
  getAdminOverview: () =>
    request<{
      summary: DashboardSummary;
      settings: SystemSettings;
      userCount: number;
      recentReports: RoomReportRecord[];
    }>('/admin/overview'),

  updateAdminSettings: (settings: SystemSettings) =>
    request<{ settings: SystemSettings }>('/admin/settings', {
      method: 'PUT',
      body: JSON.stringify(settings),
    }),

  getAdminBuildings: () => request<{ items: Building[] }>('/admin/buildings'),

  createBuilding: (payload: {
    name: string;
    code: string;
    description?: string;
    locationNote?: string;
    walkingMinutesFromCenter?: number;
  }) =>
    request<{ id: string }>('/admin/buildings', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateBuilding: (
    id: string,
    payload: Partial<{
      name: string;
      code: string;
      description: string;
      locationNote: string;
      walkingMinutesFromCenter: number;
      isActive: boolean;
    }>,
  ) =>
    request<{ ok: boolean }>(`/admin/buildings/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  deleteBuilding: (id: string) =>
    request<{ ok: boolean }>(`/admin/buildings/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  createFloor: (payload: {
    buildingId: string;
    floorNumber: number;
    label: string;
  }) =>
    request<{ id: string }>('/admin/floors', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  deleteFloor: (id: string) =>
    request<{ ok: boolean }>(`/admin/floors/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  getAdminRooms: (filters: {
    search?: string;
    buildingId?: string;
    roomType?: RoomType | '';
    status?: RoomStatus | '';
    page?: number;
    pageSize?: number;
  }) =>
    request<PaginatedResponse<RoomView>>(
      `/admin/rooms${buildQuery({
        search: filters.search,
        buildingId: filters.buildingId,
        roomType: filters.roomType,
        status: filters.status,
        page: filters.page,
        pageSize: filters.pageSize,
      })}`,
    ),

  createRoom: (payload: {
    floorId: string;
    name: string;
    roomNumber: string;
    roomType: RoomType;
    capacity: number;
    description?: string;
    facilities?: string[];
    initialStatus?: 'AVAILABLE' | 'OCCUPIED' | 'UNAVAILABLE' | 'UNKNOWN';
  }) =>
    request<{ room: RoomView }>('/admin/rooms', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateRoom: (
    id: string,
    payload: Partial<{
      floorId: string;
      name: string;
      roomNumber: string;
      roomType: RoomType;
      capacity: number;
      description: string;
      facilities: string[];
      isActive: boolean;
    }>,
  ) =>
    request<{ room: RoomView }>(`/admin/rooms/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  deleteRoom: (id: string) =>
    request<{ ok: boolean }>(`/admin/rooms/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  setRoomStatus: (
    id: string,
    payload: {
      status: 'AVAILABLE' | 'OCCUPIED' | 'UNAVAILABLE' | 'UNKNOWN';
      note?: string;
    },
  ) =>
    request<{ room: RoomView }>(
      `/admin/rooms/${encodeURIComponent(id)}/status`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    ),

  reviewReport: (
    id: string,
    payload: {
      decision: 'ACCEPTED' | 'REJECTED';
      applyRoomStatus?: 'AVAILABLE' | 'OCCUPIED' | 'UNAVAILABLE';
      note?: string;
    },
  ) =>
    request<{ ok: boolean }>(
      `/admin/reports/${encodeURIComponent(id)}/review`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    ),

  getAdminUsers: () => request<{ items: PublicUser[] }>('/admin/users'),

  updateAdminUser: (
    id: string,
    payload: { role?: 'STUDENT' | 'ADMIN'; isActive?: boolean },
  ) =>
    request<{ ok: boolean }>(`/admin/users/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
};
