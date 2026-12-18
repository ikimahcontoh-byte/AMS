/**
 * ====================================================================
 * 💧 AIR Management System - File: Setup.gs
 * Konfigurasi Awal: Distribusi Air (Desember 2026)
 * Tarif Aktif: Rp 19.000 / m³
 * ====================================================================
 * Fungsi otomatis untuk membuat dan memformat ke-8 Sheet sesuai data resmi
 * termasuk Sheet USERS untuk otentikasi login & hak akses (admin / petugas).
 *
 * Cara Menjalankan:
 * 1. Buka Google Spreadsheet baru (ketik: sheets.new di browser).
 * 2. Klik menu 'Ekstensi' > 'Apps Script'.
 * 3. Hapus kode default bawaan Google, buat file 'Setup.gs' dan tempel kode ini.
 * 4. Pilih fungsi 'setupSemuaSheet' di dropdown atas, lalu klik 'Jalankan'.
 * 5. Berikan izin otorisasi spreadsheet saat pertama kali diminta.
 * ====================================================================
 */

function setupSemuaSheet() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  
  // 1. Sheet SETTING
  setupSheetSetting(ss);
  
  // 2. Sheet DATA PELANGGAN
  setupSheetDataPelanggan(ss);
  
  // 3. Sheet INPUT METER
  setupSheetInputMeter(ss);
  
  // 4. Sheet PEMBAYARAN
  setupSheetPembayaran(ss);
  
  // 5. Sheet RIWAYAT PEMBAYARAN
  setupSheetRiwayatPembayaran(ss);
  
  // 6. Sheet LAPORAN
  setupSheetLaporan(ss);
  
  // 7. Sheet DASHBOARD
  setupSheetDashboard(ss);
  
  // 8. Sheet USERS (Login & Hak Akses)
  setupSheetUsers(ss);
  
  SpreadsheetApp.getUi().alert(
    "✅ Sukses Setup Sistem!",
    "Semua 8 sheet sistem AIR Management System (termasuk sheet USERS untuk Login & Hak Akses) telah berhasil dibuat!",
    SpreadsheetApp.getUi().ButtonSet.OK
  );
}

// -------------------------------------------------------------
// 1. SETUP SHEET: SETTING (SETTING!A1:B7)
// -------------------------------------------------------------
function setupSheetSetting(ss) {
  var sheet = getOrCreateSheet(ss, "SETTING");
  sheet.clear();
  
  var settingData = [
    ["Tarif Default", 19000],
    ["Nama Usaha", "Distribusi Air"],
    ["Periode Aktif", "Desember 2026"],
    ["Alamat Usaha", "Wilayah Operasional Distribusi Air"],
    ["Kontak / No WA", "081234567890"],
    ["Catatan Struk", "Terima kasih."],
    ["Rekening Kasir", "Kasir Tunai / Rekening Operasional"]
  ];
  
  sheet.getRange("B3").setNumberFormat("@");
  sheet.getRange(1, 1, settingData.length, 2).setValues(settingData);
  
  // Format visual
  sheet.getRange("A1:A7").setFontWeight("bold").setBackground("#0f172a").setFontColor("#38bdf8");
  sheet.getRange("B1").setNumberFormat("Rp #,##0");
  sheet.getRange("B3").setNumberFormat("@");
  sheet.getRange("B1:B7").setBackground("#f8fafc");
  
  sheet.setColumnWidth(1, 180);
  sheet.setColumnWidth(2, 340);
}

