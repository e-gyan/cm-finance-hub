/**
 * Migration utility: Imports all existing transactions, categories, and users
 * from JSONBin into SQLite (and optionally Firestore when enabled).
 *
 * Usage:
 *   $env:JSONBIN_BIN_ID="..."; $env:JSONBIN_API_KEY="..."; node scripts/migrate-jsonbin.mjs
 *   Add --firestore to also push directly to Cloud Firestore once enabled.
 */
import fs from 'node:fs';
import { replaceAllData, getAllTransactions, getAllCategories, getAllUsers, DB_PATH } from '../server/db.mjs';

function loadEnvLocal() {
  if (!fs.existsSync('.env.local')) return {};
  const text = fs.readFileSync('.env.local', 'utf8');
  return Object.fromEntries(
    text
      .split(/\r?\n/)
      .filter((l) => l && !l.startsWith('#') && l.includes('='))
      .map((l) => {
        const idx = l.indexOf('=');
        return [l.slice(0, idx).trim(), l.slice(idx + 1).trim()];
      })
  );
}

const localEnv = loadEnvLocal();
const binId = process.env.JSONBIN_BIN_ID || localEnv.JSONBIN_BIN_ID;
const apiKey = process.env.JSONBIN_API_KEY || localEnv.JSONBIN_API_KEY;
const pushToFirestore = process.argv.includes('--firestore');

if (!binId || !apiKey) {
  console.error('Missing JSONBIN_BIN_ID or JSONBIN_API_KEY environment variables.');
  process.exit(1);
}

console.log('Fetching latest snapshot from JSONBin...');
const res = await fetch(`https://api.jsonbin.io/v3/b/${binId}/latest`, {
  headers: { 'X-Master-Key': apiKey },
});

if (!res.ok) {
  console.error(`JSONBin request failed (${res.status}):`, await res.text());
  process.exit(1);
}

const json = await res.json();
const record = json.record || {};

const transactions = Array.isArray(record.transactions) ? record.transactions : [];
const categories = Array.isArray(record.categories) ? record.categories : [];
const users = Array.isArray(record.users) ? record.users : [];

console.log(`Fetched: ${transactions.length} transactions, ${categories.length} categories, ${users.length} users.`);

// 1. Migrate into SQLite
replaceAllData({ transactions, categories, users });

const verifiedTx = getAllTransactions().length;
const verifiedCat = getAllCategories().length;
const verifiedUsers = getAllUsers().length;

console.log(`SQLite (${DB_PATH}) verified: ${verifiedTx} transactions, ${verifiedCat} categories, ${verifiedUsers} users.`);

// 2. Optionally migrate into Firestore via Firebase SDK
if (pushToFirestore) {
  const { initializeApp } = await import('firebase/app');
  const { getFirestore, writeBatch, doc } = await import('firebase/firestore');

  const projectId = process.env.VITE_FIREBASE_PROJECT_ID || localEnv.VITE_FIREBASE_PROJECT_ID;
  const fbApiKey = process.env.VITE_FIREBASE_API_KEY || localEnv.VITE_FIREBASE_API_KEY;
  const appId = process.env.VITE_FIREBASE_APP_ID || localEnv.VITE_FIREBASE_APP_ID;

  if (!projectId || !fbApiKey || !appId) {
    console.error('Missing VITE_FIREBASE_* values in .env.local for Firestore migration.');
    process.exit(1);
  }

  const app = initializeApp({
    apiKey: fbApiKey,
    authDomain: process.env.VITE_FIREBASE_AUTH_DOMAIN || localEnv.VITE_FIREBASE_AUTH_DOMAIN,
    projectId,
    storageBucket: process.env.VITE_FIREBASE_STORAGE_BUCKET || localEnv.VITE_FIREBASE_STORAGE_BUCKET,
    messagingSenderId: process.env.VITE_FIREBASE_MESSAGING_SENDER_ID || localEnv.VITE_FIREBASE_MESSAGING_SENDER_ID,
    appId,
  });

  const databaseId = process.env.VITE_FIREBASE_DATABASE_ID || localEnv.VITE_FIREBASE_DATABASE_ID || '(default)';
  const db = getFirestore(app, databaseId);

  const clean = (obj) => {
    const out = {};
    for (const [k, v] of Object.entries(obj)) {
      if (v !== undefined && v !== null) out[k] = v;
    }
    return out;
  };

  const normalizeTx = (t) => {
    const allowed = ['id', 'date', 'type', 'category', 'amount', 'accountId', 'toAccountId', 'recipient', 'notes', 'isArchived', 'meta'];
    const out = {};
    for (const k of allowed) {
      if (t[k] !== undefined && t[k] !== null) out[k] = t[k];
    }
    out.amount = Number(out.amount ?? 0);
    out.isArchived = Boolean(out.isArchived);
    if (out.meta && typeof out.meta === 'object') {
      const cleanMeta = {};
      if (typeof out.meta.receivedFromFinance === 'boolean') cleanMeta.receivedFromFinance = out.meta.receivedFromFinance;
      if (typeof out.meta.isPlan === 'boolean') cleanMeta.isPlan = out.meta.isPlan;
      if (Array.isArray(out.meta.breakdown)) cleanMeta.breakdown = out.meta.breakdown.slice(0, 100);
      out.meta = cleanMeta;
    }
    return out;
  };

  const normalizeUser = (u) => ({
    ...clean({
      id: u.id,
      name: u.name || 'User',
      role: u.role || 'VIEWER',
      phone: typeof u.phone === 'string' ? u.phone : '',
      email: typeof u.email === 'string' ? u.email : '',
      status: u.status || 'ACTIVE',
      momoNumber: typeof u.momoNumber === 'string' ? u.momoNumber : undefined,
      accessCode: typeof u.accessCode === 'string' ? u.accessCode : undefined,
      permissions: Array.isArray(u.permissions) ? u.permissions : undefined,
      attendanceCount: typeof u.attendanceCount === 'number' ? u.attendanceCount : undefined,
    }),
  });

  const ops = [
    ...categories.map((c) => ({ col: 'categories', item: clean({ id: c.id, name: c.name, type: c.type }) })),
    ...users.map((u) => ({ col: 'users', item: normalizeUser(u) })),
    ...transactions.map((t) => ({ col: 'transactions', item: normalizeTx(t) })),
  ];

  console.log(`Uploading ${ops.length} documents to Cloud Firestore (${projectId})...`);
  for (let i = 0; i < ops.length; i += 400) {
    const batch = writeBatch(db);
    for (const op of ops.slice(i, i + 400)) {
      batch.set(doc(db, op.col, op.item.id), op.item, { merge: true });
    }
    await batch.commit();
  }
  console.log('Firestore migration complete.');
}
