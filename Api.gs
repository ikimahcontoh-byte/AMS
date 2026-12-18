/**
 * ====================================================================
 * 💧 AIR Management System - File: Api.gs
 * ====================================================================
 * Google Apps Script Web App REST API:
 * Menghubungkan Google Spreadsheet secara langsung dengan Aplikasi Web
 * dan HP Android secara aman melalui permintaan HTTP GET & POST,
 * dilengkapi autentikasi Username/Password (Sheet USERS), Token Sesi,
 * dan Hak Akses (Role: admin vs petugas).
 *
 * Cara Deploy sebagai Web App:
 * 1. Di editor Apps Script, klik tombol biru 'Terapkan' (Deploy) > 'Penerapan baru'.
 * 2. Pilih jenis 'Aplikasi Web' (Web app).
 * 3. Jalankan sebagai: 'Saya' (Me).
 * 4. Siapa yang memiliki akses: 'Siapa saja' (Anyone).
 * 5. Klik 'Terapkan' dan salin URL Web App yang didapat ke menu Pengaturan Sistem!
 * ====================================================================
 */

var SESSION_TTL_SECONDS = 86400; // Sesi berlaku 24 jam
var USER_ACTIVITY_CACHE_TTL_SECONDS = 180; // Tulis LAST_ACTIVE ke sheet maksimal 1x per 3 menit
var LOGIN_MAX_FAILED_ATTEMPTS = 5;
var LOGIN_LOCKOUT_SECONDS = 180; // 3 menit
var MAX_DRIVE_BACKUPS = 5;

function doGet(e) {
  var action = (e && e.parameter && e.parameter.action) || "getAllData";
  var periodeParam = (e && e.parameter && (e.parameter.periode || e.parameter.month || e.parameter.bulan)) || "";
  var token = (e && e.parameter && e.parameter.token) || "";
  
  try {
    var result = {};
    if (action === "ping") {
      result = { status: "success", message: "AIR Management System API aktif." };
    } else if (action === "getUsers") {
      var authAdmin = requireAuth(token, "admin");
      if (!authAdmin.ok) {
        result = authAdmin.response;
      } else {
        result = ambilDaftarUsers();
      }
    } else if (
      action === "getAllData" ||
      action === "getTransactions" ||
      action === "getCustomers" ||
      action === "getSettings"
    ) {
      var authGet = requireAuth(token);
      if (!authGet.ok) {
        result = authGet.response;
      } else if (action === "getAllData") {
        result = ambilSemuaData(periodeParam);
      } else if (action === "getTransactions") {
        result = ambilTransaksiPerBulan(periodeParam);
      } else if (action === "getCustomers") {
        result = ambilDataPelanggan();
      } else {
        result = ambilSettings();
      }
    } else {
      result = { status: "error", message: "Action tidak dikenal: " + action };
    }
    
    return ContentService.createTextOutput(JSON.stringify(result))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService.createTextOutput(JSON.stringify({
      status: "error",
      message: err.toString()
    })).setMimeType(ContentService.MimeType.JSON);
  }
}

function doPost(e) {
  var contents = (e && e.postData && e.postData.contents) ? e.postData.contents : "{}";
  var data;
  try {
    data = JSON.parse(contents);
  } catch (parseErr) {
    return ContentService.createTextOutput(JSON.stringify({
      success: false,
      status: "error",
      message: "Format JSON tidak valid."
    })).setMimeType(ContentService.MimeType.JSON);
  }

  var action = data.action;
  var token = data.token || (e && e.parameter && e.parameter.token) || "";

  // H7 (Tanpa kunci login 15 menit): tolak request tanpa sesi valid SEBELUM antre LockService
  if (action !== "login" && action !== "logout" && !getSessionByToken(token)) {
    return ContentService.createTextOutput(JSON.stringify({
      success: false,
      status: "error",
      authRequired: true,
      message: "Sesi login tidak valid atau telah berakhir. Silakan login kembali."
    })).setMimeType(ContentService.MimeType.JSON);
  }

  // Tolak percobaan login yang sedang dalam masa lockout SEBELUM antre LockService
  if (action === "login") {
    var preLockStatus = isLoginRateLimited_(data && data.username);
    if (preLockStatus.limited) {
      return ContentService.createTextOutput(JSON.stringify({
        success: false,
        status: "error",
        rateLimited: true,
        message: "Terlalu banyak percobaan login gagal. Coba lagi dalam " + preLockStatus.waitMinutes + " menit."
      })).setMimeType(ContentService.MimeType.JSON);
    }
  }

  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);
  } catch (lockErr) {
    return ContentService.createTextOutput(JSON.stringify({
      success: false,
      status: "error",
      retryable: true,
      message: "Server sedang sibuk. Coba lagi sesaat."
    })).setMimeType(ContentService.MimeType.JSON);
  }

  try {
    var res = {};
    
    if (action === "login") {
      res = loginUserApi(data.username, data.password);
    } else if (action === "logout") {
      var logoutSession = getSessionByToken(token);
      try {
        if (logoutSession && logoutSession.username) {
          setUserOffline(logoutSession.username);
          clearUserActivityCache_(logoutSession.username);
        }
      } finally {
        revokeSessionToken(token);
      }
      res = { success: true, status: "success", message: "Logout berhasil." };
    } else if (action === "getUsers") {
      var authUsers = requireAuth(token, "admin");
      res = authUsers.ok ? ambilDaftarUsers() : authUsers.response;
    } else if (action === "addUser") {
      var authAddUser = requireAuth(token, "admin");
      res = authAddUser.ok ? tambahUserBaru(data) : authAddUser.response;
    } else if (action === "updateUser") {
      var authUpdateUser = requireAuth(token, "admin");
      res = authUpdateUser.ok ? updateUserApi(data, authUpdateUser.session) : authUpdateUser.response;
    } else if (action === "deleteUser") {
      var authDeleteUser = requireAuth(token, "admin");
      res = authDeleteUser.ok ? deleteUserApi(data, authDeleteUser.session) : authDeleteUser.response;
    } else if (action === "forceLogoutUser") {
      var authForceLogout = requireAuth(token, "admin");
      res = authForceLogout.ok ? forceLogoutUserApi_(data, authForceLogout.session) : authForceLogout.response;
    } else if (action === "addCustomer") {
      var authAddCustomer = requireAuth(token, "admin");
      res = authAddCustomer.ok ? addCustomerApi(data) : authAddCustomer.response;
    } else if (action === "deleteCustomer") {
      var authDeleteCustomer = requireAuth(token, "admin");
      res = authDeleteCustomer.ok ? deleteCustomerApi(data) : authDeleteCustomer.response;
    } else if (action === "updateCustomer") {
      var authUpdateCustomer = requireAuth(token, "admin");
      res = authUpdateCustomer.ok ? updateCustomerApi(data) : authUpdateCustomer.response;
    } else if (action === "getAllData") {
      var authAll = requireAuth(token);
      res = authAll.ok ? ambilSemuaData(data.periode || "") : authAll.response;
    } else if (action === "getTransactions") {
      var authTx = requireAuth(token);
      res = authTx.ok ? ambilTransaksiPerBulan(data.periode || "") : authTx.response;
    } else if (action === "saveMeter") {
      var authMeter = requireAuth(token);
      if (!authMeter.ok) {
        res = authMeter.response;
      } else {
        var periodeMismatch = cekPeriodeSesuaiServer(data.periode);
        if (periodeMismatch) {
          res = periodeMismatch;
        } else {
          // M1: identitas dari sesi, bukan dari klien
          res = catatMeterPelanggan(data.id, Number(data.meterKini), authMeter.session.namaLengkap || "Petugas Web", data.fotoMeter);
        }
      }
    } else if (action === "processPayment") {
      var authPay = requireAuth(token);
      if (!authPay.ok) {
        res = authPay.response;
      } else {
        res = prosesPembayaran(
          data.idPelanggan,
          Number(data.jumlahBayar),
          data.metode || "Tunai",
          authPay.session.namaLengkap || "Kasir Web",   // M1: identitas dari sesi
          data.keterangan || "",
          data.noTransaksi,
          data.clientTs                                 // H5: tanggal asli saat offline
        );
      }
    } else if (action === "revisePayment") {
      var authRevPay = requireAuth(token, "admin");
      res = authRevPay.ok
        ? revisiPembayaranApi(data, authRevPay.session)
        : authRevPay.response;
    } else if (action === "reviseMeter") {
      var authRev = requireAuth(token, "admin");
      if (!authRev.ok) {
        res = authRev.response;
      } else {
        var targetMeterBaru = data.meterKiniBaru !== undefined ? data.meterKiniBaru : data.meterKini;
        res = revisiMeterPelanggan(
          data.id,
          Number(targetMeterBaru),
          data.alasan || data.reason || "",
          authRev.session.namaLengkap || data.petugas || "Admin Web",
          data.meterLalu,
          data.actionId,
          data.fotoMeter
        );
      }
    } else if (action === "resetMeter") {
      var authReset = requireAuth(token, "admin");
      res = authReset.ok
        ? batalCatatMeter(data.id, data.alasan || data.reason || "")
        : authReset.response;
    } else if (action === "cancelPayment") {
      var authCancel = requireAuth(token, "admin");
      res = authCancel.ok
        ? batalkanPembayaran(data.noTransaksi, data.alasan || data.reason || "")
        : authCancel.response;
    } else if (action === "reconcileCash") {
      var authRekon = requireAuth(token, "admin");
      res = authRekon.ok
        ? rekonsiliasiKas(Number(data.targetKas), data.keterangan || "", authRekon.session.namaLengkap || data.petugas || "Admin", data.noTransaksi, data.clientTs)
        : authRekon.response;
    } else if (action === "updateSettings") {
      var authSet = requireAuth(token, "admin");
      res = authSet.ok ? updateSettingsApi(data.settings || data) : authSet.response;
    } else if (action === "rolloverPeriod") {
      var authRoll = requireAuth(token, "admin");
      if (!authRoll.ok) {
        res = authRoll.response;
      } else {
        var settingSheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName("SETTING");
        if (!settingSheet || !data.periodeSebelum || !data.periodeBaru) {
          res = { success: false, status: "error", message: "Periode sumber dan tujuan wajib disertakan." };
        } else {
        var currentPeriod = formatPeriodeSheet(settingSheet.getRange("B3").getValue());
        var expectedPeriod = formatPeriodeSheet(data.periodeSebelum);
        var newPeriod = formatPeriodeSheet(data.periodeBaru);
        if (currentPeriod === newPeriod) {
          res = { success: true, alreadyProcessed: true, periodeAktif: currentPeriod, message: "Periode sudah ditutup sebelumnya." };
        } else if (currentPeriod !== expectedPeriod) {
          res = { success: false, status: "error", message: "Periode aktif berubah. Muat ulang data sebelum menutup periode." };
        } else if (newPeriod !== majukanSatuBulanCode(currentPeriod)) {
          res = { success: false, status: "error", message: "Periode baru harus merupakan bulan berikutnya." };
        } else {
          eksekusiTutupPeriode(expectedPeriod, newPeriod);
          res = { success: true, periodeAktif: newPeriod, message: "Periode berhasil ditutup!" };
        }
        }
      }
    } else if (action === "syncAllData" || action === "syncDatabase") {
      var authSync = requireAuth(token, "admin");
      res = authSync.ok ? sinkronkanSemuaDataDariApp(data) : authSync.response;
    } else {
      res = { success: false, status: "error", message: "Action POST tidak valid: " + action };
    }

    var writeActions = [
      "addCustomer",
      "updateCustomer",
      "deleteCustomer",
      "saveMeter",
      "reviseMeter",
      "resetMeter",
      "processPayment",
      "revisePayment",
      "cancelPayment",
      "reconcileCash",
      "updateSettings",
      "rolloverPeriod",
      "syncAllData",
      "syncDatabase"
    ];
    if (writeActions.indexOf(action) !== -1 && res && res.success !== false) {
      clearAllDataCache_();
    }
    
    return ContentService.createTextOutput(JSON.stringify(res))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService.createTextOutput(JSON.stringify({
      success: false,
      status: "error",
      message: err.toString()
    })).setMimeType(ContentService.MimeType.JSON);
  } finally {
    lock.releaseLock();
  }
}