// -------------------------------------------------------------
// 2. SETUP SHEET: DATA PELANGGAN
// Kolom: A=ID, B=Nama Pelanggan, C=Meter Awal, D=Tunggakan, E=Status
// -------------------------------------------------------------
function setupSheetDataPelanggan(ss) {
  var sheet = getOrCreateSheet(ss, "DATA PELANGGAN");
  sheet.clear();
  
  var headers = [["ID", "Nama Pelanggan", "Meter Awal", "Tunggakan", "Status"]];
  sheet.getRange("A1:E1").setValues(headers)
    .setFontWeight("bold")
    .setBackground("#0284c7")
    .setFontColor("#ffffff")
    .setHorizontalAlignment("center");
  
  // Data Awal Pelanggan (kosong - diisi dari aplikasi web)
  var customerData = [];
  
  if (customerData.length > 0) {
    sheet.getRange(2, 1, customerData.length, 5).setValues(customerData);
  }
  
  var lastRow = Math.max(100, customerData.length + 1);
  sheet.getRange("C2:C" + lastRow).setNumberFormat("#,##0");
  sheet.getRange("D2:D" + lastRow).setNumberFormat("Rp #,##0");
  sheet.getRange("A2:A" + lastRow).setHorizontalAlignment("center");
  sheet.getRange("E2:E" + lastRow).setHorizontalAlignment("center");
  
  sheet.setColumnWidth(1, 100);
  sheet.setColumnWidth(2, 220);
  sheet.setColumnWidth(3, 130);
  sheet.setColumnWidth(4, 150);
  sheet.setColumnWidth(5, 140);
}

// -------------------------------------------------------------
// 3. SETUP SHEET: INPUT METER
// -------------------------------------------------------------
function setupSheetInputMeter(ss) {
  var sheet = getOrCreateSheet(ss, "INPUT METER");
  sheet.clear();
  
  var headers = [[
    "ID", "Nama Pelanggan", "Meter Lalu", "Meter Kini", 
    "Pemakaian (m³)", "Tarif", "Biaya Air", "Tunggakan Lalu", 
    "Total Tagihan", "Status"
  ]];
  sheet.getRange("A1:J1").setValues(headers)
    .setFontWeight("bold")
    .setBackground("#0369a1")
    .setFontColor("#ffffff")
    .setHorizontalAlignment("center");
  
  // Data Input Meter Awal (kosong)
  var meterData = [];
  
  if (meterData.length > 0) {
    sheet.getRange(2, 1, meterData.length, 10).setValues(meterData);
    var statusFormulas = [];
    for (var statusIdx = 0; statusIdx < meterData.length; statusIdx++) {
      var statusRow = statusIdx + 2;
      statusFormulas.push([
        '=IF(D' + statusRow + '=""; IF(H' + statusRow + '>0; "BELUM LUNAS"; "BELUM INPUT"); IF(I' + statusRow + '<=0; IF(H' + statusRow + '>0; "BELUM LUNAS"; "LUNAS"); "BELUM LUNAS"))'
      ]);
    }
    sheet.getRange(2, 10, statusFormulas.length, 1).setFormulas(statusFormulas);
  }
  
  var lastRow = Math.max(100, meterData.length + 1);
  sheet.getRange("C2:E" + lastRow).setNumberFormat("#,##0");
  sheet.getRange("F2:I" + lastRow).setNumberFormat("Rp #,##0");
  sheet.getRange("A2:A" + lastRow).setHorizontalAlignment("center");
  sheet.getRange("J2:J" + lastRow).setHorizontalAlignment("center");
  
  sheet.setColumnWidth(1, 90);
  sheet.setColumnWidth(2, 200);
  sheet.setColumnWidth(3, 110);
  sheet.setColumnWidth(4, 110);
  sheet.setColumnWidth(5, 130);
  sheet.setColumnWidth(6, 120);
  sheet.setColumnWidth(7, 140);
  sheet.setColumnWidth(8, 140);
  sheet.setColumnWidth(9, 150);
  sheet.setColumnWidth(10, 140);
}

