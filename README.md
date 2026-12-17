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

## Checkpoint 2 - Inventory Predictor

Sign in as admin and select **Inventory**. The seed command adds four simulated products and 14 days of sample sales without resetting existing products. To use real records, add a new size/GSM combination and record external receipts and local customer sales in reams. Avoid seeding a production database.

1. Choose Mumbai and A4 80 GSM. Review available stock, demand, safety stock and the proposed quantity.
2. Approve the Bengaluru transfer and assign a delivery person. Approval reserves stock at the mill.
3. Start transit in the delivery tab. Select the transfer by ID if another shipment is open. Dispatch removes mill stock. Mark every city reached, then confirm delivery.
4. As admin, open the transfer and confirm warehouse receipt after counting the paper. This credits Mumbai and clears the incoming balance. A second admin tab can follow the updates live.

Customer shipments can carry a paper product and quantity. These count as Bengaluru demand on dispatch. Tracking-only shipments retain Checkpoint 1 behavior and have no inventory effect. Local sales debit the selected warehouse. Never enter a dispatched customer order again as a local sale.

### Forecast assumptions

- Daily demand uses IST calendar dates through today, including zero-sale days since opening. The forecast averages the trailing 7- and 14-day means and flags shorter histories. Zero demand produces no stockout date.
- Lead times are five days for mill supply, three to Mumbai and two to Sriperumbudur. Safety stock is two days of demand. The reorder point is rounded-up lead demand plus safety stock.
- Coverage and risk use available stock before receipts. A critical alert means stock may run out within lead time. Incoming includes in-transit stock and reduces ordering needs. One open transfer per destination and product prevents duplicate orders.
- The target adds seven days of sales beyond lead time and safety stock. Bengaluru transfers are capped at the mill surplus above its own reorder point. External receipts must be recorded manually.
- One product document contains its append-only ledger and stock-linked shipments. MongoDB optimistic concurrency protects each write on standalone deployments. At larger volumes, move historical records to an archive with balance snapshots before approaching MongoDB's document size limit.

Run **npm test** to exercise both checkpoints against an isolated MongoDB instance and Chromium. The inventory checks include concurrent submissions, stock conservation, access controls, receipt gating, customer demand and live alerts.
