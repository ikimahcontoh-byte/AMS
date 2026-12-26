/**
 * ====================================================================
 * AMS — FIRST ADMIN BOOTSTRAP (STAGING ONLY)
 * ====================================================================
 *
 * Jalankan hanya pada spreadsheet staging yang masih belum memiliki user.
 * File ini tidak membuat akun jika USERS sudah berisi data.
 * Setelah Admin pertama berhasil dibuat dan diverifikasi, hapus file ini.
 */

// Fungsi publik agar dapat dipilih dari dropdown Run.
function jalankanBootstrapAdminPertamaStaging() {
  assertStagingEnvironment_();

  var html = HtmlService.createHtmlOutput(
    '<!DOCTYPE html><html><head><base target="_top">' +
    '<meta name="viewport" content="width=device-width, initial-scale=1">' +
    '<style>' +
    'body{font:14px Arial,sans-serif;padding:18px;color:#172033}' +
    'label{display:block;font-weight:600;margin:12px 0 5px}' +
    'input{box-sizing:border-box;width:100%;padding:10px;border:1px solid #cbd5e1;border-radius:6px}' +
    'button{margin-top:18px;padding:11px 16px;border:0;border-radius:6px;background:#0f766e;color:white;font-weight:600}' +
    '#status{margin-top:14px;white-space:pre-wrap}' +
    '</style></head><body>' +
    '<h3>Buat Admin Pertama — STAGING</h3>' +
    '<p>Form ini hanya dapat membuat akun jika tabel USERS masih kosong.</p>' +
    '<form id="f" onsubmit="submitForm(event)">' +
    '<label>Username</label><input id="username" required minlength="3" maxlength="30" pattern="[A-Za-z0-9._-]+" autocomplete="username">' +
    '<label>Nama lengkap</label><input id="namaLengkap" required maxlength="100" autocomplete="name">' +
    '<label>Password</label><input id="password" type="password" required autocomplete="new-password">' +
    '<button id="btn" type="submit">Buat Admin Pertama</button>' +
    '</form><div id="status" role="status"></div>' +
    '<script>' +
    'function submitForm(e){e.preventDefault();var b=document.getElementById("btn");var s=document.getElementById("status");' +
    'var d={username:document.getElementById("username").value,namaLengkap:document.getElementById("namaLengkap").value,password:document.getElementById("password").value};' +
    'b.disabled=true;s.textContent="Memproses...";' +
    'google.script.run.withSuccessHandler(function(r){b.disabled=false;s.textContent=(r&&r.message)||"Tidak ada respons.";if(r&&r.success){document.getElementById("f").reset();}})' +
    '.withFailureHandler(function(err){b.disabled=false;s.textContent="Gagal: "+(err&&err.message?err.message:err);})' +
    '.buatAdminPertamaStaging(d);}' +
    '</script></body></html>'
  ).setWidth(420).setHeight(480);

  SpreadsheetApp.getUi().showModalDialog(html, "AMS — Bootstrap Admin Staging");
}

// Fungsi publik diperlukan untuk dipanggil oleh google.script.run.
function buatAdminPertamaStaging(data) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) {
    return { success: false, message: "Tidak dapat memperoleh lock. Tidak ada perubahan dilakukan." };
  }

  try {
    assertStagingEnvironment_();

    var username = String(data && data.username || "").trim();
    var nama = String(data && data.namaLengkap || "").trim();
    var password = String(data && data.password || "");

    if (!/^[A-Za-z0-9._-]{3,30}$/.test(username)) {
      return { success: false, message: "Username harus 3–30 karakter: huruf, angka, titik, garis bawah, atau tanda hubung." };
    }
    if (!nama || nama.length > 100) {
      return { success: false, message: "Nama lengkap wajib diisi (maksimal 100 karakter)." };
    }

    var passwordCheck = validasiPasswordBaru_(password, username);
    if (!passwordCheck || !passwordCheck.ok) {
      return { success: false, message: passwordCheck && passwordCheck.message ? passwordCheck.message : "Password tidak memenuhi ketentuan." };
    }

    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sheet = ss.getSheetByName("USERS");
    if (!sheet) {
      return { success: false, message: "Sheet USERS tidak ditemukan. Jalankan setup staging terlebih dahulu." };
    }

    var expectedHeaders = ["ID", "Username", "Password", "Role", "Nama Lengkap", "LAST_ACTIVE"];
    var actualHeaders = sheet.getRange(1, 1, 1, 6).getDisplayValues()[0].map(function(v) {
      return String(v || "").trim();
    });

    if (JSON.stringify(actualHeaders) !== JSON.stringify(expectedHeaders)) {
      return { success: false, message: "Header USERS tidak sesuai. Tidak ada perubahan dilakukan." };
    }

    if (sheet.getLastRow() !== 1) {
      return { success: false, message: "Bootstrap dibatalkan: USERS tidak kosong atau sudah memiliki data. Tidak ada akun yang ditimpa." };
    }

    var safeName = nama.charAt(0) === "=" || nama.charAt(0) === "+" ||
      nama.charAt(0) === "-" || nama.charAt(0) === "@"
      ? "'" + nama
      : nama;

    var passwordHash = hashPasswordGas(password);
    var newRow = ["U001", username, passwordHash, "admin", safeName, ""];

    sheet.getRange(2, 1, 1, 6).setNumberFormat("@");
    sheet.getRange(2, 1, 1, 6).setValues([newRow]);
    SpreadsheetApp.flush();

    var saved = sheet.getRange(2, 1, 1, 6).getValues()[0];
    var verified =
      String(saved[0]) === "U001" &&
      String(saved[1]) === username &&
      String(saved[3]).toLowerCase() === "admin" &&
      String(saved[4]) === safeName &&
      verifyPasswordGas(password, saved[2]);

    if (!verified) {
      // Fail closed: jangan menghapus atau mengubah data otomatis jika read-back gagal.
      return {
        success: false,
        message: "Baris Admin telah ditulis tetapi verifikasi read-back gagal. Jangan ulangi bootstrap; periksa USERS secara manual."
      };
    }

    return {
      success: true,
      message: "Admin pertama berhasil dibuat dan diverifikasi. ID: U001 | Username: " + username + " | Role: admin. Hapus file StagingBootstrap.gs setelah proses ini."
    };
  } catch (err) {
    return {
      success: false,
      message: "Bootstrap gagal: " + String(err && err.message ? err.message : err)
    };
  } finally {
    lock.releaseLock();
  }
}
