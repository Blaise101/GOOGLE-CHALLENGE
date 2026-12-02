import crypto from 'node:crypto';
import type { AppDatabase } from './db.ts';
import {
  evaluateRoomAvailability,
  expireStaleCheckIns,
  getSystemSettings,
  processRoomReportConsensus,
  recalculateAllRooms,
  syncRoomComputedStatus,
} from './availability.ts';
import type {
  CheckInRecord,
  DashboardSummary,
  PaginatedResponse,
  ReportStatus,
  ReservationRecord,
  RoomReportRecord,
  RoomStatus,
  RoomStatusHistoryRecord,
  RoomType,
  RoomView,
  UserRole,
} from '../shared/types.ts';

export class ServiceError extends Error {
  statusCode: number;

  constructor(message: string, statusCode = 400) {
    super(message);
    this.statusCode = statusCode;
  }
}

interface RoomQueryRow {
  id: string;
  floor_id: string;
  building_id: string;
  building_name: string;
  building_code: string;
  walking_minutes_from_center: number;
  floor_number: number;
  floor_label: string;
  name: string;
  room_number: string;
  room_type: RoomType;
  capacity: number;
  description: string;
  facilities: string;
  manual_status: string | null;
  manual_status_note: string | null;
  last_verified_at: string | null;
  last_verified_source: string | null;
  computed_status: RoomStatus;
  is_active: number;
  is_demo: number;
  updated_at: string;
}

function safeParseFacilities(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function buildRoomView(
  db: AppDatabase,
  row: RoomQueryRow,
  now: Date = new Date(),
): RoomView {
  const evaluation = evaluateRoomAvailability(db, row.id, now);
  const activeCount = evaluation?.activeCheckInCount ?? 0;

  return {
    id: row.id,
    floorId: row.floor_id,
    buildingId: row.building_id,
    buildingName: row.building_name,
    buildingCode: row.building_code,
    walkingMinutesFromCenter: row.walking_minutes_from_center,
    floorNumber: row.floor_number,
    floorLabel: row.floor_label,
    name: row.name,
    roomNumber: row.room_number,
    roomType: row.room_type,
    capacity: row.capacity,
    description: row.description,
    facilities: safeParseFacilities(row.facilities),
    computedStatus: evaluation?.status ?? row.computed_status,
    manualStatus: row.manual_status,
    manualStatusNote: row.manual_status_note,
    lastVerifiedAt: row.last_verified_at,
    lastVerifiedSource: row.last_verified_source,
    activeCheckInCount: activeCount,
    remainingSeats: Math.max(0, row.capacity - activeCount),
    reliability: evaluation?.reliability ?? 'UNVERIFIED',
    reliabilityMessage:
      evaluation?.reliabilityMessage ?? 'Availability needs verification',
    isStale: evaluation?.isStale ?? true,
    isActive: row.is_active === 1,
    isDemo: row.is_demo === 1,
    activeReservation: evaluation?.activeReservation ?? null,
    nextReservation: evaluation?.nextReservation ?? null,
    updatedAt: row.updated_at,
  };
}

export interface RoomListParams {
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
  includeInactive?: boolean;
}

export function listRooms(
  db: AppDatabase,
  params: RoomListParams = {},
  now: Date = new Date(),
): PaginatedResponse<RoomView> {
  recalculateAllRooms(db, now);

  const conditions: string[] = [];
  const bindings: unknown[] = [];

  if (!params.includeInactive) {
    conditions.push('r.is_active = 1 AND b.is_active = 1');
  }
  if (params.buildingId) {
    conditions.push('b.id = ?');
    bindings.push(params.buildingId);
  }
  if (params.floorId) {
    conditions.push('f.id = ?');
    bindings.push(params.floorId);
  }
  if (params.roomType) {
    conditions.push('r.room_type = ?');
    bindings.push(params.roomType);
  }
  if (params.status) {
    conditions.push('r.computed_status = ?');
    bindings.push(params.status);
  }
  if (params.minCapacity && params.minCapacity > 0) {
    conditions.push('r.capacity >= ?');
    bindings.push(params.minCapacity);
  }
  if (params.search && params.search.trim().length > 0) {
    const q = `%${params.search.trim().toLowerCase()}%`;
    conditions.push(
      `(LOWER(r.name) LIKE ? OR LOWER(r.room_number) LIKE ? OR LOWER(b.name) LIKE ? OR LOWER(b.code) LIKE ? OR LOWER(r.room_type) LIKE ? OR LOWER(r.facilities) LIKE ? OR LOWER(r.description) LIKE ?)`,
    );
    bindings.push(q, q, q, q, q, q, q);
  }
  if (params.facilities && params.facilities.length > 0) {
    for (const facility of params.facilities) {
      conditions.push(`LOWER(r.facilities) LIKE ?`);
      bindings.push(`%${facility.toLowerCase()}%`);
    }
  }

  const whereClause =
    conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  let orderBy = 'COALESCE(r.last_verified_at, r.updated_at) DESC, r.name ASC';
  switch (params.sort) {
    case 'capacity':
      orderBy = 'r.capacity DESC, r.name ASC';
      break;
    case 'name':
      orderBy = 'r.name ASC';
      break;
    case 'distance':
      orderBy = 'b.walking_minutes_from_center ASC, f.floor_number ASC, r.name ASC';
      break;
    case 'verified':
    default:
      orderBy =
        "CASE r.computed_status WHEN 'AVAILABLE' THEN 0 WHEN 'OCCUPIED' THEN 1 WHEN 'RESERVED' THEN 2 WHEN 'UNKNOWN' THEN 3 ELSE 4 END ASC, COALESCE(r.last_verified_at, r.updated_at) DESC";
      break;
  }

  const page = Math.max(1, params.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, params.pageSize ?? 12));
  const offset = (page - 1) * pageSize;

  const baseFrom = `
    FROM rooms r
    JOIN floors f ON f.id = r.floor_id
    JOIN buildings b ON b.id = f.building_id
    ${whereClause}
  `;

  const countRow = db
    .prepare(`SELECT COUNT(*) as cnt ${baseFrom}`)
    .get(...bindings) as { cnt: number };

  const rows = db
    .prepare(
      `SELECT r.*, f.building_id, b.name as building_name, b.code as building_code,
              b.walking_minutes_from_center, f.floor_number, f.label as floor_label
       ${baseFrom}
       ORDER BY ${orderBy}
       LIMIT ? OFFSET ?`,
    )
    .all(...bindings, pageSize, offset) as RoomQueryRow[];

  return {
    items: rows.map((row) => buildRoomView(db, row, now)),
    total: countRow.cnt,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(countRow.cnt / pageSize)),
  };
}

