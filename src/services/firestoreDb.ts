import { getApps, initializeApp } from 'firebase/app';
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  initializeFirestore,
  onSnapshot,
  persistentLocalCache,
  persistentMultipleTabManager,
  setDoc,
  updateDoc,
  writeBatch,
  Firestore,
} from 'firebase/firestore';
import { Category, Transaction, User } from '../../shared/types';
import { getFirebaseConfig } from '../config/env';

let firestoreInstance: Firestore | null = null;

export function getFirestoreDb(): Firestore | null {
  if (firestoreInstance) return firestoreInstance;

  const config = getFirebaseConfig();
  if (!config) return null;

  try {
    const app = getApps().length > 0 ? getApps()[0] : initializeApp(config);
    const databaseId = (import.meta.env.VITE_FIREBASE_DATABASE_ID || '(default)').trim();
    firestoreInstance = initializeFirestore(
      app,
      {
        localCache: persistentLocalCache({
          tabManager: persistentMultipleTabManager(),
        }),
      },
      databaseId
    );
    return firestoreInstance;
  } catch (err) {
    console.warn('Firestore initialization skipped:', err);
    return null;
  }
}

function stripUndefined<T extends Record<string, any>>(obj: T): Record<string, any> {
  const clean: Record<string, any> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) clean[k] = v;
  }
  return clean;
}

export const firestoreDb = {
  isConfigured(): boolean {
    return Boolean(getFirestoreDb());
  },

  async bootstrap(): Promise<{ transactions: Transaction[]; categories: Category[]; users: User[] }> {
    const db = getFirestoreDb();
    if (!db) throw new Error('Firestore is not configured');

    const [txSnap, catSnap, userSnap] = await Promise.all([
      getDocs(collection(db, 'transactions')),
      getDocs(collection(db, 'categories')),
      getDocs(collection(db, 'users')),
    ]);

    const transactions = txSnap.docs
      .map((d) => ({ ...(d.data() as Transaction), id: d.id }))
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

    const categories = catSnap.docs
      .map((d) => ({ ...(d.data() as Category), id: d.id }))
      .sort((a, b) => a.name.localeCompare(b.name));

    const users = userSnap.docs
      .map((d) => ({ ...(d.data() as User), id: d.id }))
      .sort((a, b) => a.name.localeCompare(b.name));

    return { transactions, categories, users };
  },

  subscribeAll(callbacks: {
    onTransactions: (items: Transaction[]) => void;
    onCategories: (items: Category[]) => void;
    onUsers: (items: User[]) => void;
    onError: (err: Error) => void;
  }): () => void {
    const db = getFirestoreDb();
    if (!db) return () => {};

    const unsubTx = onSnapshot(
      collection(db, 'transactions'),
      (snap) => {
        const items = snap.docs
          .map((d) => ({ ...(d.data() as Transaction), id: d.id }))
          .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
        callbacks.onTransactions(items);
      },
      (err) => callbacks.onError(err)
    );

    const unsubCat = onSnapshot(
      collection(db, 'categories'),
      (snap) => {
        const items = snap.docs
          .map((d) => ({ ...(d.data() as Category), id: d.id }))
          .sort((a, b) => a.name.localeCompare(b.name));
        callbacks.onCategories(items);
      },
      (err) => callbacks.onError(err)
    );

    const unsubUsers = onSnapshot(
      collection(db, 'users'),
      (snap) => {
        const items = snap.docs
          .map((d) => ({ ...(d.data() as User), id: d.id }))
          .sort((a, b) => a.name.localeCompare(b.name));
        callbacks.onUsers(items);
      },
      (err) => callbacks.onError(err)
    );

    return () => {
      unsubTx();
      unsubCat();
      unsubUsers();
    };
  },

  async saveTransactions(items: Transaction[]): Promise<void> {
    const db = getFirestoreDb();
    if (!db) throw new Error('Firestore is not configured');

    const chunkSize = 400;
    for (let i = 0; i < items.length; i += chunkSize) {
      const batch = writeBatch(db);
      for (const item of items.slice(i, i + chunkSize)) {
        batch.set(doc(db, 'transactions', item.id), stripUndefined(item), { merge: true });
      }
      await batch.commit();
    }
  },

  async archiveTransactions(ids: string[], isArchived: boolean): Promise<void> {
    const db = getFirestoreDb();
    if (!db) throw new Error('Firestore is not configured');

    const batch = writeBatch(db);
    for (const id of ids) {
      batch.update(doc(db, 'transactions', id), { isArchived });
    }
    await batch.commit();
  },

  async deleteTransactionsPermanently(ids: string[]): Promise<void> {
    const db = getFirestoreDb();
    if (!db) throw new Error('Firestore is not configured');

    const batch = writeBatch(db);
    for (const id of ids) {
      batch.delete(doc(db, 'transactions', id));
    }
    await batch.commit();
  },

  async saveCategory(category: Category): Promise<void> {
    const db = getFirestoreDb();
    if (!db) throw new Error('Firestore is not configured');
    await setDoc(doc(db, 'categories', category.id), stripUndefined(category), { merge: true });
  },

  async deleteCategory(id: string): Promise<void> {
    const db = getFirestoreDb();
    if (!db) throw new Error('Firestore is not configured');
    await deleteDoc(doc(db, 'categories', id));
  },

  async saveUser(user: User): Promise<void> {
    const db = getFirestoreDb();
    if (!db) throw new Error('Firestore is not configured');
    await setDoc(doc(db, 'users', user.id), stripUndefined(user), { merge: true });
  },

  async disableUser(id: string): Promise<void> {
    const db = getFirestoreDb();
    if (!db) throw new Error('Firestore is not configured');
    await updateDoc(doc(db, 'users', id), { status: 'DISABLED' });
  },

  async importAll(payload: {
    transactions: Transaction[];
    categories: Category[];
    users: User[];
  }): Promise<void> {
    const db = getFirestoreDb();
    if (!db) throw new Error('Firestore is not configured');

    const allOps: Array<{ col: string; item: Record<string, any> }> = [
      ...payload.categories.map((c) => ({ col: 'categories', item: stripUndefined(c) })),
      ...payload.users.map((u) => ({ col: 'users', item: stripUndefined(u) })),
      ...payload.transactions.map((t) => ({ col: 'transactions', item: stripUndefined(t) })),
    ];

    const chunkSize = 400;
    for (let i = 0; i < allOps.length; i += chunkSize) {
      const batch = writeBatch(db);
      for (const op of allOps.slice(i, i + chunkSize)) {
        batch.set(doc(db, op.col, op.item.id), op.item, { merge: true });
      }
      await batch.commit();
    }
  },
};
