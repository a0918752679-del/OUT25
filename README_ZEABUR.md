# Zeabur 502 修正版部署說明

本版修正：
- 明確監聽 `0.0.0.0:${PORT || 8080}`
- 若 `DATA_DIR=/data` 未掛硬碟或無寫入權限，會自動 fallback 到封包內 `data/`，避免服務啟動失敗造成 502
- 內建 `/api/health` 健康檢查
- 管理密碼預設 `Ly69677323`

## Zeabur 建議設定

Environment Variables：

```text
PORT=8080
ADMIN_TOKEN=Ly69677323
```

如果有加硬碟：

```text
DATA_DIR=/data
```

硬碟掛載路徑也要設：

```text
/data
```

如果沒有掛硬碟，請先不要設定 `DATA_DIR=/data`。

## 網路

公有網路綁定到：

```text
HTTP :8080
```

## 測試

先開：

```text
https://你的網域/api/health
```

正常會看到：

```json
{"ok":true,"service":"noise-dashboard-data-app"}
```


## 外勤架設回報頁

本封包新增手機版外勤回報頁：

- 頁面：`/field-report`
- API：`POST /api/field-report/submit`
- 查詢回報：`GET /api/field-reports`

外勤夥伴可用手機開啟：

```text
https://你的網域.zeabur.app/field-report
```

送出後系統會：
1. 寫入 `fieldReports`
2. 同步更新 `sessions`
3. 讓平台首頁 `/api/data` 即時讀取最新資料

正式使用建議設定硬碟：

```text
DATA_DIR=/data
硬碟掛載路徑：/data
```


## 本版調整

- 外勤回報頁 `/field-report` 的機台編號改為下拉式選單。
- 機台編號固定提供 `OE_ZB001` 至 `OE_ZB010`。
- 移除表單下方預覽說明區塊。
- 底部只保留「送出回報」按鈕，手機操作更簡化。


## 本版調整

- 保留底部「預覽」功能。
- 機台編號仍維持下拉式選單 OE_ZB001～OE_ZB010。
- 外勤可先預覽回報文字，再送出更新平台資料。


## 本版新增：文字檔／LINE 文字匯入

外勤頁 `/field-report` 新增「文字匯入」區塊。  
可直接貼上以下格式文字，系統會自動解析並帶入對應欄位：

```text
日期：115.06.24
執行場次：S212
校正值：93.9
機台編號：OE_ZB004
1.路段限速: 50km/h
2.噪音標準: 86分貝
3.執勤地點：三重區環河南路120之4號
座標：25.0558970, 121.4977451
4.告示牌位置：三重區環河南路110之1號
路燈編號：283430
座標：25.0565451,121.4986460
5.告示牌與稽查點之距離為110公尺
```

送出後仍會同步寫入平台資料。


## 本版新增：資料修正與一鍵產出成果

外勤頁 `/field-report` 新增：

1. **查詢既有回報**
   - 輸入執行場次，例如 `S212`
   - 點「載入修正」
   - 可修正欄位後重新送出
   - 同一場次會覆蓋原資料並同步更新平台

2. **一鍵產出執行成果**
   - 點「產出成果」可立即生成文字成果
   - 送出回報成功後會自動產出成果
   - 支援「複製成果」與「下載文字檔」

新增 API：

```text
GET /api/field-reports/:sessionNo
GET /api/field-report/result/:sessionNo
GET /api/field-report/result-text/:sessionNo
```


## 本版新增：Excel 報表產出

新增平台 Excel 報表功能：

```text
GET /api/export/excel
```

可匯出完整平台報表，包含：
- 報表摘要
- 外勤回報
- 場次資料
- 車輛案件

外勤單場成果 Excel：

```text
GET /api/field-report/result-excel/:sessionNo
```

外勤頁 `/field-report` 送出或產出成果後，可點「Excel報表」下載該場次成果。


## 本版調整

### 外勤頁
- 底部只保留「送出回報」按鈕。
- 預覽與產出成果按鈕已移除，送出成功後仍會自動建立平台資料。

### Excel 匯入／匯出格式一致
- 平台匯出的 Excel 工作表名稱為：`執行成果資料`
- 同一份 Excel 可再直接匯入平台。
- 欄位固定：
  - 日期
  - 執行場次
  - 校正值
  - 機台編號
  - 路段限速
  - 噪音標準
  - 行政區
  - 執勤地點
  - 執勤緯度
  - 執勤經度
  - 告示牌位置
  - 路燈編號
  - 告示牌緯度
  - 告示牌經度
  - 距離公尺
  - 回報人員
  - 備註
  - 送出時間


