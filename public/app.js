let DATA = { sessions: [], vehicles: [] };
let SUMMARY = {};

const $ = (id) => document.getElementById(id);
const fmt = (n) => Number(n || 0).toLocaleString("zh-TW");
const pct = (a,b) => b ? `${(a/b*100).toFixed(1)}%` : "0%";

function monthOf(x){
  if (x.month) return Number(x.month);
  if (x.dateISO) return Number(String(x.dateISO).slice(5,7));
  return null;
}

function setMessage(text, ok=true){
  const el = $("uploadResult");
  el.textContent = text;
  el.className = `message show ${ok ? "ok" : "error"}`;
}

function filteredVehicles(){
  const m = $("monthFilter").value;
  const d = $("districtFilter").value;
  const c = $("caseFilter").value;
  const v = $("vehicleFilter").value;
  const k = $("keywordFilter").value.trim().toUpperCase();
  return (DATA.vehicles || []).filter(x => {
    const xm = x.dateISO ? String(Number(x.dateISO.slice(5,7))) : "";
    if (m && xm !== m) return false;
    if (d && x.district !== d) return false;
    if (c && !String(x.caseType || "").includes(c)) return false;
    if (v && x.vehicleCategory !== v) return false;
    if (k) {
      const hay = [x.plate,x.district,x.location,x.road,x.caseNo,x.officialNote].join(" ").toUpperCase();
      if (!hay.includes(k)) return false;
    }
    return true;
  });
}

function filteredSessions(){
  const m = $("monthFilter").value;
  const d = $("districtFilter").value;
  const k = $("keywordFilter").value.trim().toUpperCase();
  return (DATA.sessions || []).filter(x => {
    if (m && String(x.month) !== m) return false;
    if (d && x.district !== d) return false;
    if (k) {
      const hay = [x.district,x.location,x.deviceId,x.source].join(" ").toUpperCase();
      if (!hay.includes(k)) return false;
    }
    return true;
  });
}

function renderKpis(){
  const sessions = filteredSessions();
  const vehicles = filteredVehicles();
  const fine = vehicles.filter(x => x.caseType === "告發").length;
  const inspect = vehicles.length - fine;
  const traffic = sessions.reduce((s,x)=>s+Number(x.traffic||0),0);
  const cases = sessions.reduce((s,x)=>s+Number(x.fineCount||0)+Number(x.inspectCount||0),0);
  const avgExceed = vehicles.length ? vehicles.reduce((s,x)=>s+Number(x.exceedDb||0),0)/vehicles.length : 0;
  const kpis = [
    ["執行場次", fmt(sessions.length), `全資料 ${fmt(SUMMARY.sessionCount)} 場`],
    ["成案件數", fmt(cases || vehicles.length), `告發 ${fmt(fine)}｜通檢 ${fmt(inspect)}`],
    ["整體 KPI", sessions.length ? (cases/sessions.length).toFixed(2) : "0.00", "平均每場成案件數"],
    ["車流辨識量", fmt(traffic), "依目前篩選條件統計"],
    ["平均超標", `${avgExceed.toFixed(1)} dB`, `車輛資料 ${fmt(vehicles.length)} 筆`]
  ];
  $("kpis").innerHTML = kpis.map(k => `
    <div class="kpi">
      <div class="label">${k[0]}</div>
      <div class="value">${k[1]}</div>
      <div class="note">${k[2]}</div>
    </div>
  `).join("");
}

function renderTables(){
  renderDistrictTable();
  renderMonthTable();
  renderVehicleTable();
}

function renderDistrictTable(){
  const map = {};
  filteredSessions().forEach(x => {
    const key = x.district || "未填行政區";
    map[key] ||= {district:key,sessions:0,traffic:0,cases:0,exceed:0};
    map[key].sessions++;
    map[key].traffic += Number(x.traffic||0);
    map[key].cases += Number(x.fineCount||0)+Number(x.inspectCount||0);
    map[key].exceed += Number(x.exceedCount||0);
  });
  const rows = Object.values(map).sort((a,b)=>b.cases-a.cases || b.sessions-a.sessions);
  $("districtTable").innerHTML = `
    <thead><tr><th>行政區</th><th>場次</th><th>成案件</th><th>車流</th><th>KPI</th></tr></thead>
    <tbody>${rows.map(r=>`<tr><td>${r.district}</td><td>${fmt(r.sessions)}</td><td>${fmt(r.cases)}</td><td>${fmt(r.traffic)}</td><td>${r.sessions ? (r.cases/r.sessions).toFixed(2) : "0.00"}</td></tr>`).join("") || `<tr><td colspan="5">無資料</td></tr>`}</tbody>
  `;
}

