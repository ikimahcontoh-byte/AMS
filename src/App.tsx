import React, { useState, useEffect, useCallback, useRef, Suspense } from 'react';
import {
  Customer, MeterRecord, PaymentTransaction, SystemSettings, GoogleSyncConfig,
  MeterRevisionLog, PaymentRevisionLog, ArchivedPeriodReport, CheckpointSnapshot,
  AppUser, AuthSessionUser, UserRole
} from './types';
import {
  INITIAL_CUSTOMERS, INITIAL_METER_RECORDS, INITIAL_SETTINGS, INITIAL_TRANSACTIONS, INITIAL_PERIOD_REPORTS
} from './constants/initialData';
import { Header } from './components/Header';
import { Navigation, TabKey } from './components/Navigation';
import { LoginView } from './components/LoginView';
const DashboardView = React.lazy(() => import('./components/views/DashboardView').then(m => ({ default: m.DashboardView })));
const DataPelangganView = React.lazy(() => import('./components/views/DataPelangganView').then(m => ({ default: m.DataPelangganView })));
const InputMeterView = React.lazy(() => import('./components/views/InputMeterView').then(m => ({ default: m.InputMeterView })));
const PembayaranView = React.lazy(() => import('./components/views/PembayaranView').then(m => ({ default: m.PembayaranView })));
const LaporanView = React.lazy(() => import('./components/views/LaporanView').then(m => ({ default: m.LaporanView })));
const RiwayatPembayaranView = React.lazy(() => import('./components/views/RiwayatPembayaranView').then(m => ({ default: m.RiwayatPembayaranView })));
const SettingView = React.lazy(() => import('./components/views/SettingView').then(m => ({ default: m.SettingView })));
const AppsScriptHubView = React.lazy(() => import('./components/views/AppsScriptHubView').then(m => ({ default: m.AppsScriptHubView })));
const ReceiptModal = React.lazy(() => import('./components/modals/ReceiptModal').then(m => ({ default: m.ReceiptModal })));
const PeriodeRolloverModal = React.lazy(() => import('./components/modals/PeriodeRolloverModal').then(m => ({ default: m.PeriodeRolloverModal })));
const UserGuideModal = React.lazy(() => import('./components/modals/UserGuideModal').then(m => ({ default: m.UserGuideModal })));
const CashReconciliationModal = React.lazy(() => import('./components/modals/CashReconciliationModal').then(m => ({ default: m.CashReconciliationModal })));
const SyncModal = React.lazy(() => import('./components/modals/SyncModal').then(m => ({ default: m.SyncModal })));
import { ConfirmModal } from './components/modals/ConfirmModal';
import { ToastNotification, ToastItem, ToastType } from './components/modals/ToastNotification';
import { createSnapshotFromState, filterTransactionsByPeriod } from './utils/periodReports';
import { formatPeriode, formatTanggal, formatRupiah, formatNumber } from './utils/formatters';
import { hashPasswordSha256, normalizeUserRole } from './utils/auth';
import { sendOrQueueAction, flushOfflineActions, setOfflineContext, hasPendingOfflineActions } from './utils/offlineSync';
import { CheckCircle2 } from 'lucide-react';

const STORAGE_KEY_SETTINGS = 'air_system_settings_v5';
const STORAGE_KEY_CUSTOMERS = 'air_system_customers_v6';
const STORAGE_KEY_METERS = 'air_system_meters_v6';
const STORAGE_KEY_TRANSACTIONS = 'air_system_transactions_v6';
const STORAGE_KEY_SYNC = 'air_system_sync_v5';
const STORAGE_KEY_PERIOD_REPORTS = 'air_system_period_reports_v6';
const STORAGE_KEY_CHECKPOINT = 'air_system_checkpoint_v6';
const STORAGE_KEY_CURRENT_USER = 'air_system_current_user_v1';
const STORAGE_KEY_USERS = 'air_system_users_v1';

