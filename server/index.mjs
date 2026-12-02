import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import {
  DB_PATH,
  deleteCategory,
  deleteTransactionsPermanently,
  disableUser,
  getAllCategories,
  getAllTransactions,
  getAllUsers,
  insertCategory,
  insertTransactions,
  replaceAllData,
  setTransactionsArchived,
  updateCategory,
  updateTransactions,
  upsertUser,
} from './db.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT || 4000);
const DIST_DIR = path.resolve(__dirname, '..', 'dist');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

function sendJson(res, statusCode, data) {
  const payload = JSON.stringify(data);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  });
  res.end(payload);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 10 * 1024 * 1024) {
        reject(new Error('Payload too large'));
      }
    });
    req.on('end', () => {
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('Invalid JSON payload'));
      }
    });
    req.on('error', reject);
  });
}

function serveStatic(req, res, pathname) {
  if (!fs.existsSync(DIST_DIR)) {
    return sendJson(res, 404, { error: 'Frontend build not found. Run npm run build.' });
  }

  const safePath = path.normalize(pathname === '/' ? '/index.html' : pathname).replace(/^(\.\.[/\\])+/, '');
  let filePath = path.join(DIST_DIR, safePath);

  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    filePath = path.join(DIST_DIR, 'index.html');
  }

  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  const headers = { 'Content-Type': contentType };

  if (pathname === '/sw.js') {
    headers['Cache-Control'] = 'no-cache, no-store, must-revalidate';
  }

  res.writeHead(200, headers);
  fs.createReadStream(filePath).pipe(res);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const { pathname } = url;
  const method = (req.method || 'GET').toUpperCase();

  if (method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    });
    return res.end();
  }

  try {
    // --- API Routes ---
    if (pathname === '/api/health' && method === 'GET') {
      return sendJson(res, 200, {
        status: 'ok',
        version: '3.0.0',
        database: 'SQLite (WAL)',
        timestamp: new Date().toISOString(),
      });
    }

    if (pathname === '/api/bootstrap' && method === 'GET') {
      return sendJson(res, 200, {
        transactions: getAllTransactions(),
        categories: getAllCategories(),
        users: getAllUsers(),
        serverTime: new Date().toISOString(),
        database: {
          engine: 'SQLite (node:sqlite WAL)',
          path: path.basename(DB_PATH),
        },
      });
    }

    if (pathname === '/api/auth/login' && method === 'POST') {
      const { accessCodeHash } = await readBody(req);
      if (!accessCodeHash) return sendJson(res, 400, { error: 'Access code hash is required' });
      const matched = getAllUsers().find((u) => u.accessCode === accessCodeHash && u.status === 'ACTIVE');
      if (!matched) return sendJson(res, 401, { error: 'Invalid access code or account disabled' });
      return sendJson(res, 200, { user: matched });
    }

    if (pathname === '/api/transactions' && method === 'GET') {
      return sendJson(res, 200, { transactions: getAllTransactions() });
    }

    if (pathname === '/api/transactions' && method === 'POST') {
      const body = await readBody(req);
      const rawItems = Array.isArray(body) ? body : [body];
      const prepared = rawItems.map((item) => {
        if (!item.date || !item.type || !item.accountId || item.amount === undefined || Number(item.amount) <= 0) {
          throw new Error('Each transaction requires a valid date, type, account, and positive amount.');
        }
        return {
          id: item.id || crypto.randomUUID(),
          date: item.date,
          type: item.type,
          category: item.category || (item.type === 'TRANSFER' ? 'Finance Transfer' : 'Miscellaneous'),
          amount: Number(item.amount),
          accountId: item.accountId,
          toAccountId: item.toAccountId,
          recipient: item.recipient,
          notes: item.notes,
          isArchived: Boolean(item.isArchived),
          meta: item.meta,
        };
      });
      const saved = insertTransactions(prepared);
      return sendJson(res, 201, { transactions: saved });
    }

    if (pathname === '/api/transactions' && method === 'PUT') {
      const body = await readBody(req);
      const items = Array.isArray(body) ? body : [body];
      if (!items.length || items.some((i) => !i.id)) {
        return sendJson(res, 400, { error: 'Transaction id is required for updates' });
      }
      const updated = updateTransactions(items);
      return sendJson(res, 200, { transactions: updated });
    }

    if (pathname === '/api/transactions/archive' && method === 'POST') {
      const { ids, isArchived = true } = await readBody(req);
      if (!Array.isArray(ids) || ids.length === 0) {
        return sendJson(res, 400, { error: 'ids array is required' });
      }
      setTransactionsArchived(ids, Boolean(isArchived));
      return sendJson(res, 200, { ok: true, ids, isArchived: Boolean(isArchived) });
    }

    if (pathname === '/api/transactions' && method === 'DELETE') {
      const { ids } = await readBody(req);
      if (!Array.isArray(ids) || ids.length === 0) {
        return sendJson(res, 400, { error: 'ids array is required' });
      }
      deleteTransactionsPermanently(ids);
      return sendJson(res, 200, { ok: true, deleted: ids });
    }

    if (pathname === '/api/categories' && method === 'POST') {
      const cat = await readBody(req);
      if (!cat.name || !cat.type) return sendJson(res, 400, { error: 'Category name and type are required' });
      const created = insertCategory({ ...cat, id: cat.id || crypto.randomUUID() });
      return sendJson(res, 201, { category: created });
    }

    if (pathname.startsWith('/api/categories/') && method === 'PUT') {
      const id = decodeURIComponent(pathname.replace('/api/categories/', ''));
      const cat = await readBody(req);
      const updated = updateCategory({ ...cat, id });
      return sendJson(res, 200, { category: updated });
    }

    if (pathname.startsWith('/api/categories/') && method === 'DELETE') {
      const id = decodeURIComponent(pathname.replace('/api/categories/', ''));
      deleteCategory(id);
      return sendJson(res, 200, { ok: true });
    }

    if (pathname === '/api/users' && method === 'POST') {
      const user = await readBody(req);
      if (!user.name || !user.role) return sendJson(res, 400, { error: 'User name and role are required' });
      const saved = upsertUser({ ...user, id: user.id || crypto.randomUUID() });
      return sendJson(res, 201, { user: saved });
    }

    if (pathname.startsWith('/api/users/') && method === 'PUT') {
      const id = decodeURIComponent(pathname.replace('/api/users/', ''));
      const user = await readBody(req);
      const saved = upsertUser({ ...user, id });
      return sendJson(res, 200, { user: saved });
    }

    if (pathname.startsWith('/api/users/') && method === 'DELETE') {
      const id = decodeURIComponent(pathname.replace('/api/users/', ''));
      disableUser(id);
      return sendJson(res, 200, { ok: true });
    }

    if (pathname === '/api/import' && method === 'POST') {
      const payload = await readBody(req);
      replaceAllData(payload);
      return sendJson(res, 200, {
        ok: true,
        transactions: getAllTransactions(),
        categories: getAllCategories(),
        users: getAllUsers(),
      });
    }

    if (pathname.startsWith('/api/')) {
      return sendJson(res, 404, { error: `Unknown API route: ${method} ${pathname}` });
    }

    return serveStatic(req, res, pathname);
  } catch (err) {
    return sendJson(res, 400, { error: err?.message || 'Internal server error' });
  }
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`[Thesaurus API] Running on http://localhost:${PORT} (SQLite: ${DB_PATH})`);
});
