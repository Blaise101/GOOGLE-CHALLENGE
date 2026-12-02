import crypto from 'node:crypto';
import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createDatabase, type AppDatabase } from '../server/db.ts';
import { hashPassword, signToken } from '../server/auth.ts';
import {
  evaluateRoomAvailability,
  recalculateAllRooms,
} from '../server/availability.ts';
import { createApiRouter } from '../server/routes.ts';
import {
  checkInToRoom,
  checkOutFromRoom,
  createReservation,
  ServiceError,
} from '../server/services.ts';

function setupTestFixture(): {
  db: AppDatabase;
  app: express.Express;
  adminId: string;
  student1Id: string;
  student2Id: string;
  adminToken: string;
  student1Token: string;
  student2Token: string;
  buildingId: string;
  floorId: string;
  roomSmallId: string;
  roomUnknownId: string;
} {
  process.env.NODE_ENV = 'test';
  const db = createDatabase(':memory:');
  const nowIso = new Date().toISOString();

  const adminId = 'u-admin';
  const student1Id = 'u-student-1';
  const student2Id = 'u-student-2';

  const insertUser = db.prepare(
    `INSERT INTO users (id, name, email, password_hash, role, student_id, is_active, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)`,
  );
  insertUser.run(
    adminId,
    'Admin User',
    'admin@test.edu',
    hashPassword('AdminPass123!'),
    'ADMIN',
    null,
    nowIso,
    nowIso,
  );
  insertUser.run(
    student1Id,
    'Student One',
    's1@test.edu',
    hashPassword('StudentPass123!'),
    'STUDENT',
    'S-001',
    nowIso,
    nowIso,
  );
  insertUser.run(
    student2Id,
    'Student Two',
    's2@test.edu',
    hashPassword('StudentPass123!'),
    'STUDENT',
    'S-002',
    nowIso,
    nowIso,
  );

  const buildingId = 'b-main';
  const floorId = 'f-1';
  const roomSmallId = 'r-small';
  const roomUnknownId = 'r-unknown';

  db.prepare(
    `INSERT INTO buildings (id, name, code, description, location_note, walking_minutes_from_center, is_active, created_at, updated_at)
     VALUES (?, 'Main Hall', 'MH', 'Central building', 'Quad', 1, 1, ?, ?)`,
  ).run(buildingId, nowIso, nowIso);

  db.prepare(
    `INSERT INTO floors (id, building_id, floor_number, label, created_at, updated_at)
     VALUES (?, ?, 1, '1st Floor', ?, ?)`,
  ).run(floorId, buildingId, nowIso, nowIso);

  // Small 1-seat available room
  db.prepare(
    `INSERT INTO rooms (id, floor_id, name, room_number, room_type, capacity, description, facilities, manual_status, last_verified_at, last_verified_source, computed_status, is_active, is_demo, created_at, updated_at)
     VALUES (?, ?, 'MH Pod 101', '101', 'STUDY_ROOM', 1, 'Single study pod', '["Whiteboard"]', 'AVAILABLE', ?, 'ADMIN_UPDATE', 'AVAILABLE', 1, 0, ?, ?)`,
  ).run(roomSmallId, floorId, nowIso, nowIso, nowIso);

  // Never-verified room (must remain UNKNOWN)
  db.prepare(
    `INSERT INTO rooms (id, floor_id, name, room_number, room_type, capacity, description, facilities, manual_status, last_verified_at, last_verified_source, computed_status, is_active, is_demo, created_at, updated_at)
     VALUES (?, ?, 'MH Room 102', '102', 'CLASSROOM', 20, 'Unverified classroom', '["Projector"]', NULL, NULL, NULL, 'UNKNOWN', 1, 0, ?, ?)`,
  ).run(roomUnknownId, floorId, nowIso, nowIso);

  const app = express();
  app.use(express.json());
  app.use('/api', createApiRouter(db));

  return {
    db,
    app,
    adminId,
    student1Id,
    student2Id,
    adminToken: signToken(adminId, 'ADMIN'),
    student1Token: signToken(student1Id, 'STUDENT'),
    student2Token: signToken(student2Id, 'STUDENT'),
    buildingId,
    floorId,
    roomSmallId,
    roomUnknownId,
  };
}

