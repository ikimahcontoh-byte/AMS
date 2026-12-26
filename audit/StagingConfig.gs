/**
 * ====================================================================
 * AMS — STAGING-ONLY DRIVE / SPREADSHEET BOUNDARY
 * ====================================================================
 *
 * KHUSUS PROJECT STAGING.
 *
 * Required Script Properties:
 * AMS_ENVIRONMENT=STAGING
 * AMS_ENVIRONMENT_ID=AMS-STAGING-WAVE1B
 * AMS_EXPECTED_SPREADSHEET_ID=<staging spreadsheet ID>
 * AMS_DRIVE_ROOT_FOLDER_ID=<staging root folder ID>
 * AMS_PHOTO_FOLDER_ID=<photo folder ID>
 * AMS_BACKUP_FOLDER_ID=<backup folder ID>
 * AMS_SNAPSHOT_FOLDER_ID=<snapshot folder ID>
 *
 * Jangan salin konfigurasi ini ke production.
 * Semua operasi harus gagal tertutup jika validasi gagal.
 */

// 1. MEMBACA KONFIGURASI
function getStagingConfig_() {
  var props = PropertiesService.getScriptProperties();
  var cfg = {
    environment: String(props.getProperty("AMS_ENVIRONMENT") || "").trim(),
    environmentId: String(props.getProperty("AMS_ENVIRONMENT_ID") || "").trim(),
    spreadsheetId: String(props.getProperty("AMS_EXPECTED_SPREADSHEET_ID") || "").trim(),
    rootFolderId: String(props.getProperty("AMS_DRIVE_ROOT_FOLDER_ID") || "").trim(),
    photoFolderId: String(props.getProperty("AMS_PHOTO_FOLDER_ID") || "").trim(),
    backupFolderId: String(props.getProperty("AMS_BACKUP_FOLDER_ID") || "").trim(),
    snapshotFolderId: String(props.getProperty("AMS_SNAPSHOT_FOLDER_ID") || "").trim()
  };

  var required = [
    ["AMS_ENVIRONMENT", cfg.environment],
    ["AMS_ENVIRONMENT_ID", cfg.environmentId],
    ["AMS_EXPECTED_SPREADSHEET_ID", cfg.spreadsheetId],
    ["AMS_DRIVE_ROOT_FOLDER_ID", cfg.rootFolderId],
    ["AMS_PHOTO_FOLDER_ID", cfg.photoFolderId],
    ["AMS_BACKUP_FOLDER_ID", cfg.backupFolderId],
    ["AMS_SNAPSHOT_FOLDER_ID", cfg.snapshotFolderId]
  ];

  for (var i = 0; i < required.length; i++) {
    if (!required[i][1]) {
      throw new Error("STAGING_CONFIG_MISSING: " + required[i][0]);
    }
  }

  if (cfg.environment !== "STAGING") {
    throw new Error("STAGING_ENVIRONMENT_REQUIRED: AMS_ENVIRONMENT harus bernilai STAGING.");
  }
  return cfg;
}

// 2. VALIDASI HUBUNGAN FOLDER
function isFolderWithinRoot_(folder, rootFolderId) {
  if (!folder || !rootFolderId) return false;
  var pending = [folder];
  var visited = {};
  var depth = 0;

  while (pending.length && depth < 200) {
    var current = pending.shift();
    var id = current && current.getId ? current.getId() : "";
    if (!id || visited[id]) continue;
    if (id === rootFolderId) return true;
    visited[id] = true;
    var parents = current.getParents();
    while (parents.hasNext()) pending.push(parents.next());
    depth++;
  }
  return false;
}

// 3. VALIDASI FOLDER ANAK LANGSUNG
function isDirectChildOfFolder_(folder, parentFolderId) {
  if (!folder || !parentFolderId) return false;
  var parents = folder.getParents();
  while (parents.hasNext()) {
    if (parents.next().getId() === parentFolderId) return true;
  }
  return false;
}

