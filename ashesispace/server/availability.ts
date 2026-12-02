import crypto from 'node:crypto';
import type { AppDatabase } from './db.ts';
import type {
  ActiveReservationSummary,
  ReliabilityLevel,
  RoomStatus,
  SystemSettings,
} from '../shared/types.ts';

export function getSystemSettings(db: AppDatabase): SystemSettings {
  const rows = db
    .prepare(`SELECT key, value FROM system_settings`)
    .all() as Array<{ key: string; value: string }>;

  const map = new Map(rows.map((r) => [r.key, r.value]));
  const num = (key: string, fallback: number): number => {
    const parsed = Number.parseInt(map.get(key) ?? '', 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
  };

  return {
    defaultCheckinDurationMinutes: num('default_checkin_duration_minutes', 120),
    verificationExpirationMinutes: num('verification_expiration_minutes', 90),
    reportTrustThreshold: num('report_trust_threshold', 2),
    reportExpirationMinutes: num('report_expiration_minutes', 45),
  };
}

export function expireStaleCheckIns(
  db: AppDatabase,
  now: Date = new Date(),
): number {
  const nowIso = now.toISOString();
  const expiredRows = db
    .prepare(
      `SELECT id, room_id, expected_checkout_at FROM check_ins WHERE status = 'ACTIVE' AND expected_checkout_at <= ?`,
    )
    .all(nowIso) as Array<{
    id: string;
    room_id: string;
    expected_checkout_at: string;
  }>;

  if (expiredRows.length === 0) return 0;

  const updateStmt = db.prepare(
    `UPDATE check_ins SET status = 'EXPIRED', actual_checkout_at = expected_checkout_at WHERE id = ? AND status = 'ACTIVE'`,
  );

  for (const row of expiredRows) {
    updateStmt.run(row.id);
  }

  return expiredRows.length;
}

export function completePastReservations(
  db: AppDatabase,
  now: Date = new Date(),
): number {
  const nowIso = now.toISOString();
  const result = db
    .prepare(
      `UPDATE reservations SET status = 'COMPLETED', updated_at = ? WHERE status = 'CONFIRMED' AND end_time <= ?`,
    )
    .run(nowIso, nowIso);
  return result.changes;
}

export function expireOldPendingReports(
  db: AppDatabase,
  settings: SystemSettings,
  now: Date = new Date(),
): number {
  const cutoffIso = new Date(
    now.getTime() - settings.reportExpirationMinutes * 60_000,
  ).toISOString();
  const result = db
    .prepare(
      `UPDATE room_reports SET verification_status = 'EXPIRED' WHERE verification_status = 'PENDING' AND created_at < ?`,
    )
    .run(cutoffIso);
  return result.changes;
}

interface RoomEvalRow {
  id: string;
  is_active: number;
  capacity: number;
  manual_status: string | null;
  manual_status_note: string | null;
  last_verified_at: string | null;
  last_verified_source: string | null;
  computed_status: RoomStatus;
}

export interface RoomAvailabilityEvaluation {
  status: RoomStatus;
  reliability: ReliabilityLevel;
  reliabilityMessage: string;
  isStale: boolean;
  activeCheckInCount: number;
  activeReservation: ActiveReservationSummary | null;
  nextReservation: ActiveReservationSummary | null;
}

export function evaluateRoomAvailability(
  db: AppDatabase,
  roomId: string,
  now: Date = new Date(),
  settingsOverride?: SystemSettings,
): RoomAvailabilityEvaluation | null {
  const room = db
    .prepare(
      `SELECT id, is_active, capacity, manual_status, manual_status_note, last_verified_at, last_verified_source, computed_status
       FROM rooms WHERE id = ?`,
    )
    .get(roomId) as RoomEvalRow | undefined;

  if (!room) return null;

  const settings = settingsOverride ?? getSystemSettings(db);
  const nowIso = now.toISOString();
  const nowMs = now.getTime();

  const activeCheckInRow = db
    .prepare(
      `SELECT COUNT(*) as cnt FROM check_ins WHERE room_id = ? AND status = 'ACTIVE' AND expected_checkout_at > ?`,
    )
    .get(roomId, nowIso) as { cnt: number };
  const activeCheckInCount = activeCheckInRow.cnt;

  const activeResRow = db
    .prepare(
      `SELECT r.id, r.title, r.purpose, r.start_time, r.end_time, u.name as user_name
       FROM reservations r
       JOIN users u ON u.id = r.user_id
       WHERE r.room_id = ? AND r.status = 'CONFIRMED' AND r.start_time <= ? AND r.end_time > ?
       ORDER BY r.start_time ASC LIMIT 1`,
    )
    .get(roomId, nowIso, nowIso) as
    | {
        id: string;
        title: string;
        purpose: string;
        start_time: string;
        end_time: string;
        user_name: string;
      }
    | undefined;

  const nextResRow = db
    .prepare(
      `SELECT r.id, r.title, r.purpose, r.start_time, r.end_time, u.name as user_name
       FROM reservations r
       JOIN users u ON u.id = r.user_id
       WHERE r.room_id = ? AND r.status = 'CONFIRMED' AND r.start_time > ?
       ORDER BY r.start_time ASC LIMIT 1`,
    )
    .get(roomId, nowIso) as
    | {
        id: string;
        title: string;
        purpose: string;
        start_time: string;
        end_time: string;
        user_name: string;
      }
    | undefined;

  const activeReservation: ActiveReservationSummary | null = activeResRow
    ? {
        id: activeResRow.id,
        title: activeResRow.title,
        purpose: activeResRow.purpose,
        startTime: activeResRow.start_time,
        endTime: activeResRow.end_time,
        userName: activeResRow.user_name,
      }
    : null;

  const nextReservation: ActiveReservationSummary | null = nextResRow
    ? {
        id: nextResRow.id,
        title: nextResRow.title,
        purpose: nextResRow.purpose,
        startTime: nextResRow.start_time,
        endTime: nextResRow.end_time,
        userName: nextResRow.user_name,
      }
    : null;

  // Rule A: Inactive or Administrator UNAVAILABLE override
  if (room.is_active === 0 || room.manual_status === 'UNAVAILABLE') {
    return {
      status: 'UNAVAILABLE',
      reliability: 'CONFIRMED',
      reliabilityMessage: room.manual_status_note
        ? `Marked unavailable: ${room.manual_status_note}`
        : 'Closed or under maintenance by administrator',
      isStale: false,
      activeCheckInCount,
      activeReservation,
      nextReservation,
    };
  }

  // Rule B: Active Reservation
  if (activeReservation) {
    return {
      status: 'RESERVED',
      reliability: 'CONFIRMED',
      reliabilityMessage: `Reserved until ${formatTimeShort(activeReservation.endTime)} (${activeReservation.title})`,
      isStale: false,
      activeCheckInCount,
      activeReservation,
      nextReservation,
    };
  }

  // Rule C: Active Student Check-ins
  if (activeCheckInCount > 0) {
    const seatsRemaining = Math.max(0, room.capacity - activeCheckInCount);
    return {
      status: 'OCCUPIED',
      reliability: 'CONFIRMED',
      reliabilityMessage:
        seatsRemaining === 0
          ? `Full capacity (${activeCheckInCount}/${room.capacity} checked in)`
          : `${activeCheckInCount}/${room.capacity} checked in (${seatsRemaining} seats open)`,
      isStale: false,
      activeCheckInCount,
      activeReservation,
      nextReservation,
    };
  }

  // Rule D: Fresh Verification Window
  if (room.last_verified_at) {
    const verifiedMs = Date.parse(room.last_verified_at);
    const ageMinutes = Math.floor((nowMs - verifiedMs) / 60_000);
    const ttlMinutes =
      room.last_verified_source === 'STUDENT_REPORTS'
        ? settings.reportExpirationMinutes
        : settings.verificationExpirationMinutes;

    if (Number.isFinite(verifiedMs) && ageMinutes <= ttlMinutes) {
      if (room.manual_status === 'AVAILABLE' || room.manual_status === 'OCCUPIED') {
        const isReportSource = room.last_verified_source === 'STUDENT_REPORTS';
        return {
          status: room.manual_status,
          reliability: isReportSource ? 'REPORTED' : 'CONFIRMED',
          reliabilityMessage: describeVerificationSource(
            room.manual_status,
            room.last_verified_source,
            ageMinutes,
          ),
          isStale: false,
          activeCheckInCount,
          activeReservation,
          nextReservation,
        };
      }
    }

    // Rule E: Verification has expired -> UNKNOWN
    return {
      status: 'UNKNOWN',
      reliability: 'STALE',
      reliabilityMessage:
        ageMinutes > 0
          ? `Last verified ${formatDurationAgo(ageMinutes)} (expired after ${ttlMinutes}m)`
          : 'Availability status needs fresh verification',
      isStale: true,
      activeCheckInCount,
      activeReservation,
      nextReservation,
    };
  }

  // Never automatically mark AVAILABLE when no reliable verification exists
  return {
    status: 'UNKNOWN',
    reliability: 'UNVERIFIED',
    reliabilityMessage: 'No recent check-in or verification recorded',
    isStale: true,
    activeCheckInCount,
    activeReservation,
    nextReservation,
  };
}

export function syncRoomComputedStatus(
  db: AppDatabase,
  roomId: string,
  options?: {
    now?: Date;
    reason?: string;
    source?: string;
    actorUserId?: string | null;
    settings?: SystemSettings;
  },
): RoomAvailabilityEvaluation | null {
  const now = options?.now ?? new Date();
  const roomRow = db
    .prepare(`SELECT computed_status FROM rooms WHERE id = ?`)
    .get(roomId) as { computed_status: RoomStatus } | undefined;

  if (!roomRow) return null;

  const evalResult = evaluateRoomAvailability(db, roomId, now, options?.settings);
  if (!evalResult) return null;

  const nowIso = now.toISOString();

  if (roomRow.computed_status !== evalResult.status) {
    db.prepare(`UPDATE rooms SET computed_status = ?, updated_at = ? WHERE id = ?`).run(
      evalResult.status,
      nowIso,
      roomId,
    );

    db.prepare(
      `INSERT INTO room_status_history (id, room_id, previous_status, new_status, reason, source, actor_user_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      crypto.randomUUID(),
      roomId,
      roomRow.computed_status,
      evalResult.status,
      options?.reason ?? evalResult.reliabilityMessage,
      options?.source ?? 'AVAILABILITY_ENGINE',
      options?.actorUserId ?? null,
      nowIso,
    );
  }

  return evalResult;
}

export function recalculateAllRooms(
  db: AppDatabase,
  now: Date = new Date(),
): void {
  const run = db.transaction(() => {
    const settings = getSystemSettings(db);
    expireStaleCheckIns(db, now);
    completePastReservations(db, now);
    expireOldPendingReports(db, settings, now);

    const rooms = db.prepare(`SELECT id FROM rooms`).all() as Array<{ id: string }>;
    for (const room of rooms) {
      syncRoomComputedStatus(db, room.id, { now, settings });
    }
  });

  run();
}

export function processRoomReportConsensus(
  db: AppDatabase,
  roomId: string,
  now: Date = new Date(),
): { statusChanged: boolean; newStatus: RoomStatus } {
  const settings = getSystemSettings(db);
  const currentEval = evaluateRoomAvailability(db, roomId, now, settings);
  if (!currentEval) {
    return { statusChanged: false, newStatus: 'UNKNOWN' };
  }

  // Reports never override active reservations, active check-ins, or admin UNAVAILABLE
  if (
    currentEval.status === 'RESERVED' ||
    currentEval.status === 'UNAVAILABLE' ||
    currentEval.activeCheckInCount > 0
  ) {
    return { statusChanged: false, newStatus: currentEval.status };
  }

  const cutoffIso = new Date(
    now.getTime() - settings.reportExpirationMinutes * 60_000,
  ).toISOString();

  const pendingReports = db
    .prepare(
      `SELECT id, user_id, reporter_fingerprint, reported_status, created_at
       FROM room_reports
       WHERE room_id = ? AND verification_status = 'PENDING' AND created_at >= ?
         AND reported_status IN ('AVAILABLE', 'OCCUPIED')
       ORDER BY created_at DESC`,
    )
    .all(roomId, cutoffIso) as Array<{
    id: string;
    user_id: string | null;
    reporter_fingerprint: string | null;
    reported_status: 'AVAILABLE' | 'OCCUPIED';
    created_at: string;
  }>;

  if (pendingReports.length === 0) {
    return { statusChanged: false, newStatus: currentEval.status };
  }

  // Deduplicate reporters per status so one user/IP cannot flood consensus
  const distinctByStatus = new Map<'AVAILABLE' | 'OCCUPIED', Set<string>>();
  const reportIdsByStatus = new Map<'AVAILABLE' | 'OCCUPIED', string[]>();
  const authenticatedCountByStatus = new Map<'AVAILABLE' | 'OCCUPIED', number>();

  for (const r of pendingReports) {
    const actorKey = r.user_id
      ? `user:${r.user_id}`
      : `anon:${r.reporter_fingerprint ?? r.id}`;
    if (!distinctByStatus.has(r.reported_status)) {
      distinctByStatus.set(r.reported_status, new Set());
      reportIdsByStatus.set(r.reported_status, []);
      authenticatedCountByStatus.set(r.reported_status, 0);
    }
    const set = distinctByStatus.get(r.reported_status)!;
    if (!set.has(actorKey)) {
      set.add(actorKey);
      reportIdsByStatus.get(r.reported_status)!.push(r.id);
      if (r.user_id) {
        authenticatedCountByStatus.set(
          r.reported_status,
          (authenticatedCountByStatus.get(r.reported_status) ?? 0) + 1,
        );
      }
    }
  }

  const availableVotes = distinctByStatus.get('AVAILABLE')?.size ?? 0;
  const occupiedVotes = distinctByStatus.get('OCCUPIED')?.size ?? 0;

  let winningStatus: 'AVAILABLE' | 'OCCUPIED' | null = null;
  const threshold = settings.reportTrustThreshold;

  // When room status is UNKNOWN (stale/unverified):
  // Either >= 1 authenticated student report OR >= threshold anonymous reports can verify it
  if (currentEval.status === 'UNKNOWN') {
    const availAuth = authenticatedCountByStatus.get('AVAILABLE') ?? 0;
    const occAuth = authenticatedCountByStatus.get('OCCUPIED') ?? 0;

    if (
      (occupiedVotes >= threshold || occAuth >= 1) &&
      occupiedVotes >= availableVotes
    ) {
      winningStatus = 'OCCUPIED';
    } else if (availableVotes >= threshold || availAuth >= 1) {
      winningStatus = 'AVAILABLE';
    }
  } else {
    // Room currently has a fresh verified status (AVAILABLE or OCCUPIED).
    // Never let a single report override reliable status: require >= threshold distinct reports.
    if (
      currentEval.status === 'AVAILABLE' &&
      occupiedVotes >= threshold &&
      occupiedVotes > availableVotes
    ) {
      winningStatus = 'OCCUPIED';
    } else if (
      currentEval.status === 'OCCUPIED' &&
      availableVotes >= threshold &&
      availableVotes > occupiedVotes
    ) {
      winningStatus = 'AVAILABLE';
    }
  }

  if (!winningStatus) {
    return { statusChanged: false, newStatus: currentEval.status };
  }

  const nowIso = now.toISOString();
  db.prepare(
    `UPDATE rooms
     SET manual_status = ?, manual_status_note = ?, last_verified_at = ?, last_verified_source = 'STUDENT_REPORTS', updated_at = ?
     WHERE id = ?`,
  ).run(
    winningStatus,
    'Updated from verified student report consensus',
    nowIso,
    nowIso,
    roomId,
  );

  const acceptedIds = reportIdsByStatus.get(winningStatus) ?? [];
  const acceptStmt = db.prepare(
    `UPDATE room_reports SET verification_status = 'ACCEPTED', reviewed_at = ? WHERE id = ?`,
  );
  for (const id of acceptedIds) {
    acceptStmt.run(nowIso, id);
  }

  const updatedEval = syncRoomComputedStatus(db, roomId, {
    now,
    reason: `Verified ${winningStatus.toLowerCase()} via ${acceptedIds.length} student report(s)`,
    source: 'STUDENT_REPORTS',
  });

  return {
    statusChanged: updatedEval?.status !== currentEval.status,
    newStatus: updatedEval?.status ?? winningStatus,
  };
}

function describeVerificationSource(
  status: string,
  source: string | null,
  ageMinutes: number,
): string {
  const ago = ageMinutes <= 1 ? 'just now' : `${formatDurationAgo(ageMinutes)}`;
  const verb = status === 'AVAILABLE' ? 'Verified free' : 'Verified occupied';
  switch (source) {
    case 'ADMIN_UPDATE':
      return `${verb} by administrator (${ago})`;
    case 'CHECK_OUT':
      return `Last user checked out (${ago})`;
    case 'STUDENT_REPORTS':
      return `${verb} via student reports (${ago})`;
    case 'SYSTEM_SEED':
      return `${verb} during campus verification (${ago})`;
    default:
      return `${verb} (${ago})`;
  }
}

function formatDurationAgo(minutes: number): string {
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  const mins = minutes % 60;
  return mins > 0 ? `${hours}h ${mins}m ago` : `${hours}h ago`;
}

function formatTimeShort(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  });
}
