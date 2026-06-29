const express = require("express");
const multer = require("multer");
const XLSX = require("xlsx");
const fs = require("fs");
const path = require("path");

const app = express();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 30 * 1024 * 1024 } });

const PORT = Number(process.env.PORT || 8080);
const HOST = "0.0.0.0";
const SEED_FILE = path.join(__dirname, "data", "seed-data.json");
const ADMIN_TOKEN = process.env.ADMIN_TOKEN || "Ly69677323";
const FIELD_REPORT_REQUIRED_CHECKS = ["設備已架設完成", "告示牌已確認", "座標已確認", "校正值已確認"];
const FIELD_REPORT_HEADERS = ["日期","執行場次","校正值","機台編號","路段限速","噪音標準","行政區","執勤地點","執勤緯度","執勤經度","告示牌位置","路燈編號","告示牌緯度","告示牌經度","距離公尺","回報人員","備註","送出時間"];
const FIELD_REPORT_DISTANCE_MIN = 100;
const FIELD_REPORT_DISTANCE_MAX = 300;
const FIELD_REPORT_DISTANCE_TOLERANCE = 30;


function resolveDataDir() {
  const requested = process.env.DATA_DIR || path.join(__dirname, "data");
  try {
    fs.mkdirSync(requested, { recursive: true });
    fs.accessSync(requested, fs.constants.W_OK);
    return requested;
  } catch (err) {
    const fallback = path.join(__dirname, "data");
    console.warn(`[WARN] DATA_DIR=${requested} 不可寫入，改用 ${fallback}. ${err.message}`);
    fs.mkdirSync(fallback, { recursive: true });
    return fallback;
  }
}

const DATA_DIR = resolveDataDir();
const DATA_FILE = path.join(DATA_DIR, "dashboard-data.json");

try {
  if (!fs.existsSync(DATA_FILE)) {
    fs.copyFileSync(SEED_FILE, DATA_FILE);
  }
} catch (err) {
  console.error("[FATAL] 初始化資料檔失敗：", err);
  process.exit(1);
}

app.use(express.json({ limit: "50mb" }));
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, "public"), { maxAge: "5m" }));

function readData() {
  try {
    return JSON.parse(fs.readFileSync(DATA_FILE, "utf8"));
  } catch (err) {
    return JSON.parse(fs.readFileSync(SEED_FILE, "utf8"));
  }
}

function writeData(data) {
  const tmp = DATA_FILE + ".tmp";
  data.updatedAt = new Date().toISOString();
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), "utf8");
  fs.renameSync(tmp, DATA_FILE);
}

function checkToken(req, res, next) {
  if (!ADMIN_TOKEN) return next();
  const token = req.headers["x-admin-token"] || req.query.token || req.body.token;
  if (token !== ADMIN_TOKEN) {
    return res.status(401).json({ ok: false, message: "未授權：ADMIN_TOKEN 不符。" });
  }
  next();
}

