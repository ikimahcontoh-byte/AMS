/**
 * ====================================================================
 * 💧 AIR Management System - File: Code.gs
 * ====================================================================
 * Logika Backend Utama Google Sheets:
 * - Menu kustom di Spreadsheet '💧 AIR System'
 * - Pencatatan Meter Otomatis
 * - Revisi Catatan Meter (Mencegah Salah Input)
 * - Pembatalan Catatan Meter (Reset ke Meter Lalu)
 * - Pemrosesan Pembayaran / Cicilan Real-Time
 * - Revisi & Pembatalan Transaksi Pembayaran (Void Kas)
 * - Rekonsiliasi Kas Otomatis
 * - Tutup Periode Bulanan (Ganti Bulan Otomatis)
 * - Kompatibel penuh dengan Sheet USERS (Login & Hak Akses)
 * ====================================================================
 */

function onOpen() {
  var ui = SpreadsheetApp.getUi();
  ui.createMenu("💧 AIR System")
    .addItem("📊 Form Catat Meter Air", "dialogInputMeter")
    .addItem("✏️ Revisi Catatan Meter Pelanggan", "dialogRevisiMeter")
    .addItem("↩️ Batalkan Catatan Meter (Reset)", "dialogBatalCatatMeter")
    .addSeparator()
    .addItem("💳 Proses Pembayaran / Cicilan", "dialogPembayaran")
    .addItem("📝 Revisi / Batalkan Pembayaran", "dialogRevisiPembayaran")
    .addItem("⚖️ Rekonsiliasi Kas Otomatis", "dialogRekonsiliasiKas")
    .addSeparator()
    .addItem("🔄 Tutup Periode Bulanan (Ganti Bulan)", "konfirmasiTutupPeriode")
    .addItem("⚡ Sinkronkan Ulang Semua Data", "sinkronkanSemuaData")
    .addSeparator()
    .addItem("👥 Cek / Setup Sheet Pengguna (USERS)", "bukaAtauSetupSheetUsers")
    .addItem("🛠️ Setup / Format Ulang Semua Sheet", "setupSemuaSheet")
    .addToUi();
}

function bukaAtauSetupSheetUsers() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheetUsers = ss.getSheetByName("USERS");
  if (!sheetUsers) {
    if (typeof setupSheetUsers === "function") {
      setupSheetUsers(ss);
      sheetUsers = ss.getSheetByName("USERS");
    } else {
      sheetUsers = ss.insertSheet("USERS");
      sheetUsers.getRange("A1:F1").setValues([["ID", "Username", "Password", "Role", "Nama Lengkap", "LAST_ACTIVE"]])
        .setFontWeight("bold").setBackground("#0f172a").setFontColor("#38bdf8").setHorizontalAlignment("center");
      sheetUsers.getRange("A2:F100").setNumberFormat("@");
    }
    SpreadsheetApp.getUi().alert("✅ Sheet USERS Berhasil Dibuat!", "Tambahkan akun pengguna dan password yang kuat sebelum menggunakan aplikasi.", SpreadsheetApp.getUi().ButtonSet.OK);
  }
  if (sheetUsers) {
    sheetUsers.getRange("F1").setValue("LAST_ACTIVE");
    sheetUsers.getRange("F2:F100").setNumberFormat("@");
    sheetUsers.setColumnWidth(6, 180);
    ss.setActiveSheet(sheetUsers);
  }
}

function setUserOffline(username) {
  var cleanUsername = String(username || "").trim().toLowerCase();
  if (!cleanUsername) return false;

  var sheetUsers = SpreadsheetApp.getActiveSpreadsheet().getSheetByName("USERS");
  if (!sheetUsers) return false;

  var rows = sheetUsers.getDataRange().getValues();
  for (var i = 1; i < rows.length; i++) {
    if (String(rows[i][1] || "").trim().toLowerCase() === cleanUsername) {
      sheetUsers.getRange(i + 1, 6).setNumberFormat("@").setValue("Offline");
      return true;
    }
  }
  return false;
}

function getTarifDefault() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheetSetting = ss.getSheetByName("SETTING");
  if (!sheetSetting) return 19000;
  var tarif = sheetSetting.getRange("B1").getValue();
  return Number(tarif) || 19000;
}

function getNamaUsaha() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheetSetting = ss.getSheetByName("SETTING");
  if (!sheetSetting) return "Distribusi Air";
  return sheetSetting.getRange("B2").getValue() || "Distribusi Air";
}

function sinkronkanStatusPelanggan(ss, idPelanggan, statusTagihan, sisaTagihan) {
  var sheetPelanggan = ss.getSheetByName("DATA PELANGGAN");
  var sheetInput = ss.getSheetByName("INPUT METER");
  var normalizedId = String(idPelanggan || "").trim().toUpperCase();
  var customerRow = -1;
  var tunggakan = 0;

  if (sheetPelanggan) {
    var dataPelanggan = sheetPelanggan.getDataRange().getValues();
    for (var i = 1; i < dataPelanggan.length; i++) {
      if (String(dataPelanggan[i][0]).trim().toUpperCase() === normalizedId) {
        customerRow = i + 1;
        tunggakan = sisaTagihan === undefined
          ? Math.max(0, Number(dataPelanggan[i][3]) || 0)
          : Math.max(0, Number(sisaTagihan) || 0);
        if (sisaTagihan !== undefined) sheetPelanggan.getRange(customerRow, 4).setValue(tunggakan);
        break;
      }
    }
    if (customerRow !== -1) {
      var customerStatus = tunggakan > 0 || statusTagihan === "BELUM LUNAS" ? "BELUM LUNAS" : "LUNAS";
      sheetPelanggan.getRange(customerRow, 5).setValue(customerStatus);
    }
  }

  if (sheetInput) {
    var dataInput = sheetInput.getDataRange().getValues();
    for (var j = 1; j < dataInput.length; j++) {
      if (String(dataInput[j][0]).trim().toUpperCase() === normalizedId) {
        var meterSudahDiinput = dataInput[j][3] !== "" && dataInput[j][3] !== null;
        var inputStatus = meterSudahDiinput
          ? (statusTagihan === "BELUM LUNAS" || tunggakan > 0 ? "BELUM LUNAS" : "LUNAS")
          : (tunggakan > 0 ? "BELUM LUNAS" : "BELUM INPUT");
        sheetInput.getRange(j + 1, 10).setValue(inputStatus);
        break;
      }
    }
  }
}

/**
 * H5: pakai waktu asli dari perangkat (clientTs) untuk pembayaran yang tertunda offline,
 * agar masuk ke bulan yang benar. Hanya dipercaya jika wajar: maksimal 45 hari ke
 * belakang dan tidak lebih dari 5 menit ke depan. Selain itu pakai jam server.
 */
function tanggalDariKlien(clientTs) {
  var now = new Date();
  var t = clientTs ? new Date(clientTs) : null;
  if (t && !isNaN(t.getTime())) {
    var diff = now.getTime() - t.getTime();
    if (diff >= -5 * 60 * 1000 && diff <= 45 * 24 * 60 * 60 * 1000) now = t;
  }
  return Utilities.formatDate(now, "GMT+7", "yyyy-MM-dd HH:mm:ss");
}