export function getRoomById(
  db: AppDatabase,
  roomId: string,
  now: Date = new Date(),
): RoomView | null {
  recalculateAllRooms(db, now);

  const row = db
    .prepare(
      `SELECT r.*, f.building_id, b.name as building_name, b.code as building_code,
              b.walking_minutes_from_center, f.floor_number, f.label as floor_label
       FROM rooms r
       JOIN floors f ON f.id = r.floor_id
       JOIN buildings b ON b.id = f.building_id
       WHERE r.id = ?`,
    )
    .get(roomId) as RoomQueryRow | undefined;

  if (!row) return null;
  return buildRoomView(db, row, now);
}

export function getRoomHistory(
  db: AppDatabase,
  roomId: string,
  limit = 25,
): RoomStatusHistoryRecord[] {
  const rows = db
    .prepare(
      `SELECT h.id, h.room_id, h.previous_status, h.new_status, h.reason, h.source, h.created_at,
              u.name as actor_name
       FROM room_status_history h
       LEFT JOIN users u ON u.id = h.actor_user_id
       WHERE h.room_id = ?
       ORDER BY h.created_at DESC
       LIMIT ?`,
    )
    .all(roomId, limit) as Array<{
    id: string;
    room_id: string;
    previous_status: RoomStatus | null;
    new_status: RoomStatus;
    reason: string;
    source: string;
    actor_name: string | null;
    created_at: string;
  }>;

  return rows.map((r) => ({
    id: r.id,
    roomId: r.room_id,
    previousStatus: r.previous_status,
    newStatus: r.new_status,
    reason: r.reason,
    source: r.source,
    actorName: r.actor_name,
    createdAt: r.created_at,
  }));
}

