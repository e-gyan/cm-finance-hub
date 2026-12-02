import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DATA_DIR = process.env.DATA_DIR || path.resolve(__dirname, 'data');
export const DB_PATH = path.join(DATA_DIR, 'thesaurus.db');

if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

export const db = new DatabaseSync(DB_PATH);

// Enable WAL mode for concurrency and durability
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS transactions (
    id TEXT PRIMARY KEY,
    date TEXT NOT NULL,
    type TEXT NOT NULL,
    category TEXT NOT NULL,
    amount REAL NOT NULL,
    account_id TEXT NOT NULL,
    to_account_id TEXT,
    recipient TEXT,
    notes TEXT,
    is_archived INTEGER NOT NULL DEFAULT 0,
    meta_json TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE INDEX IF NOT EXISTS idx_transactions_date ON transactions(date DESC);
  CREATE INDEX IF NOT EXISTS idx_transactions_archived ON transactions(is_archived);
  CREATE INDEX IF NOT EXISTS idx_transactions_type ON transactions(type);

  CREATE TABLE IF NOT EXISTS categories (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    type TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    role TEXT NOT NULL,
    phone TEXT NOT NULL,
    email TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'ACTIVE',
    momo_number TEXT,
    access_code TEXT,
    permissions_json TEXT,
    attendance_count INTEGER DEFAULT 0
  );
`);

const DEFAULT_CATEGORIES = [
  { id: 'c1', name: 'Offerings and Tithes', type: 'INCOME' },
  { id: 'c2', name: 'Snacks and Meals', type: 'EXPENSE' },
  { id: 'c3', name: 'Transport and Fuel', type: 'EXPENSE' },
  { id: 'c4', name: 'Stationery', type: 'EXPENSE' },
  { id: 'c5', name: 'Finance Transfer', type: 'BOTH' },
  { id: 'c6', name: 'Teaching Materials', type: 'EXPENSE' },
  { id: 'c7', name: 'Cleaning and Maintenance', type: 'EXPENSE' },
  { id: 'c8', name: 'MoMo and Tax Charges', type: 'EXPENSE' },
  { id: 'c9', name: 'Logistics', type: 'EXPENSE' },
  { id: 'c10', name: 'Donations and Partnerships', type: 'INCOME' },
  { id: 'c11', name: 'Miscellaneous', type: 'BOTH' },
  { id: 'c12', name: 'Cell Offerings', type: 'INCOME' },
  { id: 'c13', name: 'Bus Offerings', type: 'INCOME' },
  { id: 'c14', name: 'Child Support', type: 'INCOME' },
  { id: 'c15', name: 'Seeds', type: 'INCOME' },
  { id: 'c16', name: 'Stipends and Honour', type: 'EXPENSE' },
  { id: 'c17', name: 'Church and External Support', type: 'INCOME' },
  { id: 'c18', name: 'Contingency Fund', type: 'EXPENSE' },
  { id: 'c19', name: 'Printed Materials', type: 'EXPENSE' },
];

const DEFAULT_USERS = [
  {
    id: 'u1',
    name: 'Admin User',
    email: 'admin@thesaurus.com',
    phone: '0200000000',
    role: 'ADMIN',
    status: 'ACTIVE',
    momoNumber: '0200000000',
    accessCode: '5994471abb01112afcc18159f6cc74b4f511b99806da59b3caf5a9c173cacfc5', // 12345
    permissions: ['VIEW_OVERVIEW', 'VIEW_TRANSACTIONS', 'EDIT_TRANSACTIONS', 'VIEW_REPORTS', 'VIEW_SETTINGS'],
  },
  {
    id: 'u2',
    name: 'Finance Director',
    email: 'finance@church.com',
    phone: '0544444444',
    role: 'FINANCE_REP',
    status: 'ACTIVE',
    accessCode: 'e2217d3e4e120c6a3372a1890f03e232b35ad659d71f7a62501a4ee204a3e66d', // 67890
    permissions: ['VIEW_OVERVIEW', 'VIEW_TRANSACTIONS', 'EDIT_TRANSACTIONS', 'VIEW_REPORTS'],
  },
];

function seedIfEmpty() {
  const catCount = db.prepare('SELECT COUNT(*) as count FROM categories').get().count;
  if (catCount === 0) {
    const insertCat = db.prepare('INSERT INTO categories (id, name, type) VALUES (?, ?, ?)');
    for (const c of DEFAULT_CATEGORIES) {
      insertCat.run(c.id, c.name, c.type);
    }
  }

  const userCount = db.prepare('SELECT COUNT(*) as count FROM users').get().count;
  if (userCount === 0) {
    const insertUser = db.prepare(`
      INSERT INTO users (id, name, role, phone, email, status, momo_number, access_code, permissions_json, attendance_count)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const u of DEFAULT_USERS) {
      insertUser.run(
        u.id,
        u.name,
        u.role,
        u.phone,
        u.email,
        u.status,
        u.momoNumber ?? null,
        u.accessCode ?? null,
        JSON.stringify(u.permissions ?? []),
        u.attendanceCount ?? 0
      );
    }
  }
}

