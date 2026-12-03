import React, { useState } from 'react';
import { User } from '../shared/types';
import { Shield, ArrowRight, Eye, EyeOff, Loader2 } from 'lucide-react';
import { hashAccessCode } from '../utils';
import { api } from '../src/services/api';
import { APP_VERSION } from '../src/config/version';

interface LoginProps {
  users: User[];
  onLogin: (user: User) => void;
}

const Login: React.FC<LoginProps> = ({ users, onLogin }) => {
  const [accessCode, setAccessCode] = useState('');
  const [error, setError] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (!accessCode.trim()) {
      setError('Enter your numerical access code.');
      return;
    }

    setIsLoading(true);
    try {
      const hashedInput = await hashAccessCode(accessCode);

      // Prefer backend SQLite authentication; fall back to local cache when offline
      try {
        const res = await api.login(hashedInput);
        if (res.user) {
          onLogin(res.user);
          return;
        }
      } catch (apiErr: any) {
        if (apiErr?.message?.toLowerCase().includes('invalid')) {
          setError('Invalid access code or disabled account.');
          return;
        }
        // Offline fallback
        const matchedUser = users.find((u) => u.accessCode === hashedInput && u.status === 'ACTIVE');
        if (matchedUser) {
          onLogin(matchedUser);
          return;
        }
        setError('Invalid access code or disabled account.');
      }
    } catch {
      setError('Authentication failed. Try again.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-dvh bg-slate-50 flex items-center justify-center p-4">
      <div className="w-full max-w-sm bg-white p-7 sm:p-8 rounded-3xl shadow-xl shadow-slate-200/60 border border-slate-200/80 flex flex-col items-center animate-scale-in">
        <div className="w-14 h-14 bg-teal-50 border border-teal-100 rounded-2xl flex items-center justify-center mb-5 text-primary">
          <Shield size={28} />
        </div>
        <h1 className="text-xl font-black text-slate-900 mb-1 uppercase tracking-tight text-center">
          Thesaurus Finances
        </h1>
        <p className="text-xs font-semibold text-slate-400 mb-7 uppercase tracking-widest text-center">
          Authorized Access Only
        </p>

        <form onSubmit={handleLogin} className="w-full space-y-4">
          <div>
            <div className="relative">
              <input
                type={showPassword ? 'text' : 'password'}
                inputMode="numeric"
                pattern="[0-9]*"
                autoComplete="one-time-code"
                placeholder="Access code"
                value={accessCode}
                onChange={(e) => setAccessCode(e.target.value.replace(/\D/g, ''))}
                className="w-full px-5 py-3.5 bg-slate-50 border border-slate-200 rounded-2xl text-center text-lg font-bold tracking-[0.2em] outline-none focus:border-primary focus:ring-4 focus:ring-teal-500/10 focus:bg-white transition-all placeholder:text-slate-400 placeholder:text-xs placeholder:tracking-widest placeholder:uppercase"
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                aria-label={showPassword ? 'Hide access code' : 'Show access code'}
                className="absolute right-3.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600 focus:outline-none"
              >
                {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>
            {error && <p className="text-rose-600 text-xs font-semibold text-center mt-2.5">{error}</p>}
          </div>

          <button
            type="submit"
            disabled={isLoading}
            className="w-full py-3.5 bg-primary text-white rounded-2xl text-xs font-bold uppercase tracking-widest flex items-center justify-center gap-2 hover:bg-teal-800 transition-all active:scale-[0.98] shadow-md shadow-teal-900/15 disabled:opacity-60 disabled:cursor-not-allowed"
          >
            {isLoading ? <Loader2 size={16} className="animate-spin" /> : <>Sign In <ArrowRight size={15} /></>}
          </button>
        </form>

        <p className="text-[11px] text-slate-400 font-medium mt-7 text-center leading-relaxed">
          Version {APP_VERSION} - Cloud Firestore PWA
        </p>
      </div>
    </div>
  );
};

export default Login;