// H5: meter yang diantrekan di periode lama tidak boleh masuk ke periode baru
function cekPeriodeSesuaiServer(periodeKlien) {
  if (!periodeKlien) return null;   // klien lama tanpa periode: lewati (kompatibel)
  var sheetSetting = SpreadsheetApp.getActiveSpreadsheet().getSheetByName("SETTING");
  if (!sheetSetting) return null;
  var aktif = formatPeriodeSheet(sheetSetting.getRange("B3").getValue());
  var dariKlien = formatPeriodeSheet(periodeKlien);
  if (aktif === dariKlien) return null;
  return {
    success: false,
    status: "error",
    periodeMismatch: true,
    message: "Periode perangkat (" + dariKlien + ") berbeda dengan server (" + aktif + "). Tarik data lalu catat ulang."
  };
}

// -------------------------------------------------------------
// AUTENTIKASI, TOKEN SESI, & MANAJEMEN PENGGUNA (SHEET USERS)
// -------------------------------------------------------------

function ensureUsersSheet(ss) {
  var sheet = ss.getSheetByName("USERS");
  if (!sheet) {
    sheet = ss.insertSheet("USERS");
    sheet.getRange("A1:F1").setValues([["ID", "Username", "Password", "Role", "Nama Lengkap", "LAST_ACTIVE"]])
      .setFontWeight("bold")
      .setBackground("#0f172a")
      .setFontColor("#38bdf8")
      .setHorizontalAlignment("center");
    sheet.getRange("A2:F100").setNumberFormat("@");
    sheet.setColumnWidth(1, 90);
    sheet.setColumnWidth(2, 180);
    sheet.setColumnWidth(3, 260);
    sheet.setColumnWidth(4, 120);
    sheet.setColumnWidth(5, 220);
    sheet.setColumnWidth(6, 180);
  } else {
    sheet.getRange("F1").setValue("LAST_ACTIVE")
      .setFontWeight("bold")
      .setBackground("#0f172a")
      .setFontColor("#38bdf8")
      .setHorizontalAlignment("center");
    sheet.getRange("F2:F100").setNumberFormat("@");
    sheet.setColumnWidth(6, 180);
  }
  return sheet;
}

function cacheKeyHash_(value) {
  return hashPasswordGas(String(value || "").trim().toLowerCase()).slice(7, 39);
}

function clearUserActivityCache_(username) {
  var cleanUsername = String(username || "").trim().toLowerCase();
  if (!cleanUsername) return;
  try {
    CacheService.getScriptCache().remove("AIR_ACT_" + cacheKeyHash_(cleanUsername));
  } catch (e) {}
}

function touchUserActivity(username, forceWrite) {
  var cleanUsername = String(username || "").trim().toLowerCase();
  if (!cleanUsername) return "";
  var cacheKey = "AIR_ACT_" + cacheKeyHash_(cleanUsername);
  if (!forceWrite) {
    try {
      var cached = CacheService.getScriptCache().get(cacheKey);
      if (cached) return cached;
    } catch (eCacheGet) {}
  }
  var sheetUsers = ensureUsersSheet(SpreadsheetApp.getActiveSpreadsheet());
  var rows = sheetUsers.getDataRange().getValues();
  var lastActive = Utilities.formatDate(new Date(), "Asia/Jakarta", "yyyy-MM-dd'T'HH:mm:ss'+07:00'");
  for (var i = 1; i < rows.length; i++) {
    if (String(rows[i][1] || "").trim().toLowerCase() === cleanUsername) {
      sheetUsers.getRange(i + 1, 6).setNumberFormat("@").setValue(lastActive);
      try {
        CacheService.getScriptCache().put(cacheKey, lastActive, USER_ACTIVITY_CACHE_TTL_SECONDS);
      } catch (eCachePut) {}
      return lastActive;
    }
  }
  return "";
}

function hashPasswordGas(rawPassword) {
  var digest = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256,
    String(rawPassword || ""),
    Utilities.Charset.UTF_8
  );
  var hex = digest.map(function(b) {
    var v = (b < 0 ? b + 256 : b).toString(16);
    return v.length === 1 ? "0" + v : v;
  }).join("");
  return "sha256:" + hex;
}

function constantTimeEquals_(a, b) {
  var strA = String(a || "");
  var strB = String(b || "");
  var diff = strA.length ^ strB.length;
  var len = Math.max(strA.length, strB.length);
  for (var i = 0; i < len; i++) {
    diff |= (strA.charCodeAt(i) || 0) ^ (strB.charCodeAt(i) || 0);
  }
  return diff === 0;
}

function verifyPasswordGas(inputPassword, storedCellValue) {
  var stored = String(storedCellValue || "").trim();
  var candidate = String(inputPassword || "");
  if (!stored || !candidate) return false;
  if (stored.indexOf("sha256:") === 0) {
    return constantTimeEquals_(hashPasswordGas(candidate), stored);
  }
  return constantTimeEquals_(candidate, stored);
}

function getLoginFailState_(cache, failKey) {
  try {
    var raw = cache.get(failKey);
    if (!raw) return { count: 0, expiresAt: 0 };
    var parsed = JSON.parse(raw);
    if (parsed && typeof parsed.count === "number" && parsed.expiresAt > Date.now()) {
      return parsed;
    }
  } catch (e) {}
  return { count: 0, expiresAt: 0 };
}

function isLoginRateLimited_(usernameInput) {
  var username = String(usernameInput || "").trim();
  if (!username) return { limited: false, waitMinutes: 0 };
  try {
    var cache = CacheService.getScriptCache();
    var failKey = "AIR_LOGIN_FAIL_" + cacheKeyHash_(username);
    var failState = getLoginFailState_(cache, failKey);
    if (failState.count >= LOGIN_MAX_FAILED_ATTEMPTS) {
      var waitMinutes = Math.max(1, Math.ceil((failState.expiresAt - Date.now()) / 60000));
      return { limited: true, waitMinutes: waitMinutes };
    }
  } catch (e) {}
  return { limited: false, waitMinutes: 0 };
}

function recordLoginFailure_(cache, failKey) {
  try {
    var nowMs = Date.now();
    var state = getLoginFailState_(cache, failKey);
    var nextCount = state.count + 1;
    var expiresAt = state.expiresAt > nowMs ? state.expiresAt : (nowMs + LOGIN_LOCKOUT_SECONDS * 1000);
    if (nextCount >= LOGIN_MAX_FAILED_ATTEMPTS) {
      expiresAt = nowMs + LOGIN_LOCKOUT_SECONDS * 1000;
    }
    var ttl = Math.max(1, Math.ceil((expiresAt - nowMs) / 1000));
    cache.put(failKey, JSON.stringify({ count: nextCount, expiresAt: expiresAt }), ttl);
    return nextCount;
  } catch (e) {
    return 0;
  }
}