function excelSerialToISO(value) {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "number") {
    const utcDays = Math.floor(value - 25569);
    const utcValue = utcDays * 86400;
    const d = new Date(utcValue * 1000);
    if (Number.isNaN(d.getTime())) return null;
    return d.toISOString().slice(0, 10);
  }
  const text = String(value).trim();
  let m = text.match(/(\d{2,3})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})/);
  if (m) {
    const y = Number(m[1]) + 1911;
    return `${y}-${String(m[2]).padStart(2, "0")}-${String(m[3]).padStart(2, "0")}`;
  }
  m = text.match(/0?(\d{3})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (m) {
    const y = Number(m[1]) + 1911;
    return `${y}-${String(m[2]).padStart(2, "0")}-${String(m[3]).padStart(2, "0")}`;
  }
  m = text.match(/(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (m) return `${m[1]}-${String(m[2]).padStart(2, "0")}-${String(m[3]).padStart(2, "0")}`;
  return null;
}

function toNumber(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function sheetToObjects(workbook, requiredHeaders, preferredName) {
  let sheetName = workbook.SheetNames.find(n => n === preferredName);
  if (!sheetName) {
    sheetName = workbook.SheetNames.find(n => {
      const rows = XLSX.utils.sheet_to_json(workbook.Sheets[n], { header: 1, defval: "" });
      const header = rows[0] || [];
      return requiredHeaders.every(h => header.includes(h));
    });
  }
  if (!sheetName) return [];
  return XLSX.utils.sheet_to_json(workbook.Sheets[sheetName], { defval: "", raw: true });
}

function parseWorkbook(buffer, sourceFile) {
  const workbook = XLSX.read(buffer, { type: "buffer", cellDates: false });
  const execRows = sheetToObjects(workbook, ["場次編號", "行政區", "辨識車流"], "執行成效資料");
  const caseRows = sheetToObjects(workbook, ["案件類型", "車牌", "車種"], "車輛案件資料");
  const resultRows = sheetToObjects(workbook, ["日期", "執行場次", "校正值", "機台編號", "執勤地點"], "執行成果資料");

  const fieldReports = resultRows
    .filter(r => r["執行場次"] || r["執勤地點"])
    .map(r => {
      const iso = excelSerialToISO(r["日期"]);
      const dutyAddress = String(r["執勤地點"] || "").trim();
      const sessionNo = String(r["執行場次"] || "").trim().toUpperCase();
      return {
        reportId: `${sessionNo}-${iso || String(r["日期"] || "").trim()}`,
        source: "Excel執行成果匯入",
        reportDate: String(r["日期"] || "").trim(),
        dateISO: iso,
        month: Number(r["月份"] || (iso ? Number(iso.slice(5, 7)) : 0)),
        sessionNo,
        calibrationValue: toNumber(r["校正值"], null),
        deviceId: String(r["機台編號"] || "").trim().toUpperCase(),
        speedLimit: toNumber(r["路段限速"], null),
        noiseStandard: toNumber(r["噪音標準"], null),
        district: String(r["行政區"] || "").trim() || extractDistrict(dutyAddress),
        dutyAddress,
        dutyLat: toNumber(r["執勤緯度"], null),
        dutyLng: toNumber(r["執勤經度"], null),
        signAddress: String(r["告示牌位置"] || "").trim(),
        lampNo: String(r["路燈編號"] || "").trim(),
        signLat: toNumber(r["告示牌緯度"], null),
        signLng: toNumber(r["告示牌經度"], null),
        distanceMeters: toNumber(r["距離公尺"], null),
        submitter: String(r["回報人員"] || "").trim(),
        note: String(r["備註"] || "").trim(),
        submittedAt: String(r["送出時間"] || "").trim() || new Date().toISOString()
      };
    });

  const sessionsFromReports = fieldReports.map(report => ({
    sessionNo: report.sessionNo,
    deviceId: report.deviceId,
    source: "外勤回報",
    timeSlot: "",
    dateText: report.reportDate,
    dateISO: report.dateISO,
    month: report.month,
    district: report.district,
    location: report.dutyAddress,
    traffic: 0,
    exceedCount: 0,
    fineCount: 0,
    inspectCount: 0,
    fineAmount: 0,
    completed: "是",
    calibrationValue: report.calibrationValue,
    speedLimit: report.speedLimit,
    noiseStandard: report.noiseStandard,
    dutyLat: report.dutyLat,
    dutyLng: report.dutyLng,
    signAddress: report.signAddress,
    lampNo: report.lampNo,
    signLat: report.signLat,
    signLng: report.signLng,
    distanceMeters: report.distanceMeters,
    fieldReportId: report.reportId
  }));

  const sessions = execRows
    .filter(r => Object.values(r).some(v => v !== ""))
    .map(r => {
      const iso = excelSerialToISO(r["日期"]);
      return {
        sessionNo: r["場次編號"],
        deviceId: r["機台編號"],
        source: r["案件來源"],
        timeSlot: r["執行時段"],
        dateText: String(r["日期"] || "").trim(),
        dateISO: iso,
        month: Number(r["月份"] || (iso ? Number(iso.slice(5, 7)) : 0)),
        district: r["行政區"],
        location: r["點位地址"],
        traffic: Math.round(toNumber(r["辨識車流"])),
        exceedCount: Math.round(toNumber(r["超標數"])),
        fineCount: Math.round(toNumber(r["告發件數"])),
        inspectCount: Math.round(toNumber(r["通知到檢件數"])),
        fineAmount: Math.round(toNumber(r["告發金額"])),
        completed: r["是否完成"]
      };
    });

  const vehicles = caseRows
    .filter(r => r["車牌"] || r["案件編號"])
    .map(r => {
      const vt = String(r["車種"] || "");
      const iso = excelSerialToISO(r["日期"]);
      return {
        caseType: r["案件類型"],
        plate: String(r["車牌"] || "").trim().toUpperCase(),
        vehicleTypeRaw: vt,
        vehicleCategory: vt.includes("汽車") ? "汽車" : (vt.includes("機車") ? "機車" : ""),
        dateText: String(r["日期"] || "").trim(),
        dateISO: iso,
        measureTime: r["量測時間"],
        district: r["行政區"],
        location: r["點位地址"],
        road: r["道路"],
        measuredDb: toNumber(r["量測值"], null),
        standardDb: toNumber(r["標準值"], null),
        exceedDb: Math.round(toNumber(r["超標值"]) * 10) / 10,
        amount: Math.round(toNumber(r["金額"])),
        caseNo: r["案件編號"],
        officialNote: r["官方註記"],
        sourceNote: r["來源備註"]
      };
    });

  const mergedSessions = [...sessions, ...sessionsFromReports];

  if (!mergedSessions.length && !vehicles.length && !fieldReports.length) {
    throw new Error("Excel 未找到可匯入資料。請確認工作表名稱：執行成果資料、執行成效資料或車輛案件資料。");
  }

  return {
    version: "1.0.0",
    sourceFile,
    updatedAt: new Date().toISOString(),
    sessions: mergedSessions,
    vehicles,
    fieldReports
  };
}

function buildSummary(data) {
  const sessions = data.sessions || [];
  const vehicles = data.vehicles || [];
  const completed = sessions.filter(x => String(x.completed || "").includes("是")).length || sessions.length;
  const fine = vehicles.filter(x => x.caseType === "告發").length;
  const inspect = vehicles.filter(x => String(x.caseType || "").includes("通檢") || String(x.caseType || "").includes("通知")).length;
  const traffic = sessions.reduce((s, x) => s + toNumber(x.traffic), 0);
  const casesFromSessions = sessions.reduce((s, x) => s + toNumber(x.fineCount) + toNumber(x.inspectCount), 0);
  const avgExceed = vehicles.length ? vehicles.reduce((s, x) => s + toNumber(x.exceedDb), 0) / vehicles.length : 0;
  const districts = Array.from(new Set([...sessions.map(x => x.district), ...vehicles.map(x => x.district)].filter(Boolean))).sort();
  const months = Array.from(new Set([...sessions.map(x => x.month), ...vehicles.map(x => x.dateISO ? Number(x.dateISO.slice(5,7)) : null)].filter(Boolean))).sort((a,b)=>a-b);
  return {
    updatedAt: data.updatedAt,
    sourceFile: data.sourceFile,
    sessionCount: sessions.length,
    completedSessions: completed,
    vehicleCases: vehicles.length,
    fieldReportCount: Array.isArray(data.fieldReports) ? data.fieldReports.length : 0,
    fine,
    inspect,
    traffic,
    casesFromSessions,
    kpi: completed ? Number((casesFromSessions / completed).toFixed(2)) : 0,
    avgExceed: Number(avgExceed.toFixed(1)),
    districts,
    months
  };
}


function extractDistrict(address) {
  const text = String(address || "").trim();
  const m = text.match(/([^\s,，]{1,8}[區鄉鎮市])/);
  return m ? m[1] : "";
}

function toNullableNumber(value) {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(String(value).replace(/[^\d.-]/g, ""));
  return Number.isFinite(n) ? n : null;
}

function expectedNoiseForSpeed(speedLimit) {
  const speed = toNullableNumber(speedLimit);
  if (speed === null) return null;
  if (speed <= 50) return 86;
  if (speed > 50 && speed <= 70) return 90;
  return null;
}

function inRange(n, min, max) {
  return typeof n === "number" && Number.isFinite(n) && n >= min && n <= max;
}

function haversineMeters(lat1, lng1, lat2, lng2) {
  const rad = deg => deg * Math.PI / 180;
  const R = 6371000;
  const dLat = rad(lat2 - lat1);
  const dLng = rad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function buildFieldReportDistanceWarnings(report, rowNo = null) {
  const warnings = [];
  const prefix = rowNo ? `第 ${rowNo} 列：` : "";
  const distance = toNullableNumber(report.distanceMeters);
  const coordsReady = [report.dutyLat, report.dutyLng, report.signLat, report.signLng].every(v => typeof v === "number" && Number.isFinite(v));
  let calculated = null;
  if (coordsReady) {
    calculated = Math.round(haversineMeters(report.dutyLat, report.dutyLng, report.signLat, report.signLng));
    report.calculatedDistanceMeters = calculated;
    if (calculated < FIELD_REPORT_DISTANCE_MIN || calculated > FIELD_REPORT_DISTANCE_MAX) {
      warnings.push(`${prefix}告示牌座標與聲音照相設備架設座標距離建議為 ${FIELD_REPORT_DISTANCE_MIN}–${FIELD_REPORT_DISTANCE_MAX} 公尺；系統依座標計算為 ${calculated} 公尺，已匯入，請後續確認。`);
    }
  }
  if (distance !== null && (distance < FIELD_REPORT_DISTANCE_MIN || distance > FIELD_REPORT_DISTANCE_MAX)) {
    warnings.push(`${prefix}「距離公尺」建議填寫 ${FIELD_REPORT_DISTANCE_MIN}–${FIELD_REPORT_DISTANCE_MAX} 公尺；目前填寫 ${distance} 公尺，已匯入，請後續確認。`);
  }
  if (distance !== null && calculated !== null && Math.abs(distance - calculated) > FIELD_REPORT_DISTANCE_TOLERANCE) {
    warnings.push(`${prefix}「距離公尺」與座標換算距離差異較大；填寫 ${distance} 公尺，系統計算 ${calculated} 公尺，已匯入，請以座標與現場紀錄再確認。`);
  }
  return warnings;
}

function normalizeFieldReport(body) {
  const dutyLat = toNullableNumber(body.dutyLat);
  const dutyLng = toNullableNumber(body.dutyLng);
  const signLat = toNullableNumber(body.signLat);
  const signLng = toNullableNumber(body.signLng);
  const dateISO = excelSerialToISO(body.reportDate);
  const dutyAddress = String(body.dutyAddress || "").trim();
  const district = String(body.district || "").trim() || extractDistrict(dutyAddress);
  const sessionNo = String(body.sessionNo || "").trim().toUpperCase();
  const deviceId = String(body.deviceId || "").trim().toUpperCase();
  const calibrationValue = toNullableNumber(body.calibrationValue);
  const speedLimit = toNullableNumber(body.speedLimit);
  const noiseStandard = toNullableNumber(body.noiseStandard);
  const distanceMeters = toNullableNumber(body.distanceMeters);
  const checks = Array.isArray(body.checks) ? body.checks : [];
  const missingChecks = FIELD_REPORT_REQUIRED_CHECKS.filter(x => !checks.includes(x));

  if (!dateISO) throw new Error("請填寫正確日期，例如 115.06.24。");
  if (!sessionNo) throw new Error("請填寫執行場次，例如 S212。");
  if (!deviceId) throw new Error("請填寫機台編號。");
  if (calibrationValue === null) throw new Error("請填寫正確校正值。");
  if (calibrationValue < 80 || calibrationValue > 110) throw new Error("校正值超出常用範圍，請確認是否填錯。允許範圍：80–110。");
  if (speedLimit === null || speedLimit <= 0) throw new Error("請填寫正確路段速限。");
  if (speedLimit > 110) throw new Error("路段速限超出合理範圍，請確認是否填錯。");
  if (noiseStandard === null || noiseStandard <= 0) throw new Error("請填寫正確噪音標準。");
  const expectedNoise = expectedNoiseForSpeed(speedLimit);
  if (expectedNoise !== null && noiseStandard !== expectedNoise) {
    throw new Error(`速限 ${speedLimit} km/h 對應噪音標準應為 ${expectedNoise} dB(A)，請修正後送出。`);
  }
  if (speedLimit > 70 && !String(body.note || "").trim()) {
    throw new Error("速限超過 70 km/h 時，請於備註補充噪音標準判定依據。");
  }
  if (!dutyAddress) throw new Error("請填寫執勤地點。");
  if (dutyLat === null || dutyLng === null) throw new Error("請填寫正確執勤地點座標。");
  if (signLat === null || signLng === null) throw new Error("請填寫正確告示牌座標。");
  if (!inRange(dutyLat, 21.5, 26.7) || !inRange(signLat, 21.5, 26.7) || !inRange(dutyLng, 119.0, 123.8) || !inRange(signLng, 119.0, 123.8)) {
    throw new Error("座標不在台灣常用範圍內，請確認是否經緯度填反或複製錯誤。");
  }
  if (!String(body.signAddress || "").trim() && !String(body.lampNo || "").trim()) throw new Error("請填寫告示牌位置或路燈編號。");
  if (distanceMeters === null || distanceMeters <= 0) throw new Error("請填寫正確告示牌與稽查點距離。");
  if (missingChecks.length) throw new Error(`完成確認尚未勾選：${missingChecks.join("、")}。`);

  return {
    reportId: `${sessionNo}-${dateISO}`,
    source: "外勤回報",
    reportDate: String(body.reportDate || "").trim(),
    dateISO,
    month: Number(dateISO.slice(5, 7)),
    sessionNo,
    calibrationValue,
    deviceId,
    speedLimit,
    noiseStandard,
    district,
    dutyAddress,
    dutyLat,
    dutyLng,
    signAddress: String(body.signAddress || "").trim(),
    lampNo: String(body.lampNo || "").trim(),
    signLat,
    signLng,
    distanceMeters,
    checks,
    note: String(body.note || "").trim(),
    submittedAt: String(body.submittedAt || "").trim() || new Date().toISOString(),
    submitter: String(body.submitter || "").trim(),
    userAgent: String(body.userAgent || "").trim(),
    textRaw: String(body.textRaw || "").trim()
  };
}

function upsertSessionFromReport(data, report) {
  data.sessions = Array.isArray(data.sessions) ? data.sessions : [];
  const sessionRow = {
    sessionNo: report.sessionNo,
    deviceId: report.deviceId,
    source: report.source || "外勤回報",
    timeSlot: "",
    dateText: report.reportDate,
    dateISO: report.dateISO,
    month: report.month,
    district: report.district,
    location: report.dutyAddress,
    traffic: 0,
    exceedCount: 0,
    fineCount: 0,
    inspectCount: 0,
    fineAmount: 0,
    completed: "是",
    calibrationValue: report.calibrationValue,
    speedLimit: report.speedLimit,
    noiseStandard: report.noiseStandard,
    dutyLat: report.dutyLat,
    dutyLng: report.dutyLng,
    signAddress: report.signAddress,
    lampNo: report.lampNo,
    signLat: report.signLat,
    signLng: report.signLng,
    distanceMeters: report.distanceMeters,
    fieldReportId: report.reportId
  };
  const sidx = data.sessions.findIndex(x => String(x.sessionNo || "").toUpperCase() === report.sessionNo);
  if (sidx >= 0) data.sessions[sidx] = { ...data.sessions[sidx], ...sessionRow };
  else data.sessions.push(sessionRow);
}

function upsertFieldReportsBulk(reports, sourceLabel = "外勤回報") {
  const data = readData();
  data.fieldReports = Array.isArray(data.fieldReports) ? data.fieldReports : [];
  data.sessions = Array.isArray(data.sessions) ? data.sessions : [];
  let inserted = 0;
  let updated = 0;
  for (const input of reports) {
    const report = { ...input, source: input.source || sourceLabel };
    const idx = data.fieldReports.findIndex(x => x.reportId === report.reportId || String(x.sessionNo || "").toUpperCase() === report.sessionNo);
    if (idx >= 0) {
      data.fieldReports[idx] = { ...data.fieldReports[idx], ...report };
      updated += 1;
    } else {
      data.fieldReports.push(report);
      inserted += 1;
    }
    upsertSessionFromReport(data, report);
  }
  data.sourceFile = sourceLabel;
  writeData(data);
  return { data, inserted, updated };
}

function upsertFieldReport(report) {
  return upsertFieldReportsBulk([report], "外勤回報").data;
}

function normalizeImportedFieldReportRow(row, rowNo, sourceFile) {
  const body = {
    reportDate: row["日期"],
    sessionNo: row["執行場次"],
    calibrationValue: row["校正值"],
    deviceId: row["機台編號"],
    speedLimit: row["路段限速"],
    noiseStandard: row["噪音標準"],
    district: row["行政區"],
    dutyAddress: row["執勤地點"],
    dutyLat: row["執勤緯度"],
    dutyLng: row["執勤經度"],
    signAddress: row["告示牌位置"],
    lampNo: row["路燈編號"],
    signLat: row["告示牌緯度"],
    signLng: row["告示牌經度"],
    distanceMeters: row["距離公尺"],
    submitter: row["回報人員"],
    note: row["備註"],
    submittedAt: row["送出時間"],
    checks: FIELD_REPORT_REQUIRED_CHECKS,
    userAgent: `Excel匯入：${sourceFile || "unknown"}`
  };
  const report = normalizeFieldReport(body);
  report.source = "Excel批次匯入";
  report.importRowNo = rowNo;
  report.importSourceFile = sourceFile || "";
  report.importWarnings = buildFieldReportDistanceWarnings(report, rowNo);
  return report;
}

function parseFieldReportWorkbook(buffer, sourceFile) {
  const workbook = XLSX.read(buffer, { type: "buffer", cellDates: false });
  const rows = sheetToObjects(workbook, ["日期", "執行場次", "校正值", "機台編號", "執勤地點"], "執行成果資料");
  const reports = [];
  const issues = [];
  const warnings = [];
  const seen = new Set();
  rows.forEach((row, idx) => {
    const rowNo = idx + 2;
    if (!Object.values(row).some(v => String(v ?? "").trim())) return;
    try {
      const report = normalizeImportedFieldReportRow(row, rowNo, sourceFile);
      if (seen.has(report.sessionNo)) throw new Error(`同一檔案內執行場次重複：${report.sessionNo}`);
      seen.add(report.sessionNo);
      if (Array.isArray(report.importWarnings) && report.importWarnings.length) {
        warnings.push(...report.importWarnings.map(message => ({ row: rowNo, message })));
      }
      reports.push(report);
    } catch (err) {
      issues.push({ row: rowNo, message: err.message });
    }
  });
  if (!rows.length) {
    issues.push({ row: 0, message: "找不到工作表「執行成果資料」，或標題列不符合樣板。" });
  }
  return { reports, issues, warnings, totalRows: rows.length };
}

app.get("/api/health", (req, res) => {
  res.json({ ok: true, service: "noise-dashboard-data-app", time: new Date().toISOString() });
});

app.get("/api/data", (req, res) => {
  const data = readData();
  res.json({ ok: true, summary: buildSummary(data), data });
});

app.get("/api/summary", (req, res) => {
  res.json({ ok: true, summary: buildSummary(readData()) });
});

app.post("/api/import/excel", checkToken, upload.single("file"), (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ ok: false, message: "請上傳 Excel 檔案，欄位名稱為 file。" });
    const data = parseWorkbook(req.file.buffer, req.file.originalname);
    writeData(data);
    res.json({ ok: true, message: "匯入完成，外網平台已更新最新資料。", summary: buildSummary(data) });
  } catch (err) {
    res.status(400).json({ ok: false, message: err.message });
  }
});

app.post("/api/import/field-reports/excel", checkToken, upload.single("file"), (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ ok: false, message: "請上傳外勤回報 Excel 檔案，欄位名稱為 file。" });
    const parsed = parseFieldReportWorkbook(req.file.buffer, req.file.originalname);
    if (parsed.issues.length) {
      return res.status(400).json({
        ok: false,
        message: `匯入失敗：共有 ${parsed.issues.length} 列未通過防呆檢核。`,
        issues: parsed.issues.slice(0, 50),
        warnings: parsed.warnings.slice(0, 50),
        totalRows: parsed.totalRows
      });
    }
    if (!parsed.reports.length) {
      return res.status(400).json({ ok: false, message: "匯入檔沒有可匯入資料列。" });
    }
    const result = upsertFieldReportsBulk(parsed.reports, "Excel批次匯入");
    res.json({
      ok: true,
      message: `匯入完成：新增 ${result.inserted} 筆，更新 ${result.updated} 筆。`,
      imported: parsed.reports.length,
      inserted: result.inserted,
      updated: result.updated,
      warnings: parsed.warnings.slice(0, 50),
      warningCount: parsed.warnings.length,
      summary: buildSummary(result.data)
    });
  } catch (err) {
    res.status(400).json({ ok: false, message: err.message });
  }
});

