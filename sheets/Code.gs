/**
 * QRandom for Google Sheets.
 * Fills cells with quantum random values from www.qrandom.org and notes the proof link on the first cell.
 *
 * Set up: Extensions > Apps Script, paste this file, save, reload the sheet.
 * Then QRandom > Set API key, and paste a free key from https://www.qrandom.org/account/#api
 * The key is kept in your own user properties. It is not written to the sheet.
 *
 * Values are written once and do not change when the sheet recalculates.
 */
var QR_BASE = 'https://www.qrandom.org';

function onOpen() {
  SpreadsheetApp.getUi().createMenu('QRandom')
    .addItem('Fill selection with random whole numbers...', 'qrFillIntegers')
    .addItem('Shuffle the selected rows', 'qrShuffleRows')
    .addItem('Pick winners from the selected column...', 'qrPickWinners')
    .addSeparator()
    .addItem('Set API key', 'qrSetKey')
    .addItem('Requests left today', 'qrUsage')
    .addToUi();
}

function qrSetKey() {
  var ui = SpreadsheetApp.getUi();
  var r = ui.prompt('QRandom API key', 'Paste your key from www.qrandom.org/account (API tab).', ui.ButtonSet.OK_CANCEL);
  if (r.getSelectedButton() !== ui.Button.OK) return;
  PropertiesService.getUserProperties().setProperty('QRANDOM_API_KEY', r.getResponseText().trim());
  ui.alert('Key saved for your account on this sheet.');
}

function qrCall_(path, params) {
  var key = PropertiesService.getUserProperties().getProperty('QRANDOM_API_KEY');
  if (!key) throw new Error('Set your API key first: QRandom > Set API key.');
  var q = Object.keys(params).map(function (k) { return encodeURIComponent(k) + '=' + encodeURIComponent(params[k]); }).join('&');
  var res = UrlFetchApp.fetch(QR_BASE + path + (q ? '?' + q : ''), { headers: { 'x-api-key': key, accept: 'application/json' }, muteHttpExceptions: true });
  var body = {};
  try { body = JSON.parse(res.getContentText()); } catch (e) { /* not JSON */ }
  if (res.getResponseCode() !== 200) throw new Error(body.error || ('QRandom answered ' + res.getResponseCode()));
  return body;
}

function qrNote_(cell, what, r) {
  cell.setNote(what + '\nSource: ' + r.source + '\nTime: ' + r.time + '\nProof: ' + r.proof.url);
}

function qrFillIntegers() {
  var ui = SpreadsheetApp.getUi(), range = SpreadsheetApp.getActiveRange(), n = range.getNumRows() * range.getNumColumns();
  if (n > 10000) { ui.alert('Select up to 10,000 cells.'); return; }
  var a = ui.prompt('Lowest number', '', ui.ButtonSet.OK_CANCEL); if (a.getSelectedButton() !== ui.Button.OK) return;
  var b = ui.prompt('Highest number', '', ui.ButtonSet.OK_CANCEL); if (b.getSelectedButton() !== ui.Button.OK) return;
  var uniq = ui.alert('No number twice?', ui.ButtonSet.YES_NO) === ui.Button.YES;
  try {
    var r = qrCall_('/api/v1/integers', { min: parseInt(a.getResponseText(), 10), max: parseInt(b.getResponseText(), 10), count: n, unique: uniq });
    var cols = range.getNumColumns(), out = [];
    for (var i = 0; i < range.getNumRows(); i++) out.push(r.result.slice(i * cols, (i + 1) * cols));
    range.setValues(out);
    qrNote_(range.getCell(1, 1), n + ' quantum random whole numbers from QRandom', r);
  } catch (e) { ui.alert(e.message); }
}

function qrShuffleRows() {
  var ui = SpreadsheetApp.getUi(), range = SpreadsheetApp.getActiveRange(), rows = range.getValues();
  if (rows.length < 2) { ui.alert('Select at least two rows.'); return; }
  if (rows.length > 10000) { ui.alert('Select up to 10,000 rows.'); return; }
  try {
    // a random order of the row numbers; the rows themselves never leave the sheet
    var r = qrCall_('/api/v1/integers', { min: 1, max: rows.length, count: rows.length, unique: true });
    range.setValues(r.result.map(function (k) { return rows[k - 1]; }));
    qrNote_(range.getCell(1, 1), rows.length + ' rows shuffled with QRandom', r);
  } catch (e) { ui.alert(e.message); }
}

function qrPickWinners() {
  var ui = SpreadsheetApp.getUi(), range = SpreadsheetApp.getActiveRange();
  var names = [], rowOf = [], first = range.getRow();
  range.getValues().forEach(function (row, i) { var v = String(row[0]).trim(); if (v) { names.push(v); rowOf.push(first + i); } });
  if (names.length < 2) { ui.alert('Select a column with at least two entries.'); return; }
  var a = ui.prompt('How many winners?', '', ui.ButtonSet.OK_CANCEL); if (a.getSelectedButton() !== ui.Button.OK) return;
  var want = parseInt(a.getResponseText(), 10);
  if (!(want >= 1 && want <= names.length)) { ui.alert('Pick between 1 and ' + names.length + '.'); return; }
  try {
    // winners are drawn by position, so the entries never leave the sheet
    var r = qrCall_('/api/v1/integers', { min: 1, max: names.length, count: want, unique: true });
    var sheet = SpreadsheetApp.getActive().insertSheet('Winners ' + Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HHmmss'));
    sheet.getRange(1, 1, 1, 3).setValues([['Place', 'Entry', 'Row in the sheet']]).setFontWeight('bold');
    sheet.getRange(2, 1, want, 3).setValues(r.result.map(function (k, i) { return [i + 1, names[k - 1], rowOf[k - 1]]; }));
    sheet.getRange(want + 3, 1).setValue('Drawn from ' + names.length + ' entries with QRandom. Proof: ' + r.proof.url);
  } catch (e) { ui.alert(e.message); }
}

function qrUsage() {
  var ui = SpreadsheetApp.getUi();
  try {
    var u = qrCall_('/api/v1/usage', {});
    ui.alert(u.used + ' of ' + u.limit + ' requests used today. ' + u.left + ' left.');
  } catch (e) { ui.alert(e.message); }
}