function loginUserApi(usernameInput, passwordInput) {
  var username = String(usernameInput || "").trim();
  var password = String(passwordInput || "");
  if (!username || !password) {
    return {
      success: false,
      status: "error",
      message: "Username dan password wajib diisi."
    };
  }

  var cache = CacheService.getScriptCache();
  var failKey = "AIR_LOGIN_FAIL_" + cacheKeyHash_(username);
  var lockoutMinutes = Math.max(1, Math.ceil(LOGIN_LOCKOUT_SECONDS / 60));
  var lockStatus = isLoginRateLimited_(username);
  if (lockStatus.limited) {
    return {
      success: false,
      status: "error",
      rateLimited: true,
      message: "Terlalu banyak percobaan login gagal. Coba lagi dalam " + lockStatus.waitMinutes + " menit."
    };
  }

  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheetUsers = ensureUsersSheet(ss);
  var rows = sheetUsers.getDataRange().getValues();

  for (var i = 1; i < rows.length; i++) {
    var rowUser = String(rows[i][1] || "").trim();
    if (rowUser && rowUser.toLowerCase() === username.toLowerCase()) {
      var storedPass = rows[i][2];
      if (!verifyPasswordGas(password, storedPass)) {
        var failCount = recordLoginFailure_(cache, failKey);
        return {
          success: false,
          status: "error",
          rateLimited: failCount >= LOGIN_MAX_FAILED_ATTEMPTS,
          message: failCount >= LOGIN_MAX_FAILED_ATTEMPTS
            ? "Terlalu banyak percobaan login gagal. Coba lagi dalam " + lockoutMinutes + " menit."
            : "Username atau password salah."
        };
      }

      try {
        cache.remove(failKey);
      } catch (eClearFail) {}

      // Otomatis tingkatkan password plaintext lama ke format sha256: saat login berhasil
      var storedStr = String(storedPass || "").trim();
      if (storedStr && storedStr.indexOf("sha256:") !== 0) {
        sheetUsers.getRange(i + 1, 3).setNumberFormat("@").setValue(hashPasswordGas(password));
      }

      var roleRaw = String(rows[i][3] || "petugas").trim().toLowerCase();
      var role = roleRaw === "admin" ? "admin" : "petugas";
      var userObj = {
        id: String(rows[i][0] || ("U" + ("00" + i).slice(-3))),
        username: rowUser,
        role: role,
        namaLengkap: String(rows[i][4] || rowUser)
      };
      userObj.lastActive = touchUserActivity(rowUser, true);
      SpreadsheetApp.flush();

      var token = createSessionToken(userObj);
      return {
        success: true,
        status: "success",
        token: token,
        user: userObj
      };
    }
  }

  var unknownFailCount = recordLoginFailure_(cache, failKey);
  return {
    success: false,
    status: "error",
    rateLimited: unknownFailCount >= LOGIN_MAX_FAILED_ATTEMPTS,
    message: unknownFailCount >= LOGIN_MAX_FAILED_ATTEMPTS
      ? "Terlalu banyak percobaan login gagal. Coba lagi dalam " + lockoutMinutes + " menit."
      : "Username atau password salah."
  };
}

function createSessionToken(userObj) {
  var token = Utilities.getUuid();
  var expiresAt = Date.now() + SESSION_TTL_SECONDS * 1000;
  var sessionPayload = {
    id: userObj.id,
    username: userObj.username,
    role: userObj.role,
    namaLengkap: userObj.namaLengkap,
    expiresAt: expiresAt
  };

  try {
    CacheService.getScriptCache().put("AIR_SES_" + token, JSON.stringify(sessionPayload), SESSION_TTL_SECONDS);
  } catch (e) {}

  try {
    var props = PropertiesService.getScriptProperties();
    var rawMap = props.getProperty("AIR_SESSION_INDEX");
    var map = rawMap ? JSON.parse(rawMap) : {};
    var now = Date.now();
    var keys = Object.keys(map);
    for (var i = 0; i < keys.length; i++) {
      if (!map[keys[i]] || map[keys[i]].expiresAt <= now) {
        delete map[keys[i]];
      }
    }
    var remaining = Object.keys(map);
    if (remaining.length >= 25) {
      delete map[remaining[0]];
    }
    map[token] = sessionPayload;
    props.setProperty("AIR_SESSION_INDEX", JSON.stringify(map));
  } catch (e) {}

  return token;
}

function getSessionByToken(token) {
  var cleanToken = String(token || "").trim();
  if (!cleanToken) return null;

  try {
    var cached = CacheService.getScriptCache().get("AIR_SES_" + cleanToken);
    if (cached) {
      var parsedCache = JSON.parse(cached);
      if (parsedCache && parsedCache.expiresAt > Date.now()) {
        return parsedCache;
      }
    }
  } catch (e) {}

  try {
    var rawMap = PropertiesService.getScriptProperties().getProperty("AIR_SESSION_INDEX");
    if (rawMap) {
      var map = JSON.parse(rawMap);
      var ses = map[cleanToken];
      if (ses && ses.expiresAt > Date.now()) {
        try {
          CacheService.getScriptCache().put("AIR_SES_" + cleanToken, JSON.stringify(ses), SESSION_TTL_SECONDS);
        } catch (errCache) {}
        return ses;
      }
    }
  } catch (e) {}

  return null;
}

function revokeSessionToken(token) {
  var cleanToken = String(token || "").trim();
  if (!cleanToken) return;
  try {
    CacheService.getScriptCache().remove("AIR_SES_" + cleanToken);
  } catch (e) {}
  try {
    var props = PropertiesService.getScriptProperties();
    var rawMap = props.getProperty("AIR_SESSION_INDEX");
    if (rawMap) {
      var map = JSON.parse(rawMap);
      if (map[cleanToken]) {
        delete map[cleanToken];
        props.setProperty("AIR_SESSION_INDEX", JSON.stringify(map));
      }
    }
  } catch (e) {}
}

function requireAuth(token, requiredRole) {
  var session = getSessionByToken(token);
  if (!session) {
    return {
      ok: false,
      response: {
        status: "error",
        success: false,
        authRequired: true,
        message: "Sesi login tidak valid atau telah berakhir. Silakan login kembali."
      }
    };
  }
  if (requiredRole && String(session.role).toLowerCase() !== String(requiredRole).toLowerCase()) {
    return {
      ok: false,
      response: {
        status: "error",
        success: false,
        forbidden: true,
        message: "Akses ditolak. Fitur ini hanya dapat dijalankan oleh Admin."
      }
    };
  }
  return { ok: true, session: session, lastActive: touchUserActivity(session.username) };
}

function ambilDaftarUsers() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheetUsers = ensureUsersSheet(ss);
  var rows = sheetUsers.getDataRange().getValues();
  var users = [];
  for (var i = 1; i < rows.length; i++) {
    if (rows[i][0] || rows[i][1]) {
      var roleRaw = String(rows[i][3] || "petugas").trim().toLowerCase();
      users.push({
        id: String(rows[i][0] || ("U" + ("00" + i).slice(-3))),
        username: String(rows[i][1] || ""),
        role: roleRaw === "admin" ? "admin" : "petugas",
        namaLengkap: String(rows[i][4] || rows[i][1] || ""),
        lastActive: rows[i][5] instanceof Date
          ? Utilities.formatDate(rows[i][5], "Asia/Jakarta", "yyyy-MM-dd'T'HH:mm:ss'+07:00'")
          : String(rows[i][5] || "")
      });
    }
  }
  return {
    success: true,
    status: "success",
    users: users
  };
}

function tambahUserBaru(data) {
  var username = String(data.username || "").trim();
  var password = String(data.password || "");
  var namaLengkap = String(data.namaLengkap || "").trim();
  var roleRaw = String(data.role || "petugas").trim().toLowerCase();
  var role = roleRaw === "admin" ? "admin" : "petugas";

  if (!username || !password || !namaLengkap) {
    return {
      success: false,
      status: "error",
      message: "Username, password, dan nama lengkap wajib diisi."
    };
  }
  if (password.length < 4) {
    return {
      success: false,
      status: "error",
      message: "Password minimal 4 karakter."
    };
  }

  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheetUsers = ensureUsersSheet(ss);
  var rows = sheetUsers.getDataRange().getValues();
  var maxNum = 0;

  for (var i = 1; i < rows.length; i++) {
    var existingId = String(rows[i][0] || "");
    var matchNum = existingId.match(/\d+/);
    if (matchNum) {
      var n = parseInt(matchNum[0], 10);
      if (n > maxNum) maxNum = n;
    }
    var existingUsername = String(rows[i][1] || "").trim().toLowerCase();
    if (existingUsername && existingUsername === username.toLowerCase()) {
      return {
        success: false,
        status: "error",
        message: "Username '" + username + "' sudah digunakan."
      };
    }
  }

  var newId = "U" + ("000" + (maxNum + 1)).slice(-3);
  var hashedPass = hashPasswordGas(password);
  var nextRow = sheetUsers.getLastRow() + 1;
  sheetUsers.getRange(nextRow, 1, 1, 6).setNumberFormat("@").setValues([[
    newId,
    username,
    hashedPass,
    role,
    namaLengkap,
    ""
  ]]);
  SpreadsheetApp.flush();

  return {
    success: true,
    status: "success",
    message: "Pengguna '" + username + "' berhasil ditambahkan.",
    user: {
      id: newId,
      username: username,
      role: role,
      namaLengkap: namaLengkap,
      lastActive: ""
    }
  };
}