/** Cari baris & saldo pelanggan di DATA PELANGGAN. Return null jika tidak ada. */
function cariPelangganSaldo(ss, idPelanggan) {
  var sheet = ss.getSheetByName("DATA PELANGGAN");
  if (!sheet) return null;
  var target = String(idPelanggan || "").trim().toUpperCase();
  var rows = sheet.getDataRange().getValues();
  for (var i = 1; i < rows.length; i++) {
    if (String(rows[i][0]).trim().toUpperCase() === target) {
      return {
        row: i + 1,
        nama: rows[i][1],
        saldo: Math.max(0, Number(rows[i][3]) || 0)
      };
    }
  }
  return null;
}

function simpanFotoMeterKeDrive(idPelanggan, namaPelanggan, periodeText, fotoDataUrl) {
  if (!fotoDataUrl || String(fotoDataUrl).indexOf("data:image/") !== 0) return "";
  try {
    var rootName = "FOTO METER AIR";
    var rootFolders = DriveApp.getFoldersByName(rootName);
    var rootFolder = rootFolders.hasNext() ? rootFolders.next() : DriveApp.createFolder(rootName);

    var periodName = formatPeriodeCode(periodeText) || "Umum";
    var subFolders = rootFolder.getFoldersByName(periodName);
    var targetFolder = subFolders.hasNext() ? subFolders.next() : rootFolder.createFolder(periodName);

    var parts = String(fotoDataUrl).split(",");
    var meta = parts[0] || "";
    var base64Data = parts[1] || "";
    if (!base64Data) return "";

    var mimeMatch = meta.match(/data:(image\/(?:png|jpeg|jpg|webp|gif));base64/i);
    if (!mimeMatch) return "";
    var rawMime = mimeMatch[1].toLowerCase();
    var mimeType = rawMime === "image/jpg" ? "image/jpeg" : rawMime;
    var ext = mimeType === "image/png" ? "png" : (mimeType === "image/webp" ? "webp" : (mimeType === "image/gif" ? "gif" : "jpg"));
    var safeNama = String(namaPelanggan || "Pelanggan").replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 30);
    var stamp = Utilities.formatDate(new Date(), "GMT+7", "yyyyMMdd-HHmmss");
    var fileName = String(idPelanggan).trim() + "_" + safeNama + "_" + stamp + "." + ext;

    var blob = Utilities.newBlob(Utilities.base64Decode(base64Data), mimeType, fileName);
    var file = targetFolder.createFile(blob);
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    return "https://drive.google.com/thumbnail?id=" + file.getId() + "&sz=w1000";
  } catch (errDrive) {
    console.error("Gagal upload foto meter ke Drive (" + idPelanggan + "): " + errDrive.toString());
    return "";
  }
}

function pastikanKalkulasiBarisMeter_(sheetInput, row, expectedPemakaian, expectedBiayaAir, expectedTotalTagihan) {
  var vals = sheetInput.getRange(row, 5, 1, 5).getValues()[0];
  var checks = [
    { col: 5, val: vals[0], expected: expectedPemakaian },
    { col: 7, val: vals[2], expected: expectedBiayaAir },
    { col: 9, val: vals[4], expected: expectedTotalTagihan }
  ];
  for (var i = 0; i < checks.length; i++) {
    var c = checks[i];
    var raw = c.val;
    var isMissing = raw === "" || raw === null || raw === undefined;
    var num = isMissing ? NaN : Number(raw);
    if (isMissing || !isFinite(num) || Math.abs(num - c.expected) > 1e-6) {
      sheetInput.getRange(row, c.col).setValue(c.expected);
    }
  }
}

function catatMeterPelanggan(idPelanggan, meterKini, petugas, fotoMeter) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheetInput = ss.getSheetByName("INPUT METER");
  var sheetPelanggan = ss.getSheetByName("DATA PELANGGAN");

  if (!sheetInput || !sheetPelanggan) {
    throw new Error("Sheet INPUT METER atau DATA PELANGGAN belum dibuat! Jalankan Setup.gs terlebih dahulu.");
  }

  meterKini = Number(meterKini);
  if (!isFinite(meterKini) || meterKini < 0) {
    throw new Error("Angka meter kini tidak valid!");
  }

  var dataInput = sheetInput.getDataRange().getValues();
  var targetRow = -1;
  var meterLalu = 0;
  var meterTercatat = "";
  var nama = "";
  var target = String(idPelanggan).trim().toUpperCase();

  for (var i = 1; i < dataInput.length; i++) {
    if (String(dataInput[i][0]).trim().toUpperCase() === target) {
      targetRow = i + 1;
      nama = dataInput[i][1];
      meterLalu = Number(dataInput[i][2]) || 0;
      meterTercatat = dataInput[i][3];
      break;
    }
  }

  if (targetRow === -1) {
    throw new Error("ID Pelanggan '" + idPelanggan + "' tidak ditemukan di sheet INPUT METER!");
  }

  // H1: jangan timpa meter yang sudah tercatat
  var sudahInput = meterTercatat !== "" && meterTercatat !== null;
  if (sudahInput) {
    if (Number(meterTercatat) === meterKini) {
      // Replay / klik ganda dengan nilai sama: aman, tidak mengubah apa pun
      return {
        success: true,
        alreadyProcessed: true,
        id: idPelanggan,
        nama: nama,
        meterLalu: meterLalu,
        meterKini: meterKini,
        pemakaian: Math.max(0, meterKini - meterLalu),
        pesan: "Meter " + nama + " sudah tercatat sebelumnya."
      };
    }
    return {
      success: false,
      status: "error",
      message: "Meter " + nama + " sudah tercatat (" + meterTercatat + "). Minta Admin merevisi."
    };
  }

  if (meterKini < meterLalu) {
    throw new Error("Peringatan: Meter Kini (" + meterKini + ") lebih kecil dari Meter Lalu (" + meterLalu + ")! Periksa kembali angka meter.");
  }

  // H2: tunggakan lalu = saldo saat ini di DATA PELANGGAN (sumber kebenaran)
  var pel = cariPelangganSaldo(ss, idPelanggan);
  if (!pel) {
    throw new Error("Pelanggan '" + idPelanggan + "' tidak ditemukan di DATA PELANGGAN!");
  }
  var tunggakanLalu = pel.saldo;

  var pemakaian = Math.max(0, meterKini - meterLalu);
  var tarif = getTarifDefault();
  var biayaAir = pemakaian * tarif;
  var totalTagihan = biayaAir + tunggakanLalu;

  sheetInput.getRange(targetRow, 4).setValue(meterKini);
  sheetInput.getRange(targetRow, 8).setValue(tunggakanLalu);
  SpreadsheetApp.flush();
  pastikanKalkulasiBarisMeter_(sheetInput, targetRow, pemakaian, biayaAir, totalTagihan);

  sinkronkanStatusPelanggan(
    ss,
    idPelanggan,
    totalTagihan > 0 ? "BELUM LUNAS" : "LUNAS",
    totalTagihan
  );

  var sheetSetting = ss.getSheetByName("SETTING");
  var periodeAktif = sheetSetting ? sheetSetting.getRange("B3").getValue() : "";
  var fotoUrl = simpanFotoMeterKeDrive(idPelanggan, nama, periodeAktif, fotoMeter);
  if (fotoUrl) {
    if (String(sheetInput.getRange(1, 11).getValue() || "").trim() === "") {
      sheetInput.getRange(1, 11).setValue("LINK FOTO")
        .setFontWeight("bold").setBackground("#0f172a").setFontColor("#38bdf8").setHorizontalAlignment("center");
    }
    sheetInput.getRange(targetRow, 11).setValue(fotoUrl);
  }

  SpreadsheetApp.flush();

  return {
    success: true,
    id: idPelanggan,
    nama: nama,
    meterLalu: meterLalu,
    meterKini: meterKini,
    pemakaian: pemakaian,
    biayaAir: biayaAir,
    tunggakanLalu: tunggakanLalu,
    totalTagihan: totalTagihan,
    fotoUrl: fotoUrl,
    pesan: "Catatan meter " + nama + " (" + idPelanggan + ") berhasil disimpan! Pemakaian: " + pemakaian + " m³."
  };
}

