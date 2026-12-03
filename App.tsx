import React, { useState, useEffect, useCallback } from 'react';
import {
  LayoutDashboard,
  Receipt,
  Settings as SettingsIcon,
  PieChart,
  ChevronLeft,
  ChevronRight,
  Database,
  WifiOff,
  Loader2,
  Check,
  AlertTriangle,
  LogOut,
  RefreshCw,
} from 'lucide-react';
import { Transaction, Category, User, AccountType, TransactionType, TransactionFilters } from './shared/types';
import { INITIAL_TRANSACTIONS, INITIAL_CATEGORIES, INITIAL_USERS } from './utils';
import { api } from './src/services/api';
import { firestoreDb } from './src/services/firestoreDb';
import { APP_VERSION } from './src/config/version';
import { ToastContainer, ToastMessage, ToastVariant } from './src/components/Toast';
import { PwaInstallPrompt } from './src/components/PwaInstallPrompt';
import { v4 as uuidv4 } from 'uuid';

import Overview from './components/Overview';
import Transactions from './components/Transactions';
import Reports from './components/Reports';
import Settings from './components/Settings';
import ChatAssistant from './components/ChatAssistant';
import Login from './components/Login';

export type { TransactionFilters };

type SyncStatus = 'synced' | 'syncing' | 'offline' | 'error';

const loadState = <T,>(key: string, fallback: T): T => {
  const saved = localStorage.getItem(key);
  if (saved) {
    try {
      return JSON.parse(saved);
    } catch {
      return fallback;
    }
  }
  return fallback;
};

