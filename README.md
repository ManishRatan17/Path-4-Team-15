# Dunder Mifflin — B2B Paper Supply Chain & Live Shipment Tracking

An end-to-end B2B paper supply chain and real-time shipment tracking platform with role-based interfaces for **Customers**, **Admins**, and **Delivery Personnel**.

## Checkpoint 3

Open **Admin → Procurement** for raw materials, supplier offers, inspections, payments, scorecards and mill production. See the [isolated demo and model guide](PROCUREMENT.md) for setup, the walkthrough and test commands.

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

### Route-aware assignment

Select a driver in Admin → Orders. Assignments are serialized per driver across COD orders, transfers and manual shipments. When a driver already has a GPS trip, the server projects the new pickup and delivery onto the remaining route, preserves existing stop order and compares both OSRM driving plans. Manual trips stay exclusive because checkpoint reports cannot establish the truck's current position.

Configure MAX_DETOUR_KM (15), MAX_DETOUR_MINUTES (30) and VEHICLE_CAPACITY_REAMS (1000) in server/.env. Driver profiles can override capacity with driver.capacityReams. The optional delivery deadline uses the administrator's local time and is checked against projected simulated arrival. Detour limits apply per insertion. Pre-dispatch ETAs assume immediate departure. Unscheduled waits for dispatch and handoff have no predictable duration.

Select a shared truck on Live Fleet to see remaining stops and open individual tracking pages. On a shared GPS trip, the admin marks each parcel Ready for Dispatch. In Assigned shipments → Next stops, the assigned driver opens the current collection and selects Confirm pickup. This records dispatch and deducts inventory once. The admin can also confirm dispatch. At each drop-off, the driver opens the corresponding shipment and selects Confirm delivery. Only dispatched parcels are treated as on board. The truck waits at each delivery until the assigned driver confirms that order.

### Switching the local demo to Atlas

Stop API writers first and leave the local replica running. Put the Atlas SRV URI with the destination database name in server/.env. If Node cannot resolve SRV records, set MONGODB_DNS_SERVERS there to a comma-separated list of trusted DNS servers. Run `npm run db:atlas` from the root. This copies the six local application collections in a transaction, refuses to merge divergent records, verifies the copy, then disables the local URI override. Restart the backend to use Atlas. Local data remains in place. Keep both environment files private.

Use Node 22.13+ or Node 24. Run **npm run db:local** from the root for a persistent development replica set. Set MONGODB_URI in server/.env.local to the URI printed by that command or configure a replica set or Atlas database in server/.env. Environment variables override both files. Local overrides are skipped when NODE_ENV=production is exported. For persistent sessions, set JWT_SECRET to a private random value of at least 32 characters. Without it, the server generates a new secret on each start.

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

Run **npx playwright install chromium** and **npm test** from the root. The test starts a separate MongoDB process, Express on a temporary port and Vite on port 15173. The first run downloads MongoDB. Isolated Chromium sessions exercise both routes, access controls, live updates, reconnect recovery, duplicate submissions and persisted history. The test database is discarded at exit.

## Checkpoint 2 - Inventory Predictor

Sign in as admin and select **Inventory**. The seed command adds five simulated products and 14 days of sample sales without resetting existing products. To use real records, add a new size/GSM combination and record external receipts and local customer sales in reams. Avoid seeding a production database.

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
- One product document contains its append-only ledger and stock-linked shipments. MongoDB transactions and product versions protect writes. At larger volumes, move historical records to an archive with balance snapshots before approaching MongoDB's document size limit.

Run **npm test** to exercise both checkpoints against an isolated MongoDB instance and Chromium. The inventory checks include concurrent submissions, stock conservation, access controls, receipt gating, customer demand and live alerts.

## B2B paper orders

