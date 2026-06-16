import React, { useEffect, useState, useRef, useCallback } from 'react';
import { User, signOut } from 'firebase/auth';
import { auth, db } from '../lib/firebase';
import { ref, onValue, set, get } from 'firebase/database';
import { 
  LogOut, Thermometer, Droplets, Lightbulb, 
  Activity, Mic, MicOff, Power, ShieldAlert,
  History, Settings
} from 'lucide-react';
import { LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from 'recharts';
import { format } from 'date-fns';
import { cn } from '../lib/utils';

interface DashboardProps {
  user: User;
  showToast: (msg: string, type: 'success' | 'error' | 'info') => void;
}

interface SensorData {
  time: string;
  suhu: number;
  kelembapan: number;
}

interface LogEntry {
  time: string;
  message: string;
}

declare global {
  interface Window {
    SpeechRecognition: any;
    webkitSpeechRecognition: any;
  }
}

export default function Dashboard({ user, showToast }: DashboardProps) {
  const [suhu, setSuhu] = useState<number>(0);
  const [kelembapan, setKelembapan] = useState<number>(0);
  const [mode, setMode] = useState<string>('off');
  const [relays, setRelays] = useState<Record<string, boolean>>({ ch1: false, ch2: false, ch3: false, ch4: false });
  const [history, setHistory] = useState<SensorData[]>([]);
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [micActive, setMicActive] = useState(false);
  const [autoTriggered, setAutoTriggered] = useState(false);
  const [autoDismissed, setAutoDismissed] = useState(false);

  const recognitionRef = useRef<any>(null);

  const addLog = useCallback((message: string) => {
    setLogs(prev => {
      const newLogs = [{ time: format(new Date(), 'HH:mm'), message }, ...prev];
      return newLogs.slice(0, 10);
    });
  }, []);

  useEffect(() => {
    // Database references
    const relayRef = ref(db, 'relay');
    const sensorSuhuRef = ref(db, 'sensor/suhu');
    const sensorKelembapanRef = ref(db, 'sensor/kelembapan');
    const modeRef = ref(db, 'mode');

    const unsubRelay = onValue(relayRef, (snapshot) => {
      if (snapshot.exists()) {
        setRelays(snapshot.val());
      }
    });

    const unsubMode = onValue(modeRef, (snapshot) => {
      if (snapshot.exists()) {
        setMode(snapshot.val());
      }
    });

    let currentSuhu = 0;
    let currentKel = 0;

    const unsubSuhu = onValue(sensorSuhuRef, (snapshot) => {
      if (snapshot.exists()) {
        currentSuhu = snapshot.val();
        setSuhu(currentSuhu);
        updateHistory(currentSuhu, currentKel);
      }
    });

    const unsubKel = onValue(sensorKelembapanRef, (snapshot) => {
      if (snapshot.exists()) {
        currentKel = snapshot.val();
        setKelembapan(currentKel);
        updateHistory(currentSuhu, currentKel);
      }
    });

    const updateHistory = (s: number, k: number) => {
      setHistory(prev => {
        // Only add if there is a change or periodically. We'll add on change for now but avoid duplicates instantly
        const now = format(new Date(), 'HH:mm:ss');
        if (prev.length > 0 && prev[prev.length - 1].suhu === s && prev[prev.length - 1].kelembapan === k) {
          return prev;
        }
        const newHistory = [...prev, { time: now, suhu: s, kelembapan: k }];
        return newHistory.slice(-20);
      });
    };

    return () => {
      unsubRelay();
      unsubMode();
      unsubSuhu();
      unsubKel();
    };
  }, []);

  // Auto logic
  useEffect(() => {
    if (suhu > 32) {
      if (!autoTriggered && !autoDismissed) {
        setAutoTriggered(true);
        set(ref(db, 'mode'), 'off');
        set(ref(db, 'relay'), { ch1: true, ch2: true, ch3: true, ch4: true });
        addLog('Suhu tinggi! Semua relay ON otomatis');
      }
    } else {
      // suhu <= 32
      if (autoTriggered || autoDismissed) {
        setAutoTriggered(false);
        setAutoDismissed(false);
        set(ref(db, 'relay'), { ch1: false, ch2: false, ch3: false, ch4: false });
        addLog('Suhu normal! Semua relay OFF otomatis');
      }
    }
  }, [suhu, autoTriggered, autoDismissed, addLog]);

  // Voice setup
  useEffect(() => {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (SpeechRecognition) {
      recognitionRef.current = new SpeechRecognition();
      recognitionRef.current.lang = 'id-ID';
      recognitionRef.current.continuous = false;
      
      recognitionRef.current.onresult = (event: any) => {
        const transcript = event.results[0][0].transcript.toLowerCase();
        handleVoiceCommand(transcript);
        setMicActive(false);
      };
      
      recognitionRef.current.onerror = () => {
        setMicActive(false);
        showToast('Suara tidak dikenali', 'error');
      };

      recognitionRef.current.onend = () => {
        setMicActive(false);
      };
    }
  }, []);

  const ensureModeOffForRelay = () => {
    if (mode === 'variasi1' || mode === 'variasi2') {
      set(ref(db, 'mode'), 'off');
      addLog('Mode berganti ke off (karena kontrol manual relay)');
    }
  };

  const handleVoiceCommand = (cmd: string) => {
    addLog(`Perintah suara: ${cmd}`);
    
    if (cmd.includes('matikan variasi') || cmd.includes('stop variasi') || cmd.includes('hentikan')) {
      set(ref(db, 'mode'), 'off');
      set(ref(db, 'relay'), { ch1: false, ch2: false, ch3: false, ch4: false });
      addLog('Mode dan relay dimatikan');
      showToast('Mematikan semua mode dan relay', 'success');
    } else if (cmd.includes('variasi') && (cmd.includes('satu') || cmd.includes('1'))) {
      set(ref(db, 'mode'), 'variasi1');
      addLog('Mode berganti ke Variasi 1');
    } else if (cmd.includes('variasi') && (cmd.includes('dua') || cmd.includes('2'))) {
      set(ref(db, 'mode'), 'variasi2');
      addLog('Mode berganti ke Variasi 2');
    } else if (cmd.includes('matikan') && cmd.includes('semua')) {
      handleAllOFF();
      showToast('Mematikan semua mode', 'success');
    } else if (cmd.includes('nyalakan') && cmd.includes('semua')) {
      handleAllON();
      showToast('Menyalakan semua relay', 'success');
    } else if (cmd.includes('nyalakan') && (cmd.includes('satu') || cmd.includes('1'))) {
      ensureModeOffForRelay();
      set(ref(db, 'relay/ch1'), true);
      addLog('Relay 1 dinyalakan');
    } else if (cmd.includes('nyalakan') && (cmd.includes('dua') || cmd.includes('2'))) {
      ensureModeOffForRelay();
      set(ref(db, 'relay/ch2'), true);
      addLog('Relay 2 dinyalakan');
    } else if (cmd.includes('nyalakan') && (cmd.includes('tiga') || cmd.includes('3'))) {
      ensureModeOffForRelay();
      set(ref(db, 'relay/ch3'), true);
      addLog('Relay 3 dinyalakan');
    } else if (cmd.includes('nyalakan') && (cmd.includes('empat') || cmd.includes('4'))) {
      ensureModeOffForRelay();
      set(ref(db, 'relay/ch4'), true);
      addLog('Relay 4 dinyalakan');
    } else if (cmd.includes('matikan') && (cmd.includes('satu') || cmd.includes('1'))) {
      ensureModeOffForRelay();
      set(ref(db, 'relay/ch1'), false);
      addLog('Relay 1 dimatikan');
    } else if (cmd.includes('matikan') && (cmd.includes('dua') || cmd.includes('2'))) {
      ensureModeOffForRelay();
      set(ref(db, 'relay/ch2'), false);
      addLog('Relay 2 dimatikan');
    } else if (cmd.includes('matikan') && (cmd.includes('tiga') || cmd.includes('3'))) {
      ensureModeOffForRelay();
      set(ref(db, 'relay/ch3'), false);
      addLog('Relay 3 dimatikan');
    } else if (cmd.includes('matikan') && (cmd.includes('empat') || cmd.includes('4'))) {
      ensureModeOffForRelay();
      set(ref(db, 'relay/ch4'), false);
      addLog('Relay 4 dimatikan');
    } else {
      showToast('Perintah tidak ditemukan', 'info');
    }
  };

  const toggleMic = () => {
    if (!recognitionRef.current) {
      showToast('Browser tidak mendukung voice recognition', 'error');
      return;
    }
    
    if (micActive) {
      recognitionRef.current.stop();
      setMicActive(false);
    } else {
      recognitionRef.current.start();
      setMicActive(true);
      showToast('Mendengarkan...', 'info');
    }
  };

  const handleLogout = async () => {
    await signOut(auth);
  };

  const handleRelayToggle = (ch: string, currentState: boolean) => {
    if (mode === 'variasi1' || mode === 'variasi2') {
      set(ref(db, 'mode'), 'off');
      addLog('Mode berganti ke off (karena kontrol manual relay)');
    }
    set(ref(db, `relay/${ch}`), !currentState);
    addLog(`Relay ${ch.replace('ch', '')} ${!currentState ? 'dinyalakan' : 'dimatikan'}`);
  };

  const handleModeChange = (newMode: string) => {
    set(ref(db, 'mode'), newMode);
    addLog(`Mode berganti ke ${newMode}`);
  };

  const handleAllON = () => {
    set(ref(db, 'mode'), 'off');
    set(ref(db, 'relay'), { ch1: true, ch2: true, ch3: true, ch4: true });
    addLog('Semua relay dinyalakan');
  };

  const handleAllOFF = () => {
    set(ref(db, 'mode'), 'off');
    set(ref(db, 'relay'), { ch1: false, ch2: false, ch3: false, ch4: false });
    addLog('Semua relay dimatikan');
  };

  return (
    <div className="flex-1 w-full max-w-7xl mx-auto p-4 md:p-8 flex flex-col gap-8 pb-20">
      
      {/* Header */}
      <header className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white/40 dark:bg-slate-900/40 backdrop-blur-xl border border-white/20 dark:border-white/10 p-6 rounded-3xl shadow-lg">
        <div>
          <h1 className="text-3xl font-bold bg-clip-text text-transparent bg-gradient-to-r from-cyan-custom to-purple-custom">
            Dashboard Panel
          </h1>
          <div className="text-sm opacity-80 mt-2 flex items-center gap-3">
            <div className="relative flex items-center justify-center">
              {user.photoURL ? (
                <img 
                  src={user.photoURL} 
                  alt={user.displayName || 'User Profile'} 
                  className="w-8 h-8 rounded-full border-2 border-cyan-custom shadow-md"
                  referrerPolicy="no-referrer"
                />
              ) : (
                <div className="w-8 h-8 rounded-full bg-gradient-to-r from-cyan-custom to-purple-custom flex items-center justify-center text-white font-bold text-xs">
                  {user.displayName ? user.displayName.charAt(0) : 'U'}
                </div>
              )}
              <span className="absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full bg-green-500 border-2 border-white dark:border-slate-900 animate-pulse"></span>
            </div>
            <span>Logged in as <strong className="font-semibold text-slate-800 dark:text-slate-100">{user.displayName || user.email}</strong></span>
          </div>
        </div>
        <div className="flex items-center gap-4">
          <button
            onClick={toggleMic}
            className={cn(
              "flex items-center justify-center w-12 h-12 rounded-full transition-all shadow-lg",
              micActive 
                ? "bg-red-500 text-white animate-pulse shadow-red-500/50" 
                : "bg-gradient-to-r from-cyan-custom to-purple-custom text-white hover:shadow-cyan-custom/25"
            )}
            title="Perintah Suara"
          >
            {micActive ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
          </button>
          
          <button
            onClick={handleLogout}
            className="flex items-center gap-2 px-6 py-3 bg-white/50 dark:bg-slate-800/50 hover:bg-white/70 dark:hover:bg-slate-700/70 border border-slate-200 dark:border-slate-700 rounded-xl transition-all font-medium"
          >
            <LogOut className="w-4 h-4" />
            <span className="hidden sm:inline">Logout</span>
          </button>
        </div>
      </header>

      {/* Auto Trigger Alert */}
      {autoTriggered && (
        <div className="bg-red-500/20 border border-red-500/50 text-red-700 dark:text-red-200 p-4 rounded-2xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 backdrop-blur-sm animate-in fade-in slide-in-from-top-4">
          <div className="flex items-center gap-3 font-semibold">
            <ShieldAlert className="w-6 h-6 animate-pulse" />
            SUHU TINGGI - Semua Relay ON Otomatis ({`>32°C`})
          </div>
          <button 
            onClick={() => { setAutoTriggered(false); setAutoDismissed(true); addLog("Auto mode dinonaktifkan"); }}
            className="px-4 py-2 bg-red-500 text-white rounded-lg text-sm font-medium hover:bg-red-600 transition-colors"
          >
            Nonaktifkan Auto
          </button>
        </div>
      )}

      {/* Top Cards: Sensors */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="bg-white/40 dark:bg-slate-900/40 backdrop-blur-xl border border-white/20 dark:border-white/10 p-6 rounded-3xl shadow-lg relative overflow-hidden group">
          <div className="absolute -right-6 -top-6 w-32 h-32 bg-cyan-custom/20 rounded-full blur-3xl group-hover:bg-cyan-custom/30 transition-colors"></div>
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm font-medium opacity-70 mb-1">Suhu Ruangan</p>
              <div className="flex items-baseline gap-2">
                <span className="text-5xl font-bold text-slate-800 dark:text-slate-100">{suhu}</span>
                <span className="text-xl font-medium text-cyan-custom">°C</span>
              </div>
            </div>
            <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-cyan-400 to-cyan-600 flex items-center justify-center shadow-lg shadow-cyan-500/30">
              <Thermometer className="w-8 h-8 text-white animate-pulse" />
            </div>
          </div>
        </div>

        <div className="bg-white/40 dark:bg-slate-900/40 backdrop-blur-xl border border-white/20 dark:border-white/10 p-6 rounded-3xl shadow-lg relative overflow-hidden group">
          <div className="absolute -right-6 -top-6 w-32 h-32 bg-purple-custom/20 rounded-full blur-3xl group-hover:bg-purple-custom/30 transition-colors"></div>
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm font-medium opacity-70 mb-1">Kelembapan</p>
              <div className="flex items-baseline gap-2">
                <span className="text-5xl font-bold text-slate-800 dark:text-slate-100">{kelembapan}</span>
                <span className="text-xl font-medium text-purple-custom">%</span>
              </div>
            </div>
            <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-purple-400 to-purple-600 flex items-center justify-center shadow-lg shadow-purple-500/30">
              <Droplets className="w-8 h-8 text-white animate-bounce" />
            </div>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        
        {/* Controls Panel */}
        <div className="lg:col-span-2 space-y-8">
          
          {/* Mode Selector */}
          <div className="bg-white/40 dark:bg-slate-900/40 backdrop-blur-xl border border-white/20 dark:border-white/10 p-6 rounded-3xl shadow-lg">
            <h2 className="text-lg font-bold mb-4 flex items-center gap-2">
              <Settings className="w-5 h-5 text-cyan-custom" /> Mode Operasi
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {[
                { id: 'variasi1', label: 'Variasi 1' },
                { id: 'variasi2', label: 'Variasi 2' },
                { id: 'off', label: 'Semua OFF' }
              ].map(m => (
                <button
                  key={m.id}
                  onClick={() => handleModeChange(m.id)}
                  className={cn(
                    "px-4 py-3 rounded-xl font-medium transition-all duration-300 border",
                    mode === m.id 
                      ? "bg-gradient-to-r from-cyan-custom to-purple-custom text-white border-transparent shadow-lg shadow-cyan-custom/25" 
                      : "bg-white/50 dark:bg-slate-800/50 border-slate-200 dark:border-slate-700 hover:bg-white/80 dark:hover:bg-slate-700/80"
                  )}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          {/* Relays */}
          <div className="bg-white/40 dark:bg-slate-900/40 backdrop-blur-xl border border-white/20 dark:border-white/10 p-6 rounded-3xl shadow-lg">
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center mb-6 gap-4">
              <h2 className="text-lg font-bold flex items-center gap-2">
                <Power className="w-5 h-5 text-purple-custom" /> Kontrol Relay
              </h2>
              
              <div className="flex gap-3">
                <button 
                  onClick={handleAllON}
                  className="px-4 py-2 bg-green-500/10 text-green-700 dark:text-green-400 border border-green-500/30 rounded-lg text-sm font-medium hover:bg-green-500/20 transition-colors"
                >
                  Semua ON
                </button>
                <button 
                  onClick={handleAllOFF}
                  className="px-4 py-2 bg-red-500/10 text-red-700 dark:text-red-400 border border-red-500/30 rounded-lg text-sm font-medium hover:bg-red-500/20 transition-colors"
                >
                  Semua OFF
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              {['ch1', 'ch2', 'ch3', 'ch4'].map((ch, i) => {
                const state = Boolean(relays[ch]);
                return (
                 <button
                  key={ch}
                  onClick={() => handleRelayToggle(ch, state)}
                  className={cn(
                    "relative p-6 rounded-2xl flex flex-col items-center gap-4 transition-all duration-300 border overflow-hidden hover:-translate-y-0.5",
                    state 
                      ? "bg-gradient-to-br from-cyan-custom/20 to-purple-custom/20 border-cyan-400/50 shadow-[0_0_20px_rgba(0,188,212,0.3)]" 
                      : "bg-white/50 dark:bg-slate-800/50 border-slate-200 dark:border-slate-700 hover:bg-white/80 dark:hover:bg-slate-700/80"
                  )}
                >
                  {state && <div className="absolute inset-0 bg-cyan-custom/10 mix-blend-overlay"></div>}
                  
                  <div className={cn(
                    "w-12 h-12 rounded-full flex items-center justify-center transition-all duration-300",
                    state 
                      ? "bg-cyan-custom text-white shadow-[0_0_15px_rgba(0,188,212,0.8)]" 
                      : "bg-slate-200 dark:bg-slate-700 text-slate-400"
                  )}>
                    <Lightbulb className={cn("w-6 h-6", state && "animate-pulse")} />
                  </div>
                  
                  <div className="text-center z-10">
                    <p className="font-semibold">{`Lampu ${i + 1}`}</p>
                    <p className={cn("text-xs font-medium mt-1 uppercase", state ? "text-cyan-600 dark:text-cyan-400" : "opacity-50")}>
                      {state ? 'ON' : 'OFF'}
                    </p>
                  </div>
                </button>
              )})}
            </div>
          </div>

          {/* Chart */}
          <div className="bg-white/40 dark:bg-slate-900/40 backdrop-blur-xl border border-white/20 dark:border-white/10 p-6 rounded-3xl shadow-lg h-[400px]">
            <h2 className="text-lg font-bold mb-6 flex items-center gap-2">
              <Activity className="w-5 h-5 text-cyan-custom" /> Grafik Sensor Realtime
            </h2>
            <div className="h-[300px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={history} margin={{ top: 5, right: 20, bottom: 5, left: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#888888" strokeOpacity={0.2} />
                  <XAxis dataKey="time" stroke="#888888" fontSize={12} tickLine={false} axisLine={false} />
                  <YAxis yAxisId="left" stroke="#888888" fontSize={12} tickLine={false} axisLine={false} tickFormatter={(val) => `${val}°C`} />
                  <YAxis yAxisId="right" orientation="right" stroke="#888888" fontSize={12} tickLine={false} axisLine={false} tickFormatter={(val) => `${val}%`} />
                  <Tooltip 
                    contentStyle={{ borderRadius: '12px', border: 'none', boxShadow: '0 10px 25px -5px rgba(0, 0, 0, 0.1), 0 8px 10px -6px rgba(0, 0, 0, 0.1)', background: 'rgba(255, 255, 255, 0.8)', backdropFilter: 'blur(10px)' }}
                    itemStyle={{ color: '#333', fontWeight: '500' }}
                  />
                  <Line yAxisId="left" type="monotone" dataKey="suhu" name="Suhu" stroke="#00BCD4" strokeWidth={3} dot={{ r: 4, strokeWidth: 2 }} activeDot={{ r: 6 }} animationDuration={500} />
                  <Line yAxisId="right" type="monotone" dataKey="kelembapan" name="Kelembapan" stroke="#7C3AED" strokeWidth={3} dot={{ r: 4, strokeWidth: 2 }} activeDot={{ r: 6 }} animationDuration={500} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>

        </div>

        {/* Sidebar Panel: Logs */}
        <div className="bg-white/40 dark:bg-slate-900/40 backdrop-blur-xl border border-white/20 dark:border-white/10 p-6 rounded-3xl shadow-lg h-full max-h-[850px] overflow-hidden flex flex-col">
          <h2 className="text-lg font-bold mb-6 flex items-center gap-2">
            <History className="w-5 h-5 text-purple-custom" /> Log Aktivitas
          </h2>
          
          <div className="flex-1 overflow-y-auto space-y-4 pr-2 custom-scrollbar">
            {logs.length === 0 ? (
              <div className="text-center opacity-50 py-10">Belum ada aktivitas</div>
            ) : (
              logs.map((log, i) => (
                <div key={i} className="flex gap-4 p-3 rounded-xl bg-white/50 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-700 animate-in fade-in slide-in-from-right-4">
                  <div className="text-xs font-mono text-cyan-600 dark:text-cyan-400 mt-1 shrink-0">{log.time}</div>
                  <div className="text-sm">{log.message}</div>
                </div>
              ))
            )}
          </div>
        </div>

      </div>
    </div>
  );
}