function App() {
  // Legacy cloud config state preserved for Settings compatibility
  const [binId, setBinId] = useState<string>(() => localStorage.getItem('THESAURUS_BIN_ID') || '');
  const [apiKey, setApiKey] = useState<string>(() => localStorage.getItem('THESAURUS_API_KEY') || '');

  // Sync and Database State
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('syncing');
  const [dbMode, setDbMode] = useState<'firestore' | 'sqlite' | 'offline'>('sqlite');
  const [lastSyncTime, setLastSyncTime] = useState<Date | null>(null);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const pushToast = useCallback((text: string, variant: ToastVariant = 'info') => {
    const id = uuidv4();
    setToasts((prev) => [...prev.slice(-3), { id, text, variant }]);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  // App State (local cache hydrated immediately, then reconciled with SQLite API)
  const [transactions, setTransactions] = useState<Transaction[]>(() =>
    loadState('THESAURUS_TRANSACTIONS', INITIAL_TRANSACTIONS)
  );
  const [categories, setCategories] = useState<Category[]>(() =>
    loadState('THESAURUS_CATEGORIES', INITIAL_CATEGORIES)
  );
  const [users, setUsers] = useState<User[]>(() => loadState('THESAURUS_USERS', INITIAL_USERS));
  const [currentUser, setCurrentUser] = useState<User | null>(() => loadState('THESAURUS_CURRENT_USER', null));

  const [activeView, setActiveView] = useState<'OVERVIEW' | 'TRANSACTIONS' | 'REPORTS' | 'SETTINGS'>(() => {
    const saved = localStorage.getItem('THESAURUS_ACTIVE_VIEW');
    return (saved as any) || 'OVERVIEW';
  });

  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(true);
  const [initialFilters, setInitialFilters] = useState<TransactionFilters>({});
  const [selectedYear, setSelectedYear] = useState<number>(new Date().getFullYear());

  // Persist local cache
  useEffect(() => {
    localStorage.setItem('THESAURUS_ACTIVE_VIEW', activeView);
  }, [activeView]);

  useEffect(() => {
    localStorage.setItem('THESAURUS_TRANSACTIONS', JSON.stringify(transactions));
  }, [transactions]);

  useEffect(() => {
    localStorage.setItem('THESAURUS_CATEGORIES', JSON.stringify(categories));
  }, [categories]);

  useEffect(() => {
    localStorage.setItem('THESAURUS_USERS', JSON.stringify(users));
  }, [users]);

  useEffect(() => {
    if (currentUser) {
      localStorage.setItem('THESAURUS_CURRENT_USER', JSON.stringify(currentUser));
    } else {
      localStorage.removeItem('THESAURUS_CURRENT_USER');
    }
  }, [currentUser]);

  // Bootstrap from Cloud Firestore (primary) or SQLite Backend API (fallback)
  const syncFromServer = useCallback(
    async (silent = true) => {
      setSyncStatus('syncing');

      if (firestoreDb.isConfigured()) {
        try {
          const cloud = await firestoreDb.bootstrap();
          if (cloud.transactions.length > 0 || cloud.categories.length > 0 || cloud.users.length > 0) {
            setTransactions(cloud.transactions);
            if (cloud.categories.length > 0) setCategories(cloud.categories);
            if (cloud.users.length > 0) setUsers(cloud.users);
          }
          setDbMode('firestore');
          setLastSyncTime(new Date());
          setSyncStatus('synced');
          if (!silent) {
            pushToast('Synced with Cloud Firestore.', 'success');
          }
          return;
        } catch (fsErr) {
          console.warn('Firestore unavailable, falling back to SQLite API:', fsErr);
        }
      }

      try {
        const data = await api.bootstrap();
        setTransactions(data.transactions);
        setCategories(data.categories);
        setUsers(data.users);
        setDbMode('sqlite');
        setLastSyncTime(new Date());
        setSyncStatus('synced');
        if (!silent) {
          pushToast('Synced with SQLite database.', 'success');
        }
      } catch (err: any) {
        console.warn('Backend sync unavailable, using local cache:', err);
        setDbMode('offline');
        setSyncStatus(navigator.onLine ? 'error' : 'offline');
        if (!silent) {
          pushToast('Database unreachable; working in offline mode.', 'error');
        }
      }
    },
    [pushToast]
  );

  useEffect(() => {
    syncFromServer(true);

    // Real-time multi-device Firestore listener when active
    let unsubscribe = () => {};
    if (firestoreDb.isConfigured()) {
      unsubscribe = firestoreDb.subscribeAll({
        onTransactions: (items) => {
          if (items.length > 0) {
            setTransactions(items);
            setDbMode('firestore');
            setLastSyncTime(new Date());
            setSyncStatus('synced');
          }
        },
        onCategories: (items) => {
          if (items.length > 0) setCategories(items);
        },
        onUsers: (items) => {
          if (items.length > 0) setUsers(items);
        },
        onError: () => {
          // Silently rely on SQLite fallback
        },
      });
    }

    const handleOnline = () => syncFromServer(true);
    const handleOffline = () => setSyncStatus('offline');

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      unsubscribe();
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [syncFromServer]);

  // Initialize optional Google Drive auth silently
  useEffect(() => {
    import('./auth').then(({ initAuth }) => {
      initAuth();
    });
  }, []);

  const updateCloudConfig = (newBinId: string, newApiKey: string) => {
    setBinId(newBinId);
    setApiKey(newApiKey);
    localStorage.setItem('THESAURUS_BIN_ID', newBinId);
    localStorage.setItem('THESAURUS_API_KEY', newApiKey);
  };

  // --- CRUD Actions backed by Cloud Firestore (primary) and SQLite API (fallback) ---

  const persistWrite = async (
    firestoreOp: () => Promise<void>,
    sqliteOp: () => Promise<unknown>
  ) => {
    let saved = false;
    if (dbMode === 'firestore' || firestoreDb.isConfigured()) {
      try {
        await firestoreOp();
        setDbMode('firestore');
        saved = true;
      } catch {
        // Fall through to SQLite
      }
    }
    try {
      await sqliteOp();
      if (!saved) setDbMode('sqlite');
      saved = true;
    } catch (err) {
      if (!saved) throw err;
    }
  };

  const handleNavigateToTransactions = (filters: TransactionFilters) => {
    setInitialFilters(filters);
    setActiveView('TRANSACTIONS');
  };

  const addTransaction = async (t: Omit<Transaction, 'id'> | Omit<Transaction, 'id'>[]) => {
    const items = Array.isArray(t) ? t : [t];
    const prepared: Transaction[] = items.map((item) => ({
      ...item,
      id: uuidv4(),
      category: item.category || (item.type === TransactionType.TRANSFER ? 'Finance Transfer' : 'Miscellaneous'),
    }));

    const firstYear = new Date(prepared[0].date).getFullYear();
    if (!Number.isNaN(firstYear) && firstYear !== selectedYear) {
      setSelectedYear(firstYear);
    }

    setTransactions((prev) => [...prepared, ...prev]);
    setSyncStatus('syncing');

    try {
      await persistWrite(
        () => firestoreDb.saveTransactions(prepared),
        () => api.createTransactions(prepared)
      );
      setLastSyncTime(new Date());
      setSyncStatus('synced');
      pushToast(
        prepared.length === 1
          ? 'Record saved to database.'
          : `${prepared.length} records saved to database.`,
        'success'
      );
    } catch (err: any) {
      setSyncStatus(navigator.onLine ? 'error' : 'offline');
      pushToast(`Saved locally; database sync failed (${err.message || 'offline'}).`, 'error');
    }
  };

  const updateTransaction = async (updatedT: Transaction | Transaction[]) => {
    const updates = Array.isArray(updatedT) ? updatedT : [updatedT];
    const updatesMap = new Map(updates.map((u) => [u.id, u]));

    setTransactions((prev) => prev.map((t) => (updatesMap.has(t.id) ? updatesMap.get(t.id)! : t)));
    setSyncStatus('syncing');

    try {
      await persistWrite(
        () => firestoreDb.saveTransactions(updates),
        () => api.updateTransactions(updates)
      );
      setLastSyncTime(new Date());
      setSyncStatus('synced');
      pushToast('Record updated.', 'success');
    } catch (err: any) {
      setSyncStatus(navigator.onLine ? 'error' : 'offline');
      pushToast(`Updated locally; sync failed (${err.message || 'offline'}).`, 'error');
    }
  };

  const deleteTransaction = async (id: string) => {
    setTransactions((prev) => prev.map((t) => (t.id === id ? { ...t, isArchived: true } : t)));
    setSyncStatus('syncing');

    try {
      await persistWrite(
        () => firestoreDb.archiveTransactions([id], true),
        () => api.archiveTransactions([id], true)
      );
      setLastSyncTime(new Date());
      setSyncStatus('synced');
      pushToast('Record moved to archive.', 'info');
    } catch {
      setSyncStatus(navigator.onLine ? 'error' : 'offline');
      pushToast('Archived locally; database sync pending.', 'error');
    }
  };

  const permanentlyDeleteTransaction = async (ids: string | string[]) => {
    const idArray = Array.isArray(ids) ? ids : [ids];
    setTransactions((prev) => prev.filter((t) => !idArray.includes(t.id)));
    setSyncStatus('syncing');

    try {
      await persistWrite(
        () => firestoreDb.deleteTransactionsPermanently(idArray),
        () => api.deleteTransactionsPermanently(idArray)
      );
      setLastSyncTime(new Date());
      setSyncStatus('synced');
      pushToast('Record permanently deleted.', 'info');
    } catch {
      setSyncStatus(navigator.onLine ? 'error' : 'offline');
      pushToast('Deleted locally; database sync failed.', 'error');
    }
  };

  const restoreTransaction = async (ids: string | string[]) => {
    const idArray = Array.isArray(ids) ? ids : [ids];
    setTransactions((prev) => prev.map((t) => (idArray.includes(t.id) ? { ...t, isArchived: false } : t)));
    setSyncStatus('syncing');

    try {
      await persistWrite(
        () => firestoreDb.archiveTransactions(idArray, false),
        () => api.archiveTransactions(idArray, false)
      );
      setLastSyncTime(new Date());
      setSyncStatus('synced');
      pushToast('Record restored.', 'success');
    } catch {
      setSyncStatus(navigator.onLine ? 'error' : 'offline');
      pushToast('Restored locally; database sync pending.', 'error');
    }
  };

  const addCategory = async (c: Category) => {
    setCategories((prev) => [...prev, c]);
    setSyncStatus('syncing');
    try {
      await persistWrite(
        () => firestoreDb.saveCategory(c),
        () => api.createCategory(c)
      );
      setLastSyncTime(new Date());
      setSyncStatus('synced');
      pushToast(`Category "${c.name}" added.`, 'success');
    } catch {
      setSyncStatus(navigator.onLine ? 'error' : 'offline');
    }
  };

  const editCategory = async (updatedCategory: Category) => {
    const oldCat = categories.find((c) => c.id === updatedCategory.id);
    const affectedTx: Transaction[] = [];
    if (oldCat && oldCat.name !== updatedCategory.name) {
      setTransactions((prev) =>
        prev.map((t) => {
          if (t.category === oldCat.name) {
            const updated = { ...t, category: updatedCategory.name };
            affectedTx.push(updated);
            return updated;
          }
          return t;
        })
      );
    }
    setCategories((prev) => prev.map((c) => (c.id === updatedCategory.id ? updatedCategory : c)));
    setSyncStatus('syncing');
    try {
      await persistWrite(
        async () => {
          await firestoreDb.saveCategory(updatedCategory);
          if (affectedTx.length > 0) await firestoreDb.saveTransactions(affectedTx);
        },
        () => api.updateCategory(updatedCategory)
      );
      setLastSyncTime(new Date());
      setSyncStatus('synced');
      pushToast('Category updated.', 'success');
    } catch {
      setSyncStatus(navigator.onLine ? 'error' : 'offline');
    }
  };

  const deleteCategory = async (id: string) => {
    setCategories((prev) => prev.filter((c) => c.id !== id));
    setSyncStatus('syncing');
    try {
      await persistWrite(
        () => firestoreDb.deleteCategory(id),
        () => api.deleteCategory(id)
      );
      setLastSyncTime(new Date());
      setSyncStatus('synced');
      pushToast('Category removed.', 'info');
    } catch {
      setSyncStatus(navigator.onLine ? 'error' : 'offline');
    }
  };

  const handleUserAction = async (action: 'ADD' | 'UPDATE' | 'DELETE', user: User) => {
    setSyncStatus('syncing');
    try {
      if (action === 'ADD') {
        const created = { ...user, id: uuidv4() };
        setUsers((prev) => [...prev, created]);
        await persistWrite(
          () => firestoreDb.saveUser(created),
          () => api.createUser(created)
        );
        pushToast(`User "${created.name}" created.`, 'success');
      } else if (action === 'UPDATE') {
        setUsers((prev) => prev.map((u) => (u.id === user.id ? user : u)));
        await persistWrite(
          () => firestoreDb.saveUser(user),
          () => api.updateUser(user)
        );
        pushToast(`User "${user.name}" updated.`, 'success');
      } else if (action === 'DELETE') {
        setUsers((prev) => prev.map((u) => (u.id === user.id ? { ...u, status: 'DISABLED' } : u)));
        await persistWrite(
          () => firestoreDb.disableUser(user.id),
          () => api.disableUser(user.id)
        );
        pushToast(`User "${user.name}" disabled.`, 'info');
      }
      setLastSyncTime(new Date());
      setSyncStatus('synced');
    } catch {
      setSyncStatus(navigator.onLine ? 'error' : 'offline');
      pushToast('User updated locally; database sync failed.', 'error');
    }
  };

  const handleImportData = async (data: { transactions: Transaction[]; categories: Category[]; users: User[] }) => {
    if (window.confirm('Importing data will replace the current database. Continue?')) {
      setSyncStatus('syncing');
      try {
        await persistWrite(
          () => firestoreDb.importAll(data),
          () => api.importAll(data)
        );
        if (Array.isArray(data.transactions)) setTransactions(data.transactions);
        if (Array.isArray(data.categories)) setCategories(data.categories);
        if (Array.isArray(data.users)) setUsers(data.users);
        setLastSyncTime(new Date());
        setSyncStatus('synced');
        pushToast('Database restored successfully.', 'success');
      } catch {
        if (Array.isArray(data.transactions)) setTransactions(data.transactions);
        if (Array.isArray(data.categories)) setCategories(data.categories);
        if (Array.isArray(data.users)) setUsers(data.users);
        setSyncStatus('error');
        pushToast('Restored locally; backend import failed.', 'error');
      }
    }
  };

  const hasPermission = (perm: string) => {
    if (!currentUser) return false;
    if (currentUser.role === 'ADMIN') return true;
    return currentUser.permissions?.includes(perm as any) || false;
  };

  const navItems = [
    { id: 'OVERVIEW', label: 'Overview', icon: LayoutDashboard, perm: 'VIEW_OVERVIEW' },
    { id: 'TRANSACTIONS', label: 'Transactions', icon: Receipt, perm: 'VIEW_TRANSACTIONS' },
    { id: 'REPORTS', label: 'Reports', icon: PieChart, perm: 'VIEW_REPORTS' },
    { id: 'SETTINGS', label: 'Settings', icon: SettingsIcon, perm: 'VIEW_SETTINGS' },
  ].filter((item) => hasPermission(item.perm));

  const syncBadge = {
    synced: {
      bg: 'bg-emerald-50 border-emerald-200 text-emerald-700',
      label: dbMode === 'firestore' ? 'Cloud Live' : 'DB Synced',
      icon: <Check size={12} strokeWidth={3} />,
    },
    syncing: {
      bg: 'bg-sky-50 border-sky-200 text-sky-700',
      label: 'Syncing',
      icon: <Loader2 size={12} className="animate-spin" />,
    },
    offline: {
      bg: 'bg-slate-100 border-slate-200 text-slate-600',
      label: 'Offline',
      icon: <WifiOff size={12} />,
    },
    error: {
      bg: 'bg-amber-50 border-amber-200 text-amber-700',
      label: 'Retry Sync',
      icon: <AlertTriangle size={12} />,
    },
  }[syncStatus];

  if (!currentUser) {
    return (
      <>
        <ToastContainer toasts={toasts} onDismiss={dismissToast} />
        <Login users={users} onLogin={setCurrentUser} />
        <PwaInstallPrompt />
      </>
    );
  }

  return (
    <div className="flex min-h-screen bg-slate-50 font-sans text-slate-900 overflow-x-hidden">
      <ToastContainer toasts={toasts} onDismiss={dismissToast} />

      {/* Sidebar (Desktop and Tablet) */}
      <aside
        className={`hidden md:flex flex-col bg-white border-r border-slate-200/80 fixed h-full z-20 transition-all duration-300 ease-out shadow-sm ${
          isSidebarCollapsed ? 'w-20' : 'w-64'
        }`}
      >
        <div className="p-4 border-b border-slate-100 flex items-center justify-between h-16">
          {!isSidebarCollapsed && (
            <div className="animate-fade-in flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-primary text-white flex items-center justify-center font-black text-xs shadow-sm">
                TH
              </div>
              <h1 className="text-base font-black text-slate-900 leading-tight tracking-tight uppercase">
                Thesaurus
              </h1>
            </div>
          )}
          <button
            onClick={() => setIsSidebarCollapsed(!isSidebarCollapsed)}
            aria-label="Toggle sidebar"
            className="p-2 hover:bg-slate-100 rounded-xl text-slate-400 hover:text-slate-700 transition-colors mx-auto active:scale-95"
          >
            {isSidebarCollapsed ? <ChevronRight size={20} /> : <ChevronLeft size={20} />}
          </button>
        </div>

        <nav className="flex-1 p-3 space-y-1.5 mt-3">
          {navItems.map((item) => (
            <button
              key={item.id}
              onClick={() => setActiveView(item.id as any)}
              title={isSidebarCollapsed ? item.label : undefined}
              className={`w-full flex items-center gap-3 px-3 py-3 rounded-2xl transition-all duration-200 ${
                activeView === item.id
                  ? 'bg-primary text-white shadow-md shadow-teal-900/15'
                  : 'text-slate-500 hover:bg-slate-50 hover:text-primary'
              }`}
            >
              <item.icon size={20} className="shrink-0 mx-auto md:mx-0" />
              {!isSidebarCollapsed && (
                <span className="font-bold text-sm tracking-tight animate-fade-in">{item.label}</span>
              )}
            </button>
          ))}
        </nav>

        {!isSidebarCollapsed && (
          <div className="p-4 border-t border-slate-100 animate-fade-in space-y-2.5">
            <div className="flex items-center justify-between bg-slate-50 p-3 rounded-2xl border border-slate-100">
              <div className="flex flex-col min-w-0 pr-2">
                <span className="text-xs font-bold text-slate-900 truncate">{currentUser.name}</span>
                <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider">
                  {currentUser.role}
                </span>
              </div>
              <button
                onClick={() => setCurrentUser(null)}
                aria-label="Sign out"
                className="p-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-xl transition-colors"
              >
                <LogOut size={16} />
              </button>
            </div>

            <button
              onClick={() => syncFromServer(false)}
              className={`w-full p-3 rounded-xl border flex items-center gap-2.5 transition-all text-left active:scale-[0.98] ${syncBadge.bg}`}
            >
              <Database size={16} className="shrink-0" />
              <div className="flex-1 min-w-0">
                <p className="text-[10px] font-black uppercase tracking-wider leading-none truncate">
                  {syncBadge.label}
                </p>
                <p className="text-[10px] opacity-75 mt-1 truncate">
                  {lastSyncTime
                    ? lastSyncTime.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                    : 'SQLite Ready'}
                </p>
              </div>
              <RefreshCw size={13} className={syncStatus === 'syncing' ? 'animate-spin' : 'opacity-60'} />
            </button>

            <div className="bg-slate-50 py-2.5 px-3 rounded-xl text-center border border-slate-100">
              <p className="text-[10px] text-slate-500 font-bold uppercase tracking-widest">
                Thesaurus v{APP_VERSION}
              </p>
            </div>
          </div>
        )}
        {isSidebarCollapsed && (
          <div className="p-2 border-t border-slate-100 text-center">
            <span className="text-[9px] font-black text-slate-400 tracking-tight">v{APP_VERSION}</span>
          </div>
        )}
      </aside>

      {/* Mobile Top Header */}
      <header className="md:hidden fixed top-0 inset-x-0 bg-white/90 backdrop-blur-md border-b border-slate-200/80 z-30 flex justify-between items-center px-3.5 h-14 pt-safe shadow-xs">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 bg-primary rounded-xl flex items-center justify-center text-white font-black text-xs shrink-0 shadow-sm">
            TH
          </div>
          <div className="flex flex-col min-w-0">
            <div className="flex items-center gap-1.5">
              <h1 className="text-sm font-black text-slate-900 leading-none tracking-tight uppercase truncate">
                Thesaurus
              </h1>
              <span className="px-1.5 py-0.5 rounded-md bg-slate-100 text-slate-500 text-[9px] font-bold leading-none shrink-0">
                v{APP_VERSION}
              </span>
            </div>
            <span className="text-[10px] font-semibold text-slate-400 truncate mt-0.5">
              {currentUser.name}
            </span>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            onClick={() => syncFromServer(false)}
            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-full border text-[10px] font-bold uppercase tracking-wider transition-all active:scale-95 ${syncBadge.bg}`}
          >
            {syncBadge.icon}
            <span>{syncBadge.label}</span>
          </button>
          <button
            onClick={() => setCurrentUser(null)}
            aria-label="Sign out"
            className="p-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-xl transition-colors"
          >
            <LogOut size={18} />
          </button>
        </div>
      </header>

      {/* Bottom Navigation Bar (Mobile) */}
      <nav className="md:hidden fixed bottom-0 inset-x-0 bg-white/95 backdrop-blur-md border-t border-slate-200/80 z-40 pb-safe">
        <div className="grid grid-cols-4 items-center h-16 px-1">
          {navItems.map((item) => (
            <button
              key={item.id}
              onClick={() => setActiveView(item.id as any)}
              className={`flex flex-col items-center justify-center h-full gap-1 transition-all active:scale-95 ${
                activeView === item.id ? 'text-primary' : 'text-slate-400 hover:text-slate-600'
              }`}
            >
              <div
                className={`px-3 py-1 rounded-xl transition-colors ${
                  activeView === item.id ? 'bg-teal-50' : ''
                }`}
              >
                <item.icon size={19} strokeWidth={activeView === item.id ? 2.5 : 2} />
              </div>
              <span
                className={`text-[10px] font-bold tracking-tight ${
                  activeView === item.id ? 'text-primary' : 'text-slate-400'
                }`}
              >
                {item.label}
              </span>
            </button>
          ))}
        </div>
      </nav>

      {/* Main Content Area */}
      <main
        className={`flex-1 w-full max-w-full overflow-x-hidden transition-all duration-300 ease-out ${
          isSidebarCollapsed ? 'md:ml-20' : 'md:ml-64'
        } px-3.5 sm:px-6 md:px-8 pt-16 md:pt-8 pb-24 md:pb-10 min-h-screen`}
      >
        <div className="max-w-7xl mx-auto">
          <div className={activeView === 'OVERVIEW' ? 'block' : 'hidden'}>
            <Overview
              transactions={transactions}
              onNavigate={handleNavigateToTransactions}
              selectedYear={selectedYear}
              onYearChange={setSelectedYear}
            />
          </div>

          <div className={activeView === 'TRANSACTIONS' && hasPermission('VIEW_TRANSACTIONS') ? 'block' : 'hidden'}>
            <Transactions
              transactions={transactions}
              categories={categories}
              accounts={[AccountType.MOMO, AccountType.CASH, AccountType.OTHER]}
              initialFilters={initialFilters}
              onAddTransaction={addTransaction}
              onUpdateTransaction={updateTransaction}
              onDeleteTransaction={deleteTransaction}
              filterYear={selectedYear}
              canEdit={hasPermission('EDIT_TRANSACTIONS')}
              isActive={activeView === 'TRANSACTIONS'}
              onNotify={pushToast}
            />
          </div>

          <div className={activeView === 'REPORTS' && hasPermission('VIEW_REPORTS') ? 'block' : 'hidden'}>
            <Reports
              transactions={transactions}
              categories={categories}
              users={users}
              onAddTransaction={addTransaction}
              financeRep={users.find((u) => u.role === 'FINANCE_REP')}
              currentUser={currentUser}
              onNotify={pushToast}
            />
          </div>

          <div className={activeView === 'SETTINGS' && hasPermission('VIEW_SETTINGS') ? 'block' : 'hidden'}>
            <Settings
              transactions={transactions}
              categories={categories}
              users={users}
              archivedTransactions={transactions.filter((t) => t.isArchived)}
              onAddCategory={addCategory}
              onEditCategory={editCategory}
              onDeleteCategory={deleteCategory}
              onRestoreTransaction={restoreTransaction}
              onPermanentlyDelete={permanentlyDeleteTransaction}
              onUpdateTransaction={updateTransaction}
              onImportData={handleImportData}
              cloudConfig={{ binId, apiKey }}
              onUpdateCloudConfig={updateCloudConfig}
              onUserAction={handleUserAction}
              currentUser={currentUser}
            />
          </div>
        </div>
      </main>

      {/* Global AI Assistant */}
      <ChatAssistant
        transactions={transactions}
        categories={categories}
        onAddTransaction={addTransaction}
      />

      {/* PWA Install Prompt */}
      <PwaInstallPrompt />
    </div>
  );
}

export default App;