app.post("/api/import/json", checkToken, (req, res) => {
  try {
    const payload = req.body;
    if (!payload || !Array.isArray(payload.sessions) || !Array.isArray(payload.vehicles)) {
      return res.status(400).json({ ok: false, message: "JSON 格式需包含 sessions 與 vehicles 陣列。" });
    }
    payload.sourceFile = payload.sourceFile || "api-json";
    writeData(payload);
    res.json({ ok: true, message: "JSON 匯入完成。", summary: buildSummary(payload) });
  } catch (err) {
    res.status(400).json({ ok: false, message: err.message });
  }
});

app.post("/api/reset/seed", checkToken, (req, res) => {
  const seed = JSON.parse(fs.readFileSync(SEED_FILE, "utf8"));
  writeData(seed);
  res.json({ ok: true, message: "已恢復封包內建樣板資料。", summary: buildSummary(seed) });
});



function formatFieldReportResult(report) {
  if (!report) return "";
  const dt = report.reportDate || report.dateISO || "";
  const lines = [
    `日期：${dt}`,
    `執行場次：${report.sessionNo || ""}`,
    `校正值：${report.calibrationValue ?? ""}`,
    `機台編號：${report.deviceId || ""}`,
    `1.路段限速：${report.speedLimit ?? ""} km/h`,
    `2.噪音標準：${report.noiseStandard ?? ""} dB(A)`,
    `3.執勤地點：${report.dutyAddress || ""}`,
    `座標：${report.dutyLat ?? ""}, ${report.dutyLng ?? ""}`,
    `4.告示牌位置：${report.signAddress || ""}`,
    `路燈編號：${report.lampNo || ""}`,
    `座標：${report.signLat ?? ""}, ${report.signLng ?? ""}`,
    `5.告示牌與稽查點之距離為 ${report.distanceMeters ?? ""} 公尺`
  ];
  if (report.submitter) lines.push(`回報人員：${report.submitter}`);
  if (report.note) lines.push(`備註：${report.note}`);
  return lines.join("\n");
}