function revisiMeterPelanggan(idPelanggan, meterKiniBaru, alasan, petugas, meterLaluBaru, actionId, fotoMeter) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheetInput = ss.getSheetByName("INPUT METER");
  var sheetPelanggan = ss.getSheetByName("DATA PELANGGAN");
  var sheetRiwayat = ss.getSheetByName("RIWAYAT PEMBAYARAN");
  if (!sheetInput) throw new Error("Sheet INPUT METER tidak ditemukan!");
  var requestKey = String(actionId || "").replace(/[^A-Za-z0-9-]/g, "").slice(0, 80);
  var revisionLogId = requestKey
    ? "REV-MTR-" + requestKey
    : "REV-MTR-" + Utilities.formatDate(new Date(), "GMT+7", "yyyyMMdd-HHmmss") + "-" + Utilities.getUuid().slice(0, 8);
  if (requestKey && sheetRiwayat) {
    var existingRevisionRows = sheetRiwayat.getDataRange().getValues();
    for (var existingRevision = 1; existingRevision < existingRevisionRows.length; existingRevision++) {
      if (String(existingRevisionRows[existingRevision][0]).trim() === revisionLogId) {
        return { success: true, alreadyProcessed: true, message: "Revisi meter sudah disimpan sebelumnya." };
      }
    }
  }
  
  meterKiniBaru = Number(meterKiniBaru);
  if (isNaN(meterKiniBaru)) throw new Error("Angka meter revisi tidak valid!");
  
  var dataInput = sheetInput.getDataRange().getValues();
  var row = -1;
  var meterLalu = 0;
  var meterLama = 0;
  var tunggakanLalu = 0;
  var totalLama = 0;
  var nama = "";
  
  for (var i = 1; i < dataInput.length; i++) {
    if (String(dataInput[i][0]).trim().toUpperCase() === String(idPelanggan).trim().toUpperCase()) {
      row = i + 1;
      nama = dataInput[i][1];
      meterLalu = Number(dataInput[i][2]) || 0;
      meterLama = Number(dataInput[i][3]) || meterLalu;
      tunggakanLalu = Math.max(0, Number(dataInput[i][7]) || 0);
      totalLama = Math.max(0, Number(dataInput[i][8]) || 0);
      break;
    }
  }
  
  if (row === -1) throw new Error("Pelanggan " + idPelanggan + " tidak ditemukan!");

  if (meterLaluBaru !== undefined && meterLaluBaru !== null && meterLaluBaru !== "") {
    var newMeterLalu = Number(meterLaluBaru);
    if (isNaN(newMeterLalu)) throw new Error("Angka meter lalu revisi tidak valid!");
    if (!sheetPelanggan) throw new Error("Sheet DATA PELANGGAN tidak ditemukan!");
    var customerData = sheetPelanggan.getDataRange().getValues();
    for (var cIdx = 1; cIdx < customerData.length; cIdx++) {
      if (String(customerData[cIdx][0]).trim().toUpperCase() === String(idPelanggan).trim().toUpperCase()) {
        sheetPelanggan.getRange(cIdx + 1, 3).setValue(newMeterLalu);
        meterLalu = newMeterLalu;
        break;
      }
    }
  }
  SpreadsheetApp.flush();
  var meterLaluValue = sheetInput.getRange(row, 3).getValue();
  if (meterLaluValue !== "" && meterLaluValue !== null) meterLalu = Number(meterLaluValue) || 0;
  
  sheetInput.getRange(row, 4).setValue(meterKiniBaru);
  sheetInput.getRange(row, 8).setValue(tunggakanLalu);
  SpreadsheetApp.flush();

  var pemakaianBaru = Math.max(0, meterKiniBaru - meterLalu);
  var tarifSheet = Number(sheetInput.getRange(row, 6).getValue());
  var tarifAktif = (isFinite(tarifSheet) && tarifSheet > 0) ? tarifSheet : getTarifDefault();
  var biayaAirBaru = pemakaianBaru * tarifAktif;
  var totalTagihan = biayaAirBaru + tunggakanLalu;
  pastikanKalkulasiBarisMeter_(sheetInput, row, pemakaianBaru, biayaAirBaru, totalTagihan);

  var sisaLama = 0;
  if (sheetPelanggan) {
    var customerRows = sheetPelanggan.getDataRange().getValues();
    for (var cIdx = 1; cIdx < customerRows.length; cIdx++) {
      if (String(customerRows[cIdx][0]).trim().toUpperCase() === String(idPelanggan).trim().toUpperCase()) {
        sisaLama = Math.max(0, Number(customerRows[cIdx][3]) || 0);
        break;
      }
    }
  }
  var sudahDibayar = Math.max(0, totalLama - sisaLama);
  var sisaBaru = Math.max(0, totalTagihan - sudahDibayar);
  sinkronkanStatusPelanggan(
    ss,
    idPelanggan,
    sisaBaru > 0 ? "BELUM LUNAS" : "LUNAS",
    sisaBaru
  );

  var fotoUrl = "";
  if (fotoMeter === "") {
    if (sheetInput.getMaxColumns() >= 11) {
      sheetInput.getRange(row, 11).setValue("");
    }
  } else if (fotoMeter) {
    var sheetSetting = ss.getSheetByName("SETTING");
    var periodeAktif = sheetSetting ? sheetSetting.getRange("B3").getValue() : "";
    fotoUrl = simpanFotoMeterKeDrive(idPelanggan, nama, periodeAktif, fotoMeter);
    if (fotoUrl) {
      if (String(sheetInput.getRange(1, 11).getValue() || "").trim() === "") {
        sheetInput.getRange(1, 11).setValue("LINK FOTO")
          .setFontWeight("bold").setBackground("#0f172a").setFontColor("#38bdf8").setHorizontalAlignment("center");
      }
      sheetInput.getRange(row, 11).setValue(fotoUrl);
    }
  }

  SpreadsheetApp.flush();
  
  if (sheetRiwayat) {
    var revTanggal = Utilities.formatDate(new Date(), "GMT+7", "yyyy-MM-dd HH:mm:ss");
    sheetRiwayat.appendRow([
      revisionLogId,
      revTanggal,
      idPelanggan,
      nama,
      0,
      0,
      "REVISI METER",
      (petugas || "Admin") + " (Revisi: " + meterLama + " -> " + meterKiniBaru + ". Alasan: " + (alasan || "-") + ")"
    ]);
    sheetRiwayat.getRange(sheetRiwayat.getLastRow(), 2).setNumberFormat("@").setValue(revTanggal);
  }
  
  return {
    success: true,
    fotoUrl: fotoUrl,
    message: "Meter " + nama + " berhasil direvisi dari " + meterLama + " ke " + meterKiniBaru + "!"
  };
}

