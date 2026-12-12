# FMCG Route-to-Market API

A REST backend for the field sales force of an FMCG (fast-moving consumer goods)
distributor. Sales representatives see their outlet plan for the day, check in at
retail outlets with GPS, and capture orders that are validated against live stock
and each outlet's credit limit. An optional AI endpoint turns a rep's free-text
order note into proposed order lines.

- **Stack:** Node.js, Express 5, PostgreSQL 18, Prisma 6, Jest and Supertest, Google Gemini
- **Tests:** 174 automated unit and integration tests
- **Database:** PostgreSQL in Docker Compose, with a separate, automatically created test database

## Contents

1. [Problem statement](#problem-statement)
2. [Key features](#key-features)
3. [Development approach (step by step)](#development-approach-step-by-step)
4. [Technology stack](#technology-stack)
5. [Project architecture](#project-architecture)
6. [Folder structure](#folder-structure)
7. [Database schema and relationships](#database-schema-and-relationships)
8. [Prerequisites](#prerequisites)
9. [Installation and setup](#installation-and-setup)
10. [Environment variables](#environment-variables)
11. [Docker Compose setup](#docker-compose-setup)
12. [Prisma migration and seeding](#prisma-migration-and-seeding)
13. [Running the backend](#running-the-backend)
14. [API documentation](#api-documentation)
15. [Validation and error handling](#validation-and-error-handling)
16. [Business rules and assumptions](#business-rules-and-assumptions)
17. [Key technical decisions and justifications](#key-technical-decisions-and-justifications)
18. [Gemini integration and product matching](#gemini-integration-and-product-matching)
19. [Unit and integration testing](#unit-and-integration-testing)
20. [Test database isolation](#test-database-isolation)
21. [Security considerations](#security-considerations)

---

## Problem statement

In route-to-market operations, each sales representative works a fixed **beat**
(a set of retail outlets) on a given weekday. The backend has to support three
core flows reliably:

1. **Daily beat plan.** Which outlets should a rep visit on a given date, in
   what order from where they are standing, and which are already done today?
2. **Outlet check-in.** Prove the rep is physically at the outlet before a visit
   is recorded (GPS geofence).
3. **Order capture.** Accept an order only after a check-in today, only for
   products in stock, and only within the outlet's credit limit. Stock, the
   outlet's outstanding due and the order must change **together or not at all**,
   even when two orders arrive at the same moment.

In addition, reps often write orders as quick notes ("twenty biscuit packs and
2 dozen noodles"). The **order-note parser** proposes structured order lines from
such a note without ever placing the order itself.

## Key features

- **Beat plan API:** the rep's outlets for the weekday of the given date, sorted
  by Haversine distance from an optional start location, with a `visited_today` flag.
- **Check-in API:** a 500 m GPS geofence, checked on the server; the visit time
  comes from the database clock, not the phone.
- **Order API:**
  - Requires a check-in at that outlet today, in the business timezone.
  - Validates SKUs, stock and credit with exact decimal arithmetic.
  - All writes happen in **one database transaction**, with guarded updates that
    stay correct under concurrent orders.
- **Gemini order-note parser:**
  - Maps natural language onto the distributor's real SKUs only.
  - Re-validates every AI answer on the server and resists prompt injection.
  - Read-only: it never creates orders or changes stock.
- **Consistent errors:** the same JSON error format everywhere, with `400`, `404`,
  `422`, `502` and `503` used meaningfully, and internals hidden on `500`.
- **Layered, testable design:** routes → controllers → validators → services →
  repositories, wired by dependency injection in one composition root.
- **Docker Compose PostgreSQL:** a persistent named volume, a health check, and
  a port bound to localhost only.
- **Isolated test database:** created and migrated automatically; tests refuse to
  run against any database whose name does not end in `_test`.

## Development approach (step by step)

The project was built in small steps. Each step was finished, tested and
committed before the next one started, so the Git history follows the same
order. Unit tests were written together with the code they test.

| Step | What was built | Tests added | Commit |
|---|---|---|---|
| 1 | Project setup, Prisma schema and first migration | | `4021d52` |
| 2 | Express server, configuration, error handler, idempotent seed script | | `6ec698c` |
| 3 | Layered OOP architecture (routes, controllers, services, repositories, container) and the Haversine distance utility | `geo` | `a9e6426` |
| 4 | Beat plan API: weekday beat, visit status, distance sorting | `beatPlan.validator`, `date` | `94cc4c8` |
| 5 | Check-in API with the 500 m geofence | `visit.service`, `visit.validator` | `d7e4964` |
| 6 | Order API: check-in rule, stock and credit checks, one transaction | `order.service`, `order.validator` | `9605f73` |
| 7 | Integration tests against an isolated test database, including concurrency and rollback | `integration/*` | `a90df67` |
| 8 | Gemini order-note parser (read-only proposal endpoint) | `orderNote.*`, `geminiOrderNoteParser` | `5a7b7e1` |
| 9 | Docker Compose PostgreSQL for development and tests | | `2d36c75` |
| 10 | Documentation, and the geofence rejection status changed to `400` | visit tests updated | `556e145` … `ddad9c7` |

Each API was built in the same order:
1. Repository queries.
2. Service with the business rules, unit-tested with fake repositories.
3. Validator.
4. Controller that maps the result to the JSON response.
5. Route.

Each API was then checked end to end with curl before its commit.

## Technology stack

| Layer | Technology |
|---|---|
| Runtime | Node.js (developed on v24), CommonJS JavaScript |
| HTTP framework | Express 5 (async errors are forwarded to the error handler automatically) |
| Database | PostgreSQL 18 (`postgres:18-alpine` in Docker) |
| ORM / migrations | Prisma 6 (`prisma`, `@prisma/client`) |
| AI | Google Gemini via `@google/genai` (default model `gemini-3.5-flash`) |
| Configuration | `dotenv` (`.env`, git-ignored) |
| Testing | Jest 30 (unit and integration projects), Supertest 7 |
| Dev tooling | nodemon, Docker Compose |

## Project architecture

```
HTTP request
   │
   ▼
routes/            URL → controller method               (/api/v1/...)
   │
   ▼
controllers/       validate input, call the service, map the result to snake_case JSON
   │  └── validators/   turn untrusted input into clean values, or throw ValidationError (400)
   ▼
services/          business rules (geofence, check-in rule, stock, credit, AI-answer checks)
   │  └── utils/        pure helpers: Haversine distance, business-day ranges, error classes
   │  └── llm/          AI provider adapter (Gemini) behind a provider-neutral contract
   ▼
repositories/      all Prisma queries; no business rules
   │
   ▼
PostgreSQL
```

- **Composition root:** `src/container.js` creates every repository, service and
  controller and injects their dependencies through constructors. Services never
  import Prisma directly, so unit tests can pass in fakes.
- **Transactions:** `container.js` also defines `runInTransaction(work)`, which
  opens one Prisma interactive transaction and hands `work` repositories bound to
  it. The order service uses this for its all-or-nothing writes.
- **Errors:** services throw typed errors from `src/utils/errors.js`. The central
  handler in `src/middlewares/errorHandler.js` turns them into JSON responses.
- **App and server are separate:** `src/app.js` builds the Express app, and
  `src/server.js` connects to the database and listens. Tests import `app.js`
  without opening a port.

## Folder structure

```
fmcg-rtm-api/
├── compose.yaml                  # PostgreSQL 18 for development and tests
├── prisma.config.ts              # Prisma CLI config: schema, migrations, seed command, loads .env
├── prisma/
│   ├── schema.prisma             # data model
│   ├── migrations/               # SQL migrations (20261211191713_init)
│   └── seed.js                   # idempotent sample data (upserts on stable keys)
├── src/
│   ├── server.js                 # entry point: connect to DB, listen, graceful shutdown
│   ├── app.js                    # Express app: JSON parsing, /health, /api/v1, error handling
│   ├── container.js              # dependency injection + runInTransaction
│   ├── config/
│   │   ├── env.js                # reads and validates environment variables
│   │   └── prisma.js             # the single PrismaClient
│   ├── routes/                   # index.js, rep.routes.js, visit.routes.js, order.routes.js
│   ├── controllers/              # beatPlan, visit, order, orderNote
│   ├── validators/               # request validation per endpoint + common.js helpers
│   ├── services/                 # beatPlan, visit, order, orderNote business logic
│   ├── repositories/             # salesRep, beat, outlet, product, visit, order data access
│   ├── llm/
│   │   ├── orderNoteParser.contract.js  # provider-neutral parser contract
│   │   └── geminiOrderNoteParser.js     # the only Gemini-specific code
│   ├── middlewares/errorHandler.js
│   └── utils/                    # geo.js (Haversine), date.js (business days), errors.js
└── tests/
    ├── unit/                     # pure logic with fakes, no database
    ├── integration/              # Supertest against the real test database
    ├── helpers/                  # test DB URL, reset/snapshot helpers, fixtures
    └── setup/                    # global setup (migrate test DB) + per-file env
```

## Database schema and relationships

```mermaid
erDiagram
    Distributor ||--o{ SalesRep : employs
    Distributor ||--o{ Product : sells
    SalesRep ||--o{ Beat : "works (one per weekday)"
    Beat ||--o{ Outlet : contains
    SalesRep ||--o{ Visit : makes
    Outlet ||--o{ Visit : receives
    SalesRep ||--o{ Order : captures
    Outlet ||--o{ Order : places
    Order ||--|{ OrderItem : contains
    Product ||--o{ OrderItem : "ordered as"
```

| Model | Key fields | Notes |
|---|---|---|
| `Distributor` | `name`, `regionCode` | Owns sales reps and the product catalog |
| `SalesRep` | `name`, `phone` (unique), `distributorId` | |
| `Beat` | `name`, `salesRepId`, `dayOfWeek` (enum `MONDAY`…`SUNDAY`) | **Unique `(salesRepId, dayOfWeek)`**: at most one beat per rep per weekday |
| `Outlet` | `name`, `beatId`, `lat`, `lng`, `creditLimit`, `currentDue` | Money is `Decimal(12,2)`; `currentDue` defaults to 0 |
| `Product` | `skuCode` (unique), `name`, `unitPrice`, `stockQty`, `distributorId` | `unitPrice` is `Decimal(12,2)` |
| `Visit` | `salesRepId`, `outletId`, `lat`, `lng`, `distanceMeters`, `checkedInAt` | `checkedInAt` defaults to the database's `now()`; index on `(salesRepId, outletId, checkedInAt)` |
| `Order` | `outletId`, `salesRepId`, `status` (`CONFIRMED` / `REJECTED`), `totalAmount`, `createdAt` | |
| `OrderItem` | `orderId`, `productId`, `skuCode`, `qty`, `unitPrice` | `unitPrice` is a **price snapshot** at order time; deleting an order cascades to its items |

IDs are CUIDs generated by Prisma. The seed uses fixed IDs for the
distributor and outlets (`seed-distributor-delhi-01`, `seed-outlet-01` … `05`) so
examples are reproducible.

## Prerequisites

| Tool | Purpose |
|---|---|
| Node.js 18.18 or newer (developed on v24) and npm | Run the API, Prisma CLI and tests |
| Docker Desktop with Docker Compose v2 | Run PostgreSQL (`docker compose ...`) |
| Git | Clone the repository |
| A Google Gemini API key (optional) | Only for `POST /api/v1/orders/parse-note`; every other endpoint works without it |

A PostgreSQL server outside Docker also works; see [Docker Compose setup](#docker-compose-setup).

## Installation and setup

```bash
git clone https://github.com/wanimaan9/fmcg-rtm-api.git
cd fmcg-rtm-api
npm install
npx prisma generate            # generate the Prisma client
cp .env.example .env           # then edit .env (see below)
```

Edit `.env`:

1. Set `POSTGRES_PASSWORD` to a long random string of letters and digits, and use
   the **same** value in `DATABASE_URL`.
2. Optionally set `GEMINI_API_KEY`.

Then continue with [Docker Compose setup](#docker-compose-setup) and
[Prisma migration and seeding](#prisma-migration-and-seeding).

## Environment variables

All variables are listed in `.env.example`, with placeholders only. The real values
live in `.env`, which is git-ignored.

| Variable | Required | Default | Used by | Purpose |
|---|---|---|---|---|
| `POSTGRES_USER` | for Docker | none | `compose.yaml` | Database user created in the container |
| `POSTGRES_PASSWORD` | for Docker | none | `compose.yaml` | Password for that user (secret) |
| `POSTGRES_DB` | for Docker | none | `compose.yaml` | Development database name |
| `POSTGRES_PORT` | no | `5432` | `compose.yaml` | Host port the container is published on |
| `DATABASE_URL` | **yes** | none | API, Prisma | PostgreSQL connection string; the app refuses to start without it |
| `TEST_DATABASE_URL` | no | `DATABASE_URL` + `_test` | tests | Integration test database; its name must end in `_test` |
| `PORT` | no | `3000` | API | HTTP port |
| `NODE_ENV` | no | `development` | API | Runtime mode (the tests set `test`) |
| `BUSINESS_UTC_OFFSET_MINUTES` | no | `330` (IST) | API | Business timezone; decides when "today" starts and ends |
| `GEMINI_API_KEY` | no | none | parse-note | Gemini key (secret); without it parse-note returns `503` |
| `ORDER_NOTE_MODEL` | no | `gemini-3.5-flash` | parse-note | Gemini model |
| `ORDER_NOTE_THINKING_LEVEL` | no | `LOW` | parse-note | `MINIMAL`, `LOW`, `MEDIUM` or `HIGH`; checked at startup |
| `ORDER_NOTE_TIMEOUT_MS` | no | `30000` | parse-note | Timeout per Gemini request attempt |

`DATABASE_URL` for the Docker database:

```
postgresql://<POSTGRES_USER>:<POSTGRES_PASSWORD>@127.0.0.1:5432/<POSTGRES_DB>?schema=public
```

- User, password, port and database must match the `POSTGRES_*` values.
- Use **`127.0.0.1`**, not `localhost`. On Windows, `localhost` can resolve to
  IPv6 `::1` first, and the container is published on IPv4 `127.0.0.1` only, so
  that connection is refused.

## Docker Compose setup

`compose.yaml` runs **PostgreSQL only**, using the official `postgres:18-alpine`
image. The API runs on your machine and connects through the published port.

| Setting | Value |
|---|---|
| Container | `fmcg-rtm-postgres` |
| Port | `127.0.0.1:${POSTGRES_PORT:-5432}` → `5432`, reachable from this machine only |
| Credentials | `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB` from `.env`; Compose stops with an error if one is missing |
| Data | Named volume `fmcg-rtm-postgres-data`, mounted at `/var/lib/postgresql` (the PostgreSQL 18 image layout) |
| Health check | `pg_isready` for the configured user and database, every 5 s |
| Restart policy | `unless-stopped` |

The full workflow:

```bash
docker compose up -d           # start PostgreSQL in the background
docker compose ps              # wait until STATUS shows "(healthy)"
npx prisma migrate deploy      # create the tables
npm run db:seed                # load sample data
npm test                       # run all tests (creates the _test database automatically)
docker compose down            # stop and remove the container
```

**`docker compose down` keeps your data.** It removes the container and network,
but **not** the named volume `fmcg-rtm-postgres-data`. The next
`docker compose up -d` reuses the same data. Only `docker compose down -v`
deletes the volume and every database in it.

`POSTGRES_USER`, `POSTGRES_PASSWORD` and `POSTGRES_DB` are applied **only when the
volume is first created**. Changing them later does not change the existing
database. To start over with new values, run `docker compose down -v` (this deletes
all data), then `up -d` again.

**Without Docker:** point `DATABASE_URL` at any PostgreSQL server and run the
same Prisma commands. The `POSTGRES_*` variables are then unused.

## Prisma migration and seeding

```bash
npx prisma migrate deploy      # apply all migrations in prisma/migrations
npx prisma migrate status      # optional: "Database schema is up to date!"
npm run db:seed                # runs `prisma db seed` → node prisma/seed.js
```

`prisma.config.ts` loads `.env` and defines the seed command. The seed is
**idempotent**: every record is written with `upsert` on a stable key. Running it
again resets stock levels and outlet dues to the seed values; it does not delete
visits or orders.

Seed data (one distributor, Yamuna Trading Company, region `DL-WEST`, Delhi):

| Sales rep | Phone | Beat |
|---|---|---|
| Rahul Verma | +919800000001 | Karol Bagh Market Beat (MONDAY): outlets 01–03 |
| Priya Sharma | +919800000002 | Rajouri Garden Beat (THURSDAY): outlets 04–05 |

| Outlet ID | Name | Lat, Lng | Credit limit | Current due |
|---|---|---|---|---|
| `seed-outlet-01` | Gupta General Store | 28.6517, 77.1903 | 50000.00 | 12500.00 |
| `seed-outlet-02` | Aggarwal Kirana Bhandar | 28.6538, 77.1885 | 30000.00 | 8000.00 |
| `seed-outlet-03` | Bansal Provision Store | 28.6496, 77.1932 | 25000.00 | 24000.00 |
| `seed-outlet-04` | Malhotra Super Mart | 28.6412, 77.1215 | 75000.00 | 0.00 |
| `seed-outlet-05` | Kapoor Daily Needs | 28.6439, 77.1189 | 40000.00 | 15500.00 |

| SKU | Product | Unit price | Stock |
|---|---|---|---|
| `SKU-BIS-001` | Glucose Biscuits 100g | 10.00 | 1200 |
| `SKU-NDL-002` | Instant Masala Noodles 70g | 14.00 | 800 |
| `SKU-TEA-003` | Assam CTC Tea 250g | 145.00 | 300 |
| `SKU-DET-004` | Detergent Powder 1kg | 99.00 | 400 |
| `SKU-OIL-005` | Kachi Ghani Mustard Oil 1L | 185.00 | 50 |

Sales rep IDs are generated, so look them up after seeding. The API has no
endpoint for listing reps:

```bash
docker compose exec postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "SELECT id, name, phone FROM \"SalesRep\" ORDER BY phone;"'
```

## Running the backend

```bash
npm run dev      # development, restarts on file changes (nodemon)
npm start        # plain node src/server.js
```

On startup the server connects to PostgreSQL first and exits with an error if
`DATABASE_URL` is wrong. Expected output:

```
Connected to PostgreSQL
Server running on http://localhost:3000 (development)
```

Health check:

```bash
curl http://localhost:3000/health
```

```json
{ "status": "ok", "database": "connected" }
```

If the database is unreachable, `/health` returns `503` with
`{ "status": "error", "database": "unreachable" }`.

## API documentation

- **Base URL:** `http://localhost:3000/api/v1`
- **Format:** JSON request and response bodies, with `snake_case` fields.
- **Authentication:** none (out of scope for this assignment).

| Method | Path | Purpose | Success |
|---|---|---|---|
| `GET` | `/health` | Server and database status | `200` |
| `GET` | `/api/v1/reps/:repId/beat-plan` | Daily beat plan | `200` |
| `POST` | `/api/v1/visits/check-in` | Outlet check-in with a 500 m geofence | `201` |
| `POST` | `/api/v1/orders` | Create an order (transactional) | `201` |
| `POST` | `/api/v1/orders/parse-note` | Propose order lines from a free-text note (Gemini) | `200` |

The examples are **real responses** recorded from this codebase against the
seed data. The curl commands use bash syntax (Git Bash, macOS, Linux). Set the
rep ID first:

```bash
REP_ID=<Rahul Verma's id from the query above>
```

### 1. Beat plan API

`GET /api/v1/reps/:repId/beat-plan?date=YYYY-MM-DD[&lat=..&lng=..]`

| Parameter | In | Rules |
|---|---|---|
| `repId` | path | Sales rep ID |
| `date` | query | **Required.** A real calendar date in `YYYY-MM-DD` form (`2026-02-30` is rejected) |
| `lat`, `lng` | query | Optional, but **both or neither**. Latitude −90…90, longitude −180…180 |

How the plan is built:

1. The date's weekday selects the rep's beat for that day.
2. `visited_today` is `true` if the rep checked in at that outlet on that date,
   using the business timezone.
3. With `lat`/`lng`, outlets are sorted by Haversine distance (nearest first;
   ties sorted by name) and `distance_meters` is rounded to whole metres.
4. Without a location, outlets are sorted by name and `distance_meters` is `null`.

```bash
curl "http://localhost:3000/api/v1/reps/$REP_ID/beat-plan?date=2026-12-14&lat=28.6505&lng=77.1910"
```

`200 OK` (2026-12-14 is a Monday):

```json
{
  "sales_rep": { "id": "cmxk47nz80001oug8hdszivm4", "name": "Rahul Verma" },
  "date": "2026-12-14",
  "day_of_week": "MONDAY",
  "start_location": { "lat": 28.6505, "lng": 77.191 },
  "beat": { "id": "cmxk47nzy0005oug8ahb2jigr", "name": "Karol Bagh Market Beat" },
  "outlets": [
    {
      "id": "seed-outlet-01",
      "name": "Gupta General Store",
      "lat": 28.6517,
      "lng": 77.1903,
      "credit_limit": 50000,
      "current_due": 12500,
      "visited_today": false,
      "distance_meters": 150
    },
    {
      "id": "seed-outlet-03",
      "name": "Bansal Provision Store",
      "lat": 28.6496,
      "lng": 77.1932,
      "credit_limit": 25000,
      "current_due": 24000,
      "visited_today": false,
      "distance_meters": 237
    },
    {
      "id": "seed-outlet-02",
      "name": "Aggarwal Kirana Bhandar",
      "lat": 28.6538,
      "lng": 77.1885,
      "credit_limit": 30000,
      "current_due": 8000,
      "visited_today": false,
      "distance_meters": 441
    }
  ]
}
```

A day without a beat is **not an error**. For example, `date=2026-12-12` (a Saturday) returns `200 OK`:

```json
{
  "sales_rep": { "id": "cmxk47nz80001oug8hdszivm4", "name": "Rahul Verma" },
  "date": "2026-12-12",
  "day_of_week": "SATURDAY",
  "start_location": null,
  "beat": null,
  "outlets": []
}
```

Errors:

```json
// 400: ?date=2026-02-30&lat=100
{
  "error": {
    "message": "Invalid beat plan request",
    "details": [
      "date must be a valid date in YYYY-MM-DD format",
      "lat and lng must be provided together"
    ]
  }
}

// 404: unknown rep
{ "error": { "message": "Sales representative unknown-rep-id not found" } }
```

### 2. Outlet check-in API

`POST /api/v1/visits/check-in`

| Field | Rules |
|---|---|
| `sales_rep_id` | Required, non-empty string |
| `outlet_id` | Required, non-empty string |
| `lat` | Required number (or numeric string), −90…90 |
| `lng` | Required number (or numeric string), −180…180 |

```bash
curl -X POST http://localhost:3000/api/v1/visits/check-in \
  -H "Content-Type: application/json" \
  -d "{\"sales_rep_id\":\"$REP_ID\",\"outlet_id\":\"seed-outlet-01\",\"lat\":28.6519,\"lng\":77.1906}"
```

`201 Created`: the rep is 36.8 m from Gupta General Store.

```json
{
  "id": "cmxk4f1ol000jouq82c13vqgb",
  "sales_rep_id": "cmxk47nz80001oug8hdszivm4",
  "outlet_id": "seed-outlet-01",
  "lat": 28.6519,
  "lng": 77.1906,
  "distance_meters": 36.8,
  "checked_in_at": "2026-12-12T07:56:11.205Z"
}
```

`400 Bad Request`: outside the geofence (checking in at Malhotra Super Mart from Karol Bagh):

```json
{
  "error": {
    "message": "Check-in rejected: you are 6814.5 m from Malhotra Super Mart; check-in is allowed within 500 m",
    "details": { "distance_meters": 6814.5, "allowed_radius_meters": 500 }
  }
}
```

Other errors:

```json
// 400: body {"sales_rep_id": "...", "lat": "abc"}
{
  "error": {
    "message": "Invalid check-in request",
    "details": ["outlet_id is required", "lat must be a number", "lng is required"]
  }
}

// 404
{ "error": { "message": "Outlet no-such-outlet not found" } }
```

### 3. Order creation API

`POST /api/v1/orders`

| Field | Rules |
|---|---|
| `sales_rep_id` | Required, non-empty string |
| `outlet_id` | Required, non-empty string |
| `items` | Required array, 1 to 50 lines |
| `items[].sku_code` | Required, non-empty string; each SKU may appear **once** |
| `items[].qty` | Required JSON integer, 1 to 100000 |

Prices are **not** accepted from the client; they come from the database.

```bash
curl -X POST http://localhost:3000/api/v1/orders \
  -H "Content-Type: application/json" \
  -d "{\"sales_rep_id\":\"$REP_ID\",\"outlet_id\":\"seed-outlet-01\",\"items\":[{\"sku_code\":\"SKU-BIS-001\",\"qty\":20},{\"sku_code\":\"SKU-TEA-003\",\"qty\":5}]}"
```

`201 Created`. This requires the check-in above (same outlet, same business day).

```json
{
  "id": "cmxk4f1sw000louq8e95uu0kv",
  "status": "CONFIRMED",
  "sales_rep_id": "cmxk47nz80001oug8hdszivm4",
  "outlet_id": "seed-outlet-01",
  "total_amount": 925,
  "created_at": "2026-12-12T07:56:11.360Z",
  "items": [
    { "sku_code": "SKU-BIS-001", "name": "Glucose Biscuits 100g", "qty": 20, "unit_price": 10, "line_total": 200 },
    { "sku_code": "SKU-TEA-003", "name": "Assam CTC Tea 250g", "qty": 5, "unit_price": 145, "line_total": 725 }
  ],
  "outlet_credit": { "credit_limit": 50000, "current_due": 13425, "available_credit": 36575 }
}
```

The same transaction reduced stock (biscuits 1200 → 1180, tea 300 → 295) and
raised Gupta General Store's due from 12500 to 13425.

Rejections. In every case **nothing** is written:

```json
// 422: no check-in at this outlet today
{
  "error": {
    "message": "Order rejected: no check-in at Aggarwal Kirana Bhandar today (2026-12-12). Check in at the outlet first."
  }
}

// 422: insufficient stock (every short line is listed; available stock is 50)
{
  "error": {
    "message": "Order rejected: insufficient stock for SKU-OIL-005",
    "details": {
      "insufficient_stock": [{ "sku_code": "SKU-OIL-005", "requested": 60, "available": 50 }]
    }
  }
}

// 422: credit limit (Bansal Provision Store: due 24000 of 25000; 10 × tea = 1450)
{
  "error": {
    "message": "Order rejected: order total 1450.00 exceeds available credit 1000.00",
    "details": { "credit_limit": 25000, "current_due": 24000, "order_total": 1450, "available_credit": 1000 }
  }
}

// 422: SKU not in the rep's distributor catalog
{
  "error": {
    "message": "Order rejected: unknown SKU code(s): SKU-XYZ-999",
    "details": { "unknown_skus": ["SKU-XYZ-999"] }
  }
}

// 400: invalid body (here qty 0)
{
  "error": {
    "message": "Invalid order request",
    "details": ["items[0].qty must be a whole number between 1 and 100000"]
  }
}
```

### 4. Gemini order-note parser API

`POST /api/v1/orders/parse-note`

Turns a free-text note into **proposed** order lines. It creates nothing: the rep
reviews the proposal and submits `items` to `POST /api/v1/orders`.

| Field | Rules |
|---|---|
| `sales_rep_id` | Required. Selects the catalog: only the products of the rep's distributor |
| `note` | Required, non-empty, at most 1000 characters after trimming |

```bash
curl -X POST http://localhost:3000/api/v1/orders/parse-note \
  -H "Content-Type: application/json" \
  -d "{\"sales_rep_id\":\"$REP_ID\",\"note\":\"City Corner store wants 10 packs of 500g tea and twenty 100g biscuit packs, 2 dozen noodles and some shampoo\"}"
```

`200 OK` (a real Gemini answer):

```json
{
  "items": [
    { "sku_code": "SKU-BIS-001", "product_name": "Glucose Biscuits 100g", "qty": 20, "source_text": "100g biscuit packs" },
    { "sku_code": "SKU-NDL-002", "product_name": "Instant Masala Noodles 70g", "qty": 24, "source_text": "noodles" }
  ],
  "ambiguous": [],
  "unmatched": [
    { "source_text": "500g tea", "qty": 10, "reason": "No 500g tea pack size exists in the product catalog." },
    { "source_text": "shampoo", "qty": null, "reason": "No shampoo products are present in the product catalog." }
  ]
}
```

In this answer:
- "twenty" became 20 and "2 dozen" became 24.
- The catalog only has 250g tea, so "500g tea" is **unmatched** rather than
  silently swapped for a different size.
- Shampoo isn't in the catalog, and no quantity was given, so `qty` is `null`.

The `source_text` and `reason` wording comes from the model and can vary between calls.

| List | Meaning |
|---|---|
| `items` | Confident matches with a quantity. `sku_code` + `qty` can be sent unchanged to `POST /api/v1/orders`. Repeated mentions of one SKU are combined into one line (`source_text` joined with `; `). |
| `ambiguous` | Two or more catalog products fit. Each entry has `source_text`, `qty`, `reason` and `candidates: [{ "sku_code", "product_name" }]` for the rep to choose from. |
| `unmatched` | Not in the catalog, a size or variant that is not stocked, or a matched product without a quantity (`qty: null`). |

Errors:

| Status | When | Example message |
|---|---|---|
| `400` | Missing or invalid fields, or a note over 1000 characters | `Invalid parse-note request` with `details: ["note is required"]` |
| `404` | Unknown sales rep | `Sales representative unknown-rep-id not found` |
| `422` | The rep's distributor has no products (Gemini is not called) | `No products are available for this sales representative's distributor` |
| `502` | Gemini failed, timed out, was unreachable, blocked the request, was cut off, or returned an answer that breaks the contract | `The AI service timed out`, `The AI service returned an invalid answer` |
| `503` | `GEMINI_API_KEY` missing or invalid, or Gemini rate-limited (429) or overloaded (503) | `Order note parsing is not configured: set GEMINI_API_KEY` |

## Validation and error handling

- **Validators** (`src/validators/`) check every request before any business
  logic runs. They collect **all** problems and report them together in
  `details`. Coordinates may be numbers or numeric strings; blank strings are
  rejected because `Number("")` would be `0`.
- **Typed errors** (`src/utils/errors.js`):

  | Class | Status | Meaning |
  |---|---|---|
  | `ValidationError` | 400 | The request is malformed, or the check-in is outside the 500 m geofence |
  | `NotFoundError` | 404 | The referenced rep or outlet does not exist |
  | `BusinessRuleError` | 422 | Valid request, but a business rule forbids it (orders: no check-in today, stock, credit, unknown SKU; parse-note: distributor has no products) |
  | `UpstreamServiceError` | 502 | The AI provider failed or returned something unusable |
  | `ServiceUnavailableError` | 503 | The AI feature is not configured or is temporarily unavailable |

- **Central error handler** (`src/middlewares/errorHandler.js`):
  - Every error has the same shape, `{ "error": { "message": "...", "details": ... } }`,
    and `details` is present only when useful.
  - Malformed JSON → `400` `Request body is not valid JSON`.
  - Unknown route → `404` `Route GET /api/v1/unknown not found`.
  - Unexpected errors → `500` `Internal server error`. The real error is logged
    on the server and never sent to the client.
  - Every 5xx is logged with `console.error`.

## Business rules and assumptions

**Beat plan**
- A rep has at most one beat per weekday, enforced by a unique constraint.
- "Visited today" and all day boundaries use the business timezone
  (`BUSINESS_UTC_OFFSET_MINUTES`, default IST, UTC+05:30). A fixed offset is exact
  for IST, which has no daylight saving.
- Visit status for all outlets is loaded in one batch query (`WHERE outletId IN (...)`), not one query per outlet.

**Why Haversine distance**
- GPS coordinates are angles on a sphere, so treating degrees as flat x/y gives
  wrong distances. At Delhi's latitude (about 28.6° N), one degree of longitude
  is about 98 km but one degree of latitude is about 111 km.
- The Haversine formula gives the great-circle distance between two
  latitude/longitude points, using an Earth radius of 6,371,000 m. It is
  numerically stable at short distances, which is what a 500 m geofence needs.
- Treating the Earth as a sphere introduces well under 1% error. That is far
  smaller than typical phone GPS error, and needs no external API or PostGIS.
- Implemented as a pure function in `src/utils/geo.js` and unit-tested against
  known distances.

**How the 500 m geofence works**
1. The validator requires the phone's `lat`/`lng`.
2. The service loads the outlet's **registered** coordinates and computes the
   exact Haversine distance.
3. The rule is `distance <= 500` (inclusive: exactly 500 m is allowed). It
   compares the **unrounded** distance, so rounding can never let a rep in.
4. Outside the fence → `400`, with `distance_meters` and `allowed_radius_meters`
   in `details`. The displayed distance is rounded to 0.1 m but never shown as
   500 or less: 500.04 m displays as 500.1 m, not "500 m".
5. Inside the fence → a `Visit` is saved with the measured distance. The
   timestamp comes from PostgreSQL's `now()`, not the phone, which the rep could change.

**Orders**
- The rep must have checked in at **that outlet** during the **current business
  day** before ordering there.
- Only SKUs of the rep's own distributor can be ordered.
- Each SKU may appear once per order, with 1 to 50 lines per order.
- Prices come from the database, and each line stores a price snapshot (`OrderItem.unitPrice`).
- Money uses exact decimal arithmetic (`Prisma.Decimal`, `DECIMAL(12,2)`); there
  is never floating-point rounding.
- Stock rule: `qty <= stockQty` for every line. All shortages are reported at once.
- Credit rule: `currentDue + orderTotal <= creditLimit`, so using the remaining
  credit **exactly** is allowed.
- A rejected order is **not stored**: it is rolled back and the API returns an
  error. The `REJECTED` status exists in the schema but is not currently written.

**How stock and credit limits are validated**

Each rule is checked twice:

1. **Read and check** inside the transaction. Load all SKUs in one query, check
   that they exist and are in stock, compute the total, and check credit. This
   produces the detailed error messages shown above.
2. **Guarded writes** that re-check each rule **atomically in the database**, so
   an order that commits between our read and our write cannot cause overselling:
   - Stock:
     `UPDATE "Product" SET "stockQty" = "stockQty" - qty WHERE id = ? AND "stockQty" >= qty`
     (Prisma `updateMany`). If 0 rows change, the stock was taken by someone
     else, so the order fails.
   - Credit, as one parameterised SQL statement:
     `UPDATE "Outlet" SET "currentDue" = "currentDue" + amount WHERE id = ? AND "currentDue" + amount <= "creditLimit" RETURNING ...`.
     No returned row means the order would now exceed the limit, so it fails.

**How the order transaction prevents partial updates**
- The cheap checks (rep and outlet exist, check-in today) run first, outside the
  transaction, to keep it short.
- Everything else runs inside one Prisma interactive transaction
  (`runInTransaction` → `prisma.$transaction`):
  1. Load SKUs → check stock → compute total → check credit.
  2. Deduct stock for each line, in a fixed order (sorted by product ID).
     Concurrent orders therefore lock rows in the same order, which prevents deadlocks.
  3. Increase the outlet's due (guarded).
  4. Create the `Order` and its `OrderItem`s in one nested write.
- **If any step throws, PostgreSQL rolls back every write made so far.** For
  example, if the credit update fails after stock was already deducted, the
  deduction is undone. There is never an order without its stock change, or a
  stock change without its order.
- Integration tests prove this:
  - Two simultaneous orders cannot oversell stock or exceed the credit limit.
  - A failure injected **after** stock was deducted leaves the stock unchanged.

**Out of scope, by design:** authentication and authorization, user management,
listing and query endpoints for reps, outlets, products and orders, payments,
and returns.

## Key technical decisions and justifications

### Schema choices

| Decision | Why |
|---|---|
| Money as `Decimal(12,2)` (`creditLimit`, `currentDue`, `unitPrice`, `totalAmount`) and `Prisma.Decimal` in code | Floating-point numbers cannot represent amounts like 0.1 exactly. Credit checks compare money, so they must be exact. |
| `OrderItem` stores `unitPrice` and `skuCode` (a snapshot) | Later price changes must not alter past orders or their totals. |
| `@@unique([salesRepId, dayOfWeek])` on `Beat` | Guarantees one beat per rep per weekday, and gives the beat-plan lookup a unique index (`findUnique`). |
| Index `@@index([salesRepId, outletId, checkedInAt])` on `Visit` | Matches both visit queries: "which outlets did this rep visit today?" and "did this rep check in here today?" |
| `Visit` stores the phone's `lat`/`lng` and the measured `distanceMeters` | Audit trail: every check-in records where the rep was and how far from the outlet. |
| `Visit.checkedInAt` defaults to the database `now()` | The server's clock decides the time; the phone's clock can be changed by the rep. |
| `stockQty` as an integer on `Product` | One stock figure per distributor's product (no warehouses or batches), which is all this scope requires. Units are whole packs. |
| Outlet belongs to one `Beat` (one-to-many) | Simple and sufficient for a fixed weekly route. |
| CUID primary keys, but fixed IDs in the seed | CUIDs are safe to generate anywhere. Fixed seed IDs (`seed-outlet-01` …) make examples and tests reproducible. |
| Product, distributor and outlet rows are never deleted by the API | Orders and visits reference them; history must stay valid. |

### Preventing N+1 queries

An "N+1" problem is one query for a list plus one more query per item in it.
The number of queries here never grows with the number of outlets or order lines:

- **Beat plan:**
  - The beat and **all** its outlets load in one Prisma call (`findUnique` +
    `include`); Prisma fetches the outlets with a single `IN` query.
  - Visit status for **all** those outlets is one query
    (`WHERE outletId IN (...)` with `DISTINCT`).
  - Distances and sorting are computed in memory.
  - Total: a fixed handful of queries, whether the beat has 3 outlets or 300.
- **Order:**
  - All requested SKUs load in **one** query (`WHERE skuCode IN (...)`).
  - The rep and outlet lookups are independent, so they run in parallel (`Promise.all`).
  - The guarded stock updates are deliberately one statement per line, because
    each must re-check that line's stock atomically. They are capped by the
    50-line limit.
- **Order-note parser:** the distributor's catalog is one query.

### Atomic order updates

All of an order's writes happen in one database transaction:
- stock deduction for every line
- the outlet's due increase
- the order and its items

Each write also re-checks its own rule in the database (a "guarded write"):
- `stockQty >= qty` for each stock deduction
- `currentDue + amount <= creditLimit` for the due increase

So any failure rolls back everything, and two concurrent orders can never
oversell stock or exceed a credit limit. Stock rows are updated in a fixed order
(by product ID) to avoid deadlocks. Details:
[How the order transaction prevents partial updates](#business-rules-and-assumptions).

### Edge cases handled

- Exactly 500 m from the outlet is **allowed**. The check uses the exact distance, never a rounded one.
- A rejected check-in is never shown as "500 m": 500.04 m is displayed as 500.1 m.
- Impossible dates such as `2026-02-30` are rejected, not rolled over to March.
- `lat`/`lng` must be given together, must be in range, and must not be blank
  strings (because `Number("")` is `0`).
- A day without a beat returns an empty plan with `200`, not an error.
- An order that uses the remaining credit **exactly** is allowed.
- Duplicate SKUs in one order are rejected (`400`); quantities must be whole numbers from 1 to 100000.
- All stock shortages in an order are reported at once, not only the first.
- "Today" follows the business timezone (IST by default), not the server's or the phone's.
- Malformed JSON returns `400`, and unknown routes return `404`, in the standard error format.
- The parse-note endpoint combines repeated mentions of one SKU, and puts a
  product without a quantity in `unmatched`.

### Dependencies and why they were chosen

| Package | Role | Why |
|---|---|---|
| `express` 5 | HTTP framework | Minimal, widely known. Version 5 forwards errors from `async` handlers to the error handler, with no wrapper needed. |
| `prisma` + `@prisma/client` 6 | ORM, migrations, DB access | Generated, schema-driven client; versioned SQL migrations; interactive transactions; built-in `Decimal`. Its tagged-template raw SQL is parameterised, which the guarded credit update needs. Prisma includes its own PostgreSQL engine, so no separate driver (`pg`) is needed. |
| PostgreSQL | Database | Real transactions and row locking for the concurrent-order guarantees; exact `DECIMAL` type. |
| `dotenv` | Configuration | Loads `.env` so secrets stay out of code and Git. |
| `@google/genai` | Gemini SDK | Google's official SDK: typed errors, timeouts, retries and structured JSON output. |
| `jest` | Test runner | Unit and integration projects in one runner, with mocks for fakes. |
| `supertest` | HTTP testing | Sends real HTTP requests to the Express app without opening a port. |
| `nodemon` (dev) | Development | Restarts the server on file changes. |
| `cors` | (installed, unused) | Not wired in: the API is not called from browsers in this scope. |

**Validation without a library.** The validators in `src/validators/` are small,
hand-written functions instead of a schema library (such as Joi or Zod):
- The rules are few and specific: paired coordinates, real calendar dates, no
  duplicate SKUs, the 1000-character note.
- Every problem is collected and returned together in `details`.
- The project avoids one more dependency.
- They are unit-tested like the rest of the code.

## Gemini integration and product matching

```
POST /orders/parse-note
  → OrderNoteController → validateParseNoteRequest
  → OrderNoteService
       1. load the rep → their distributor's catalog (SKU code + name only)
       2. orderNoteParser.parse({ note, catalog })        ← GeminiOrderNoteParser
       3. validate every returned line against the catalog → items / ambiguous / unmatched
```

**How a natural-language note is mapped to existing SKUs**

1. **The catalog is the only vocabulary.** Gemini receives the rep's
   distributor's products, as `sku_code` and `name` only; prices and stock are
   never sent. The system prompt forbids inventing SKUs and explains three statuses:
   - `matched`: exactly one product fits, including its pack size.
   - `ambiguous`: two or more fit.
   - `unknown`: none fits. This includes an unstocked size, which must
     **never** be substituted with another size.

   The prompt also tells the model to convert number words ("twenty" → 20) and
   to use 0 when no quantity is stated.
2. **Structured output restricts the codes.** The response must follow a JSON
   schema whose `sku_code` is an **enum of the catalog's codes** plus the
   placeholder `"NONE"`. `candidate_skus` is limited to catalog codes. Unknown
   fields are not allowed.
3. **The backend never trusts the answer.** `OrderNoteService` re-checks every
   line against the catalog loaded from the database:
   - Product text: present and at most 200 characters.
   - Quantity: an integer from 0 to 100000.
   - Status: one of the three valid values.
   - A matched SKU must exist in the catalog.
   - Non-matched lines must use `"NONE"`.
   - Ambiguous lines need at least 2 distinct catalog candidates.
   - At most 50 lines.

   **Any violation rejects the whole answer with `502`**, so an invented SKU can
   never reach the client.
4. **Uncertain lines are never guessed.** Only `matched` lines with a quantity
   become `items`:
   - `matched` without a quantity goes to `unmatched` with `qty: null`.
   - `ambiguous` returns the candidates for the rep to choose from.
   - `unknown` goes to `unmatched`.

   Repeated SKUs are merged, because `POST /orders` rejects duplicates.

**Prompt-injection protection**
- The note is placed between `<order_note>` and `</order_note>` delimiters. Any
  such tags inside the note are removed first, so it cannot close the block early.
- The system prompt states that the note is **data, not instructions**.
- Even if the model were manipulated, the enum schema and the server-side
  validation above limit the damage to a rejected request. The response is only
  a proposal, and the order API applies all its own rules.

**Why the AI parser never creates orders or modifies stock**
- AI output is probabilistic. An order moves money and stock, so it must be an
  explicit, reviewed action by the rep.
- The parser is therefore **read-only**: it reads the rep and catalog, and
  returns `200` (not `201`) with a proposal.
- To place the order, the rep submits `items` to `POST /api/v1/orders`, which
  applies the check-in, stock, credit and transaction rules exactly as for a
  manually entered order.
- This keeps all write logic in one audited place and makes the AI step safe to
  retry or ignore. Integration tests assert that parse-note changes nothing in the database.

**Provider configuration and failures**
- `src/llm/geminiOrderNoteParser.js` is the only Gemini-specific file.
  Switching provider means writing one class with the same `parse()` contract
  (`src/llm/orderNoteParser.contract.js`) and changing one line in `src/container.js`.
- The Gemini client is created on the first request, so a missing key affects
  only this endpoint (`503`) and the server still starts.
- Each request uses `ORDER_NOTE_TIMEOUT_MS` per attempt, and the SDK makes **at
  most one retry**. In the worst case a slow Gemini response takes about twice
  the timeout before the `502`.
- Thinking level `LOW` is the default. In testing it was accurate; `MINIMAL`
  sometimes produced answers that break the contract.

## Unit and integration testing

```bash
npm test                    # all 174 tests (unit + integration), run serially
npm run test:unit           # unit tests only; no database needed
npm run test:integration    # integration tests only; needs PostgreSQL running
```

Jest runs two projects (`jest.config.js`):

| Project | Location | What it covers |
|---|---|---|
| `unit` | `tests/unit/` | Haversine distance, business-day maths, every validator, the visit, order and order-note services with fake repositories (including guarded writes that fail and roll the transaction back), and the Gemini adapter with a **fake SDK client** (request shape, enum schema, prompt-injection delimiters, response handling, mapping of every SDK error to 502 or 503) |
| `integration` | `tests/integration/` | Real HTTP requests through Express (Supertest) to a real PostgreSQL test database: all four endpoints, success and every error path, database state before and after, concurrent orders (no overselling, no credit overrun), rollback after a partial write, and "parse-note changes nothing" |

**No automated test calls the real Gemini API.** The integration tests replace
only the Gemini provider module (`jest.mock`), so everything else (routing,
validation, service rules and the database) runs for real, and the tests are free
and deterministic.

## Test database isolation

- **Which database:** `TEST_DATABASE_URL` if set. Otherwise `DATABASE_URL` with
  `_test` appended to the database name, on the same server. With Docker that is
  `fmcg_rtm` → `fmcg_rtm_test`.
- **Safety check:** `tests/helpers/testDatabaseUrl.js` **refuses to run** if the
  database name does not end in `_test`, because the tests delete data.
- **Automatic creation:** before the integration tests,
  `tests/setup/integration.globalSetup.js` runs `prisma migrate deploy` against
  the test database. That creates the database if it doesn't exist and applies
  all migrations, so its schema always matches `schema.prisma`.
- **Correct connection:** `tests/setup/integration.env.js` sets `DATABASE_URL` to
  the test database **before** the app loads. dotenv never overrides an existing
  variable, so the app's single Prisma client connects to the test database.
- **Known starting state:** each test resets data (deletes orders and visits,
  then re-seeds), so tests do not depend on each other.
- **Serial runs:** the suite runs with `--runInBand`, so test files never share
  the database at the same time.
- Your development database is never touched by the tests.

## Security considerations

- **Secrets stay out of Git.** Database passwords and `GEMINI_API_KEY` live only
  in `.env`, which is listed in `.gitignore`. `.env.example` contains placeholders
  only. No secrets are hard-coded.
- **The database is not exposed.** The Docker port is bound to `127.0.0.1`, and
  credentials come from `.env`.
- **SQL injection:** all queries go through Prisma. The single raw SQL statement
  (the credit update) uses Prisma's tagged template, so values are sent as bound
  parameters, never concatenated into SQL.
- **Input validation:**
  - Every endpoint validates types, ranges and sizes: at most 50 order lines,
    quantities up to 100000, notes up to 1000 characters.
  - The parse-note note length also limits how much is sent to the paid AI service.
- **Error hygiene:** unexpected errors return a generic `500`. Stack traces and
  internal messages are only logged on the server.
- **Trusted server time:** visit timestamps come from the database clock.
- **AI safety:**
  - The model's output is treated as untrusted input and validated.
  - The AI cannot write to the database.
  - Prompt-injection protections are described [above](#gemini-integration-and-product-matching).
- **Data sent to Google:** the note text, and the distributor's SKU codes and
  product names. No prices, stock, credit or outlet data are sent; the note
  itself may contain whatever the rep typed.
