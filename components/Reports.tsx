import React, { useState, useMemo, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { GoogleGenAI, Type } from "@google/genai";
import { getGeminiApiKey } from '../src/config/env';
import { Transaction, TransactionType, User, AccountType, Category } from '../types';
import { formatCurrency } from '../utils';
import { FileText, Calendar, TrendingUp, TrendingDown, Plus, Save, Trash2, Download, PieChart, ChevronDown, BarChart2, Target, MessageCircle, AlertTriangle, X, Check, User as UserIcon, Send, Sparkles, Loader2, RefreshCw, ArrowRightLeft } from 'lucide-react';
import { 
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer, 
  Cell
} from 'recharts';

interface ReportsProps {
  transactions: Transaction[];
  categories: Category[];
  users: User[];
  onAddTransaction: (t: Omit<Transaction, 'id'> | Omit<Transaction, 'id'>[]) => void;
  financeRep: User | undefined;
  currentUser: User | null;
  onNotify?: (text: string, variant?: 'success' | 'error' | 'info') => void;
}

type ReportType = 'WEEKLY' | 'MONTHLY' | 'QUARTERLY' | 'YEARLY';

// Normalize category names (e.g., "&" vs "and") so legacy records align with Settings categories
const normalizeCategoryKey = (name: string) =>
  name.toLowerCase().replace(/&/g, ' and ').replace(/\s+/g, ' ').trim();

const resolveAlignedCategory = (rawName: string, categories: Category[]): string => {
  if (!rawName) return rawName;
  const exact = categories.find((c) => c.name === rawName);
  if (exact) return exact.name;
  const key = normalizeCategoryKey(rawName);
  const matched = categories.find((c) => normalizeCategoryKey(c.name) === key);
  return matched ? matched.name : rawName;
};

const Reports: React.FC<ReportsProps> = ({
  transactions,
  categories,
  users,
  onAddTransaction,
  financeRep,
  currentUser,
  onNotify,
}) => {
  const isReportsOnlyUser = currentUser?.role !== 'ADMIN' && currentUser?.role !== 'FINANCE_REP' && 
      !currentUser?.permissions?.includes('VIEW_TRANSACTIONS') && 
      !currentUser?.permissions?.includes('EDIT_TRANSACTIONS') && 
      !currentUser?.permissions?.includes('VIEW_OVERVIEW');

  const [activeTab, setActiveTab] = useState<ReportType>('WEEKLY');
  const [selectedYear, setSelectedYear] = useState(new Date().getFullYear());
  const [selectedMonth, setSelectedMonth] = useState(new Date().getMonth());
  const [selectedQuarter, setSelectedQuarter] = useState<number>(Math.floor(new Date().getMonth() / 3) + 1);
  
  // Weekly Custom Range State
  const [selectedWeekDate, setSelectedWeekDate] = useState(new Date().toISOString().split('T')[0]);
  const [customWeekStart, setCustomWeekStart] = useState('');
  const [customWeekEnd, setCustomWeekEnd] = useState('');


  // WhatsApp Request Flow State
  const [isRequestModalOpen, setIsRequestModalOpen] = useState(false);
  const [selectedFinanceRep, setSelectedFinanceRep] = useState<string>(''); 
  const [selectedBeneficiary, setSelectedBeneficiary] = useState<string>(''); 
  const [beneficiaryNumber, setBeneficiaryNumber] = useState<string>(''); 
  const [sendOnlyOfferings, setSendOnlyOfferings] = useState(false);

  // AI Loading State
  const [isAutoPlanning, setIsAutoPlanning] = useState(false);
  const [smartPlanRange, setSmartPlanRange] = useState<'ALL' | '1_MONTH' | '2_WEEKS'>('ALL');

  // Settings-aligned category lists
  const incomeCategories = useMemo(
    () => categories.filter((c) => c.type === 'INCOME' || c.type === 'BOTH'),
    [categories]
  );
  const expenseCategories = useMemo(
    () => categories.filter((c) => c.type === 'EXPENSE' || c.type === 'BOTH'),
    [categories]
  );

  const defaultIncomeCategory = useMemo(() => {
    const offerings = incomeCategories.find((c) => normalizeCategoryKey(c.name).includes('offering'));
    return offerings?.name || incomeCategories[0]?.name || 'Offerings and Tithes';
  }, [incomeCategories]);

  const defaultExpenseCategory = useMemo(() => {
    const snacks = expenseCategories.find((c) => normalizeCategoryKey(c.name).includes('snack'));
    return snacks?.name || expenseCategories[0]?.name || 'Snacks and Meals';
  }, [expenseCategories]);

  const [selectedIncomeCategory, setSelectedIncomeCategory] = useState<string>('');
  const [selectedExpenseCategory, setSelectedExpenseCategory] = useState<string>('');

  useEffect(() => {
    if (!selectedIncomeCategory || !incomeCategories.some((c) => c.name === selectedIncomeCategory)) {
      setSelectedIncomeCategory(defaultIncomeCategory);
    }
  }, [defaultIncomeCategory, incomeCategories, selectedIncomeCategory]);

  useEffect(() => {
    if (!selectedExpenseCategory || !expenseCategories.some((c) => c.name === selectedExpenseCategory)) {
      setSelectedExpenseCategory(defaultExpenseCategory);
    }
  }, [defaultExpenseCategory, expenseCategories, selectedExpenseCategory]);

  // --- Weekly Input States ---
  const [offeringsInput, setOfferingsInput] = useState<{type: 'CASH' | 'MOMO', amount: string}[]>([
    { type: 'CASH', amount: '' }
  ]);
  
  // Expenses State: Global Deduction Account + List of Items
  const [expenseSource, setExpenseSource] = useState<'MOMO' | 'CASH'>('CASH');
  const [planInput, setPlanInput] = useState<{item: string, cost: string}[]>([
    { item: '', cost: '' }
  ]);

  // --- Helpers ---
  const getMonthName = (monthIndex: number) => {
    return new Date(2025, monthIndex, 1).toLocaleString('default', { month: 'long' });
  };

  const getQuarterRangeName = (quarterIndex: number) => {
      const startMonth = (quarterIndex - 1) * 3;
      const endMonth = startMonth + 2;
      const start = new Date(2025, startMonth, 1).toLocaleString('default', { month: 'short' });
      const end = new Date(2025, endMonth, 1).toLocaleString('default', { month: 'short' });
      return `${start} - ${end}`;
  };

  const getWeekRange = (dateStr: string) => {
    const date = new Date(dateStr);
    const day = date.getDay();
    const diff = date.getDate() - day + (day === 0 ? -6 : 1);
    const monday = new Date(date.setDate(diff));
    const saturday = new Date(date.setDate(monday.getDate() + 5)); // Mon to Sat
    monday.setHours(0,0,0,0);
    saturday.setHours(23,59,59,999);
    return { start: monday, end: saturday };
  };

  // Lock background page scroll while Request Modal is open
  useEffect(() => {
    if (isRequestModalOpen) {
      const prev = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
      return () => { document.body.style.overflow = prev; };
    }
  }, [isRequestModalOpen]);

  // Sync custom dates when main date picker changes
  useEffect(() => {
      const { start, end } = getWeekRange(selectedWeekDate);
      setCustomWeekStart(start.toISOString().split('T')[0]);
      setCustomWeekEnd(end.toISOString().split('T')[0]);
  }, [selectedWeekDate]);

  const availableYears = useMemo(() => {
    const years = new Set<number>(transactions.map(t => new Date(t.date).getFullYear()));
    years.add(new Date().getFullYear());
    return Array.from(years).sort((a, b) => b - a);
  }, [transactions]);

  // --- Data Calculations: Weekly ---
  const weeklyStats = useMemo(() => {
    // Use custom range if set, otherwise fallback to calculated range
    const start = customWeekStart ? new Date(customWeekStart) : getWeekRange(selectedWeekDate).start;
    const end = customWeekEnd ? new Date(customWeekEnd) : getWeekRange(selectedWeekDate).end;
    
    // Ensure end of day for the end date
    end.setHours(23,59,59,999);
    start.setHours(0,0,0,0);

    const weekTrans = transactions.filter(t => {
      const d = new Date(t.date);
      return !t.isArchived && d >= start && d <= end;
    });

    // P and L Totals (Exclude Transfers)
    const weeklyIncomes = weekTrans.filter(t => t.type === TransactionType.INCOME);
    const weeklyExpenses = weekTrans.filter(t => t.type === TransactionType.EXPENSE);

    const totalIncome = weeklyIncomes.reduce((acc, t) => acc + t.amount, 0);
    const totalExpense = weeklyExpenses.reduce((acc, t) => acc + t.amount, 0);

    // Per-Account Income and Expense Breakdown (aligned with all Settings categories)
    const incomeCash = weeklyIncomes.filter(t => t.accountId === AccountType.CASH).reduce((acc, t) => acc + t.amount, 0);
    const incomeMomo = weeklyIncomes.filter(t => t.accountId === AccountType.MOMO).reduce((acc, t) => acc + t.amount, 0);
    const incomeOther = weeklyIncomes.filter(t => t.accountId === AccountType.OTHER).reduce((acc, t) => acc + t.amount, 0);

    const expenseCash = weeklyExpenses.filter(t => t.accountId === AccountType.CASH).reduce((acc, t) => acc + t.amount, 0);
    const expenseMomo = weeklyExpenses.filter(t => t.accountId === AccountType.MOMO).reduce((acc, t) => acc + t.amount, 0);
    const expenseOther = weeklyExpenses.filter(t => t.accountId === AccountType.OTHER).reduce((acc, t) => acc + t.amount, 0);

    // Respective Account Deduction Balances (Cash stays in Cash; MoMo stays in MoMo)
    const cashBalance = incomeCash - expenseCash;
    const momoBalance = incomeMomo - expenseMomo;
    const otherBalance = incomeOther - expenseOther;
    const netBalance = totalIncome - totalExpense;
    const deficitNeeded = Math.max(0, totalExpense - totalIncome);

    return {
        totalIncome,
        totalExpense,
        offerings: { cash: incomeCash, momo: incomeMomo, other: incomeOther },
        snacks: { cash: expenseCash, momo: expenseMomo, other: expenseOther },
        cashBalance,
        momoBalance,
        otherBalance,
        netBalance,
        deficitNeeded,
        range: `${start.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} - ${end.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`
    };
  }, [transactions, selectedWeekDate, customWeekStart, customWeekEnd]);

  // --- Analytical Calculations ---
  const analyticalData = useMemo(() => {
    // Filter out transfers for P&L Reporting
    let filtered = transactions.filter(t => !t.isArchived && t.type !== TransactionType.TRANSFER && new Date(t.date).getFullYear() === selectedYear);
    
    let chartData: { name: string, income: number, expense: number, sortOrder: number }[] = [];
    
    if (activeTab === 'MONTHLY') {
        filtered = filtered.filter(t => new Date(t.date).getMonth() === selectedMonth);
        filtered.forEach(t => {
            const d = new Date(t.date);
            const weekNum = Math.ceil(d.getDate() / 7);
            const key = `Week ${weekNum}`;
            const existing = chartData.find(c => c.name === key);
            if (existing) {
                if (t.type === TransactionType.INCOME) existing.income += t.amount;
                if (t.type === TransactionType.EXPENSE) existing.expense += t.amount;
            } else {
                chartData.push({ name: key, income: t.type === TransactionType.INCOME ? t.amount : 0, expense: t.type === TransactionType.EXPENSE ? t.amount : 0, sortOrder: weekNum });
            }
        });
    } else if (activeTab === 'QUARTERLY') {
        filtered = filtered.filter(t => {
            const month = new Date(t.date).getMonth();
            const q = Math.floor(month / 3) + 1;
            return q === selectedQuarter;
        });
        
        const startMonth = (selectedQuarter - 1) * 3;
        for (let i = 0; i < 3; i++) {
            const m = startMonth + i;
            const monthName = new Date(2000, m, 1).toLocaleString('default', { month: 'short' });
            chartData.push({ name: monthName, income: 0, expense: 0, sortOrder: i });
        }
        
        filtered.forEach(t => {
            const month = new Date(t.date).getMonth();
            const monthName = new Date(2000, month, 1).toLocaleString('default', { month: 'short' });
            const entry = chartData.find(c => c.name === monthName);
            if (entry) {
                 if (t.type === TransactionType.INCOME) entry.income += t.amount;
                 if (t.type === TransactionType.EXPENSE) entry.expense += t.amount;
            }
        });
    } else if (activeTab === 'YEARLY') {
        Array.from({ length: 12 }).forEach((_, i) => chartData.push({ name: new Date(2000, i, 1).toLocaleString('default', { month: 'short' }), income: 0, expense: 0, sortOrder: i }));
        filtered.forEach(t => {
            const month = new Date(t.date).getMonth();
            const entry = chartData[month];
            if (entry) {
                 if (t.type === TransactionType.INCOME) entry.income += t.amount;
                 if (t.type === TransactionType.EXPENSE) entry.expense += t.amount;
            }
        });
    }
    chartData.sort((a,b) => a.sortOrder - b.sortOrder);

    const totalIncome = filtered.filter(t => t.type === TransactionType.INCOME).reduce((acc, t) => acc + t.amount, 0);
    const totalExpense = filtered.filter(t => t.type === TransactionType.EXPENSE).reduce((acc, t) => acc + t.amount, 0);

    const getTopCategories = (type: TransactionType) => {
        const map: Record<string, number> = {};
        filtered.filter(t => t.type === type).forEach(t => {
            const alignedName = resolveAlignedCategory(t.category, categories);
            map[alignedName] = (map[alignedName] || 0) + t.amount;
        });
        return Object.entries(map).map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value).slice(0, 3);
    };

    const getTopItems = (type: TransactionType) => {
        const map: Record<string, number> = {};
        filtered.filter(t => t.type === type).forEach(t => {
            if (t.meta?.breakdown && Array.isArray(t.meta.breakdown)) {
                t.meta.breakdown.forEach((b: any) => {
                    const name = b.item || 'Unknown Item';
                    map[name] = (map[name] || 0) + Number(b.amount || 0);
                });
            } else {
                const name = t.notes || t.category || 'Expense';
                map[name] = (map[name] || 0) + t.amount;
            }
        });
        return Object.entries(map).map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value).slice(0, 3);
    };

    return {
        chartData, totalIncome, totalExpense, net: totalIncome - totalExpense,
        topIncome: getTopCategories(TransactionType.INCOME), topExpense: getTopCategories(TransactionType.EXPENSE),
        topItems: getTopItems(TransactionType.EXPENSE),
        isEmpty: filtered.length === 0
    };
  }, [transactions, activeTab, selectedYear, selectedMonth, selectedQuarter]);


  // --- Handlers ---
  const handleAddOfferingInput = () => setOfferingsInput([...offeringsInput, { type: 'CASH', amount: '' }]);
  const handleRemoveOfferingInput = (idx: number) => setOfferingsInput(offeringsInput.filter((_, i) => i !== idx));
  
  const handleAddPlanInput = () => setPlanInput([...planInput, { item: '', cost: '' }]);
  const handleRemovePlanInput = (idx: number) => setPlanInput(planInput.filter((_, i) => i !== idx));

  const handleAutoPlan = async () => {
      setIsAutoPlanning(true);
      try {
          const apiKey = getGeminiApiKey();
          if (!apiKey) {
              throw new Error('Gemini API key is not configured. Set VITE_GEMINI_API_KEY in .env.local or deployment secrets.');
          }
          const ai = new GoogleGenAI({ apiKey });
          
          const targetExpenseKey = normalizeCategoryKey(selectedExpenseCategory || defaultExpenseCategory);
          let filteredTransactions = transactions.filter(
            (t) =>
              t.type === TransactionType.EXPENSE &&
              normalizeCategoryKey(resolveAlignedCategory(t.category, categories)) === targetExpenseKey
          );
          
          if (smartPlanRange !== 'ALL') {
              const now = new Date();
              const cutoff = new Date();
              if (smartPlanRange === '1_MONTH') {
                  cutoff.setMonth(now.getMonth() - 1);
              } else if (smartPlanRange === '2_WEEKS') {
                  cutoff.setDate(now.getDate() - 14);
              }
              filteredTransactions = filteredTransactions.filter(t => new Date(t.date) >= cutoff);
          }

          const historyContext = filteredTransactions
            .slice(0, 20)
            .flatMap(t => {
                if (t.meta?.breakdown && Array.isArray(t.meta.breakdown)) {
                    return t.meta.breakdown.map((b: any) => `${b.item}: ${b.amount}`);
                }
                return [`${t.notes || t.category || 'Expense'}: ${t.amount}`];
            })
            .slice(0, 15)
            .join('\n');

          const response = await ai.models.generateContent({
             model: "gemini-3-flash-preview",
             contents: `Extract the EXACT items and their literal prices from the history below. Return up to 5 exact items actually spent. DO NOT invent new generalized items. Return a JSON array. History: ${historyContext}`,
             config: { responseMimeType: "application/json", responseSchema: { type: Type.ARRAY, items: { type: Type.OBJECT, properties: { item: { type: Type.STRING }, cost: { type: Type.STRING } } } } }
          });
          
          const raw = JSON.parse(response.text);
          setPlanInput(raw);
      } catch (e) { console.error(e); alert("AI Auto-Plan failed."); } 
      finally { setIsAutoPlanning(false); }
  };

  const saveWeeklyData = () => {
    const entryDate = selectedWeekDate;
    const batchToAdd: Omit<Transaction, 'id'>[] = [];
    const incomeCat = resolveAlignedCategory(selectedIncomeCategory || defaultIncomeCategory, categories);
    const expenseCat = resolveAlignedCategory(selectedExpenseCategory || defaultExpenseCategory, categories);

    // 1. Process Income (Keep Cash strictly within Cash; do NOT auto-transfer to MoMo)
    offeringsInput.forEach(entry => {
      if (entry.amount && Number(entry.amount) > 0) {
        batchToAdd.push({
          date: entryDate,
          type: TransactionType.INCOME,
          category: incomeCat,
          amount: Number(entry.amount),
          accountId: entry.type === 'CASH' ? AccountType.CASH : AccountType.MOMO,
          isArchived: false
        });
      }
    });

    // 2. Process Expenses (Deduct from the selected deduction account)
    const validPlanItems = planInput.filter(p => p.item && p.cost && Number(p.cost) > 0);
    if (validPlanItems.length > 0) {
      const accountForExpenses = expenseSource === 'CASH' ? AccountType.CASH : AccountType.MOMO;
      const totalAmount = validPlanItems.reduce((sum, item) => sum + Number(item.cost), 0);
      const itemNotes = validPlanItems.map(p => p.item).join(', ');

      batchToAdd.push({
          date: entryDate,
          type: TransactionType.EXPENSE,
          category: expenseCat,
          amount: totalAmount,
          accountId: accountForExpenses,
          notes: `Weekly Items: ${itemNotes}`,
          isArchived: false,
          meta: { 
              isPlan: true, 
              breakdown: validPlanItems.map(p => ({ item: p.item, amount: Number(p.cost) })) 
          }
      });
    }

    if (batchToAdd.length > 0) {
      onAddTransaction(batchToAdd);
      onNotify?.(`Saved ${batchToAdd.length} weekly record(s) to their respective accounts.`, 'success');
      setOfferingsInput([{ type: 'CASH', amount: '' }]);
      setPlanInput([{ item: '', cost: '' }]);
    } else {
      onNotify?.('Enter at least one income or expense item to commit.', 'error');
    }
  };

  const handleShareClick = () => {
      if (activeTab === 'WEEKLY') {
          // Do not prefill users - User must select
          const antoinetteUser = users.find(u => u.name.toLowerCase().includes('antoinette') && u.role === 'VIEWER');
          if (sendOnlyOfferings && antoinetteUser) {
              setSelectedFinanceRep(antoinetteUser.name);
          } else {
              setSelectedFinanceRep("");
          }
          setSelectedBeneficiary("");
          setBeneficiaryNumber("");
          
          setIsRequestModalOpen(true);
      } else {
          generateAndOpenWhatsApp();
      }
  };

  const generateAndOpenWhatsApp = () => {
    // Generate DD/MM/YYYY Format
    const reportDate = new Date().toLocaleDateString('en-GB', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric'
    });

    let text = `*CM ${activeTab} Report*\n`;
    text += `${reportDate}\n`;
    text += `---------------------------\n`;

    if (activeTab === 'WEEKLY') {
      if (sendOnlyOfferings) {
          text += `*INCOME AND OFFERINGS*\nCash: ${formatCurrency(weeklyStats.offerings.cash)}\nMoMo: ${formatCurrency(weeklyStats.offerings.momo)}\n\n*Total Income: ${formatCurrency(weeklyStats.totalIncome)}*\n\n`;
          let repName = selectedFinanceRep ? selectedFinanceRep.split(' ')[0] : 'Antoinette';
          text += `Hello ${repName}, this is the total offering for Sunday.\n`;
      } else {
          text += `*INCOME*\nCash: ${formatCurrency(weeklyStats.offerings.cash)}\nMoMo: ${formatCurrency(weeklyStats.offerings.momo)}`;
          if (weeklyStats.offerings.other > 0) text += `\nOthers: ${formatCurrency(weeklyStats.offerings.other)}`;
          text += `\n*Total Income: ${formatCurrency(weeklyStats.totalIncome)}*\n\n`;
          
          text += `*EXPENSES (By Deduction Account)*\n`;
          const start = customWeekStart ? new Date(customWeekStart) : getWeekRange(selectedWeekDate).start;
          const end = customWeekEnd ? new Date(customWeekEnd) : getWeekRange(selectedWeekDate).end;
          end.setHours(23,59,59,999);
          
          const weeklyExpenses = transactions.filter(t => !t.isArchived && t.type === TransactionType.EXPENSE && new Date(t.date) >= start && new Date(t.date) <= end);

          if (weeklyExpenses.length > 0) {
              weeklyExpenses.forEach(t => {
                  const accLabel = t.accountId === AccountType.CASH ? 'Cash' : t.accountId === AccountType.MOMO ? 'MoMo' : 'Others';
                  if (t.meta?.breakdown && Array.isArray(t.meta.breakdown)) {
                      t.meta.breakdown.forEach((item: {item: string, amount: number}) => text += `- ${item.item}: ${formatCurrency(item.amount)} (${accLabel})\n`);
                  } else {
                      const alignedCat = resolveAlignedCategory(t.category, categories);
                      text += `- ${t.notes || alignedCat}: ${formatCurrency(t.amount)} (${accLabel})\n`;
                  }
              });
          } else { text += `No expenses recorded.\n`; }
          
          text += `\nCash Spent: ${formatCurrency(weeklyStats.snacks.cash)}\nMoMo Spent: ${formatCurrency(weeklyStats.snacks.momo)}`;
          if (weeklyStats.snacks.other > 0) text += `\nOthers Spent: ${formatCurrency(weeklyStats.snacks.other)}`;
          text += `\n*Total Expenses: ${formatCurrency(weeklyStats.totalExpense)}*\n\n`;

          // Clear Deduction Breakdown
          text += `*DEDUCTION SUMMARY*\n`;
          text += `Cash Balance: ${formatCurrency(weeklyStats.offerings.cash)} - ${formatCurrency(weeklyStats.snacks.cash)} = ${formatCurrency(weeklyStats.cashBalance)}\n`;
          text += `MoMo Balance: ${formatCurrency(weeklyStats.offerings.momo)} - ${formatCurrency(weeklyStats.snacks.momo)} = ${formatCurrency(weeklyStats.momoBalance)}\n`;
          text += `Net Position: ${formatCurrency(weeklyStats.totalIncome)} - ${formatCurrency(weeklyStats.totalExpense)} = ${formatCurrency(weeklyStats.netBalance)}\n\n`;

          if (weeklyStats.deficitNeeded > 0) {
              text += `*REMAINING AMOUNT NEEDED: ${formatCurrency(weeklyStats.deficitNeeded)}*\n\n`;
              text += `Hello @${selectedFinanceRep}, total expenses (${formatCurrency(weeklyStats.totalExpense)}) exceeded available weekly income (${formatCurrency(weeklyStats.totalIncome)}) by *${formatCurrency(weeklyStats.deficitNeeded)}*. After applying the available income above, could you kindly assist CM with the remaining *${formatCurrency(weeklyStats.deficitNeeded)}* to ${beneficiaryNumber} (${selectedBeneficiary})?\n`;
          } else {
              text += `Hello @${selectedFinanceRep}, weekly expenses (${formatCurrency(weeklyStats.totalExpense)}) are fully covered by available income (${formatCurrency(weeklyStats.totalIncome)}), leaving a net balance of *${formatCurrency(weeklyStats.netBalance)}*. No additional top-up is required this week.\n`;
          }
      }
    } else if (activeTab === 'QUARTERLY') {
        const qName = `Q${selectedQuarter}`;
        const qRange = getQuarterRangeName(selectedQuarter);
        
        text += `*Quarterly Report: ${qName}*\n`;
        text += `Period: ${qRange} ${selectedYear}\n\n`;
        
        text += `Income: ${formatCurrency(analyticalData.totalIncome)}\n`;
        text += `Expense: ${formatCurrency(analyticalData.totalExpense)}\n`;
        text += `*Net: ${formatCurrency(analyticalData.net)}*\n`;

    } else {
      text += `*Period:* ${selectedYear} ${activeTab === 'MONTHLY' ? getMonthName(selectedMonth) : ''}\n\n`;
      text += `Income: ${formatCurrency(analyticalData.totalIncome)}\nExpense: ${formatCurrency(analyticalData.totalExpense)}\n*Net: ${formatCurrency(analyticalData.net)}*\n`;
    }

    let phoneParams = '';
    if (selectedFinanceRep) {
        const targetUser = users.find(u => u.name === selectedFinanceRep);
        if (targetUser?.phone) {
            let phoneClean = targetUser.phone.replace(/\D/g, '');
            // default to ghana dialing code if local format
            if (phoneClean.startsWith('0') && phoneClean.length === 10) {
                phoneClean = '233' + phoneClean.substring(1);
            }
            phoneParams = `${phoneClean}`;
        }
    }

    if (phoneParams) {
        window.open(`https://wa.me/${phoneParams}?text=${encodeURIComponent(text)}`, '_blank');
    } else {
        window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank');
    }
    setIsRequestModalOpen(false); 
  };

  return (
    <div className="space-y-6">
      <div className="bg-white rounded-[2rem] shadow-xl shadow-gray-200/50 border border-gray-100 overflow-hidden">
        {/* Tab Navigation */}
        <div className="flex flex-wrap border-b border-gray-100 bg-gray-50/50">
          {(isReportsOnlyUser ? ['WEEKLY'] : ['WEEKLY', 'MONTHLY', 'QUARTERLY', 'YEARLY'] as ReportType[]).map(tab => (
            <button key={tab} onClick={() => setActiveTab(tab)} className={`flex-1 min-w-[50%] sm:min-w-[25%] px-4 py-4 md:py-6 text-[10px] font-black uppercase tracking-[0.2em] transition-all relative whitespace-nowrap ${activeTab === tab ? 'text-primary' : 'text-gray-400 hover:text-gray-600'}`}>
              {tab}
              {activeTab === tab && <div className="absolute bottom-0 left-0 right-0 h-1 bg-primary rounded-t-full mx-4 sm:mx-8 animate-in slide-in-from-bottom-2 duration-300" />}
            </button>
          ))}
        </div>

        <div className="p-4 sm:p-6 md:p-10 min-h-[500px]">
          {/* Header Controls */}
          <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center mb-6 lg:mb-10 gap-6">
            <div className="flex flex-col">
              <h3 className="text-2xl sm:text-3xl font-black text-gray-900 tracking-tighter capitalize">{activeTab.toLowerCase()} Overview</h3>
              <div className="flex items-center gap-2 mt-2">
                 {activeTab === 'WEEKLY' ? (
                     <span className="text-xs font-bold text-gray-400 flex items-center gap-2 bg-gray-100 px-3 py-1.5 rounded-full w-fit">
                        <Calendar size={14} className="text-primary"/> {weeklyStats.range}
                     </span>
                 ) : (
                    <span className="text-xs font-bold text-gray-400 uppercase tracking-widest">
                        {activeTab === 'MONTHLY' ? getMonthName(selectedMonth) : ''} 
                        {activeTab === 'QUARTERLY' ? `Q${selectedQuarter} (${getQuarterRangeName(selectedQuarter)})` : ''}
                        {' '}{selectedYear}
                    </span>
                 )}
              </div>
            </div>
            
            <div className="flex flex-col sm:flex-row gap-3 w-full lg:w-auto">
               {activeTab !== 'WEEKLY' && (
                   <div className="flex gap-2">
                        {activeTab === 'MONTHLY' && (
                             <div className="relative flex-1 sm:flex-none">
                                <select value={selectedMonth} onChange={(e) => setSelectedMonth(Number(e.target.value))} className="w-full appearance-none bg-gray-50 border border-gray-200 text-gray-700 text-xs font-black uppercase tracking-widest py-4 pl-4 pr-10 rounded-2xl focus:outline-none focus:ring-4 focus:ring-primary/10 cursor-pointer">
                                    {Array.from({length: 12}).map((_, i) => <option key={i} value={i}>{getMonthName(i)}</option>)}
                                </select>
                                <ChevronDown size={14} className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
                             </div>
                        )}
                        {activeTab === 'QUARTERLY' && (
                             <div className="relative flex-1 sm:flex-none">
                                <select value={selectedQuarter} onChange={(e) => setSelectedQuarter(Number(e.target.value))} className="w-full appearance-none bg-gray-50 border border-gray-200 text-gray-700 text-xs font-black uppercase tracking-widest py-4 pl-4 pr-10 rounded-2xl focus:outline-none focus:ring-4 focus:ring-primary/10 cursor-pointer">
                                    {[1, 2, 3, 4].map(q => <option key={q} value={q}>Q{q} ({getQuarterRangeName(q)})</option>)}
                                </select>
                                <ChevronDown size={14} className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
                             </div>
                        )}
                        <div className="relative flex-1 sm:flex-none">
                            <select value={selectedYear} onChange={(e) => setSelectedYear(Number(e.target.value))} className="w-full appearance-none bg-gray-50 border border-gray-200 text-gray-700 text-xs font-black uppercase tracking-widest py-4 pl-4 pr-10 rounded-2xl focus:outline-none focus:ring-4 focus:ring-primary/10 cursor-pointer">
                                {availableYears.map(y => <option key={y} value={y}>{y}</option>)}
                            </select>
                            <ChevronDown size={14} className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
                        </div>
                   </div>
               )}

              {activeTab === 'WEEKLY' && (
                <div className="flex flex-col sm:flex-row gap-2">
                    <input type="date" title="Select Week" className="p-3 border border-gray-200 rounded-2xl text-sm font-bold bg-white focus:ring-4 focus:ring-primary/10 outline-none w-full sm:w-auto"
                      value={selectedWeekDate} onChange={(e) => setSelectedWeekDate(e.target.value)} />
                    
                    <div className="flex items-center gap-1 bg-gray-50 rounded-2xl p-1 border border-gray-100">
                        <input type="date" className="bg-transparent text-[10px] font-bold outline-none p-2 w-24 text-gray-500" 
                            value={customWeekStart} onChange={(e) => setCustomWeekStart(e.target.value)} />
                        <span className="text-gray-300">-</span>
                        <input type="date" className="bg-transparent text-[10px] font-bold outline-none p-2 w-24 text-gray-500" 
                            value={customWeekEnd} onChange={(e) => setCustomWeekEnd(e.target.value)} />
                    </div>
                </div>
              )}
              
              <button onClick={handleShareClick} className="flex items-center justify-center px-6 py-4 bg-[#25D366] text-white text-xs font-black uppercase tracking-widest rounded-2xl hover:bg-[#128C7E] transition-all shadow-xl whitespace-nowrap active:scale-95 w-full lg:w-auto">
                <MessageCircle size={18} className="mr-2" /> <span className="hidden sm:inline">Share on WhatsApp</span><span className="sm:hidden">Share</span>
              </button>
            </div>
          </div>

          {/* --- WEEKLY VIEW CONTENT --- */}
          {activeTab === 'WEEKLY' && (
            <div className="space-y-8 sm:space-y-10 animate-in fade-in slide-in-from-bottom-4 duration-700">
              {/* Stats Grid - Income, Expenses, and Respective Account Deduction Balance */}
              <div className={`grid grid-cols-1 ${!isReportsOnlyUser ? 'md:grid-cols-3' : ''} gap-4 sm:gap-5`}>
                {!isReportsOnlyUser && (
                <div className="bg-emerald-50/60 p-5 sm:p-6 rounded-2xl sm:rounded-3xl border border-emerald-100 relative overflow-hidden">
                  <TrendingUp className="absolute -bottom-4 -right-4 text-emerald-200 opacity-20" size={100} />
                  <h4 className="text-[10px] font-black text-emerald-700 uppercase tracking-widest mb-4">Weekly Income</h4>
                  <div className="space-y-2.5 relative z-10">
                    <div className="flex justify-between border-b border-emerald-100 pb-1.5"><span className="text-xs font-bold text-emerald-600">CASH</span><span className="font-mono font-bold text-emerald-900 tabular-nums">{formatCurrency(weeklyStats.offerings.cash)}</span></div>
                    <div className="flex justify-between border-b border-emerald-100 pb-1.5"><span className="text-xs font-bold text-emerald-600">MoMo</span><span className="font-mono font-bold text-emerald-900 tabular-nums">{formatCurrency(weeklyStats.offerings.momo)}</span></div>
                    <div className="pt-1 flex justify-between items-center"><span className="text-xs font-black text-emerald-900">TOTAL</span><span className="text-xl font-black text-emerald-950 tabular-nums whitespace-nowrap">{formatCurrency(weeklyStats.totalIncome)}</span></div>
                  </div>
                </div>
                )}

                <div className="bg-rose-50/60 p-5 sm:p-6 rounded-2xl sm:rounded-3xl border border-rose-100 relative overflow-hidden">
                  <TrendingDown className="absolute -bottom-4 -right-4 text-rose-200 opacity-20" size={100} />
                  <h4 className="text-[10px] font-black text-rose-700 uppercase tracking-widest mb-4">Weekly Expenses</h4>
                  <div className="space-y-2.5 relative z-10">
                    <div className="flex justify-between border-b border-rose-100 pb-1.5"><span className="text-xs font-bold text-rose-600">CASH</span><span className="font-mono font-bold text-rose-900 tabular-nums">{formatCurrency(weeklyStats.snacks.cash)}</span></div>
                    <div className="flex justify-between border-b border-rose-100 pb-1.5"><span className="text-xs font-bold text-rose-600">MoMo</span><span className="font-mono font-bold text-rose-900 tabular-nums">{formatCurrency(weeklyStats.snacks.momo)}</span></div>
                    <div className="pt-1 flex justify-between items-center"><span className="text-xs font-black text-rose-900">TOTAL</span><span className="text-xl font-black text-rose-950 tabular-nums whitespace-nowrap">{formatCurrency(weeklyStats.totalExpense)}</span></div>
                  </div>
                </div>

                {!isReportsOnlyUser && (
                <div className={`p-5 sm:p-6 rounded-2xl sm:rounded-3xl border relative overflow-hidden ${weeklyStats.deficitNeeded > 0 ? 'bg-amber-50/80 border-amber-200' : 'bg-sky-50/60 border-sky-100'}`}>
                  <h4 className={`text-[10px] font-black uppercase tracking-widest mb-4 ${weeklyStats.deficitNeeded > 0 ? 'text-amber-700' : 'text-sky-700'}`}>
                    {weeklyStats.deficitNeeded > 0 ? 'Deduction and Deficit Needed' : 'Account Balance After Deduction'}
                  </h4>
                  <div className="space-y-2.5 relative z-10">
                    <div className="flex justify-between border-b border-black/5 pb-1.5"><span className="text-xs font-bold text-slate-600">CASH NET</span><span className={`font-mono font-bold tabular-nums ${weeklyStats.cashBalance < 0 ? 'text-rose-600' : 'text-slate-900'}`}>{formatCurrency(weeklyStats.cashBalance)}</span></div>
                    <div className="flex justify-between border-b border-black/5 pb-1.5"><span className="text-xs font-bold text-slate-600">MoMo NET</span><span className={`font-mono font-bold tabular-nums ${weeklyStats.momoBalance < 0 ? 'text-rose-600' : 'text-slate-900'}`}>{formatCurrency(weeklyStats.momoBalance)}</span></div>
                    <div className="pt-1 flex justify-between items-center">
                      <span className={`text-xs font-black ${weeklyStats.deficitNeeded > 0 ? 'text-amber-900' : 'text-sky-900'}`}>
                        {weeklyStats.deficitNeeded > 0 ? 'REQUEST DEFICIT' : 'NET SURPLUS'}
                      </span>
                      <span className={`text-xl font-black tabular-nums whitespace-nowrap ${weeklyStats.deficitNeeded > 0 ? 'text-amber-800' : 'text-sky-950'}`}>
                        {formatCurrency(weeklyStats.deficitNeeded > 0 ? weeklyStats.deficitNeeded : weeklyStats.netBalance)}
                      </span>
                    </div>
                  </div>
                </div>
                )}
              </div>

              {/* Weekly Input Section */}
              <div className={`grid grid-cols-1 ${!isReportsOnlyUser ? 'lg:grid-cols-2' : ''} gap-6 sm:gap-8`}>
                {/* Offerings / Income Input Card */}
                {!isReportsOnlyUser && (
                <div className="bg-white border-2 border-emerald-50 rounded-[2rem] shadow-sm p-5 sm:p-6">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
                    <div className="flex items-center gap-3">
                      <div className="p-2.5 bg-emerald-50 rounded-xl text-emerald-600"><Plus size={20}/></div>
                      <div>
                        <h3 className="font-black text-emerald-900 uppercase tracking-widest text-xs">Income Entry</h3>
                        <p className="text-[10px] font-semibold text-gray-400">Cash stays in Cash; MoMo stays in MoMo</p>
                      </div>
                    </div>
                    <select
                      aria-label="Select income category"
                      value={selectedIncomeCategory}
                      onChange={(e) => setSelectedIncomeCategory(e.target.value)}
                      className="text-[11px] font-bold bg-emerald-50/70 text-emerald-900 rounded-xl px-3 py-2 outline-none border border-emerald-100 cursor-pointer"
                    >
                      {incomeCategories.map((c) => (
                        <option key={c.id} value={c.name}>{c.name}</option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-4">
                    {offeringsInput.map((entry, idx) => (
                      <div key={idx} className="p-3 bg-gray-50/50 rounded-2xl border border-gray-100 flex gap-3 items-center">
                        <select className="p-2 bg-white rounded-xl border border-gray-100 text-[10px] font-black uppercase tracking-widest outline-none w-20 shrink-0" value={entry.type} onChange={(e) => { const n = [...offeringsInput]; n[idx].type = e.target.value as any; setOfferingsInput(n); }}>
                          <option value="CASH">CASH</option><option value="MOMO">MOMO</option>
                        </select>
                        <input type="number" placeholder="0.00" className="flex-1 min-w-0 p-2 bg-transparent text-sm font-bold outline-none" value={entry.amount} onChange={(e) => { const n = [...offeringsInput]; n[idx].amount = e.target.value; setOfferingsInput(n); }} />
                        
                        {/* Always show delete button if more than 1 item, formatted for mobile */}
                        {offeringsInput.length > 1 && (
                            <button onClick={() => handleRemoveOfferingInput(idx)} className="p-2.5 bg-rose-50 text-rose-500 rounded-xl hover:bg-rose-100 shrink-0 active:scale-95 transition-transform">
                                <Trash2 size={16} />
                            </button>
                        )}
                      </div>
                    ))}
                    <button onClick={handleAddOfferingInput} className="w-full py-3 bg-emerald-50 text-emerald-600 rounded-xl text-[10px] font-black uppercase tracking-widest hover:bg-emerald-100 transition-colors">+ Add Source</button>
                  </div>
                </div>
                )}

                {/* Expenses Input Card */}
                <div className="bg-white border-2 border-primary/5 rounded-[2rem] shadow-sm p-6 relative">
                  <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between mb-6 gap-4">
                      <div className="flex items-center gap-3">
                          <div className="p-2.5 bg-primary/5 rounded-xl text-primary"><PieChart size={20}/></div>
                          <div>
                             <h3 className="font-black text-primary uppercase tracking-widest text-xs">Expenses</h3>
                             <div className="flex flex-wrap items-center gap-1.5 mt-1">
                                <span className="text-[9px] font-bold text-gray-400">DEDUCT FROM</span>
                                <select 
                                    value={expenseSource}
                                    onChange={(e) => setExpenseSource(e.target.value as 'MOMO' | 'CASH')}
                                    className="text-[10px] font-black uppercase tracking-wider bg-gray-100 rounded-lg px-2 py-1 outline-none cursor-pointer border-none text-gray-700 hover:bg-gray-200"
                                >
                                    <option value="CASH">CASH</option>
                                    <option value="MOMO">MOMO</option>
                                </select>
                                <select
                                    aria-label="Select expense category"
                                    value={selectedExpenseCategory}
                                    onChange={(e) => setSelectedExpenseCategory(e.target.value)}
                                    className="text-[10px] font-bold bg-teal-50 text-teal-900 rounded-lg px-2 py-1 outline-none cursor-pointer border border-teal-100"
                                >
                                    {expenseCategories.map((c) => (
                                      <option key={c.id} value={c.name}>{c.name}</option>
                                    ))}
                                </select>
                             </div>
                          </div>
                      </div>
                      <div className="flex items-center gap-2 w-full sm:w-auto justify-between sm:justify-start bg-violet-50/50 sm:bg-transparent p-2 sm:p-0 rounded-2xl sm:rounded-none">
                          <select 
                              value={smartPlanRange}
                              onChange={(e) => setSmartPlanRange(e.target.value as any)}
                              className="text-[9px] font-black uppercase tracking-widest bg-violet-50 rounded-lg px-2 py-2 sm:py-1.5 outline-none cursor-pointer border-none text-violet-700 hover:bg-violet-100 flex-1 sm:flex-none"
                              title="Smart Plan History Range"
                          >
                              <option value="ALL">All History</option>
                              <option value="1_MONTH">Past Month</option>
                              <option value="2_WEEKS">Past 2 Weeks</option>
                          </select>
                          <button onClick={handleAutoPlan} disabled={isAutoPlanning} className="flex items-center justify-center gap-2 px-4 py-2 sm:px-3 sm:py-1.5 bg-violet-100 text-violet-700 rounded-full text-[9px] font-black uppercase tracking-widest hover:bg-violet-200 transition-colors disabled:opacity-50">
                             {isAutoPlanning ? <Loader2 size={12} className="animate-spin" /> : <Sparkles size={12} />}<span className="whitespace-nowrap">{isAutoPlanning ? 'Thinking...' : 'Smart Plan'}</span>
                          </button>
                      </div>
                  </div>

                  <div className="space-y-4">
                    {planInput.map((entry, idx) => (
                      <div key={idx} className="p-3 bg-gray-50/50 rounded-2xl border border-gray-100 flex flex-col sm:flex-row gap-4 items-start sm:items-center">
                        <input type="text" placeholder="Item Description" className="w-full sm:flex-1 p-2 bg-white rounded-xl border border-gray-100 text-xs font-bold outline-none" value={entry.item} onChange={(e) => { const n = [...planInput]; n[idx].item = e.target.value; setPlanInput(n); }} />
                        <div className="flex items-center justify-between w-full sm:w-auto shrink-0">
                            <span className="text-gray-400 text-xs font-bold pl-1 hidden sm:inline mr-2">GHS</span>
                            <div className="flex items-center gap-2 flex-1 sm:flex-none">
                                <input type="number" placeholder="0.00" className="w-full sm:w-24 p-2 bg-white sm:bg-transparent rounded-xl sm:rounded-none border-gray-100 sm:border-none border text-sm font-bold outline-none" value={entry.cost} onChange={(e) => { const n = [...planInput]; n[idx].cost = e.target.value; setPlanInput(n); }} />
                                {planInput.length > 1 && <button onClick={() => handleRemovePlanInput(idx)} className="p-2 text-rose-400 bg-rose-50 rounded-xl sm:bg-transparent sm:rounded-none hover:text-rose-600 shrink-0"><Trash2 size={16} /></button>}
                            </div>
                        </div>
                      </div>
                    ))}
                    <button onClick={handleAddPlanInput} className="w-full py-3 bg-primary/5 text-primary rounded-xl text-[10px] font-black uppercase tracking-widest hover:bg-primary/10 transition-colors">+ Add Item</button>
                  </div>
                </div>
              </div>

              <div className="flex justify-center xl:justify-end pb-10 sm:pb-0">
                <button onClick={saveWeeklyData} className="w-full sm:w-auto px-12 py-5 bg-primary text-white text-xs font-black uppercase tracking-[0.2em] rounded-[2rem] shadow-2xl shadow-primary/40 hover:bg-teal-800 hover:scale-105 active:scale-95 transition-all">
                  <Save size={20} className="inline mr-3"/> Commit Weekly Report
                </button>
              </div>
            </div>
          )}

          {/* --- ANALYTICAL VIEWS (Monthly, Quarterly, Yearly) --- */}
          {activeTab !== 'WEEKLY' && (
             <div className="animate-in fade-in duration-500 space-y-8">
                {analyticalData.isEmpty ? (
                    <div className="flex flex-col items-center justify-center py-20">
                         <div className="p-8 bg-gray-50 rounded-[3rem] mb-6 animate-pulse"><BarChart2 size={60} className="text-gray-200" /></div>
                         <p className="text-lg font-black text-gray-900 tracking-tighter uppercase">No Financial Data</p>
                    </div>
                ) : (
                    <>
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 sm:gap-6">
                            <div className="bg-emerald-50/50 p-6 rounded-[2rem] border border-emerald-100">
                                <p className="text-[10px] font-black text-emerald-600 uppercase tracking-widest">Period Income</p>
                                <p className="text-3xl font-black text-emerald-900 mt-2 tracking-tighter">{formatCurrency(analyticalData.totalIncome)}</p>
                            </div>
                            <div className="bg-rose-50/50 p-6 rounded-[2rem] border border-rose-100">
                                <p className="text-[10px] font-black text-rose-600 uppercase tracking-widest">Period Expenses</p>
                                <p className="text-3xl font-black text-rose-900 mt-2 tracking-tighter">{formatCurrency(analyticalData.totalExpense)}</p>
                            </div>
                            <div className="bg-white p-6 rounded-[2rem] border border-gray-100 shadow-lg shadow-gray-100">
                                <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest">Net Balance (P&L)</p>
                                <p className={`text-3xl font-black mt-2 tracking-tighter ${analyticalData.net >= 0 ? 'text-primary' : 'text-rose-500'}`}>{formatCurrency(analyticalData.net)}</p>
                            </div>
                        </div>

                        <div className="bg-white p-6 sm:p-8 rounded-[2.5rem] shadow-xl shadow-gray-100 border border-gray-100">
                            <h4 className="text-sm font-black text-gray-900 uppercase tracking-widest mb-6 flex items-center gap-2"><TrendingUp size={16} className="text-primary"/> Financial Trend Analysis</h4>
                            <div className="h-[300px] w-full">
                                <ResponsiveContainer width="100%" height="100%">
                                    <BarChart data={analyticalData.chartData} barSize={20}>
                                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f3f4f6" />
                                        <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{fill: '#9ca3af', fontSize: 10}} dy={10} />
                                        <YAxis axisLine={false} tickLine={false} tick={{fill: '#9ca3af', fontSize: 10}} />
                                        <Tooltip contentStyle={{ borderRadius: '12px', border: 'none', boxShadow: '0 10px 15px -3px rgb(0 0 0 / 0.1)' }} formatter={(value: number) => formatCurrency(value)} cursor={{fill: '#f9fafb'}} />
                                        <Legend iconType="circle" wrapperStyle={{paddingTop: '20px'}} />
                                        <Bar dataKey="income" name="Income" fill="#10b981" radius={[4, 4, 0, 0]} />
                                        <Bar dataKey="expense" name="Expenses" fill="#f43f5e" radius={[4, 4, 0, 0]} />
                                    </BarChart>
                                </ResponsiveContainer>
                            </div>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-6">
                             <div className="bg-white p-6 sm:p-8 rounded-[2.5rem] shadow-xl shadow-gray-100 border border-gray-100">
                                <h4 className="text-sm font-black text-gray-900 uppercase tracking-widest mb-6 border-b border-gray-50 pb-4">Top 3 Expense Items</h4>
                                <div className="space-y-4">
                                    {analyticalData.topItems.map((item, idx) => (
                                        <div key={idx} className="flex justify-between items-center group">
                                            <div className="flex items-center gap-3">
                                                <div className="w-8 h-8 rounded-full bg-rose-50 text-rose-500 flex items-center justify-center font-bold text-xs">{idx + 1}</div>
                                                <span className="font-bold text-gray-700">{item.name}</span>
                                            </div>
                                            <span className="font-black text-gray-900 group-hover:text-rose-500 transition-colors">{formatCurrency(item.value)}</span>
                                        </div>
                                    ))}
                                    {analyticalData.topItems.length === 0 && <div className="text-gray-400 text-sm font-bold text-center py-4">No specific items found</div>}
                                </div>
                             </div>
                             <div className="bg-white p-6 sm:p-8 rounded-[2.5rem] shadow-xl shadow-gray-100 border border-gray-100">
                                <h4 className="text-sm font-black text-gray-900 uppercase tracking-widest mb-6 border-b border-gray-50 pb-4">Top 3 Categories</h4>
                                <div className="space-y-4">
                                    {analyticalData.topExpense.map((item, idx) => (
                                        <div key={idx} className="flex justify-between items-center group">
                                            <div className="flex items-center gap-3">
                                                <div className="w-8 h-8 rounded-full bg-violet-50 text-violet-500 flex items-center justify-center font-bold text-xs">{idx + 1}</div>
                                                <span className="font-bold text-gray-700">{item.name}</span>
                                            </div>
                                            <span className="font-black text-gray-900 group-hover:text-violet-500 transition-colors">{formatCurrency(item.value)}</span>
                                        </div>
                                    ))}
                                    {analyticalData.topExpense.length === 0 && <div className="text-gray-400 text-sm font-bold text-center py-4">No categories found</div>}
                                </div>
                             </div>
                        </div>
                    </>
                )}
             </div>
          )}
        </div>
      </div>
      {/* Request Modal - Portaled to document.body with clean light backdrop and native select dropdowns */}
      {isRequestModalOpen && createPortal(
          <div className="fixed inset-0 z-[120] flex items-center justify-center p-3 md:p-4 bg-slate-100/90 backdrop-blur-md animate-fade-in">
              <div className="bg-white rounded-3xl shadow-2xl border border-slate-200 w-full max-w-md overflow-hidden animate-scale-in max-h-[92dvh] flex flex-col">
                  <div className={`px-5 py-4 border-b flex items-start justify-between gap-2 ${weeklyStats.deficitNeeded > 0 ? 'bg-amber-50/70 border-amber-100' : 'bg-sky-50/70 border-sky-100'}`}>
                      <div>
                        <h3 className={`text-base font-black uppercase tracking-tight ${weeklyStats.deficitNeeded > 0 ? 'text-amber-950' : 'text-sky-950'}`}>
                          {weeklyStats.deficitNeeded > 0 ? 'Deficit Funding Request' : 'Weekly Financial Summary'}
                        </h3>
                        <p className={`text-xs font-medium mt-1 ${weeklyStats.deficitNeeded > 0 ? 'text-amber-800' : 'text-sky-800'}`}>
                          {weeklyStats.deficitNeeded > 0 ? (
                            <>Expenses ({formatCurrency(weeklyStats.totalExpense)}) exceed Income ({formatCurrency(weeklyStats.totalIncome)}). Requesting remaining <span className="font-black">{formatCurrency(weeklyStats.deficitNeeded)}</span>.</>
                          ) : (
                            <>Income ({formatCurrency(weeklyStats.totalIncome)}) covers Expenses ({formatCurrency(weeklyStats.totalExpense)}). Net balance: <span className="font-black">{formatCurrency(weeklyStats.netBalance)}</span>.</>
                          )}
                        </p>
                      </div>
                      <button onClick={() => setIsRequestModalOpen(false)} aria-label="Close modal" className="p-1.5 bg-white/80 rounded-xl text-gray-500 hover:text-gray-900 shrink-0">
                        <X size={16} />
                      </button>
                  </div>
                  <div className="p-4 sm:p-5 space-y-3.5 overflow-y-auto no-scrollbar">
                      <div className="flex items-center gap-2.5">
                          <input 
                              type="checkbox" 
                              id="sendOnlyOfferings" 
                              checked={sendOnlyOfferings} 
                              onChange={(e) => {
                                  setSendOnlyOfferings(e.target.checked);
                                  if (e.target.checked) {
                                      const antoinetteUser = users.find(u => u.name.toLowerCase().includes('antoinette') && u.role === 'VIEWER');
                                      setSelectedFinanceRep(antoinetteUser ? antoinetteUser.name : '');
                                  } else {
                                      setSelectedFinanceRep('');
                                  }
                              }} 
                              className="w-4 h-4 rounded text-primary focus:ring-primary accent-primary shrink-0" 
                          />
                          <label htmlFor="sendOnlyOfferings" className="text-[11px] font-bold text-gray-700 cursor-pointer">
                              Send only total offering to Viewer {users.find(u => u.name.toLowerCase().includes('antoinette')) ? '(Antoinette Mireku)' : ''}
                          </label>
                      </div>
                      <div>
                          <label className="text-[10px] font-bold text-gray-500 mb-1 block uppercase tracking-wider">Request To</label>
                          <select
                            aria-label="Select recipient"
                            className="w-full px-3.5 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs sm:text-sm font-bold outline-none focus:border-primary bg-white cursor-pointer"
                            value={selectedFinanceRep}
                            onChange={(e) => setSelectedFinanceRep(e.target.value)}
                          >
                            <option value="">{sendOnlyOfferings ? 'Select Viewer...' : 'Select Finance Rep...'}</option>
                            {users
                              .filter((u) => sendOnlyOfferings ? u.role === 'VIEWER' : (u.role === 'FINANCE_REP' || u.role === 'ADMIN'))
                              .map((u) => (
                                <option key={u.id} value={u.name}>
                                  {u.name} ({u.role})
                                </option>
                              ))}
                          </select>
                      </div>
                      {!sendOnlyOfferings && weeklyStats.deficitNeeded > 0 && (
                          <div className="space-y-2">
                              <label className="text-[10px] font-bold text-gray-500 block uppercase tracking-wider">Beneficiary for Remaining {formatCurrency(weeklyStats.deficitNeeded)}</label>
                              <select
                                aria-label="Select beneficiary"
                                className="w-full px-3.5 py-2.5 bg-white border border-gray-200 rounded-xl text-xs sm:text-sm font-bold outline-none focus:border-primary cursor-pointer"
                                value={selectedBeneficiary}
                                onChange={(e) => {
                                  setSelectedBeneficiary(e.target.value);
                                  const u = users.find((user) => user.name === e.target.value);
                                  setBeneficiaryNumber(u?.momoNumber || u?.phone || '');
                                }}
                              >
                                <option value="">Select Beneficiary...</option>
                                {users.map((u) => (
                                  <option key={u.id} value={u.name}>
                                    {u.name}{u.momoNumber ? ` - ${u.momoNumber}` : u.phone ? ` - ${u.phone}` : ''}
                                  </option>
                                ))}
                              </select>
                              <input type="text" className="w-full px-3.5 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs sm:text-sm font-bold outline-none" placeholder="MoMo Number (024...)" value={beneficiaryNumber} onChange={(e) => setBeneficiaryNumber(e.target.value)} />
                          </div>
                      )}
                      <div className="flex gap-2 pt-1 pb-safe">
                        <button onClick={() => setIsRequestModalOpen(false)} className="px-4 py-3 bg-gray-100 text-gray-600 rounded-xl text-xs font-bold uppercase tracking-wider">Cancel</button>
                        <button
                          onClick={generateAndOpenWhatsApp}
                          disabled={!selectedFinanceRep || (!sendOnlyOfferings && weeklyStats.deficitNeeded > 0 && !selectedBeneficiary)}
                          className="flex-1 py-3 bg-[#25D366] text-white rounded-xl text-xs font-black uppercase tracking-wider hover:bg-[#128C7E] shadow-md disabled:opacity-50"
                        >
                            {sendOnlyOfferings ? 'Share Offering' : weeklyStats.deficitNeeded > 0 ? `Request ${formatCurrency(weeklyStats.deficitNeeded)}` : 'Share Summary'}
                        </button>
                      </div>
                  </div>
              </div>
          </div>,
          document.body
      )}
    </div>
  );
};

export default Reports;