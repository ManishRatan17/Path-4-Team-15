# Dunder Mifflin — B2B Paper Supply Chain & Live Shipment Tracking

**Hackathon:** EXCEPTIONS 2026 · Path 4  
**Primary objective:** Build an end-to-end **real-time shipment tracking system** in which updates appear **without manually refreshing the page**.  
**Supporting pillars:** Inventory management, supplier reliability, distribution efficiency.  
**SDG alignment:** SDG 9, SDG 12, SDG 13.

## 1. Scope and guiding principle

This is a B2B paper supply platform, **not primarily an e-commerce store**. Paper ordering initiates a shipment; the centerpiece is shipment visibility from dispatch through delivery. A customer, an admin, and a delivery person use **one website with three role-based interfaces**, backed by a shared API and database.

Checkpoint 1 explicitly asks for a working real-time shipment tracker, end-to-end functionality, GitHub commits, and repository submission to coordinators. Other features below are proposed extensions, not confirmed future checkpoint requirements.

### Four pillars

1. **Shipment visibility (highest priority):** Tracking ID, live status, latest *reported* location, timestamped timeline, ETA, delay alerts, delivery confirmation.
2. **Inventory management:** Stock by GSM/size/unit, stock reservations, low-stock alerts, dispatch deductions, stock adjustments.
3. **Supplier reliability:** Supplier directory, expected vs actual inbound delivery dates, delay records, on-time delivery rate.
4. **Distribution efficiency:** Dispatch queues, delayed shipment identification, delivery lead time, transport mode and distance, operational summaries.

## 2. B2B paper catalogue

Based on the provided GSM chart:

| GSM | Category | Typical uses |
|---|---|---|
| 35–55 | Lightweight paper | Newspaper, tracing paper |
| 75–90 | Writing and notebook paper | Sketch pads, notebooks, stationery |
| 90–100 | Standard printing paper | Documents, printing |
| 120–140 | Brochure and poster paper | Posters, brochures, flyers |
| 210–300 | Art and cover paper | Magazine covers, promotional flyers |
| 350–450 | Cardstock and packaging paper | Business cards, invitations, packaging |

Each product variant should specify GSM, size (A4/A3/etc.), unit (ream/pack/carton/sheet), pack quantity, available stock, minimum order quantity, and optional sample price. **GSM measures mass per area, not exact thickness.**

Target customers include printing presses, publishers, stationery wholesalers, colleges, offices, and packaging businesses. For the MVP, use a simple bulk order form rather than quotation negotiation or online payments.

## 3. End-to-end flow

1. **Business customer** chooses paper variants and quantities, enters company/contact and delivery details, and places an order.
2. Backend validates and saves the order. The **admin dashboard receives a live `order:created` event**, without refreshing.
3. Admin accepts/rejects the order. On acceptance, inventory is checked and reserved where applicable.
4. Admin packs and dispatches the order; the system creates a **unique shipment tracking ID**.
5. Customer opens the tracking page; current state and history load from the API.
6. **Admin assigns the shipment to a delivery person**. The assigned delivery person updates shipment status, checkpoint location, ETA when permitted, and delivery exceptions. Backend persists each event and broadcasts it over Socket.IO.
7. **Customer, admin, and delivery person tracking pages update automatically**, without refreshing, whenever the delivery person submits an update.
8. If delayed, admin records an exception and revised ETA; customer sees the alert live. The shipment may later resume and be marked delivered.
9. Assigned delivery person confirms delivery (optionally with proof); completion is timestamped and performance metrics update.

One order and one shipment are sufficient for the MVP; model them separately to support split shipments later.

## 4. Customer interface

- B2B catalogue with GSM/size and bulk quantity selection.
- Simple checkout with company name, contact, destination, and delivery address.
- Order confirmation and order history.
- **Track by shipment ID** with current status, latest reported checkpoint, ETA, and timestamped progress timeline.
- Live status and exception updates with **no manual page refresh**.
- Clear reconnect/loading state if the live connection drops.

## 5. Admin interface

