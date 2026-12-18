# Expedição — Janamor: Project Study Guide

A complete overview of the **Expedição — Janamor** shipping & dispatch queue web application to help you study the architecture, codebase, database, and workflows.

---

## 1. Tech Stack

- **Framework:** Next.js 16 (App Router + Turbopack)
- **Language:** TypeScript + React
- **Styling:** Custom CSS in `src/app/globals.css` + `lucide-react` icons
- **Internationalization (i18n):** Bilingual **Portuguese (`pt`)** and **English (`en`)** via `src/providers/language-provider.tsx` and `src/lib/i18n.ts`
- **Backend / Database:** Supabase
  - **Auth:** `@supabase/ssr` (`createBrowserClient`) + `@supabase/supabase-js` (admin server client)
  - **Database:** PostgreSQL with Row Level Security (RLS)
  - **Realtime:** Postgres Changes subscriptions on `shipping_requests` and `broadcast_alerts`

---

## 2. Folder & File Structure

```text
Pedido/
├── supabase/
│   └── migrations/
│       ├── 001_initial_schema.sql               # Core enums, profiles, shipping_requests, RLS, triggers, realtime
│       ├── 002_add_confirmation_status.sql      # Adds 'confirmado' status
│       ├── 003_delivery_workflow.sql            # Delivery audit fields (confirmed_at/by, delivered_at/by)
│       ├── 004_employee_management_and_alerts.sql # Profile email + broadcast_alerts table & RLS
│       ├── 005_authenticated_screen_alerts.sql  # Screen alert access for authenticated users
│       └── 006_preserve_history_on_user_delete.sql # ON DELETE SET NULL so deleting users keeps history
└── src/
    ├── app/
    │   ├── layout.tsx                           # Root layout: wraps app in LanguageProvider + AuthProvider
    │   ├── page.tsx                             # Root "/" redirects to "/login"
    │   ├── globals.css                          # Full application stylesheet
    │   ├── login/page.tsx                       # Email + password login page
    │   ├── funcionario/page.tsx                 # Employee portal (create & track own requests)
    │   ├── painel/page.tsx                      # Public TV/kiosk live queue screen (no login required)
    │   ├── admin/page.tsx                       # Alias/redirect for administration
    │   ├── administracao/
    │   │   ├── page.tsx                         # Main admin request control table & edit modal
    │   │   ├── arquivo/page.tsx                 # Archived (cancelled) requests with restore
    │   │   ├── equipe/page.tsx                  # Team & access management page
    │   │   └── alertas/page.tsx                 # Operation broadcast alerts page
    │   └── api/
    │       └── admin/employees/route.ts         # Server API (GET/POST/PATCH/DELETE) using service role key
    ├── components/
    │   ├── app-shell.tsx                        # Sidebar, mobile header/nav, sign-out button
    │   ├── auth-gate.tsx                        # Client-side route protection (logged-in / adminOnly)
    │   ├── alert-feed.tsx                       # Renders live broadcast alerts
    │   ├── due-indicator.tsx                    # Countdown / overdue badge for delivery deadlines
    │   ├── language-toggle.tsx                  # PT / EN switcher
    │   ├── request-card.tsx                     # Card UI for employee request list
    │   ├── status-pill.tsx                      # Colored badge for request status
    │   └── admin/
    │       ├── administration-page.tsx          # Shared frame + section tabs for /administracao/*
    │       ├── employees-panel.tsx              # UI for creating/editing/deleting team accounts
    │       └── alerts-panel.tsx                 # UI for publishing/toggling/deleting broadcast alerts
    ├── hooks/
    │   ├── use-requests.ts                      # Fetches + subscribes to realtime shipping_requests
    │   ├── use-alerts.ts                        # Fetches + subscribes to realtime broadcast_alerts
    │   └── use-now.ts                           # Reactive clock ticker for countdowns & urgency
    ├── lib/
    │   ├── types.ts                             # TypeScript types & enum arrays
    │   ├── i18n.ts                              # Translation dictionary & date/label formatters
    │   ├── urgency.ts                           # Urgency calculation (normal, soon, overdue, ready, completed)
    │   └── supabase/
    │       ├── client.ts                        # Browser Supabase client (NEXT_PUBLIC_* env vars)
    │       └── admin.ts                         # Server-only Supabase admin client + authorizeAdmin()
    └── providers/
        ├── auth-provider.tsx                    # React context holding user, profile, loading, refreshProfile
        └── language-provider.tsx                # React context holding language ("pt" | "en") and t() helper
```

---

## 3. Authentication, Sessions & Roles

### Two Roles
- `employee`: Can access `/funcionario` (create requests, view own requests) and `/painel`.
- `admin`: Can access everything, including `/administracao/*` and `/api/admin/employees`.

### How Browser Sessions Work
1. `src/lib/supabase/client.ts` creates a browser client using `createBrowserClient` from `@supabase/ssr`.
2. When a user signs in on `/login`, Supabase stores the session (access JWT + refresh token, **never** the password) in browser cookies on the domain (`localhost` cookies are shared across ports like `:3000` and `:3001`).
3. `AuthProvider` (`src/providers/auth-provider.tsx`) runs `supabase.auth.getSession()` on mount and listens to `onAuthStateChange`, then fetches the matching row from `public.profiles`.
4. `LoginPage` automatically redirects authenticated users to `/administracao` (if `admin`) or `/funcionario` (if `employee`).
5. `AuthGate` (`src/components/auth-gate.tsx`) protects private pages and redirects unauthenticated users back to `/login`.