// -------------------------------------------------------------
// 4. SETUP SHEET: PEMBAYARAN
// -------------------------------------------------------------
function setupSheetPembayaran(ss) {
  var sheet = getOrCreateSheet(ss, "PEMBAYARAN");
  sheet.clear();
  
  var headers = [[
    "No Transaksi", "Tanggal", "ID Pelanggan", "Nama Pelanggan", 
    "Total Tagihan", "Jumlah Bayar", "Sisa Tunggakan", "Status Pembayaran", "Keterangan / Kasir"
  ]];
  
  sheet.getRange("A1:I1").setValues(headers)
    .setFontWeight("bold")
    .setBackground("#059669")
    .setFontColor("#ffffff")
    .setHorizontalAlignment("center");
    
  var sample = [];
  var lastRow = Math.max(100, sample.length + 1);
  sheet.getRange("B2:B" + lastRow).setNumberFormat("@");
  if (sample.length > 0) {
    sheet.getRange(2, 1, sample.length, 9).setValues(sample);
  }
  sheet.getRange("E2:G" + lastRow).setNumberFormat("Rp #,##0");
  sheet.getRange("A2:C" + lastRow).setHorizontalAlignment("center");
  sheet.getRange("H2:H" + lastRow).setHorizontalAlignment("center");
  
  sheet.setColumnWidth(1, 160);
  sheet.setColumnWidth(2, 150);
  sheet.setColumnWidth(3, 110);
  sheet.setColumnWidth(4, 200);
  sheet.setColumnWidth(5, 140);
  sheet.setColumnWidth(6, 140);
  sheet.setColumnWidth(7, 140);
  sheet.setColumnWidth(8, 150);
  sheet.setColumnWidth(9, 200);
}

// -------------------------------------------------------------
// 5. SETUP SHEET: RIWAYAT PEMBAYARAN
// -------------------------------------------------------------
function setupSheetRiwayatPembayaran(ss) {
  var sheet = getOrCreateSheet(ss, "RIWAYAT PEMBAYARAN");
  sheet.clear();
  
  var headers = [[
    "ID Transaksi", "Tanggal & Waktu", "ID Pelanggan", "Nama Pelanggan",
    "Jumlah Bayar", "Sisa Tunggakan", "Metode", "Petugas / Kasir"
  ]];
  
  sheet.getRange("A1:H1").setValues(headers)
    .setFontWeight("bold")
    .setBackground("#475569")
    .setFontColor("#ffffff")
    .setHorizontalAlignment("center");
    
  var txData = [];
  
  var lastRow = Math.max(100, txData.length + 1);
  sheet.getRange("B2:B" + lastRow).setNumberFormat("@");
  if (txData.length > 0) {
    sheet.getRange(2, 1, txData.length, 8).setValues(txData);
  }
  
  sheet.getRange("E2:F" + lastRow).setNumberFormat("Rp #,##0");
  sheet.getRange("A2:C" + lastRow).setHorizontalAlignment("center");
  
  sheet.setColumnWidth(1, 160);
  sheet.setColumnWidth(2, 160);
  sheet.setColumnWidth(3, 110);
  sheet.setColumnWidth(4, 200);
  sheet.setColumnWidth(5, 140);
  sheet.setColumnWidth(6, 140);
  sheet.setColumnWidth(7, 120);
  sheet.setColumnWidth(8, 160);
}

