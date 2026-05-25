# Notification Preferences Service

TypeScript/Node.js service for storing and evaluating notification preferences with PostgreSQL.

## Stack
- TypeScript
- Node.js + Express
- PostgreSQL (`pg`)
- Vitest

## Architecture
- `src/domain/*`: pure business logic (types, catalog, quiet-hours, evaluator)
- `src/repositories/*`: PostgreSQL access
- `src/services/*`: orchestration/use-cases
- `src/routes.ts`: REST API
- `migrations/*`: SQL schema migrations

Decision precedence in `POST /evaluate`:
1. Global policy
2. User preference
3. Default preference
4. Quiet hours (marketing only)

## Quick start

```bash
cp .env.example .env
npm install
docker compose up -d
npm run migrate
npm run seed
npm run dev
```

Local DB credentials are sourced from `.env`:
- `POSTGRES_USER=root`
- `POSTGRES_DB=notifications`
- `POSTGRES_PORT=55432`
- no password (`POSTGRES_HOST_AUTH_METHOD=trust` in `docker-compose.yml`)
- `DATABASE_URL=postgres://root:@localhost:55432/notifications`

## Run tests

```bash
npm test
```

Quality checks:

```bash
npm run typecheck
npm run test:integration
```

DB-backed integration test (full path `HTTP -> service -> repository -> PostgreSQL`):

```bash
npm run migrate
DATABASE_URL=postgres://root:@localhost:55432/notifications npm run test:integration:db
```

If you changed DB auth settings or user before, recreate DB volume once:

```bash
docker compose down -v
docker compose up -d
```

## API

Supported channels: `email`, `sms`, `push`.

Supported notification types:
- `transactional_email`
- `marketing_email`
- `marketing_sms`
- `transactional_push`
- `marketing_push`

### Get preferences
`GET /users/:id/preferences`

### Update preferences
`POST /users/:id/preferences`

Example body:

```json
{
  "updates": [
    { "notificationType": "marketing_email", "channel": "email", "enabled": false }
  ],
  "quietHours": {
    "startLocal": "22:00",
    "endLocal": "08:00",
    "timezone": "Europe/Berlin"
  }
}
```

### Evaluate delivery
`POST /evaluate`

### API docs
- `GET /docs` - lightweight docs page
- `GET /openapi.json` - OpenAPI 3.0 spec

Example body:

```json
{
  "userId": "user-1",
  "notificationType": "marketing_email",
  "channel": "email",
  "region": "EU",
  "datetime": "2026-05-21T21:30:00Z"
}
```

Example response:

```json
{
  "decision": "deny",
  "reason": "blocked_by_global_policy"
}
```

## Production hardening ideas
- Integration tests with Testcontainers for real PostgreSQL lifecycle
- Metrics (allow/deny counters, latency histograms)
- Audit trail for preference changes
- AuthN/AuthZ + rate limiting

