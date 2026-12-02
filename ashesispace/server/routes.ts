import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { ZipArchive } from "archiver";
import express, { type Request, type Response } from "express";
import { z } from "zod";
import type { AppDatabase } from "./db.ts";
import {
  attachOptionalUser,
  createRateLimiter,
  hashFingerprint,
  hashPassword,
  mapUserRow,
  requireAdmin,
  requireAuth,
  signToken,
  verifyPassword,
  type AuthenticatedRequest,
} from "./auth.ts";
import {
  getSystemSettings,
  recalculateAllRooms,
  syncRoomComputedStatus,
} from "./availability.ts";
import {
  checkInToRoom,
  checkOutFromRoom,
  createReservation,
  getActiveCheckInForUser,
  getDashboardSummary,
  getRoomById,
  getRoomHistory,
  listRooms,
  ServiceError,
  submitRoomReport,
} from "./services.ts";
import type {
  Building,
  Floor,
  ReservationRecord,
  RoomReportRecord,
  RoomStatus,
  RoomType,
  UserRole,
} from "../shared/types.ts";

const ROOM_TYPE_ENUM = z.enum(["STUDY_ROOM", "CLASSROOM", "COMPUTER_LAB"]);
const ROOM_STATUS_ENUM = z.enum([
  "AVAILABLE",
  "OCCUPIED",
  "RESERVED",
  "UNAVAILABLE",
  "UNKNOWN",
]);
const REPORT_STATUS_ENUM = z.enum([
  "AVAILABLE",
  "OCCUPIED",
  "UNAVAILABLE",
  "INCORRECT_INFO",
]);

function handleError(res: Response, err: unknown): void {
  if (err instanceof ServiceError) {
    res.status(err.statusCode).json({ error: err.message });
    return;
  }
  if (err instanceof z.ZodError) {
    res.status(400).json({
      error: err.issues[0]?.message || "Invalid request input.",
      issues: err.issues,
    });
    return;
  }
  const msg = err instanceof Error ? err.message : "Unexpected server error";
  if (msg.includes("UNIQUE constraint failed")) {
    res
      .status(409)
      .json({ error: "A record with that identifier already exists." });
    return;
  }
  console.error("API Error:", err);
  res.status(500).json({ error: "Internal server error" });
}