function revokeSessionsForUsername(username) {
  var targetUsername = String(username || "").trim().toLowerCase();
  if (!targetUsername) return;
  try {
    var props = PropertiesService.getScriptProperties();
    var rawMap = props.getProperty("AIR_SESSION_INDEX");
    if (!rawMap) return;
    var map = JSON.parse(rawMap);
    var keys = Object.keys(map);
    var changed = false;
    for (var i = 0; i < keys.length; i++) {
      var ses = map[keys[i]];
      if (ses && String(ses.username || "").trim().toLowerCase() === targetUsername) {
        try {
          CacheService.getScriptCache().remove("AIR_SES_" + keys[i]);
        } catch (errCache) {}
        delete map[keys[i]];
        changed = true;
      }
    }
    if (changed) {
      props.setProperty("AIR_SESSION_INDEX", JSON.stringify(map));
    }
  } catch (e) {}
}

function updateUserApi(data, session) {
  var targetId = String(data.userId || data.id || "").trim();
  var targetUsernameInput = String(data.username || "").trim();
  var newPassword = data.newPassword !== undefined ? String(data.newPassword) : "";
  var roleRaw = String(data.role || data.newRole || "").trim().toLowerCase();

  if (!targetId && !targetUsernameInput) {
    return {
      success: false,
      status: "error",
      message: "ID atau Username pengguna wajib disertakan."
    };
  }

  if (newPassword && newPassword.length < 4) {
    return {
      success: false,
      status: "error",
      message: "Password baru minimal 4 karakter."
    };
  }

  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheetUsers = ensureUsersSheet(ss);
  var rows = sheetUsers.getDataRange().getValues();
  var foundRow = -1;
  var adminCount = 0;

  for (var i = 1; i < rows.length; i++) {
    var rowId = String(rows[i][0] || "").trim();
    var rowUser = String(rows[i][1] || "").trim();
    var rowRole = String(rows[i][3] || "petugas").trim().toLowerCase();
    if ((rowId || rowUser) && rowRole === "admin") {
      adminCount++;
    }
    var matchById = targetId && rowId && rowId.toLowerCase() === targetId.toLowerCase();
    var matchByUser = targetUsernameInput && rowUser && rowUser.toLowerCase() === targetUsernameInput.toLowerCase();
    if (foundRow === -1 && (matchById || matchByUser)) {
      foundRow = i + 1;
    }
  }

  if (foundRow === -1) {
    return {
      success: false,
      status: "error",
      message: "Pengguna tidak ditemukan di sheet USERS."
    };
  }

  var currentRowData = rows[foundRow - 1];
  var existingId = String(currentRowData[0] || "");
  var existingUsername = String(currentRowData[1] || "").trim();
  var existingRole = String(currentRowData[3] || "petugas").trim().toLowerCase() === "admin" ? "admin" : "petugas";
  var existingNama = String(currentRowData[4] || existingUsername);

  if (session && (
    (existingId && String(session.id) === existingId) ||
    (existingUsername && String(session.username || "").toLowerCase() === existingUsername.toLowerCase())
  )) {
    return {
      success: false,
      status: "error",
      message: "Tidak dapat mengubah akun yang sedang digunakan login saat ini."
    };
  }

  var nextRole = roleRaw ? (roleRaw === "admin" ? "admin" : "petugas") : existingRole;
  if (existingRole === "admin" && nextRole !== "admin" && adminCount <= 1) {
    return {
      success: false,
      status: "error",
      message: "Gagal mengubah role. Sistem harus memiliki minimal satu akun Admin."
    };
  }

  if (newPassword) {
    var hashedPass = hashPasswordGas(newPassword);
    sheetUsers.getRange(foundRow, 3).setNumberFormat("@").setValue(hashedPass);
  }
  sheetUsers.getRange(foundRow, 4).setNumberFormat("@").setValue(nextRole);
  SpreadsheetApp.flush();

  revokeSessionsForUsername(existingUsername);

  return {
    success: true,
    status: "success",
    message: "Data pengguna '" + existingUsername + "' berhasil diperbarui.",
    user: {
      id: existingId,
      username: existingUsername,
      role: nextRole,
      namaLengkap: existingNama
    }
  };
}

function deleteUserApi(data, session) {
  var targetId = String(data.userId || data.id || "").trim();
  var targetUsernameInput = String(data.username || "").trim();

  if (!targetId && !targetUsernameInput) {
    return {
      success: false,
      status: "error",
      message: "ID atau Username pengguna wajib disertakan."
    };
  }

  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheetUsers = ensureUsersSheet(ss);
  var rows = sheetUsers.getDataRange().getValues();
  var foundRow = -1;
  var adminCount = 0;

  for (var i = 1; i < rows.length; i++) {
    var rowId = String(rows[i][0] || "").trim();
    var rowUser = String(rows[i][1] || "").trim();
    var rowRole = String(rows[i][3] || "petugas").trim().toLowerCase();
    if ((rowId || rowUser) && rowRole === "admin") {
      adminCount++;
    }
    var matchById = targetId && rowId && rowId.toLowerCase() === targetId.toLowerCase();
    var matchByUser = targetUsernameInput && rowUser && rowUser.toLowerCase() === targetUsernameInput.toLowerCase();
    if (foundRow === -1 && (matchById || matchByUser)) {
      foundRow = i + 1;
    }
  }

  if (foundRow === -1) {
    return {
      success: false,
      status: "error",
      message: "Pengguna tidak ditemukan di sheet USERS."
    };
  }

  var targetRowData = rows[foundRow - 1];
  var targetUserId = String(targetRowData[0] || "");
  var targetUsername = String(targetRowData[1] || "").trim();
  var targetRole = String(targetRowData[3] || "petugas").trim().toLowerCase();

  if (session && (
    (targetUserId && String(session.id) === targetUserId) ||
    (targetUsername && String(session.username || "").toLowerCase() === targetUsername.toLowerCase())
  )) {
    return {
      success: false,
      status: "error",
      message: "Tidak dapat menghapus akun yang sedang aktif login."
    };
  }

  if (targetRole === "admin" && adminCount <= 1) {
    return {
      success: false,
      status: "error",
      message: "Penghapusan ditolak. Tidak boleh menghapus satu-satunya Admin di sistem."
    };
  }

  sheetUsers.deleteRow(foundRow);
  SpreadsheetApp.flush();

  revokeSessionsForUsername(targetUsername);

  return {
    success: true,
    status: "success",
    message: "Pengguna '" + targetUsername + "' berhasil dihapus."
  };
}

function forceLogoutUserApi_(data, actor) {
  var targetId = String(data.userId || data.id || "").trim();
  var targetUsername = String(data.username || "").trim();

  var sheet = ensureUsersSheet(SpreadsheetApp.getActiveSpreadsheet());
  var values = sheet.getDataRange().getValues();
  var rowIndex = -1;
  var foundUsername = "";
  var foundName = "";

  for (var i = 1; i < values.length; i++) {
    var rowId = String(values[i][0] || "").trim();
    var rowUser = String(values[i][1] || "").trim();
    if ((targetId && rowId === targetId) || (targetUsername && rowUser.toLowerCase() === targetUsername.toLowerCase())) {
      rowIndex = i + 1;
      foundUsername = rowUser;
      foundName = String(values[i][4] || values[i][3] || rowUser).trim();
      break;
    }
  }

  if (rowIndex === -1) {
    return { success: false, status: "error", message: "Pengguna tidak ditemukan di sheet USERS." };
  }

  if (actor && foundUsername.toLowerCase() === String(actor.username || "").toLowerCase()) {
    return { success: false, status: "error", message: "Gunakan tombol Keluar di header untuk logout akun Anda sendiri." };
  }

  revokeSessionsForUsername(foundUsername);
  sheet.getRange(rowIndex, 6).setNumberFormat("@").setValue("Offline");
  clearUserActivityCache_(foundUsername);
  SpreadsheetApp.flush();

  return {
    success: true,
    status: "success",
    message: "Sesi login \"" + foundName + "\" berhasil diputus (Logout Paksa)."
  };
}

// -------------------------------------------------------------
// MANAJEMEN PELANGGAN
// -------------------------------------------------------------

function addCustomerApi(data) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheetPelanggan = ss.getSheetByName("DATA PELANGGAN");
  var sheetInput = ss.getSheetByName("INPUT METER");
  var id = String(data.id || "").trim();
  var nama = String(data.nama || "").trim();
  var meterAwal = Number(data.meterAwal) || 0;
  var tunggakan = Math.max(0, Number(data.tunggakan) || 0);

  if (!id || !nama) return { success: false, status: "error", message: "ID dan Nama wajib diisi." };
  if (!sheetPelanggan || !sheetInput) throw new Error("Sheet DATA PELANGGAN atau INPUT METER belum dibuat.");

  var customers = sheetPelanggan.getDataRange().getValues();
  for (var i = 1; i < customers.length; i++) {
    if (String(customers[i][0]).trim().toUpperCase() === id.toUpperCase()) {
      if (String(customers[i][1]).trim() === nama &&
          (Number(customers[i][2]) || 0) === meterAwal &&
          (Number(customers[i][3]) || 0) === tunggakan) {
        return { success: true, alreadyProcessed: true, status: "success", message: "Pelanggan sudah tersimpan." };
      }
      return { success: false, status: "error", message: "ID Pelanggan sudah ada." };
    }
  }

  var status = tunggakan > 0 || String(data.status || "").toUpperCase() === "BELUM LUNAS"
    ? "BELUM LUNAS"
    : "LUNAS";
  sheetPelanggan.appendRow([id, nama, meterAwal, tunggakan, status]);

  var row = sheetInput.getLastRow() + 1;
  sheetInput.appendRow([
    id,
    '=IFERROR(VLOOKUP(A' + row + ';\'DATA PELANGGAN\'!$A$2:$E;2;FALSE); "")',
    '=IFERROR(VLOOKUP(A' + row + ';\'DATA PELANGGAN\'!$A$2:$E;3;FALSE); 0)',
    "",
    '=IF(D' + row + '=""; ""; MAX(0; D' + row + '-C' + row + '))',
    '=SETTING!$B$1',
    '=IF(E' + row + '=""; ""; E' + row + '*F' + row + ')',
    '=IFERROR(VLOOKUP(A' + row + ';\'DATA PELANGGAN\'!$A$2:$E;4;FALSE); 0)',
    '=IF(G' + row + '=""; H' + row + '; G' + row + '+H' + row + ')',
    '=IF(D' + row + '=""; IF(H' + row + '>0; "BELUM LUNAS"; "BELUM INPUT"); IF(I' + row + '<=0; IF(H' + row + '>0; "BELUM LUNAS"; "LUNAS"); "BELUM LUNAS"))'
  ]);
  SpreadsheetApp.flush();
  return { success: true, status: "success", message: "Pelanggan ditambahkan ke server." };
}