seedIfEmpty();

export function mapTransactionRow(row) {
  return {
    id: row.id,
    date: row.date,
    type: row.type,
    category: row.category,
    amount: Number(row.amount),
    accountId: row.account_id,
    toAccountId: row.to_account_id ?? undefined,
    recipient: row.recipient ?? undefined,
    notes: row.notes ?? undefined,
    isArchived: Boolean(row.is_archived),
    meta: row.meta_json ? JSON.parse(row.meta_json) : undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function mapCategoryRow(row) {
  return { id: row.id, name: row.name, type: row.type };
}

export function mapUserRow(row) {
  return {
    id: row.id,
    name: row.name,
    role: row.role,
    phone: row.phone,
    email: row.email,
    status: row.status,
    momoNumber: row.momo_number ?? undefined,
    accessCode: row.access_code ?? undefined,
    permissions: row.permissions_json ? JSON.parse(row.permissions_json) : [],
    attendanceCount: row.attendance_count ?? 0,
  };
}

export function getAllTransactions() {
  return db
    .prepare('SELECT * FROM transactions ORDER BY date DESC, created_at DESC')
    .all()
    .map(mapTransactionRow);
}

export function insertTransactions(items) {
  const stmt = db.prepare(`
    INSERT INTO transactions (id, date, type, category, amount, account_id, to_account_id, recipient, notes, is_archived, meta_json, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))
  `);

  db.exec('BEGIN');
  try {
    for (const item of items) {
      stmt.run(
        item.id,
        item.date,
        item.type,
        item.category,
        Number(item.amount),
        item.accountId,
        item.toAccountId ?? null,
        item.recipient ?? null,
        item.notes ?? null,
        item.isArchived ? 1 : 0,
        item.meta ? JSON.stringify(item.meta) : null
      );
    }
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
  return items;
}

export function updateTransactions(items) {
  const stmt = db.prepare(`
    UPDATE transactions
    SET date = ?, type = ?, category = ?, amount = ?, account_id = ?, to_account_id = ?, recipient = ?, notes = ?, is_archived = ?, meta_json = ?, updated_at = datetime('now')
    WHERE id = ?
  `);

  db.exec('BEGIN');
  try {
    for (const item of items) {
      stmt.run(
        item.date,
        item.type,
        item.category,
        Number(item.amount),
        item.accountId,
        item.toAccountId ?? null,
        item.recipient ?? null,
        item.notes ?? null,
        item.isArchived ? 1 : 0,
        item.meta ? JSON.stringify(item.meta) : null,
        item.id
      );
    }
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
  return items;
}

export function setTransactionsArchived(ids, isArchived) {
  const stmt = db.prepare(`UPDATE transactions SET is_archived = ?, updated_at = datetime('now') WHERE id = ?`);
  db.exec('BEGIN');
  try {
    for (const id of ids) {
      stmt.run(isArchived ? 1 : 0, id);
    }
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

export function deleteTransactionsPermanently(ids) {
  const stmt = db.prepare('DELETE FROM transactions WHERE id = ?');
  db.exec('BEGIN');
  try {
    for (const id of ids) {
      stmt.run(id);
    }
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

export function getAllCategories() {
  return db.prepare('SELECT * FROM categories ORDER BY name ASC').all().map(mapCategoryRow);
}

export function insertCategory(cat) {
  db.prepare('INSERT INTO categories (id, name, type) VALUES (?, ?, ?)').run(cat.id, cat.name, cat.type);
  return cat;
}

export function updateCategory(cat) {
  const existing = db.prepare('SELECT * FROM categories WHERE id = ?').get(cat.id);
  db.exec('BEGIN');
  try {
    db.prepare('UPDATE categories SET name = ?, type = ? WHERE id = ?').run(cat.name, cat.type, cat.id);
    if (existing && existing.name !== cat.name) {
      db.prepare(`UPDATE transactions SET category = ?, updated_at = datetime('now') WHERE category = ?`).run(
        cat.name,
        existing.name
      );
    }
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
  return cat;
}

export function deleteCategory(id) {
  db.prepare('DELETE FROM categories WHERE id = ?').run(id);
}

export function getAllUsers() {
  return db.prepare('SELECT * FROM users ORDER BY name ASC').all().map(mapUserRow);
}

export function upsertUser(user) {
  db.prepare(`
    INSERT INTO users (id, name, role, phone, email, status, momo_number, access_code, permissions_json, attendance_count)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      name = excluded.name,
      role = excluded.role,
      phone = excluded.phone,
      email = excluded.email,
      status = excluded.status,
      momo_number = excluded.momo_number,
      access_code = excluded.access_code,
      permissions_json = excluded.permissions_json,
      attendance_count = excluded.attendance_count
  `).run(
    user.id,
    user.name,
    user.role,
    user.phone,
    user.email,
    user.status,
    user.momoNumber ?? null,
    user.accessCode ?? null,
    JSON.stringify(user.permissions ?? []),
    user.attendanceCount ?? 0
  );
  return user;
}

export function disableUser(id) {
  db.prepare(`UPDATE users SET status = 'DISABLED' WHERE id = ?`).run(id);
}

export function replaceAllData(payload) {
  db.exec('BEGIN');
  try {
    if (Array.isArray(payload.transactions)) {
      db.exec('DELETE FROM transactions');
      const stmt = db.prepare(`
        INSERT INTO transactions (id, date, type, category, amount, account_id, to_account_id, recipient, notes, is_archived, meta_json, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))
      `);
      for (const item of payload.transactions) {
        stmt.run(
          item.id,
          item.date,
          item.type,
          item.category,
          Number(item.amount),
          item.accountId,
          item.toAccountId ?? null,
          item.recipient ?? null,
          item.notes ?? null,
          item.isArchived ? 1 : 0,
          item.meta ? JSON.stringify(item.meta) : null
        );
      }
    }

    if (Array.isArray(payload.categories)) {
      db.exec('DELETE FROM categories');
      const stmt = db.prepare('INSERT INTO categories (id, name, type) VALUES (?, ?, ?)');
      for (const c of payload.categories) {
        stmt.run(c.id, c.name, c.type);
      }
    }

    if (Array.isArray(payload.users)) {
      db.exec('DELETE FROM users');
      const stmt = db.prepare(`
        INSERT INTO users (id, name, role, phone, email, status, momo_number, access_code, permissions_json, attendance_count)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const u of payload.users) {
        stmt.run(
          u.id,
          u.name,
          u.role,
          u.phone,
          u.email,
          u.status,
          u.momoNumber ?? null,
          u.accessCode ?? null,
          JSON.stringify(u.permissions ?? []),
          u.attendanceCount ?? 0
        );
      }
    }
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}
