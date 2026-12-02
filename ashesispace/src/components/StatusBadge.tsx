import {
  Ban,
  CalendarClock,
  CheckCircle2,
  HelpCircle,
  Users,
} from 'lucide-react';
import type { ReliabilityLevel, RoomStatus } from '../../shared/types';
import { formatRoomStatus } from '../lib/format';

export function StatusIndicator({
  status,
  size = 'sm',
}: {
  status: RoomStatus;
  size?: 'sm' | 'lg';
}) {
  const iconClass = size === 'lg' ? 'h-5 w-5 shrink-0' : 'h-4 w-4 shrink-0';
  const textClass =
    size === 'lg'
      ? 'text-base font-semibold whitespace-nowrap'
      : 'text-sm font-semibold whitespace-nowrap';

  switch (status) {
    case 'AVAILABLE':
      return (
        <span className="inline-flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400">
          <CheckCircle2 className={iconClass} aria-hidden="true" />
          <span className={textClass}>{formatRoomStatus(status)}</span>
        </span>
      );
    case 'OCCUPIED':
      return (
        <span className="inline-flex items-center gap-1.5 text-red-700 dark:text-red-400">
          <Users className={iconClass} aria-hidden="true" />
          <span className={textClass}>{formatRoomStatus(status)}</span>
        </span>
      );
    case 'RESERVED':
      return (
        <span className="inline-flex items-center gap-1.5 text-amber-700 dark:text-amber-400">
          <CalendarClock className={iconClass} aria-hidden="true" />
          <span className={textClass}>{formatRoomStatus(status)}</span>
        </span>
      );
    case 'UNAVAILABLE':
      return (
        <span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-400">
          <Ban className={iconClass} aria-hidden="true" />
          <span className={textClass}>{formatRoomStatus(status)}</span>
        </span>
      );
    case 'UNKNOWN':
    default:
      return (
        <span className="inline-flex items-center gap-1.5 text-neutral-600 dark:text-neutral-400">
          <HelpCircle className={iconClass} aria-hidden="true" />
          <span className={textClass}>{formatRoomStatus(status)}</span>
        </span>
      );
  }
}

export function formatReliabilityLabel(level: ReliabilityLevel): string {
  switch (level) {
    case 'CONFIRMED':
      return 'Confirmed';
    case 'REPORTED':
      return 'Student verified';
    case 'STALE':
      return 'Verification expired';
    case 'UNVERIFIED':
    default:
      return 'Unverified';
  }
}