function batalCatatMeter(idPelanggan, alasan) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheetInput = ss.getSheetByName("INPUT METER");
  if (!sheetInput) throw new Error("Sheet INPUT METER tidak ditemukan!");
  
  var dataInput = sheetInput.getDataRange().getValues();
  var row = -1;
  var nama = "";
  var tunggakanLalu = 0;
  var totalTagihan = 0;
  var sisaTagihanSaatIni = 0;
  
  for (var i = 1; i < dataInput.length; i++) {
    if (String(dataInput[i][0]).trim().toUpperCase() === String(idPelanggan).trim().toUpperCase()) {
      row = i + 1;
      nama = dataInput[i][1];
      tunggakanLalu = Math.max(0, Number(dataInput[i][7]) || 0);
      totalTagihan = Math.max(0, Number(dataInput[i][8]) || 0);
      break;
    }
  }
  
  if (row === -1) throw new Error("Pelanggan " + idPelanggan + " tidak ditemukan!");
  
  var sheetPelanggan = ss.getSheetByName("DATA PELANGGAN");
  if (sheetPelanggan) {
    var customerRows = sheetPelanggan.getDataRange().getValues();
    for (var cIdx = 1; cIdx < customerRows.length; cIdx++) {
      if (String(customerRows[cIdx][0]).trim().toUpperCase() === String(idPelanggan).trim().toUpperCase()) {
        sisaTagihanSaatIni = Math.max(0, Number(customerRows[cIdx][3]) || 0);
        break;
      }
    }
  }
  var sudahDibayar = Math.max(0, totalTagihan - sisaTagihanSaatIni);
  var tunggakanSetelahBatal = Math.max(0, tunggakanLalu - sudahDibayar);
  sheetInput.getRange(row, 4).setValue("");
  if (sheetInput.getMaxColumns() >= 11) {
    sheetInput.getRange(row, 11).setValue("");
  }
  SpreadsheetApp.flush();
  sinkronkanStatusPelanggan(
    ss,
    idPelanggan,
    tunggakanSetelahBatal > 0 ? "BELUM LUNAS" : "LUNAS",
    tunggakanSetelahBatal
  );
  SpreadsheetApp.flush();
  
  return {
    success: true,
    message: "Catatan meter " + nama + " berhasil dibatalkan dan direset ke belum input."
  };
}

function prosesPembayaran(idPelanggan, jumlahBayar, metode, kasir, keterangan, requestedNoTransaksi, clientTs) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheetPelanggan = ss.getSheetByName("DATA PELANGGAN");
  var sheetRiwayat = ss.getSheetByName("RIWAYAT PEMBAYARAN");

  if (!sheetPelanggan || !sheetRiwayat) {
    throw new Error("Sheet DATA PELANGGAN atau RIWAYAT PEMBAYARAN belum dibuat! Jalankan Setup.gs terlebih dahulu.");
  }

  var requestedId = String(requestedNoTransaksi || "").trim();
  if (requestedId && !/^TRX-[A-Za-z0-9-]{6,80}$/.test(requestedId)) {
    return { success: false, status: "error", message: "ID transaksi tidak valid." };
  }
  if (requestedId) {
    var existingRows = sheetRiwayat.getDataRange().getValues();
    for (var existingIdx = 1; existingIdx < existingRows.length; existingIdx++) {
      if (String(existingRows[existingIdx][0]).trim() === requestedId) {
        return {
          success: true,
          alreadyProcessed: true,
          noTransaksi: requestedId,
          nama: String(existingRows[existingIdx][3] || ""),
          jumlahBayar: Number(existingRows[existingIdx][4]) || 0,
          sisaTunggakan: Number(existingRows[existingIdx][5]) || 0,
          statusPembayaran: String(existingRows[existingIdx][6] || "").toUpperCase() === "DIBATALKAN"
            ? "DIBATALKAN"
            : (Number(existingRows[existingIdx][5]) > 0 ? "CICILAN" : "LUNAS")
        };
      }
    }
  }

  var diterima = Number(jumlahBayar) || 0;
  if (diterima <= 0) {
    throw new Error("Jumlah pembayaran harus lebih besar dari 0!");
  }

  var pel = cariPelangganSaldo(ss, idPelanggan);
  if (!pel) {
    throw new Error("Pelanggan " + idPelanggan + " tidak ditemukan!");
  }
  var nama = pel.nama;
  var pRow = pel.row;
  var tunggakanAwal = pel.saldo;

  // H6: tidak ada tagihan -> tolak (bukan catat kas fiktif)
  if (tunggakanAwal <= 0) {
    return { success: false, status: "error", message: "Pelanggan " + nama + " tidak memiliki tagihan." };
  }

  // H6: hanya nominal yang diterapkan ke tagihan yang dicatat sebagai kas
  var diterapkan = Math.min(diterima, tunggakanAwal);
  var kembalian = diterima - diterapkan;
  var sisaTunggakan = tunggakanAwal - diterapkan;
  var statusPembayaran = sisaTunggakan === 0 ? "LUNAS" : "CICILAN";

  var noTransaksi = requestedId || ("TRX-" + Utilities.formatDate(new Date(), "GMT+7", "yyyyMMdd-HHmmss") + "-" + Utilities.getUuid().slice(0, 8));
  var tanggalFormat = tanggalDariKlien(clientTs);
  var catatanKembalian = kembalian > 0
    ? " [diterima Rp " + diterima + ", kembalian Rp " + kembalian + "]"
    : "";

  sheetRiwayat.appendRow([
    noTransaksi,
    tanggalFormat,
    idPelanggan,
    nama,
    diterapkan,
    sisaTunggakan,
    metode || "Tunai",
    (kasir || "Admin Kasir") + catatanKembalian
  ]);
  sheetRiwayat.getRange(sheetRiwayat.getLastRow(), 2).setNumberFormat("@").setValue(tanggalFormat);

  var sheetPembayaran = ss.getSheetByName("PEMBAYARAN");
  if (sheetPembayaran) {
    sheetPembayaran.appendRow([
      noTransaksi,
      tanggalFormat,
      idPelanggan,
      nama,
      tunggakanAwal,
      diterapkan,
      sisaTunggakan,
      statusPembayaran,
      (keterangan || "Pembayaran Air") + " (" + (kasir || "Admin Kasir") + ")" + catatanKembalian
    ]);
    sheetPembayaran.getRange(sheetPembayaran.getLastRow(), 2).setNumberFormat("@").setValue(tanggalFormat);
  }

  sheetPelanggan.getRange(pRow, 4).setValue(sisaTunggakan);
  sinkronkanStatusPelanggan(ss, idPelanggan, sisaTunggakan <= 0 ? "LUNAS" : "BELUM LUNAS");
  SpreadsheetApp.flush();

  return {
    success: true,
    noTransaksi: noTransaksi,
    nama: nama,
    jumlahBayar: diterapkan,
    diterima: diterima,
    kembalian: kembalian,
    sisaTunggakan: sisaTunggakan,
    statusPembayaran: statusPembayaran
  };
}