function aoaToSheet(aoa) {
  return XLSX.utils.aoa_to_sheet(aoa);
}
function setWidths(ws, widths) {
  ws["!cols"] = widths.map(w => ({ wch: w }));
}
function buildFieldReportWorkbook(data, report) {
  const wb = XLSX.utils.book_new();
  const reports = report ? [report] : (data.fieldReports || []);
  const header = FIELD_REPORT_HEADERS;
  const rows = [header, ...reports.map(r => [
    r.reportDate || r.dateISO || "",
    r.sessionNo || "",
    r.calibrationValue ?? "",
    r.deviceId || "",
    r.speedLimit ?? "",
    r.noiseStandard ?? "",
    r.district || "",
    r.dutyAddress || "",
    r.dutyLat ?? "",
    r.dutyLng ?? "",
    r.signAddress || "",
    r.lampNo || "",
    r.signLat ?? "",
    r.signLng ?? "",
    r.distanceMeters ?? "",
    r.submitter || "",
    r.note || "",
    r.submittedAt || ""
  ])];
  const ws = aoaToSheet(rows);
  setWidths(ws, [14,12,10,14,10,10,10,30,13,13,30,12,13,13,10,12,30,22]);
  ws["!autofilter"] = { ref: `A1:R${Math.max(1, rows.length)}` };
  XLSX.utils.book_append_sheet(wb, ws, "執行成果資料");

  const noteRows = [
    ["說明", "本檔案可直接回匯平台。匯入與匯出使用同一格式。"],
    ["必要欄位", "日期、執行場次、校正值、機台編號、路段限速、噪音標準、執勤地點、座標、告示牌位置或路燈編號、距離公尺"],
    ["距離提醒", "告示牌座標與聲音照相設備架設座標距離建議為 100–300 公尺；超出區間或與座標換算差異較大時，匯入不阻擋，只顯示提醒。"],
    ["日期格式", "可填 115.06.24 或 2026-06-24"],
    ["座標格式", "WGS84 小數座標"]
  ];
  const noteWs = aoaToSheet(noteRows);
  setWidths(noteWs, [18, 80]);
  XLSX.utils.book_append_sheet(wb, noteWs, "填寫說明");

  return wb;
}
function buildFieldReportTemplateWorkbook() {
  const wb = XLSX.utils.book_new();
  const sampleRows = [
    FIELD_REPORT_HEADERS,
    ["115.06.24", "S212", 93.9, "OE_ZB004", 50, 86, "三重區", "三重區環河南路120之4號", 25.0558970, 121.4977451, "三重區環河南路110之1號", "283430", 25.0565451, 121.4986460, 110, "", "50 km/h 以下自動對應 86 dB(A)", ""],
    ["115.06.25", "S213", 93.9, "OE_ZB004", 60, 90, "淡水區", "淡水區新市一路一段Times停車場旁人行道", 25.1865425, 121.4332440, "淡水區新市一路一段與新市一路一段281巷口", "", 25.1864081, 121.4346810, 139, "", "50–70 km/h 自動對應 90 dB(A)", ""]
  ];
  const ws = aoaToSheet(sampleRows);
  setWidths(ws, [14,12,10,14,10,10,10,34,13,13,34,12,13,13,10,12,34,22]);
  ws["!autofilter"] = { ref: `A1:R${sampleRows.length}` };
  XLSX.utils.book_append_sheet(wb, ws, "執行成果資料");

  const noteRows = [
    ["欄位", "填寫規則"],
    ["日期", "必填；支援 115.06.24、115/06/24、2026-06-24。"],
    ["執行場次", "必填；例如 S212。同一場次再次匯入會覆蓋既有回報。"],
    ["校正值", "必填；建議 80–110。"],
    ["機台編號", "必填；例如 OE_ZB004。"],
    ["路段限速 / 噪音標準", "50 km/h 以下必須填 86；大於 50 至 70 km/h 必須填 90。"],
    ["座標", "必填；WGS84 小數座標。緯度約 21.5–26.7，經度約 119.0–123.8。"],
    ["告示牌位置 / 路燈編號", "至少填一項。"],
    ["距離公尺", "必填，需大於 0；建議 100–300 公尺。匯入時若不在區間，系統只提醒、不擋匯入。"],
    ["匯入方式", "回報頁面選擇本檔後按「批次匯入 Excel」，匯入與匯出使用同一格式。"]
  ];
  const noteWs = aoaToSheet(noteRows);
  setWidths(noteWs, [22, 86]);
  XLSX.utils.book_append_sheet(wb, noteWs, "填寫說明");
  return wb;
}