## 手機 APP 呈現方式：PWA

本版已加入 PWA 設定，可用手機或平板「加入主畫面」作為 App 使用。

新增檔案：
- `/manifest.webmanifest`
- `/service-worker.js`
- `/icons/icon.svg`
- `/icons/maskable.svg`

建議使用：
- iPhone / iPad：Safari 開啟 `/field-report` → 分享 → 加入主畫面
- Android：Chrome 開啟 `/field-report` → 安裝應用程式 / 新增至主畫面

App 預設啟動頁：
```text
/field-report
```

部署後測試：
```text
https://你的網域.zeabur.app/field-report
https://你的網域.zeabur.app/manifest.webmanifest
```


## 本版重點：外勤回報獨立彙整網頁

本封包將外勤回報功能獨立區分為三個入口：

```text
/                外勤回報系統首頁
/field-report    外勤手機回報表單
/field-summary   外勤回報彙整頁
```

### 外勤回報彙整頁 `/field-summary`

功能包含：
- 外勤回報 KPI
- 月份、機台、關鍵字篩選
- 場次清單
- 依場次修正資料
- 單場 Excel 匯出
- 全部 Excel 匯出

### 建議分享給外勤夥伴

```text
https://你的網域.zeabur.app/field-report
```

### 建議承辦／管理端使用

```text
https://你的網域.zeabur.app/field-summary
```

## v1.1 外勤回報頁面更新重點

- 法規條件已加入速限與噪音標準連動：50 km/h 以下自動帶入 86 dB(A)；大於 50 至 70 km/h 自動帶入 90 dB(A)。
- 路段速限新增 70 km/h 與「其他」選項；其他速限需手動輸入。
- 新增送出前防呆檢核：日期、場次、校正值、速限/噪音標準一致性、台灣座標範圍、告示牌資訊、距離、完成確認勾選。
- 座標填入後，如距離欄位為空，系統會自動估算告示牌與稽查點直線距離。
- 批次匯入時距離 100–300 公尺採提醒制，不在區間仍可匯入，供後續現場紀錄確認。
- PWA 快取版本已更新，重新部署後手機端可取得新版頁面。

## v1.2 批次匯入與輸入輸出樣板

本版在 `/field-report` 新增「Excel 批次匯入 / 匯出樣板」區塊。

### 新增功能

- 下載輸入樣板：`/api/field-report/import-template`
- 批次匯入外勤回報：`POST /api/import/field-reports/excel`
- 匯出目前外勤回報：`/api/export/excel`
- 封包內附靜態樣板：`/public/templates/外勤回報匯入輸出樣板.xlsx`
- 封包內附 CSV 樣板：`/public/templates/外勤回報匯入輸出樣板.csv`

### 匯入規則

- 工作表名稱需為：`執行成果資料`
- 匯入與匯出使用同一欄位格式。
- 同一「執行場次」再次匯入會覆蓋既有回報資料。
- 批次匯入只更新外勤回報與對應 sessions，不會清空其他場次資料。

### 匯入防呆檢核

- 日期格式需為 `115.06.24`、`115/06/24` 或 `2026-06-24`。
- 路段速限 50 km/h 以下，噪音標準需為 86 dB(A)。
- 路段速限大於 50 至 70 km/h，噪音標準需為 90 dB(A)。
- 座標需落在台灣常用範圍內。
- 告示牌位置或路燈編號至少需填一項。
- 距離公尺需大於 0。
- 告示牌座標與聲音照相設備架設座標距離建議 100–300 公尺；批次匯入時若不在此區間，系統僅顯示提醒，不會阻擋匯入。
- 若距離公尺與座標換算距離差異較大，系統僅顯示提醒，不會阻擋匯入。
- 同一匯入檔內不可出現重複執行場次。

### 操作流程

1. 開啟 `/field-report`。
2. 按「下載輸入樣板」。
3. 依樣板填寫或貼上 Excel 資料。
4. 回到頁面，輸入 Zeabur `ADMIN_TOKEN`。
5. 選擇 Excel 檔，按「批次匯入 Excel」。
6. 若有錯誤，頁面會顯示第幾列與錯誤原因。


## v25 調整
- 「Excel 批次匯入 / 匯出樣板」已移至「回報彙整」頁面。
- 「填寫回報」頁保留單筆回報與修正載入，不放批次匯入區塊。
- 告示牌與設備距離 100–300 公尺維持提醒制，不阻擋匯入。
