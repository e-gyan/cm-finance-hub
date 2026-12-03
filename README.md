# Thesaurus CM Finances

**Version:** `3.2.4` (Semantic Versioning)  
**Architecture:** Full-Stack TypeScript React PWA with Cloud Firestore (Primary), Node.js REST API, and SQLite (WAL Fallback)

Thesaurus CM Finances is a church children's ministry financial ledger, treasury reporting, and budget planning platform. It provides multi-account tracking across MoMo Receivables, Cash Receivables, and Others; real-time multi-device synchronization; role-based access control; smartphone Progressive Web App (PWA) installation; and automated spreadsheet exports.

---

## Table of Contents

1. [System Architecture](#system-architecture)
2. [Directory Structure](#directory-structure)
3. [Database Layer and Migration](#database-layer-and-migration)
4. [REST API Reference](#rest-api-reference)
5. [Frontend Components](#frontend-components)
6. [PWA and Offline Strategy](#pwa-and-offline-strategy)
7. [Security and Environment Secrets](#security-and-environment-secrets)
8. [Local Development and Deployment](#local-development-and-deployment)
9. [Version Control and Release History](#version-control-and-release-history)

---

## System Architecture

```mermaid
flowchart LR
    Client["React 19 PWA Client (Vite + Service Worker)"]
    Cache["IndexedDB + LocalStorage Offline Cache"]
    Firestore[("Cloud Firestore (Primary Multi-Device DB)")]
    API["Node.js HTTP REST API (server/index.mjs)"]
    SQLite[("SQLite Database (WAL Fallback)")]
    Drive["Google Drive API (Optional XLSX Sync)"]
    Gemini["Gemini AI Assistant (Optional)"]

    Client <--> Cache
    Client <--> Firestore
    Client <--> API
    API <--> SQLite
    Client --> Drive
    Client --> Gemini
```

### Design Principles

- **Single Source of Truth Everywhere:** Cloud Firestore provides real-time `onSnapshot` synchronization across smartphones, tablets, and desktops, with IndexedDB offline persistence built in.
- **Resilient Local Fallback:** When Firestore is not yet enabled or unreachable, the app automatically falls back to the zero-dependency Node.js REST API backed by SQLite (`server/data/thesaurus.db` in WAL mode).
- **Optimistic UI with Honest Sync State:** Writes update the UI immediately and display exact status (`Cloud Live`, `DB Synced`, `Syncing`, `Offline`, or `Retry Sync`).
- **Mobile-First Ergonomics:** Responsive grids, safe-area insets, non-overlapping action controls, and `prefers-reduced-motion` support ensure consistent usability across all screen sizes.

---

## Directory Structure

```text
cm-finances/
├── public/
│   ├── icons/                   # Centered PNG (180, 192, 512, maskable) and SVG PWA icons
│   ├── manifest.webmanifest     # Web App Manifest for smartphone installation
│   └── sw.js                    # Service worker (app shell and API caching)
├── scripts/
│   ├── dev.mjs                  # Full-stack concurrent dev runner
│   └── migrate-jsonbin.mjs      # One-command JSONBin to SQLite and Firestore migrator
├── server/
│   ├── data/                    # Persistent SQLite database files (gitignored)
│   ├── db.mjs                   # Schema, WAL setup, seeding, and data access layer
│   └── index.mjs                # HTTP REST API and production static server
├── shared/
│   └── types.ts                 # Shared domain types for client and server
├── src/
│   ├── components/
│   │   ├── PwaInstallPrompt.tsx # Non-intrusive PWA installation banner
│   │   └── Toast.tsx            # Non-blocking notification system
│   ├── config/
│   │   └── env.ts               # Typed client-side environment variable loader
│   ├── services/
│   │   ├── api.ts               # Typed REST API client (SQLite backend)
│   │   └── firestoreDb.ts       # Cloud Firestore real-time database client
│   ├── index.css                # Design tokens, animations, and safe-area rules
│   └── vite-env.d.ts            # Vite ImportMetaEnv type declarations
├── components/
│   ├── ChatAssistant.tsx        # Gemini AI financial entry assistant
│   ├── Login.tsx                # SHA-256 access code authentication view
│   ├── Overview.tsx             # Fiscal year KPIs, account balances, and charts
│   ├── Reports.tsx              # Financial statements, planning, and PDF exports
│   ├── Settings.tsx             # Categories, users, archive, and backup tools
│   └── Transactions.tsx         # Ledger feed, batch entry, filters, and Drive sync
├── .env.example                 # Safe environment variable template
├── App.tsx                      # Root shell, navigation, and state orchestration
├── index.html                   # PWA metadata, Apple Touch Icon, and mount root
├── index.tsx                    # React bootstrap and service worker registration
├── render.yaml                  # Node.js full-stack deployment blueprint
└── vite.config.ts               # Vite bundler with /api dev proxy
```

---

## Database Layer and Migration

### Collections and Tables

Both Cloud Firestore (`transactions`, `categories`, `users` collections) and SQLite (`transactions`, `categories`, `users` tables) share the exact same domain model defined in `shared/types.ts`.

| Entity | Primary Key | Key Fields |
| :--- | :--- | :--- |
| `transactions` | `id` (UUID) | `date`, `type`, `category`, `amount`, `accountId`, `toAccountId`, `recipient`, `notes`, `isArchived`, `meta` |
| `categories` | `id` | `name`, `type` (`INCOME`, `EXPENSE`, `BOTH`) |
| `users` | `id` | `name`, `role`, `phone`, `email`, `status`, `momoNumber`, `accessCode` (SHA-256), `permissions`, `attendanceCount` |

### Migrating from JSONBin

Use `scripts/migrate-jsonbin.mjs` to migrate all existing transactions, categories, and hashed user accounts:

```powershell
$env:JSONBIN_BIN_ID="<your_bin_id>"
$env:JSONBIN_API_KEY="<your_master_key>"

# Migrate into local SQLite
node scripts/migrate-jsonbin.mjs

# Migrate into both SQLite and Cloud Firestore (after enabling Firestore in Firebase Console)
node scripts/migrate-jsonbin.mjs --firestore
```

---

## REST API Reference

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/health` | Service health check, version, and database status |
| `GET` | `/api/bootstrap` | Loads transactions, categories, and users in one call |
| `POST` | `/api/auth/login` | Validates a SHA-256 hashed access code against active users |
| `GET` | `/api/transactions` | Lists all transactions sorted by fiscal date descending |
| `POST` | `/api/transactions` | Creates one or multiple transactions atomically |
| `PUT` | `/api/transactions` | Updates one or multiple transactions atomically |
| `POST` | `/api/transactions/archive` | Soft-archives or restores transactions by ID list |
| `DELETE` | `/api/transactions` | Permanently deletes archived transactions by ID list |
| `POST` | `/api/categories` | Adds a new transaction category |
| `PUT` | `/api/categories/:id` | Updates a category and cascades renames to transactions |
| `DELETE` | `/api/categories/:id` | Removes a category |
| `POST` | `/api/users` | Creates a new user account |
| `PUT` | `/api/users/:id` | Updates user profile, role, or permissions |
| `DELETE` | `/api/users/:id` | Disables a user account (soft delete) |
| `POST` | `/api/import` | Replaces database contents from a validated JSON backup |

---

## Frontend Components

| Component | Responsibility |
| :--- | :--- |
| `App.tsx` | Responsive shell (collapsible desktop sidebar, mobile top header and bottom nav), Firestore and SQLite sync orchestration, and route gating |
| `Overview.tsx` | Fiscal year selector, income and expense KPI cards, account balance cards, and interactive Recharts area chart |
| `Transactions.tsx` | Filterable ledger feed, batch income/expense/transfer entry modal, audit detail modal, Excel export, and Google Drive sync |
| `Reports.tsx` | Periodic financial reports, weekly planning workflows, and jsPDF statement generation |
| `Settings.tsx` | Category management, user access control, archive recovery, and JSON backup/restore |
| `ChatAssistant.tsx` | Natural-language transaction logging powered by Gemini function calling |
| `Login.tsx` | Numeric PIN entry with client-side SHA-256 hashing and server verification |
| `Toast.tsx` | Auto-dismissing success, error, and info notifications |
| `PwaInstallPrompt.tsx` | Captures `beforeinstallprompt` and offers one-tap installation |

---

## PWA and Offline Strategy

1. **Web App Manifest (`public/manifest.webmanifest`):** Configures standalone display mode, theme color (`#0f766e`), background color (`#f8fafc`), and centered PNG icons (`180`, `192`, `512`, and `512` maskable) for crisp home-screen display on iOS and Android.
2. **Service Worker (`public/sw.js`):**
   - Precaches core app shell assets on install.
   - Uses **Network-First** caching for `/api/*` GET requests so financial records stay fresh while remaining readable offline.
   - Uses **Stale-While-Revalidate** for static assets.
3. **Offline Persistence:** Firestore IndexedDB cache and `localStorage` ensure uninterrupted read access offline and automatic sync when reconnected.

---

## Security and Environment Secrets

- **Zero Keys in GitHub:** All API keys live in `.env.local` (gitignored) for local development and in GitHub Actions Secrets or Render Environment Variables for production builds.
- **Hashed Access Codes:** User access codes are hashed with SHA-256 via the Web Crypto API before transmission or comparison.
- **Role-Based Access Control (RBAC):** Supports `ADMIN`, `FINANCE_REP`, and `VIEWER` roles with granular permissions (`VIEW_OVERVIEW`, `VIEW_TRANSACTIONS`, `EDIT_TRANSACTIONS`, `VIEW_REPORTS`, `VIEW_SETTINGS`).

---

## Local Development and Deployment

### Prerequisites

- Node.js `22.5+` or `24.x` (required for built-in `node:sqlite`)
- npm `10+`

### Installation and Local Run

```bash
# 1. Install dependencies
npm install

# 2. Copy environment template and add your keys in .env.local
cp .env.example .env.local

# 3. Start full-stack dev environment (Vite on :3000 + Node API on :4000)
npm run dev
```

### Production Build and Start

```bash
# Build frontend bundle into dist/
npm run build

# Start unified production server (serves API and static PWA on PORT 4000)
npm run start
```

---

## Version Control and Release History

This project follows **Semantic Versioning (`MAJOR.MINOR.PATCH`)**:

- **MAJOR:** Breaking architectural or data storage changes.
- **MINOR:** Backward-compatible features and workflow enhancements.
- **PATCH:** Bug fixes, UI polish, and security updates.

| Version | Release Summary |
| :--- | :--- |
| `v3.2.4` | Upgraded AI Finance Assistant to `gemini-2.5-flash` with live ledger data context (YTD, all-time, category, and account balances), fixed chat history alternation, and added a local financial Q and A fallback |
| `v3.2.3` | Updated WhatsApp Weekly Report to exact minimalist template; fixed week boundaries to Sunday through Saturday; upgraded Smart Plan to use `gemini-2.5-flash` with an instant local history fallback so it always works offline or without an API key |
| `v3.2.2` | Excluded the `Others` account from Weekly Report deductions and WhatsApp deficit requests so only Cash and MoMo balances are used |
| `v3.2.1` | Fixed viewport-locked Add Transaction FAB and modals via React Portals (`document.body`); removed dark modal backdrop and background scrolling; replaced WhatsApp datalist inputs with native `<select>` dropdowns for Request To and Beneficiary |
| `v3.2.0` | Surfaced dynamic app version (`v3.2.0`) across desktop, mobile header, and login; removed automatic Cash-to-MoMo transfer in Reports; added per-account deduction summary and WhatsApp deficit-only funding request; aligned all Report categories and 16 legacy database records with Settings categories |
| `v3.1.0` | Added Cloud Firestore real-time multi-device sync with offline cache; migrated all 447 transactions, 19 categories, and 7 users from JSONBin; hid all API keys via `.env.local`; generated centered PNG PWA icons (`180`, `192`, `512`, maskable) |
| `v3.0.0` | Full-stack architecture with Node.js REST API and SQLite (WAL) database; PWA manifest and service worker; fixed record persistence and visibility; mobile-first UI polish and toast notifications |
| `v2.1.0` | Added SHA-256 access code hashing, RBAC permissions, and Google Drive XLSX sync |
| `v2.0.0` | Added multi-account tracking, reporting module, archive manager, and Gemini assistant |
| `v1.0.0` | Initial single-page financial ledger with local storage persistence |
