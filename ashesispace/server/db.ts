import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";

export type AppDatabase = Database.Database;

let singletonDb: AppDatabase | null = null;

export function createDatabase(dbPath?: string): AppDatabase {
  const targetPath =
    dbPath ||
    process.env.DATABASE_PATH ||
    path.resolve(process.cwd(), "data", "ashesispace.db");

  if (targetPath !== ":memory:") {
    const dir = path.dirname(targetPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }

  const db = new Database(targetPath);
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  db.pragma("busy_timeout = 5000");

  runMigrations(db);
  return db;
}

export function getDb(): AppDatabase {
  if (!singletonDb) {
    singletonDb = createDatabase();
  }
  return singletonDb;
}

export function runMigrations(db: AppDatabase): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('STUDENT', 'ADMIN')) DEFAULT 'STUDENT',
      student_id TEXT,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS system_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS buildings (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL UNIQUE,
      code TEXT NOT NULL UNIQUE,
      description TEXT NOT NULL DEFAULT '',
      location_note TEXT NOT NULL DEFAULT '',
      walking_minutes_from_center INTEGER NOT NULL DEFAULT 2,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS floors (
      id TEXT PRIMARY KEY,
      building_id TEXT NOT NULL REFERENCES buildings(id) ON DELETE CASCADE,
      floor_number INTEGER NOT NULL,
      label TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(building_id, floor_number)
    );

    CREATE TABLE IF NOT EXISTS rooms (
      id TEXT PRIMARY KEY,
      floor_id TEXT NOT NULL REFERENCES floors(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      room_number TEXT NOT NULL,
      room_type TEXT NOT NULL CHECK(room_type IN ('STUDY_ROOM', 'CLASSROOM', 'COMPUTER_LAB')),
      capacity INTEGER NOT NULL CHECK(capacity > 0),
      description TEXT NOT NULL DEFAULT '',
      facilities TEXT NOT NULL DEFAULT '[]',
      manual_status TEXT CHECK(manual_status IN ('AVAILABLE', 'OCCUPIED', 'UNAVAILABLE', 'UNKNOWN') OR manual_status IS NULL),
      manual_status_note TEXT,
      last_verified_at TEXT,
      last_verified_source TEXT,
      computed_status TEXT NOT NULL CHECK(computed_status IN ('AVAILABLE', 'OCCUPIED', 'RESERVED', 'UNAVAILABLE', 'UNKNOWN')) DEFAULT 'UNKNOWN',
      is_active INTEGER NOT NULL DEFAULT 1,
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(floor_id, room_number)
    );

    CREATE TABLE IF NOT EXISTS check_ins (
      id TEXT PRIMARY KEY,
      room_id TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      checked_in_at TEXT NOT NULL,
      expected_checkout_at TEXT NOT NULL,
      actual_checkout_at TEXT,
      status TEXT NOT NULL CHECK(status IN ('ACTIVE', 'COMPLETED', 'EXPIRED')) DEFAULT 'ACTIVE',
      note TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS reservations (
      id TEXT PRIMARY KEY,
      room_id TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      purpose TEXT NOT NULL DEFAULT '',
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('CONFIRMED', 'CANCELLED', 'COMPLETED')) DEFAULT 'CONFIRMED',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS room_reports (
      id TEXT PRIMARY KEY,
      room_id TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
      user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      reporter_fingerprint TEXT,
      reported_status TEXT NOT NULL CHECK(reported_status IN ('AVAILABLE', 'OCCUPIED', 'UNAVAILABLE', 'INCORRECT_INFO')),
      comment TEXT NOT NULL DEFAULT '',
      verification_status TEXT NOT NULL CHECK(verification_status IN ('PENDING', 'ACCEPTED', 'REJECTED', 'EXPIRED')) DEFAULT 'PENDING',
      reviewed_by TEXT REFERENCES users(id) ON DELETE SET NULL,
      reviewed_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS room_status_history (
      id TEXT PRIMARY KEY,
      room_id TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
      previous_status TEXT,
      new_status TEXT NOT NULL,
      reason TEXT NOT NULL,
      source TEXT NOT NULL,
      actor_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_floors_building ON floors(building_id);
    CREATE INDEX IF NOT EXISTS idx_rooms_floor ON rooms(floor_id);
    CREATE INDEX IF NOT EXISTS idx_rooms_status ON rooms(computed_status);
    CREATE INDEX IF NOT EXISTS idx_rooms_type ON rooms(room_type);
    CREATE INDEX IF NOT EXISTS idx_checkins_room_status ON check_ins(room_id, status);
    CREATE INDEX IF NOT EXISTS idx_checkins_user_status ON check_ins(user_id, status);
    CREATE INDEX IF NOT EXISTS idx_reservations_room_time ON reservations(room_id, status, start_time, end_time);
    CREATE INDEX IF NOT EXISTS idx_reports_room_status ON room_reports(room_id, verification_status, created_at);
    CREATE INDEX IF NOT EXISTS idx_history_room_created ON room_status_history(room_id, created_at DESC);
  `);

  const now = new Date().toISOString();
  const defaults: Array<[string, string]> = [
    ["default_checkin_duration_minutes", "120"],
    ["verification_expiration_minutes", "90"],
    ["report_trust_threshold", "2"],
    ["report_expiration_minutes", "45"],
  ];

  const insertSetting = db.prepare(
    `INSERT OR IGNORE INTO system_settings (key, value, updated_at) VALUES (?, ?, ?)`,
  );
  for (const [key, value] of defaults) {
    insertSetting.run(key, value, now);
  }
}
