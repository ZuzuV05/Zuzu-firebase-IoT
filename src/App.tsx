/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useState } from 'react';
import { onAuthStateChanged, User } from 'firebase/auth';
import { auth } from './lib/firebase';
import Login from './components/Login';
import Dashboard from './components/Dashboard';
import { Moon, Sun, CheckCircle } from 'lucide-react';

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [isDarkMode, setIsDarkMode] = useState(true);
  const [globalToast, setGlobalToast] = useState<{ message: string, type: 'success' | 'info' | 'error' } | null>(null);

  useEffect(() => {
    const savedTheme = localStorage.getItem('theme');
    if (savedTheme) {
      setIsDarkMode(savedTheme === 'dark');
    }
  }, []);

  useEffect(() => {
    if (isDarkMode) {
      document.documentElement.classList.add('dark');
      localStorage.setItem('theme', 'dark');
    } else {
      document.documentElement.classList.remove('dark');
      localStorage.setItem('theme', 'light');
    }
  }, [isDarkMode]);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
      setLoading(false);
    });
    return () => unsubscribe();
  }, []);

  const toggleTheme = () => setIsDarkMode(prev => !prev);

  const showToast = (message: string, type: 'success' | 'info' | 'error') => {
    setGlobalToast({ message, type });
    setTimeout(() => setGlobalToast(null), 3000);
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50 dark:bg-slate-950 text-gray-900 dark:text-gray-100">
        <div className="animate-spin w-8 h-8 border-4 border-cyan-custom border-t-transparent rounded-full"></div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 transition-colors duration-300 font-sans">
      <div className="fixed inset-0 z-0 pointer-events-none opacity-40 dark:opacity-20 flex justify-center overflow-hidden">
        <div className="absolute top-[-20%] right-[-10%] w-[600px] h-[600px] rounded-full bg-purple-custom blur-[120px] mix-blend-multiply dark:mix-blend-screen opacity-50"></div>
        <div className="absolute bottom-[-10%] left-[-10%] w-[500px] h-[500px] rounded-full bg-cyan-custom blur-[120px] mix-blend-multiply dark:mix-blend-screen opacity-50"></div>
      </div>

      <div className="relative z-10 w-full h-full min-h-screen flex flex-col">
        <button
          onClick={toggleTheme}
          className="fixed top-4 right-4 z-50 p-3 rounded-full bg-white/20 dark:bg-slate-800/40 backdrop-blur-md border border-white/20 dark:border-white/10 shadow-lg hover:bg-white/40 dark:hover:bg-slate-800/60 transition-all cursor-pointer"
        >
          {isDarkMode ? <Sun className="w-5 h-5 text-yellow-400" /> : <Moon className="w-5 h-5 text-slate-700" />}
        </button>

        {user ? (
          <Dashboard user={user} showToast={showToast} />
        ) : (
          <Login onLoginSuccess={() => showToast("Berhasil login!", 'success')} />
        )}
      </div>

      {globalToast && (
        <div className={`fixed bottom-4 left-1/2 -translate-x-1/2 px-6 py-3 rounded-full shadow-lg backdrop-blur-md z-50 flex items-center gap-2 animate-in slide-in-from-bottom-5 ${
          globalToast.type === 'success' ? 'bg-green-100 dark:bg-green-900/90 text-green-700 dark:text-green-100' :
          globalToast.type === 'error' ? 'bg-red-100 dark:bg-red-900/90 text-red-700 dark:text-red-100' :
          'bg-cyan-100 dark:bg-cyan-900/90 text-cyan-700 dark:text-cyan-100'
        }`}>
          {globalToast.type === 'success' && <CheckCircle className="w-5 h-5" />}
          {globalToast.message}
        </div>
      )}
    </div>
  );
}
