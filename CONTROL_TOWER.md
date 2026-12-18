# Checkpoint 4 ? Control Tower

Sign in as an admin at http://localhost:5173/admin#tower. The tower uses the main database. Opening Procurement from a tower card selects operational records. Synthetic procurement has its own stock and capacity checks.

## Walkthrough

1. Open Overview. Check each warehouse's committed weight and edit the limits to reflect actual storage. Defaults are planning assumptions of 3,000,000 kg equivalent at the mill and 1,000,000 at each regional site.
2. Under Stock & actions, review forecast shortages and open supply. Approving a transfer creates a CP2 shipment. Assign it in Shipments and confirm receipt there. Manufacturing reserves ingredients and space for output. Finish the batch under Procurement. Procurement approvals create an approved purchase order. Receive and inspect it there.
3. Place a customer order and leave it pending. In Planner select the order, set truck costs and optionally enter a deadline. Compare plans. An assigned driver with a compatible remaining route may be cheaper than dispatching another vehicle.
4. Change the scenario, compare again, then reset. Demand scales the forecast and raw usage, supplier delay extends expected lead time, a shortage makes the selected site's stock unavailable and unavailable drivers are excluded. Existing customer quantities and historical records stay fixed. Scenario results are temporary.
5. Approve the baseline allocation and enter a reason. Check Decisions for the result and Fleet for the truck after dispatch. Delivery still requires the driver.

## Capacity and forecasting

A ream weighs 500 ? nominal sheet area in square metres ? GSM ? 1,000 kg. A3, A4 and A5 areas are 1/8, 1/16 and 1/32 square metre. For planning, 1 L or 1 piece counts as 1 kg equivalent. These conversions estimate weight and do not measure physical volume. Held quantities are part of occupied stock. Uninspected and outstanding purchase quantities, inbound transfers and reserved batch yields commit additional space. No credit is given for future consumption. Capacity writes share a MongoDB transaction fence across SKUs. Utilization at 90% or more is flagged.

Finished goods use CP2 demand and reorder points. More than 28 days of additional cover above reorder is flagged as overstock. Material targets add the configured minimum to the larger of planned ingredient requirements and 14-day average usage over supplier lead time. Over three times the positive target is flagged. Open supply suppresses duplicate recommendations. Supplier transit is unknown because CP3 has no supplier dispatch event. Incoming includes goods awaiting inspection.

## Estimated savings

The optimizer evaluates the existing nearest-site and Bengaluru fallback policy per pending order. It compares drivers using remaining OSRM route distance, truck-adjusted travel time and existing stop constraints. Cost is km ? fuel price / km per litre + hours ? hourly vehicle rate + new dispatches ? dispatch cost. Candidate ranking uses incremental cost. Reports compare the original feasible separate vehicle and proposed plan, including the unchanged remaining trip in both totals. Already incurred dispatch fees are excluded. Percentage saved is (before ? after) / before ? 100 and is undefined for zero baseline. No separate feasible trip means no savings estimate. No claims of realized savings are made.

The planner uses the existing insertion heuristic, not a global fleet-wide solver. Unverified routes are excluded. Run another comparison if stock or trip conditions change. Preview requests do not save plans. Decisions recheck current inputs, and the dashboard shows the latest 30 audit records.

## Tests

Run `npm test` for the MongoDB replica-set and Chromium workflow including the tower. `npm run test:procurement` exercises the isolated synthetic database. Route fixtures keep automated checks reproducible without depending on public routing availability.