export function checkInToRoom(
  db: AppDatabase,
  input: {
    roomId: string;
    userId: string;
    durationMinutes?: number;
    note?: string;
    now?: Date;
  },
): CheckInRecord {
  const now = input.now ?? new Date();
  const nowIso = now.toISOString();

  const tx = db.transaction((): CheckInRecord => {
    const settings = getSystemSettings(db);
    expireStaleCheckIns(db, now);

    const room = db
      .prepare(
        `SELECT r.id, r.name, r.capacity, r.is_active, b.is_active as building_active
         FROM rooms r
         JOIN floors f ON f.id = r.floor_id
         JOIN buildings b ON b.id = f.building_id
         WHERE r.id = ?`,
      )
      .get(input.roomId) as
      | {
          id: string;
          name: string;
          capacity: number;
          is_active: number;
          building_active: number;
        }
      | undefined;

    if (!room || room.is_active === 0 || room.building_active === 0) {
      throw new ServiceError('Room not found or currently inactive.', 404);
    }

    // Prevent duplicate active check-in for the same student anywhere on campus
    const existingActive = db
      .prepare(
        `SELECT c.id, r.name as room_name FROM check_ins c
         JOIN rooms r ON r.id = c.room_id
         WHERE c.user_id = ? AND c.status = 'ACTIVE' AND c.expected_checkout_at > ?`,
      )
      .get(input.userId, nowIso) as { id: string; room_name: string } | undefined;

    if (existingActive) {
      throw new ServiceError(
        `You already have an active check-in in ${existingActive.room_name}. Please check out first.`,
        409,
      );
    }

    const evaluation = evaluateRoomAvailability(db, input.roomId, now, settings);
    if (!evaluation) {
      throw new ServiceError('Unable to evaluate room availability.', 404);
    }
    if (evaluation.status === 'UNAVAILABLE') {
      throw new ServiceError(
        'Cannot check in: this room is currently marked unavailable.',
        409,
      );
    }
    if (evaluation.status === 'RESERVED') {
      throw new ServiceError(
        'Cannot check in: this room has an active reservation.',
        409,
      );
    }
    if (evaluation.activeCheckInCount >= room.capacity) {
      throw new ServiceError(
        `Room ${room.name} is already at full capacity (${room.capacity}/${room.capacity}).`,
        409,
      );
    }

    // Also block check-in if a reservation starts within the next 15 minutes
    const soonIso = new Date(now.getTime() + 15 * 60_000).toISOString();
    const imminentReservation = db
      .prepare(
        `SELECT title, start_time FROM reservations
         WHERE room_id = ? AND status = 'CONFIRMED' AND start_time > ? AND start_time <= ?
         LIMIT 1`,
      )
      .get(input.roomId, nowIso, soonIso) as
      | { title: string; start_time: string }
      | undefined;

    if (imminentReservation) {
      throw new ServiceError(
        `Cannot check in: "${imminentReservation.title}" reservation begins in less than 15 minutes.`,
        409,
      );
    }

    const duration = Math.min(
      Math.max(15, input.durationMinutes ?? settings.defaultCheckinDurationMinutes),
      480,
    );
    const expectedCheckoutIso = new Date(
      now.getTime() + duration * 60_000,
    ).toISOString();

    const checkInId = crypto.randomUUID();
    db.prepare(
      `INSERT INTO check_ins (id, room_id, user_id, checked_in_at, expected_checkout_at, status, note, created_at)
       VALUES (?, ?, ?, ?, ?, 'ACTIVE', ?, ?)`,
    ).run(
      checkInId,
      input.roomId,
      input.userId,
      nowIso,
      expectedCheckoutIso,
      input.note?.trim() || null,
      nowIso,
    );

    db.prepare(
      `UPDATE rooms SET manual_status = 'OCCUPIED', manual_status_note = NULL, last_verified_at = ?, last_verified_source = 'CHECK_IN', updated_at = ? WHERE id = ?`,
    ).run(nowIso, nowIso, input.roomId);

    syncRoomComputedStatus(db, input.roomId, {
      now,
      reason: 'Student checked into room',
      source: 'CHECK_IN',
      actorUserId: input.userId,
      settings,
    });

    return {
      id: checkInId,
      roomId: input.roomId,
      roomName: room.name,
      userId: input.userId,
      checkedInAt: nowIso,
      expectedCheckoutAt: expectedCheckoutIso,
      actualCheckoutAt: null,
      status: 'ACTIVE',
      note: input.note?.trim() || null,
    };
  });

  return tx.immediate();
}