// -------------------------------------------------------------
// 6. SETUP SHEET: LAPORAN
// -------------------------------------------------------------
function setupSheetLaporan(ss) {
  var sheet = getOrCreateSheet(ss, "LAPORAN");
  sheet.clear();
  
  sheet.getRange("A1").setValue("LAPORAN DISTRIBUSI AIR & KEUANGAN").setFontWeight("bold").setFontSize(14);
  sheet.getRange("A2").setFormula('=CONCATENATE("Nama Usaha: "; SETTING!$B$2; " | Periode: "; SETTING!$B$3)');
  
  var headers = [[
    "ID", "Nama Pelanggan", "Pemakaian (m³)", "Biaya Air", "Tunggakan Lalu", "Total Tagihan", "Status"
  ]];
  
  sheet.getRange("A4:G4").setValues(headers)
    .setFontWeight("bold")
    .setBackground("#1e293b")
    .setFontColor("#38bdf8")
    .setHorizontalAlignment("center");
    
  // Sediakan kapasitas laporan sampai 500 pelanggan (baris INPUT METER 2-501).
  var laporanFormulas = [];
  for (var row = 2; row <= 501; row++) {
    laporanFormulas.push([
      "=IFERROR(IF('INPUT METER'!A" + row + "=\"\"; \"\"; 'INPUT METER'!A" + row + "); \"\")",
      "=IFERROR(IF('INPUT METER'!A" + row + "=\"\"; \"\"; 'INPUT METER'!B" + row + "); \"\")",
      "=IFERROR(IF('INPUT METER'!A" + row + "=\"\"; \"\"; 'INPUT METER'!E" + row + "); \"\")",
      "=IFERROR(IF('INPUT METER'!A" + row + "=\"\"; \"\"; 'INPUT METER'!G" + row + "); \"\")",
      "=IFERROR(IF('INPUT METER'!A" + row + "=\"\"; \"\"; 'INPUT METER'!H" + row + "); \"\")",
      "=IFERROR(IF('INPUT METER'!A" + row + "=\"\"; \"\"; 'INPUT METER'!I" + row + "); \"\")",
      "=IFERROR(IF('INPUT METER'!A" + row + "=\"\"; \"\"; 'INPUT METER'!J" + row + "); \"\")"
    ]);
  }
  sheet.getRange(5, 1, laporanFormulas.length, 7).setValues(laporanFormulas);
  
  var lastReportRow = 4 + laporanFormulas.length;
  sheet.getRange("C5:C" + lastReportRow).setNumberFormat("#,##0");
  sheet.getRange("D5:F" + lastReportRow).setNumberFormat("Rp #,##0");
  sheet.getRange("A5:A" + lastReportRow).setHorizontalAlignment("center");
  sheet.getRange("G5:G" + lastReportRow).setHorizontalAlignment("center");
  
  sheet.setColumnWidth(1, 100);
  sheet.setColumnWidth(2, 220);
  sheet.setColumnWidth(3, 130);
  sheet.setColumnWidth(4, 140);
  sheet.setColumnWidth(5, 140);
  sheet.setColumnWidth(6, 150);
  sheet.setColumnWidth(7, 140);
}

