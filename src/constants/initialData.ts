import { ArchivedPeriodReport, Customer, MeterRecord, PaymentTransaction, SystemSettings } from '../types';

export const INITIAL_SETTINGS: SystemSettings = {
  tarifDefault: 19000,
  namaUsaha: 'Distribusi Air',
  periodeAktif: 'Desember 2026',
  alamatUsaha: 'Wilayah Operasional Distribusi Air',
  kontakHp: '081234567890',
  catatanStruk: 'Terima kasih.',
  namaBankRek: 'Kasir Tunai / Rekening Operasional'
};

// Data Awal Pelanggan (kosong - diisi langsung dari aplikasi web)
export const INITIAL_CUSTOMERS: Customer[] = [];

// Data Input Meter Awal (kosong)
export const INITIAL_METER_RECORDS: MeterRecord[] = [];

// Riwayat Transaksi Kas Awal (kosong)
export const INITIAL_TRANSACTIONS: PaymentTransaction[] = [];

// Arsip Laporan Periode Awal (kosong)
export const INITIAL_PERIOD_REPORTS: ArchivedPeriodReport[] = [];