export function checkOutFromRoom(
  db: AppDatabase,
  input: {
    checkInId: string;
    actorUserId: string;
    actorRole: UserRole;
    now?: Date;
  },
): CheckInRecord {
  const now = input.now ?? new Date();
  const nowIso = now.toISOString();

  const tx = db.transaction((): CheckInRecord => {
    const settings = getSystemSettings(db);
    expireStaleCheckIns(db, now);

    const row = db
      .prepare(
        `SELECT c.*, r.name as room_name FROM check_ins c
         JOIN rooms r ON r.id = c.room_id
         WHERE c.id = ?`,
      )
      .get(input.checkInId) as
      | {
          id: string;
          room_id: string;
          room_name: string;
          user_id: string;
          checked_in_at: string;
          expected_checkout_at: string;
          actual_checkout_at: string | null;
          status: 'ACTIVE' | 'COMPLETED' | 'EXPIRED';
          note: string | null;
        }
      | undefined;

    if (!row) {
      throw new ServiceError('Check-in record not found.', 404);
    }
    if (row.user_id !== input.actorUserId && input.actorRole !== 'ADMIN') {
      throw new ServiceError(
        'You can only check out from your own active check-in.',
        403,
      );
    }
    if (row.status !== 'ACTIVE') {
      throw new ServiceError('This check-in has already ended.', 400);
    }

    db.prepare(
      `UPDATE check_ins SET status = 'COMPLETED', actual_checkout_at = ? WHERE id = ?`,
    ).run(nowIso, row.id);

    const remaining = db
      .prepare(
        `SELECT COUNT(*) as cnt FROM check_ins WHERE room_id = ? AND status = 'ACTIVE' AND expected_checkout_at > ?`,
      )
      .get(row.room_id, nowIso) as { cnt: number };

    if (remaining.cnt === 0) {
      db.prepare(
        `UPDATE rooms SET manual_status = 'AVAILABLE', manual_status_note = NULL, last_verified_at = ?, last_verified_source = 'CHECK_OUT', updated_at = ? WHERE id = ?`,
      ).run(nowIso, nowIso, row.room_id);
    }

    syncRoomComputedStatus(db, row.room_id, {
      now,
      reason:
        remaining.cnt === 0
          ? 'Last checked-in student checked out; room verified free'
          : `Student checked out (${remaining.cnt} still checked in)`,
      source: 'CHECK_OUT',
      actorUserId: input.actorUserId,
      settings,
    });

    return {
      id: row.id,
      roomId: row.room_id,
      roomName: row.room_name,
      userId: row.user_id,
      checkedInAt: row.checked_in_at,
      expectedCheckoutAt: row.expected_checkout_at,
      actualCheckoutAt: nowIso,
      status: 'COMPLETED',
      note: row.note,
    };
  });

  return tx.immediate();
}

export function getActiveCheckInForUser(
  db: AppDatabase,
  userId: string,
  now: Date = new Date(),
): CheckInRecord | null {
  expireStaleCheckIns(db, now);
  const nowIso = now.toISOString();

  const row = db
    .prepare(
      `SELECT c.*, r.name as room_name, b.name as building_name, f.label as floor_label
       FROM check_ins c
       JOIN rooms r ON r.id = c.room_id
       JOIN floors f ON f.id = r.floor_id
       JOIN buildings b ON b.id = f.building_id
       WHERE c.user_id = ? AND c.status = 'ACTIVE' AND c.expected_checkout_at > ?
       ORDER BY c.checked_in_at DESC LIMIT 1`,
    )
    .get(userId, nowIso) as
    | {
        id: string;
        room_id: string;
        room_name: string;
        building_name: string;
        floor_label: string;
        user_id: string;
        checked_in_at: string;
        expected_checkout_at: string;
        actual_checkout_at: string | null;
        status: 'ACTIVE' | 'COMPLETED' | 'EXPIRED';
        note: string | null;
      }
    | undefined;

  if (!row) return null;
  return {
    id: row.id,
    roomId: row.room_id,
    roomName: row.room_name,
    buildingName: row.building_name,
    floorLabel: row.floor_label,
    userId: row.user_id,
    checkedInAt: row.checked_in_at,
    expectedCheckoutAt: row.expected_checkout_at,
    actualCheckoutAt: row.actual_checkout_at,
    status: row.status,
    note: row.note,
  };
}