- Customers open **Shop**, enter their six-digit delivery PIN, select reams and enter contact and address details, and place a cash-on-delivery order. MongoDB stores the cart per customer across sessions. The delivery PIN stays in the browser tab. **Orders** shows status and links to tracking after assignment.
- Admins receive a live pending count under **Orders**. Select a driver and, if routing is unavailable, a future ETA to accept and create one shipment for the entire cart. Rejecting a pending order releases all its reservations. Assigned drivers see the delivery address and COD amount on the tracking page.
- **Inventory** lets admins set an integer INR price per ream for each product. Set actual prices before commercial use. Until configured, illustrative prices equal rounded GSM times 7 for A3, 3.5 for A4 or 2 for A5. Checkout verifies the quoted prices and saves an immutable line total breakdown.
- All cart lines reserve stock at the selected warehouse. Admin dispatch consumes the reservation and records demand once at that warehouse. These orders use the existing shipment schema embedded on the order and share the tracking API. They do not represent transfers to destination warehouse stock.
- Checkout, reservation, release, cancellation, transfer and dispatch use MongoDB transactions with snapshot reads and majority writes. The server emits Socket.IO changes after commit. A standalone mongod is rejected at startup.
### Automatic fulfillment

The API uses the offline india-post-pincode dataset and straight-line distance from the delivery PIN centroid to approximate warehouse coordinates. The Chennai warehouse is in Sriperumbudur. PINs without usable coordinates are rejected. The server chooses the nearest warehouse if it can cover every line, then checks Bengaluru as the only fallback. The shop displays the maximum available at one eligible warehouse. Orders are never split. No delivery address is sent to an external service.

Try PIN 380001 (Ahmedabad) and 10 reams of A4 75 GSM. The simulated opening balance allows Mumbai to supply 350 reams. Try 351 for Bengaluru fallback, or more than 2200 for Out of Stock on fresh seed data.