function revisiPembayaranApi(data, session) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheetRiwayat = ss.getSheetByName("RIWAYAT PEMBAYARAN");
  var sheetPembayaran = ss.getSheetByName("PEMBAYARAN");
  var sheetPelanggan = ss.getSheetByName("DATA PELANGGAN");
  var noTransaksi = String(data.noTransaksi || "").trim();
  var jumlahBaru = Number(data.jumlahBayarBaru);
  if (!noTransaksi || !isFinite(jumlahBaru) || jumlahBaru <= 0) {
    return { success: false, status: "error", message: "ID transaksi dan nominal revisi lebih dari 0 wajib diisi." };
  }
  if (!sheetRiwayat || !sheetPelanggan) throw new Error("Sheet pembayaran tidak lengkap.");

  var riwayat = sheetRiwayat.getDataRange().getValues();
  var rowRiwayat = -1;
  for (var i = 1; i < riwayat.length; i++) {
    if (String(riwayat[i][0]).trim() === noTransaksi) {
      rowRiwayat = i + 1;
      break;
    }
  }
  if (rowRiwayat === -1) return { success: false, status: "error", message: "Transaksi tidak ditemukan." };
  var oldMethod = String(riwayat[rowRiwayat - 1][6] || "").trim().toUpperCase();
  if (oldMethod === "DIBATALKAN" || oldMethod === "PENYESUAIAN" || oldMethod.indexOf("REVISI") === 0) {
    return { success: false, status: "error", message: "Transaksi ini tidak dapat direvisi sebagai pembayaran." };
  }

  var paymentRow = -1;
  var paymentInvoiceTotal = 0;
  if (sheetPembayaran) {
    var payments = sheetPembayaran.getDataRange().getValues();
    for (var p = 1; p < payments.length; p++) {
      if (String(payments[p][0]).trim() === noTransaksi) {
        paymentRow = p + 1;
        paymentInvoiceTotal = Math.max(0, Number(payments[p][4]) || 0);
        break;
      }
    }
  }

  var oldAmount = Number(riwayat[rowRiwayat - 1][4]) || 0;
  var oldRemaining = Math.max(0, Number(riwayat[rowRiwayat - 1][5]) || 0);
  var invoiceTotal = paymentInvoiceTotal > 0 ? paymentInvoiceTotal : (oldAmount + oldRemaining);
  if (invoiceTotal > 0 && jumlahBaru > invoiceTotal) {
    return {
      success: false,
      status: "error",
      message: "Nominal revisi (Rp " + jumlahBaru + ") tidak boleh melebihi total tagihan transaksi (Rp " + invoiceTotal + ")."
    };
  }

  var newRemaining = Math.max(0, invoiceTotal - jumlahBaru);
  var newPaymentStatus = newRemaining <= 0 ? "LUNAS" : "CICILAN";
  var idPelanggan = String(riwayat[rowRiwayat - 1][2] || "");
  var targetId = idPelanggan.trim().toUpperCase();
  var customerRows = sheetPelanggan.getDataRange().getValues();
  var customerRow = -1;
  var customerBalance = 0;
  for (var c = 1; c < customerRows.length; c++) {
    if (String(customerRows[c][0]).trim().toUpperCase() === targetId) {
      customerRow = c + 1;
      customerBalance = Math.max(0, Number(customerRows[c][3]) || 0);
      break;
    }
  }
  if (customerRow === -1) return { success: false, status: "error", message: "Pelanggan transaksi tidak ditemukan." };

  var diff = jumlahBaru - oldAmount;
  var newBalance = Math.max(0, customerBalance - diff);
  var newCustomerStatus = newBalance > 0 ? "BELUM LUNAS" : "LUNAS";
  var rawMethod = String(data.metode || riwayat[rowRiwayat - 1][6] || "Tunai").trim();
  var rawMethodUpper = rawMethod.toUpperCase();
  var newMethod = (rawMethodUpper === "DIBATALKAN" || rawMethodUpper === "PENYESUAIAN" || rawMethodUpper.indexOf("REVISI") === 0)
    ? String(riwayat[rowRiwayat - 1][6] || "Tunai")
    : rawMethod;
  var newCashier = String(data.kasir || session.namaLengkap || "Admin");
  sheetRiwayat.getRange(rowRiwayat, 5).setValue(jumlahBaru);
  sheetRiwayat.getRange(rowRiwayat, 6).setValue(newRemaining);
  sheetRiwayat.getRange(rowRiwayat, 7).setValue(newMethod);
  sheetRiwayat.getRange(rowRiwayat, 8).setValue(newCashier);

  if (sheetPembayaran && paymentRow !== -1) {
    sheetPembayaran.getRange(paymentRow, 6).setValue(jumlahBaru);
    sheetPembayaran.getRange(paymentRow, 7).setValue(newRemaining);
    sheetPembayaran.getRange(paymentRow, 8).setValue(newPaymentStatus);
    sheetPembayaran.getRange(paymentRow, 9).setValue(
      String(data.keterangan || "Pembayaran Air") + " (" + newCashier + ") - Revisi: " + String(data.alasan || "-")
    );
  }
  sheetPelanggan.getRange(customerRow, 4).setValue(newBalance);
  sinkronkanStatusPelanggan(ss, idPelanggan, newCustomerStatus, newBalance);

  var sheetInput = ss.getSheetByName("INPUT METER");
  var meterSisaTagihan = newBalance;
  var meterTerbayar = 0;
  var meterStatus = newCustomerStatus;
  if (sheetInput) {
    var inputRows = sheetInput.getDataRange().getValues();
    for (var m = 1; m < inputRows.length; m++) {
      if (String(inputRows[m][0]).trim().toUpperCase() === targetId) {
        var meterRecorded = inputRows[m][3] !== "" && inputRows[m][3] !== null;
        var meterTotal = Math.max(0, Number(inputRows[m][8]) || 0);
        meterSisaTagihan = Math.max(0, newBalance);
        meterTerbayar = Math.max(0, meterTotal - meterSisaTagihan);
        meterStatus = meterSisaTagihan > 0 ? "BELUM LUNAS" : (meterRecorded ? "LUNAS" : "BELUM INPUT");
        sheetInput.getRange(m + 1, 10).setValue(meterStatus);
        break;
      }
    }
  }
  SpreadsheetApp.flush();
  return {
    success: true,
    noTransaksi: noTransaksi,
    jumlahBayar: jumlahBaru,
    sisaTunggakan: newRemaining,
    tunggakan: newBalance,
    terbayar: meterTerbayar,
    sisaTagihan: meterSisaTagihan,
    statusPelanggan: newCustomerStatus,
    statusMeter: meterStatus,
    statusPembayaran: newPaymentStatus,
    message: "Transaksi " + noTransaksi + " berhasil direvisi."
  };
}

function batalkanPembayaran(noTransaksi, alasan) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheetRiwayat = ss.getSheetByName("RIWAYAT PEMBAYARAN");
  var sheetPelanggan = ss.getSheetByName("DATA PELANGGAN");
  
  if (!sheetRiwayat || !sheetPelanggan) {
    throw new Error("Sheet tidak lengkap!");
  }
  
  var dataRiwayat = sheetRiwayat.getDataRange().getValues();
  var rRow = -1;
  var idPelanggan = "";
  var jumlahBayar = 0;
  var alreadyCancelled = false;
  
  for (var i = 1; i < dataRiwayat.length; i++) {
    if (String(dataRiwayat[i][0]).trim() === String(noTransaksi).trim()) {
      rRow = i + 1;
      idPelanggan = dataRiwayat[i][2];
      jumlahBayar = Number(dataRiwayat[i][4]) || 0;
      alreadyCancelled = String(dataRiwayat[i][6] || "").trim().toUpperCase() === "DIBATALKAN";
      break;
    }
  }
  
  if (rRow === -1) {
    throw new Error("Transaksi " + noTransaksi + " tidak ditemukan!");
  }
  if (alreadyCancelled) {
    return { success: true, alreadyProcessed: true, message: "Transaksi " + noTransaksi + " sudah dibatalkan." };
  }
  
  sheetRiwayat.getRange(rRow, 7).setValue("DIBATALKAN");
  sheetRiwayat.getRange(rRow, 8).setValue("Dibatalkan: " + (alasan || "Koreksi kas"));

  var sheetPembayaran = ss.getSheetByName("PEMBAYARAN");
  if (sheetPembayaran) {
    var dataPemb = sheetPembayaran.getDataRange().getValues();
    for (var pIdx = 1; pIdx < dataPemb.length; pIdx++) {
      if (String(dataPemb[pIdx][0]).trim() === String(noTransaksi).trim()) {
        sheetPembayaran.getRange(pIdx + 1, 8).setValue("DIBATALKAN");
        sheetPembayaran.getRange(pIdx + 1, 9).setValue("Dibatalkan: " + (alasan || "Koreksi kas"));
        break;
      }
    }
  }
  
  var dataPelanggan = sheetPelanggan.getDataRange().getValues();
  for (var j = 1; j < dataPelanggan.length; j++) {
    if (String(dataPelanggan[j][0]).trim().toUpperCase() === String(idPelanggan).trim().toUpperCase()) {
      var currentTunggakan = Number(dataPelanggan[j][3]) || 0;
      var newTunggakan = currentTunggakan + jumlahBayar;
      var newStatus = newTunggakan <= 0 ? "LUNAS" : "BELUM LUNAS";
      sheetPelanggan.getRange(j + 1, 4).setValue(newTunggakan);
      sinkronkanStatusPelanggan(ss, idPelanggan, newStatus);
      break;
    }
  }
  
  SpreadsheetApp.flush();
  
  return {
    success: true,
    message: "Transaksi " + noTransaksi + " (Rp " + jumlahBayar + ") berhasil dibatalkan dan tunggakan dikembalikan!"
  };
}

