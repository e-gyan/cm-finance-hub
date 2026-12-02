import { BootstrapPayload, Category, Transaction, User } from '../../shared/types';

const API_BASE = '/api';

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    headers: {
      'Content-Type': 'application/json',
      ...(options?.headers || {}),
    },
    ...options,
  });

  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const errBody = await res.json();
      if (errBody?.error) message = errBody.error;
    } catch {
      // ignore parse error
    }
    throw new Error(message);
  }

  return res.json() as Promise<T>;
}

export const api = {
  health: () => request<{ status: string; version: string; database: string; timestamp: string }>('/health'),

  bootstrap: () => request<BootstrapPayload>('/bootstrap'),

  login: (accessCodeHash: string) =>
    request<{ user: User }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ accessCodeHash }),
    }),

  createTransactions: (items: Transaction | Transaction[]) =>
    request<{ transactions: Transaction[] }>('/transactions', {
      method: 'POST',
      body: JSON.stringify(items),
    }),

  updateTransactions: (items: Transaction | Transaction[]) =>
    request<{ transactions: Transaction[] }>('/transactions', {
      method: 'PUT',
      body: JSON.stringify(items),
    }),

  archiveTransactions: (ids: string[], isArchived: boolean) =>
    request<{ ok: boolean }>('/transactions/archive', {
      method: 'POST',
      body: JSON.stringify({ ids, isArchived }),
    }),

  deleteTransactionsPermanently: (ids: string[]) =>
    request<{ ok: boolean }>('/transactions', {
      method: 'DELETE',
      body: JSON.stringify({ ids }),
    }),

  createCategory: (category: Category) =>
    request<{ category: Category }>('/categories', {
      method: 'POST',
      body: JSON.stringify(category),
    }),

  updateCategory: (category: Category) =>
    request<{ category: Category }>(`/categories/${encodeURIComponent(category.id)}`, {
      method: 'PUT',
      body: JSON.stringify(category),
    }),

  deleteCategory: (id: string) =>
    request<{ ok: boolean }>(`/categories/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  createUser: (user: User) =>
    request<{ user: User }>('/users', {
      method: 'POST',
      body: JSON.stringify(user),
    }),

  updateUser: (user: User) =>
    request<{ user: User }>(`/users/${encodeURIComponent(user.id)}`, {
      method: 'PUT',
      body: JSON.stringify(user),
    }),

  disableUser: (id: string) =>
    request<{ ok: boolean }>(`/users/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  importAll: (payload: { transactions: Transaction[]; categories: Category[]; users: User[] }) =>
    request<{ ok: boolean; transactions: Transaction[]; categories: Category[]; users: User[] }>('/import', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
};