export default function App() {
  const [settings, setSettings] = useState<SystemSettings>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_SETTINGS);
      if (!saved) return INITIAL_SETTINGS;
      const parsed = JSON.parse(saved);
      return {
        ...INITIAL_SETTINGS,
        ...parsed,
        periodeAktif: formatPeriode(parsed?.periodeAktif) || INITIAL_SETTINGS.periodeAktif
      };
    } catch { return INITIAL_SETTINGS; }
  });

  const [customers, setCustomers] = useState<Customer[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_CUSTOMERS);
      return saved ? JSON.parse(saved) : INITIAL_CUSTOMERS;
    } catch { return INITIAL_CUSTOMERS; }
  });

  const [meterRecords, setMeterRecords] = useState<MeterRecord[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_METERS);
      return saved ? JSON.parse(saved) : INITIAL_METER_RECORDS;
    } catch { return INITIAL_METER_RECORDS; }
  });

  const [transactions, setTransactions] = useState<PaymentTransaction[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_TRANSACTIONS);
      if (!saved) return INITIAL_TRANSACTIONS;
      const parsed: PaymentTransaction[] = JSON.parse(saved);
      return Array.isArray(parsed) ? parsed.map(t => ({ ...t, tanggal: formatTanggal(t.tanggal) || t.tanggal })) : INITIAL_TRANSACTIONS;
    } catch { return INITIAL_TRANSACTIONS; }
  });

  const [syncConfig, setSyncConfig] = useState<GoogleSyncConfig>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_SYNC);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && typeof parsed === 'object') {
          return {
            webAppUrl: String(parsed.webAppUrl || '').trim(),
            isAutoSync: Boolean(parsed.isAutoSync),
            lastSync: parsed.lastSync,
            status: parsed.webAppUrl ? 'connected' : 'disconnected'
          };
        }
      }
    } catch {}
    return {
      webAppUrl: import.meta.env.VITE_GAS_WEBAPP_URL || '',
      isAutoSync: false,
      status: import.meta.env.VITE_GAS_WEBAPP_URL ? 'connected' : 'disconnected'
    };
  });

  const [periodReports, setPeriodReports] = useState<ArchivedPeriodReport[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_PERIOD_REPORTS);
      if (!saved) return INITIAL_PERIOD_REPORTS;
      const parsed: ArchivedPeriodReport[] = JSON.parse(saved);
      return Array.isArray(parsed) ? parsed.map(r => ({ ...r, periode: formatPeriode(r.periode) || r.periode })) : INITIAL_PERIOD_REPORTS;
    } catch { return INITIAL_PERIOD_REPORTS; }
  });

  const [checkpoint, setCheckpoint] = useState<CheckpointSnapshot | null>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_CHECKPOINT);
      if (!saved) return null;
      const parsed: CheckpointSnapshot = JSON.parse(saved);
      return { ...parsed, settings: { ...parsed.settings, periodeAktif: formatPeriode(parsed.settings?.periodeAktif) || INITIAL_SETTINGS.periodeAktif } };
    } catch { return null; }
  });

  const [users, setUsers] = useState<AppUser[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_USERS);
      if (!saved) return [];
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed.map((u: AppUser, idx: number) => ({
          id: String(u.id || `U${String(idx + 1).padStart(3, '0')}`),
          username: String(u.username || '').trim(),
          role: normalizeUserRole(u.role),
          namaLengkap: String(u.namaLengkap || u.username || 'Pengguna'),
          passwordHash: typeof u.passwordHash === 'string' ? u.passwordHash : '',
          createdAt: u.createdAt,
          lastActive: typeof u.lastActive === 'string' ? u.lastActive : ''
        })).filter((u: AppUser) => Boolean(u.username));
      }
      return [];
    } catch { return []; }
  });

  const [currentUser, setCurrentUser] = useState<AuthSessionUser | null>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_CURRENT_USER);
      if (!saved) return null;
      const parsed = JSON.parse(saved);
      if (!parsed || typeof parsed !== 'object' || !parsed.username) return null;
      return {
        id: String(parsed.id || 'U001'), username: String(parsed.username),
        role: normalizeUserRole(parsed.role), namaLengkap: String(parsed.namaLengkap || parsed.username),
        token: typeof parsed.token === 'string' ? parsed.token : ''
      };
    } catch { return null; }
  });

  const [activeTab, setActiveTab] = useState<TabKey>('dashboard');
  const [targetCustomerId, setTargetCustomerId] = useState<string>('');
  const [deletingUserIds, setDeletingUserIds] = useState<Set<string>>(new Set());

  const [isReceiptModalOpen, setIsReceiptModalOpen] = useState(false);
  const [activeReceiptTx, setActiveReceiptTx] = useState<PaymentTransaction | null>(null);
  const [isRolloverModalOpen, setIsRolloverModalOpen] = useState(false);
  const [isGuideModalOpen, setIsGuideModalOpen] = useState(false);
  const [isReconciliationModalOpen, setIsReconciliationModalOpen] = useState(false);
  const [isSyncModalOpen, setIsSyncModalOpen] = useState(false);

  const [centerPopup, setCenterPopup] = useState<{ isOpen: boolean; title: string; message: string }>({
    isOpen: false,
    title: '',
    message: ''
  });

  const showCenterPopup = useCallback((title: string, message: string) => {
    setCenterPopup({ isOpen: true, title, message });
  }, []);

  useEffect(() => {
    if (!centerPopup.isOpen) return;
    const timer = window.setTimeout(() => {
      setCenterPopup(prev => ({ ...prev, isOpen: false }));
    }, 2200);
    return () => window.clearTimeout(timer);
  }, [centerPopup.isOpen, centerPopup.title, centerPopup.message]);

  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const showToast = useCallback((message: string, type: ToastType = 'success', title?: string) => {
    if (type === 'success') {
      showCenterPopup(title || 'Berhasil', message);
      return;
    }
    const id = `toast-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`;
    setToasts(prev => [...prev, { id, message, type, title }]);
    setTimeout(() => { setToasts(prev => prev.filter(t => t.id !== id)); }, 4500);
  }, [showCenterPopup]);

  const dismissToast = (id: string) => { setToasts(prev => prev.filter(t => t.id !== id)); };

  const [confirmConfig, setConfirmConfig] = useState<{ isOpen: boolean; title: string; message: string; confirmText?: string; cancelText?: string; isDanger?: boolean; onConfirm: () => void; }>({
    isOpen: false, title: '', message: '', onConfirm: () => {}
  });

  const requestConfirm = (title: string, message: string, onConfirm: () => void, confirmText = 'Ya, Lanjutkan', isDanger = false) => {
    setConfirmConfig({ isOpen: true, title, message, confirmText, isDanger, onConfirm: () => { setConfirmConfig(prev => ({ ...prev, isOpen: false })); onConfirm(); } });
  };

  const handleApplySyncedData = (data: { customers: Customer[]; meterRecords: MeterRecord[]; transactions: PaymentTransaction[]; settings?: SystemSettings; }) => {
    const nextCustomers = (data.customers && data.customers.length > 0 ? data.customers : customers).map(c => {
      const tunggakanVal = Math.max(0, Number(c.tunggakan) || 0);
      return { ...c, meterAwal: Number(c.meterAwal) || 0, tunggakan: tunggakanVal, status: (tunggakanVal <= 0 ? 'LUNAS' : 'BELUM LUNAS') as 'LUNAS' | 'BELUM LUNAS' };
    });
    const custMap = new Map(nextCustomers.map(c => [c.id, c]));

    const nextMeters = (data.meterRecords && data.meterRecords.length > 0 ? data.meterRecords : meterRecords).map(m => {
      const existing = meterRecords.find(old => old.id === m.id);
      const cust = custMap.get(m.id);
      const meterLalu = Number(m.meterLalu) || 0;
      const meterKini = Number(m.meterKini) || meterLalu;
      const pemakaian = Math.max(0, m.pemakaian !== undefined ? Number(m.pemakaian) : meterKini - meterLalu);
      const tarif = Number(m.tarif) || data.settings?.tarifDefault || settings.tarifDefault;
      const biayaAir = m.biayaAir !== undefined ? Number(m.biayaAir) : pemakaian * tarif;
      const tunggakanLalu = Number(m.tunggakanLalu) || 0;
      const totalTagihan = Math.max(Number(m.totalTagihan) || 0, biayaAir + tunggakanLalu);
      const custIsLunas = cust ? (cust.status === 'LUNAS' && cust.tunggakan <= 0) : false;
      const rawIsLunas = m.status === 'LUNAS';
      let terbayar = m.terbayar !== undefined ? Number(m.terbayar) : (existing?.terbayar || 0);
      let sisaTagihan = m.sisaTagihan !== undefined ? Number(m.sisaTagihan) : Math.max(0, totalTagihan - terbayar);
      const isRecorded = m.isRecorded !== undefined ? m.isRecorded : meterKini > meterLalu;

      if (rawIsLunas || custIsLunas) { sisaTagihan = 0; terbayar = Math.max(terbayar, totalTagihan); }
      else if (cust) { sisaTagihan = Math.max(0, cust.tunggakan); terbayar = Math.max(0, totalTagihan - sisaTagihan); }
      const finalStatus: MeterRecord['status'] = sisaTagihan > 0
        ? 'BELUM LUNAS'
        : isRecorded ? 'LUNAS' : 'BELUM INPUT';

      const fotoUrl = m.fotoUrl || undefined;
      const fotoMeter = fotoUrl
        ? undefined
        : (existing?.fotoMeter?.startsWith('data:image/') ? existing.fotoMeter : undefined);
      return { ...m, meterLalu, meterKini, pemakaian, tarif, biayaAir, tunggakanLalu, totalTagihan, terbayar, sisaTagihan, status: finalStatus, isRecorded, fotoUrl, fotoMeter };
    });

    setCustomers(nextCustomers);
    setMeterRecords(nextMeters);
    if (data.transactions) setTransactions(data.transactions.map(t => ({ ...t, tanggal: formatTanggal(t.tanggal) || t.tanggal })));
    if (data.settings) setSettings(prev => ({ ...prev, ...data.settings, periodeAktif: formatPeriode(data.settings?.periodeAktif) || prev.periodeAktif }));
  };

  const [isAutoSyncing, setIsAutoSyncing] = useState(false);
  const lastPullTimestampRef = useRef<number>(0);
  const applySyncedDataRef = useRef(handleApplySyncedData);
  applySyncedDataRef.current = handleApplySyncedData;

  const pullLatestDataFromCloud = useCallback(async (options?: { force?: boolean; silent?: boolean }) => {
    const activeUrl = (syncConfig.webAppUrl || '').trim();
    const activeToken = currentUser?.token || '';
    if (!activeUrl || !/^https?:\/\//i.test(activeUrl) || !activeToken) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;

    const now = Date.now();
    if (!options?.force && now - lastPullTimestampRef.current < 10000) return;
    lastPullTimestampRef.current = now;

    setIsAutoSyncing(true);
    try {
      const flushedCount = await flushOfflineActions(activeUrl, activeToken);
      if (flushedCount > 0) {
        showToast(`${flushedCount} data offline berhasil disinkronkan ke Google Sheets.`, 'success', 'Sinkronisasi Otomatis');
      }

      if (hasPendingOfflineActions()) return;

      const sep = activeUrl.includes('?') ? '&' : '?';
      const res = await fetch(`${activeUrl}${sep}action=getAllData&token=${encodeURIComponent(activeToken)}&_t=${Date.now()}`);
      const d = await res.json();

      if (d && d.authRequired) {
        window.dispatchEvent(new Event('auth-expired'));
        return;
      }

      if (hasPendingOfflineActions()) return;

      if (d && d.status === 'success') {
        applySyncedDataRef.current({
          customers: Array.isArray(d.customers) ? d.customers : [],
          meterRecords: Array.isArray(d.meterRecords) ? d.meterRecords : [],
          transactions: Array.isArray(d.transactions) ? d.transactions : [],
          settings: d.settings
        });
        if (!options?.silent) {
          showToast('Data terbaru berhasil dimuat dari server.', 'success', 'Sinkronisasi Selesai');
        }
      }
    } catch {
      if (!options?.silent) {
        showToast('Gagal mengambil data terbaru dari server.', 'error', 'Sinkronisasi Gagal');
      }
    } finally {
      setIsAutoSyncing(false);
    }
  }, [syncConfig.webAppUrl, currentUser?.token, showToast]);
  const handleUpdateTarif = (newTarif: number) => {
    setSettings(prev => ({ ...prev, tarifDefault: newTarif }));
    setMeterRecords(prev => prev.map(m => {
      if (m.isRecorded) return m;
      const biayaAir = (m.pemakaian || 0) * newTarif;
      const totalTagihan = biayaAir + (m.tunggakanLalu || 0);
      const sisaTagihan = Math.max(0, totalTagihan - (m.terbayar || 0));
      return { ...m, tarif: newTarif, biayaAir, totalTagihan, sisaTagihan, status: sisaTagihan > 0 ? 'BELUM LUNAS' : 'BELUM INPUT' };
    }));
  };

  const isAdmin = currentUser?.role === 'admin';
  const requireAdminAction = (actionLabel = 'tindakan ini'): boolean => {
    if (!isAdmin) { showToast(`Akses ditolak. Hanya Admin yang dapat menjalankan ${actionLabel}.`, 'error', 'Hak Akses Terbatas'); return false; }
    return true;
  };

  const handleLoginSuccess = (sessionUser: AuthSessionUser, passwordHash?: string) => {
    const cleanUser: AuthSessionUser = {
      id: String(sessionUser.id || 'U001'), username: String(sessionUser.username).trim(),
      role: normalizeUserRole(sessionUser.role), namaLengkap: String(sessionUser.namaLengkap || sessionUser.username),
      token: typeof sessionUser.token === 'string' ? sessionUser.token : '',
      lastActive: sessionUser.lastActive || new Date().toISOString()
    };
    setOfflineContext({ username: cleanUser.username, periode: settings.periodeAktif });
    setCurrentUser(cleanUser);
    setUsers(prev => {
      const exists = prev.some(u => u.username.toLowerCase() === cleanUser.username.toLowerCase());
      if (exists) return prev.map(u => u.username.toLowerCase() === cleanUser.username.toLowerCase() ? { ...u, id: cleanUser.id, role: cleanUser.role, namaLengkap: cleanUser.namaLengkap, passwordHash: passwordHash || u.passwordHash, lastActive: cleanUser.lastActive } : u);
      return [...prev, { id: cleanUser.id, username: cleanUser.username, role: cleanUser.role, namaLengkap: cleanUser.namaLengkap, passwordHash: passwordHash || '', lastActive: cleanUser.lastActive }];
    });
    setActiveTab('dashboard');
    showToast(`Selamat datang, ${cleanUser.namaLengkap}!`, 'success', 'Login Berhasil');

    if (cleanUser.token && syncConfig.webAppUrl && cleanUser.role === 'admin') {
      const activeToken = cleanUser.token;
      setTimeout(() => {
        const sep = syncConfig.webAppUrl.includes('?') ? '&' : '?';
        fetch(`${syncConfig.webAppUrl}${sep}action=getUsers&token=${encodeURIComponent(activeToken)}`)
          .then(r => r.json())
          .then(d => {
            if (d && d.success && Array.isArray(d.users)) {
              setUsers(prev => d.users.map((remoteUser: any, idx: number) => {
                const matchLocal = prev.find(u => u.username.toLowerCase() === String(remoteUser.username || '').trim().toLowerCase());
                return {
                  id: String(remoteUser.id || `U${String(idx + 1).padStart(3, '0')}`),
                  username: String(remoteUser.username || '').trim(),
                  role: normalizeUserRole(remoteUser.role),
                  namaLengkap: String(remoteUser.namaLengkap || remoteUser.username || ''),
                  passwordHash: matchLocal?.passwordHash || '',
                  createdAt: matchLocal?.createdAt,
                  lastActive: typeof remoteUser.lastActive === 'string' ? remoteUser.lastActive : ''
                };
              }));
            }
          }).catch(() => {});
      }, 1500);
    }
  };

  useEffect(() => {
    setOfflineContext({ username: currentUser?.username, periode: settings.periodeAktif });
  }, [currentUser?.username, settings.periodeAktif]);

  useEffect(() => {
    const handleRejected = (e: Event) => {
      const detail = (e as CustomEvent<{ action?: string; message?: string }>).detail;
      showToast(
        `${detail?.message || 'Aksi ditolak server.'} Tarik data terbaru lewat menu Sinkronisasi agar tampilan sama dengan Google Sheets.`,
        'error',
        `Data tidak tersimpan (${detail?.action || 'aksi'})`
      );
    };
    const handleStorageFull = (e: Event) => {
      const detail = (e as CustomEvent<{ message?: string }>).detail;
      showToast(
        detail?.message || 'Penyimpanan browser penuh. Antrean data offline tidak dapat disimpan; segera hubungkan internet dan lakukan sinkronisasi.',
        'error',
        'Penyimpanan Perangkat Penuh'
      );
    };
    window.addEventListener('offline-rejected', handleRejected);
    window.addEventListener('offline-storage-full', handleStorageFull);
    return () => {
      window.removeEventListener('offline-rejected', handleRejected);
      window.removeEventListener('offline-storage-full', handleStorageFull);
    };
  }, [showToast]);

  useEffect(() => {
    if (!currentUser?.token || !syncConfig.webAppUrl) return;

    void pullLatestDataFromCloud({ force: true, silent: true });

    const handleOnline = () => {
      void pullLatestDataFromCloud({ force: true, silent: true });
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void pullLatestDataFromCloud({ silent: true });
      }
    };

    window.addEventListener('online', handleOnline);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void pullLatestDataFromCloud({ silent: true });
      }
    }, 30000);

    return () => {
      window.removeEventListener('online', handleOnline);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.clearInterval(intervalId);
    };
  }, [currentUser?.token, syncConfig.webAppUrl, pullLatestDataFromCloud]);

  const handleLogout = useCallback(() => {
    const activeUrl = (syncConfig.webAppUrl || '').trim();
    const activeToken = currentUser?.token || '';
    if (activeUrl && /^https?:\/\//i.test(activeUrl) && activeToken) {
      void fetch(activeUrl, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action: 'logout', token: activeToken }) }).catch(() => {});
    }
    try { localStorage.removeItem(STORAGE_KEY_CURRENT_USER); } catch {}
    setCurrentUser(null);
    setIsReceiptModalOpen(false); setIsRolloverModalOpen(false); setIsGuideModalOpen(false); setIsReconciliationModalOpen(false); setIsSyncModalOpen(false);
    setActiveTab('dashboard');
  }, [syncConfig.webAppUrl, currentUser?.token]);

  useEffect(() => {
    const handleAuthExpired = () => {
      showToast('Sesi login Anda telah berakhir. Silakan login kembali.', 'warning', 'Sesi Habis');
      handleLogout();
    };
    window.addEventListener('auth-expired', handleAuthExpired);
    return () => window.removeEventListener('auth-expired', handleAuthExpired);
  }, [handleLogout, showToast]);

  useEffect(() => {
    if (currentUser?.role !== 'admin' || !currentUser?.token || !syncConfig.webAppUrl) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;

    const sep = syncConfig.webAppUrl.includes('?') ? '&' : '?';
    fetch(`${syncConfig.webAppUrl}${sep}action=getUsers&token=${encodeURIComponent(currentUser.token)}&_t=${Date.now()}`)
      .then(r => r.json())
      .then(d => {
        if (d && d.success && Array.isArray(d.users)) {
          setUsers(prev => d.users.map((remoteUser: any, idx: number) => {
            const matchLocal = prev.find(lu => lu.username.toLowerCase() === String(remoteUser.username || '').trim().toLowerCase());
            return {
              id: String(remoteUser.id || `U${String(idx + 1).padStart(3, '0')}`),
              username: String(remoteUser.username || '').trim(),
              role: normalizeUserRole(remoteUser.role),
              namaLengkap: String(remoteUser.namaLengkap || remoteUser.username || ''),
              passwordHash: matchLocal?.passwordHash || '',
              createdAt: matchLocal?.createdAt,
              lastActive: typeof remoteUser.lastActive === 'string' ? remoteUser.lastActive : ''
            };
          }));
        }
      })
      .catch(() => {});
  }, [currentUser?.role, currentUser?.token, syncConfig.webAppUrl, activeTab]);

  const handleRefreshUsers = async () => {
    if (!requireAdminAction('sinkronisasi daftar pengguna')) return;
    const activeUrl = (syncConfig.webAppUrl || '').trim();
    const activeToken = currentUser?.token || '';
    if (!activeUrl || !/^https?:\/\//i.test(activeUrl)) { showToast('URL belum diatur.', 'warning', 'URL Kosong'); return; }
    if (!activeToken) { showToast('Sesi offline. Login ulang saat online.', 'warning', 'Butuh Token'); return; }
    try {
      const res = await fetch(activeUrl, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action: 'getUsers', token: activeToken }) });
      const data = await res.json();
      if (data && data.success && Array.isArray(data.users)) {
        setUsers(prev => data.users.map((remoteUser: any, idx: number) => {
          const matchLocal = prev.find(lu => lu.username.toLowerCase() === String(remoteUser.username || '').trim().toLowerCase());
          return { id: String(remoteUser.id || `U${String(idx + 1).padStart(3, '0')}`), username: String(remoteUser.username || '').trim(), role: normalizeUserRole(remoteUser.role), namaLengkap: String(remoteUser.namaLengkap || remoteUser.username || ''), passwordHash: matchLocal?.passwordHash || '', createdAt: matchLocal?.createdAt, lastActive: typeof remoteUser.lastActive === 'string' ? remoteUser.lastActive : '' };
        }));
        showToast(`Daftar pengguna (${data.users.length} akun) disinkronkan.`, 'success', 'Users Disinkronkan');
      } else { showToast((data && data.message) || 'Gagal mengambil user.', 'error', 'Gagal'); }
    } catch (err: any) { showToast(err?.message || 'Gagal koneksi.', 'error', 'Koneksi Gagal'); }
  };

  const handleAddUser = async (payload: { username: string; password: string; namaLengkap: string; role: UserRole; }): Promise<{ success: boolean; message: string }> => {
    if (!isAdmin) return { success: false, message: 'Hanya Admin.' };
    const cleanUsername = payload.username.trim();
    const cleanNama = payload.namaLengkap.trim();
    const cleanRole = normalizeUserRole(payload.role);
    if (!cleanUsername || !payload.password || !cleanNama) return { success: false, message: 'Semua kolom wajib diisi.' };
    if (payload.password.length < 4) return { success: false, message: 'Password min 4 karakter.' };
    if (users.some(u => u.username.toLowerCase() === cleanUsername.toLowerCase())) return { success: false, message: 'Username sudah dipakai.' };

    const activeUrl = (syncConfig.webAppUrl || '').trim();
    const activeToken = currentUser?.token || '';
    let remoteAssignedId = '';

    if (activeUrl && /^https?:\/\//i.test(activeUrl) && activeToken) {
      try {
        const res = await fetch(activeUrl, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action: 'addUser', token: activeToken, username: cleanUsername, password: payload.password, namaLengkap: cleanNama, role: cleanRole }) });
        const resData = await res.json();
        if (!resData || resData.success === false) return { success: false, message: (resData && resData.message) || 'Gagal simpan ke server.' };
        if (resData.user?.id) remoteAssignedId = String(resData.user.id);
      } catch (err: any) { return { success: false, message: `Gagal koneksi: ${err?.message}` }; }
    }

    const passwordHash = await hashPasswordSha256(payload.password);
    const maxNum = users.reduce((max, u) => { const m = String(u.id).match(/\d+/); const n = m ? parseInt(m[0], 10) : 0; return n > max ? n : max; }, 0);
    const newId = remoteAssignedId || `U${String(maxNum + 1).padStart(3, '0')}`;

    setUsers(prev => [...prev, { id: newId, username: cleanUsername, role: cleanRole, namaLengkap: cleanNama, passwordHash, createdAt: new Date().toISOString().slice(0, 10) }]);
    return { success: true, message: `Pengguna "${cleanNama}" ditambahkan.` };
  };

  const handleUpdateUser = async (userId: string, newPassword: string, newRole: UserRole): Promise<{ success: boolean; message: string }> => {
    if (!isAdmin) return { success: false, message: 'Hanya Admin.' };
    const targetUser = users.find(u => u.id === userId);
    if (!targetUser) return { success: false, message: 'User tidak ditemukan.' };
    if (currentUser && (targetUser.id === currentUser.id || targetUser.username.toLowerCase() === currentUser.username.toLowerCase())) return { success: false, message: 'Tidak bisa ubah akun yang sedang login.' };

    const cleanRole = normalizeUserRole(newRole);
    const adminCount = users.filter(u => u.role === 'admin').length;
    if (targetUser.role === 'admin' && cleanRole !== 'admin' && adminCount <= 1) return { success: false, message: 'Harus ada minimal 1 admin.' };
    if (newPassword && newPassword.length < 4) return { success: false, message: 'Password min 4 karakter.' };

    const activeUrl = (syncConfig.webAppUrl || '').trim();
    const activeToken = currentUser?.token || '';
    if (activeUrl && /^https?:\/\//i.test(activeUrl) && activeToken) {
      try {
        const res = await fetch(activeUrl, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action: 'updateUser', token: activeToken, userId: targetUser.id, id: targetUser.id, username: targetUser.username, newPassword: newPassword || '', role: cleanRole }) });
        const resData = await res.json();
        if (!resData || resData.success === false) return { success: false, message: (resData && resData.message) || 'Gagal update di server.' };
      } catch (err: any) { return { success: false, message: `Gagal koneksi: ${err?.message}` }; }
    }

    const updatedHash = newPassword ? await hashPasswordSha256(newPassword) : targetUser.passwordHash;
    setUsers(prev => prev.map(u => u.id === targetUser.id ? { ...u, role: cleanRole, passwordHash: updatedHash } : u));
    return { success: true, message: `User "${targetUser.namaLengkap}" diperbarui.` };
  };

  const handleDeleteUser = async (userId: string): Promise<{ success: boolean; message: string }> => {
    if (!isAdmin) return { success: false, message: 'Hanya Admin.' };
    if (deletingUserIds.has(userId)) return { success: false, message: 'Sedang memproses penghapusan...' };

    const targetUser = users.find(u => u.id === userId);
    if (!targetUser) return { success: false, message: 'User tidak ditemukan.' };
    if (currentUser && (targetUser.id === currentUser.id || targetUser.username.toLowerCase() === currentUser.username.toLowerCase())) return { success: false, message: 'Tidak bisa hapus akun yang sedang login.' };

    const adminCount = users.filter(u => u.role === 'admin').length;
    if (targetUser.role === 'admin' && adminCount <= 1) return { success: false, message: 'Tidak bisa hapus admin terakhir.' };

    setDeletingUserIds(prev => new Set(prev).add(userId));

    try {
      const activeUrl = (syncConfig.webAppUrl || '').trim();
      const activeToken = currentUser?.token || '';

      if (activeUrl && /^https?:\/\//i.test(activeUrl) && activeToken) {
        const res = await fetch(activeUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify({ action: 'deleteUser', token: activeToken, userId: targetUser.id, id: targetUser.id, username: targetUser.username })
        });
        const resData = await res.json();

        if (!resData || resData.success === false) {
          if (resData?.message && resData.message.includes('tidak ditemukan')) {
            setUsers(prev => prev.filter(u => u.id !== targetUser.id));
            return { success: true, message: 'Pengguna sudah tidak ada (mungkin sudah dihapus).' };
          }
          return { success: false, message: (resData && resData.message) || 'Gagal hapus di server.' };
        }
      }

      setUsers(prev => prev.filter(u => u.id !== targetUser.id));
      return { success: true, message: `User "${targetUser.namaLengkap}" dihapus.` };
    } catch (err: any) {
      return { success: false, message: `Gagal koneksi: ${err?.message}` };
    } finally {
      setDeletingUserIds(prev => {
        const next = new Set(prev);
        next.delete(userId);
        return next;
      });
    }
  };

  const handleForceLogoutUser = async (userId: string): Promise<{ success: boolean; message: string }> => {
    if (!isAdmin) return { success: false, message: 'Hanya Admin.' };
    const targetUser = users.find(u => u.id === userId);
    if (!targetUser) return { success: false, message: 'User tidak ditemukan.' };
    if (currentUser && (targetUser.id === currentUser.id || targetUser.username.toLowerCase() === currentUser.username.toLowerCase())) {
      return { success: false, message: 'Gunakan tombol Keluar untuk akun yang sedang aktif.' };
    }

    const activeUrl = (syncConfig.webAppUrl || '').trim();
    const activeToken = currentUser?.token || '';
    if (!activeUrl || !/^https?:\/\//i.test(activeUrl) || !activeToken) {
      return { success: false, message: 'Perlu koneksi online dan URL Web App untuk logout paksa.' };
    }

    try {
      const res = await fetch(activeUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({
          action: 'forceLogoutUser',
          token: activeToken,
          userId: targetUser.id,
          id: targetUser.id,
          username: targetUser.username
        })
      });
      const resData = await res.json();
      if (!resData || resData.success === false) {
        return { success: false, message: (resData && resData.message) || 'Gagal memutus sesi user.' };
      }

      setUsers(prev => prev.map(u => u.id === targetUser.id ? { ...u, lastActive: 'Offline' } : u));
      return { success: true, message: resData.message || `Sesi "${targetUser.namaLengkap}" diputus.` };
    } catch (err: any) {
      return { success: false, message: `Gagal koneksi: ${err?.message}` };
    }
  };
  const handleUpdateSettings = (newSettings: SystemSettings) => {
    if (!requireAdminAction('perubahan pengaturan sistem')) return;
    const oldTarif = settings.tarifDefault;
    const normalizedSettings: SystemSettings = { ...newSettings, periodeAktif: formatPeriode(newSettings.periodeAktif) || newSettings.periodeAktif };
    setSettings(normalizedSettings);
    if (normalizedSettings.tarifDefault !== oldTarif) handleUpdateTarif(normalizedSettings.tarifDefault);

    sendOrQueueAction(syncConfig.webAppUrl, currentUser?.token, {
      action: 'updateSettings',
      settings: normalizedSettings
    });
    showCenterPopup('Pengaturan Disimpan', `Periode: ${normalizedSettings.periodeAktif}`);
  };

  useEffect(() => {
    if (currentUser && currentUser.role !== 'admin') {
      if (activeTab === 'setting' || activeTab === 'apps_script' || activeTab === 'riwayat') setActiveTab('dashboard');
    }
  }, [currentUser, activeTab]);

  useEffect(() => {
    try {
      [
        'air_system_customers_v5',
        'air_system_meters_v5',
        'air_system_transactions_v5',
        'air_system_period_reports_v5',
        'air_system_checkpoint_v5'
      ].forEach(key => localStorage.removeItem(key));
    } catch {}
  }, []);

  useEffect(() => { localStorage.setItem(STORAGE_KEY_USERS, JSON.stringify(users)); }, [users]);
  useEffect(() => {
    if (currentUser) localStorage.setItem(STORAGE_KEY_CURRENT_USER, JSON.stringify({ id: currentUser.id, username: currentUser.username, role: currentUser.role, namaLengkap: currentUser.namaLengkap, token: currentUser.token || '' }));
    else localStorage.removeItem(STORAGE_KEY_CURRENT_USER);
  }, [currentUser]);
  useEffect(() => { localStorage.setItem(STORAGE_KEY_SETTINGS, JSON.stringify(settings)); }, [settings]);
  useEffect(() => { localStorage.setItem(STORAGE_KEY_CUSTOMERS, JSON.stringify(customers)); }, [customers]);
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_METERS, JSON.stringify(meterRecords));
    } catch {
      try {
        const stripped = meterRecords.map(({ fotoMeter, ...rest }) => rest);
        localStorage.setItem(STORAGE_KEY_METERS, JSON.stringify(stripped));
        showToast('Memori browser penuh. Foto meter lama dibersihkan otomatis agar data tetap aman.', 'warning', 'Penyimpanan Penuh');
      } catch {}
    }
  }, [meterRecords, showToast]);
  useEffect(() => { localStorage.setItem(STORAGE_KEY_TRANSACTIONS, JSON.stringify(transactions)); }, [transactions]);
  useEffect(() => { localStorage.setItem(STORAGE_KEY_SYNC, JSON.stringify(syncConfig)); }, [syncConfig]);
  useEffect(() => { localStorage.setItem(STORAGE_KEY_PERIOD_REPORTS, JSON.stringify(periodReports)); }, [periodReports]);
  useEffect(() => { if (checkpoint) localStorage.setItem(STORAGE_KEY_CHECKPOINT, JSON.stringify(checkpoint)); }, [checkpoint]);

  const handleAddCustomer = (newCustomer: Customer) => {
    if (!requireAdminAction('penambahan pelanggan')) return;
    setCustomers(prev => [...prev, newCustomer]);
    const newMeterRecord: MeterRecord = {
      id: newCustomer.id, nama: newCustomer.nama, meterLalu: newCustomer.meterAwal, meterKini: newCustomer.meterAwal, pemakaian: 0,
      tarif: settings.tarifDefault, biayaAir: 0, tunggakanLalu: newCustomer.tunggakan, totalTagihan: newCustomer.tunggakan,
      status: newCustomer.tunggakan > 0 ? 'BELUM LUNAS' : 'BELUM INPUT', terbayar: 0, sisaTagihan: newCustomer.tunggakan, tanggalInput: formatTanggal(new Date())
    };
    setMeterRecords(prev => [...prev, newMeterRecord]);

    sendOrQueueAction(syncConfig.webAppUrl, currentUser?.token, {
      action: 'addCustomer',
      id: newCustomer.id,
      nama: newCustomer.nama,
      meterAwal: newCustomer.meterAwal,
      tunggakan: newCustomer.tunggakan,
      status: newCustomer.status
    });
    showCenterPopup('Pelanggan Ditambahkan', `${newCustomer.id} - ${newCustomer.nama}`);
  };

  const handleBulkAddCustomers = (newCustomers: Customer[], replaceAll = false) => {
    if (!requireAdminAction('impor pelanggan massal')) return;
    const todayFormatted = formatTanggal(new Date());
    const existingCustomerIds = new Set(
      replaceAll ? [] : customers.map(c => String(c.id || '').trim().toUpperCase()).filter(Boolean)
    );
    const seenIncomingIds = new Set<string>();
    const uniqueIncoming: Customer[] = [];
    let skippedCount = 0;

    for (const raw of newCustomers) {
      const cleanId = String(raw.id || '').trim();
      const normalizedId = cleanId.toUpperCase();
      if (!normalizedId || seenIncomingIds.has(normalizedId) || existingCustomerIds.has(normalizedId)) {
        skippedCount += 1;
        continue;
      }
      seenIncomingIds.add(normalizedId);
      const cleanTunggakan = Math.max(0, Number(raw.tunggakan) || 0);
      uniqueIncoming.push({
        ...raw,
        id: cleanId,
        nama: String(raw.nama || '').trim() || cleanId,
        meterAwal: Math.max(0, Number(raw.meterAwal) || 0),
        tunggakan: cleanTunggakan,
        status: cleanTunggakan > 0 ? 'BELUM LUNAS' : 'LUNAS'
      });
    }

    if (uniqueIncoming.length === 0) {
      showToast(
        skippedCount > 0
          ? `Semua ${skippedCount} data dilewati karena ID pelanggan sudah terdaftar atau tidak valid.`
          : 'Tidak ada data pelanggan baru untuk diimpor.',
        'warning',
        'Tidak Ada Data Baru'
      );
      return;
    }

    const existingMeterIds = new Set(
      replaceAll ? [] : meterRecords.map(m => String(m.id || '').trim().toUpperCase()).filter(Boolean)
    );
    const newMeters: MeterRecord[] = uniqueIncoming
      .filter(c => !existingMeterIds.has(c.id.toUpperCase()))
      .map(c => ({
        id: c.id, nama: c.nama, meterLalu: c.meterAwal, meterKini: c.meterAwal, pemakaian: 0,
        tarif: settings.tarifDefault, biayaAir: 0, tunggakanLalu: c.tunggakan, totalTagihan: c.tunggakan,
        status: (c.tunggakan > 0 ? 'BELUM LUNAS' : 'BELUM INPUT') as MeterRecord['status'], terbayar: 0, sisaTagihan: c.tunggakan, tanggalInput: todayFormatted
      }));

    const nextCustomers = replaceAll ? uniqueIncoming : [...customers, ...uniqueIncoming];
    const nextMeters = replaceAll ? newMeters : [...meterRecords, ...newMeters];
    setCustomers(nextCustomers);
    setMeterRecords(nextMeters);

    if (replaceAll) {
      sendOrQueueAction(syncConfig.webAppUrl, currentUser?.token, {
        action: 'syncAllData',
        customers: nextCustomers,
        meterRecords: nextMeters,
        transactions,
        settings
      });
    } else {
      for (const c of uniqueIncoming) {
        sendOrQueueAction(syncConfig.webAppUrl, currentUser?.token, {
          action: 'addCustomer',
          id: c.id,
          nama: c.nama,
          meterAwal: c.meterAwal,
          tunggakan: c.tunggakan,
          status: c.status
        });
      }
    }
    const skipNote = skippedCount > 0 ? ` (${skippedCount} duplikat/tidak valid dilewati)` : '';
    showCenterPopup('Impor Pelanggan Berhasil', `${uniqueIncoming.length} pelanggan berhasil diproses${skipNote}`);
  };

  const handleUpdateCustomer = (updated: Customer) => {
    if (!requireAdminAction('perubahan data pelanggan')) return;
    const cleanTunggakan = Math.max(0, Number(updated.tunggakan) || 0);
    const normalizedCustomer: Customer = { ...updated, tunggakan: cleanTunggakan, status: cleanTunggakan <= 0 ? 'LUNAS' : 'BELUM LUNAS' };
    setCustomers(prev => prev.map(c => c.id === updated.id ? normalizedCustomer : c));
    setMeterRecords(prev => prev.map(m => {
      if (m.id === updated.id) {
        const totalTagihan = (Number(m.biayaAir) || 0) + cleanTunggakan;
        const terbayar = Number(m.terbayar) || 0;
        const sisaTagihan = Math.max(0, totalTagihan - terbayar);
        return { ...m, nama: normalizedCustomer.nama, tunggakanLalu: cleanTunggakan, totalTagihan, sisaTagihan, status: sisaTagihan > 0 ? 'BELUM LUNAS' : (m.isRecorded ? 'LUNAS' : 'BELUM INPUT') };
      }
      return m;
    }));
    sendOrQueueAction(syncConfig.webAppUrl, currentUser?.token, {
      action: 'updateCustomer', id: normalizedCustomer.id, nama: normalizedCustomer.nama,
      meterAwal: normalizedCustomer.meterAwal, tunggakan: normalizedCustomer.tunggakan, status: normalizedCustomer.status
    });
    showCenterPopup('Pelanggan Diperbarui', `${normalizedCustomer.id} - ${normalizedCustomer.nama}`);
  };

  const handleDeleteCustomer = (id: string) => {
    if (!requireAdminAction('penghapusan pelanggan')) return;
    const target = customers.find(c => c.id === id);
    setCustomers(prev => prev.filter(c => c.id !== id));
    setMeterRecords(prev => prev.filter(m => m.id !== id));
    sendOrQueueAction(syncConfig.webAppUrl, currentUser?.token, { action: 'deleteCustomer', id });
    showCenterPopup('Pelanggan Dihapus', target ? `${target.id} - ${target.nama}` : id);
  };

  const executeSaveMeter = (id: string, meterKini: number, fotoMeter?: string) => {
    const cust = customers.find(c => c.id === id);
    if (!cust) return;
    const meterLalu = cust.meterAwal;
    const pemakaian = Math.max(0, meterKini - meterLalu);
    const tarif = settings.tarifDefault;
    const biayaAir = pemakaian * tarif;
    const existing = meterRecords.find(m => m.id === id);
    const tunggakanLalu = existing ? existing.tunggakanLalu : cust.tunggakan;
    const totalTagihan = biayaAir + tunggakanLalu;
    const paid = existing?.terbayar || 0;
    const sisa = Math.max(0, totalTagihan - paid);
    const status = sisa <= 0 ? 'LUNAS' : 'BELUM LUNAS';

    setMeterRecords(prev => {
      const exists = prev.some(m => m.id === id);
      const updatedRecord: MeterRecord = {
        id: cust.id, nama: cust.nama, meterLalu, meterKini, pemakaian, tarif, biayaAir, tunggakanLalu, totalTagihan, status,
        terbayar: paid, sisaTagihan: sisa, tanggalInput: formatTanggal(new Date()), fotoMeter: fotoMeter !== undefined ? fotoMeter : existing?.fotoMeter, isRecorded: true
      };
      return exists ? prev.map(m => m.id === id ? updatedRecord : m) : [...prev, updatedRecord];
    });

    setCustomers(prev => prev.map(c => c.id === id ? { ...c, tunggakan: sisa, status } : c));

    sendOrQueueAction(syncConfig.webAppUrl, currentUser?.token, {
      action: 'saveMeter',
      id,
      meterKini,
      periode: settings.periodeAktif,
      petugas: currentUser?.namaLengkap || 'Petugas Web',
      fotoMeter
    });

    showCenterPopup(
      'Meter Berhasil Dicatat',
      `${cust.nama} • ${formatNumber(pemakaian)} m³ (${formatRupiah(totalTagihan)})`
    );
  };

  const handleSaveMeter = (id: string, meterKini: number, fotoMeter?: string) => {
    const cust = customers.find(c => c.id === id);
    if (!cust) return;
    const meterLalu = cust.meterAwal;
    const pemakaian = Math.max(0, meterKini - meterLalu);
    const existing = meterRecords.find(m => m.id === id);
    const tunggakanLalu = existing ? existing.tunggakanLalu : cust.tunggakan;
    const totalTagihan = pemakaian * settings.tarifDefault + tunggakanLalu;

    requestConfirm(
      'Konfirmasi Catat Meter',
      `Simpan angka meter untuk ${cust.nama} (${cust.id})?\n\n• Meter Lalu: ${formatNumber(meterLalu)} m³\n• Meter Kini: ${formatNumber(meterKini)} m³\n• Pemakaian: ${formatNumber(pemakaian)} m³\n• Total Tagihan: ${formatRupiah(totalTagihan)}`,
      () => executeSaveMeter(id, meterKini, fotoMeter),
      'Ya, Simpan Meter',
      false
    );
  };
  const executeProcessPayment = (tx: PaymentTransaction) => {
    const targetMeter = meterRecords.find(m => m.id === tx.idPelanggan);
    const targetCustomer = customers.find(c => c.id === tx.idPelanggan);
    const bayar = Math.max(0, Number(tx.jumlahBayar) || 0);
    const totalTagihanMeter = targetMeter ? Math.max(Number(targetMeter.totalTagihan) || 0, (Number(targetMeter.biayaAir) || 0) + (Number(targetMeter.tunggakanLalu) || 0)) : Math.max(Number(tx.totalTagihan) || 0, Number(targetCustomer?.tunggakan) || 0);
    const prevTerbayar = Number(targetMeter?.terbayar) || 0;
    const newTerbayar = prevTerbayar + bayar;
    const computedSisa = Math.max(0, totalTagihanMeter - newTerbayar);
    const computedStatus: 'LUNAS' | 'BELUM LUNAS' = computedSisa <= 0 ? 'LUNAS' : 'BELUM LUNAS';
    const normalizedTx: PaymentTransaction = { ...tx, tanggal: formatTanggal(tx.tanggal) || tx.tanggal, jumlahBayar: bayar, sisaTunggakan: computedSisa, statusPembayaran: computedSisa <= 0 ? 'LUNAS' : 'CICILAN' };

    setTransactions(prev => [normalizedTx, ...prev]);
    setCustomers(prev => prev.map(c => c.id === tx.idPelanggan ? { ...c, tunggakan: computedSisa, status: computedStatus } : c));
    setMeterRecords(prev => prev.map(m => {
      if (m.id === tx.idPelanggan) {
        const mTotalTagihan = Math.max(Number(m.totalTagihan) || 0, (Number(m.biayaAir) || 0) + (Number(m.tunggakanLalu) || 0));
        const mTerbayar = (Number(m.terbayar) || 0) + bayar;
        const mSisa = Math.max(0, mTotalTagihan - mTerbayar);
        return { ...m, totalTagihan: mTotalTagihan, terbayar: mTerbayar, sisaTagihan: mSisa, status: mSisa > 0 ? 'BELUM LUNAS' : (m.isRecorded ? 'LUNAS' : 'BELUM INPUT') };
      }
      return m;
    }));

    sendOrQueueAction(syncConfig.webAppUrl, currentUser?.token, {
      action: 'processPayment',
      noTransaksi: normalizedTx.noTransaksi,
      idPelanggan: normalizedTx.idPelanggan,
      jumlahBayar: (tx as any).uangDiterima || normalizedTx.jumlahBayar,
      metode: normalizedTx.metode,
      kasir: normalizedTx.kasir || currentUser?.namaLengkap || 'Kasir Web',
      keterangan: normalizedTx.keterangan
    });

    showCenterPopup(
      'Pembayaran Berhasil',
      `${normalizedTx.namaPelanggan} • ${formatRupiah(bayar)} (${normalizedTx.statusPembayaran})`
    );
  };

  const handleProcessPayment = (tx: PaymentTransaction) => {
    const bayar = Math.max(0, Number(tx.jumlahBayar) || 0);
    requestConfirm(
      'Konfirmasi Proses Pembayaran',
      `Proses pembayaran untuk ${tx.namaPelanggan} (${tx.idPelanggan})?\n\n• Total Tagihan: ${formatRupiah(tx.totalTagihan)}\n• Jumlah Bayar: ${formatRupiah(bayar)}\n• Metode: ${tx.metode}\n• Sisa Tagihan: ${formatRupiah(Math.max(0, tx.sisaTunggakan))}`,
      () => executeProcessPayment(tx),
      'Ya, Proses Pembayaran',
      false
    );
  };

  const executeReviseMeter = (id: string, newMeterKini: number, newMeterLalu: number, reason: string, fotoMeter?: string, petugas?: string) => {
    const cust = customers.find(c => c.id === id);
    if (!cust) return;
    const dateStr = formatTanggal(new Date());

    setMeterRecords(prev => prev.map(m => {
      if (m.id === id) {
        const oldMeterKini = m.meterKini, oldMeterLalu = m.meterLalu, oldPemakaian = m.pemakaian;
        const newPemakaian = Math.max(0, newMeterKini - newMeterLalu);
        const newBiayaAir = newPemakaian * settings.tarifDefault;
        const tunggakanLalu = m.tunggakanLalu || 0;
        const newTotalTagihan = newBiayaAir + tunggakanLalu;
        const terbayar = m.terbayar || 0;
        const newSisaTagihan = Math.max(0, newTotalTagihan - terbayar);
        const newStatus = newSisaTagihan <= 0 ? 'LUNAS' : 'BELUM LUNAS';
        const logEntry: MeterRevisionLog = { id: `REV-M-${Date.now()}`, timestamp: dateStr, meterKiniSebelum: oldMeterKini, meterKiniSesudah: newMeterKini, meterLaluSebelum: oldMeterLalu, meterLaluSesudah: newMeterLalu, pemakaianSebelum: oldPemakaian, pemakaianSesudah: newPemakaian, alasan: reason, petugas: petugas || 'Admin Air', tipe: 'REVISI_ANGKA' };
        const isRemovingPhoto = fotoMeter === '';
        const nextFotoMeter = isRemovingPhoto
          ? undefined
          : fotoMeter !== undefined
            ? (fotoMeter.startsWith('data:image/') ? fotoMeter : undefined)
            : m.fotoMeter;
        const nextFotoUrl = isRemovingPhoto
          ? undefined
          : fotoMeter !== undefined
            ? (fotoMeter.startsWith('data:image/') ? undefined : fotoMeter)
            : m.fotoUrl;
        return { ...m, meterLalu: newMeterLalu, meterKini: newMeterKini, pemakaian: newPemakaian, biayaAir: newBiayaAir, totalTagihan: newTotalTagihan, sisaTagihan: newSisaTagihan, status: newStatus, fotoMeter: nextFotoMeter, fotoUrl: nextFotoUrl, isRecorded: true, isRevised: true, revisionCount: (m.revisionCount || 0) + 1, lastRevisedAt: dateStr, lastRevisionReason: reason, revisionHistory: [logEntry, ...(m.revisionHistory || [])] };
      }
      return m;
    }));

    setCustomers(prev => prev.map(c => {
      if (c.id === id) {
        const newPemakaian = Math.max(0, newMeterKini - newMeterLalu);
        const newBiayaAir = newPemakaian * settings.tarifDefault;
        const m = meterRecords.find(rec => rec.id === id);
        const tunggakanLalu = m ? m.tunggakanLalu : c.tunggakan;
        const total = newBiayaAir + tunggakanLalu;
        const terbayar = m?.terbayar || 0;
        const sisa = Math.max(0, total - terbayar);
        return { ...c, meterAwal: newMeterLalu, tunggakan: sisa, status: sisa <= 0 ? 'LUNAS' : 'BELUM LUNAS' };
      }
      return c;
    }));

    const requestId = typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    sendOrQueueAction(syncConfig.webAppUrl, currentUser?.token, { action: 'reviseMeter', actionId: requestId, id, meterKiniBaru: newMeterKini, meterKini: newMeterKini, meterLalu: newMeterLalu, alasan: reason, reason, petugas: petugas || currentUser?.namaLengkap || 'Admin Web', fotoMeter });

    showCenterPopup(
      'Revisi Meter Berhasil',
      `${cust.nama} • Meter Kini menjadi ${formatNumber(newMeterKini)} m³`
    );
  };

  const handleReviseMeter = (id: string, newMeterKini: number, newMeterLalu: number, reason: string, fotoMeter?: string, petugas?: string) => {
    if (!requireAdminAction('revisi catatan meter')) return;
    const cust = customers.find(c => c.id === id);
    if (!cust) return;
    const existing = meterRecords.find(m => m.id === id);
    const oldMeterKini = existing ? existing.meterKini : cust.meterAwal;
    const newPemakaian = Math.max(0, newMeterKini - newMeterLalu);
    const newTotalTagihan = newPemakaian * settings.tarifDefault + (existing ? existing.tunggakanLalu : cust.tunggakan);

    requestConfirm(
      'Konfirmasi Revisi Meter',
      `Simpan koreksi meter untuk ${cust.nama} (${cust.id})?\n\n• Meter Kini: ${formatNumber(oldMeterKini)} ➔ ${formatNumber(newMeterKini)} m³\n• Pemakaian Baru: ${formatNumber(newPemakaian)} m³\n• Total Tagihan Baru: ${formatRupiah(newTotalTagihan)}\n• Alasan: ${reason}`,
      () => executeReviseMeter(id, newMeterKini, newMeterLalu, reason, fotoMeter, petugas),
      'Ya, Simpan Revisi',
      false
    );
  };

  const executeResetMeter = (id: string, reason: string) => {
    const cust = customers.find(c => c.id === id);
    if (!cust) return;
    const dateStr = formatTanggal(new Date());

    setMeterRecords(prev => prev.map(m => {
      if (m.id === id) {
        const logEntry: MeterRevisionLog = { id: `REV-RESET-${Date.now()}`, timestamp: dateStr, meterKiniSebelum: m.meterKini, meterKiniSesudah: m.meterLalu, pemakaianSebelum: m.pemakaian, pemakaianSesudah: 0, alasan: `Reset/Batal: ${reason}`, petugas: 'Admin Air', tipe: 'BATAL_CATAT' };
        const totalTagihan = m.tunggakanLalu, terbayar = m.terbayar || 0, sisaTagihan = Math.max(0, totalTagihan - terbayar);
        return { ...m, meterKini: m.meterLalu, pemakaian: 0, biayaAir: 0, totalTagihan, sisaTagihan, status: sisaTagihan > 0 ? 'BELUM LUNAS' : 'BELUM INPUT', fotoMeter: undefined, fotoUrl: undefined, isRecorded: false, isRevised: true, revisionCount: (m.revisionCount || 0) + 1, lastRevisedAt: dateStr, lastRevisionReason: `Batal Catat: ${reason}`, revisionHistory: [logEntry, ...(m.revisionHistory || [])] };
      }
      return m;
    }));

    setCustomers(prev => prev.map(c => {
      if (c.id === id) {
        const m = meterRecords.find(rec => rec.id === id);
        const tunggakanLalu = m ? m.tunggakanLalu : c.tunggakan;
        const terbayar = m?.terbayar || 0;
        const sisa = Math.max(0, tunggakanLalu - terbayar);
        return { ...c, tunggakan: sisa, status: sisa <= 0 ? 'LUNAS' : 'BELUM LUNAS' };
      }
      return c;
    }));

    sendOrQueueAction(syncConfig.webAppUrl, currentUser?.token, { action: 'resetMeter', id, alasan: reason, reason });
    showCenterPopup('Catatan Meter Direset', `${cust.nama} dikembalikan ke Belum Input`);
  };

  const handleResetMeter = (id: string, reason: string) => {
    if (!requireAdminAction('pembatalan catatan meter')) return;
    const cust = customers.find(c => c.id === id);
    if (!cust) return;

    requestConfirm(
      'Konfirmasi Reset Catatan Meter',
      `Batalkan catatan meter ${cust.nama} (${cust.id})?\nStatus akan dikembalikan ke Belum Input.`,
      () => executeResetMeter(id, reason),
      'Ya, Reset Catatan',
      true
    );
  };

  const executeRevisePayment = (noTransaksi: string, newJumlahBayar: number, newMetode: string, newKasir: string, newKeterangan: string, reason: string) => {
    const tx = transactions.find(t => t.noTransaksi === noTransaksi);
    const cleanNewBayar = Number(newJumlahBayar);
    if (!tx || tx.isCancelled || !Number.isFinite(cleanNewBayar) || cleanNewBayar <= 0) return;

    const oldBayar = Number(tx.jumlahBayar) || 0;
    const invoiceTotalAtTx = Number(tx.totalTagihan) > 0
      ? Number(tx.totalTagihan)
      : oldBayar + Math.max(0, Number(tx.sisaTunggakan) || 0);
    if (invoiceTotalAtTx > 0 && cleanNewBayar > invoiceTotalAtTx) {
      showToast(`Nominal revisi tidak boleh melebihi total tagihan (${formatRupiah(invoiceTotalAtTx)}).`, 'error', 'Nominal Melebihi Tagihan');
      return;
    }

    const diff = cleanNewBayar - oldBayar;
    const dateStr = formatTanggal(new Date());
    const logEntry: PaymentRevisionLog = { id: `REV-TX-${Date.now()}`, timestamp: dateStr, jumlahBayarSebelum: oldBayar, jumlahBayarSesudah: cleanNewBayar, metodeSebelum: tx.metode, metodeSesudah: newMetode, alasan: reason, petugas: newKasir, tipe: 'REVISI_NOMINAL' };
    const newSisaTunggakan = Math.max(0, invoiceTotalAtTx - cleanNewBayar);
    const newStatus = newSisaTunggakan <= 0 ? 'LUNAS' : 'CICILAN';
    const targetId = String(tx.idPelanggan || '').trim().toUpperCase();
    const targetCustomer = customers.find(c => String(c.id || '').trim().toUpperCase() === targetId);
    const nextTunggakan = Math.max(0, Math.max(0, Number(targetCustomer?.tunggakan) || 0) - diff);

    setTransactions(prev => prev.map(t => {
      if (t.noTransaksi === noTransaksi) return { ...t, jumlahBayar: cleanNewBayar, sisaTunggakan: newSisaTunggakan, statusPembayaran: newStatus, metode: newMetode, kasir: newKasir, keterangan: newKeterangan, isRevised: true, revisionCount: (t.revisionCount || 0) + 1, lastRevisedAt: dateStr, lastRevisionReason: reason, revisionHistory: [logEntry, ...(t.revisionHistory || [])] };
      return t;
    }));
    setCustomers(prev => prev.map(c => {
      if (String(c.id || '').trim().toUpperCase() === targetId) {
        const updatedTunggakan = Math.max(0, Math.max(0, Number(c.tunggakan) || 0) - diff);
        return { ...c, tunggakan: updatedTunggakan, status: updatedTunggakan > 0 ? 'BELUM LUNAS' : 'LUNAS' };
      }
      return c;
    }));
    setMeterRecords(prev => prev.map(m => {
      if (String(m.id || '').trim().toUpperCase() === targetId) {
        const totalTagihan = Math.max(
          Number(m.totalTagihan) || 0,
          (Number(m.biayaAir) || 0) + (Number(m.tunggakanLalu) || 0)
        );
        const newSisa = targetCustomer
          ? nextTunggakan
          : Math.max(0, totalTagihan - Math.max(0, (Number(m.terbayar) || 0) + diff));
        const newTerbayar = Math.max(0, totalTagihan - newSisa);
        const newMeterStatus: MeterRecord['status'] = newSisa > 0
          ? 'BELUM LUNAS'
          : (m.isRecorded ? 'LUNAS' : 'BELUM INPUT');
        return { ...m, totalTagihan, terbayar: newTerbayar, sisaTagihan: newSisa, status: newMeterStatus };
      }
      return m;
    }));
    sendOrQueueAction(syncConfig.webAppUrl, currentUser?.token, {
      action: 'revisePayment',
      noTransaksi,
      jumlahBayarBaru: cleanNewBayar,
      metode: newMetode,
      kasir: newKasir,
      keterangan: newKeterangan,
      alasan: reason
    });

    showCenterPopup(
      'Revisi Pembayaran Berhasil',
      `${tx.namaPelanggan}: ${formatRupiah(oldBayar)} ➔ ${formatRupiah(cleanNewBayar)}`
    );
  };

  const handleRevisePayment = (noTransaksi: string, newJumlahBayar: number, newMetode: string, newKasir: string, newKeterangan: string, reason: string) => {
    if (!requireAdminAction('revisi transaksi pembayaran')) return;
    const tx = transactions.find(t => t.noTransaksi === noTransaksi);
    if (!tx || tx.isCancelled) return;
    const cleanNewBayar = Number(newJumlahBayar);
    if (!Number.isFinite(cleanNewBayar) || cleanNewBayar <= 0) {
      showToast('Nominal revisi harus lebih besar dari Rp 0.', 'error', 'Nominal Tidak Valid');
      return;
    }
    const invoiceTotalAtTx = Number(tx.totalTagihan) > 0
      ? Number(tx.totalTagihan)
      : (Number(tx.jumlahBayar) || 0) + Math.max(0, Number(tx.sisaTunggakan) || 0);
    if (invoiceTotalAtTx > 0 && cleanNewBayar > invoiceTotalAtTx) {
      showToast(`Nominal revisi tidak boleh melebihi total tagihan (${formatRupiah(invoiceTotalAtTx)}).`, 'error', 'Nominal Melebihi Tagihan');
      return;
    }

    requestConfirm(
      'Konfirmasi Revisi Pembayaran',
      `Simpan koreksi transaksi ${noTransaksi} untuk ${tx.namaPelanggan}?\n\n• Nominal Bayar: ${formatRupiah(tx.jumlahBayar)} ➔ ${formatRupiah(cleanNewBayar)}\n• Metode: ${newMetode}\n• Alasan: ${reason}`,
      () => executeRevisePayment(noTransaksi, cleanNewBayar, newMetode, newKasir, newKeterangan, reason),
      'Ya, Simpan Revisi',
      false
    );
  };

  const executeCancelPayment = (noTransaksi: string, reason: string) => {
    const tx = transactions.find(t => t.noTransaksi === noTransaksi);
    if (!tx || tx.isCancelled) return;
    const bayarToRevert = tx.jumlahBayar, dateStr = formatTanggal(new Date());
    const logEntry: PaymentRevisionLog = { id: `REV-VOID-${Date.now()}`, timestamp: dateStr, jumlahBayarSebelum: bayarToRevert, jumlahBayarSesudah: 0, metodeSebelum: tx.metode, metodeSesudah: tx.metode, alasan: `Dibatalkan: ${reason}`, petugas: tx.kasir, tipe: 'BATAL_TRANSAKSI' };

    setTransactions(prev => prev.map(t => {
      if (t.noTransaksi === noTransaksi) return { ...t, statusPembayaran: 'DIBATALKAN', isCancelled: true, cancelledAt: dateStr, cancelReason: reason, revisionHistory: [logEntry, ...(t.revisionHistory || [])] };
      return t;
    }));
    setCustomers(prev => prev.map(c => {
      if (c.id === tx.idPelanggan) {
        const restoredTunggakan = c.tunggakan + bayarToRevert;
        return { ...c, tunggakan: restoredTunggakan, status: restoredTunggakan <= 0 ? 'LUNAS' : 'BELUM LUNAS' };
      }
      return c;
    }));
    setMeterRecords(prev => prev.map(m => {
      if (m.id === tx.idPelanggan) {
        const restoredTerbayar = Math.max(0, (m.terbayar || 0) - bayarToRevert);
        const restoredSisa = Math.max(0, m.totalTagihan - restoredTerbayar);
        return { ...m, terbayar: restoredTerbayar, sisaTagihan: restoredSisa, status: restoredSisa > 0 ? 'BELUM LUNAS' : (m.isRecorded ? 'LUNAS' : 'BELUM INPUT') };
      }
      return m;
    }));

    sendOrQueueAction(syncConfig.webAppUrl, currentUser?.token, { action: 'cancelPayment', noTransaksi, alasan: reason, reason });
    showCenterPopup(
      'Transaksi Dibatalkan',
      `${tx.namaPelanggan} • ${formatRupiah(bayarToRevert)} dikembalikan ke tagihan`
    );
  };

  const handleCancelPayment = (noTransaksi: string, reason: string) => {
    if (!requireAdminAction('pembatalan transaksi pembayaran')) return;
    const tx = transactions.find(t => t.noTransaksi === noTransaksi);
    if (!tx || tx.isCancelled) return;

    requestConfirm(
      'Konfirmasi Batalkan Transaksi',
      `Batalkan transaksi ${noTransaksi} milik ${tx.namaPelanggan} sebesar ${formatRupiah(tx.jumlahBayar)}?\nTagihan pelanggan akan dikembalikan ke status belum bayar.`,
      () => executeCancelPayment(noTransaksi, reason),
      'Ya, Batalkan Transaksi',
      true
    );
  };

  const handleReconcileCash = (targetAmount: number, specificTxId?: string) => {
    if (!requireAdminAction('rekonsiliasi kas')) return;
    if (specificTxId) { handleCancelPayment(specificTxId, `Rekonsiliasi kas fisik: penyesuaian agar kas menjadi ${formatRupiah(targetAmount)}`); return; }
    if (!Number.isFinite(Number(targetAmount)) || Number(targetAmount) < 0) {
      showToast('Jumlah kas fisik harus berupa angka nol atau lebih.', 'error', 'Nominal Tidak Valid');
      return;
    }
    const periodTxs = filterTransactionsByPeriod(transactions, settings.periodeAktif)
      .filter(t => !t.isCancelled && !['REVISI METER', 'REVISI PEMBAYARAN'].includes(String(t.metode || '').toUpperCase()));
    const activeTotal = periodTxs.reduce((acc, t) => acc + (t.jumlahBayar || 0), 0);
    const adjustment = Number(targetAmount) - activeTotal;
    if (!Number.isFinite(adjustment) || adjustment === 0) return;

    const now = new Date();
    const requestId = typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
    const noTransaksi = `REKONSILIASI-${now.getTime()}-${requestId}`;
    const adjustmentTx: PaymentTransaction = {
      noTransaksi,
      tanggal: formatTanggal(now),
      idPelanggan: 'SYS',
      namaPelanggan: 'Sistem Rekonsiliasi Kas',
      totalTagihan: 0,
      jumlahBayar: adjustment,
      sisaTunggakan: 0,
      statusPembayaran: 'LUNAS',
      keterangan: `Penyesuaian kas menuju ${formatRupiah(targetAmount)}`,
      metode: 'PENYESUAIAN',
      kasir: currentUser?.namaLengkap || 'Admin'
    };
    setTransactions(prev => [adjustmentTx, ...prev]);
    sendOrQueueAction(syncConfig.webAppUrl, currentUser?.token, {
      action: 'reconcileCash',
      noTransaksi,
      targetKas: targetAmount,
      keterangan: adjustmentTx.keterangan,
      petugas: adjustmentTx.kasir,
      clientTs: now.toISOString()
    });
    showCenterPopup('Rekonsiliasi Kas Tersimpan', `Kas disesuaikan menuju ${formatRupiah(targetAmount)}`);
  };

  const handleArchiveCurrentPeriod = () => {
    const snapshot = createSnapshotFromState(settings, customers, meterRecords, transactions, 'manual');
    setPeriodReports(prev => [snapshot, ...prev.filter(r => r.id !== snapshot.id && r.periode !== snapshot.periode)]);
    showToast(`Snapshot laporan periode "${snapshot.periode}" diarsipkan.`, 'success', 'Arsip Tersimpan');
  };

  const handleConfirmRollover = (newPeriodName: string) => {
    if (!requireAdminAction('pergantian periode bulanan')) return;
    const monthNames = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
    const currentPeriod = formatPeriode(settings.periodeAktif) || settings.periodeAktif;
    const currentParts = currentPeriod.split(/\s+/);
    const monthIndex = monthNames.findIndex(name => name.toLowerCase() === currentParts[0]?.toLowerCase());
    if (monthIndex < 0 || !/^\d{4}$/.test(currentParts[1] || '')) {
      showToast('Format periode aktif tidak valid. Periksa SETTING!B3.', 'error', 'Gagal Tutup Periode');
      return;
    }
    const nextMonthIndex = (monthIndex + 1) % 12;
    const nextYear = Number(currentParts[1]) + (nextMonthIndex === 0 ? 1 : 0);
    const expectedPeriod = `${monthNames[nextMonthIndex]} ${nextYear}`;
    const cleanNewPeriod = formatPeriode(newPeriodName) || newPeriodName.trim();
    if (cleanNewPeriod.toLowerCase() !== expectedPeriod.toLowerCase()) {
      showToast(`Periode baru harus "${expectedPeriod}".`, 'error', 'Periode Tidak Valid');
      return;
    }
    const closingSnapshot = createSnapshotFromState(settings, customers, meterRecords, transactions, 'rollover');
    setPeriodReports(prev => [closingSnapshot, ...prev.filter(r => r.id !== closingSnapshot.id && r.periode !== closingSnapshot.periode)]);

    setCustomers(prev => prev.map(c => {
      const mRec = meterRecords.find(m => m.id === c.id);
      const newMeterAwal = mRec && mRec.meterKini > 0 ? mRec.meterKini : c.meterAwal;
      const unpaidBalance = mRec ? Math.max(0, mRec.totalTagihan - (mRec.terbayar || 0)) : c.tunggakan;
      return { ...c, meterAwal: newMeterAwal, tunggakan: unpaidBalance, status: unpaidBalance <= 0 ? 'LUNAS' : 'BELUM LUNAS' };
    }));

    setMeterRecords(prev => prev.map(m => {
      const newAwal = m.meterKini > 0 ? m.meterKini : m.meterLalu;
            const unpaidBalance = Math.max(0, m.totalTagihan - (m.terbayar || 0));
      return { ...m, meterLalu: newAwal, meterKini: newAwal, pemakaian: 0, biayaAir: 0, tunggakanLalu: unpaidBalance, totalTagihan: unpaidBalance, status: unpaidBalance > 0 ? 'BELUM LUNAS' : 'BELUM INPUT', terbayar: 0, sisaTagihan: unpaidBalance, isRecorded: false, fotoMeter: undefined, fotoUrl: undefined, isRevised: false, revisionCount: 0 };
    }));

    setSettings(prev => ({ ...prev, periodeAktif: cleanNewPeriod }));
    sendOrQueueAction(syncConfig.webAppUrl, currentUser?.token, {
      action: 'rolloverPeriod',
      periodeSebelum: settings.periodeAktif,
      periodeBaru: cleanNewPeriod
    });
    setIsRolloverModalOpen(false);
    showToast(`Periode beralih ke "${cleanNewPeriod}".`, 'success', 'Pergantian Berhasil');
  };

  const handleSelectCustomerForPayment = (customerId: string) => { setTargetCustomerId(customerId); setActiveTab('pembayaran'); };
  const handleOpenMeterModal = (customerId?: string) => { if (customerId) setTargetCustomerId(customerId); setActiveTab('input_meter'); };
  const handlePrintReceipt = (tx: PaymentTransaction) => { setActiveReceiptTx(tx); setIsReceiptModalOpen(true); };
  const handleDownloadSheet = async () => {
    const { downloadGoogleSheetsTemplate } = await import('./utils/sheetGenerator');
    downloadGoogleSheetsTemplate(settings, customers, meterRecords, transactions);
  };

  const buildLatestCheckpoint = (): CheckpointSnapshot => ({
    savedAt: new Date().toISOString(),
    settings: { ...settings, periodeAktif: formatPeriode(settings.periodeAktif) || settings.periodeAktif },
    customers: customers.map(c => ({ ...c })), meterRecords: meterRecords.map(m => ({ ...m })), transactions: transactions.map(t => ({ ...t })),
    periodReports: periodReports.map(p => ({ ...p, periode: formatPeriode(p.periode) || p.periode })), syncConfig: { ...syncConfig }
  });

  const handleExportJson = () => {
    const latestSnapshot = buildLatestCheckpoint();
    setCheckpoint(latestSnapshot);
    const backupData = { settings: latestSnapshot.settings, customers: latestSnapshot.customers, meterRecords: latestSnapshot.meterRecords, transactions: latestSnapshot.transactions, periodReports: latestSnapshot.periodReports, syncConfig: latestSnapshot.syncConfig, exportedAt: latestSnapshot.savedAt };
    const blob = new Blob([JSON.stringify(backupData, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const periodSlug = (latestSnapshot.settings.periodeAktif || 'Backup').replace(/\s+/g, '_');
    a.download = `Backup_AIR_System_${periodSlug}_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('File JSON cadangan berhasil diunduh.', 'success', 'Export Sukses');
  };

  const handleImportJson = (rawInput: string) => {
    if (!requireAdminAction('impor data JSON')) return;
    try {
      const cleaned = rawInput.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
      const data = JSON.parse(cleaned);
      if (data && Array.isArray(data.customers) && data.settings && typeof data.settings === 'object') {
        const normalizedSettings: SystemSettings = { ...INITIAL_SETTINGS, ...data.settings, periodeAktif: formatPeriode(data.settings.periodeAktif) || INITIAL_SETTINGS.periodeAktif };
        setSettings(normalizedSettings); setCustomers(data.customers);
        localStorage.setItem(STORAGE_KEY_SETTINGS, JSON.stringify(normalizedSettings)); localStorage.setItem(STORAGE_KEY_CUSTOMERS, JSON.stringify(data.customers));
        if (Array.isArray(data.meterRecords)) { setMeterRecords(data.meterRecords); localStorage.setItem(STORAGE_KEY_METERS, JSON.stringify(data.meterRecords)); }
        if (Array.isArray(data.transactions)) { const cleanTxs = data.transactions.map((t: PaymentTransaction) => ({ ...t, tanggal: formatTanggal(t.tanggal) || t.tanggal })); setTransactions(cleanTxs); localStorage.setItem(STORAGE_KEY_TRANSACTIONS, JSON.stringify(cleanTxs)); }
        if (Array.isArray(data.periodReports)) { const cleanReports = data.periodReports.map((r: ArchivedPeriodReport) => ({ ...r, periode: formatPeriode(r.periode) || r.periode, transactions: Array.isArray(r.transactions) ? r.transactions.map((t: PaymentTransaction) => ({ ...t, tanggal: formatTanggal(t.tanggal) || t.tanggal })) : [] })); setPeriodReports(cleanReports); localStorage.setItem(STORAGE_KEY_PERIOD_REPORTS, JSON.stringify(cleanReports)); }
        if (data.syncConfig && typeof data.syncConfig === 'object') { setSyncConfig(data.syncConfig); localStorage.setItem(STORAGE_KEY_SYNC, JSON.stringify(data.syncConfig)); }
        setTargetCustomerId('');
        showToast(`Data berhasil dipulihkan (${data.customers.length} pelanggan).`, 'success', 'Pemulihan Sukses');
      } else { showToast('Format JSON tidak sesuai standar.', 'error', 'Format Salah'); }
    } catch { showToast('Gagal membaca JSON cadangan.', 'error', 'Gagal'); }
  };

  const handleResetDefault = () => {
    if (!requireAdminAction('reset data sistem')) return;
    setSettings(INITIAL_SETTINGS); setCustomers(INITIAL_CUSTOMERS); setMeterRecords(INITIAL_METER_RECORDS); setTransactions(INITIAL_TRANSACTIONS); setPeriodReports(INITIAL_PERIOD_REPORTS);
    setCheckpoint(null);
    try { localStorage.removeItem(STORAGE_KEY_CHECKPOINT); } catch {}
    showToast('Data dikembalikan ke awal.', 'success', 'Reset Berhasil');
  };

  const unpaidCustomersCount = customers.filter(c => c.status === 'BELUM LUNAS').length;

  if (!currentUser) {
    return (
      <LoginView
        webAppUrl={syncConfig.webAppUrl}
        localUsers={users}
        onLoginSuccess={handleLoginSuccess}
        onSaveWebAppUrl={(url) =>
          setSyncConfig(prev => ({
            ...prev,
            webAppUrl: url.trim(),
            status: url.trim() ? 'connected' : 'disconnected'
          }))
        }
      />
    );
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col font-sans">
      <Header
        settings={settings}
        currentUser={currentUser}
        onLogout={handleLogout}
        isSyncing={isAutoSyncing}
        onManualSync={() => void pullLatestDataFromCloud({ force: true, silent: false })}
      />
      <div className="flex-1 flex w-full max-w-[1600px] mx-auto">
        <Navigation activeTab={activeTab} onSelectTab={setActiveTab} unpaidCount={unpaidCustomersCount} userRole={currentUser.role} onLogout={handleLogout} />
        <main className="flex-1 min-w-0 w-full p-4 md:p-6 lg:p-8 pb-24 md:pb-8">
          <Suspense fallback={<div className="p-6 text-slate-400 text-sm">Memuat halaman...</div>}>
            {activeTab === 'dashboard' && <DashboardView settings={settings} customers={customers} meterRecords={meterRecords} transactions={transactions} onNavigate={setActiveTab} onSelectCustomerForPayment={handleSelectCustomerForPayment} onOpenMeterModal={handleOpenMeterModal} onOpenReconciliation={() => isAdmin && setIsReconciliationModalOpen(true)} onShowToast={showToast} userRole={currentUser.role} />}
            {activeTab === 'pelanggan' && <DataPelangganView customers={customers} meterRecords={meterRecords} settings={settings} onAddCustomer={handleAddCustomer} onBulkAddCustomers={handleBulkAddCustomers} onUpdateCustomer={handleUpdateCustomer} onDeleteCustomer={handleDeleteCustomer} onSelectCustomerForPayment={handleSelectCustomerForPayment} onOpenMeterModal={handleOpenMeterModal} onRequestConfirm={requestConfirm} onShowToast={showToast} userRole={currentUser.role} />}
            {activeTab === 'input_meter' && <InputMeterView customers={customers} meterRecords={meterRecords} settings={settings} onSaveMeter={handleSaveMeter} onReviseMeter={handleReviseMeter} onResetMeter={handleResetMeter} onSelectCustomerForPayment={handleSelectCustomerForPayment} initialSelectedCustomerId={targetCustomerId} transactions={transactions} onRequestConfirm={requestConfirm} onShowToast={showToast} userRole={currentUser.role} currentUserName={currentUser.namaLengkap} />}
            {activeTab === 'pembayaran' && <PembayaranView customers={customers} meterRecords={meterRecords} transactions={transactions} settings={settings} onProcessPayment={handleProcessPayment} selectedCustomerId={targetCustomerId} onPrintReceipt={handlePrintReceipt} onNavigateToHistory={() => isAdmin && setActiveTab('riwayat')} onShowToast={showToast} userRole={currentUser.role} currentUserName={currentUser.namaLengkap} />}
            {activeTab === 'laporan' && <LaporanView settings={settings} customers={customers} meterRecords={meterRecords} transactions={transactions} archivedReports={periodReports} onArchiveCurrentPeriod={handleArchiveCurrentPeriod} onShowToast={showToast} userRole={currentUser.role} />}
            {isAdmin && activeTab === 'riwayat' && <RiwayatPembayaranView transactions={transactions} meterRecords={meterRecords} settings={settings} onPrintReceipt={handlePrintReceipt} onRevisePayment={handleRevisePayment} onCancelPayment={handleCancelPayment} onOpenReconciliation={() => setIsReconciliationModalOpen(true)} onShowToast={showToast} userRole={currentUser.role} />}
            {isAdmin && activeTab === 'setting' && <SettingView settings={settings} customers={customers} meterRecords={meterRecords} transactions={transactions} periodReports={periodReports} onUpdateSettings={handleUpdateSettings} onExportJson={handleExportJson} onImportJson={handleImportJson} onResetDefault={handleResetDefault} syncConfig={syncConfig} onUpdateSyncConfig={setSyncConfig} onOpenSyncModal={() => setIsSyncModalOpen(true)} onOpenRollover={() => setIsRolloverModalOpen(true)} onOpenGuide={() => setIsGuideModalOpen(true)} onDownloadSheet={handleDownloadSheet} onOpenAppsScriptHub={() => setActiveTab('apps_script')} onOpenHistory={() => setActiveTab('riwayat')} currentUser={currentUser} users={users} onAddUser={handleAddUser} onUpdateUser={handleUpdateUser} onDeleteUser={handleDeleteUser} onForceLogoutUser={handleForceLogoutUser} onRefreshUsers={handleRefreshUsers} onLogout={handleLogout} onRequestConfirm={requestConfirm} onShowToast={showToast} />}
            {isAdmin && activeTab === 'apps_script' && <AppsScriptHubView settings={settings} customers={customers} meterRecords={meterRecords} transactions={transactions} onDownloadTemplate={handleDownloadSheet} />}
          </Suspense>
        </main>
      </div>
      <Suspense fallback={null}>
        {isReceiptModalOpen && activeReceiptTx && <ReceiptModal transaction={activeReceiptTx} settings={settings} onClose={() => setIsReceiptModalOpen(false)} />}
        {isAdmin && isRolloverModalOpen && <PeriodeRolloverModal settings={settings} customers={customers} meterRecords={meterRecords} onConfirmRollover={handleConfirmRollover} onClose={() => setIsRolloverModalOpen(false)} />}
        <UserGuideModal isOpen={isGuideModalOpen} onClose={() => setIsGuideModalOpen(false)} />
        {isAdmin && <CashReconciliationModal isOpen={isReconciliationModalOpen} onClose={() => setIsReconciliationModalOpen(false)} transactions={transactions} customers={customers} settings={settings} onReconcileCash={handleReconcileCash} onCancelPayment={handleCancelPayment} onRevisePayment={handleRevisePayment} />}
        {isAdmin && <SyncModal isOpen={isSyncModalOpen} onClose={() => setIsSyncModalOpen(false)} syncConfig={syncConfig} onUpdateSyncConfig={setSyncConfig} customers={customers} meterRecords={meterRecords} transactions={transactions} settings={settings} onApplySyncedData={handleApplySyncedData} onDownloadSheet={handleDownloadSheet} authToken={currentUser.token} userRole={currentUser.role} />}
      </Suspense>
      {centerPopup.isOpen && (
        <div
          onClick={() => setCenterPopup(prev => ({ ...prev, isOpen: false }))}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/45 backdrop-blur-[2px] cursor-pointer"
          role="status"
          aria-live="polite"
        >
          <div className="w-full max-w-xs bg-slate-900 border border-emerald-500/50 rounded-2xl p-4 shadow-2xl text-center space-y-2">
            <div className="w-10 h-10 rounded-full bg-emerald-500/20 border border-emerald-500/40 text-emerald-400 flex items-center justify-center mx-auto">
              <CheckCircle2 className="w-6 h-6" />
            </div>
            <h3 className="text-sm font-bold text-white">{centerPopup.title}</h3>
            {centerPopup.message && (
              <p className="text-xs text-slate-300 leading-relaxed">{centerPopup.message}</p>
            )}
          </div>
        </div>
      )}
      <ConfirmModal isOpen={confirmConfig.isOpen} title={confirmConfig.title} message={confirmConfig.message} confirmText={confirmConfig.confirmText} cancelText={confirmConfig.cancelText} isDanger={confirmConfig.isDanger} onConfirm={confirmConfig.onConfirm} onCancel={() => setConfirmConfig(prev => ({ ...prev, isOpen: false }))} />
      <ToastNotification toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