export function submitRoomReport(
  db: AppDatabase,
  input: {
    roomId: string;
    userId: string | null;
    fingerprint: string;
    reportedStatus: ReportStatus;
    comment?: string;
    now?: Date;
  },
): {
  report: RoomReportRecord;
  consensusApplied: boolean;
  roomStatus: RoomStatus;
} {
  const now = input.now ?? new Date();
  const nowIso = now.toISOString();

  const tx = db.transaction(() => {
    const room = db
      .prepare(`SELECT id, name FROM rooms WHERE id = ?`)
      .get(input.roomId) as { id: string; name: string } | undefined;
    if (!room) {
      throw new ServiceError('Room not found.', 404);
    }

    // Prevent rapid duplicate reporting from same user/fingerprint on the same room within 10 minutes
    const cooldownIso = new Date(now.getTime() - 10 * 60_000).toISOString();
    const recentSame = input.userId
      ? (db
          .prepare(
            `SELECT id FROM room_reports WHERE room_id = ? AND user_id = ? AND reported_status = ? AND created_at >= ?`,
          )
          .get(input.roomId, input.userId, input.reportedStatus, cooldownIso) as
          | { id: string }
          | undefined)
      : (db
          .prepare(
            `SELECT id FROM room_reports WHERE room_id = ? AND reporter_fingerprint = ? AND reported_status = ? AND created_at >= ?`,
          )
          .get(
            input.roomId,
            input.fingerprint,
            input.reportedStatus,
            cooldownIso,
          ) as { id: string } | undefined);

    if (recentSame) {
      throw new ServiceError(
        'You recently submitted this same status report for this room.',
        429,
      );
    }

    const reportId = crypto.randomUUID();
    db.prepare(
      `INSERT INTO room_reports (id, room_id, user_id, reporter_fingerprint, reported_status, comment, verification_status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 'PENDING', ?)`,
    ).run(
      reportId,
      input.roomId,
      input.userId,
      input.fingerprint,
      input.reportedStatus,
      input.comment?.trim() ?? '',
      nowIso,
    );

    const consensus = processRoomReportConsensus(db, input.roomId, now);

    const inserted = db
      .prepare(
        `SELECT rr.*, r.name as room_name, b.name as building_name, u.name as user_name
         FROM room_reports rr
         JOIN rooms r ON r.id = rr.room_id
         JOIN floors f ON f.id = r.floor_id
         JOIN buildings b ON b.id = f.building_id
         LEFT JOIN users u ON u.id = rr.user_id
         WHERE rr.id = ?`,
      )
      .get(reportId) as {
      id: string;
      room_id: string;
      room_name: string;
      building_name: string;
      user_id: string | null;
      user_name: string | null;
      reported_status: ReportStatus;
      comment: string;
      verification_status: 'PENDING' | 'ACCEPTED' | 'REJECTED' | 'EXPIRED';
      reviewed_by: string | null;
      reviewed_at: string | null;
      created_at: string;
    };

    return {
      report: {
        id: inserted.id,
        roomId: inserted.room_id,
        roomName: inserted.room_name,
        buildingName: inserted.building_name,
        userId: inserted.user_id,
        userName: inserted.user_name,
        reportedStatus: inserted.reported_status,
        comment: inserted.comment,
        verificationStatus: inserted.verification_status,
        reviewedBy: inserted.reviewed_by,
        reviewedAt: inserted.reviewed_at,
        createdAt: inserted.created_at,
      },
      consensusApplied: consensus.statusChanged,
      roomStatus: consensus.newStatus,
    };
  });

  return tx.immediate();
}

