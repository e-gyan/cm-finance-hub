import React, { useState, useMemo } from 'react';
import { Transaction, AccountType, TransactionType, Period } from '../types';
import { formatCurrency } from '../utils';
import { AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend } from 'recharts';
import { TrendingUp, TrendingDown, Wallet, CreditCard, Banknote, ChevronRight } from 'lucide-react';
import { TransactionFilters } from '../App';

interface OverviewProps {
  transactions: Transaction[];
  onNavigate: (filters: TransactionFilters) => void;
  selectedYear: number;
  onYearChange: (year: number) => void;
}

const Overview: React.FC<OverviewProps> = ({ transactions, onNavigate, selectedYear, onYearChange }) => {
  const [graphPeriod, setGraphPeriod] = useState<'WEEK' | 'QUARTER' | 'YEAR'>('WEEK');

  const availableYears = useMemo(() => {
    const years = new Set<number>(transactions.map(t => new Date(t.date).getFullYear()));
    years.add(new Date().getFullYear());
    return Array.from(years).sort((a, b) => b - a);
  }, [transactions]);

  const filteredTransactions = useMemo(() => {
    return transactions.filter(t => !t.isArchived && new Date(t.date).getFullYear() === selectedYear);
  }, [transactions, selectedYear]);

  // Account Balances include Transfers
  const calculateBalance = (account?: AccountType) => {
    return filteredTransactions.reduce((acc, t) => {
      if (t.type === TransactionType.TRANSFER) {
        if (!account) return acc;
        if (t.accountId === account) return acc - t.amount;
        if (t.toAccountId === account) return acc + t.amount;
        return acc;
      }
      if (account && t.accountId !== account) return acc;
      if (t.type === TransactionType.INCOME) return acc + t.amount;
      if (t.type === TransactionType.EXPENSE) return acc - t.amount;
      return acc;
    }, 0);
  };

  // Global Totals EXCLUDE Transfers (P&L View)
  const totals = useMemo(() => {
    const income = filteredTransactions
      .filter(t => t.type === TransactionType.INCOME)
      .reduce((acc, t) => acc + t.amount, 0);
    const expense = filteredTransactions
      .filter(t => t.type === TransactionType.EXPENSE)
      .reduce((acc, t) => acc + t.amount, 0);
    return { income, expense, balance: income - expense };
  }, [filteredTransactions]);

  const chartData = useMemo(() => {
    const data: Record<string, { name: string; income: number; expense: number; sortOrder: number }> = {};
    
    // Exclude Transfers from the Graph to show P&L Trend
    filteredTransactions.filter(t => t.type !== TransactionType.TRANSFER).forEach(t => {
      let key = '';
      let sortOrder = 0;
      const date = new Date(t.date);
      
      if (graphPeriod === 'YEAR') {
        key = date.toLocaleString('default', { month: 'short' });
        sortOrder = date.getMonth();
      } else if (graphPeriod === 'QUARTER') {
        const q = Math.floor((date.getMonth() + 3) / 3); // 1-4
        key = `Q${q}`;
        sortOrder = q;
      } else {
        // Week grouping (Sunday start)
        const d = new Date(t.date);
        const day = d.getDay();
        const diff = d.getDate() - day; // Adjust to Sunday
        const firstDay = new Date(d.setDate(diff));
        firstDay.setHours(0,0,0,0);
        
        key = `${firstDay.getDate()}/${firstDay.getMonth()+1}`;
        sortOrder = firstDay.getTime();
      }

      if (!data[key]) {
          data[key] = { name: key, income: 0, expense: 0, sortOrder };
      }
      
      if (t.type === TransactionType.INCOME) data[key].income += t.amount;
      if (t.type === TransactionType.EXPENSE) data[key].expense += t.amount;
    });
    
    return Object.values(data).sort((a, b) => a.sortOrder - b.sortOrder);
  }, [filteredTransactions, graphPeriod]);

  return (
    <div className="space-y-4 sm:space-y-6">
      <div className="flex flex-row justify-between items-center bg-white p-3.5 sm:p-5 rounded-2xl sm:rounded-3xl shadow-xs border border-slate-200/70 gap-3">
        <h2 className="text-lg sm:text-2xl font-black text-slate-900 tracking-tight">Overview</h2>
        <div className="flex items-center gap-2">
            <span className="hidden sm:inline text-[11px] font-bold text-slate-400 uppercase tracking-wider whitespace-nowrap">Fiscal Year</span>
            <select 
                aria-label="Select fiscal year"
                className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold focus:ring-4 focus:ring-teal-500/10 focus:border-primary outline-none cursor-pointer"
                value={selectedYear}
                onChange={(e) => onYearChange(Number(e.target.value))}
            >
                {availableYears.map(y => <option key={y} value={y}>{y}</option>)}
            </select>
        </div>
      </div>

      {/* Snippets - Full-width stacked cards on mobile so full currency amounts are always visible */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4">
        <button 
            onClick={() => onNavigate({ types: [TransactionType.INCOME] })}
            className="bg-emerald-50/90 px-4 py-3.5 sm:p-6 rounded-2xl sm:rounded-3xl border border-emerald-100 flex items-center justify-between gap-3 shadow-xs hover:shadow-md transition-all active:scale-[0.98] text-left group"
        >
          <div className="min-w-0 flex-1">
            <p className="text-emerald-700 font-bold text-[10px] uppercase tracking-wider group-hover:underline">Total Income</p>
            <p className="text-2xl sm:text-2xl font-black text-emerald-950 mt-0.5 tracking-tight tabular-nums whitespace-nowrap">{formatCurrency(totals.income)}</p>
          </div>
          <div className="p-2.5 sm:p-3 bg-white rounded-xl sm:rounded-2xl text-emerald-600 shadow-xs shrink-0">
            <TrendingUp size={20} />
          </div>
        </button>
        <button 
            onClick={() => onNavigate({ types: [TransactionType.EXPENSE] })}
            className="bg-rose-50/90 px-4 py-3.5 sm:p-6 rounded-2xl sm:rounded-3xl border border-rose-100 flex items-center justify-between gap-3 shadow-xs hover:shadow-md transition-all active:scale-[0.98] text-left group"
        >
          <div className="min-w-0 flex-1">
            <p className="text-rose-700 font-bold text-[10px] uppercase tracking-wider group-hover:underline">Total Expenses</p>
            <p className="text-2xl sm:text-2xl font-black text-rose-950 mt-0.5 tracking-tight tabular-nums whitespace-nowrap">{formatCurrency(totals.expense)}</p>
          </div>
          <div className="p-2.5 sm:p-3 bg-white rounded-xl sm:rounded-2xl text-rose-600 shadow-xs shrink-0">
            <TrendingDown size={20} />
          </div>
        </button>
        <button 
            onClick={() => onNavigate({})}
            className="sm:col-span-2 lg:col-span-1 bg-sky-50/90 px-4 py-3.5 sm:p-6 rounded-2xl sm:rounded-3xl border border-sky-100 flex items-center justify-between gap-3 shadow-xs hover:shadow-md transition-all active:scale-[0.98] text-left group"
        >
          <div className="min-w-0 flex-1">
            <p className="text-sky-700 font-bold text-[10px] uppercase tracking-wider group-hover:underline">Net Balance</p>
            <p className={`text-2xl sm:text-2xl font-black mt-0.5 tracking-tight tabular-nums whitespace-nowrap ${totals.balance >= 0 ? 'text-sky-950' : 'text-rose-700'}`}>
                {formatCurrency(totals.balance)}
            </p>
          </div>
          <div className="p-2.5 sm:p-3 bg-white rounded-xl sm:rounded-2xl text-sky-600 shadow-xs shrink-0">
            <Wallet size={20} />
          </div>
        </button>
      </div>

      {/* Account Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 sm:gap-4">
        {[AccountType.MOMO, AccountType.CASH, AccountType.OTHER].map((acc) => (
          <button
            key={acc}
            onClick={() => onNavigate({ accounts: [acc] })}
            className="group relative overflow-hidden bg-white p-4 sm:p-6 rounded-2xl sm:rounded-3xl shadow-xs border border-slate-200/80 hover:border-teal-200 hover:shadow-md transition-all text-left active:scale-[0.98]"
          >
            <div className="absolute top-0 right-0 p-3 opacity-5 group-hover:opacity-10 transition-opacity">
                {acc === AccountType.MOMO ? <CreditCard size={64} /> : acc === AccountType.CASH ? <Banknote size={64} /> : <Wallet size={64} />}
            </div>
            <h3 className="text-slate-400 font-bold text-[10px] uppercase tracking-wider truncate pr-8">{acc}</h3>
            <p className="text-xl sm:text-2xl font-black text-slate-900 mt-1.5 tracking-tight">{formatCurrency(calculateBalance(acc))}</p>
            <div className="mt-2.5 flex items-center text-[11px] font-bold text-primary">
                View Ledger <ChevronRight size={14} className="ml-0.5 transition-transform group-hover:translate-x-0.5" />
            </div>
          </button>
        ))}
      </div>

      {/* Balance History Graph */}
      <div className="bg-white p-4 sm:p-8 rounded-[2rem] shadow-sm border border-gray-200">
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center mb-6 gap-4">
            <h3 className="text-lg font-black text-gray-900 uppercase tracking-tight">Financial History</h3>
            <div className="flex bg-gray-50 rounded-xl p-1 w-full sm:w-auto">
                {(['WEEK', 'QUARTER', 'YEAR'] as const).map((p) => (
                    <button
                        key={p}
                        onClick={() => setGraphPeriod(p)}
                        className={`flex-1 sm:flex-none px-4 py-2 text-[10px] rounded-lg font-black uppercase tracking-widest transition-all ${
                            graphPeriod === p ? 'bg-white text-primary shadow-sm' : 'text-gray-400 hover:text-gray-600'
                        }`}
                    >
                        {p}
                    </button>
                ))}
            </div>
        </div>
        <div className="h-64 sm:h-80 w-full">
            <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={chartData}>
                    <defs>
                        <linearGradient id="colorIncome" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="5%" stopColor="#10b981" stopOpacity={0.1}/>
                            <stop offset="95%" stopColor="#10b981" stopOpacity={0}/>
                        </linearGradient>
                        <linearGradient id="colorExpense" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="5%" stopColor="#f43f5e" stopOpacity={0.1}/>
                            <stop offset="95%" stopColor="#f43f5e" stopOpacity={0}/>
                        </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f3f4f6" />
                    <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{fill: '#9ca3af', fontSize: 10, fontWeight: 700}} dy={10} />
                    <YAxis axisLine={false} tickLine={false} tick={{fill: '#9ca3af', fontSize: 10, fontWeight: 700}} />
                    <Tooltip 
                        contentStyle={{ borderRadius: '16px', border: 'none', boxShadow: '0 10px 15px -3px rgb(0 0 0 / 0.1)', padding: '12px' }}
                        formatter={(value: number) => formatCurrency(value)}
                        labelStyle={{fontWeight: 900, color: '#1f2937', marginBottom: '8px'}}
                    />
                    <Legend iconType="circle" wrapperStyle={{paddingTop: '20px'}} />
                    <Area type="monotone" dataKey="income" stroke="#10b981" strokeWidth={3} fillOpacity={1} fill="url(#colorIncome)" name="Income" />
                    <Area type="monotone" dataKey="expense" stroke="#f43f5e" strokeWidth={3} fillOpacity={1} fill="url(#colorExpense)" name="Expenses" />
                </AreaChart>
            </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
};

export default Overview;