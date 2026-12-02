export enum TransactionType {
  INCOME = 'INCOME',
  EXPENSE = 'EXPENSE',
  TRANSFER = 'TRANSFER',
}

export enum AccountType {
  MOMO = 'MoMo Receivables',
  CASH = 'Cash Receivables',
  OTHER = 'Others',
}

export interface TransactionMeta {
  receivedFromFinance?: boolean;
  isPlan?: boolean;
  breakdown?: { item: string; amount: number }[];
}

export interface Transaction {
  id: string;
  date: string; // ISO YYYY-MM-DD
  type: TransactionType;
  category: string;
  amount: number;
  accountId: AccountType;
  toAccountId?: AccountType;
  recipient?: string;
  notes?: string;
  isArchived: boolean;
  meta?: TransactionMeta;
  createdAt?: string;
  updatedAt?: string;
}

export interface Category {
  id: string;
  name: string;
  type: 'INCOME' | 'EXPENSE' | 'BOTH';
}

export type UserPermission =
  | 'VIEW_OVERVIEW'
  | 'VIEW_TRANSACTIONS'
  | 'EDIT_TRANSACTIONS'
  | 'VIEW_REPORTS'
  | 'VIEW_SETTINGS';

export interface User {
  id: string;
  name: string;
  role: 'ADMIN' | 'VIEWER' | 'FINANCE_REP';
  phone: string;
  email: string;
  status: 'ACTIVE' | 'DISABLED';
  momoNumber?: string;
  accessCode?: string;
  permissions?: UserPermission[];
  attendanceCount?: number;
}

export type Period = 'WEEK' | 'MONTH' | 'QUARTER' | 'YEAR';

export interface DashboardStats {
  income: number;
  expense: number;
  balance: number;
}

export interface TransactionFilters {
  accounts?: AccountType[];
  types?: TransactionType[];
}

export interface BootstrapPayload {
  transactions: Transaction[];
  categories: Category[];
  users: User[];
  serverTime: string;
  database: {
    engine: string;
    path: string;
  };
}