function deleteCustomerApi(data) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheetPelanggan = ss.getSheetByName("DATA PELANGGAN");
  var sheetInput = ss.getSheetByName("INPUT METER");
  var id = String(data.id || data.idPelanggan || "").trim();
  if (!id) return { success: false, status: "error", message: "ID kosong." };
  if (!sheetPelanggan || !sheetInput) throw new Error("Sheet DATA PELANGGAN atau INPUT METER belum dibuat.");

  var deleted = false;
  var customers = sheetPelanggan.getDataRange().getValues();
  for (var i = customers.length - 1; i >= 1; i--) {
    if (String(customers[i][0]).trim().toUpperCase() === id.toUpperCase()) {
      sheetPelanggan.deleteRow(i + 1);
      deleted = true;
      break;
    }
  }
  var meterRows = sheetInput.getDataRange().getValues();
  for (var j = meterRows.length - 1; j >= 1; j--) {
    if (String(meterRows[j][0]).trim().toUpperCase() === id.toUpperCase()) {
      sheetInput.deleteRow(j + 1);
      break;
    }
  }
  SpreadsheetApp.flush();
  return { success: true, alreadyProcessed: !deleted, status: "success", message: deleted ? "Pelanggan dihapus." : "Pelanggan sudah tidak ada." };
}

function updateCustomerApi(data) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheetPelanggan = ss.getSheetByName("DATA PELANGGAN");
  var id = String(data.id || "").trim();
  if (!id) return { success: false, status: "error", message: "ID kosong." };
  if (!sheetPelanggan) throw new Error("Sheet DATA PELANGGAN belum dibuat.");

  var customers = sheetPelanggan.getDataRange().getValues();
  for (var i = 1; i < customers.length; i++) {
    if (String(customers[i][0]).trim().toUpperCase() === id.toUpperCase()) {
      var row = i + 1;
      if (data.nama !== undefined) sheetPelanggan.getRange(row, 2).setValue(data.nama);
      if (data.meterAwal !== undefined) sheetPelanggan.getRange(row, 3).setValue(Number(data.meterAwal) || 0);
      if (data.tunggakan !== undefined) sheetPelanggan.getRange(row, 4).setValue(Math.max(0, Number(data.tunggakan) || 0));
      var outstanding = Math.max(0, Number(
        data.tunggakan !== undefined ? data.tunggakan : customers[i][3]
      ) || 0);
      var requestedStatus = String(data.status !== undefined ? data.status : customers[i][4] || "").toUpperCase();
      var status = outstanding > 0 || requestedStatus === "BELUM LUNAS" ? "BELUM LUNAS" : "LUNAS";
      sinkronkanStatusPelanggan(ss, id, status);
      SpreadsheetApp.flush();
      return { success: true, status: "success", message: "Pelanggan diperbarui." };
    }
  }
  return { success: false, status: "error", message: "ID tidak ditemukan." };
}

// -------------------------------------------------------------
// SINKRONISASI & PEMBACAAN DATA SPREADSHEET
// -------------------------------------------------------------

function syncDatabase(payload) {
  return sinkronkanSemuaDataDariApp(payload);
}

