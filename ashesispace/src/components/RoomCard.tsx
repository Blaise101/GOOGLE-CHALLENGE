import { ArrowRight } from 'lucide-react';
import type { RoomView } from '../../shared/types';
import { formatRelativeTime, formatRoomType } from '../lib/format';
import { formatReliabilityLabel, StatusIndicator } from './StatusBadge';

export function RoomCard({
  room,
  onSelect,
}: {
  room: RoomView;
  onSelect: (roomId: string) => void;
}) {
  return (
    <article className="flex flex-col justify-between rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 transition-colors hover:border-slate-300 dark:hover:border-slate-700">
      <div>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100 truncate">
              {room.name}
            </h3>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              {room.buildingName} · {room.floorLabel}
            </p>
          </div>
          <StatusIndicator status={room.computedStatus} />
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-600 dark:text-slate-300 tabular-nums">
          <span>{formatRoomType(room.roomType)}</span>
          <span aria-hidden="true">·</span>
          <span>
            {room.capacity} seats
            {room.activeCheckInCount > 0
              ? ` (${room.remainingSeats} open)`
              : ''}
          </span>
          <span aria-hidden="true">·</span>
          <span>{room.walkingMinutesFromCenter}m walk</span>
        </div>

        {room.facilities.length > 0 && (
          <p className="mt-3 text-xs text-slate-500 dark:text-slate-400 leading-relaxed line-clamp-2">
            {room.facilities.join(' · ')}
          </p>
        )}
      </div>

      <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
        <div className="min-w-0 text-xs text-slate-500 dark:text-slate-400 truncate">
          <span className="font-mono tabular-nums">
            {formatRelativeTime(room.lastVerifiedAt)}
          </span>
          <span aria-hidden="true"> · </span>
          <span
            className={
              room.isStale
                ? 'text-amber-700 dark:text-amber-400 font-medium'
                : ''
            }
          >
            {formatReliabilityLabel(room.reliability)}
          </span>
        </div>

        <button
          type="button"
          onClick={() => onSelect(room.id)}
          className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:text-emerald-800 dark:hover:text-emerald-300 transition-colors whitespace-nowrap shrink-0 py-1"
        >
          <span>View details</span>
          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>
    </article>
  );
}

export function RoomTableRow({
  room,
  onSelect,
}: {
  room: RoomView;
  onSelect: (roomId: string) => void;
}) {
  return (
    <tr className="border-b border-slate-100 dark:border-slate-800/80 hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors">
      <td className="py-3 px-4">
        <button
          type="button"
          onClick={() => onSelect(room.id)}
          className="text-left font-medium text-slate-900 dark:text-slate-100 hover:text-emerald-700 dark:hover:text-emerald-400"
        >
          {room.name}
        </button>
        <div className="text-xs text-slate-500 dark:text-slate-400">
          {room.buildingName} · {room.floorLabel}
        </div>
      </td>
      <td className="py-3 px-4 text-sm text-slate-600 dark:text-slate-300 whitespace-nowrap">
        {formatRoomType(room.roomType)}
      </td>
      <td className="py-3 px-4 text-sm text-slate-700 dark:text-slate-200 text-right font-mono tabular-nums whitespace-nowrap">
        {room.activeCheckInCount > 0
          ? `${room.remainingSeats}/${room.capacity}`
          : room.capacity}
      </td>
      <td className="py-3 px-4 whitespace-nowrap">
        <StatusIndicator status={room.computedStatus} />
      </td>
      <td className="py-3 px-4 text-xs text-slate-500 dark:text-slate-400 hidden lg:table-cell max-w-xs truncate">
        {room.facilities.join(' · ') || '—'}
      </td>
      <td className="py-3 px-4 text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap font-mono tabular-nums">
        {formatRelativeTime(room.lastVerifiedAt)}
      </td>
      <td className="py-3 px-4 text-right whitespace-nowrap">
        <button
          type="button"
          onClick={() => onSelect(room.id)}
          className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:text-emerald-800 dark:hover:text-emerald-300"
        >
          Details
        </button>
      </td>
    </tr>
  );
}