function rekonsiliasiKas(targetKas, keterangan, petugas, requestedNoTransaksi, clientTs) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheetRiwayat = ss.getSheetByName("RIWAYAT PEMBAYARAN");
  if (!sheetRiwayat) throw new Error("Sheet RIWAYAT PEMBAYARAN tidak ditemukan!");
  targetKas = Number(targetKas);
  if (!isFinite(targetKas) || targetKas < 0) {
    return { success: false, status: "error", message: "Jumlah kas fisik tidak valid." };
  }
  var sheetSetting = ss.getSheetByName("SETTING");
  var activePeriod = sheetSetting ? formatPeriodeCode(sheetSetting.getRange("B3").getValue()) : "";
  var activeMonthKey = periodToMonthKeySheet(activePeriod);
  var data = sheetRiwayat.getDataRange().getValues();
  var noTransaksi = String(requestedNoTransaksi || "").trim();
  if (noTransaksi && !/^REKONSILIASI-[A-Za-z0-9-]{8,80}$/.test(noTransaksi)) {
    return { success: false, status: "error", message: "ID rekonsiliasi tidak valid." };
  }
  if (noTransaksi) {
    for (var known = 1; known < data.length; known++) {
      if (String(data[known][0]).trim() === noTransaksi) {
        ensureReconciliationPaymentRow(
          ss,
          noTransaksi,
          formatTanggalSheet(data[known][1]),
          Number(data[known][4]) || 0,
          String(data[known][7] || "Rekonsiliasi kas"),
          String(data[known][6] || "").toUpperCase() === "DIBATALKAN"
        );
        return { success: true, alreadyProcessed: true, noTransaksi: noTransaksi, message: "Rekonsiliasi sudah dicatat sebelumnya." };
      }
    }
  }

  var rekTanggal = tanggalDariKlien(clientTs);
  var rekMonthKey = rekTanggal.slice(0, 7);
  var sumMonthKey = (activeMonthKey && rekMonthKey && rekMonthKey < activeMonthKey)
    ? rekMonthKey
    : (activeMonthKey || rekMonthKey);

  var totalKasTercatat = 0;
  for (var i = 1; i < data.length; i++) {
    var method = String(data[i][6] || "").trim().toUpperCase();
    var txMonthKey = getTxMonthKeySheet(data[i][1], data[i][0]);
    if (method !== "DIBATALKAN" && method !== "REVISI METER" && method !== "REVISI PEMBAYARAN" &&
        (!sumMonthKey || txMonthKey === sumMonthKey)) {
      totalKasTercatat += Number(data[i][4]) || 0;
    }
  }
  
  var selisih = targetKas - totalKasTercatat;
  if (selisih === 0) {
    return { success: true, message: "Kas sudah seimbang sempurna pada Rp " + targetKas };
  }
  
  var rekStamp = rekTanggal.replace(/[-:]/g, "").replace(/\s+/, "-");
  noTransaksi = noTransaksi || "REKONSILIASI-" + rekStamp + "-" + Utilities.getUuid().slice(0, 8);
  sheetRiwayat.appendRow([
    noTransaksi,
    rekTanggal,
    "SYS",
    "Sistem Rekonsiliasi Kas",
    selisih,
    0,
    "PENYESUAIAN",
    (petugas || "Admin") + " (Penyesuaian kas: " + keterangan + ")"
  ]);
  sheetRiwayat.getRange(sheetRiwayat.getLastRow(), 2).setNumberFormat("@").setValue(rekTanggal);
  ensureReconciliationPaymentRow(ss, noTransaksi, rekTanggal, selisih, keterangan, false);
  
  SpreadsheetApp.flush();
  
  return {
    success: true,
    noTransaksi: noTransaksi,
    jumlahBayar: selisih,
    message: "Rekonsiliasi berhasil dicatat! Kas disesuaikan sebesar Rp " + selisih + " menuju Rp " + targetKas
  };
}

function ensureReconciliationPaymentRow(ss, noTransaksi, tanggal, jumlah, keterangan, isCancelled) {
  var sheetPembayaran = ss.getSheetByName("PEMBAYARAN");
  if (!sheetPembayaran) return;
  var rows = sheetPembayaran.getDataRange().getValues();
  for (var i = 1; i < rows.length; i++) {
    if (String(rows[i][0]).trim() === String(noTransaksi).trim()) return;
  }
  sheetPembayaran.appendRow([
    noTransaksi,
    tanggal,
    "SYS",
    "Sistem Rekonsiliasi Kas",
    0,
    jumlah,
    0,
    isCancelled ? "DIBATALKAN" : "PENYESUAIAN",
    isCancelled ? "Dibatalkan: " + keterangan : keterangan
  ]);
  sheetPembayaran.getRange(sheetPembayaran.getLastRow(), 2).setNumberFormat("@").setValue(tanggal);
}

function konfirmasiTutupPeriode() {
  var ui = SpreadsheetApp.getUi();
  var res = ui.alert(
    "⚠️ PERINGATAN TUTUP PERIODE BULANAN",
    "Apakah Anda yakin ingin melakukan pergantian periode bulanan?\n\n" +
    "- Meter Kini saat ini akan dijadikan Meter Awal bulan depan.\n" +
    "- Sisa tagihan belum lunas akan diakumulasikan menjadi Tunggakan.\n" +
    "- Sheet Input Meter akan direset untuk pencatatan periode baru.",
    ui.ButtonSet.YES_NO
  );
  
  if (res === ui.Button.YES) {
    eksekusiTutupPeriode();
    ui.alert("✅ Sukses Tutup Periode!", "Pergantian periode bulanan berhasil diselesaikan.", ui.ButtonSet.OK);
  }
}

