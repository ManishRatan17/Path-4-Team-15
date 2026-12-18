# Checkpoint 3 · Procurement and manufacturing

Open **Admin → Procurement**. Supplier offers reference raw materials. Only completing a production batch creates finished paper inventory. All procurement reads and actions require an admin JWT.

## Synthetic records in the main admin portal

Use Node.js and Python 3.11+ from the repository root. Install the project's npm dependencies first. Python uses only the standard library to generate the dataset. Training also requires scikit-learn. The checked-in model already supports local inference.

```sh
npm run procurement:seed
npm run dev
```

Open http://localhost:5173 and sign in with your usual admin credentials. Choose **Procurement**. When linked, the **Records** filter defaults to synthetic data. Switch to **Operational records** to work with normal inventory and balances. Both sets use the main application's JWT and administrator permissions. No separate page or login is needed.

Seeding links the local replica on port 27138 and its dedicated `dunder_procurement_demo` database via `PROCUREMENT_SYNTHETIC_URI` in server/.env.local. The main MONGODB_URI stays unchanged. Startup with npm run dev checks the local replica when configured. Restart the backend after first linking. Removing the optional setting disables synthetic access. To link an already seeded database use `node tools/procurement.mjs connect`. The importer checks database ownership before writing, requires synthetic records and refuses to initialize an unowned nonempty database. Repeated seeding leaves existing records unchanged. Generated files under server/.procurement-demo.json are ignored by git. Use CP3_PYTHON to specify a Python executable for the scripts if needed.

To reproduce the supplied training snapshot, use the following seed options on first setup. Without an explicit date, generation ends on the current UTC date.

```sh
npm run procurement:seed -- --seed 42 --suppliers 20 --orders 1500 --months 12 --as-of 2026-12-18
```

Stop the backend before resetting the synthetic dataset. This explicitly replaces synthetic procurement records, reservations, formulas, batch history and payment entries in the marked demo database. The same transaction removes finished output from those synthetic batches. Reset fails if removing it would leave insufficient stock for existing reservations or orders. It leaves users, products, other finished-stock movements, shipments and customer orders intact. It is a procurement dataset reset, not a full application reset.

```sh
npm run procurement:reset -- --confirm-demo --seed 42 --suppliers 20 --orders 1500 --months 12
```

## Walkthrough

1. **Overview** shows drafts, unfulfilled POs, inspections awaiting review, accepted invoices less payments, shortages, monthly performance and supplier delivery alerts. Select a KPI or alert to filter its records.
2. **Materials** defines whole base units, reference prices and a minimum for each warehouse. Choose grams or millilitres for finer quantities. Units are fixed after creation. **Suppliers** records contacts and material offers with price, lead days, minimum order and current available capacity. Update availability here when a supplier replenishes. Unused entries can be removed. Existing references require deactivation.
3. **Scorecard** displays supplier comparisons and trends for closed orders. Choose bleached hardwood pulp and enter a quantity. Choose an offer and create a draft for Bengaluru. Each PO covers one supplier, one material and one delivery site. Confirm the order in a separate admin approval step. Approval consumes supplier availability. Cancellation restores the unfilled quantity.
4. **Purchase orders** records deliveries by delivery note. For example, receive 60 units on a 100-unit order. No stock is added at this point. Inspect 55 accepted, 4 rejected and 1 damaged. The mill gains 55 units. Receive and inspect the remaining 40, or choose **Close short** with a reason once all received units have been inspected. This records under-fulfillment in the scorecard. Cancellation preserves existing balances and accepted stock. Payment records use a unique reference and cannot exceed the accepted quantity times unit price less prior payments. No money moves through the application.
5. **Manufacturing** shows the mill's existing demand prediction for each SKU. Define a BOM for A4-75, for example 2 kg of pulp per ream. Reserve 20 reams of production. A batch snapshots the BOM. Completing it uses 40 kg plus any separately recorded additional waste, releases the reservation and posts 20 reams to the Bengaluru product ledger. Releasing an unfinished batch returns its inputs. Production does not count as customer demand.
6. **Ledger** shows signed raw-stock and reservation changes, actors and references. Warehouse holds can be released in Materials. Check finished output under **Inventory**. The store, inventory predictor and orders use this same product balance.

## Scoring and risk

The supplier score averages the following ratios across closed POs. Per-order ratios avoid adding kilograms and litres together. Cancellations and open orders are excluded. Scores reflect the current material price benchmarks.

| Component | Weight | Calculation |
| --- | ---: | --- |
| On time | 35% | Last delivery received by the promised deadline |
| Quality | 30% | Accepted / received |
| Fulfillment | 20% | Received / ordered |
| Price | 15% | Reference price / ordered unit price, capped at 100% |

Recommendations require active offers with sufficient availability for the requested quantity or supplier minimum, whichever is higher. They weight reliability 45%, price 30%, lead time 15% and capacity 10%. An unrated supplier receives 50 for the reliability term. Recommendations do not create or approve orders automatically.

```sh
python -m pip install -r tools/requirements-procurement.txt
npm run procurement:train -- --as-of 2026-12-18 --seed 42
```

Training writes server/src/modules/procurement/late-model.json. Rebuild and restart the backend to load a new model. The deterministic generator varies supplier quality, delay, partial delivery, pricing, quantity, due-date slack and season. The target is whether the final receipt was late. Features are the smoothed prior supplier late rate, lead days, promised slack, log order quantity and June–September indicator. Only outcomes closed strictly before the historical approval contribute to its prior rate. Chronological boundaries are at the 70th and 85th percentiles of approval dates. Orders unresolved at each split boundary are purged. Scaling and fitting use training data only.

The model version, split dates, sample counts and metrics are stored with the coefficients. Arrows show the direction of the largest standardized logistic contributions. These are associations on synthetic data. There is no demonstrated real-world predictive accuracy. Node uses this model only for synthetic records. Operational databases and missing or invalid models use the labeled rule based on historical lateness, schedule slack and season. No Python service, subscription or external AI API runs in production.

## API and verification

GET /api/procurement returns dashboard data. Supported query parameters include page, search, status, material, quantity and ledger. POST /api/procurement accepts a UUID key and a strict command. Reuse a key only for an identical retry by the same actor. Commands, inventory changes, payments and idempotency records commit in a MongoDB replica-set transaction. Amounts are integer paise in the API. The UI uses rupees. The command schemas are in server/src/modules/procurement/commands.ts.

```sh
npm test
npm run test:procurement
npm --prefix client run lint
npm run build
```

The normal suite uses a temporary replica set and exercises the existing application plus stock races, inspection accounting and manufacturing rollback. The demo suite uses another temporary replica set, verifies reproducibility, duplicate-seed protection, reset isolation, stock reconciliation and model inference, and follows the recommended purchase through inspection in Chromium.
