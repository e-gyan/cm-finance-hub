import React, { useState, useEffect, useRef, useMemo } from 'react';
import { GoogleGenAI, Type, FunctionDeclaration } from '@google/genai';
import { X, Send, Sparkles, Loader2, Bot } from 'lucide-react';
import { Transaction, Category, TransactionType, AccountType } from '../types';
import { formatCurrency } from '../utils';
import { getGeminiApiKey } from '../src/config/env';

interface ChatAssistantProps {
  transactions: Transaction[];
  categories: Category[];
  onAddTransaction: (t: Omit<Transaction, 'id'> | Omit<Transaction, 'id'>[]) => void;
}

interface Message {
  role: 'user' | 'model';
  text: string;
}

const ChatAssistant: React.FC<ChatAssistantProps> = ({ transactions, categories, onAddTransaction }) => {
  const [isOpen, setIsOpen] = useState(false);
  const [messages, setMessages] = useState<Message[]>([
    {
      role: 'model',
      text: 'Hello! I am your Thesaurus finance assistant. Ask about your balances, income, or category spending, or say "Add 50 cash offering".',
    },
  ]);
  const [inputText, setInputText] = useState('');
  const [isThinking, setIsThinking] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages, isOpen]);

  // Precompute live ledger snapshot so Gemini (and local fallback) can answer real questions accurately
  const financialSnapshot = useMemo(() => {
    const active = transactions.filter((t) => !t.isArchived);
    const currentYear = new Date().getFullYear();
    const thisYear = active.filter((t) => new Date(t.date).getFullYear() === currentYear);

    const calcSummary = (list: Transaction[]) => {
      let income = 0;
      let expense = 0;
      const byAccount: Record<string, number> = {
        [AccountType.CASH]: 0,
        [AccountType.MOMO]: 0,
        [AccountType.OTHER]: 0,
      };
      const byCategory: Record<string, { income: number; expense: number }> = {};

      for (const t of list) {
        if (t.type === TransactionType.INCOME) {
          income += t.amount;
          byAccount[t.accountId] = (byAccount[t.accountId] || 0) + t.amount;
          byCategory[t.category] = byCategory[t.category] || { income: 0, expense: 0 };
          byCategory[t.category].income += t.amount;
        } else if (t.type === TransactionType.EXPENSE) {
          expense += t.amount;
          byAccount[t.accountId] = (byAccount[t.accountId] || 0) - t.amount;
          byCategory[t.category] = byCategory[t.category] || { income: 0, expense: 0 };
          byCategory[t.category].expense += t.amount;
        } else if (t.type === TransactionType.TRANSFER) {
          byAccount[t.accountId] = (byAccount[t.accountId] || 0) - t.amount;
          if (t.toAccountId) {
            byAccount[t.toAccountId] = (byAccount[t.toAccountId] || 0) + t.amount;
          }
        }
      }

      return { income, expense, net: income - expense, byAccount, byCategory };
    };

    const allTime = calcSummary(active);
    const ytd = calcSummary(thisYear);
    const recent = [...active]
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
      .slice(0, 20)
      .map((t) => `${t.date} | ${t.type} | ${t.category} | GHS ${t.amount} | ${t.accountId} | ${t.notes || ''}`);

    return { currentYear, count: active.length, allTime, ytd, recent };
  }, [transactions]);

  // Deterministic local responder if Gemini API key is missing or restricted (403)
  const answerLocally = (query: string): string => {
    const q = query.toLowerCase();
    const scope = q.includes('all time') || q.includes('overall') ? financialSnapshot.allTime : financialSnapshot.ytd;
    const scopeLabel = q.includes('all time') || q.includes('overall') ? 'All-Time' : `${financialSnapshot.currentYear}`;

    // Check if asking about a specific category
    for (const [catName, totals] of Object.entries(scope.byCategory) as [string, { income: number; expense: number }][]) {
      const words = catName.toLowerCase().split(/\s+/).filter((w) => w.length > 3 && w !== 'and');
      if (words.some((w) => q.includes(w))) {
        const parts: string[] = [];
        if (totals.income > 0) parts.push(`Income: ${formatCurrency(totals.income)}`);
        if (totals.expense > 0) parts.push(`Expenses: ${formatCurrency(totals.expense)}`);
        return `${scopeLabel} "${catName}" summary - ${parts.join('; ') || 'GHS 0.00'}.`;
      }
    }

    if (q.includes('cash')) {
      return `${scopeLabel} Cash Receivables balance: ${formatCurrency(scope.byAccount[AccountType.CASH] || 0)}.`;
    }
    if (q.includes('momo') || q.includes('mobile money')) {
      return `${scopeLabel} MoMo Receivables balance: ${formatCurrency(scope.byAccount[AccountType.MOMO] || 0)}.`;
    }
    if (q.includes('income') || q.includes('offering')) {
      return `${scopeLabel} Total Income: ${formatCurrency(scope.income)} (Net Balance: ${formatCurrency(scope.net)}).`;
    }
    if (q.includes('expense') || q.includes('spent') || q.includes('spend')) {
      return `${scopeLabel} Total Expenses: ${formatCurrency(scope.expense)} (Net Balance: ${formatCurrency(scope.net)}).`;
    }
    if (q.includes('balance') || q.includes('summary') || q.includes('report') || q.includes('total')) {
      return `${scopeLabel} Summary - Income: ${formatCurrency(scope.income)}; Expenses: ${formatCurrency(scope.expense)}; Net: ${formatCurrency(scope.net)}. Cash: ${formatCurrency(scope.byAccount[AccountType.CASH] || 0)}; MoMo: ${formatCurrency(scope.byAccount[AccountType.MOMO] || 0)}.`;
    }

    return `I could not reach Gemini AI (check that VITE_GEMINI_API_KEY is a valid Google AI Studio key). Locally, ${scopeLabel} totals are - Income: ${formatCurrency(scope.income)}; Expenses: ${formatCurrency(scope.expense)}; Net: ${formatCurrency(scope.net)}. Ask about Cash, MoMo, Income, Expenses, or any category.`;
  };

  // Define Gemini Function Tool
  const addTransactionTool: FunctionDeclaration = {
    name: 'addTransaction',
    description: 'Add a new financial transaction (Income, Expense, or Transfer) to the ledger.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        type: { type: Type.STRING, enum: ['INCOME', 'EXPENSE', 'TRANSFER'], description: 'The type of transaction.' },
        amount: { type: Type.NUMBER, description: 'The amount in GHS.' },
        category: { type: Type.STRING, description: 'The category name from available categories.' },
        accountId: { type: Type.STRING, enum: [AccountType.CASH, AccountType.MOMO, AccountType.OTHER], description: 'The account used.' },
        notes: { type: Type.STRING, description: 'Description or recipient name.' },
      },
      required: ['type', 'amount', 'category', 'accountId'],
    },
  };

  const handleSendMessage = async () => {
    if (!inputText.trim() || isThinking) return;

    const userMsg = inputText.trim();
    setMessages((prev) => [...prev, { role: 'user', text: userMsg }]);
    setInputText('');
    setIsThinking(true);

    try {
      const apiKey = getGeminiApiKey();
      if (!apiKey) {
        setMessages((prev) => [...prev, { role: 'model', text: answerLocally(userMsg) }]);
        return;
      }

      const ai = new GoogleGenAI({ apiKey });
      const categoryList = categories.map((c) => c.name).join(', ');
      const ytdCategories = (Object.entries(financialSnapshot.ytd.byCategory) as [string, { income: number; expense: number }][])
        .map(([k, v]) => `${k}: Income GHS ${v.income.toFixed(2)}, Expense GHS ${v.expense.toFixed(2)}`)
        .join('\n');

      const systemInstruction = `
You are the concise, professional accounting assistant for "Thesaurus CM Finances".
Current Date: ${new Date().toISOString().split('T')[0]}.
Currency: GHS (Ghana Cedis).

Available Categories: ${categoryList}.
Available Accounts: ${Object.values(AccountType).join(', ')}.

Live Financial Data (${financialSnapshot.currentYear} YTD):
- Total Income: GHS ${financialSnapshot.ytd.income.toFixed(2)}
- Total Expenses: GHS ${financialSnapshot.ytd.expense.toFixed(2)}
- Net Balance: GHS ${financialSnapshot.ytd.net.toFixed(2)}
- Cash Balance: GHS ${(financialSnapshot.ytd.byAccount[AccountType.CASH] || 0).toFixed(2)}
- MoMo Balance: GHS ${(financialSnapshot.ytd.byAccount[AccountType.MOMO] || 0).toFixed(2)}
- Others Balance: GHS ${(financialSnapshot.ytd.byAccount[AccountType.OTHER] || 0).toFixed(2)}

${financialSnapshot.currentYear} Category Totals:
${ytdCategories || 'None yet.'}

All-Time Totals (${financialSnapshot.count} active records):
- Income: GHS ${financialSnapshot.allTime.income.toFixed(2)}
- Expenses: GHS ${financialSnapshot.allTime.expense.toFixed(2)}
- Net: GHS ${financialSnapshot.allTime.net.toFixed(2)}

Recent 20 Transactions:
${financialSnapshot.recent.join('\n') || 'None.'}

Rules:
1. Answer questions directly and accurately using the live financial data above.
2. If the user asks to record or add a transaction, call the 'addTransaction' tool using an exact category from Available Categories.
3. Keep answers clear, brief, and professional.
      `;

      // Only pass valid alternating history starting with a user turn
      const historySource = messages.slice(1).slice(-8);
      const firstUserIdx = historySource.findIndex((m) => m.role === 'user');
      const chatHistory =
        firstUserIdx >= 0
          ? historySource.slice(firstUserIdx).map((m) => ({
              role: m.role,
              parts: [{ text: m.text }],
            }))
          : [];

      const chat = ai.chats.create({
        model: 'gemini-2.5-flash',
        history: chatHistory,
        config: {
          systemInstruction,
          tools: [{ functionDeclarations: [addTransactionTool] }],
        },
      });

      const response = await chat.sendMessage({ message: userMsg });
      const calls = response.functionCalls;

      if (calls && calls.length > 0) {
        const call = calls[0];
        if (call.name === 'addTransaction') {
          const args = call.args as any;
          onAddTransaction({
            date: new Date().toISOString().split('T')[0],
            type: args.type as TransactionType,
            amount: Number(args.amount),
            category: args.category,
            accountId: args.accountId as AccountType,
            notes: args.notes || 'Added via AI Chat',
            isArchived: false,
          });

          const functionResponse = await chat.sendMessage({
            message: [
              {
                functionResponse: {
                  name: 'addTransaction',
                  response: { result: 'Transaction saved to database.' },
                  id: call.id,
                },
              },
            ],
          });

          setMessages((prev) => [
            ...prev,
            { role: 'model', text: functionResponse.text || 'Transaction saved.' },
          ]);
        }
      } else {
        setMessages((prev) => [
          ...prev,
          { role: 'model', text: response.text || answerLocally(userMsg) },
        ]);
      }
    } catch (error: any) {
      console.warn('Gemini Chat error, using local fallback:', error);
      setMessages((prev) => [...prev, { role: 'model', text: answerLocally(userMsg) }]);
    } finally {
      setIsThinking(false);
    }
  };

  return (
    <>
      {/* Floating Button - Static right-hand rail above Add FAB on mobile */}
      <button
        onClick={() => setIsOpen(!isOpen)}
        aria-label={isOpen ? 'Close assistant' : 'Open AI assistant'}
        className={`fixed bottom-[calc(8.75rem+env(safe-area-inset-bottom))] right-4 md:bottom-8 md:right-24 z-40 w-11 h-11 md:w-14 md:h-14 rounded-2xl flex items-center justify-center shadow-lg transition-all duration-200 active:scale-95 ${
          isOpen ? 'bg-rose-600 text-white' : 'bg-slate-900 hover:bg-slate-800 text-white'
        }`}
      >
        {isOpen ? <X size={19} /> : <Sparkles size={19} />}
      </button>

      {/* Chat Window - Fits cleanly between top header and bottom nav on mobile without overflow */}
      {isOpen && (
        <div className="fixed inset-x-3 top-16 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] md:inset-auto md:bottom-24 md:right-8 md:w-[390px] md:h-[500px] bg-white rounded-3xl shadow-2xl border border-slate-200 z-50 flex flex-col overflow-hidden animate-scale-in">
          {/* Header */}
          <div className="p-4 bg-slate-900 text-white flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="p-2 bg-white/10 rounded-xl">
                <Bot size={18} />
              </div>
              <div>
                <h3 className="font-bold text-xs uppercase tracking-widest">Finance Assistant</h3>
                <p className="text-[10px] text-slate-300 font-medium">Powered by Gemini 2.5</p>
              </div>
            </div>
            <button
              onClick={() => setIsOpen(false)}
              aria-label="Close chat"
              className="p-1.5 text-slate-400 hover:text-white rounded-lg transition-colors"
            >
              <X size={16} />
            </button>
          </div>

          {/* Messages */}
          <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-slate-50">
            {messages.map((msg, idx) => (
              <div key={idx} className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                <div
                  className={`max-w-[85%] p-3 rounded-2xl text-xs sm:text-sm font-medium leading-relaxed whitespace-pre-line ${
                    msg.role === 'user'
                      ? 'bg-primary text-white rounded-br-none'
                      : 'bg-white border border-slate-200 text-slate-700 rounded-bl-none shadow-xs'
                  }`}
                >
                  {msg.text}
                </div>
              </div>
            ))}
            {isThinking && (
              <div className="flex justify-start">
                <div className="bg-white border border-slate-200 p-3 rounded-2xl rounded-bl-none shadow-xs flex items-center gap-2">
                  <Loader2 size={14} className="animate-spin text-primary" />
                  <span className="text-xs font-bold text-slate-400">Thinking...</span>
                </div>
              </div>
            )}
            <div ref={messagesEndRef} />
          </div>

          {/* Input */}
          <div className="p-3 bg-white border-t border-slate-100 flex gap-2">
            <input
              type="text"
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleSendMessage()}
              placeholder="Ask about balances, spending, or add a record..."
              className="flex-1 bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-primary"
            />
            <button
              onClick={handleSendMessage}
              disabled={isThinking || !inputText.trim()}
              aria-label="Send message"
              className="p-2.5 bg-primary text-white rounded-xl hover:bg-teal-800 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            >
              <Send size={17} />
            </button>
          </div>
        </div>
      )}
    </>
  );
};

export default ChatAssistant;