describe('CampusSpace Core Availability & Security Suite', () => {
  let fx: ReturnType<typeof setupTestFixture>;

  beforeEach(() => {
    fx = setupTestFixture();
  });

  it('never marks an unverified room as AVAILABLE just because check-ins are zero', () => {
    recalculateAllRooms(fx.db);
    const evalRes = evaluateRoomAvailability(fx.db, fx.roomUnknownId);
    expect(evalRes?.status).toBe('UNKNOWN');
    expect(evalRes?.isStale).toBe(true);
  });

  it('automatically transitions AVAILABLE rooms to UNKNOWN when verification expires', () => {
    const futureTime = new Date(Date.now() + 120 * 60_000); // > 90m default expiration
    recalculateAllRooms(fx.db, futureTime);
    const evalRes = evaluateRoomAvailability(
      fx.db,
      fx.roomSmallId,
      futureTime,
    );
    expect(evalRes?.status).toBe('UNKNOWN');
    expect(evalRes?.reliability).toBe('STALE');
  });

  it('allows student check-in, prevents duplicate active check-in, and enforces capacity', () => {
    const checkIn = checkInToRoom(fx.db, {
      roomId: fx.roomSmallId,
      userId: fx.student1Id,
    });
    expect(checkIn.status).toBe('ACTIVE');

    const evalAfter = evaluateRoomAvailability(fx.db, fx.roomSmallId);
    expect(evalAfter?.status).toBe('OCCUPIED');
    expect(evalAfter?.activeCheckInCount).toBe(1);

    // Duplicate check-in by same student in another room must fail with 409
    expect(() =>
      checkInToRoom(fx.db, {
        roomId: fx.roomUnknownId,
        userId: fx.student1Id,
      }),
    ).toThrowError(ServiceError);

    // Second student attempting to check into full 1-seat room must fail
    expect(() =>
      checkInToRoom(fx.db, {
        roomId: fx.roomSmallId,
        userId: fx.student2Id,
      }),
    ).toThrowError(/full capacity/i);
  });

  it('prevents checking out another student check-in and marks room AVAILABLE on owner checkout', () => {
    const checkIn = checkInToRoom(fx.db, {
      roomId: fx.roomSmallId,
      userId: fx.student1Id,
    });

    expect(() =>
      checkOutFromRoom(fx.db, {
        checkInId: checkIn.id,
        actorUserId: fx.student2Id,
        actorRole: 'STUDENT',
      }),
    ).toThrowError(/only check out from your own/i);

    const completed = checkOutFromRoom(fx.db, {
      checkInId: checkIn.id,
      actorUserId: fx.student1Id,
      actorRole: 'STUDENT',
    });
    expect(completed.status).toBe('COMPLETED');

    const evalAfter = evaluateRoomAvailability(fx.db, fx.roomSmallId);
    expect(evalAfter?.status).toBe('AVAILABLE');
    expect(evalAfter?.activeCheckInCount).toBe(0);
  });

  it('detects reservation overlaps, marks active reservation RESERVED, and blocks regular check-in', () => {
    const now = new Date();
    const start = new Date(now.getTime() - 10 * 60_000).toISOString();
    const end = new Date(now.getTime() + 50 * 60_000).toISOString();

    createReservation(fx.db, {
      roomId: fx.roomSmallId,
      userId: fx.student1Id,
      title: 'Team Critique',
      startTime: start,
      endTime: end,
      now,
    });

    const evalRes = evaluateRoomAvailability(fx.db, fx.roomSmallId, now);
    expect(evalRes?.status).toBe('RESERVED');

    // Overlapping reservation must throw 409 conflict
    expect(() =>
      createReservation(fx.db, {
        roomId: fx.roomSmallId,
        userId: fx.student2Id,
        title: 'Conflicting Meeting',
        startTime: new Date(now.getTime() + 10 * 60_000).toISOString(),
        endTime: new Date(now.getTime() + 70 * 60_000).toISOString(),
        now,
      }),
    ).toThrowError(/conflicts with/i);

    // Check-in blocked while reserved
    expect(() =>
      checkInToRoom(fx.db, {
        roomId: fx.roomSmallId,
        userId: fx.student2Id,
        now,
      }),
    ).toThrowError(/active reservation/i);
  });

  it('prevents a single anonymous report from overriding confirmed status, while allowing corroborated reports', async () => {
    // roomSmallId is confirmed AVAILABLE by Admin. 1 anonymous OCCUPIED report must NOT override it!
    const r1 = await request(fx.app)
      .post(`/api/rooms/${fx.roomSmallId}/reports`)
      .set('x-forwarded-for', '10.0.0.1')
      .send({ reportedStatus: 'OCCUPIED', comment: 'Looks busy' });

    expect(r1.status).toBe(201);
    expect(r1.body.consensusApplied).toBe(false);
    expect(r1.body.room.computedStatus).toBe('AVAILABLE');

    // Second distinct reporter corroborating OCCUPIED reaches trust threshold (2)
    const r2 = await request(fx.app)
      .post(`/api/rooms/${fx.roomSmallId}/reports`)
      .set('x-forwarded-for', '10.0.0.2')
      .send({ reportedStatus: 'OCCUPIED', comment: 'Confirmed full' });

    expect(r2.status).toBe(201);
    expect(r2.body.consensusApplied).toBe(true);
    expect(r2.body.room.computedStatus).toBe('OCCUPIED');
  });

  it('enforces authorization and allows admins to manage rooms and settings', async () => {
    // Student blocked from admin routes
    const denied = await request(fx.app)
      .post('/api/admin/rooms')
      .set('Authorization', `Bearer ${fx.student1Token}`)
      .send({
        floorId: fx.floorId,
        name: 'Unauthorized Room',
        roomNumber: '999',
        roomType: 'STUDY_ROOM',
        capacity: 4,
      });
    expect(denied.status).toBe(403);

    // Admin creates a new room
    const created = await request(fx.app)
      .post('/api/admin/rooms')
      .set('Authorization', `Bearer ${fx.adminToken}`)
      .send({
        floorId: fx.floorId,
        name: 'MH Computer Lab 105',
        roomNumber: '105',
        roomType: 'COMPUTER_LAB',
        capacity: 24,
        facilities: ['Desktop Computers', 'Projector'],
        initialStatus: 'AVAILABLE',
      });
    expect(created.status).toBe(201);
    expect(created.body.room.computedStatus).toBe('AVAILABLE');

    // Admin updates room status to UNAVAILABLE
    const override = await request(fx.app)
      .post(`/api/admin/rooms/${created.body.room.id}/status`)
      .set('Authorization', `Bearer ${fx.adminToken}`)
      .send({ status: 'UNAVAILABLE', note: 'Projector maintenance' });
    expect(override.status).toBe(200);
    expect(override.body.room.computedStatus).toBe('UNAVAILABLE');

    // Check-in to UNAVAILABLE room must be rejected
    const blockedCheckIn = await request(fx.app)
      .post(`/api/rooms/${created.body.room.id}/check-in`)
      .set('Authorization', `Bearer ${fx.student1Token}`)
      .send({});
    expect(blockedCheckIn.status).toBe(409);

    // Prevent claim-admin once an admin already exists
    const claimBlocked = await request(fx.app)
      .post('/api/auth/claim-admin')
      .send({
        name: 'Attacker',
        email: `evil-${crypto.randomUUID()}@test.edu`,
        password: 'Password123!',
      });
    expect(claimBlocked.status).toBe(403);
  });

  it('automatically expires stale check-ins and supports student registration & ZIP export', async () => {
    const start = new Date();
    checkInToRoom(fx.db, {
      roomId: fx.roomSmallId,
      userId: fx.student1Id,
      durationMinutes: 60,
      now: start,
    });

    // Advance 70 minutes past expected checkout -> check-in expires and room becomes UNKNOWN (never auto-AVAILABLE)
    const later = new Date(start.getTime() + 100 * 60_000);
    recalculateAllRooms(fx.db, later);
    const expiredEval = evaluateRoomAvailability(fx.db, fx.roomSmallId, later);
    expect(expiredEval?.activeCheckInCount).toBe(0);
    expect(expiredEval?.status).toBe('UNKNOWN');

    // Register & login flow
    const reg = await request(fx.app).post('/api/auth/register').send({
      name: 'New Student',
      email: 'new.student@test.edu',
      password: 'Password123!',
      studentId: 'AS-2027-0011',
    });
    expect(reg.status).toBe(201);
    expect(reg.body.user.role).toBe('STUDENT');
    expect(reg.body.token).toBeTruthy();

    const login = await request(fx.app).post('/api/auth/login').send({
      email: 'new.student@test.edu',
      password: 'Password123!',
    });
    expect(login.status).toBe(200);
    expect(login.body.user.email).toBe('new.student@test.edu');

    // ZIP archive endpoint streams valid zip bytes
    const zipRes = await request(fx.app).get('/api/export-zip');
    expect(zipRes.status).toBe(200);
    expect(zipRes.headers['content-type']).toContain('application/zip');
  });
});
