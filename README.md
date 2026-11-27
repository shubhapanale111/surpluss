# Surpluss Webhook Processor

Scaffold:
- `backend/`: NestJS + TypeScript API and worker runtime
- `frontend/`: React + Vite + TypeScript
- PostgreSQL + Prisma
- Docker Compose PostgreSQL service

## Local setup

1. Copy `.env.example` to `backend/.env` and adjust credentials if needed.
2. Start PostgreSQL: `docker compose up -d postgres`
3. In `backend/`, set `DATABASE_URL` in `.env`, then run:
   - `npx prisma migrate dev --name init`
   - `npm run start:dev`
4. Start the frontend: `cd frontend && npm run dev`.

The frontend calls the API through `/api`. Vite proxies these requests to
`http://localhost:3000`, so start the backend on port 3000 when developing
locally.

Webhook events can be accepted by the API, but they will not be processed until polling is added. The worker services are intentionally excluded for now.

## Run with Docker

Run `docker compose up --build` to start PostgreSQL, the API, workers, and the
frontend. The migration service runs once before the API starts. Open the
frontend at `http://localhost:3001`; its Nginx server proxies `/api` requests
to the API over the Docker network.
