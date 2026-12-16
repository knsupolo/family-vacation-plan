/**
 * 우리 가족 방학 계획표 - 백엔드 (구글 시트 바인딩 스크립트)
 *
 * 배포: 시트에서 확장 프로그램 > Apps Script 에 이 코드를 붙여넣고
 *       배포 > 새 배포 > 웹 앱 (실행: 나 / 액세스: 모든 사용자)
 *
 * 상태 전체를 JSON으로 'data' 시트에 저장합니다.
 * 가족 코드는 PropertiesService에 SHA-256 해시로만 저장합니다.
 */

var SHEET_NAME = 'data';
var CHUNK_SIZE = 40000; // 셀 하나 5만 자 제한 대비

function doGet(e) {
  var action = (e && e.parameter && e.parameter.action) || 'status';
  if (action === 'status') {
    return jsonOut_({
      ok: true,
      initialized: !!getCodeHash_(),
      version: readVersion_()
    });
  }
  return jsonOut_({ ok: false, error: 'unknown_action' });
}

function doPost(e) {
  var body = {};
  try {
    body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
  } catch (err) {
    return jsonOut_({ ok: false, error: 'bad_json' });
  }

  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    if (body.action === 'init') return handleInit_(body);
    if (body.action === 'load') return handleLoad_(body);
    if (body.action === 'save') return handleSave_(body);
    return jsonOut_({ ok: false, error: 'unknown_action' });
  } finally {
    lock.releaseLock();
  }
}

/* ---------- actions ---------- */

function handleInit_(body) {
  if (getCodeHash_()) {
    return jsonOut_({ ok: false, error: 'already_initialized' });
  }
  var code = String(body.code || '');
  if (code.length < 4) {
    return jsonOut_({ ok: false, error: 'code_too_short' });
  }
  PropertiesService.getScriptProperties()
    .setProperty('familyCodeHash', sha256Hex_(code));
  writeState_(0, null);
  return jsonOut_({ ok: true, version: 0, state: null });
}

function handleLoad_(body) {
  if (!checkCode_(body.code)) {
    return jsonOut_({ ok: false, error: 'bad_code' });
  }
  var data = readState_();
  return jsonOut_({ ok: true, version: data.version, state: data.state });
}

function handleSave_(body) {
  if (!checkCode_(body.code)) {
    return jsonOut_({ ok: false, error: 'bad_code' });
  }
  var current = readState_();
  if (Number(body.baseVersion) !== current.version) {
    // 다른 가족이 먼저 저장함: 최신본을 돌려줘서 클라이언트가 다시 불러오게 함
    return jsonOut_({
      ok: false,
      error: 'conflict',
      version: current.version,
      state: current.state
    });
  }
  var nextVersion = current.version + 1;
  writeState_(nextVersion, body.state || null);
  return jsonOut_({ ok: true, version: nextVersion });
}

/* ---------- storage ---------- */

function getSheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(SHEET_NAME);
  if (!sheet) sheet = ss.insertSheet(SHEET_NAME);
  return sheet;
}

function readVersion_() {
  var sheet = getSheet_();
  var v = sheet.getRange(1, 1).getValue();
  return typeof v === 'number' ? v : 0;
}

function readState_() {
  var sheet = getSheet_();
  var version = readVersion_();
  var lastRow = sheet.getLastRow();
  if (lastRow < 2) return { version: version, state: null };
  var values = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
  var text = values.map(function (r) { return String(r[0] || ''); }).join('');
  if (!text) return { version: version, state: null };
  try {
    return { version: version, state: JSON.parse(text) };
  } catch (err) {
    return { version: version, state: null };
  }
}

function writeState_(version, state) {
  var sheet = getSheet_();
  sheet.clearContents();
  sheet.getRange(1, 1).setValue(version);
  if (state) {
    var text = JSON.stringify(state);
    var rows = [];
    for (var i = 0; i < text.length; i += CHUNK_SIZE) {
      rows.push([text.substring(i, i + CHUNK_SIZE)]);
    }
    if (rows.length) {
      sheet.getRange(2, 1, rows.length, 1).setValues(rows);
    }
  }
}

/* ---------- helpers ---------- */

function getCodeHash_() {
  return PropertiesService.getScriptProperties()
    .getProperty('familyCodeHash');
}

function checkCode_(code) {
  var hash = getCodeHash_();
  if (!hash) return false;
  return sha256Hex_(String(code || '')) === hash;
}

function sha256Hex_(text) {
  var bytes = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256, text, Utilities.Charset.UTF_8);
  return bytes.map(function (b) {
    var v = (b + 256) % 256;
    return (v < 16 ? '0' : '') + v.toString(16);
  }).join('');
}

function jsonOut_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