function arsipkanPeriode(ss, periodeText) {
  // H3: bekukan INPUT METER & DATA PELANGGAN periode yang ditutup ke sheet arsip (nilai, bukan formula).
  // Idempoten: jika sheet arsip sudah ada, tidak dibuat ulang.
  var pairs = [
    ["INPUT METER", "ARSIP METER " + periodeText],
    ["DATA PELANGGAN", "ARSIP PELANGGAN " + periodeText]
  ];
  for (var p = 0; p < pairs.length; p++) {
    var src = ss.getSheetByName(pairs[p][0]);
    var arsipName = pairs[p][1].slice(0, 99);
    if (!src || ss.getSheetByName(arsipName)) continue;
    var copy = src.copyTo(ss);
    copy.setName(arsipName);
    var rng = copy.getDataRange();
    rng.setValues(rng.getValues());   // formula -> nilai
    copy.setTabColor("#64748b");
  }
}

function eksekusiTutupPeriode(expectedPeriod, requestedPeriod) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheetPelanggan = ss.getSheetByName("DATA PELANGGAN");
  var sheetInput = ss.getSheetByName("INPUT METER");
  var sheetSetting = ss.getSheetByName("SETTING");

  if (!sheetPelanggan || !sheetInput || !sheetSetting) {
    throw new Error("Sheet SETTING, DATA PELANGGAN, atau INPUT METER tidak ditemukan!");
  }
  var currentPeriod = formatPeriodeCode(sheetSetting.getRange("B3").getValue());
  if (expectedPeriod && currentPeriod !== formatPeriodeCode(expectedPeriod)) {
    if (requestedPeriod && currentPeriod === formatPeriodeCode(requestedPeriod)) return currentPeriod;
    throw new Error("Periode aktif berubah. Muat ulang data sebelum menutup periode.");
  }
  var nextPeriodeText = requestedPeriod
    ? formatPeriodeCode(requestedPeriod)
    : majukanSatuBulanCode(currentPeriod);
  if (nextPeriodeText !== majukanSatuBulanCode(currentPeriod)) {
    throw new Error("Periode baru harus merupakan bulan berikutnya.");
  }

  // H3: arsip SEBELUM data apa pun diubah
  arsipkanPeriode(ss, currentPeriod);

  var dataInput = sheetInput.getDataRange().getValues();
  var dataPelanggan = sheetPelanggan.getDataRange().getValues();

  var meterKiniMap = {};
  var sisaTagihanMap = {};
  var customerBalanceMap = {};
  for (var c = 1; c < dataPelanggan.length; c++) {
    var customerId = String(dataPelanggan[c][0] || "").trim();
    if (customerId) {
      customerBalanceMap[customerId] = {
        balance: Math.max(0, Number(dataPelanggan[c][3]) || 0),
        status: String(dataPelanggan[c][4] || "").trim().toUpperCase()
      };
    }
  }

  for (var i = 1; i < dataInput.length; i++) {
    var id = String(dataInput[i][0]).trim();
    var mKini = dataInput[i][3] !== "" ? Number(dataInput[i][3]) : NaN;
    if (id) {
      if (!isNaN(mKini) && mKini >= 0) meterKiniMap[id] = mKini;
      var cb = customerBalanceMap[id];
      if (cb) {
        sisaTagihanMap[id] = cb.balance > 0
          ? cb.balance
          : (cb.status === "BELUM LUNAS" ? Math.max(0, Number(dataInput[i][8]) || 0) : 0);
      }
    }
  }

  // M5: tulis DATA PELANGGAN sekali (batch), bukan per sel.
  // Urutan sengaja: pelanggan dulu -> kosongkan Meter Kini -> periode terakhir,
  // sehingga bila terhenti di tengah, percobaan ulang tetap aman (hasilnya sama).
  var n = dataPelanggan.length - 1;
  var debtById = {};
  if (n > 0) {
    var colMeterAwal = [];
    var colTunggakanStatus = [];
    for (var j = 1; j < dataPelanggan.length; j++) {
      var cId = String(dataPelanggan[j][0]).trim();
      var meterAwal = dataPelanggan[j][2];
      var tunggakan = dataPelanggan[j][3];
      if (cId) {
        if (meterKiniMap[cId] !== undefined) meterAwal = meterKiniMap[cId];
        if (sisaTagihanMap[cId] !== undefined) tunggakan = sisaTagihanMap[cId];
        var debt = Math.max(0, Number(tunggakan) || 0);
        debtById[cId] = debt;
        colMeterAwal.push([meterAwal]);
        colTunggakanStatus.push([tunggakan, debt > 0 ? "BELUM LUNAS" : "LUNAS"]);
      } else {
        colMeterAwal.push([meterAwal]);
        colTunggakanStatus.push([tunggakan, dataPelanggan[j][4]]);
      }
    }
    sheetPelanggan.getRange(2, 3, n, 1).setValues(colMeterAwal);
    sheetPelanggan.getRange(2, 4, n, 2).setValues(colTunggakanStatus);
  }

  // Kosongkan Meter Kini + perbarui Status (kolom J) dalam satu batch
  var m = dataInput.length - 1;
  if (m > 0) {
    sheetInput.getRange(2, 4, m, 1).clearContent();
    sheetInput.getRange(2, 11, m, 1).clearContent();
    var statusCol = [];
    for (var k = 1; k < dataInput.length; k++) {
      var sid = String(dataInput[k][0] || "").trim();
      statusCol.push([sid ? ((debtById[sid] || 0) > 0 ? "BELUM LUNAS" : "BELUM INPUT") : dataInput[k][9]]);
    }
    sheetInput.getRange(2, 10, m, 1).setValues(statusCol);
  }

  // Opsional: pulihkan formula kolom H. Gagal (mis. locale) tidak boleh menggagalkan rollover.
  try { pulihkanFormulaTunggakanLalu(sheetInput); } catch (errFormula) {}

  // Majukan SETTING!B3 TERAKHIR (penanda rollover selesai)
  sheetSetting.getRange("B3").setNumberFormat("@").setValue(nextPeriodeText);

  SpreadsheetApp.flush();
  return nextPeriodeText;
}

function formatPeriodeCode(val) {
  var bulanId = [
    "Januari", "Februari", "Maret", "April", "Mei", "Juni",
    "Juli", "Agustus", "September", "Oktober", "November", "Desember"
  ];
  if (!val) return "Desember 2026";
  if (Object.prototype.toString.call(val) === "[object Date]" && !isNaN(val.getTime())) {
    var ym = Utilities.formatDate(val, "GMT+7", "yyyy-MM").split("-");
    return (bulanId[parseInt(ym[1], 10) - 1] || ym[1]) + " " + ym[0];
  }
  var str = String(val).trim();
  var stripped = str.replace(/\s*\([^)]*\)\s*$/, "").trim();
  if (/^\d{4}-\d{2}-\d{2}T/.test(stripped) || /\b(GMT|UTC)\b/i.test(stripped) || /^[A-Za-z]{3}\s+[A-Za-z]{3}\s+\d{1,2}\s+\d{4}/.test(stripped)) {
    var parsed = new Date(stripped);
    if (!isNaN(parsed.getTime())) {
      var ymIso = Utilities.formatDate(parsed, "GMT+7", "yyyy-MM").split("-");
      return (bulanId[parseInt(ymIso[1], 10) - 1] || ymIso[1]) + " " + ymIso[0];
    }
  }
  return str;
}