export function createReservation(
  db: AppDatabase,
  input: {
    roomId: string;
    userId: string;
    title: string;
    purpose?: string;
    startTime: string;
    endTime: string;
    now?: Date;
  },
): ReservationRecord {
  const now = input.now ?? new Date();
  const nowIso = now.toISOString();
  const startMs = Date.parse(input.startTime);
  const endMs = Date.parse(input.endTime);

  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || startMs >= endMs) {
    throw new ServiceError('End time must be strictly after start time.', 400);
  }
  if (endMs - startMs < 15 * 60_000) {
    throw new ServiceError('Reservations must be at least 15 minutes long.', 400);
  }

  const startIso = new Date(startMs).toISOString();
  const endIso = new Date(endMs).toISOString();

  const tx = db.transaction((): ReservationRecord => {
    const room = db
      .prepare(
        `SELECT r.id, r.name, r.is_active, b.name as building_name, b.is_active as building_active
         FROM rooms r
         JOIN floors f ON f.id = r.floor_id
         JOIN buildings b ON b.id = f.building_id
         WHERE r.id = ?`,
      )
      .get(input.roomId) as
      | {
          id: string;
          name: string;
          is_active: number;
          building_name: string;
          building_active: number;
        }
      | undefined;

    if (!room || room.is_active === 0 || room.building_active === 0) {
      throw new ServiceError('Room not found or inactive.', 404);
    }

    const overlap = db
      .prepare(
        `SELECT id, title, start_time, end_time FROM reservations
         WHERE room_id = ? AND status = 'CONFIRMED' AND start_time < ? AND end_time > ?
         LIMIT 1`,
      )
      .get(input.roomId, endIso, startIso) as
      | { id: string; title: string; start_time: string; end_time: string }
      | undefined;

    if (overlap) {
      throw new ServiceError(
        `Reservation conflicts with "${overlap.title}" during that time window.`,
        409,
      );
    }

    const resId = crypto.randomUUID();
    db.prepare(
      `INSERT INTO reservations (id, room_id, user_id, title, purpose, start_time, end_time, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'CONFIRMED', ?, ?)`,
    ).run(
      resId,
      input.roomId,
      input.userId,
      input.title.trim(),
      input.purpose?.trim() ?? '',
      startIso,
      endIso,
      nowIso,
      nowIso,
    );

    syncRoomComputedStatus(db, input.roomId, {
      now,
      reason: `Reservation scheduled: ${input.title.trim()}`,
      source: 'RESERVATION',
      actorUserId: input.userId,
    });

    const userRow = db
      .prepare(`SELECT name FROM users WHERE id = ?`)
      .get(input.userId) as { name: string } | undefined;

    return {
      id: resId,
      roomId: input.roomId,
      roomName: room.name,
      buildingName: room.building_name,
      userId: input.userId,
      userName: userRow?.name ?? 'User',
      title: input.title.trim(),
      purpose: input.purpose?.trim() ?? '',
      startTime: startIso,
      endTime: endIso,
      status: 'CONFIRMED',
      createdAt: nowIso,
    };
  });

  return tx.immediate();
}

export function getDashboardSummary(
  db: AppDatabase,
  now: Date = new Date(),
): DashboardSummary {
  recalculateAllRooms(db, now);
  const nowIso = now.toISOString();

  const totalBuildings = (
    db
      .prepare(`SELECT COUNT(*) as cnt FROM buildings WHERE is_active = 1`)
      .get() as { cnt: number }
  ).cnt;

  const statusRows = db
    .prepare(
      `SELECT r.computed_status, COUNT(*) as cnt
       FROM rooms r
       JOIN floors f ON f.id = r.floor_id
       JOIN buildings b ON b.id = f.building_id
       WHERE r.is_active = 1 AND b.is_active = 1
       GROUP BY r.computed_status`,
    )
    .all() as Array<{ computed_status: RoomStatus; cnt: number }>;

  const counts: Record<RoomStatus, number> = {
    AVAILABLE: 0,
    OCCUPIED: 0,
    RESERVED: 0,
    UNAVAILABLE: 0,
    UNKNOWN: 0,
  };
  let totalRooms = 0;
  for (const row of statusRows) {
    counts[row.computed_status] = row.cnt;
    totalRooms += row.cnt;
  }

  const activeCheckIns = (
    db
      .prepare(
        `SELECT COUNT(*) as cnt FROM check_ins WHERE status = 'ACTIVE' AND expected_checkout_at > ?`,
      )
      .get(nowIso) as { cnt: number }
  ).cnt;

  const pendingReports = (
    db
      .prepare(
        `SELECT COUNT(*) as cnt FROM room_reports WHERE verification_status = 'PENDING'`,
      )
      .get() as { cnt: number }
  ).cnt;

  const activeRoomsInUse = counts.OCCUPIED + counts.RESERVED;
  const utilizationPercent =
    totalRooms > 0 ? Math.round((activeRoomsInUse / totalRooms) * 100) : 0;

  return {
    totalBuildings,
    totalRooms,
    availableRooms: counts.AVAILABLE,
    occupiedRooms: counts.OCCUPIED,
    reservedRooms: counts.RESERVED,
    unavailableRooms: counts.UNAVAILABLE,
    unknownRooms: counts.UNKNOWN,
    activeCheckIns,
    pendingReports,
    utilizationPercent,
    lastSyncedAt: nowIso,
  };
}