function renderMonthTable(){
  const map = {};
  filteredSessions().forEach(x => {
    const key = x.month || "未填";
    map[key] ||= {month:key,sessions:0,traffic:0,cases:0};
    map[key].sessions++;
    map[key].traffic += Number(x.traffic||0);
    map[key].cases += Number(x.fineCount||0)+Number(x.inspectCount||0);
  });
  const rows = Object.values(map).sort((a,b)=>Number(a.month)-Number(b.month));
  $("monthTable").innerHTML = `
    <thead><tr><th>月份</th><th>場次</th><th>成案件</th><th>車流</th><th>完成率</th></tr></thead>
    <tbody>${rows.map(r=>`<tr><td>${r.month}月</td><td>${fmt(r.sessions)}</td><td>${fmt(r.cases)}</td><td>${fmt(r.traffic)}</td><td>${pct(r.sessions, SUMMARY.sessionCount)}</td></tr>`).join("") || `<tr><td colspan="5">無資料</td></tr>`}</tbody>
  `;
}

function renderVehicleTable(){
  const rows = filteredVehicles().slice(0, 500);
  $("vehicleTable").innerHTML = `
    <thead><tr><th>案件</th><th>車牌</th><th>車種</th><th>日期</th><th>行政區</th><th>道路</th><th>量測</th><th>標準</th><th>超標</th><th>金額</th><th>案件編號</th></tr></thead>
    <tbody>${rows.map(x=>`
      <tr>
        <td><span class="badge ${x.caseType === "告發" ? "red" : "green"}">${x.caseType || ""}</span></td>
        <td><strong>${x.plate || ""}</strong></td>
        <td>${x.vehicleTypeRaw || ""}</td>
        <td>${x.dateISO || x.dateText || ""}</td>
        <td>${x.district || ""}</td>
        <td>${x.road || x.location || ""}</td>
        <td>${x.measuredDb ?? ""}</td>
        <td>${x.standardDb ?? ""}</td>
        <td>${x.exceedDb ?? ""}</td>
        <td>${fmt(x.amount)}</td>
        <td>${x.caseNo || ""}</td>
      </tr>`).join("") || `<tr><td colspan="11">無資料</td></tr>`}</tbody>
  `;
}

function renderFilters(){
  const months = SUMMARY.months || [];
  $("monthFilter").innerHTML = `<option value="">全部月份</option>` + months.map(m=>`<option value="${m}">${m}月</option>`).join("");
  const districts = SUMMARY.districts || [];
  $("districtFilter").innerHTML = `<option value="">全部行政區</option>` + districts.map(d=>`<option value="${d}">${d}</option>`).join("");
}

function renderAll(){
  renderKpis();
  renderTables();
  const updated = SUMMARY.updatedAt ? new Date(SUMMARY.updatedAt).toLocaleString("zh-TW") : "-";
  $("statusBox").innerHTML = `
    <span class="status-title">最新資料更新時間</span>
    <span class="status-time">${updated}</span>
    <span class="status-note">已載入平台目前最新資料</span>
  `;
}

async function loadData(){
  const res = await fetch("/api/data", { cache: "no-store" });
  const json = await res.json();
  if (!json.ok) throw new Error(json.message || "讀取失敗");
  DATA = json.data || {sessions:[], vehicles:[]};
  SUMMARY = json.summary || {};
  renderFilters();
  renderAll();
}

async function uploadExcel(){
  const file = $("excelFile").files[0];
  if (!file) {
    setMessage("請先選擇 Excel 檔案。", false);
    return;
  }
  const token = $("adminToken").value.trim();
  if (!token) {
    setMessage("請輸入管理密碼後再更新資料。", false);
    $("adminToken").focus();
    return;
  }
  const fd = new FormData();
  fd.append("file", file);
  const headers = { "x-admin-token": token };

  $("uploadBtn").disabled = true;
  $("uploadBtn").textContent = "上傳中...";
  setMessage("正在上傳並更新資料，請稍候。", true);
  try {
    const res = await fetch("/api/import/excel", { method: "POST", body: fd, headers });
    const json = await res.json();
    if (!json.ok) throw new Error(json.message || "匯入失敗");
    setMessage(`${json.message} 場次 ${fmt(json.summary.sessionCount)} 筆，車輛案件 ${fmt(json.summary.vehicleCases)} 筆，更新時間 ${new Date(json.summary.updatedAt).toLocaleString("zh-TW")}` , true);
    await loadData();
  } catch (err) {
    setMessage(err.message, false);
  } finally {
    $("uploadBtn").disabled = false;
    $("uploadBtn").textContent = "上傳並更新平台資料";
  }
}

["monthFilter","districtFilter","caseFilter","vehicleFilter","keywordFilter"].forEach(id => {
  document.addEventListener("input", (e) => {
    if (e.target && e.target.id === id) {
      renderKpis();
      renderTables();
    }
  });
});
$("excelFile").addEventListener("change", () => {
  const file = $("excelFile").files[0];
  $("fileNameText").textContent = file ? file.name : "選擇 Excel 檔案";
});
$("uploadBtn").addEventListener("click", uploadExcel);
$("reloadBtn").addEventListener("click", loadData);
loadData().catch(err => {
  $("statusBox").innerHTML = `<span class="status-title">最新資料更新時間</span><span class="status-time">讀取失敗</span><span class="status-note">${err.message}</span>`;
  setMessage(err.message, false);
});