function sinkronkanSemuaDataDariApp(payload) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var customers = payload.customers || [];
  var meterRecords = payload.meterRecords || [];
  var transactions = payload.transactions || [];
  var settings = payload.settings || {};
  var defaultTarif = Number(settings.tarifDefault) || 19000;
  var cleanPeriode = formatPeriodeSheet(settings.periodeAktif);

  // H4: Cegah perangkat dengan periode lama menimpa data server
  var sheetSetting = ss.getSheetByName("SETTING");
  if (sheetSetting) {
    var serverPeriode = formatPeriodeSheet(sheetSetting.getRange("B3").getValue());
    if (settings.periodeAktif && cleanPeriode !== serverPeriode) {
      return {
        success: false,
        status: "error",
        message: "Periode perangkat (" + cleanPeriode + ") berbeda dengan server (" + serverPeriode + "). Tarik data server terlebih dahulu."
      };
    }
  }

  // H4: Buat salinan backup di Drive sebelum menimpa sheet produksi (simpan maksimal 5 terbaru)
  try {
    var stampBackup = Utilities.formatDate(new Date(), "GMT+7", "yyyyMMdd-HHmmss");
    DriveApp.getFileById(ss.getId()).makeCopy("BACKUP_AIR_" + stampBackup);
    bersihkanBackupDriveLama_(MAX_DRIVE_BACKUPS);
  } catch (errBackup) {}

  // 1. Update SETTING (pastikan B3 disimpan sebagai teks agar tidak berubah menjadi ISO Date)
  sheetSetting = ss.getSheetByName("SETTING");
  if (sheetSetting) {
    if (settings.tarifDefault) sheetSetting.getRange("B1").setValue(defaultTarif);
    if (settings.namaUsaha) sheetSetting.getRange("B2").setValue(settings.namaUsaha);
    if (settings.periodeAktif) {
      sheetSetting.getRange("B3").setNumberFormat("@").setValue(cleanPeriode);
    }
    if (settings.alamatUsaha) sheetSetting.getRange("B4").setValue(settings.alamatUsaha);
    if (settings.kontakHp) sheetSetting.getRange("B5").setValue(settings.kontakHp);
    if (settings.catatanStruk) sheetSetting.getRange("B6").setValue(settings.catatanStruk);
    if (settings.namaBankRek) sheetSetting.getRange("B7").setValue(settings.namaBankRek);
  }

  // Peta pelanggan untuk validasi silang status pelunasan
  var customerMap = {};
  for (var idx = 0; idx < customers.length; idx++) {
    var custItem = customers[idx];
    var custTunggakan = Math.max(0, Number(custItem.tunggakan) || 0);
    var custStatus = custTunggakan > 0 || String(custItem.status || "").toUpperCase() === "BELUM LUNAS"
      ? "BELUM LUNAS"
      : "LUNAS";
    customerMap[String(custItem.id)] = {
      id: custItem.id,
      nama: custItem.nama,
      meterAwal: Number(custItem.meterAwal) || 0,
      tunggakan: custTunggakan,
      status: custStatus
    };
  }

  var meterStatusMap = {};
  for (var recIdx = 0; recIdx < meterRecords.length; recIdx++) {
    var meterRec = meterRecords[recIdx];
    var custRefForMeter = customerMap[String(meterRec.id)];
    var meterLaluForStatus = Number(meterRec.meterLalu) || 0;
    var meterKiniForStatus = meterRec.meterKini !== undefined && meterRec.meterKini !== ""
      ? Number(meterRec.meterKini)
      : meterLaluForStatus;
    var meterRecorded = Boolean(meterRec.isRecorded) || meterKiniForStatus !== meterLaluForStatus;
    var totalForStatus = Number(meterRec.totalTagihan) || 0;
    var remainingForStatus = meterRec.sisaTagihan !== undefined
      ? Math.max(0, Number(meterRec.sisaTagihan) || 0)
      : (String(meterRec.status || "").toUpperCase() === "LUNAS"
        ? 0
        : Math.max(totalForStatus, custRefForMeter ? custRefForMeter.tunggakan : 0));
    var meterStatus = remainingForStatus > 0 ||
      (String(meterRec.status || "").toUpperCase() === "BELUM LUNAS" && totalForStatus > 0)
      ? "BELUM LUNAS"
      : (meterRecorded ? "LUNAS" : (custRefForMeter && custRefForMeter.tunggakan > 0 ? "BELUM LUNAS" : "BELUM INPUT"));
    meterStatusMap[String(meterRec.id)] = meterStatus;
    if (custRefForMeter && meterRecorded) {
      custRefForMeter.status = meterStatus === "BELUM LUNAS" ? "BELUM LUNAS" : "LUNAS";
    }
  }

  // 2. Update DATA PELANGGAN (Timpa langsung Kolom E Status dari data React)
  var sheetPelanggan = ss.getSheetByName("DATA PELANGGAN");
  if (sheetPelanggan) {
    var lastCustomerRow = sheetPelanggan.getLastRow();
    if (lastCustomerRow > 1) {
      sheetPelanggan.getRange(2, 1, lastCustomerRow - 1, 5).clearContent();
    }
    var cRows = customers.map(function(c) {
      var tunggakanVal = Math.max(0, Number(c.tunggakan) || 0);
      var customerRef = customerMap[String(c.id)];
      var statusFinal = tunggakanVal > 0 || (customerRef && customerRef.status === "BELUM LUNAS")
        ? "BELUM LUNAS"
        : "LUNAS";
      return [c.id, c.nama, Number(c.meterAwal) || 0, tunggakanVal, statusFinal];
    });
    if (cRows.length > 0) sheetPelanggan.getRange(2, 1, cRows.length, 5).setValues(cRows);
  }

  // 3. Update INPUT METER (Timpa penuh A-K termasuk Kolom K Link Foto Meter)
  var sheetInput = ss.getSheetByName("INPUT METER");
  if (sheetInput) {
    var existingFotoMap = {};
    var lastInputRow = sheetInput.getLastRow();
    if (lastInputRow > 1) {
      var maxCols = Math.max(11, sheetInput.getLastColumn());
      var oldInputVals = sheetInput.getRange(2, 1, lastInputRow - 1, maxCols).getValues();
      for (var oldIdx = 0; oldIdx < oldInputVals.length; oldIdx++) {
        var oldId = String(oldInputVals[oldIdx][0] || "").trim();
        var oldFoto = String(oldInputVals[oldIdx][10] || "").trim();
        if (oldId && oldFoto) existingFotoMap[oldId] = oldFoto;
      }
      sheetInput.getRange(2, 1, lastInputRow - 1, 11).clearContent();
    }

    if (String(sheetInput.getRange(1, 11).getValue() || "").trim() === "") {
      sheetInput.getRange(1, 11).setValue("LINK FOTO")
        .setFontWeight("bold").setBackground("#0f172a").setFontColor("#38bdf8").setHorizontalAlignment("center");
    }

    var mRows = meterRecords.map(function(rec, idx) {
      var row = idx + 2;
      var meterLalu = Number(rec.meterLalu) || 0;
      var meterKiniNum = (rec.meterKini !== undefined && rec.meterKini !== "") ? Number(rec.meterKini) : meterLalu;
      var pemakaian = rec.pemakaian !== undefined ? Math.max(0, Number(rec.pemakaian) || 0) : Math.max(0, meterKiniNum - meterLalu);
      var tarif = Number(rec.tarif) || defaultTarif;
      var biayaAir = rec.biayaAir !== undefined ? Number(rec.biayaAir) : (pemakaian * tarif);
      var tunggakanLaluNum = Number(rec.tunggakanLalu);
      var tunggakanLalu = isFinite(tunggakanLaluNum) ? tunggakanLaluNum : 0;
      var totalTagihan = rec.totalTagihan !== undefined ? Math.max(Number(rec.totalTagihan) || 0, biayaAir + tunggakanLalu) : (biayaAir + tunggakanLalu);
      var terbayar = Number(rec.terbayar) || 0;
      var sisaTagihan = rec.sisaTagihan !== undefined
        ? Math.max(0, Number(rec.sisaTagihan) || 0)
        : (String(rec.status || "").toUpperCase() === "LUNAS" ? 0 : Math.max(0, totalTagihan - terbayar));

      var meterKiniCell = (rec.isRecorded || meterKiniNum !== meterLalu) ? meterKiniNum : "";
      var hasMeterInput = meterKiniCell !== "";
      var statusFinal = meterStatusMap[String(rec.id)] ||
        (sisaTagihan > 0 ? "BELUM LUNAS" : (hasMeterInput ? "LUNAS" : "BELUM INPUT"));

      // Simpan foto baru (base64) ke Google Drive atau pertahankan URL Drive yang sudah ada
      var rawFoto = String(rec.fotoMeter || rec.fotoUrl || "").trim();
      var fotoUrlFinal = existingFotoMap[String(rec.id)] || "";
      if (rawFoto.indexOf("data:image/") === 0 && typeof simpanFotoMeterKeDrive === "function") {
        var uploadedUrl = simpanFotoMeterKeDrive(rec.id, rec.nama, cleanPeriode, rawFoto);
        if (uploadedUrl) fotoUrlFinal = uploadedUrl;
      } else if (/^https?:\/\//i.test(rawFoto)) {
        fotoUrlFinal = rawFoto;
      }

      // Pertahankan formula resmi pada kolom B, C, E, F, G, H, I (pemisah ';' sesuai Setup.gs & addCustomerApi)
      return [
        rec.id,
        '=IFERROR(VLOOKUP(A' + row + ';\'DATA PELANGGAN\'!$A$2:$E;2;FALSE); "")',
        '=IFERROR(VLOOKUP(A' + row + ';\'DATA PELANGGAN\'!$A$2:$E;3;FALSE); 0)',
        meterKiniCell,
        '=IF(D' + row + '=""; ""; MAX(0; D' + row + '-C' + row + '))',
        '=SETTING!$B$1',
        '=IF(E' + row + '=""; ""; E' + row + '*F' + row + ')',
        meterKiniCell !== "" ? tunggakanLalu : '=IFERROR(VLOOKUP(A' + row + ';\'DATA PELANGGAN\'!$A$2:$E;4;FALSE); 0)',
        '=IF(G' + row + '=""; H' + row + '; G' + row + '+H' + row + ')',
        statusFinal,
        fotoUrlFinal
      ];
    });
    if (mRows.length > 0) sheetInput.getRange(2, 1, mRows.length, 11).setValues(mRows);
  }

  // 4. Update RIWAYAT PEMBAYARAN & PEMBAYARAN (normalisasi tanggal ke yyyy-MM-dd HH:mm:ss)
  var transactionRows = transactions;
  var sheetRiwayat = ss.getSheetByName("RIWAYAT PEMBAYARAN");
  if (sheetRiwayat) {
    var lastTxRow = sheetRiwayat.getLastRow();
    if (lastTxRow > 1) {
      sheetRiwayat.getRange(2, 1, lastTxRow - 1, 8).clearContent();
    }
    if (transactionRows.length > 0) {
      sheetRiwayat.getRange(2, 2, transactionRows.length, 1).setNumberFormat("@");
      var txRows = transactionRows.map(function(t) {
        return [
          t.noTransaksi,
          formatTanggalSheet(t.tanggal),
          t.idPelanggan,
          t.namaPelanggan,
          Number(t.jumlahBayar) || 0,
          Math.max(0, Number(t.sisaTunggakan) || 0),
          t.isCancelled ? "DIBATALKAN" : (t.metode || "Tunai"),
          t.kasir || "Admin Air"
        ];
      });
      sheetRiwayat.getRange(2, 1, txRows.length, 8).setValues(txRows);
    }
  }

  var sheetPembayaran = ss.getSheetByName("PEMBAYARAN");
  var paymentTransactions = transactionRows.filter(function(t) {
    var method = String(t.metode || "").toUpperCase();
    return method !== "REVISI METER" && method !== "REVISI PEMBAYARAN";
  });
  if (sheetPembayaran) {
    var lastPembRow = sheetPembayaran.getLastRow();
    if (lastPembRow > 1) {
      sheetPembayaran.getRange(2, 1, lastPembRow - 1, 9).clearContent();
    }
    if (paymentTransactions.length > 0) {
    sheetPembayaran.getRange(2, 2, paymentTransactions.length, 1).setNumberFormat("@");
    var pembRows = paymentTransactions.map(function(t) {
      var bayarVal = Number(t.jumlahBayar) || 0;
      var sisaVal = Math.max(0, Number(t.sisaTunggakan) || 0);
      var tagihanVal = t.totalTagihan !== undefined ? Number(t.totalTagihan) || 0 : (bayarVal + sisaVal);
      return [
        t.noTransaksi,
        formatTanggalSheet(t.tanggal),
        t.idPelanggan,
        t.namaPelanggan,
        tagihanVal,
        bayarVal,
        sisaVal,
        t.isCancelled ? "DIBATALKAN" : (t.metode === "PENYESUAIAN" ? "PENYESUAIAN" : (sisaVal <= 0 ? "LUNAS" : (t.statusPembayaran || "CICILAN"))),
        (t.keterangan || "Pembayaran Air") + " (" + (t.kasir || "Admin Air") + ")"
      ];
    });
    sheetPembayaran.getRange(2, 1, pembRows.length, 9).setValues(pembRows);
    }
  }

  SpreadsheetApp.flush();
  return {
    success: true,
    periodeAktif: cleanPeriode,
    message: "Berhasil sinkronisasi " + customers.length + " pelanggan, " + meterRecords.length + " meter, dan " + transactionRows.length + " transaksi/penyesuaian (Periode: " + cleanPeriode + ") ke Google Sheets!"
  };
}

function bersihkanBackupDriveLama_(maxKeep) {
  var limit = Math.max(1, Number(maxKeep) || MAX_DRIVE_BACKUPS);
  var filesIter = DriveApp.searchFiles("title contains 'BACKUP_AIR_' and trashed = false");
  var backups = [];
  while (filesIter.hasNext()) {
    var file = filesIter.next();
    if (/^BACKUP_AIR_\d{8}-\d{6}$/.test(file.getName())) {
      backups.push({
        file: file,
        createdMs: file.getDateCreated ? file.getDateCreated().getTime() : 0,
        name: file.getName()
      });
    }
  }
  if (backups.length <= limit) return;
  backups.sort(function(a, b) {
    if (b.createdMs !== a.createdMs) return b.createdMs - a.createdMs;
    return a.name < b.name ? 1 : (a.name > b.name ? -1 : 0);
  });
  for (var i = limit; i < backups.length; i++) {
    try {
      backups[i].file.setTrashed(true);
    } catch (errTrash) {}
  }
}

