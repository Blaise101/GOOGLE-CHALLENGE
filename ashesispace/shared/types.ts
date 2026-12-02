export const ROOM_TYPES = ['STUDY_ROOM', 'CLASSROOM', 'COMPUTER_LAB'] as const;
export type RoomType = (typeof ROOM_TYPES)[number];

export const ROOM_STATUSES = [
  'AVAILABLE',
  'OCCUPIED',
  'RESERVED',
  'UNAVAILABLE',
  'UNKNOWN',
] as const;
export type RoomStatus = (typeof ROOM_STATUSES)[number];

export const RELIABILITY_LEVELS = [
  'CONFIRMED',
  'REPORTED',
  'STALE',
  'UNVERIFIED',
] as const;
export type ReliabilityLevel = (typeof RELIABILITY_LEVELS)[number];

export const USER_ROLES = ['STUDENT', 'ADMIN'] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const REPORT_STATUSES = [
  'AVAILABLE',
  'OCCUPIED',
  'UNAVAILABLE',
  'INCORRECT_INFO',
] as const;
export type ReportStatus = (typeof REPORT_STATUSES)[number];

export const REPORT_VERIFICATION_STATUSES = [
  'PENDING',
  'ACCEPTED',
  'REJECTED',
  'EXPIRED',
] as const;
export type ReportVerificationStatus =
  (typeof REPORT_VERIFICATION_STATUSES)[number];

export const RESERVATION_STATUSES = [
  'CONFIRMED',
  'CANCELLED',
  'COMPLETED',
] as const;
export type ReservationStatus = (typeof RESERVATION_STATUSES)[number];

export interface PublicUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  studentId: string | null;
  isActive: boolean;
  createdAt: string;
}

export interface Building {
  id: string;
  name: string;
  code: string;
  description: string;
  locationNote: string;
  walkingMinutesFromCenter: number;
  isActive: boolean;
  floorCount?: number;
  roomCount?: number;
  availableCount?: number;
}

export interface Floor {
  id: string;
  buildingId: string;
  buildingName?: string;
  floorNumber: number;
  label: string;
  roomCount?: number;
}

export interface ActiveReservationSummary {
  id: string;
  title: string;
  purpose: string;
  startTime: string;
  endTime: string;
  userName: string;
}

export interface RoomView {
  id: string;
  floorId: string;
  buildingId: string;
  buildingName: string;
  buildingCode: string;
  walkingMinutesFromCenter: number;
  floorNumber: number;
  floorLabel: string;
  name: string;
  roomNumber: string;
  roomType: RoomType;
  capacity: number;
  description: string;
  facilities: string[];
  computedStatus: RoomStatus;
  manualStatus: string | null;
  manualStatusNote: string | null;
  lastVerifiedAt: string | null;
  lastVerifiedSource: string | null;
  activeCheckInCount: number;
  remainingSeats: number;
  reliability: ReliabilityLevel;
  reliabilityMessage: string;
  isStale: boolean;
  isActive: boolean;
  isDemo: boolean;
  activeReservation: ActiveReservationSummary | null;
  nextReservation: ActiveReservationSummary | null;
  updatedAt: string;
}

export interface CheckInRecord {
  id: string;
  roomId: string;
  roomName?: string;
  buildingName?: string;
  floorLabel?: string;
  userId: string;
  userName?: string;
  checkedInAt: string;
  expectedCheckoutAt: string;
  actualCheckoutAt: string | null;
  status: 'ACTIVE' | 'COMPLETED' | 'EXPIRED';
  note: string | null;
}

export interface ReservationRecord {
  id: string;
  roomId: string;
  roomName?: string;
  buildingName?: string;
  userId: string;
  userName?: string;
  title: string;
  purpose: string;
  startTime: string;
  endTime: string;
  status: ReservationStatus;
  createdAt: string;
}

export interface RoomReportRecord {
  id: string;
  roomId: string;
  roomName?: string;
  buildingName?: string;
  userId: string | null;
  userName?: string | null;
  reportedStatus: ReportStatus;
  comment: string;
  verificationStatus: ReportVerificationStatus;
  reviewedBy: string | null;
  reviewedAt: string | null;
  createdAt: string;
}

export interface RoomStatusHistoryRecord {
  id: string;
  roomId: string;
  previousStatus: RoomStatus | null;
  newStatus: RoomStatus;
  reason: string;
  source: string;
  actorName: string | null;
  createdAt: string;
}

export interface SystemSettings {
  defaultCheckinDurationMinutes: number;
  verificationExpirationMinutes: number;
  reportTrustThreshold: number;
  reportExpirationMinutes: number;
}

export interface DashboardSummary {
  totalBuildings: number;
  totalRooms: number;
  availableRooms: number;
  occupiedRooms: number;
  reservedRooms: number;
  unavailableRooms: number;
  unknownRooms: number;
  activeCheckIns: number;
  pendingReports: number;
  utilizationPercent: number;
  lastSyncedAt: string;
}

export interface PaginatedResponse<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}
