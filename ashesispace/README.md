# AshesiSpace

**Find your space. Focus on your work.**

AshesiSpace is a full-stack university room availability web application that helps students quickly discover available study rooms, classrooms, and computer laboratories with transparent verification timestamps, safe capacity-enforced check-ins, status reporting, reservations, and a complete administrator console.

---

## Core Capabilities

- **Instant Room Discovery (No Registration Required)**: Students can browse, search, and filter rooms by building, floor, room type, availability status, minimum capacity, and facilities, and switch between Grid and List views with server-side pagination and sorting.
- **Deterministic Room Availability System**:
  - Every room displays one of five statuses: `AVAILABLE`, `OCCUPIED`, `RESERVED`, `UNAVAILABLE`, or `UNKNOWN`.
  - Rooms are **never** assumed `AVAILABLE` merely because zero check-ins exist.
  - Verification automatically expires to `UNKNOWN` after a configurable duration (`90` minutes by default), displaying a clear stale-data warning.
- **Transactional Check-In & Check-Out**:
  - Authenticated students may hold at most one active check-in at a time.
  - Capacity limits are enforced inside immediate SQLite transactions to prevent overbooking race conditions.
  - Check-ins include configurable expiration durations (`120` minutes default) and auto-expire.
- **Trust-Weighted Status Reporting**:
  - Students and guests can report `Available`, `Occupied`, `Temporarily closed`, or `Incorrect room info`.
  - Single anonymous reports cannot immediately overwrite confirmed room statuses; corroborating reports or administrator review confirm updates.
- **Overlap-Free Reservations**:
  - Prevents overlapping bookings, automatically marks rooms `RESERVED` while active, and blocks regular check-ins during active reservations.
- **Live Updates**: Visibility-aware 20-second polling with manual refresh and last-synced timestamp.
- **Administrator Console**: Full CRUD for buildings, floors, and rooms, status overrides, report review queue, configurable availability/check-in rules, reservations management, and user role management.

---

## Tech Stack

- **Frontend**: React 19, TypeScript, Tailwind CSS v4, Lucide Icons
- **Backend**: Node.js, Express, Zod validation, Node `crypto` (`scrypt` + HMAC-SHA256 JWT)
- **Database**: SQLite (`better-sqlite3` with WAL mode and `IMMEDIATE` transactions)
- **Testing**: Vitest + Supertest

---

## Quick Start (Local Development)

### Prerequisites

- Node.js `v20+` (tested on `v22.23.5`)
- npm `v10+`

### 1. Install Dependencies

```bash
npm install
```

### 2. Configure Environment

Copy `.env.example` to `.env`:

```bash
cp .env.example .env
```

Optional local-development variables in `.env`:

- `PORT=3000`
- `DATABASE_PATH=./data/ashesispace.db`
- `JWT_SECRET=` (recommended 32+ random characters; an ephemeral secret is generated in-memory if omitted)
- `SEED_DEMO_DATA=true`
- `DEMO_ADMIN_PASSWORD=` (optional: if set before seeding, seeds `admin@ashesispace.edu` with this password; otherwise complete the one-time **Setup Admin** flow in the Sign-In dialog)
- `DEMO_STUDENT_PASSWORD=` (optional: sets password for seeded demo student accounts)

### 3. Seed Demo Data & Start Development Server

```bash
npm run seed
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

> **Note on Demo Data**: The preloaded campus inventory (Norton-Motulsky Hall, Archer Cornfield Courtyard, Engineering & Fabrication Wing, Warren Library & Commons) is sample demonstration data for local evaluation and does not represent live physical university room telemetry.

---

## Administrator Access

- **Option A (In-App First-Run Setup)**: If no administrator exists yet, click **Sign in → Setup Admin** (or open the **Admin** tab) to create the first administrator account with your chosen email and password. This setup endpoint locks automatically once an administrator exists.
- **Option B (Pre-Seeded Local Dev Admin)**: Set `DEMO_ADMIN_PASSWORD` in `.env` before running `npm run seed` on a fresh database to create `admin@ashesispace.edu` automatically.

---

## Running Tests & Verification

```bash
# Run automated backend & availability engine test suite
npm test

# TypeScript static check
npm run lint

# Production build
npm run build

# Start production server
npm start
```

---

## Docker Setup

```bash
docker compose up --build
```

The application will be available at `http://localhost:3000` with persistent SQLite storage in a Docker volume.

---

## Downloading the Project ZIP Archive

You can generate or download the clean project archive in two ways:

1. **From the running app**: Click **Download source ZIP** in the footer (`/api/export-zip`).
2. **From the CLI**:
   ```bash
   npm run export-zip
   ```
   This creates `ashesispace-source.zip` in the project root excluding `node_modules`, `dist`, and local database files.

---

## API Reference Summary

| Endpoint | Auth | Purpose |
| --- | --- | --- |
| `GET /api/summary` | Public | Live room counts, active check-ins, utilization |
| `GET /api/buildings` | Public | Active buildings with room & availability counts |
| `GET /api/floors` | Public | Floors (optional `?buildingId=`) |
| `GET /api/rooms` | Public | Search, filter, sort, and paginate rooms |
| `GET /api/rooms/:id` | Public | Room details, history, reservations, reports |
| `POST /api/auth/register` | Public | Register a student account |
| `POST /api/auth/login` | Public | Authenticate and receive Bearer token |
| `POST /api/auth/claim-admin` | One-time | Create initial administrator when none exists |
| `POST /api/rooms/:id/check-in` | Student/Admin | Transactional capacity-safe check-in |
| `POST /api/check-ins/:id/check-out` | Owner/Admin | Check out and verify room free if empty |
| `POST /api/rooms/:id/reports` | Public/Auth | Submit room status or info report |
| `GET /api/reservations` | Public/Auth | List upcoming or user reservations |
| `POST /api/reservations` | Student/Admin | Create overlap-checked reservation |
| `PATCH /api/reservations/:id` | Owner/Admin | Update or cancel reservation |
| `GET /api/admin/*` / `POST` / `PATCH` / `DELETE` | Admin | Manage buildings, floors, rooms, reports, users, settings |
| `GET /api/export-zip` | Public | Download clean source ZIP archive |

---

## Troubleshooting

- **Port 3000 already in use**: Set `PORT=3001` in `.env` or stop the conflicting process.
- **Reset demo database**: Delete `./data/ashesispace.db*` and restart the server or run `npm run seed`.
- **`better-sqlite3` native build issue on local machine**: Ensure Node.js LTS (v20 or v22) is installed and run `npm rebuild better-sqlite3`.