- Live new-order list and notification.
- Accept/reject orders; confirm stock availability.
- Create/dispatch shipments and assign tracking IDs.
- Update shipment status, reported location, ETA, and delivery confirmation.
- Record and resolve exceptions with reasons and timestamps.
- Inventory by GSM/size/unit, low-stock warnings, stock reservations and adjustments.
- Supplier profiles, inbound replenishment records, expected/actual delivery dates.
- Distribution summary: pending dispatches, in-transit shipments, delayed shipments, on-time deliveries.

## 6. Delivery person interface and role-based access

**Delivery person is the third role** alongside customer and admin. Use one responsive website with distinct authorized routes; do not build three independent apps.

### Role and permission matrix

| Action | Customer | Admin | Delivery person |
|---|---|---|---|
| Browse paper catalogue / place own B2B order | Yes | Optional | No |
| Track own shipments | Yes | All shipments | Assigned shipments only |
| View all incoming orders | No | Yes | No |
| Manage inventory and suppliers | No | Yes | No |
| Create shipment and assign delivery person | No | Yes | No |
| Update dispatch / shipment status | No | Yes | Assigned shipments, allowed transitions only |
| Report checkpoint location and delay | No | Yes | Assigned shipments only |
| Confirm delivery | No | Yes (override with audit) | Assigned shipments only |
| View business-wide analytics | No | Yes | No |

### Delivery person dashboard (mobile-friendly web interface)

- Secure sign-in; display **My Assigned Deliveries** with tracking ID, destination, recipient contact when necessary, current status, and ETA.
- Open a shipment to see its timeline, delivery instructions, and latest reported location.
- Tap **Picked Up / In Transit / Reached Checkpoint / Out for Delivery / Delivered** as appropriate; require server validation of transitions.
- Submit checkpoint city or location and optional notes; do **not** claim continuous GPS tracking from manual entries.
- Report exceptions such as breakdown, traffic, weather, or customer unavailable; show active and resolved incidents.
- Confirm delivery with a timestamp; optional recipient name or proof-of-delivery image in later phases.
- Show clear network failure and retry states; never indicate a status was saved until the server confirms it.

### Assignment rules

- Admin assigns or reassigns a shipment to a registered delivery person; record assignment history and timestamps.
- The server checks the authenticated delivery person's identity and current assignment on **every mutation and Socket.IO room join**.
- On reassignment, revoke previous person's access and notify the new assignee in real time.
- Admin can see all shipments and override status with an audit entry; customers only see their own tracking data.
- For the hackathon, manual location updates are sufficient. **Automatic GPS is optional** and would require explicit location permission, a live data source, and privacy controls.

## 7. Shipment tracking: core technical contract

### Status progression

`ORDER_PLACED → CONFIRMED → PACKED → DISPATCHED → IN_TRANSIT → OUT_FOR_DELIVERY → DELIVERED`

`DELAYED` is best modeled as an **exception flag/state alongside the shipment lifecycle**, so the shipment can remain in transit while a delay is active. Cancellations and returns can be added later.

### Every shipment event records

- Shipment ID and event ID
- Status and/or exception type
- Latest **reported** checkpoint location (if available)
- Event timestamp (UTC)
- Actor or source
- Optional note, ETA change, and resolution

### No-refresh guarantee

- React loads initial state through REST.
- Socket.IO client subscribes to authorized shipment-specific rooms.
- Backend **writes to MongoDB first**, then emits `shipment:updated` / `shipment:exception`.
- Client merges updates idempotently, ordered by event version or sequence.
- On reconnection, client **refetches** the authoritative state and missed history. Never rely solely on ephemeral socket events.
- New orders, relevant stock changes, and dashboard metrics should likewise synchronize automatically.
- Avoid promising actual vehicle GPS movement: without a GPS source, location is the **latest manually reported checkpoint**, not continuous positioning.

### Demonstration acceptance test

Open **three browser sessions**: customer tracking, admin dashboard, and delivery person dashboard. Admin assigns a shipment; the delivery person sees it without refreshing. The delivery person updates status and checkpoint location; **both customer and admin see the update without reloading**. Repeat for delay and resolution. Reload once afterward to prove database persistence.

## 8. Suggested architecture

**Frontend:** React + Vite + Tailwind CSS, one app with customer/admin/delivery/delivery routes.  
**Backend:** Node.js + Express REST API + Socket.IO.  
**Database:** MongoDB Atlas + Mongoose.  
**Hosting (optional for demo):** Vercel frontend, persistent Node hosting for Socket.IO backend (e.g., Render, subject to availability).  
**Version control:** Git + GitHub.

