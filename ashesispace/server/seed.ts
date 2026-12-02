import crypto from "node:crypto";
import { getDb, type AppDatabase } from "./db.ts";
import { hashPassword } from "./auth.ts";
import { recalculateAllRooms } from "./availability.ts";

export function seedDemoData(db: AppDatabase, now: Date = new Date()): boolean {
  const existingBuildings = (
    db.prepare(`SELECT COUNT(*) as cnt FROM buildings`).get() as { cnt: number }
  ).cnt;

  if (existingBuildings > 0) {
    recalculateAllRooms(db, now);
    return false;
  }

  const nowIso = now.toISOString();
  const minsAgo = (m: number) =>
    new Date(now.getTime() - m * 60_000).toISOString();
  const minsFromNow = (m: number) =>
    new Date(now.getTime() + m * 60_000).toISOString();

  const tx = db.transaction(() => {
    // Optional development demo users when configured via environment variables
    const demoAdminPassword = process.env.DEMO_ADMIN_PASSWORD?.trim();
    const demoStudentPassword = process.env.DEMO_STUDENT_PASSWORD?.trim();

    if (demoAdminPassword) {
      db.prepare(
        `INSERT OR IGNORE INTO users (id, name, email, password_hash, role, student_id, is_active, created_at, updated_at)
         VALUES (?, ?, ?, ?, 'ADMIN', NULL, 1, ?, ?)`,
      ).run(
        "user-demo-admin",
        "Campus Facilities Admin",
        "admin@ashesispace.edu",
        hashPassword(demoAdminPassword),
        nowIso,
        nowIso,
      );
    }

    // Sample non-loginable or env-configured demo student records for realistic check-ins/reservations
    const studentHash = demoStudentPassword
      ? hashPassword(demoStudentPassword)
      : hashPassword(crypto.randomBytes(24).toString("hex"));

    const sampleUsers = [
      {
        id: "user-demo-student-1",
        name: "Kwame Mensah",
        email: "kwame.mensah@ex.edu",
        studentId: "AS-2026-1042",
      },
      {
        id: "user-demo-student-2",
        name: "Ama Boateng",
        email: "ama.boateng@ex.edu",
        studentId: "AS-2026-1189",
      },
      {
        id: "user-demo-student-3",
        name: "Kofi Owusu",
        email: "kofi.owusu@ex.edu",
        studentId: "AS-2027-0314",
      },
    ];

    for (const u of sampleUsers) {
      db.prepare(
        `INSERT OR IGNORE INTO users (id, name, email, password_hash, role, student_id, is_active, created_at, updated_at)
         VALUES (?, ?, ?, ?, 'STUDENT', ?, 1, ?, ?)`,
      ).run(u.id, u.name, u.email, studentHash, u.studentId, nowIso, nowIso);
    }

    // Buildings (Demo Campus modeled after Ashesi-style academic courtyard layout)
    const buildings = [
      {
        id: "bld-nmh",
        name: "Norton-Motulsky Hall",
        code: "NMH",
        description:
          "Primary lecture classrooms, quiet seminar pods, and computer science labs overlooking the central courtyard.",
        locationNote: "Central Academic Quad",
        walk: 1,
      },
      {
        id: "bld-acc",
        name: "Archer Cornfield Courtyard",
        code: "ACC",
        description:
          "Collaborative group study rooms, business seminar spaces, and open reading tables.",
        locationNote: "East Academic Terrace",
        walk: 2,
      },
      {
        id: "bld-efw",
        name: "Engineering & Fabrication Wing",
        code: "EFW",
        description:
          "Specialized computing laboratories, CAD workstations, and senior project rooms.",
        locationNote: "North Engineering Ridge",
        walk: 4,
      },
      {
        id: "bld-wlc",
        name: "Warren Library & Commons",
        code: "WLC",
        description:
          "Silent individual study rooms, reservable team booths, and digital media workstations.",
        locationNote: "South Quiet Commons",
        walk: 2,
      },
    ];

    const insertBuilding = db.prepare(
      `INSERT INTO buildings (id, name, code, description, location_note, walking_minutes_from_center, is_active, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)`,
    );
    for (const b of buildings) {
      insertBuilding.run(
        b.id,
        b.name,
        b.code,
        b.description,
        b.locationNote,
        b.walk,
        nowIso,
        nowIso,
      );
    }

    const floors = [
      { id: "fl-nmh-0", buildingId: "bld-nmh", num: 0, label: "Ground Floor" },
      { id: "fl-nmh-1", buildingId: "bld-nmh", num: 1, label: "1st Floor" },
      { id: "fl-acc-0", buildingId: "bld-acc", num: 0, label: "Ground Floor" },
      { id: "fl-acc-1", buildingId: "bld-acc", num: 1, label: "1st Floor" },
      { id: "fl-efw-0", buildingId: "bld-efw", num: 0, label: "Ground Floor" },
      { id: "fl-efw-1", buildingId: "bld-efw", num: 1, label: "1st Floor" },
      { id: "fl-wlc-1", buildingId: "bld-wlc", num: 1, label: "1st Floor" },
      { id: "fl-wlc-2", buildingId: "bld-wlc", num: 2, label: "2nd Floor" },
    ];

    const insertFloor = db.prepare(
      `INSERT INTO floors (id, building_id, floor_number, label, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    );
    for (const f of floors) {
      insertFloor.run(f.id, f.buildingId, f.num, f.label, nowIso, nowIso);
    }

    const rooms = [
      // AVAILABLE rooms (recently verified)
      {
        id: "rm-nmh-104",
        floorId: "fl-nmh-1",
        name: "NMH 104 Study Pod",
        num: "104",
        type: "STUDY_ROOM",
        cap: 8,
        desc: "Bright glass-walled group study room with full-wall whiteboard and quiet acoustics.",
        fac: [
          "Whiteboard",
          "Power Outlets",
          "High-Speed Wi-Fi",
          "Air Conditioning",
        ],
        manual: "AVAILABLE",
        note: null,
        verifiedAt: minsAgo(12),
        source: "CHECK_OUT",
      },
      {
        id: "rm-wlc-201",
        floorId: "fl-wlc-2",
        name: "Commons Silent Study 201",
        num: "201",
        type: "STUDY_ROOM",
        cap: 12,
        desc: "Strict quiet-zone reading room with desk lamps and power strips at every seat.",
        fac: [
          "Quiet Zone",
          "Power Outlets",
          "High-Speed Wi-Fi",
          "Air Conditioning",
          "Accessible",
        ],
        manual: "AVAILABLE",
        note: null,
        verifiedAt: minsAgo(8),
        source: "ADMIN_UPDATE",
      },
      {
        id: "rm-acc-003",
        floorId: "fl-acc-0",
        name: "Courtyard Seminar 003",
        num: "003",
        type: "CLASSROOM",
        cap: 32,
        desc: "Open-plan seminar classroom with dual whiteboards and ceiling-mounted laser projector.",
        fac: [
          "Projector",
          "Whiteboard",
          "Power Outlets",
          "High-Speed Wi-Fi",
          "Accessible",
        ],
        manual: "AVAILABLE",
        note: null,
        verifiedAt: minsAgo(22),
        source: "ADMIN_UPDATE",
      },
      {
        id: "rm-efw-102",
        floorId: "fl-efw-1",
        name: "Robotics & Systems Lab 102",
        num: "102",
        type: "COMPUTER_LAB",
        cap: 24,
        desc: "Equipped with Linux/Windows dual-boot workstations, oscilloscopes, and wide displays.",
        fac: [
          "Desktop Computers",
          "Dual Monitors",
          "Power Outlets",
          "High-Speed Wi-Fi",
          "Air Conditioning",
        ],
        manual: "AVAILABLE",
        note: null,
        verifiedAt: minsAgo(16),
        source: "STUDENT_REPORTS",
      },
      {
        id: "rm-wlc-105",
        floorId: "fl-wlc-1",
        name: "Focus Booth 105",
        num: "105",
        type: "STUDY_ROOM",
        cap: 4,
        desc: "Compact 4-person exam prep booth near the library reference desk.",
        fac: ["Whiteboard", "Power Outlets", "High-Speed Wi-Fi", "Quiet Zone"],
        manual: "AVAILABLE",
        note: null,
        verifiedAt: minsAgo(5),
        source: "CHECK_OUT",
      },
      {
        id: "rm-nmh-002",
        floorId: "fl-nmh-0",
        name: "NMH Lecture Hall 002",
        num: "002",
        type: "CLASSROOM",
        cap: 54,
        desc: "Tiered lecture classroom open for independent study between scheduled lectures.",
        fac: [
          "Projector",
          "Whiteboard",
          "Power Outlets",
          "Air Conditioning",
          "Accessible",
        ],
        manual: "AVAILABLE",
        note: null,
        verifiedAt: minsAgo(31),
        source: "ADMIN_UPDATE",
      },

      // OCCUPIED rooms (backed by active check-ins or recent verification)
      {
        id: "rm-nmh-101",
        floorId: "fl-nmh-1",
        name: "CS Computing Lab 101",
        num: "101",
        type: "COMPUTER_LAB",
        cap: 28,
        desc: "Primary computer science lab with 28 workstations and projector screen.",
        fac: [
          "Desktop Computers",
          "Projector",
          "Whiteboard",
          "Power Outlets",
          "High-Speed Wi-Fi",
          "Air Conditioning",
        ],
        manual: "OCCUPIED",
        note: null,
        verifiedAt: minsAgo(14),
        source: "CHECK_IN",
      },
      {
        id: "rm-acc-108",
        floorId: "fl-acc-1",
        name: "ACC Team Room 108",
        num: "108",
        type: "STUDY_ROOM",
        cap: 6,
        desc: "Collaborative group table with wall-mounted display for exam review.",
        fac: ["Whiteboard", "Projector", "Power Outlets", "High-Speed Wi-Fi"],
        manual: "OCCUPIED",
        note: null,
        verifiedAt: minsAgo(19),
        source: "CHECK_IN",
      },
      {
        id: "rm-wlc-204",
        floorId: "fl-wlc-2",
        name: "Commons Study Alcove 204",
        num: "204",
        type: "STUDY_ROOM",
        cap: 2,
        desc: "Two-seat quiet study pod currently at capacity.",
        fac: ["Quiet Zone", "Power Outlets", "High-Speed Wi-Fi"],
        manual: "OCCUPIED",
        note: null,
        verifiedAt: minsAgo(10),
        source: "CHECK_IN",
      },

      // RESERVED rooms (backed by active CONFIRMED reservations)
      {
        id: "rm-acc-102",
        floorId: "fl-acc-1",
        name: "Case Study Room 102",
        num: "102",
        type: "CLASSROOM",
        cap: 26,
        desc: "Horseshoe-layout discussion room used for group seminars and review sessions.",
        fac: ["Projector", "Whiteboard", "Power Outlets", "Air Conditioning"],
        manual: "AVAILABLE",
        note: null,
        verifiedAt: minsAgo(20),
        source: "RESERVATION",
      },
      {
        id: "rm-efw-004",
        floorId: "fl-efw-0",
        name: "CAD & Simulation Lab 004",
        num: "004",
        type: "COMPUTER_LAB",
        cap: 20,
        desc: "High-memory engineering workstations with SolidWorks and MATLAB licenses.",
        fac: [
          "Desktop Computers",
          "Dual Monitors",
          "Projector",
          "Air Conditioning",
        ],
        manual: "AVAILABLE",
        note: null,
        verifiedAt: minsAgo(15),
        source: "RESERVATION",
      },

      // UNAVAILABLE room (maintenance)
      {
        id: "rm-efw-105",
        floorId: "fl-efw-1",
        name: "Electronics Bench Lab 105",
        num: "105",
        type: "COMPUTER_LAB",
        cap: 18,
        desc: "Hardware debugging lab with soldering stations and power supplies.",
        fac: ["Desktop Computers", "Power Outlets", "Air Conditioning"],
        manual: "UNAVAILABLE",
        note: "HVAC & electrical inspection until 5:00 PM",
        verifiedAt: minsAgo(25),
        source: "ADMIN_UPDATE",
      },

      // UNKNOWN rooms (stale verification > 90 min ago OR never verified!)
      {
        id: "rm-nmh-106",
        floorId: "fl-nmh-1",
        name: "NMH Seminar 106",
        num: "106",
        type: "CLASSROOM",
        cap: 36,
        desc: "Medium classroom on the 1st floor overlooking the amphitheater.",
        fac: ["Projector", "Whiteboard", "High-Speed Wi-Fi", "Power Outlets"],
        manual: "AVAILABLE",
        note: null,
        verifiedAt: minsAgo(165), // Expired > 90m -> automatically becomes UNKNOWN
        source: "ADMIN_UPDATE",
      },
      {
        id: "rm-acc-009",
        floorId: "fl-acc-0",
        name: "ACC Quiet Pod 009",
        num: "009",
        type: "STUDY_ROOM",
        cap: 6,
        desc: "Shaded courtyard study pod with acoustic panels.",
        fac: ["Whiteboard", "Power Outlets", "High-Speed Wi-Fi"],
        manual: null,
        note: null,
        verifiedAt: null, // Never verified -> UNKNOWN
        source: null,
      },
      {
        id: "rm-wlc-110",
        floorId: "fl-wlc-1",
        name: "Digital Media Lab 110",
        num: "110",
        type: "COMPUTER_LAB",
        cap: 16,
        desc: "Workstations configured for data visualization, statistics, and media editing.",
        fac: [
          "Desktop Computers",
          "Dual Monitors",
          "Quiet Zone",
          "High-Speed Wi-Fi",
        ],
        manual: "OCCUPIED",
        note: null,
        verifiedAt: minsAgo(210), // Stale > 90m -> UNKNOWN
        source: "STUDENT_REPORTS",
      },
      {
        id: "rm-efw-001",
        floorId: "fl-efw-0",
        name: "EFW Design Studio 001",
        num: "001",
        type: "CLASSROOM",
        cap: 40,
        desc: "Flexible studio tables for team prototyping and capstone prep.",
        fac: ["Whiteboard", "Projector", "Power Outlets", "Accessible"],
        manual: "AVAILABLE",
        note: null,
        verifiedAt: minsAgo(130), // Stale -> UNKNOWN
        source: "CHECK_OUT",
      },
    ];

    const insertRoom = db.prepare(
      `INSERT INTO rooms (id, floor_id, name, room_number, room_type, capacity, description, facilities, manual_status, manual_status_note, last_verified_at, last_verified_source, computed_status, is_active, is_demo, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'UNKNOWN', 1, 1, ?, ?)`,
    );
    for (const r of rooms) {
      insertRoom.run(
        r.id,
        r.floorId,
        r.name,
        r.num,
        r.type,
        r.cap,
        r.desc,
        JSON.stringify(r.fac),
        r.manual,
        r.note,
        r.verifiedAt,
        r.source,
        nowIso,
        nowIso,
      );
    }

    // Active Check-ins
    const insertCheckIn = db.prepare(
      `INSERT INTO check_ins (id, room_id, user_id, checked_in_at, expected_checkout_at, actual_checkout_at, status, note, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    // 1 active check-in in CS Lab 101 (28 cap -> 1/28 occupied)
    insertCheckIn.run(
      "chk-demo-1",
      "rm-nmh-101",
      "user-demo-student-1",
      minsAgo(25),
      minsFromNow(95),
      null,
      "ACTIVE",
      "Algorithms final exam review",
      minsAgo(25),
    );
    // 1 active check-in in ACC Team Room 108
    insertCheckIn.run(
      "chk-demo-2",
      "rm-acc-108",
      "user-demo-student-2",
      minsAgo(19),
      minsFromNow(101),
      null,
      "ACTIVE",
      "Finance group case prep",
      minsAgo(19),
    );
    // Full capacity (2/2) in Commons Study Alcove 204
    insertCheckIn.run(
      "chk-demo-3",
      "rm-wlc-204",
      "user-demo-student-3",
      minsAgo(10),
      minsFromNow(110),
      null,
      "ACTIVE",
      "Quiet reading",
      minsAgo(10),
    );
    // Second seat in Alcove 204 (from a completed past user vs another sample user)
    db.prepare(
      `INSERT OR IGNORE INTO users (id, name, email, password_hash, role, student_id, is_active, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'STUDENT', ?, 1, ?, ?)`,
    ).run(
      "user-demo-student-4",
      "Esi Adjei",
      "esi.adjei@ex.edu",
      studentHash,
      "AS-2027-0781",
      nowIso,
      nowIso,
    );
    insertCheckIn.run(
      "chk-demo-4",
      "rm-wlc-204",
      "user-demo-student-4",
      minsAgo(8),
      minsFromNow(112),
      null,
      "ACTIVE",
      "Partner study session",
      minsAgo(8),
    );

    // Active & Upcoming Reservations
    const insertRes = db.prepare(
      `INSERT INTO reservations (id, room_id, user_id, title, purpose, start_time, end_time, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'CONFIRMED', ?, ?)`,
    );
    insertRes.run(
      "res-demo-1",
      "rm-acc-102",
      "user-demo-student-1",
      "CS 312 Exam Clinic",
      "TA-led review session for Algorithms & Complexity",
      minsAgo(20),
      minsFromNow(70),
      minsAgo(120),
      nowIso,
    );
    insertRes.run(
      "res-demo-2",
      "rm-efw-004",
      "user-demo-student-2",
      "Capstone CAD Critique",
      "Mechanical engineering team simulation check",
      minsAgo(15),
      minsFromNow(45),
      minsAgo(90),
      nowIso,
    );
    // Upcoming reservation later today
    insertRes.run(
      "res-demo-3",
      "rm-nmh-104",
      "user-demo-student-3",
      "Calculus II Peer Tutoring",
      "Open study clinic for first-year students",
      minsFromNow(90),
      minsFromNow(180),
      minsAgo(60),
      nowIso,
    );

    // Sample Student Reports (for Admin Review queue)
    const insertReport = db.prepare(
      `INSERT INTO room_reports (id, room_id, user_id, reporter_fingerprint, reported_status, comment, verification_status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 'PENDING', ?)`,
    );
    insertReport.run(
      "rep-demo-1",
      "rm-nmh-106",
      "user-demo-student-1",
      "demo-fp-1",
      "AVAILABLE",
      "Walked past 10 minutes ago — lights off and completely empty.",
      minsAgo(11),
    );
    insertReport.run(
      "rep-demo-2",
      "rm-efw-102",
      "user-demo-student-2",
      "demo-fp-2",
      "INCORRECT_INFO",
      "Two workstations near the back row have unplugged monitors.",
      minsAgo(28),
    );

    // Seed initial availability history records
    recalculateAllRooms(db, now);
  });

  tx();
  return true;
}

const isCliEntry =
  typeof process !== "undefined" &&
  Array.isArray(process.argv) &&
  process.argv[1]?.endsWith("seed.ts");

if (isCliEntry) {
  const db = getDb();
  const seeded = seedDemoData(db);
  console.log(
    seeded
      ? "Demo campus data seeded successfully."
      : "Database already contains campus data; availability statuses refreshed.",
  );
}
