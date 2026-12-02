import React, { useEffect, useState } from 'react';
import { Download, X } from 'lucide-react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export const PwaInstallPrompt: React.FC = () => {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [dismissed, setDismissed] = useState<boolean>(
    () => sessionStorage.getItem('PWA_PROMPT_DISMISSED') === 'true'
  );

  useEffect(() => {
    const handler = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', handler);
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, []);

  if (!deferredPrompt || dismissed) return null;

  const handleInstall = async () => {
    await deferredPrompt.prompt();
    await deferredPrompt.userChoice;
    setDeferredPrompt(null);
  };

  const handleDismiss = () => {
    setDismissed(true);
    sessionStorage.setItem('PWA_PROMPT_DISMISSED', 'true');
  };

  return (
    <div className="fixed bottom-20 md:bottom-6 left-3 right-3 md:left-auto md:right-6 md:w-80 z-40 bg-slate-900 text-white p-3.5 rounded-2xl shadow-2xl border border-slate-700 flex items-center justify-between gap-3 animate-slide-up">
      <div className="min-w-0">
        <p className="text-xs font-bold tracking-tight">Install Thesaurus App</p>
        <p className="text-[11px] text-slate-300 truncate">Fast offline access on your device</p>
      </div>
      <div className="flex items-center gap-1.5 shrink-0">
        <button
          onClick={handleInstall}
          className="px-3 py-2 bg-primary hover:bg-teal-600 text-white rounded-xl text-[11px] font-bold flex items-center gap-1.5 transition-colors active:scale-95"
        >
          <Download size={14} />
          Install
        </button>
        <button
          onClick={handleDismiss}
          aria-label="Close install prompt"
          className="p-2 text-slate-400 hover:text-white rounded-xl transition-colors"
        >
          <X size={14} />
        </button>
      </div>
    </div>
  );
};