function sendWorkbook(res, wb, filename) {
  const buffer = XLSX.write(wb, { type: "buffer", bookType: "xlsx" });
  res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  res.setHeader("Content-Disposition", `attachment; filename="${encodeURIComponent(filename)}"`);
  res.send(buffer);
}

app.get("/api/field-reports", (req, res) => {
  const data = readData();
  res.json({ ok: true, reports: data.fieldReports || [] });
});



app.get("/api/field-reports/:sessionNo", (req, res) => {
  const data = readData();
  const key = String(req.params.sessionNo || "").trim().toUpperCase();
  const report = (data.fieldReports || []).find(x => String(x.sessionNo || "").toUpperCase() === key || String(x.reportId || "").toUpperCase() === key);
  if (!report) return res.status(404).json({ ok: false, message: "查無此場次回報資料。" });
  res.json({ ok: true, report });
});

app.get("/api/field-report/result/:sessionNo", (req, res) => {
  const data = readData();
  const key = String(req.params.sessionNo || "").trim().toUpperCase();
  const report = (data.fieldReports || []).find(x => String(x.sessionNo || "").toUpperCase() === key || String(x.reportId || "").toUpperCase() === key);
  if (!report) return res.status(404).json({ ok: false, message: "查無此場次回報資料。" });
  res.json({ ok: true, report, resultText: formatFieldReportResult(report) });
});