### Server-Side Admin API Protection
- `src/app/api/admin/employees/route.ts` uses `SUPABASE_SERVICE_ROLE_KEY` (server-only via `import "server-only"` in `src/lib/supabase/admin.ts`).
- Every request must pass `Authorization: Bearer <access_token>`.
- `authorizeAdmin(request)` verifies the JWT with Supabase and checks `profiles.role === "admin"` before executing any admin user operation (`createUser`, `updateUserById`, `deleteUser`).

---

## 4. Database Schema & Security (Supabase)

### Key Tables
1. **`public.profiles`**
   - Linked to `auth.users(id)` via `ON DELETE CASCADE`.
   - Automatically created on user signup by the `on_auth_user_created` database trigger (`handle_new_user()`).
   - Columns: `id`, `full_name`, `email`, `role` (`employee` | `admin`), `created_at`.

2. **`public.shipping_requests`**
   - Columns:
     - `id` (UUID)
     - `reference_number` (15-digit unique numeric string, validated by regex `^[0-9]{15}$`)
     - `customer_name`
     - `payment_method`: `dinheiro` | `boleto` | `pix`
     - `delivery_type`: `pedido_onibus` | `pedido_transportadora` | `pedido_loja` | `pendencia`
     - `transport_phase`: `OTHER` | `SAME` | `CARRIER`
     - `status`: `solicitado` → `confirmado` → `em_separacao` → `pronto` → `entregue` (or `cancelado` for archived)
     - `requested_by`, `requester_name`, `requested_at`, `delivery_at`
     - Audit columns: `confirmed_at`, `confirmed_by`, `delivered_at`, `delivered_by`, `updated_at`
     - `notes` (optional, max 500 chars)

3. **`public.broadcast_alerts`**
   - Columns: `id`, `message` (3–300 chars), `audience` (`employees` | `screen` | `all`), `severity` (`info` | `warning` | `critical`), `active`, `created_by`, `creator_name`, `created_at`, `expires_at`.

### Row Level Security (RLS) Highlights
- **Employees** can insert their own requests (`requested_by = auth.uid()`), read their own requests + active queue requests, and read active alerts targeting `employees` or `all`.
- **Anonymous (`anon`)** users (used by the public `/painel` screen) can **only** read active `shipping_requests` and active `broadcast_alerts` targeting `screen` or `all`.
- **Admins** (`public.is_admin()`) can read/update/delete all requests, update profiles, and manage all alerts.
- **History Preservation (`006`):** Deleting an employee account sets `requested_by`, `confirmed_by`, `delivered_by`, and `created_by` to `NULL` instead of deleting past orders or alerts, while `requester_name` / `creator_name` keep the display name intact.

---

## 5. Main User Flows & Routes

### Employee Flow (`/funcionario`)
1. Employee logs in and fills out a new request (15-digit reference, customer name, exact delivery date/time, payment method, delivery type, transport phase, optional notes).
2. Request enters the database with status `solicitado` (*Aguardando confirmação*).
3. The right column shows up to 6 of the employee's requests created today, updating in real time.
4. Active alerts for `employees` / `all` appear at the top.

### Admin Flow (`/administracao`)
- **Solicitações (`/administracao`):**
  - Live stat cards: Active, Urgent (`soon` or `overdue`), Confirmed, Completed Today.
  - Search by reference number, customer name, or requester name, plus status filter tabs.
  - One-click **Confirm** (`solicitado` → `confirmado`), **Mark Delivered** (`entregue`), **Archive** (soft-cancel to `cancelado`), **Restore** (`cancelado` → `solicitado`), and **Edit Modal** (edit all fields and view audit timestamps).
- **Arquivo (`/administracao/arquivo`):** Reuses `AdministrationContent` with `initialFilter="cancelado"` to inspect and restore archived requests.
- **Equipe (`/administracao/equipe`):** Create employee accounts (with random temporary password generator + copy button), switch roles (`employee` ↔ `admin`), reset passwords, or delete accounts (admins cannot demote or delete themselves).
- **Alertas (`/administracao/alertas`):** Publish realtime alerts with audience, severity, and expiration duration (`1h`, `4h`, `8h`, `24h`, or `until disabled`), plus toggle active/inactive or delete.

### Public Store Screen (`/painel`)
- Designed for a TV or wall monitor in the store/warehouse — **no login required**.
- Displays only active requests (`solicitado`, `confirmado`, `em_separacao`, `pronto`).
- Sorts requests by urgency first (`overdue` → `soon` → `normal` → `ready`), then by earliest `delivery_at`.
- **Urgency rules (`src/lib/urgency.ts`):**
  - `overdue`: deadline has passed (`delivery_at <= now`)
  - `soon`: deadline is within **30 minutes**
  - `normal`: more than 30 minutes remaining
  - `ready`: status is `pronto`
  - `completed`: status is `entregue` or `cancelado`
- **Live feedback:**
  - Realtime clock (`useNow(1_000)`) and fullscreen button.
  - Toast notifications when a new request arrives or is removed from the queue.
  - Optional Web Audio API beep alarm (`playAlert`) that repeats every 3 seconds when there are unacknowledged urgent items (`soon`/`overdue`) or `critical` broadcast alerts, until someone clicks **OK, acknowledge**.

---

## 6. Useful Commands

```bash
npm run dev        # Start local dev server (Next.js + Turbopack on 0.0.0.0)
npm run build      # Production build
npm run start      # Run production server
npm run lint       # Run ESLint
npm run typecheck  # Run TypeScript type check (tsc --noEmit)
```