function formatPeriodeSheet(val) {
  if (!val) return "Desember 2026";
  var bulanId = [
    "Januari", "Februari", "Maret", "April", "Mei", "Juni",
    "Juli", "Agustus", "September", "Oktober", "November", "Desember"
  ];
  if (Object.prototype.toString.call(val) === "[object Date]" && !isNaN(val.getTime())) {
    var ym = Utilities.formatDate(val, "GMT+7", "yyyy-MM").split("-");
    var idx = parseInt(ym[1], 10) - 1;
    return (bulanId[idx] || ym[1]) + " " + ym[0];
  }
  var str = String(val).trim();
  var stripped = str.replace(/\s*\([^)]*\)\s*$/, "").trim();
  if (/^\d{4}-\d{2}-\d{2}T/.test(stripped) || /\b(GMT|UTC)\b/i.test(stripped) || /^[A-Za-z]{3}\s+[A-Za-z]{3}\s+\d{1,2}\s+\d{4}/.test(stripped)) {
    var parsed = new Date(stripped);
    if (!isNaN(parsed.getTime())) {
      var ymIso = Utilities.formatDate(parsed, "GMT+7", "yyyy-MM").split("-");
      var idxIso = parseInt(ymIso[1], 10) - 1;
      return (bulanId[idxIso] || ymIso[1]) + " " + ymIso[0];
    }
  }
  var ymOnly = str.match(/^(\d{4})[-/](\d{1,2})(?:[-/](\d{1,2}))?$/);
  if (ymOnly) {
    var idxYm = parseInt(ymOnly[2], 10) - 1;
    if (idxYm >= 0 && idxYm < 12) {
      return bulanId[idxYm] + " " + ymOnly[1];
    }
  }
  return str || "Desember 2026";
}

function formatTanggalSheet(val) {
  if (!val) return "";
  if (Object.prototype.toString.call(val) === "[object Date]" && !isNaN(val.getTime())) {
    return Utilities.formatDate(val, "GMT+7", "yyyy-MM-dd HH:mm:ss");
  }
  var str = String(val).trim();
  if (!str) return "";

  // 1. YYYY-MM-DD[ HH:mm[:ss]]
  var ymdOnly = str.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[\s]+(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?$/);
  if (ymdOnly) {
    return (
      ymdOnly[1] + "-" +
      ("0" + ymdOnly[2]).slice(-2) + "-" +
      ("0" + ymdOnly[3]).slice(-2) + " " +
      ("0" + (ymdOnly[4] || "00")).slice(-2) + ":" +
      ("0" + (ymdOnly[5] || "00")).slice(-2) + ":" +
      ("0" + (ymdOnly[6] || "00")).slice(-2)
    );
  }

  // 2. DD/MM/YYYY[ HH:mm[:ss]]
  var dmyOnly = str.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})(?:[\s,]+(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?$/);
  if (dmyOnly) {
    return (
      dmyOnly[3] + "-" +
      ("0" + dmyOnly[2]).slice(-2) + "-" +
      ("0" + dmyOnly[1]).slice(-2) + " " +
      ("0" + (dmyOnly[4] || "00")).slice(-2) + ":" +
      ("0" + (dmyOnly[5] || "00")).slice(-2) + ":" +
      ("0" + (dmyOnly[6] || "00")).slice(-2)
    );
  }

  // 3. ISO timestamp or raw Date.toString() e.g. "Thu Dec 10 2026 21:26:39 GMT+0700 (Waktu Indonesia Barat)"
  var stripped = str.replace(/\s*\([^)]*\)\s*$/, "").trim();
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(stripped) || /\b(GMT|UTC)\b/i.test(stripped) || /^[A-Za-z]{3}\s+[A-Za-z]{3}\s+\d{1,2}\s+\d{4}/.test(stripped)) {
    var parsed = new Date(stripped);
    if (!isNaN(parsed.getTime())) {
      return Utilities.formatDate(parsed, "GMT+7", "yyyy-MM-dd HH:mm:ss");
    }
  }

  return str;
}

function periodToMonthKeySheet(periodeStr) {
  var clean = formatPeriodeSheet(periodeStr);
  var aliases = {
    januari: "01", jan: "01", january: "01",
    februari: "02", feb: "02", february: "02",
    maret: "03", mar: "03", march: "03",
    april: "04", apr: "04",
    mei: "05", may: "05",
    juni: "06", jun: "06", june: "06",
    juli: "07", jul: "07", july: "07",
    agustus: "08", agu: "08", ags: "08", aug: "08", august: "08",
    september: "09", sep: "09", sept: "09",
    oktober: "10", okt: "10", oct: "10", october: "10",
    november: "11", nov: "11", nopember: "11",
    desember: "12", des: "12", dec: "12", december: "12"
  };
  var ymMatch = String(clean).match(/^(\d{4})[-/](\d{1,2})$/);
  if (ymMatch) {
    return ymMatch[1] + "-" + ("0" + ymMatch[2]).slice(-2);
  }
  var parts = String(clean).trim().split(/[\s\-/]+/);
  if (parts.length >= 2) {
    var mNum = aliases[parts[0].toLowerCase()];
    var yNum = parts[parts.length - 1];
    if (mNum && /^\d{4}$/.test(yNum)) {
      return yNum + "-" + mNum;
    }
  }
  return "";
}

function getTxMonthKeySheet(txTanggal, noTransaksi) {
  var tStr = formatTanggalSheet(txTanggal);
  var ymd = tStr.match(/(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (ymd) {
    return ymd[1] + "-" + ("0" + ymd[2]).slice(-2);
  }
  var dmy = tStr.match(/(\d{1,2})[-/](\d{1,2})[-/](\d{4})/);
  if (dmy) {
    return dmy[3] + "-" + ("0" + dmy[2]).slice(-2);
  }
  if (noTransaksi) {
    var trx = String(noTransaksi).match(/TRX-(\d{4})(\d{2})/);
    if (trx) return trx[1] + "-" + trx[2];
  }
  return "";
}

function ambilSettings() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheetSetting = ss.getSheetByName("SETTING");
  var settings = {
    tarifDefault: 19000,
    namaUsaha: "Distribusi Air",
    periodeAktif: "Desember 2026",
    alamatUsaha: "Wilayah Operasional Distribusi Air",
    kontakHp: "081234567890",
    catatanStruk: "Terima kasih.",
    namaBankRek: "Kasir Tunai / Rekening Operasional"
  };
  if (sheetSetting) {
    settings.tarifDefault = Number(sheetSetting.getRange("B1").getValue()) || 19000;
    settings.namaUsaha = String(sheetSetting.getRange("B2").getValue() || settings.namaUsaha);
    settings.periodeAktif = formatPeriodeSheet(sheetSetting.getRange("B3").getValue());
    settings.alamatUsaha = String(sheetSetting.getRange("B4").getValue() || settings.alamatUsaha);
    settings.kontakHp = String(sheetSetting.getRange("B5").getValue() || settings.kontakHp);
    settings.catatanStruk = String(sheetSetting.getRange("B6").getValue() || settings.catatanStruk);
    settings.namaBankRek = String(sheetSetting.getRange("B7").getValue() || settings.namaBankRek);
  }
  return { status: "success", settings: settings };
}

function updateSettingsApi(settings) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheetSetting = ss.getSheetByName("SETTING");
  if (!sheetSetting) {
    return { success: false, status: "error", message: "Sheet SETTING tidak ditemukan." };
  }
  if (settings.tarifDefault !== undefined && Number(settings.tarifDefault) > 0) {
    sheetSetting.getRange("B1").setValue(Number(settings.tarifDefault));
  }
  if (settings.namaUsaha !== undefined) sheetSetting.getRange("B2").setValue(String(settings.namaUsaha));
  if (settings.alamatUsaha !== undefined) sheetSetting.getRange("B4").setValue(String(settings.alamatUsaha));
  if (settings.kontakHp !== undefined) sheetSetting.getRange("B5").setValue(String(settings.kontakHp));
  if (settings.catatanStruk !== undefined) sheetSetting.getRange("B6").setValue(String(settings.catatanStruk));
  if (settings.namaBankRek !== undefined) sheetSetting.getRange("B7").setValue(String(settings.namaBankRek));
  SpreadsheetApp.flush();
  return { success: true, status: "success", message: "Pengaturan berhasil disimpan ke server." };
}

function ambilDataPelanggan() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheetPelanggan = ss.getSheetByName("DATA PELANGGAN");
  var customers = [];
  if (sheetPelanggan) {
    var cData = sheetPelanggan.getDataRange().getValues();
    for (var i = 1; i < cData.length; i++) {
      if (cData[i][0]) {
        var cTunggakan = Math.max(0, Number(cData[i][3]) || 0);
        var rawStatus = String(cData[i][4] || "").trim().toUpperCase();
        customers.push({
          id: String(cData[i][0]),
          nama: String(cData[i][1]),
          meterAwal: Number(cData[i][2]) || 0,
          tunggakan: cTunggakan,
          status: cTunggakan > 0 || rawStatus === "BELUM LUNAS" ? "BELUM LUNAS" : "LUNAS"
        });
      }
    }
  }
  return { status: "success", customers: customers };
}