```text
shipment-tracker/
├── client/src/
│   ├── pages/CustomerCatalog.jsx
│   ├── pages/OrderHistory.jsx
│   ├── pages/TrackShipment.jsx
│   ├── pages/AdminDashboard.jsx
│   ├── pages/DeliveryDashboard.jsx
│   ├── pages/AssignedShipment.jsx
│   ├── pages/Inventory.jsx
│   └── components/
├── server/src/
│   ├── models/       # User, Assignment, Product, Order, Shipment, Supplier, Inventory, Exception
│   ├── routes/
│   ├── controllers/
│   ├── services/     # shipment transitions, stock reservations
│   ├── middleware/   # authentication, authorization, validation
│   └── socket.js
└── README.md
```

### Main entities

- `ProductVariant`: name, GSM, size, unit, packQuantity, MOQ, samplePrice.
- `Inventory`: productVariantId, onHand, reserved, reorderThreshold.
- `Order`: company/customer, lines, quantities, delivery address, status, timestamps.
- `Shipment`: orderId, trackingId (unique), assignedDeliveryPersonId, currentStatus, reportedLocation, ETA, version.
- `User`: name, role (`CUSTOMER`, `ADMIN`, `DELIVERY`), hashedPassword, companyId when relevant.
- `DeliveryAssignment`: shipmentId, deliveryPersonId, assignedBy, assignedAt, revokedAt, assignmentStatus.
- `ShipmentEvent`: shipmentId, sequence, status, location, timestamp, actor, note.
- `ShipmentException`: shipmentId, reason, openedAt, resolvedAt, revisedETA.
- `Supplier`: name, products supplied, inbound delivery records.

### Example REST API

| Method | Route | Use |
|---|---|---|
| GET | `/api/products` | Catalogue |
| POST | `/api/orders` | Place B2B order |
| GET | `/api/orders` | Admin order queue (protected) |
| PATCH | `/api/orders/:id` | Accept/reject order (protected) |
| POST | `/api/shipments` | Dispatch/create shipment (protected) |
| GET | `/api/shipments/:trackingId` | Tracking details, appropriately scoped |
| PATCH | `/api/shipments/:id/status` | Update status/location/ETA (protected) |
| POST | `/api/shipments/:id/exceptions` | Report delay (protected) |
| PATCH | `/api/exceptions/:id` | Resolve delay (protected) |
| GET | `/api/inventory` | Stock levels (protected) |
| GET | `/api/delivery/assignments` | My assigned shipments (delivery role) |
| PATCH | `/api/shipments/:id/assign` | Assign/reassign delivery person (admin) |
| POST | `/api/delivery/shipments/:id/checkpoints` | Record location/status event (assigned delivery person) |
| POST | `/api/delivery/shipments/:id/confirm` | Confirm delivery (assigned delivery person) |

### Example Socket.IO events

- `order:created` → admin order queue
- `order:updated` → customer/admin/delivery order status
- `shipment:updated` → tracking page and dashboard
- `shipment:exception` → delay alert and dashboard
- `inventory:updated` → admin inventory panel
- `shipment:assigned` → assigned delivery person dashboard
- `shipment:delivered` → customer/admin/delivery delivery confirmation

**Security:** Use JWT/session authentication with server-side role-based authorization and assignment ownership checks. Admin mutation APIs must be protected by server-side authorization; hiding admin UI alone is insufficient. Never expose other businesses' private order details through public sockets. Use input validation and restricted room membership. For hackathon demo accounts, avoid storing passwords in source code.

## 9. SDG integration and measurable evidence

### SDG 12 — Responsible Consumption and Production

**Features:** Inventory visibility, reservations, low-stock alerts, replenishment tracking, fewer avoidable duplicate orders.  
**Possible metrics:** Stockouts, overstock quantity, fulfilled quantity, stock adjustment history.  
**Honesty:** These are operational indicators; do not claim actual paper waste reductions without baseline measurements.

### SDG 13 — Climate Action

