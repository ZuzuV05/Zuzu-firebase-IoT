import React, { useState } from 'react';
import { signInWithEmailAndPassword, GoogleAuthProvider, signInWithPopup } from 'firebase/auth';
import { auth } from '../lib/firebase';
import { Mail, KeyRound } from 'lucide-react';

export default function Login({ onLoginSuccess }: { onLoginSuccess: () => void }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [toast, setToast] = useState<{message: string, type: 'error'} | null>(null);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      await signInWithEmailAndPassword(auth, email, password);
      onLoginSuccess();
    } catch (error) {
      setToast({ message: "Email atau password salah!", type: 'error' });
      setTimeout(() => setToast(null), 3000);
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleLogin = async () => {
    setLoading(true);
    const provider = new GoogleAuthProvider();
    try {
      await signInWithPopup(auth, provider);
      onLoginSuccess();
    } catch (error) {
      console.error(error);
      setToast({ message: "Gagal login dengan Google!", type: 'error' });
      setTimeout(() => setToast(null), 3000);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white/40 dark:bg-slate-900/40 backdrop-blur-xl border border-white/20 dark:border-white/10 rounded-3xl p-8 shadow-2xl relative overflow-hidden">
        <div className="mb-8 text-center text-slate-800 dark:text-slate-100">
          <h1 className="text-3xl font-bold bg-clip-text text-transparent bg-gradient-to-r from-cyan-custom to-purple-custom mb-2">Zuzu Firebase IoT</h1>
          <p className="text-sm opacity-80">Sistem Kendali IoT Berbasis Firebase</p>
        </div>

        <form onSubmit={handleLogin} className="space-y-5">
          <div>
            <label className="block text-sm font-medium mb-2 opacity-80 text-left">Email</label>
            <div className="relative">
              <input 
                type="email" 
                value={email}
                onChange={e => setEmail(e.target.value)}
                required
                className="w-full bg-white/50 dark:bg-slate-800/50 border border-slate-300 dark:border-slate-700 rounded-xl px-4 py-3 pl-11 focus:outline-none focus:ring-2 focus:ring-cyan-custom transition-all text-slate-900 dark:text-white"
                placeholder="email@example.com"
              />
              <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                <Mail className="w-5 h-5 opacity-50 text-slate-500 dark:text-slate-400" />
              </div>
            </div>
          </div>
          <div>
            <label className="block text-sm font-medium mb-2 opacity-80 text-left">Password</label>
            <div className="relative">
              <input 
                type="password" 
                value={password}
                onChange={e => setPassword(e.target.value)}
                required
                className="w-full bg-white/50 dark:bg-slate-800/50 border border-slate-300 dark:border-slate-700 rounded-xl px-4 py-3 pl-11 focus:outline-none focus:ring-2 focus:ring-cyan-custom transition-all text-slate-900 dark:text-white"
                placeholder="********"
              />
              <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                <KeyRound className="w-5 h-5 opacity-50 text-slate-500 dark:text-slate-400" />
              </div>
            </div>
          </div>

          <button 
            type="submit" 
            disabled={loading}
            className="w-full py-3 px-4 bg-gradient-to-r from-cyan-custom to-purple-custom text-white font-medium rounded-xl shadow-lg hover:shadow-cyan-custom/25 transform hover:-translate-y-0.5 transition-all text-center flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
          >
            {loading ? <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin"></div> : 'Login'}
          </button>
        </form>

        <div className="relative my-6 flex items-center justify-center">
          <div className="absolute inset-0 flex items-center">
            <div className="w-full border-t border-slate-300 dark:border-slate-700"></div>
          </div>
          <span className="relative px-3 bg-transparent text-sm text-slate-500 dark:text-slate-400">atau</span>
        </div>

        <button 
          onClick={handleGoogleLogin} 
          disabled={loading}
          className="w-full py-3 px-4 bg-white dark:bg-slate-800/80 hover:bg-slate-50 dark:hover:bg-slate-700/80 text-slate-800 dark:text-slate-100 font-medium rounded-xl border border-slate-200 dark:border-slate-700 shadow-md transform hover:-translate-y-0.5 transition-all text-center flex items-center justify-center gap-3 cursor-pointer disabled:opacity-50"
        >
          {loading ? (
            <div className="w-5 h-5 border-2 border-cyan-custom border-t-transparent rounded-full animate-spin"></div>
          ) : (
            <>
              <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24">
                <path
                  fill="#4285F4"
                  d="M23.745 12.27c0-.77-.07-1.54-.2-2.27H12v4.51h6.6c-.29 1.5-.1.14 1.14 2.37l3.8 3.3a11.94 11.94 0 003.55-8.66c-.36.75-.35.75-.35.75z"
                />
                <path
                  fill="#34A853"
                  d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.8-3.3c-1.12.75-2.54 1.22-4.13 1.22-3.18 0-5.88-2.15-6.84-5.04H1.17v3.1A12 12 0 0012 24z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.16 13.97a7.22 7.22 0 010-4.51V6.36H1.17a12 12 0 000 11.23l3.99-3.62z"
                />
                <path
                  fill="#EA4335"
                  d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42A12 12 0 001.17 6.36l3.99 3.62c.96-2.89 3.66-5.04 6.84-5.04z"
                />
              </svg>
              <span>Login dengan Google</span>
            </>
          )}
        </button>
      </div>
      
      {toast && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 px-6 py-3 bg-red-100 dark:bg-red-900/90 text-red-700 dark:text-red-100 rounded-full shadow-lg backdrop-blur-md animate-in slide-in-from-bottom-5">
          {toast.message}
        </div>
      )}
    </div>
  );
}
