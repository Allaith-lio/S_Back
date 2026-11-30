# Sanad API Specification

Sanad is a medicine inventory platform for rural pharmacies. The system monitors stock, alerts pharmacy owners when a medicine is about to expire or run out, and (with the owner's consent) finds the nearest pharmacy to exchange with.

**Base URL:** `/api`
**Auth:** JWT. All endpoints except register and login require `Authorization: Bearer <token>`.

---

## Roles and Permissions

| Role | Can do |
|------|--------|
| `admin` | Manage pharmacy accounts (list, edit, deactivate). Read-only access to everything else: all pharmacies' inventory, the medicine catalog, exchanges and notifications. Cannot add or edit medicines or inventory — only pharmacy owners manage their own data. Created via a seed script, never through public registration. |
| `pharmacy` | Full CRUD on ITS OWN inventory only. Can NOT see any other pharmacy's inventory. Sees only exchange requests that involve its own pharmacy. |

Enforcement rules:
- Every pharmacy endpoint filters by `pharmacy_id` taken from the JWT, never from the request body.
- Return `403` if a pharmacy tries to access another pharmacy's data.
- A pharmacy receiving an exchange request sees only: medicine, quantity, requester pharmacy name, village, and distance. Never the requester's inventory.

---

## Core Flow (automatic, repeats every 3 hours)

A scheduled job (`node-cron`, expression `0 */3 * * *`) runs the following:

### Step 1: Detect
Scan all inventory items and flag an item when either condition is true:
- `quantity <= low_stock_threshold` (reason = `low_stock`)
- `expiry_date <= today + expiry_alert_days` (reason = `expiring`)

### Step 2: Ask the owner (pharmacy A)
For each flagged item, create a draft exchange request with `status = awaiting_owner` and no provider yet, plus a notification to pharmacy A:
"Medicine X is running low / about to expire. Do you want to exchange it?"

Anti-spam rules (important because the job runs every 3 hours):
- Only ONE open alert per inventory item and reason at a time.
- If the owner dismisses, snooze that item for 24 hours (or until its quantity or expiry changes).
- If the owner ignores it, remind at most once every 24 hours. Do not create duplicates.

### Step 3: Owner decides
Pharmacy A calls `PATCH /exchanges/:id/confirm` with `{ "action": "confirm" }` or `{ "action": "dismiss" }`.

### Step 4: Find the nearest pharmacy (only after confirm)
Using the latitude/longitude saved at registration and the Haversine formula, sort all other pharmacies by distance from A and pick the nearest valid candidate:
- reason `low_stock`: candidate has the same medicine with enough surplus (`quantity - low_stock_threshold >= requested quantity`) and enough remaining shelf life.
- reason `expiring`: candidate has the same medicine at low stock or zero, so it actually needs it.
- Exclude A itself and any pharmacy already tried for this request.

Then set `provider_pharmacy_id = B`, `status = pending`, and notify B.

### Step 5: Pharmacy B decides
Pharmacy B calls `PATCH /exchanges/:id/respond` with `{ "action": "accept" }` or `{ "action": "reject" }`.
- accept: `status = accepted`. Reveal each pharmacy's phone number to the other for coordination.
- reject: mark `rejected`, then repeat Step 4 with the next nearest pharmacy (`attempt_number + 1`). Stop at `max_attempts` (default 3) or when no candidates remain, then notify A that no pharmacy was found.

### Step 6: Complete
After they coordinate, either side calls `PATCH /exchanges/:id/complete`. Then update inventory: decrease quantity at the giving pharmacy and increase at the receiving pharmacy.

### Status flow

```
awaiting_owner --confirm--> pending --accept--> accepted --complete--> completed
      |                        |
      +--dismiss--> dismissed  +--reject--> (retry next nearest) --> pending
                               +--no candidates / max attempts--> failed
```

---

## Endpoints

### Auth (2)

| # | Method | Endpoint | Description |
|---|--------|----------|-------------|
| 1 | POST | `/auth/register` | Register a pharmacy owner and pharmacy (`name`, `pharmacy_name`, email, password, phone, village, latitude, longitude) |
| 2 | POST | `/auth/login` | Log in and return a token with the user's role |

### Inventory: pharmacy owner, own data only (4)

| # | Method | Endpoint | Description |
|---|--------|----------|-------------|
| 3 | GET | `/inventory` | List my inventory |
| 4 | POST | `/inventory` | Add a medicine (medicine_id, quantity, expiry_date, low_stock_threshold) |
| 5 | PATCH | `/inventory/:id` | Update quantity, expiry date, or threshold |
| 6 | DELETE | `/inventory/:id` | Delete an inventory item |
| 6a | GET | `/inventory/catalog` | List medicine catalog choices (authenticated pharmacy) |

### Medicine catalog (pharmacy owners add entries; admins read only)

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/admin/medicines` | List medicine catalog |

Pharmacy owners read and add catalog entries through `/inventory/catalog`. Catalog entries are global; adding one makes it available to all pharmacies.

### Exchanges (5)

| # | Method | Endpoint | Description |
|---|--------|----------|-------------|
| 7 | GET | `/exchanges/incoming` | Requests where I am the provider |
| 8 | GET | `/exchanges/outgoing` | Requests where I am the requester (including `awaiting_owner` drafts) |
| 9 | PATCH | `/exchanges/:id/confirm` | Requester confirms or dismisses the system's suggestion |
| 10 | PATCH | `/exchanges/:id/respond` | Provider accepts or rejects (reject triggers the next nearest pharmacy) |
| 11 | PATCH | `/exchanges/:id/complete` | Mark an accepted exchange as completed and update both inventories |

### Notifications and Dashboard (3)

| # | Method | Endpoint | Description |
|---|--------|----------|-------------|
| 12 | GET | `/notifications` | List my notifications |
| 13 | PATCH | `/notifications/:id/read` | Mark a notification as read |
| 14 | GET | `/dashboard` | Summary numbers (low-stock count, expiring count, pending requests) |

### Admin only, role = admin (pharmacy management + read-only oversight)

| # | Method | Endpoint | Description |
|---|--------|----------|-------------|
| 15 | GET | `/admin/pharmacies` | List all pharmacies |
| 16 | PATCH | `/admin/pharmacies/:id` | Edit a pharmacy |
| 17 | DELETE | `/admin/pharmacies/:id` | Deactivate a pharmacy |
| 18 | GET | `/admin/inventory` | View all inventory read-only (filter with `?pharmacy_id=`) |
| 19 | GET | `/admin/exchanges` | View all exchange requests |
| 20 | GET | `/admin/stats` | System-wide statistics |

The automatic job has no endpoint. It is an internal scheduled function.

Build priority: endpoints 1 to 14 plus the job are the MVP. Admin endpoints (15 to 23) can come last.

---

## Database Tables

**users** (login accounts)
`id, email, password_hash, role (admin | pharmacy), pharmacy_id (nullable for admin), created_at`

**pharmacies**
`id, name, phone, village, latitude, longitude, created_at`

**medicines**
`id, name, form, strength`

**inventory**
`id, pharmacy_id, medicine_id, quantity, expiry_date, low_stock_threshold, snoozed_until, last_alert_at, created_at, updated_at`

**exchange_requests**
`id, requester_pharmacy_id, provider_pharmacy_id (nullable until confirmed), medicine_id, quantity, reason (low_stock | expiring), status, attempt_number, tried_pharmacy_ids (array), auto_generated, created_at, updated_at`

**notifications**
`id, pharmacy_id, message, type, related_exchange_id, is_read, created_at`

---

## Settings (config / env)

- `JOB_CRON=0 */3 * * *`
- `EXPIRY_ALERT_DAYS=60`
- `MAX_EXCHANGE_ATTEMPTS=3`
- `ALERT_REMINDER_HOURS=24`
- `MIN_SHELF_LIFE_DAYS` for accepting exchanged medicine

## Validation Rules

- Requested quantity must not exceed the provider's available surplus.
- `requester_pharmacy_id` must not equal `provider_pharmacy_id`.
- Only the requester can confirm, dismiss, or cancel. Only the provider can accept or reject.
- Never exchange a medicine that is already expired or below the minimum shelf life.
- Never create a duplicate open request for the same pharmacy, medicine, and reason.
- Passwords must be hashed (bcrypt). Never commit `.env` to GitHub.

---

## Backend implementation notes

- Routes use the `/api` prefix.
- Confirming a `low_stock` suggestion requests exactly enough units to reach that inventory item's `low_stock_threshold`. Confirming an `expiring` suggestion offers the item's current quantity.
- The default minimum remaining shelf life is 3 days (`MIN_SHELF_LIFE_DAYS=3`). Candidate selection and completion both enforce it.
- Pharmacy deletion is implemented as deactivation. The pharmacy, inventory, and historical notifications remain; its owner can no longer log in or use pharmacy routes, and its open exchanges are failed with a notice to the other pharmacy.
- Inventory records are kept as separate medicine batches by expiry date.
- Admins can list catalog medicines through `GET /admin/medicines`. Pharmacy owners read and add catalog entries through `GET` and `POST /inventory/catalog`; inventory creation continues to reference the selected catalog entry by `medicine_id`. The seed script remains available for initial catalog loading.
- Admin accounts cannot be registered publicly. Configure `ADMIN_EMAIL` and `ADMIN_PASSWORD`, run `npm run build`, then `npm run seed:admin`.
- `.env.example` lists the expected configuration. Keep real credentials only in the ignored local `.env` file.