**Features:** Transport mode and distance records, identification of unnecessary/duplicate dispatches, optional consolidated shipment reporting.  
**Possible metrics:** Kilometres shipped, shipment count, **estimated** CO₂e = distance × applicable emission factor × relevant load/vehicle assumptions.  
**Honesty:** Use documented factors and assumptions; do not claim measured carbon reductions from an estimate.

### SDG 9 — Industry, Innovation and Infrastructure

**Features:** Digitized order-to-shipment operations, real-time tracking, audit trail, resilient reconnect/synchronization.  
**Possible metrics:** Time from backend update to UI visibility, percentage of shipments with tracking history, service uptime in test period.

**Project rule:** Every new major feature should state which of the four pillars it serves, which SDG(s) it supports, and what evidence can substantiate the claim.

## 10. Build priority and checkpoint plan

### Checkpoint 1 — Must work today

- [ ] React customer tracking page and admin dashboard
- [ ] Shipment creation and unique tracking ID
- [ ] REST fetch and persistent MongoDB storage
- [ ] Admin status and location checkpoint update
- [ ] Socket.IO automatic customer update **without refresh**
- [ ] Timestamped shipment history
- [ ] End-to-end test in two browser windows
- [ ] Git commit, GitHub push, and share repository via coordinator form

If time permits, add a **minimal B2B order form** that generates a shipment via admin acceptance; do not let catalogue polish delay the core tracker.

### Next enhancements (subject to future memos)

- [ ] Full six-category GSM catalogue and bulk ordering
- [ ] Inventory reservations and low-stock alerts
- [ ] Supplier reliability tracking
- [ ] Exception reporting, revised ETA, and resolution
- [ ] Distribution analytics and SDG evidence dashboard
- [ ] Better authentication, testing, deployment and UX

### Avoid until required

Payments, full ERP, complex quotations, continuous GPS tracking without GPS hardware/data, AI agents, ML delay prediction, and unverified route optimization claims.

## 11. Judge demonstration script

1. Explain the business: Dunder Mifflin supplies bulk paper to other businesses.
2. Show a shipment and tracking ID (optionally create it from a B2B order).
3. Open customer tracking and admin dashboard in separate windows.
4. Update status to `IN_TRANSIT` and reported location from admin.
5. Point out that customer tracking updates **immediately without refreshing**.
6. Record a delay and revised ETA; show the live customer alert.
7. Resolve the delay, mark delivered, and display full history.
8. Show inventory/supplier/distribution views if implemented, and explain SDG 9/12/13 metrics honestly.
9. Show GitHub repository and working end-to-end flow.

## 12. Definition of done

The project succeeds at Checkpoint 1 when a shipment can be created, retrieved, updated, tracked in real time from another connected client **without any page refresh**, and its event history remains correct after reload. The code must be pushed to GitHub and shared as required.

**Non-negotiable priority: LIVE SHIPMENT TRACKING FIRST.** B2B ordering, inventory, supplier management, distribution efficiency, and SDG reporting support this central goal.


## 13. Delivery-person implementation sequence (latest update)

1. Add `DELIVERY` role and a seeded demo delivery-person account; implement authentication and protected routes.
2. Add `assignedDeliveryPersonId` to shipments, plus assignment audit records.
3. Build admin **Assign Delivery Person** control.
4. Build **My Assigned Deliveries** page optimized for phone screens.
5. Implement authorized status and checkpoint updates with timestamped history.
6. After each successful database write, emit the event to the correct shipment room and admin dashboard.
7. Refetch after reconnect to recover missed events; show a connection indicator.
8. Demonstrate three windows: delivery person submits **Reached Pune** → customer and admin update automatically with **zero manual refresh**.

### Final priorities and trade-offs

**Non-negotiable Checkpoint 1:** working end-to-end live shipment tracker, persisted updates, GitHub push and coordinator submission. If time is short, start with a seeded shipment and three demo accounts, then add catalogue/order entry.

**Strong hackathon addition:** delivery-person role, assignment, and checkpoint reporting.

**Supporting roadmap:** six GSM product categories, B2B bulk orders, inventory, supplier reliability, distribution efficiency, and evidence-based SDG 9/12/13 indicators.

**Avoid claiming:** continuous GPS tracking, automatic emissions reduction, AI predictions, or verified sustainability outcomes without real implementation and supporting measurements.