function ambilTransaksiPerBulan(periodeFilter) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var settingRes = ambilSettings();
  var targetPeriode = periodeFilter ? formatPeriodeSheet(periodeFilter) : settingRes.settings.periodeAktif;
  var targetKey = periodToMonthKeySheet(targetPeriode);

  var sheetRiwayat = ss.getSheetByName("RIWAYAT PEMBAYARAN");
  var allTransactions = [];
  if (sheetRiwayat) {
    var rData = sheetRiwayat.getDataRange().getValues();
    for (var k = 1; k < rData.length; k++) {
      if (rData[k][0]) {
        var rSisa = Math.max(0, Number(rData[k][5]) || 0);
        var formattedDate = formatTanggalSheet(rData[k][1]);
        var noTrx = String(rData[k][0]);
        var metode = String(rData[k][6]) || "Tunai";
        var isCancelled = metode.toUpperCase() === "DIBATALKAN";
        allTransactions.push({
          noTransaksi: noTrx,
          tanggal: formattedDate,
          idPelanggan: String(rData[k][2]),
          namaPelanggan: String(rData[k][3]),
          totalTagihan: String(rData[k][6] || "").toUpperCase() === "PENYESUAIAN"
            ? 0
            : (Number(rData[k][4]) || 0) + rSisa,
          jumlahBayar: Number(rData[k][4]) || 0,
          sisaTunggakan: rSisa,
          statusPembayaran: isCancelled ? "DIBATALKAN" : (rSisa <= 0 ? "LUNAS" : "CICILAN"),
          keterangan: "Pembayaran Air",
          metode: metode,
          kasir: String(rData[k][7]) || "Admin Kasir",
          isCancelled: isCancelled
        });
      }
    }
  }

  var filtered = targetKey
    ? allTransactions.filter(function(t) { return getTxMonthKeySheet(t.tanggal, t.noTransaksi) === targetKey; })
    : allTransactions;

  var totalKasMasuk = filtered.reduce(function(sum, t) {
    var method = String(t.metode || "").toUpperCase();
    return sum + (t.isCancelled || method === "REVISI METER" || method === "REVISI PEMBAYARAN"
      ? 0
      : (Number(t.jumlahBayar) || 0));
  }, 0);

  return {
    status: "success",
    periode: targetPeriode,
    monthKey: targetKey,
    count: filtered.length,
    totalKasMasuk: totalKasMasuk,
    transactions: filtered
  };
}

var ALL_DATA_CACHE_PREFIX = "AIR_ALL_DATA_V1_";
var ALL_DATA_CACHE_TTL = 60; // Simpan cache selama 60 detik

function getAllDataCacheKey_(periodeFilter) {
  var cleanKey = String(periodeFilter || "ALL").trim().toUpperCase().replace(/[^A-Z0-9]/g, "_");
  return ALL_DATA_CACHE_PREFIX + cleanKey;
}

function clearAllDataCache_() {
  try {
    var cache = CacheService.getScriptCache();
    cache.remove(getAllDataCacheKey_(""));
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sheetSetting = ss.getSheetByName("SETTING");
    if (sheetSetting) {
      var aktif = formatPeriodeSheet(sheetSetting.getRange("B3").getValue());
      cache.remove(getAllDataCacheKey_(aktif));
    }
  } catch (e) {}
}

function ambilSemuaData(periodeFilter) {
  var cacheKey = getAllDataCacheKey_(periodeFilter);
  try {
    var cachedJson = CacheService.getScriptCache().get(cacheKey);
    if (cachedJson) {
      return JSON.parse(cachedJson);
    }
  } catch (e) {}

  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var settings = ambilSettings().settings;
  var tarif = settings.tarifDefault;
  var periode = settings.periodeAktif;
  
  var customers = ambilDataPelanggan().customers;
  var customerMap = {};
  for (var idxC = 0; idxC < customers.length; idxC++) {
    customerMap[customers[idxC].id] = customers[idxC];
  }
  
  var sheetInput = ss.getSheetByName("INPUT METER");
  var meterRecords = [];
  if (sheetInput) {
    var mRange = sheetInput.getDataRange();
    var mData = mRange.getValues();
    for (var j = 1; j < mData.length; j++) {
      if (mData[j][0]) {
        var mId = String(mData[j][0]);
        var custMatch = customerMap[mId];
        var mLalu = Number(mData[j][2]) || 0;
        var mKiniRaw = mData[j][3];
        var isRecorded = mKiniRaw !== "" && mKiniRaw !== null && !isNaN(Number(mKiniRaw)) && Number(mKiniRaw) >= mLalu;
        var mKini = (mKiniRaw !== "" && mKiniRaw !== null) ? (Number(mKiniRaw) || mLalu) : mLalu;
        var mPemakaian = Number(mData[j][4]) || Math.max(0, mKini - mLalu);
        var mTarif = Number(mData[j][5]) || tarif;
        var mBiayaAir = Number(mData[j][6]) || (mPemakaian * mTarif);
        var mTunggakanLalu = Number(mData[j][7]) || 0;
        var mTotalTagihan = Number(mData[j][8]) || (mBiayaAir + mTunggakanLalu);
        var mFotoUrl = String(mData[j][10] || "").trim();

        var sisaTagihan = 0;
        var terbayar = 0;
        var finalStatus = "LUNAS";
        if (custMatch) {
          sisaTagihan = Math.max(0, custMatch.tunggakan);
          if (sisaTagihan <= 0 && custMatch.status === "BELUM LUNAS" && isRecorded) {
            sisaTagihan = mTotalTagihan;
          }
          finalStatus = sisaTagihan > 0 ? "BELUM LUNAS" : (isRecorded ? "LUNAS" : "BELUM INPUT");
        } else {
          sisaTagihan = mTotalTagihan;
          finalStatus = sisaTagihan > 0 ? "BELUM LUNAS" : (isRecorded ? "LUNAS" : "BELUM INPUT");
        }
        terbayar = Math.max(0, mTotalTagihan - sisaTagihan);

        meterRecords.push({
          id: mId,
          nama: String(mData[j][1]),
          meterLalu: mLalu,
          meterKini: mKini,
          pemakaian: mPemakaian,
          tarif: mTarif,
          biayaAir: mBiayaAir,
          tunggakanLalu: mTunggakanLalu,
          totalTagihan: mTotalTagihan,
          terbayar: terbayar,
          sisaTagihan: sisaTagihan,
          status: finalStatus,
          isRecorded: isRecorded,
          fotoUrl: mFotoUrl || undefined
        });
      }
    }
  }
  
  var sheetRiwayat = ss.getSheetByName("RIWAYAT PEMBAYARAN");
  var allTransactions = [];
  if (sheetRiwayat) {
    var rData = sheetRiwayat.getDataRange().getValues();
    for (var k = 1; k < rData.length; k++) {
      if (rData[k][0]) {
        var rSisa = Math.max(0, Number(rData[k][5]) || 0);
        var rMetode = String(rData[k][6]) || "Tunai";
        var isVoid = rMetode.toUpperCase() === "DIBATALKAN";
        allTransactions.push({
          noTransaksi: String(rData[k][0]),
          tanggal: formatTanggalSheet(rData[k][1]),
          idPelanggan: String(rData[k][2]),
          namaPelanggan: String(rData[k][3]),
          totalTagihan: String(rData[k][6] || "").toUpperCase() === "PENYESUAIAN"
            ? 0
            : (Number(rData[k][4]) || 0) + rSisa,
          jumlahBayar: Number(rData[k][4]) || 0,
          sisaTunggakan: rSisa,
          statusPembayaran: isVoid ? "DIBATALKAN" : (rSisa <= 0 ? "LUNAS" : "CICILAN"),
          keterangan: "Pembayaran Air",
          metode: rMetode,
          kasir: String(rData[k][7]) || "Admin Kasir",
          isCancelled: isVoid
        });
      }
    }
  }

  var filterPeriodName = periodeFilter ? formatPeriodeSheet(periodeFilter) : "";
  var filterKey = filterPeriodName ? periodToMonthKeySheet(filterPeriodName) : "";
  var returnedTransactions = filterKey
    ? allTransactions.filter(function(t) { return getTxMonthKeySheet(t.tanggal, t.noTransaksi) === filterKey; })
    : allTransactions;

  var activePeriodKey = periodToMonthKeySheet(periode);
  var activePeriodTx = activePeriodKey
    ? allTransactions.filter(function(t) {
      var method = String(t.metode || "").toUpperCase();
      return !t.isCancelled && method !== "REVISI METER" && method !== "REVISI PEMBAYARAN" &&
        getTxMonthKeySheet(t.tanggal, t.noTransaksi) === activePeriodKey;
    })
    : allTransactions.filter(function(t) {
      var method = String(t.metode || "").toUpperCase();
      return !t.isCancelled && method !== "REVISI METER" && method !== "REVISI PEMBAYARAN";
    });
  var totalKasPeriodeAktif = activePeriodTx.reduce(function(sum, t) {
    return sum + (Number(t.jumlahBayar) || 0);
  }, 0);
  
  var payloadResult = {
    status: "success",
    settings: settings,
    customers: customers,
    meterRecords: meterRecords,
    transactions: returnedTransactions,
    activePeriodSummary: {
      periode: periode,
      monthKey: activePeriodKey,
      transactionCount: activePeriodTx.length,
      totalKasMasuk: totalKasPeriodeAktif
    }
  };

  try {
    var serialized = JSON.stringify(payloadResult);
    if (serialized.length < 95000) {
      CacheService.getScriptCache().put(cacheKey, serialized, ALL_DATA_CACHE_TTL);
    }
  } catch (e) {}

  return payloadResult;
}

function onEdit(e) {
  clearAllDataCache_();
}