// -------------------------------------------------------------
// 7. SETUP SHEET: DASHBOARD
// -------------------------------------------------------------
function setupSheetDashboard(ss) {
  var sheet = getOrCreateSheet(ss, "DASHBOARD");
  sheet.clear();
  
  sheet.getRange("A1:F1").merge().setValue("💧 AIR MANAGEMENT SYSTEM - DASHBOARD RINGKASAN")
    .setFontWeight("bold").setFontSize(16).setBackground("#0284c7").setFontColor("#ffffff")
    .setHorizontalAlignment("center");
    
  var exprY = 'IF(ISNUMBER(SETTING!$B$3);YEAR(SETTING!$B$3);IF(ISNUMBER(FIND("-";TRIM(SETTING!$B$3)));VALUE(LEFT(TRIM(SETTING!$B$3);4));VALUE(RIGHT(TRIM(SETTING!$B$3);4))))';
  var exprM = 'IF(ISNUMBER(SETTING!$B$3);MONTH(SETTING!$B$3);IF(ISNUMBER(FIND("-";TRIM(SETTING!$B$3)));VALUE(MID(TRIM(SETTING!$B$3);FIND("-";TRIM(SETTING!$B$3))+1;2));SWITCH(IFERROR(LOWER(TRIM(LEFT(TRIM(SETTING!$B$3);FIND(" ";TRIM(SETTING!$B$3))-1)));"");"januari";1;"jan";1;"january";1;"februari";2;"feb";2;"february";2;"maret";3;"mar";3;"march";3;"april";4;"apr";4;"mei";5;"may";5;"juni";6;"jun";6;"june";6;"juli";7;"jul";7;"july";7;"agustus";8;"agu";8;"ags";8;"aug";8;"august";8;"september";9;"sep";9;"sept";9;"oktober";10;"okt";10;"oct";10;"october";10;"november";11;"nov";11;"nopember";11;"desember";12;"des";12;"dec";12;"december";12;MONTH(TODAY()))))';
  var kasMasukFormula =
    '=IFERROR(' +
    'SUMPRODUCT((IFERROR(TEXT(\'RIWAYAT PEMBAYARAN\'!$B$2:$B;"yyyy-mm");LEFT(TO_TEXT(\'RIWAYAT PEMBAYARAN\'!$B$2:$B);7))=(' + exprY + '&"-"&TEXT(' + exprM + ';"00")))*\'RIWAYAT PEMBAYARAN\'!$E$2:$E*(\'RIWAYAT PEMBAYARAN\'!$G$2:$G<>"DIBATALKAN")*(\'RIWAYAT PEMBAYARAN\'!$G$2:$G<>"REVISI METER")*(\'RIWAYAT PEMBAYARAN\'!$G$2:$G<>"REVISI PEMBAYARAN"))' +
    ';0)';

  var kpiLabels = [
    ["Tarif Aktif", "=IFERROR(SETTING!$B$1; 0)"],
    ["Periode Aktif", "=IFERROR(SETTING!$B$3; \"-\")"],
    ["Total Pelanggan", "=IFERROR(COUNTA('DATA PELANGGAN'!A2:A); 0)"],
    ["Total Pemakaian Air (m³)", "=IFERROR(SUM('INPUT METER'!E2:E); 0)"],
    ["Total Tagihan Berjalan", "=IFERROR(SUM('INPUT METER'!I2:I); 0)"],
    ["Total Kas Masuk (Periode Aktif)", kasMasukFormula],
    ["Total Sisa Tunggakan", "=IFERROR(SUM('DATA PELANGGAN'!D2:D); 0)"]
  ];
  
  for (var i = 0; i < kpiLabels.length; i++) {
    var r = 3 + i * 2;
    sheet.getRange(r, 1, 1, 2).merge().setValue(kpiLabels[i][0])
      .setFontWeight("bold").setBackground("#e2e8f0").setHorizontalAlignment("left");
    sheet.getRange(r + 1, 1, 1, 2).merge().setValue(kpiLabels[i][1])
      .setFontWeight("bold").setFontSize(13).setBackground("#ffffff").setFontColor("#0369a1");
  }
  
  sheet.getRange("A4").setNumberFormat("Rp #,##0");
  sheet.getRange("A6").setNumberFormat("@");
  sheet.getRange("A8").setNumberFormat("#,##0");
  sheet.getRange("A10").setNumberFormat("#,##0 \"m³\"");
  sheet.getRange("A12").setNumberFormat("Rp #,##0");
  sheet.getRange("A14").setNumberFormat("Rp #,##0");
  sheet.getRange("A16").setNumberFormat("Rp #,##0");
  
  sheet.setColumnWidth(1, 220);
  sheet.setColumnWidth(2, 180);
}

// -------------------------------------------------------------
// 8. SETUP SHEET: USERS (Login & Hak Akses: admin / petugas)
// Kolom: A=ID, B=Username, C=Password, D=Role, E=Nama Lengkap, F=LAST_ACTIVE
// -------------------------------------------------------------
function setupSheetUsers(ss) {
  if (!ss) {
    ss = SpreadsheetApp.getActiveSpreadsheet();
  }
  var sheet = getOrCreateSheet(ss, "USERS");
  sheet.clear();

  var headers = [["ID", "Username", "Password", "Role", "Nama Lengkap", "LAST_ACTIVE"]];
  sheet.getRange("A1:F1").setValues(headers)
    .setFontWeight("bold")
    .setBackground("#0f172a")
    .setFontColor("#38bdf8")
    .setHorizontalAlignment("center");

  var lastRow = 100;
  sheet.getRange("A2:F" + lastRow).setNumberFormat("@");
  sheet.getRange("A2:A" + lastRow).setHorizontalAlignment("center");
  sheet.getRange("D2:D" + lastRow).setHorizontalAlignment("center");

  sheet.setColumnWidth(1, 90);
  sheet.setColumnWidth(2, 180);
  sheet.setColumnWidth(3, 260);
  sheet.setColumnWidth(4, 120);
  sheet.setColumnWidth(5, 220);
  sheet.setColumnWidth(6, 180);
}

function getOrCreateSheet(ss, sheetName) {
  if (!ss) {
    ss = SpreadsheetApp.getActiveSpreadsheet();
  }
  var sheet = ss.getSheetByName(sheetName);
  if (!sheet) {
    sheet = ss.insertSheet(sheetName);
  }
  return sheet;
}
