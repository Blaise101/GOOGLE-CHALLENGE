import type { ReportStatus, RoomStatus, RoomType } from '../../shared/types';

export const COMMON_FACILITIES = [
  'Whiteboard',
  'Projector',
  'Power Outlets',
  'High-Speed Wi-Fi',
  'Air Conditioning',
  'Desktop Computers',
  'Dual Monitors',
  'Quiet Zone',
  'Accessible',
] as const;

export function formatRoomType(type: RoomType): string {
  switch (type) {
    case 'STUDY_ROOM':
      return 'Study Room';
    case 'CLASSROOM':
      return 'Classroom';
    case 'COMPUTER_LAB':
      return 'Computer Lab';
  }
}

export function formatRoomStatus(status: RoomStatus): string {
  switch (status) {
    case 'AVAILABLE':
      return 'Available';
    case 'OCCUPIED':
      return 'Occupied';
    case 'RESERVED':
      return 'Reserved';
    case 'UNAVAILABLE':
      return 'Unavailable';
    case 'UNKNOWN':
      return 'Unknown';
  }
}

export function formatReportStatus(status: ReportStatus): string {
  switch (status) {
    case 'AVAILABLE':
      return 'Available';
    case 'OCCUPIED':
      return 'Occupied';
    case 'UNAVAILABLE':
      return 'Temporarily closed';
    case 'INCORRECT_INFO':
      return 'Incorrect room info';
  }
}

export function formatRelativeTime(iso: string | null | undefined): string {
  if (!iso) return 'Never verified';
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return 'Unknown';
  const diffSec = Math.round((Date.now() - ms) / 1000);
  if (diffSec < 0) {
    const absMin = Math.round(Math.abs(diffSec) / 60);
    if (absMin < 60) return `in ${absMin}m`;
    const hrs = Math.floor(absMin / 60);
    return `in ${hrs}h`;
  }
  if (diffSec < 60) return 'Just now';
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ${mins % 60}m ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function formatTimeOnly(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  });
}