app.get("/api/field-report/result-text/:sessionNo", (req, res) => {
  const data = readData();
  const key = String(req.params.sessionNo || "").trim().toUpperCase();
  const report = (data.fieldReports || []).find(x => String(x.sessionNo || "").toUpperCase() === key || String(x.reportId || "").toUpperCase() === key);
  if (!report) return res.status(404).send("查無此場次回報資料。");
  res.setHeader("Content-Type", "text/plain; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="${key || "field-report"}-result.txt"`);
  res.send(formatFieldReportResult(report));
});


app.post("/api/field-report/parse-text", (req, res) => {
  try {
    const raw = String(req.body?.text || "");
    const line = (label) => {
      const re = new RegExp(label + "\\s*[:：]\\s*([^\\n]+)", "i");
      const m = raw.match(re);
      return m ? m[1].trim() : "";
    };
    const coord = raw.split(/\n/).filter(x => /座標\s*[:：]/.test(x)).map(x => {
      const nums = x.match(/-?\d+(?:\.\d+)?/g) || [];
      return nums.length >= 2 ? { lat: nums[0], lng: nums[1] } : null;
    }).filter(Boolean);
    const payload = {
      reportDate: line("日期"),
      sessionNo: line("執行場次"),
      calibrationValue: line("校正值"),
      deviceId: line("機台編號"),
      speedLimit: (raw.match(/路段限速\s*[:：]\s*(\d+)/) || [])[1] || "",
      noiseStandard: (raw.match(/噪音標準\s*[:：]\s*(\d+)/) || raw.match(/標準\s*[:：]\s*(\d+)\s*(?:分貝|dB\(A\)|dBA)?/i) || [])[1] || "",
      dutyAddress: line("執勤地點"),
      dutyLat: coord[0]?.lat || "",
      dutyLng: coord[0]?.lng || "",
      signAddress: line("告示牌位置"),
      lampNo: line("路燈編號"),
      signLat: coord[1]?.lat || "",
      signLng: coord[1]?.lng || "",
      distanceMeters: (raw.match(/距離(?:為|[:：])?\s*(\d+(?:\.\d+)?)\s*公尺/) || [])[1] || ""
    };
    res.json({ ok: true, data: payload });
  } catch (err) {
    res.status(400).json({ ok: false, message: err.message });
  }
});


app.post("/api/field-report/submit", (req, res) => {
  try {
    const report = normalizeFieldReport(req.body || {});
    const data = upsertFieldReport(report);
    res.json({
      ok: true,
      message: "外勤回報已送出，平台資料已即時更新。",
      report,
      resultText: formatFieldReportResult(report),
      summary: buildSummary(data)
    });
  } catch (err) {
    res.status(400).json({ ok: false, message: err.message });
  }
});

app.get("/field-report", (req, res) => {
  res.sendFile(path.join(__dirname, "public", "field-report.html"));
});

app.get("/field-summary", (req, res) => {
  res.sendFile(path.join(__dirname, "public", "field-summary.html"));
});



app.get("/api/field-report/import-template", (req, res) => {
  try {
    const wb = buildFieldReportTemplateWorkbook();
    sendWorkbook(res, wb, "外勤回報匯入輸出樣板.xlsx");
  } catch (err) {
    res.status(500).json({ ok: false, message: err.message });
  }
});

app.get("/api/export/excel", (req, res) => {
  try {
    const data = readData();
    const wb = buildFieldReportWorkbook(data, null);
    sendWorkbook(res, wb, `執行成果資料-${Date.now()}.xlsx`);
  } catch (err) {
    res.status(500).json({ ok: false, message: err.message });
  }
});

app.get("/api/field-report/result-excel/:sessionNo", (req, res) => {
  try {
    const data = readData();
    const key = String(req.params.sessionNo || "").trim().toUpperCase();
    const report = (data.fieldReports || []).find(x => String(x.sessionNo || "").toUpperCase() === key || String(x.reportId || "").toUpperCase() === key);
    if (!report) return res.status(404).json({ ok: false, message: "查無此場次回報資料。" });
    const wb = buildFieldReportWorkbook(data, report);
    sendWorkbook(res, wb, `${key || "field-report"}-執行成果資料.xlsx`);
  } catch (err) {
    res.status(500).json({ ok: false, message: err.message });
  }
});


app.get("/api/export/json", (req, res) => {
  res.setHeader("Content-Disposition", `attachment; filename="dashboard-data-${Date.now()}.json"`);
  res.json(readData());
});

app.get("*", (req, res) => {
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

app.listen(PORT, HOST, () => {
  console.log(`Noise dashboard data app running on http://${HOST}:${PORT}`);
  console.log(`DATA_DIR=${DATA_DIR}`);
  console.log(`DATA_FILE=${DATA_FILE}`);
});