export function createApiRouter(db: AppDatabase): express.Router {
  const router = express.Router();
  router.use(attachOptionalUser(db));

  const authLimiter = createRateLimiter({ windowMs: 60_000, max: 30 });
  const writeLimiter = createRateLimiter({ windowMs: 60_000, max: 60 });

  router.get("/health", (_req, res) => {
    res.json({ ok: true, timestamp: new Date().toISOString() });
  });

  // ── Auth & First-Run Admin Claim ──────────────────────────────────────────

  router.get("/auth/bootstrap-status", (_req, res) => {
    const adminRow = db
      .prepare(
        `SELECT COUNT(*) as cnt FROM users WHERE role = 'ADMIN' AND is_active = 1`,
      )
      .get() as { cnt: number };
    res.json({
      adminExists: adminRow.cnt > 0,
      demoMode: process.env.SEED_DEMO_DATA !== "false",
    });
  });

  router.post("/auth/claim-admin", authLimiter, (req, res) => {
    try {
      const schema = z.object({
        name: z
          .string()
          .trim()
          .min(2, "Name must be at least 2 characters")
          .max(80),
        email: z.string().trim().email("Valid email required").max(120),
        password: z
          .string()
          .min(8, "Password must be at least 8 characters")
          .max(128),
      });
      const data = schema.parse(req.body);
      const emailNorm = data.email.toLowerCase();

      const tx = db.transaction(() => {
        const existingAdmin = db
          .prepare(`SELECT COUNT(*) as cnt FROM users WHERE role = 'ADMIN'`)
          .get() as { cnt: number };

        if (existingAdmin.cnt > 0) {
          throw new ServiceError(
            "Administrator account has already been configured. Please sign in.",
            403,
          );
        }

        const nowIso = new Date().toISOString();
        const userId = crypto.randomUUID();
        db.prepare(
          `INSERT INTO users (id, name, email, password_hash, role, student_id, is_active, created_at, updated_at)
           VALUES (?, ?, ?, ?, 'ADMIN', NULL, 1, ?, ?)`,
        ).run(
          userId,
          data.name,
          emailNorm,
          hashPassword(data.password),
          nowIso,
          nowIso,
        );

        const row = db
          .prepare(
            `SELECT id, name, email, role, student_id, is_active, created_at FROM users WHERE id = ?`,
          )
          .get(userId) as {
          id: string;
          name: string;
          email: string;
          role: UserRole;
          student_id: string | null;
          is_active: number;
          created_at: string;
        };
        return mapUserRow(row);
      });

      const user = tx.immediate();
      const token = signToken(user.id, user.role);
      res.status(201).json({ token, user });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post("/auth/register", authLimiter, (req, res) => {
    try {
      const schema = z.object({
        name: z
          .string()
          .trim()
          .min(2, "Name must be at least 2 characters")
          .max(80),
        email: z.string().trim().email("Valid campus email required").max(120),
        password: z
          .string()
          .min(8, "Password must be at least 8 characters")
          .max(128),
        studentId: z.string().trim().max(40).optional(),
      });
      const data = schema.parse(req.body);
      const emailNorm = data.email.toLowerCase();

      const existing = db
        .prepare(`SELECT id FROM users WHERE email = ?`)
        .get(emailNorm) as { id: string } | undefined;
      if (existing) {
        res
          .status(409)
          .json({ error: "An account with this email already exists." });
        return;
      }

      const nowIso = new Date().toISOString();
      const userId = crypto.randomUUID();
      db.prepare(
        `INSERT INTO users (id, name, email, password_hash, role, student_id, is_active, created_at, updated_at)
         VALUES (?, ?, ?, ?, 'STUDENT', ?, 1, ?, ?)`,
      ).run(
        userId,
        data.name,
        emailNorm,
        hashPassword(data.password),
        data.studentId || null,
        nowIso,
        nowIso,
      );

      const userRow = db
        .prepare(
          `SELECT id, name, email, role, student_id, is_active, created_at FROM users WHERE id = ?`,
        )
        .get(userId) as {
        id: string;
        name: string;
        email: string;
        role: UserRole;
        student_id: string | null;
        is_active: number;
        created_at: string;
      };
      const user = mapUserRow(userRow);
      const token = signToken(user.id, user.role);
      res.status(201).json({ token, user });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post("/auth/login", authLimiter, (req, res) => {
    try {
      const schema = z.object({
        email: z.string().trim().email(),
        password: z.string().min(1),
      });
      const data = schema.parse(req.body);
      const emailNorm = data.email.toLowerCase();

      const row = db
        .prepare(
          `SELECT id, name, email, password_hash, role, student_id, is_active, created_at
           FROM users WHERE email = ?`,
        )
        .get(emailNorm) as
        | {
            id: string;
            name: string;
            email: string;
            password_hash: string;
            role: UserRole;
            student_id: string | null;
            is_active: number;
            created_at: string;
          }
        | undefined;

      if (!row || !verifyPassword(data.password, row.password_hash)) {
        res.status(401).json({ error: "Invalid email or password." });
        return;
      }
      if (row.is_active !== 1) {
        res.status(403).json({ error: "Account has been deactivated." });
        return;
      }

      const user = mapUserRow(row);
      const token = signToken(user.id, user.role);
      const activeCheckIn = getActiveCheckInForUser(db, user.id);
      res.json({ token, user, activeCheckIn });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.get("/auth/me", requireAuth, (req: AuthenticatedRequest, res) => {
    const activeCheckIn = getActiveCheckInForUser(db, req.user!.id);
    res.json({ user: req.user, activeCheckIn });
  });

  // ── Public Campus Discovery ───────────────────────────────────────────────

  router.get("/summary", (_req, res) => {
    try {
      const summary = getDashboardSummary(db);
      res.json(summary);
    } catch (err) {
      handleError(res, err);
    }
  });

  router.get("/buildings", (_req, res) => {
    try {
      recalculateAllRooms(db);
      const rows = db
        .prepare(
          `SELECT b.*,
             (SELECT COUNT(*) FROM floors f WHERE f.building_id = b.id) as floor_count,
             (SELECT COUNT(*) FROM rooms r JOIN floors f ON f.id = r.floor_id WHERE f.building_id = b.id AND r.is_active = 1) as room_count,
             (SELECT COUNT(*) FROM rooms r JOIN floors f ON f.id = r.floor_id WHERE f.building_id = b.id AND r.is_active = 1 AND r.computed_status = 'AVAILABLE') as available_count
           FROM buildings b
           WHERE b.is_active = 1
           ORDER BY b.walking_minutes_from_center ASC, b.name ASC`,
        )
        .all() as Array<{
        id: string;
        name: string;
        code: string;
        description: string;
        location_note: string;
        walking_minutes_from_center: number;
        is_active: number;
        floor_count: number;
        room_count: number;
        available_count: number;
      }>;

      const items: Building[] = rows.map((r) => ({
        id: r.id,
        name: r.name,
        code: r.code,
        description: r.description,
        locationNote: r.location_note,
        walkingMinutesFromCenter: r.walking_minutes_from_center,
        isActive: r.is_active === 1,
        floorCount: r.floor_count,
        roomCount: r.room_count,
        availableCount: r.available_count,
      }));

      res.json({ items });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.get("/floors", (req, res) => {
    try {
      const buildingId =
        typeof req.query.buildingId === "string"
          ? req.query.buildingId.trim()
          : "";

      const rows = buildingId
        ? (db
            .prepare(
              `SELECT f.*, b.name as building_name,
                 (SELECT COUNT(*) FROM rooms r WHERE r.floor_id = f.id AND r.is_active = 1) as room_count
               FROM floors f
               JOIN buildings b ON b.id = f.building_id
               WHERE f.building_id = ?
               ORDER BY f.floor_number ASC`,
            )
            .all(buildingId) as Array<{
            id: string;
            building_id: string;
            building_name: string;
            floor_number: number;
            label: string;
            room_count: number;
          }>)
        : (db
            .prepare(
              `SELECT f.*, b.name as building_name,
                 (SELECT COUNT(*) FROM rooms r WHERE r.floor_id = f.id AND r.is_active = 1) as room_count
               FROM floors f
               JOIN buildings b ON b.id = f.building_id
               ORDER BY b.name ASC, f.floor_number ASC`,
            )
            .all() as Array<{
            id: string;
            building_id: string;
            building_name: string;
            floor_number: number;
            label: string;
            room_count: number;
          }>);

      const items: Floor[] = rows.map((r) => ({
        id: r.id,
        buildingId: r.building_id,
        buildingName: r.building_name,
        floorNumber: r.floor_number,
        label: r.label,
        roomCount: r.room_count,
      }));

      res.json({ items });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.get("/rooms", (req, res) => {
    try {
      const q = req.query;
      const roomType =
        typeof q.roomType === "string" &&
        ["STUDY_ROOM", "CLASSROOM", "COMPUTER_LAB"].includes(q.roomType)
          ? (q.roomType as RoomType)
          : "";
      const status =
        typeof q.status === "string" &&
        [
          "AVAILABLE",
          "OCCUPIED",
          "RESERVED",
          "UNAVAILABLE",
          "UNKNOWN",
        ].includes(q.status)
          ? (q.status as RoomStatus)
          : "";
      const sort =
        typeof q.sort === "string" &&
        ["verified", "capacity", "name", "distance"].includes(q.sort)
          ? (q.sort as "verified" | "capacity" | "name" | "distance")
          : "verified";
      const facilities =
        typeof q.facilities === "string" && q.facilities.trim().length > 0
          ? q.facilities
              .split(",")
              .map((s) => s.trim())
              .filter(Boolean)
          : [];

      const result = listRooms(db, {
        search: typeof q.search === "string" ? q.search : undefined,
        buildingId: typeof q.buildingId === "string" ? q.buildingId : undefined,
        floorId: typeof q.floorId === "string" ? q.floorId : undefined,
        roomType,
        status,
        minCapacity:
          typeof q.minCapacity === "string"
            ? Number.parseInt(q.minCapacity, 10) || 0
            : 0,
        facilities,
        sort,
        page: typeof q.page === "string" ? Number.parseInt(q.page, 10) || 1 : 1,
        pageSize:
          typeof q.pageSize === "string"
            ? Number.parseInt(q.pageSize, 10) || 12
            : 12,
      });

      res.json(result);
    } catch (err) {
      handleError(res, err);
    }
  });

  router.get("/rooms/:id", (req, res) => {
    try {
      const room = getRoomById(db, req.params.id);
      if (!room) {
        res.status(404).json({ error: "Room not found." });
        return;
      }

      const history = getRoomHistory(db, room.id, 20);
      const nowIso = new Date().toISOString();

      const upcomingResRows = db
        .prepare(
          `SELECT r.*, rm.name as room_name, b.name as building_name, u.name as user_name
           FROM reservations r
           JOIN rooms rm ON rm.id = r.room_id
           JOIN floors f ON f.id = rm.floor_id
           JOIN buildings b ON b.id = f.building_id
           JOIN users u ON u.id = r.user_id
           WHERE r.room_id = ? AND r.status = 'CONFIRMED' AND r.end_time > ?
           ORDER BY r.start_time ASC LIMIT 10`,
        )
        .all(room.id, nowIso) as Array<{
        id: string;
        room_id: string;
        room_name: string;
        building_name: string;
        user_id: string;
        user_name: string;
        title: string;
        purpose: string;
        start_time: string;
        end_time: string;
        status: "CONFIRMED" | "CANCELLED" | "COMPLETED";
        created_at: string;
      }>;

      const upcomingReservations: ReservationRecord[] = upcomingResRows.map(
        (r) => ({
          id: r.id,
          roomId: r.room_id,
          roomName: r.room_name,
          buildingName: r.building_name,
          userId: r.user_id,
          userName: r.user_name,
          title: r.title,
          purpose: r.purpose,
          startTime: r.start_time,
          endTime: r.end_time,
          status: r.status,
          createdAt: r.created_at,
        }),
      );

      const recentReportRows = db
        .prepare(
          `SELECT rr.*, u.name as user_name
           FROM room_reports rr
           LEFT JOIN users u ON u.id = rr.user_id
           WHERE rr.room_id = ?
           ORDER BY rr.created_at DESC LIMIT 8`,
        )
        .all(room.id) as Array<{
        id: string;
        room_id: string;
        user_id: string | null;
        user_name: string | null;
        reported_status:
          | "AVAILABLE"
          | "OCCUPIED"
          | "UNAVAILABLE"
          | "INCORRECT_INFO";
        comment: string;
        verification_status: "PENDING" | "ACCEPTED" | "REJECTED" | "EXPIRED";
        reviewed_by: string | null;
        reviewed_at: string | null;
        created_at: string;
      }>;

      const recentReports: RoomReportRecord[] = recentReportRows.map((r) => ({
        id: r.id,
        roomId: r.room_id,
        userId: r.user_id,
        userName: r.user_name,
        reportedStatus: r.reported_status,
        comment: r.comment,
        verificationStatus: r.verification_status,
        reviewedBy: r.reviewed_by,
        reviewedAt: r.reviewed_at,
        createdAt: r.created_at,
      }));

      res.json({ room, history, upcomingReservations, recentReports });
    } catch (err) {
      handleError(res, err);
    }
  });

  // ── Student Check-in / Check-out / Reports ────────────────────────────────

  router.get(
    "/check-ins/active",
    requireAuth,
    (req: AuthenticatedRequest, res) => {
      try {
        const activeCheckIn = getActiveCheckInForUser(db, req.user!.id);
        res.json({ activeCheckIn });
      } catch (err) {
        handleError(res, err);
      }
    },
  );

  router.post(
    "/rooms/:id/check-in",
    requireAuth,
    writeLimiter,
    (req: AuthenticatedRequest, res) => {
      try {
        const schema = z.object({
          durationMinutes: z.number().int().min(15).max(480).optional(),
          note: z.string().trim().max(200).optional(),
        });
        const data = schema.parse(req.body ?? {});

        const checkIn = checkInToRoom(db, {
          roomId: req.params.id,
          userId: req.user!.id,
          durationMinutes: data.durationMinutes,
          note: data.note,
        });
        const room = getRoomById(db, req.params.id);
        res.status(201).json({ checkIn, room });
      } catch (err) {
        handleError(res, err);
      }
    },
  );

  router.post(
    "/check-ins/:id/check-out",
    requireAuth,
    writeLimiter,
    (req: AuthenticatedRequest, res) => {
      try {
        const checkIn = checkOutFromRoom(db, {
          checkInId: req.params.id,
          actorUserId: req.user!.id,
          actorRole: req.user!.role,
        });
        const room = getRoomById(db, checkIn.roomId);
        res.json({ checkIn, room });
      } catch (err) {
        handleError(res, err);
      }
    },
  );

  router.post(
    "/rooms/:id/reports",
    writeLimiter,
    (req: AuthenticatedRequest, res) => {
      try {
        const schema = z.object({
          reportedStatus: REPORT_STATUS_ENUM,
          comment: z.string().trim().max(400).optional(),
        });
        const data = schema.parse(req.body);

        const rawIp =
          (req.headers["x-forwarded-for"] as string | undefined)
            ?.split(",")[0]
            ?.trim() ||
          req.ip ||
          "unknown";
        const rawUa = String(req.headers["user-agent"] || "");
        const fingerprint = hashFingerprint(`${rawIp}:${rawUa}`);

        const result = submitRoomReport(db, {
          roomId: req.params.id,
          userId: req.user?.id ?? null,
          fingerprint,
          reportedStatus: data.reportedStatus,
          comment: data.comment,
        });

        const room = getRoomById(db, req.params.id);
        res.status(201).json({ ...result, room });
      } catch (err) {
        handleError(res, err);
      }
    },
  );

  // ── Reservations ──────────────────────────────────────────────────────────

  router.get("/reservations", (req: AuthenticatedRequest, res) => {
    try {
      recalculateAllRooms(db);
      const roomId =
        typeof req.query.roomId === "string" ? req.query.roomId.trim() : "";
      const upcomingOnly = req.query.upcoming === "true";
      const mineOnly = req.query.mine === "true";
      const nowIso = new Date().toISOString();

      const conditions: string[] = [];
      const bindings: unknown[] = [];

      if (roomId) {
        conditions.push("r.room_id = ?");
        bindings.push(roomId);
      }
      if (upcomingOnly) {
        conditions.push("r.status = 'CONFIRMED' AND r.end_time > ?");
        bindings.push(nowIso);
      }
      if (mineOnly) {
        if (!req.user) {
          res
            .status(401)
            .json({ error: "Sign in required to view your reservations." });
          return;
        }
        conditions.push("r.user_id = ?");
        bindings.push(req.user.id);
      }

      const where =
        conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";

      const rows = db
        .prepare(
          `SELECT r.*, rm.name as room_name, b.name as building_name, u.name as user_name
           FROM reservations r
           JOIN rooms rm ON rm.id = r.room_id
           JOIN floors f ON f.id = rm.floor_id
           JOIN buildings b ON b.id = f.building_id
           JOIN users u ON u.id = r.user_id
           ${where}
           ORDER BY r.start_time ASC
           LIMIT 100`,
        )
        .all(...bindings) as Array<{
        id: string;
        room_id: string;
        room_name: string;
        building_name: string;
        user_id: string;
        user_name: string;
        title: string;
        purpose: string;
        start_time: string;
        end_time: string;
        status: "CONFIRMED" | "CANCELLED" | "COMPLETED";
        created_at: string;
      }>;

      const items: ReservationRecord[] = rows.map((r) => ({
        id: r.id,
        roomId: r.room_id,
        roomName: r.room_name,
        buildingName: r.building_name,
        userId: r.user_id,
        userName: r.user_name,
        title: r.title,
        purpose: r.purpose,
        startTime: r.start_time,
        endTime: r.end_time,
        status: r.status,
        createdAt: r.created_at,
      }));

      res.json({ items });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post(
    "/reservations",
    requireAuth,
    writeLimiter,
    (req: AuthenticatedRequest, res) => {
      try {
        const schema = z.object({
          roomId: z.string().min(1),
          title: z
            .string()
            .trim()
            .min(2, "Reservation title is required")
            .max(100),
          purpose: z.string().trim().max(300).optional(),
          startTime: z.string().min(1),
          endTime: z.string().min(1),
        });
        const data = schema.parse(req.body);

        const reservation = createReservation(db, {
          roomId: data.roomId,
          userId: req.user!.id,
          title: data.title,
          purpose: data.purpose,
          startTime: data.startTime,
          endTime: data.endTime,
        });

        const room = getRoomById(db, data.roomId);
        res.status(201).json({ reservation, room });
      } catch (err) {
        handleError(res, err);
      }
    },
  );

  router.patch(
    "/reservations/:id",
    requireAuth,
    writeLimiter,
    (req: AuthenticatedRequest, res) => {
      try {
        const schema = z.object({
          title: z.string().trim().min(2).max(100).optional(),
          purpose: z.string().trim().max(300).optional(),
          startTime: z.string().optional(),
          endTime: z.string().optional(),
          status: z.enum(["CONFIRMED", "CANCELLED"]).optional(),
        });
        const data = schema.parse(req.body);

        const existing = db
          .prepare(`SELECT * FROM reservations WHERE id = ?`)
          .get(req.params.id) as
          | {
              id: string;
              room_id: string;
              user_id: string;
              title: string;
              purpose: string;
              start_time: string;
              end_time: string;
              status: string;
            }
          | undefined;

        if (!existing) {
          res.status(404).json({ error: "Reservation not found." });
          return;
        }

        if (existing.user_id !== req.user!.id && req.user!.role !== "ADMIN") {
          res
            .status(403)
            .json({ error: "You can only modify your own reservations." });
          return;
        }

        const nextStart = data.startTime
          ? new Date(data.startTime).toISOString()
          : existing.start_time;
        const nextEnd = data.endTime
          ? new Date(data.endTime).toISOString()
          : existing.end_time;
        const nextStatus = data.status ?? existing.status;

        if (Date.parse(nextStart) >= Date.parse(nextEnd)) {
          res.status(400).json({ error: "End time must be after start time." });
          return;
        }

        if (nextStatus === "CONFIRMED") {
          const overlap = db
            .prepare(
              `SELECT id, title FROM reservations
               WHERE room_id = ? AND id != ? AND status = 'CONFIRMED' AND start_time < ? AND end_time > ?
               LIMIT 1`,
            )
            .get(existing.room_id, existing.id, nextEnd, nextStart) as
            | { id: string; title: string }
            | undefined;
          if (overlap) {
            res.status(409).json({
              error: `Updated time conflicts with "${overlap.title}".`,
            });
            return;
          }
        }

        const nowIso = new Date().toISOString();
        db.prepare(
          `UPDATE reservations SET title = ?, purpose = ?, start_time = ?, end_time = ?, status = ?, updated_at = ? WHERE id = ?`,
        ).run(
          data.title ?? existing.title,
          data.purpose ?? existing.purpose,
          nextStart,
          nextEnd,
          nextStatus,
          nowIso,
          existing.id,
        );

        syncRoomComputedStatus(db, existing.room_id, {
          reason:
            nextStatus === "CANCELLED"
              ? `Reservation "${existing.title}" cancelled`
              : `Reservation "${data.title ?? existing.title}" updated`,
          source: "RESERVATION",
          actorUserId: req.user!.id,
        });

        res.json({ ok: true });
      } catch (err) {
        handleError(res, err);
      }
    },
  );

  // ── Administrator Endpoints ───────────────────────────────────────────────

  router.get("/admin/overview", requireAdmin, (_req, res) => {
    try {
      const summary = getDashboardSummary(db);
      const settings = getSystemSettings(db);
      const userCount = (
        db.prepare(`SELECT COUNT(*) as cnt FROM users`).get() as { cnt: number }
      ).cnt;

      const recentReportsRows = db
        .prepare(
          `SELECT rr.*, r.name as room_name, b.name as building_name, u.name as user_name
           FROM room_reports rr
           JOIN rooms r ON r.id = rr.room_id
           JOIN floors f ON f.id = r.floor_id
           JOIN buildings b ON b.id = f.building_id
           LEFT JOIN users u ON u.id = rr.user_id
           ORDER BY CASE rr.verification_status WHEN 'PENDING' THEN 0 ELSE 1 END, rr.created_at DESC
           LIMIT 30`,
        )
        .all() as Array<{
        id: string;
        room_id: string;
        room_name: string;
        building_name: string;
        user_id: string | null;
        user_name: string | null;
        reported_status:
          | "AVAILABLE"
          | "OCCUPIED"
          | "UNAVAILABLE"
          | "INCORRECT_INFO";
        comment: string;
        verification_status: "PENDING" | "ACCEPTED" | "REJECTED" | "EXPIRED";
        reviewed_by: string | null;
        reviewed_at: string | null;
        created_at: string;
      }>;

      const recentReports: RoomReportRecord[] = recentReportsRows.map((r) => ({
        id: r.id,
        roomId: r.room_id,
        roomName: r.room_name,
        buildingName: r.building_name,
        userId: r.user_id,
        userName: r.user_name,
        reportedStatus: r.reported_status,
        comment: r.comment,
        verificationStatus: r.verification_status,
        reviewedBy: r.reviewed_by,
        reviewedAt: r.reviewed_at,
        createdAt: r.created_at,
      }));

      res.json({ summary, settings, userCount, recentReports });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.get("/admin/settings", requireAdmin, (_req, res) => {
    res.json({ settings: getSystemSettings(db) });
  });

  router.put("/admin/settings", requireAdmin, (req, res) => {
    try {
      const schema = z.object({
        defaultCheckinDurationMinutes: z.number().int().min(15).max(480),
        verificationExpirationMinutes: z.number().int().min(10).max(720),
        reportTrustThreshold: z.number().int().min(1).max(10),
        reportExpirationMinutes: z.number().int().min(10).max(240),
      });
      const data = schema.parse(req.body);
      const nowIso = new Date().toISOString();

      const upsert = db.prepare(
        `INSERT INTO system_settings (key, value, updated_at) VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
      );
      upsert.run(
        "default_checkin_duration_minutes",
        String(data.defaultCheckinDurationMinutes),
        nowIso,
      );
      upsert.run(
        "verification_expiration_minutes",
        String(data.verificationExpirationMinutes),
        nowIso,
      );
      upsert.run(
        "report_trust_threshold",
        String(data.reportTrustThreshold),
        nowIso,
      );
      upsert.run(
        "report_expiration_minutes",
        String(data.reportExpirationMinutes),
        nowIso,
      );

      recalculateAllRooms(db);
      res.json({ settings: getSystemSettings(db) });
    } catch (err) {
      handleError(res, err);
    }
  });

  // Buildings CRUD
  router.get("/admin/buildings", requireAdmin, (_req, res) => {
    try {
      const rows = db
        .prepare(
          `SELECT b.*,
             (SELECT COUNT(*) FROM floors f WHERE f.building_id = b.id) as floor_count,
             (SELECT COUNT(*) FROM rooms r JOIN floors f ON f.id = r.floor_id WHERE f.building_id = b.id) as room_count
           FROM buildings b ORDER BY b.name ASC`,
        )
        .all() as Array<{
        id: string;
        name: string;
        code: string;
        description: string;
        location_note: string;
        walking_minutes_from_center: number;
        is_active: number;
        floor_count: number;
        room_count: number;
      }>;
      res.json({
        items: rows.map((r) => ({
          id: r.id,
          name: r.name,
          code: r.code,
          description: r.description,
          locationNote: r.location_note,
          walkingMinutesFromCenter: r.walking_minutes_from_center,
          isActive: r.is_active === 1,
          floorCount: r.floor_count,
          roomCount: r.room_count,
        })),
      });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post("/admin/buildings", requireAdmin, (req, res) => {
    try {
      const schema = z.object({
        name: z.string().trim().min(2).max(100),
        code: z.string().trim().min(2).max(12),
        description: z.string().trim().max(400).optional(),
        locationNote: z.string().trim().max(120).optional(),
        walkingMinutesFromCenter: z.number().int().min(1).max(30).optional(),
      });
      const data = schema.parse(req.body);
      const id = crypto.randomUUID();
      const nowIso = new Date().toISOString();

      db.prepare(
        `INSERT INTO buildings (id, name, code, description, location_note, walking_minutes_from_center, is_active, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)`,
      ).run(
        id,
        data.name,
        data.code.toUpperCase(),
        data.description ?? "",
        data.locationNote ?? "",
        data.walkingMinutesFromCenter ?? 2,
        nowIso,
        nowIso,
      );

      res
        .status(201)
        .json({ id, name: data.name, code: data.code.toUpperCase() });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.patch("/admin/buildings/:id", requireAdmin, (req, res) => {
    try {
      const schema = z.object({
        name: z.string().trim().min(2).max(100).optional(),
        code: z.string().trim().min(2).max(12).optional(),
        description: z.string().trim().max(400).optional(),
        locationNote: z.string().trim().max(120).optional(),
        walkingMinutesFromCenter: z.number().int().min(1).max(30).optional(),
        isActive: z.boolean().optional(),
      });
      const data = schema.parse(req.body);

      const existing = db
        .prepare(`SELECT * FROM buildings WHERE id = ?`)
        .get(req.params.id) as
        | {
            id: string;
            name: string;
            code: string;
            description: string;
            location_note: string;
            walking_minutes_from_center: number;
            is_active: number;
          }
        | undefined;
      if (!existing) {
        res.status(404).json({ error: "Building not found." });
        return;
      }

      const nowIso = new Date().toISOString();
      db.prepare(
        `UPDATE buildings SET name = ?, code = ?, description = ?, location_note = ?, walking_minutes_from_center = ?, is_active = ?, updated_at = ? WHERE id = ?`,
      ).run(
        data.name ?? existing.name,
        data.code ? data.code.toUpperCase() : existing.code,
        data.description ?? existing.description,
        data.locationNote ?? existing.location_note,
        data.walkingMinutesFromCenter ?? existing.walking_minutes_from_center,
        data.isActive !== undefined
          ? data.isActive
            ? 1
            : 0
          : existing.is_active,
        nowIso,
        existing.id,
      );

      res.json({ ok: true });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.delete("/admin/buildings/:id", requireAdmin, (req, res) => {
    try {
      const result = db
        .prepare(`DELETE FROM buildings WHERE id = ?`)
        .run(req.params.id);
      if (result.changes === 0) {
        res.status(404).json({ error: "Building not found." });
        return;
      }
      res.json({ ok: true });
    } catch (err) {
      handleError(res, err);
    }
  });

  // Floors CRUD
  router.post("/admin/floors", requireAdmin, (req, res) => {
    try {
      const schema = z.object({
        buildingId: z.string().min(1),
        floorNumber: z.number().int().min(-3).max(50),
        label: z.string().trim().min(1).max(60),
      });
      const data = schema.parse(req.body);

      const building = db
        .prepare(`SELECT id FROM buildings WHERE id = ?`)
        .get(data.buildingId);
      if (!building) {
        res.status(404).json({ error: "Building not found." });
        return;
      }

      const id = crypto.randomUUID();
      const nowIso = new Date().toISOString();
      db.prepare(
        `INSERT INTO floors (id, building_id, floor_number, label, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      ).run(id, data.buildingId, data.floorNumber, data.label, nowIso, nowIso);

      res.status(201).json({ id });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.patch("/admin/floors/:id", requireAdmin, (req, res) => {
    try {
      const schema = z.object({
        floorNumber: z.number().int().min(-3).max(50).optional(),
        label: z.string().trim().min(1).max(60).optional(),
      });
      const data = schema.parse(req.body);
      const existing = db
        .prepare(`SELECT * FROM floors WHERE id = ?`)
        .get(req.params.id) as
        | { id: string; floor_number: number; label: string }
        | undefined;
      if (!existing) {
        res.status(404).json({ error: "Floor not found." });
        return;
      }
      db.prepare(
        `UPDATE floors SET floor_number = ?, label = ?, updated_at = ? WHERE id = ?`,
      ).run(
        data.floorNumber ?? existing.floor_number,
        data.label ?? existing.label,
        new Date().toISOString(),
        existing.id,
      );
      res.json({ ok: true });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.delete("/admin/floors/:id", requireAdmin, (req, res) => {
    try {
      const result = db
        .prepare(`DELETE FROM floors WHERE id = ?`)
        .run(req.params.id);
      if (result.changes === 0) {
        res.status(404).json({ error: "Floor not found." });
        return;
      }
      res.json({ ok: true });
    } catch (err) {
      handleError(res, err);
    }
  });

  // Rooms CRUD & Status Management
  router.get("/admin/rooms", requireAdmin, (req, res) => {
    try {
      const q = req.query;
      const result = listRooms(db, {
        search: typeof q.search === "string" ? q.search : undefined,
        buildingId: typeof q.buildingId === "string" ? q.buildingId : undefined,
        roomType:
          typeof q.roomType === "string" &&
          ["STUDY_ROOM", "CLASSROOM", "COMPUTER_LAB"].includes(q.roomType)
            ? (q.roomType as RoomType)
            : "",
        status:
          typeof q.status === "string" &&
          [
            "AVAILABLE",
            "OCCUPIED",
            "RESERVED",
            "UNAVAILABLE",
            "UNKNOWN",
          ].includes(q.status)
            ? (q.status as RoomStatus)
            : "",
        page: typeof q.page === "string" ? Number.parseInt(q.page, 10) || 1 : 1,
        pageSize:
          typeof q.pageSize === "string"
            ? Number.parseInt(q.pageSize, 10) || 20
            : 20,
        includeInactive: true,
      });
      res.json(result);
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post(
    "/admin/rooms",
    requireAdmin,
    (req: AuthenticatedRequest, res) => {
      try {
        const schema = z.object({
          floorId: z.string().min(1),
          name: z.string().trim().min(2).max(100),
          roomNumber: z.string().trim().min(1).max(30),
          roomType: ROOM_TYPE_ENUM,
          capacity: z.number().int().min(1).max(1000),
          description: z.string().trim().max(500).optional(),
          facilities: z
            .array(z.string().trim().min(1).max(50))
            .max(20)
            .optional(),
          initialStatus: z
            .enum(["AVAILABLE", "OCCUPIED", "UNAVAILABLE", "UNKNOWN"])
            .optional(),
        });
        const data = schema.parse(req.body);

        const floor = db
          .prepare(`SELECT id FROM floors WHERE id = ?`)
          .get(data.floorId);
        if (!floor) {
          res.status(404).json({ error: "Selected floor not found." });
          return;
        }

        const id = crypto.randomUUID();
        const nowIso = new Date().toISOString();
        const initialManual =
          data.initialStatus && data.initialStatus !== "UNKNOWN"
            ? data.initialStatus
            : null;
        const verifiedAt = initialManual ? nowIso : null;
        const verifiedSource = initialManual ? "ADMIN_UPDATE" : null;

        db.prepare(
          `INSERT INTO rooms (id, floor_id, name, room_number, room_type, capacity, description, facilities, manual_status, last_verified_at, last_verified_source, computed_status, is_active, is_demo, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'UNKNOWN', 1, 0, ?, ?)`,
        ).run(
          id,
          data.floorId,
          data.name,
          data.roomNumber,
          data.roomType,
          data.capacity,
          data.description ?? "",
          JSON.stringify(data.facilities ?? []),
          initialManual,
          verifiedAt,
          verifiedSource,
          nowIso,
          nowIso,
        );

        syncRoomComputedStatus(db, id, {
          reason: "Room created by administrator",
          source: "ADMIN_UPDATE",
          actorUserId: req.user!.id,
        });

        const room = getRoomById(db, id);
        res.status(201).json({ room });
      } catch (err) {
        handleError(res, err);
      }
    },
  );

  router.patch(
    "/admin/rooms/:id",
    requireAdmin,
    (req: AuthenticatedRequest, res) => {
      try {
        const schema = z.object({
          floorId: z.string().min(1).optional(),
          name: z.string().trim().min(2).max(100).optional(),
          roomNumber: z.string().trim().min(1).max(30).optional(),
          roomType: ROOM_TYPE_ENUM.optional(),
          capacity: z.number().int().min(1).max(1000).optional(),
          description: z.string().trim().max(500).optional(),
          facilities: z
            .array(z.string().trim().min(1).max(50))
            .max(20)
            .optional(),
          isActive: z.boolean().optional(),
        });
        const data = schema.parse(req.body);

        const existing = db
          .prepare(`SELECT * FROM rooms WHERE id = ?`)
          .get(req.params.id) as
          | {
              id: string;
              floor_id: string;
              name: string;
              room_number: string;
              room_type: RoomType;
              capacity: number;
              description: string;
              facilities: string;
              is_active: number;
            }
          | undefined;
        if (!existing) {
          res.status(404).json({ error: "Room not found." });
          return;
        }

        const nowIso = new Date().toISOString();
        db.prepare(
          `UPDATE rooms SET floor_id = ?, name = ?, room_number = ?, room_type = ?, capacity = ?, description = ?, facilities = ?, is_active = ?, updated_at = ? WHERE id = ?`,
        ).run(
          data.floorId ?? existing.floor_id,
          data.name ?? existing.name,
          data.roomNumber ?? existing.room_number,
          data.roomType ?? existing.room_type,
          data.capacity ?? existing.capacity,
          data.description ?? existing.description,
          data.facilities
            ? JSON.stringify(data.facilities)
            : existing.facilities,
          data.isActive !== undefined
            ? data.isActive
              ? 1
              : 0
            : existing.is_active,
          nowIso,
          existing.id,
        );

        syncRoomComputedStatus(db, existing.id, {
          reason: "Room details updated by administrator",
          source: "ADMIN_UPDATE",
          actorUserId: req.user!.id,
        });

        res.json({ room: getRoomById(db, existing.id) });
      } catch (err) {
        handleError(res, err);
      }
    },
  );

  router.delete("/admin/rooms/:id", requireAdmin, (req, res) => {
    try {
      const result = db
        .prepare(`DELETE FROM rooms WHERE id = ?`)
        .run(req.params.id);
      if (result.changes === 0) {
        res.status(404).json({ error: "Room not found." });
        return;
      }
      res.json({ ok: true });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post(
    "/admin/rooms/:id/status",
    requireAdmin,
    (req: AuthenticatedRequest, res) => {
      try {
        const schema = z.object({
          status: ROOM_STATUS_ENUM.exclude(["RESERVED"]),
          note: z.string().trim().max(240).optional(),
        });
        const data = schema.parse(req.body);
        const nowIso = new Date().toISOString();

        const existing = db
          .prepare(`SELECT id FROM rooms WHERE id = ?`)
          .get(req.params.id);
        if (!existing) {
          res.status(404).json({ error: "Room not found." });
          return;
        }

        const manual = data.status === "UNKNOWN" ? null : data.status;
        const verifiedAt = data.status === "UNKNOWN" ? null : nowIso;
        const verifiedSource =
          data.status === "UNKNOWN" ? null : "ADMIN_UPDATE";

        db.prepare(
          `UPDATE rooms
           SET manual_status = ?, manual_status_note = ?, last_verified_at = ?, last_verified_source = ?, updated_at = ?
           WHERE id = ?`,
        ).run(
          manual,
          data.note?.trim() || null,
          verifiedAt,
          verifiedSource,
          nowIso,
          req.params.id,
        );

        syncRoomComputedStatus(db, req.params.id, {
          reason:
            data.note?.trim() ||
            `Administrator set room status to ${data.status}`,
          source: "ADMIN_UPDATE",
          actorUserId: req.user!.id,
        });

        res.json({ room: getRoomById(db, req.params.id) });
      } catch (err) {
        handleError(res, err);
      }
    },
  );

  // Reports Moderation
  router.post(
    "/admin/reports/:id/review",
    requireAdmin,
    (req: AuthenticatedRequest, res) => {
      try {
        const schema = z.object({
          decision: z.enum(["ACCEPTED", "REJECTED"]),
          applyRoomStatus: z
            .enum(["AVAILABLE", "OCCUPIED", "UNAVAILABLE"])
            .optional(),
          note: z.string().trim().max(240).optional(),
        });
        const data = schema.parse(req.body);
        const nowIso = new Date().toISOString();

        const report = db
          .prepare(`SELECT * FROM room_reports WHERE id = ?`)
          .get(req.params.id) as
          | {
              id: string;
              room_id: string;
              reported_status: string;
            }
          | undefined;
        if (!report) {
          res.status(404).json({ error: "Report not found." });
          return;
        }

        db.prepare(
          `UPDATE room_reports SET verification_status = ?, reviewed_by = ?, reviewed_at = ? WHERE id = ?`,
        ).run(data.decision, req.user!.id, nowIso, report.id);

        if (data.decision === "ACCEPTED" && data.applyRoomStatus) {
          db.prepare(
            `UPDATE rooms
             SET manual_status = ?, manual_status_note = ?, last_verified_at = ?, last_verified_source = 'ADMIN_UPDATE', updated_at = ?
             WHERE id = ?`,
          ).run(
            data.applyRoomStatus,
            data.note?.trim() || "Updated following report review",
            nowIso,
            nowIso,
            report.room_id,
          );
          syncRoomComputedStatus(db, report.room_id, {
            reason: `Admin accepted report and set status to ${data.applyRoomStatus}`,
            source: "ADMIN_UPDATE",
            actorUserId: req.user!.id,
          });
        }

        res.json({ ok: true });
      } catch (err) {
        handleError(res, err);
      }
    },
  );

  // User Management
  router.get("/admin/users", requireAdmin, (_req, res) => {
    try {
      const rows = db
        .prepare(
          `SELECT id, name, email, role, student_id, is_active, created_at FROM users ORDER BY created_at DESC`,
        )
        .all() as Array<{
        id: string;
        name: string;
        email: string;
        role: UserRole;
        student_id: string | null;
        is_active: number;
        created_at: string;
      }>;
      res.json({ items: rows.map(mapUserRow) });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.patch(
    "/admin/users/:id",
    requireAdmin,
    (req: AuthenticatedRequest, res) => {
      try {
        const schema = z.object({
          role: z.enum(["STUDENT", "ADMIN"]).optional(),
          isActive: z.boolean().optional(),
        });
        const data = schema.parse(req.body);

        const target = db
          .prepare(`SELECT id, role, is_active FROM users WHERE id = ?`)
          .get(req.params.id) as
          | { id: string; role: UserRole; is_active: number }
          | undefined;
        if (!target) {
          res.status(404).json({ error: "User not found." });
          return;
        }

        const nextRole = data.role ?? target.role;
        const nextActive =
          data.isActive !== undefined
            ? data.isActive
              ? 1
              : 0
            : target.is_active;

        if (
          target.role === "ADMIN" &&
          (nextRole !== "ADMIN" || nextActive === 0)
        ) {
          const activeAdmins = (
            db
              .prepare(
                `SELECT COUNT(*) as cnt FROM users WHERE role = 'ADMIN' AND is_active = 1 AND id != ?`,
              )
              .get(target.id) as { cnt: number }
          ).cnt;
          if (activeAdmins === 0) {
            res.status(409).json({
              error: "At least one active administrator account must remain.",
            });
            return;
          }
        }

        db.prepare(
          `UPDATE users SET role = ?, is_active = ?, updated_at = ? WHERE id = ?`,
        ).run(nextRole, nextActive, new Date().toISOString(), target.id);

        res.json({ ok: true });
      } catch (err) {
        handleError(res, err);
      }
    },
  );

  // Downloadable Project ZIP Archive
  router.get("/export-zip", (_req: Request, res: Response) => {
    try {
      const rootDir = process.cwd();
      res.setHeader("Content-Type", "application/zip");
      res.setHeader(
        "Content-Disposition",
        'attachment; filename="ashesispace-source.zip"',
      );

      const archive = new ZipArchive({ zlib: { level: 9 } });
      archive.on("error", (err: Error) => {
        console.error("Archive error:", err);
        if (!res.headersSent) {
          res.status(500).json({ error: "Failed to generate ZIP archive." });
        }
      });

      archive.pipe(res);

      const entries = fs.readdirSync(rootDir, { withFileTypes: true });
      const excluded = new Set([
        "node_modules",
        "dist",
        ".git",
        "data",
        ".env",
        "ashesispace-source.zip",
      ]);

      for (const entry of entries) {
        if (excluded.has(entry.name) || entry.name.endsWith(".zip")) {
          continue;
        }
        const fullPath = path.resolve(rootDir, entry.name);
        if (!fullPath.startsWith(rootDir + path.sep)) continue;

        if (entry.isDirectory()) {
          archive.directory(fullPath, entry.name);
        } else if (entry.isFile()) {
          archive.file(fullPath, { name: entry.name });
        }
      }

      void archive.finalize();
    } catch (err) {
      handleError(res, err);
    }
  });

  return router;
}