function majukanSatuBulanCode(periodeText) {
  var bulanId = [
    "Januari", "Februari", "Maret", "April", "Mei", "Juni",
    "Juli", "Agustus", "September", "Oktober", "November", "Desember"
  ];
  var parts = String(periodeText || "").trim().split(/\s+/);
  if (parts.length >= 2) {
    var mName = parts[0].toLowerCase();
    var yearNum = parseInt(parts[parts.length - 1], 10);
    var mIdx = -1;
    for (var i = 0; i < bulanId.length; i++) {
      if (bulanId[i].toLowerCase() === mName) {
        mIdx = i;
        break;
      }
    }
    if (mIdx >= 0 && !isNaN(yearNum)) {
      var nextIdx = (mIdx + 1) % 12;
      var nextYear = mIdx === 11 ? yearNum + 1 : yearNum;
      return bulanId[nextIdx] + " " + nextYear;
    }
  }
  return periodeText;
}

function sinkronkanSemuaData() {
  SpreadsheetApp.flush();
  SpreadsheetApp.getUi().alert("✅ Data telah berhasil disinkronkan!");
}

function dialogInputMeter() {
  var ui = SpreadsheetApp.getUi();
  var resId = ui.prompt("📟 Input Meter Air", "Masukkan ID Pelanggan (contoh: A001):", ui.ButtonSet.OK_CANCEL);
  if (resId.getSelectedButton() !== ui.Button.OK) return;
  var id = resId.getResponseText().trim().toUpperCase();
  
  var resMeter = ui.prompt("📟 Input Meter Air", "Masukkan Angka Meter Kini untuk " + id + ":", ui.ButtonSet.OK_CANCEL);
  if (resMeter.getSelectedButton() !== ui.Button.OK) return;
  var mKini = Number(resMeter.getResponseText().trim());
  
  try {
    var r = catatMeterPelanggan(id, mKini, "Admin Sheet");
    ui.alert("✅ Sukses!", r.pesan, ui.ButtonSet.OK);
  } catch(e) {
    ui.alert("❌ Gagal", e.message, ui.ButtonSet.OK);
  }
}

function dialogRevisiMeter() {
  var ui = SpreadsheetApp.getUi();
  var resId = ui.prompt("✏️ Revisi Catatan Meter", "Masukkan ID Pelanggan yang ingin direvisi (contoh: A001):", ui.ButtonSet.OK_CANCEL);
  if (resId.getSelectedButton() !== ui.Button.OK) return;
  var id = resId.getResponseText().trim().toUpperCase();
  
  var resMeter = ui.prompt("✏️ Revisi Catatan Meter", "Masukkan Angka Meter Baru yang benar untuk " + id + ":", ui.ButtonSet.OK_CANCEL);
  if (resMeter.getSelectedButton() !== ui.Button.OK) return;
  var mBaru = Number(resMeter.getResponseText().trim());
  
  var resAlasan = ui.prompt("✏️ Alasan Revisi", "Masukkan alasan perubahan:", ui.ButtonSet.OK_CANCEL);
  var alasan = resAlasan.getResponseText().trim();
  
  try {
    var r = revisiMeterPelanggan(id, mBaru, alasan, "Admin Sheet");
    ui.alert("✅ Berhasil!", r.message, ui.ButtonSet.OK);
  } catch(e) {
    ui.alert("❌ Gagal", e.message, ui.ButtonSet.OK);
  }
}

function dialogBatalCatatMeter() {
  var ui = SpreadsheetApp.getUi();
  var resId = ui.prompt("↩️ Batalkan Catatan Meter", "Masukkan ID Pelanggan yang catatannya ingin dibatalkan:", ui.ButtonSet.OK_CANCEL);
  if (resId.getSelectedButton() !== ui.Button.OK) return;
  var id = resId.getResponseText().trim().toUpperCase();
  
  try {
    var r = batalCatatMeter(id, "Batal catat via menu sheet");
    ui.alert("✅ Berhasil!", r.message, ui.ButtonSet.OK);
  } catch(e) {
    ui.alert("❌ Gagal", e.message, ui.ButtonSet.OK);
  }
}

function dialogPembayaran() {
  var ui = SpreadsheetApp.getUi();
  var resId = ui.prompt("💳 Pembayaran Kas Air", "Masukkan ID Pelanggan (contoh: A001):", ui.ButtonSet.OK_CANCEL);
  if (resId.getSelectedButton() !== ui.Button.OK) return;
  var id = resId.getResponseText().trim().toUpperCase();
  
  var resBayar = ui.prompt("💳 Pembayaran Kas Air", "Masukkan Jumlah Pembayaran (Rp):", ui.ButtonSet.OK_CANCEL);
  if (resBayar.getSelectedButton() !== ui.Button.OK) return;
  var bayar = Number(resBayar.getResponseText().trim().replace(/[^0-9]/g, ""));
  
  try {
    var r = prosesPembayaran(id, bayar, "Tunai", "Admin Kasir", "Pembayaran via menu");
    ui.alert("✅ Pembayaran Berhasil!", "Pelanggan: " + r.nama + "\nJumlah: Rp " + r.jumlahBayar.toLocaleString() + "\nSisa Tunggakan: Rp " + r.sisaTunggakan.toLocaleString() + "\nStatus: " + r.statusPembayaran, ui.ButtonSet.OK);
  } catch(e) {
    ui.alert("❌ Gagal", e.message, ui.ButtonSet.OK);
  }
}

function dialogRevisiPembayaran() {
  var ui = SpreadsheetApp.getUi();
  var resTx = ui.prompt("📝 Batalkan Transaksi Pembayaran", "Masukkan No Transaksi yang akan dibatalkan (contoh: TRX-20260101-000001):", ui.ButtonSet.OK_CANCEL);
  if (resTx.getSelectedButton() !== ui.Button.OK) return;
  var noTx = resTx.getResponseText().trim();
  
  var resAlasan = ui.prompt("📝 Alasan Pembatalan", "Masukkan alasan pembatalan:", ui.ButtonSet.OK_CANCEL);
  var alasan = resAlasan.getResponseText().trim();
  
  try {
    var r = batalkanPembayaran(noTx, alasan);
    ui.alert("✅ Sukses!", r.message, ui.ButtonSet.OK);
  } catch(e) {
    ui.alert("❌ Gagal", e.message, ui.ButtonSet.OK);
  }
}

function dialogRekonsiliasiKas() {
  var ui = SpreadsheetApp.getUi();
  var resKas = ui.prompt("⚖️ Rekonsiliasi Kas Aktual", "Masukkan total uang tunai fisik yang ada di kasir (contoh: 1754000):", ui.ButtonSet.OK_CANCEL);
  if (resKas.getSelectedButton() !== ui.Button.OK) return;
  var target = Number(resKas.getResponseText().trim().replace(/[^0-9]/g, ""));
  
  try {
    var r = rekonsiliasiKas(target, "Penyesuaian kas fisik", "Admin Kasir");
    ui.alert("✅ Rekonsiliasi Selesai", r.message, ui.ButtonSet.OK);
  } catch(e) {
    ui.alert("❌ Gagal", e.message, ui.ButtonSet.OK);
  }
}

/**
 * OPSIONAL (disarankan): panggil di akhir eksekusiTutupPeriode(), sebelum
 * SpreadsheetApp.flush(), agar kolom H kembali menjadi formula setiap awal periode.
 * Pemisah ';' mengikuti locale Indonesia, sama seperti Setup.gs.
 */
function pulihkanFormulaTunggakanLalu(sheetInput) {
  var last = sheetInput.getLastRow();
  if (last < 2) return;
  var formulas = [];
  for (var r = 2; r <= last; r++) {
    formulas.push([
      "=IFERROR(VLOOKUP(A" + r + ";'DATA PELANGGAN'!$A$2:$E;4;FALSE); 0)"
    ]);
  }
  sheetInput.getRange(2, 8, formulas.length, 1).setFormulas(formulas);
}