1. Customers see **Order Placed** after checkout. Admin accepts and assigns a driver to mark it **Confirmed**.
2. Admin opens **Track shipment**, starts **Processing**, marks **Ready for Dispatch**, then confirms **Dispatched**.
3. For new shop orders the server starts **Simulated GPS** at dispatch. The assigned driver, customer and admin can follow the map. The server reports **In Transit**, checkpoint arrivals, **Out for Delivery**. At the destination the assigned driver must click **Confirm delivery** to mark the order **Delivered**. The server uses OSRM geometry and OpenStreetMap city and town nodes from Overpass to identify route checkpoints. Discovery sends rounded route bounds to the [Private.coffee Overpass service](https://wiki.openstreetmap.org/wiki/Overpass_API#Instances_with_global_data_coverage). Set OVERPASS_URL to override the interpreter endpoint. The first request after seven days refreshes the cache. During an outage the server retains successful results for up to 30 days, backs off for 15 minutes after a failure and uses road distance markers for gaps between verified places. GPS routes have three intermediate checkpoints plus one more per 125 km, up to 15 intermediate points. These distance markers add no dwell time. Existing pending and active routes with fewer than three intermediate checkpoints are queued for upgrade on startup. Shared trips keep their pickup and delivery sequence separate from city progress.
4. The existing manual shipment and inter-warehouse transfer flows keep their original checkpoints and receipt behavior.

- The root **npm test** workflow includes ordering, stock races, customer isolation, COD validation, acceptance, rejection, tracking and recovery on an isolated database.

### Simulated GPS for new web orders

The delivery PIN sets the default map centre. Click the checkout map to refine the delivery point near that PIN. The warehouse allocation still uses the PIN. The server queues a road route after checkout. The OSRM driving service receives warehouse, intermediate stop and delivery coordinates. Names, addresses and order IDs are excluded. The map uses React Leaflet and OpenStreetMap tiles, which require internet access.

The pending order displays a preview. After assignment, open **Track shipment**. The simulator interpolates each truck's location on its OSRM road geometry every two seconds. Admins can open **Live Fleet → Fleet Simulation Controls** to select 1× (default), 10×, 60× or 100×, or pause and resume all simulated loads. Manual checkpoint shipments are unaffected.

The fleet clock in MongoDB accumulates elapsed real time multiplied by the active speed. A running fleet catches up after downtime, while paused time adds no distance. Each trip starts at its own dispatch time and includes simulated dwell at scheduled stops. **Simulated ETA** uses the trip clock. **Demo finish** projects when the truck will reach the destination on the real clock at the current rate. It is unavailable while paused. Order events and driver confirmation use real timestamps.

 The initial ETA uses OSRM distance and duration with TRUCK_SPEED_FACTOR (default 0.85). Add ETA_STOP_MINUTES (default 10) for each remaining intermediate city. Percentage markers add no delay. Live distance and speed update on each fix. Every ETA_INTERVAL_SECONDS of simulated time (30–60, default 30), the server blends 60% of validated speed over up to five intervals with 40% of the adjusted route speed, then averages that result with the previous estimate’s speed to reduce jitter. It divides remaining distance by this speed and adds remaining stop time. Arrival updates immediately at the destination. The stored OSRM route is reused throughout the run. Before dispatch the preview assumes departure at the displayed time. Assignment and dispatch recalculate it. Set TRUCK_SPEED_KPH (1–120, default 50) as the fallback when there is no reliable route speed. Manual shipments retain their scheduled ETA. No device location or proof of delivery is collected. GPS stops at the destination. Only the assigned driver can confirm the handoff. The server records their user ID and confirmation time.

MongoDB stores the route, progress, coordinate log, checkpoints and next scheduled fix. After downtime the server resumes at the next sample. A version and due-time check prevents double advancement. A route fetch has a 30-second lease. If OSRM fails the route retries after one minute and movement waits for road geometry. Existing historical orders and manual warehouse shipments are preserved.

Configure OSRM_URL in server/.env for a dedicated OSRM server. The default is the public demo endpoint. Set GPS_INTERVAL_MS between 500 and 60000 to adjust the GPS sampling interval independently of playback speed. The normal browser test uses an isolated routing fixture. Set LIVE_OSRM=1 when running npm test to verify with the actual routing service. GET /api/orders/:id/route returns geometry only for the owning customer, assigned driver or admin.

## Database and API

One Mongoose connection serves all modules. The local helper starts a loopback-only, unauthenticated single-node MongoDB replica set with persistent files under LOCALAPPDATA/DunderMifflinReplica on Windows or ~/DunderMifflinReplica elsewhere. Run **npm run db:local** after reboot before **npm run dev**. It can download the MongoDB binary on first use. Use an authenticated replica set with backups in production. Do not commit environment files.

Startup and seeding initialize indexes and run the same repeatable migration. Before migrating an existing deployment, pause writers and back up the database. Restore a standalone database to a replica set before starting this version. The migration fills missing product prices, derives all three warehouse balances from existing movements, initializes warehouse metadata and driver profiles, and recovers interrupted historical orders. It preserves existing IDs and shipments. No default orders or sales are created at startup.

Products contain warehouse inventory and stock movements. User documents contain driver profiles. Order items belong to their order. All shipments use the same schema, including embedded tracking history, whether owned by an order, a transfer product or the original standalone shipment collection. The shipment API combines them without copying records.

All routes below are relative to /api and require a bearer JWT (except POST /auth/login). Admin manages master data. Stock movements and tracking history are append-only. Deletion archives, cancels or releases stock so audit records remain available.

| Resource | Operations |
|---|---|
| /users, /drivers | Admin GET list or /:id, POST, PATCH /:id, DELETE /:id to disable. Driver profiles use delivery accounts. |
| /warehouses | Admin GET list or /:id, POST to enable a configured site, PATCH /:id to edit name, latitude, longitude or lead days, DELETE /:id to retire an empty regional site. |
| /products | Admin GET list or /:sku, POST size, gsm and price, PATCH /:sku to change price or restore, DELETE /:sku to archive an unused product. |
| /inventory | Admin GET stock and forecasts, POST create, supply, sale or approve. GET /:sku/:site reads balances. PATCH sets counted onHand and DELETE sets it to zero. Both require version and a new UUID requestId. GET /movements/:sku returns the audit log. |
| /cart | Customer GET, PUT an items object keyed by SKU, DELETE to clear. Checkout clears the saved cart in the reservation transaction. |
| /orders | Customer GET /catalog with optional pin and POST checkout. GET list or /:id is scoped by account. Admin PATCH /:id accepts or rejects. DELETE /:id cancels a pending order or allows admin cancellation before dispatch. |
| /shipments | Scoped GET list or /:id, admin POST, role-specific PATCH /:id actions. Admin DELETE /:id cancels an undispatched standalone or transfer shipment. Cancel an order shipment through its order. |

Run **npm test** for the isolated replica-set browser workflow, rollback injection, simultaneous orders, cart reload, access checks, cancellation, migration replay and database reconnect.