// 4. VALIDASI LINGKUNGAN STAGING
function assertStagingEnvironment_() {
  var cfg = getStagingConfig_();
  var ss = SpreadsheetApp.getActiveSpreadsheet();

  if (!ss || !ss.getId || ss.getId() !== cfg.spreadsheetId) {
    throw new Error("STAGING_SPREADSHEET_MISMATCH: spreadsheet aktif tidak cocok dengan konfigurasi staging.");
  }

  var root = DriveApp.getFolderById(cfg.rootFolderId);
  var photo = DriveApp.getFolderById(cfg.photoFolderId);
  var backup = DriveApp.getFolderById(cfg.backupFolderId);
  var snapshot = DriveApp.getFolderById(cfg.snapshotFolderId);

  if (
    cfg.photoFolderId === cfg.backupFolderId ||
    cfg.photoFolderId === cfg.snapshotFolderId ||
    cfg.backupFolderId === cfg.snapshotFolderId
  ) {
    throw new Error("STAGING_FOLDER_IDS_NOT_UNIQUE: folder foto, backup, dan snapshot wajib berbeda.");
  }

  if (
    !isDirectChildOfFolder_(photo, root.getId()) ||
    !isDirectChildOfFolder_(backup, root.getId()) ||
    !isDirectChildOfFolder_(snapshot, root.getId())
  ) {
    throw new Error("STAGING_FOLDER_BOUNDARY_MISMATCH: folder foto, backup, dan snapshot wajib menjadi folder anak langsung dari root staging.");
  }

  var spreadsheetFile = DriveApp.getFileById(ss.getId());
  var spreadsheetParents = spreadsheetFile.getParents();
  var spreadsheetInsideRoot = false;

  while (spreadsheetParents.hasNext()) {
    if (spreadsheetParents.next().getId() === root.getId()) {
      spreadsheetInsideRoot = true;
      break;
    }
  }

  if (!spreadsheetInsideRoot) {
    throw new Error("STAGING_SPREADSHEET_OUTSIDE_ROOT: spreadsheet tidak berada di root staging yang ditentukan.");
  }

  return {
    environment: cfg.environment,
    environmentId: cfg.environmentId,
    apiVersion: (typeof API_VERSION !== "undefined" ? API_VERSION : "unknown")
  };
}

// 5. AKSES FOLDER FOTO STAGING
function getStagingPhotoFolder_() {
  assertStagingEnvironment_();
  var cfg = getStagingConfig_();
  return DriveApp.getFolderById(cfg.photoFolderId);
}

// 6. AKSES FOLDER BACKUP STAGING
function getStagingBackupFolder_() {
  assertStagingEnvironment_();
  var cfg = getStagingConfig_();
  return DriveApp.getFolderById(cfg.backupFolderId);
}

// 7. MEMBUAT BACKUP KHUSUS STAGING
function createStagingBackupCopy_(fileName) {
  if (!fileName || !/^BACKUP_/.test(String(fileName))) {
    throw new Error("STAGING_BACKUP_NAME_INVALID");
  }
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var folder = getStagingBackupFolder_();
  return DriveApp.getFileById(ss.getId()).makeCopy(String(fileName), folder);
}

// 8. VALIDASI LOKASI FILE FOTO
function isFileWithinStagingPhotoTree_(file) {
  if (!file || !file.getId) return false;
  assertStagingEnvironment_();
  var cfg = getStagingConfig_();
  var photoRoot = DriveApp.getFolderById(cfg.photoFolderId);
  var parents = file.getParents();

  while (parents.hasNext()) {
    var parent = parents.next();
    if (isFolderWithinRoot_(parent, photoRoot.getId())) return true;
  }
  return false;
}

// 9. IDENTITAS STAGING UNTUK PING API
function getStagingIdentityForPing_() {
  return assertStagingEnvironment_();
}

// 10. GUARD UNTUK MENU SPREADSHEET
function requireStagingMenuAction_() {
  try {
    assertStagingEnvironment_();
    return true;
  } catch (err) {
    try {
      SpreadsheetApp.getUi().alert(
        "Operasi staging diblokir",
        String(err && err.message ? err.message : err),
        SpreadsheetApp.getUi().ButtonSet.OK
      );
    } catch (uiErr) {}
    return false;
  }
}

// 11. MENU PEMERIKSAAN KONFIGURASI
function showStagingConfigStatus_() {
  var ui = SpreadsheetApp.getUi();
  try {
    var identity = assertStagingEnvironment_();
    ui.alert("AMS STAGING", "Lingkungan valid: " + identity.environmentId, ui.ButtonSet.OK);
  } catch (err) {
    ui.alert(
      "AMS STAGING — AKSES DIBLOKIR",
      String(err && err.message ? err.message : err),
      ui.ButtonSet.OK
    );
  }
}

// 12. FUNGSI PUBLIK — MUNCUL DI DROPDOWN RUN
function jalankanCekKonfigurasiStaging() {
  showStagingConfigStatus_();
}
