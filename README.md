# Dunder Mifflin — B2B Paper Supply Chain & Live Shipment Tracking

An end-to-end B2B paper supply chain and real-time shipment tracking platform with role-based interfaces for **Customers**, **Admins**, and **Delivery Personnel**.

## Tech Stack

- **Frontend (`client/`):** React, Vite, TypeScript, Tailwind CSS, shadcn/ui, React Router, TanStack Query, Socket.IO Client, Recharts
- **Backend (`server/`):** Node.js, Express, TypeScript, MongoDB, Mongoose, Socket.IO, JWT, bcrypt, Zod
- **Architecture:** Modular monolith with separate `client/` and `server/` directories

## Project Structure

```text
.
├── client/                     # React + Vite + TypeScript frontend
│   ├── src/
│   │   ├── components/         # Shared & shadcn/ui components
│   │   ├── contexts/           # React contexts (Auth, Socket)
│   │   ├── hooks/              # Custom React hooks
│   │   ├── layouts/            # Role-based layouts (Customer, Admin, Delivery)
│   │   ├── lib/                # Utilities, API, QueryClient, Socket setup
│   │   ├── pages/              # Route pages organized by role
│   │   ├── services/           # API service modules
│   │   ├── types/              # TypeScript interfaces & types
│   │   ├── App.tsx             # Sign-in and role dashboards
│   │   └── main.tsx            # Entry point
│   ├── components.json         # shadcn/ui configuration
│   ├── tailwind.config.ts      # Tailwind CSS configuration
│   └── vite.config.ts          # Vite configuration
├── server/                     # Node.js + Express + TypeScript backend
│   ├── src/
│   │   ├── common/             # Shared middleware, types, and utilities
│   │   ├── config/             # Environment, database, and Socket.IO config
│   │   ├── modules/            # Domain modules
│   │   │   ├── auth/
│   │   │   ├── deliveries/
│   │   │   ├── inventory/
│   │   │   ├── orders/
│   │   │   ├── products/
│   │   │   ├── shipments/
│   │   │   └── suppliers/
│   │   ├── app.ts              # Express app setup
│   │   └── server.ts           # HTTP & Socket.IO server entry point
│   └── tsconfig.json
├── .env.example
├── .gitignore
└── package.json
```

## Getting Started

### 1. Environment Setup

Copy the example environment files and fill in your values:

- Copy `server/.env.example` to `server/.env`
- Copy `client/.env.example` to `client/.env`

(Or reference the root `.env.example` for all required variables.)

### 2. Install Dependencies

```bash
npm run install:all
```

### 3. Run Checkpoint 1

Use Node 22.13+ or Node 24. Start MongoDB locally or set MONGODB_URI in server/.env to a dedicated MongoDB database. For persistent sessions, set JWT_SECRET to a private random value of at least 32 characters. Without it, the server generates a new secret on each start.

Run **npm --prefix server run seed** once. Save the passwords printed for new accounts. Running the seed again leaves existing accounts unchanged.

| Role | Account |
| --- | --- |
| Admin | admin@dunder.test |
| Cedar Press | customer@dunder.test |
| Ink Works | ink@dunder.test |
| Ravi Kumar | delivery@dunder.test |
| Meera Shah | meera@dunder.test |

Open three independent tabs at http://localhost:5173 after starting the servers. Sign in as admin, Cedar Press and Ravi. Create a shipment for Cedar Press with a future ETA, then assign Ravi. In Ravi?s tab, start transit, report each city in sequence and confirm delivery. The other two tabs update automatically. ETA is the scheduled arrival in the viewer?s local time. Route progress measures completed legs. Arrival and delivery confirmation are separate events.

- Bengaluru central mill and warehouse ? Tumakuru ? Chitradurga ? Hubballi ? Belagavi ? Kolhapur ? Pune ? Mumbai warehouse
- Bengaluru central mill and warehouse ? Hosur ? Krishnagiri ? Vellore ? Kanchipuram ? Sriperumbudur warehouse (Chennai region)

Checkpoints are manually reported. The shared dispatch record supports logistics infrastructure (SDG 9), paper consignment traceability (SDG 12) and route coordination (SDG 13). The tracker does not measure emissions.

### Start both servers

```bash
npm run dev
```

- Frontend runs on `http://localhost:5173`
- Backend runs on `http://localhost:5000`

### 4. Available Scripts

| Command | Description |
|---|---|
| `npm run dev` | Run both client and server in development mode |
| `npm run dev:client` | Run Vite dev server |
| `npm run dev:server` | Run Express dev server with watch mode |
| `npm run build` | Build both server and client for production |
| `npm run typecheck` | Run TypeScript typechecking across server and client |

### Browser integration test

Run **npx playwright install chromium** and **npm test** from the root. The test starts a separate MongoDB process, Express on a temporary port and Vite on port 15173. The first run downloads MongoDB. Five isolated Chromium sessions exercise both routes, access controls, live updates, reconnect recovery, duplicate submissions and persisted history. The test database is discarded at exit.
