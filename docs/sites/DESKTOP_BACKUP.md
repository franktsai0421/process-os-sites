# 資料備份與還原

Frank 以平台帳號登入後，在資料後台上方、網頁問題回報正下方開啟此頁。伺服器以既有平台工作階段、有效且唯一的主要管理員帳號和獨立的 `PROCESS_IMPORT_OWNER_ID` 比對穩定 ID。一般 ADMIN、同名使用者及缺少綁定時均拒絕。直接進入目的頁及所有操作都會重新驗證。

## 匯出與涵蓋範圍

指定 TEST 的「下載備份檔」會開啟 Frank 專用的加密擷取頁。仍在登入有效期間可隨時開始，已擷取的檔案須經接收器驗證與隔離空站還原。來源收據保留 `cutCertified:false`。[接收設定與驗證程序](OBSERVATION_ENCRYPTED_TRANSPORT.md)。

其他站點原有的匯出流程一次產生一個未加密的 `.backup` 檔。請在私人位置保存。下載狀態代表本瀏覽器已接收完整檔案並交給瀏覽器下載，磁碟存檔由瀏覽器管理。另一個時間來自目前 D1 實際保留的最後一份歷史快照。

- 五個資料表為 `shared_state`、`state_backups`、`web_feedback_store`、`access_events`、`access_event_exports`。已知登入、撤銷、擁有者初始化與傳輸紀錄屬於各站自己的安全與作業狀態。
- 顯式匯出時列舉 R2 中繼資料，再從目前及所有保留的歷史快照驗證內容定址的 documents、工作草稿、已儲存及待審資料、audit、allocations 與 legacy sources。支援既有 inline、snapshot、records 及 chunked 格式。排除已知的內部傳輸副本及可重新衍生的投影。保留所有可驗證且屬於業務範圍的獨立媒體。模具點檢與分件校準各自使用獨立的 evidence namespace，參考縮圖分別指向模具設備及檢具設備。
- 依 SHA、關聯、報表 ZIP 結構及允許的格式驗證物件。遇到缺少／無法分類的引用、不明資料表／容器、無法安全移轉的 metadata 或超限時拒絕。V143 舊匯出拒絕的具體物件尚未辨識；現有站的檔案完整性須在授權的唯讀操作中驗證。
- 檔案內的帳號、角色、覆寫權限與歷史人員 ID 可攜。結構化密碼、雜湊、工作階段、金鑰與個別站點控制資料會剔除或使不安全的容器被拒絕。人工輸入的文字、截圖與業務附件仍屬敏感資料。
- 來源所有 D1 根、R2 inventory/ETag 和授權均經最後比對，成功才送出完整結束標記。匯出、預覽皆唯讀。一般 bootstrap、導覽、讀取與送審不會掃描備份。

### 匯出耗時與失敗追蹤

V149 在共享 TEST 曾回 HTTP 503，該次平台顯示經過 223.262 秒、CPU 31.080 秒、Worker outcome 為 `ok`。當時未取得回應本文或階段紀錄，無法據此判定失敗原因。V149 會先逐件讀取並驗證所有支援媒體，在回應標頭之後再依原 ETag 和雜湊讀取一次。owner 的 `document-check` 成功只涵蓋文件預檢。

實際 owner POST 匯出通過身分與同源檢查後，Worker 會以 `SITE_BACKUP_EXPORT` 及隨機 `run` 追蹤碼記錄下列階段。使用者在收到標頭後會看到「正在接收備份檔案」。瀏覽器收到的總長度須符合 `X-Backup-Bytes` 且包含完整尾標才會交付下載。應用程式回應的 `X-Backup-Run` 可對應同一輪紀錄。平台在送出標頭前中止時，請依時間與平台請求紀錄查找。

| 階段 | 完成時已核對的範圍 |
|---|---|
| `database`、`inventory` | D1 結構、資料量與五表內容；來源 R2 中繼資料及初始修訂。 |
| `graph` | 來源文件、巢狀引用、歷史、所需附件關聯及可攜文件摘要。 |
| `media` | 各媒體依 ETag 讀取，以原本的清單次序驗證雜湊、類型及報表。最多同時讀取四個，並行組的宣告原始大小合計至多 2 MiB；較大物件單獨讀取。 |
| `manifest` | 內嵌權限文件、清單容量、整檔長度與送出前授權。 |
| `stream`、`completion` | 依序送出清單、媒體及歷史本文；重新比對五表、完整 R2 inventory 與 owner 授權後送尾標。 |

日誌只記錄每階段的開始、完成、失敗或取消，以及經過毫秒數、D1 呼叫／語句數、R2 LIST／GET、列舉筆數、成功讀取 bytes、已處理文件／媒體數及交給串流的檔案 bytes。計數每階段歸零，授權查詢另行進行。每階段最多八筆進度事件，間隔至少 15 秒，在讀取返回時更新。這些是經過時間；Worker CPU 另看平台紀錄。伺服器完成不能取代瀏覽器的長度與尾標核對。

完整性或權限拒絕保留原錯誤碼。D1 批次拒絕或回應結構無法辨識，分別回傳 503 與 `BACKUP_DATABASE_QUERY` 或 `BACKUP_DATABASE_RESULT`。可捕捉、未分類的內部例外映射為 `BACKUP_EXPORT_<階段>_FAILED`。標頭送出後，瀏覽器可能看到 `BACKUP_TRUNCATED` 或 `BACKUP_EXPORT_STREAM_INTERRUPTED`。平台硬性中止可能沒有最後一則事件，或無法提供應用日誌；此時只能說明已看到哪個階段。授權檢視 Sites Worker 日誌時需包含 info 等級，依 `run` 和時間核對。程式不將追蹤資料寫入 D1 或 R2。

### 唯讀資料表檢查

以已登入的主要管理員工作階段，在同一 Site 開啟 `/api/site-backup?action=schema-check`。驗證身分後只查 D1 的資料表目錄與五張匯出表的欄位，回應前再次驗證身分。成功回傳 200、資料表數量與是否有 `sqlite_stat1`。此檢查不產生備份檔；容量、歷史快照與附件仍由完整匯出驗證。

結構拒絕回傳 409。`BACKUP_SCHEMA_QUERY` 表示 D1 拒絕或無法完成查詢，`BACKUP_SCHEMA_RESULT` 表示回應結構不符。`BACKUP_SCHEMA_MISSING_TABLE` 與 `BACKUP_SCHEMA_COLUMNS` 分別指出缺少必要匯出表或欄位集合不符。`BACKUP_UNKNOWN_TABLE` 只用於辨識到額外表名，診斷會提供未知表數量與最多五個簡單識別名稱；請僅在受權管道核對。一般匯出拒絕只回錯誤代碼。

隔離 D1 在執行最佳化後會自行建立保留表 `sqlite_stat1`；檢查精確識別該表，備份不取用其統計資料。V147 在 TEST 的 owner 診斷回傳 27 張表，沒有 `sqlite_stat1`，唯一未辨識表為 `__appgarden_migrations`。[Cloudflare D1 最佳化說明](https://developers.cloudflare.com/d1/sql-api/sql-statements/#pragma-optimize) · [SQLite 內部統計表格式](https://www.sqlite.org/fileformat2.html#the_sqlite_stat1_table)。

Sites 部署遷移帳本 `__appgarden_migrations` 記錄流水號 `id`、已套用的 SQL 檔名 `name` 和套用時間 `applied_at`。只有精確表名及已核對的完整建表定義才會通過，診斷顯示 `sitesMigrationLedger: true`。同名異形表回傳 `BACKUP_SCHEMA_PLATFORM_LEDGER`，其他未知表繼續拒絕。匯出與還原均不讀寫帳本資料列，目標站保留自己的遷移紀錄。[官方 Wrangler 帳本實作](https://github.com/cloudflare/workers-sdk/blob/wrangler@4.92.0/packages/wrangler/src/d1/migrations/helpers.ts) · [獨立 Sites 原生目錄的建表定義 SHA-256](https://github.com/GenesisSocietyEngine/Genesis-AI-Juris/blob/5eba7f5c210e0e1ded4e2e49ad525db66297bf96/docs/testing/m0-platform-ledger-2026-09-25/SCHEMA_COMPARISON.json)。

### 唯讀文件容量檢查

主要管理員以同源 POST 呼叫 `/api/site-backup?action=document-check`，可取得去重後不可變文件數量、UTF-8 位元組總數、最大可攜文件與最大已走訪來源紀錄的大小。讀取範圍與匯出文件預檢相同。成功時重新核對授權與來源修訂。遇到單篇／巢狀工作集、chunk 展開量或內嵌清單容量拒絕時會回傳 413 及 `complete:false`，數字只代表已走訪部分。回應不含名稱、內文、附件或備份檔。媒體完整性仍須由完整匯出驗證。

## 新隔離站點

來源與目標須為不同的實際 Site project 和 HTTPS origin，具獨立空白的 D1/R2。站點管理方必須先完成獨立佈建與擁有者設定。相容性限於相同的程式 commit 與支援的資料表結構。設定 `PROCESS_BACKUP_FRESH_PROJECT_ID` 為該新專案的編譯 project ID。程式內既有的共享 TEST project ID 永遠無法使用此模式。

1. 以獲准的初始化程序設定 `PROCESS_IMPORT_ORIGIN`、獨立的 target fingerprint、`PROCESS_IMPORT_MANIFEST_SHA256`（來自受信任的來源匯出完成畫面）、`PROCESS_PROGRAM_COMMIT`、owner ID 及該站自己的 session signer。開啟 import 與 session revocation，停用 demo login 與 release。不得重用來源 signer 或與舊傳輸／退休活動混用。
2. 使用既有的一次性 owner bootstrap 在空目標建立 Frank 帳號；關閉 bootstrap 與移除一次性 secret。依照既有的 `PROCESS_IMPORT_CAPACITY_JSON` 格式提供同一 project/fingerprint、24 小時內的可用 D1/R2 容量與核對依據。預覽及還原皆檢查容量。預估保留至少 1 GiB R2 空間並計入序列化 D1 資料的四倍和 1 MiB 緩衝。
3. 登入隔離站後開啟 `/api/site-backup?action=page`。選取「空白的新隔離站點」與一個備份檔。預覽完整驗證該檔後，輸入完整目標 origin 並勾選獨立確認。簽章預覽收據綁定此工作階段、檔案及目標，有效十分鐘。
4. R2 使用條件式新增和讀回比對。一般流量在暫存期間仍關閉。全部成功後，以一個 D1 transaction 核對 owner、工作階段、初始化紀錄及修訂，安裝業務資料並啟用站點。保留目標 owner 的 scrypt 憑證與安全狀態。其他匯入帳號沒有憑證，停用狀態保留。Frank 以既有「使用者與權限」為需要存取的同仁設定新密碼。
5. 不確定結果時重開管理頁查看目標狀態。active 的目標拒絕再次匯入。desktop-staging 仍隔離；由站點管理者核對相同檔案與目標後可重新預覽，完整驗證既有暫存 bytes。持續隔離並另行處理衝突的暫存物件。此功能不刪除或覆蓋既有媒體。目標未啟用時必須維持 import 可見性閘門。

## 目前站點復原

提供同一 Site/project/origin/程式與檔案格式的唯讀預檢、檔案與目前修訂，並說明備份後草稿、送審、核准與附件更新將被取代。還原 API 無條件拒絕此模式。既有架構尚無可涵蓋所有 writer 的維護凍結、已驗證的完整 rollback、跨 D1/R2 的安全切換，以及依穩定 ID 保留目前憑證／安全狀態的程序；不能據此進行原站復原。[寫入端盤點、故障注入與啟用條件](SAME_SITE_RECOVERY_READINESS.md)。

## 容量、驗證與程式回退

V148 的 `BACKUP_DOCUMENT_CAPACITY` 只有一個觸發條件：去重、剔除機密後的不可變文件本文累計超過 12 MiB。V2 匯出會先建立文件摘要、次序、長度及媒體清單，再逐筆送出媒體及可攜文件。被引用文件跟在其引用者之後。預覽與暫存逐筆核對 SHA-256、長度、模組關聯與附件引用，最後檢查結束標記。仍可讀取 V1 檔，正式啟用沿用既有的程式 commit、來源／目標、綁定摘要及結構相容性檢查。

- 完整檔案上限 512 MiB，單一媒體 32 MiB。不可變歷史本文可合計超過 12 MiB，單筆 JSON、同時展開的引用鏈，以及每份 chunked state 的來源／邏輯資料各有 12 MiB 工作上限。拒絕時不略過歷史。
- D1 五表原始欄位合計及完整清單各限 12 MiB。表列、存取權限所需的當前文件、儲存區獨立 JSON、文件位置與媒體描述均占清單空間，JSON escaping 也計入。每表最多 10,000 列，清單最多 10,000 個物件、來源 R2 inventory 最多 110,000 筆。
- 頁面操作逾時十分鐘。瀏覽器接收完整 Blob 並驗證尾標後才交付下載。預覽與確認各上傳一次完整檔案。託管平台的 request body、CPU、subrequests、D1 transaction 與用戶端資源可能更早達限。隔離測試的檔案大小不代表實站服務保證。

- 原生整合測試 `node --test tests/site-backup-native.test.mjs` 使用兩組暫時的 workerd、D1 與 R2。設 `BACKUP_BROWSER_RESTORE=1`、裝好 Playwright Chromium（或提供 `CHROMIUM_PATH`）可由瀏覽器完成隔離目標的預覽、輸入與確認。涵蓋中斷、同檔重試及權限驗證。設 `BACKUP_STREAM_STRESS=1` 可重跑超過 128 MiB 的單檔串流匯出、預覽、空站還原與歷史摘要逐筆比對。
- 編譯後以相同 `PROCESS_PROGRAM_COMMIT` 執行 `node tests/site-backup-browser.mjs`，測試資料後台實際導覽、下載、兩語版面與目前站點預檢。
- 共享 TEST 只部署已審核程式。保留既有綁定、資料及登入設定；勿啟用隔離目標設定。用允許的唯讀檢查確認 owner／非 owner 及匯出。回退是重新發佈前一個已知良好程式版本及既有設定。此功能不含 schema migration，也不以資料還原作為程式回退。

## V150 唯讀備用擷取（預設關閉）

直接輸入同站 `/api/site-backup-observation`。本版的程式碼審批函式固定回傳空值，直接 GET 或 POST 都回 404。沒有環境開關、SQL 遷移、新資源或一般員工導覽變更。日後啟用需要另一個經 Frank 核准的 PR，填入該 TEST 的 project、精確 HTTPS origin、穩定 owner ID、`v150-portable-business-v2` 範圍、私人離線目的地代號及最長七天的截止時間。目的地代號是批准紀錄，瀏覽器無法認證磁碟所有權。需先確認實際私人目錄、唯一收件人、可讀者及保留期限。

- 已有有效 owner 工作階段，可直接開獨立頁。它不載入 SPA、事件回報器或延遲媒體。有效批准下，頁面 GET 驗證帳號和撤銷狀態；按鈕經使用者選擇私人目錄後才送同源 POST。沒有工作階段會直接拒絕。既有登入流程可能更新限流紀錄，不屬於零寫入擷取。勿從會補建媒體的功能頁或會傳送事件的資料後台進入。
- 固定五張業務表與明確欄位，沿用原來的結構化私密欄位規則。狀態根允許既有 shared-state 可寫模組、有界的製程編輯線別、processAccessControl 和已辨識照片模組。遇未涵蓋模組直接拒絕整包。R2 範圍包括已辨識且獨立存放的業務照片、檢驗歷史、復原媒體、回報附件與稽核報告。來源名稱空間、模組、大小與依賴需與可攜規格相容。使用者自行輸入的文字和圖片仍可能含敏感資料。
- 站主匯出涵蓋 BOM／製程編輯主控、例行 FQC 啟用值與雙段舊版編輯器工作區。整合演練的範圍、容量界線及仍會拒絕的情況見[唯讀備份驗收](OBSERVATION_SCOPE_AUDIT.md)。
- 若一筆目前或歷史狀態含多個獨立的 records-v1 模組引用，整列巡覽達到可分攤的限額時，會重新核對原始列，分次驗證各引用及附件，再交付含已去除機密欄位的資料列。缺少最終收據或空站驗證的部分檔不能當成備份。單一子樹仍受 64 次讀取、8 MiB 累計輸入、6 MiB 單物件、128 份文件與 6 MiB 文件輸出限制；無法完成的前綴列舉會停止。錯誤碼只標示觸發的檢查。
- R2 目錄只用供應商傳回的 cursor 續頁。若一次只處理部分物件，續讀時核對整頁的版本、ETag、大小、型態、自訂中繼資料及下一頁位置，再從同頁偏移繼續。頁內可換序；跨頁範圍交錯時，每次額外重讀一頁已經過的目錄，直到證明沒有同名物件。重複、重讀內容改變或游標無法驗證時停止。不同次調查若改變物件的輸出次序，也可能安全停止。更新前建立的接續憑證需要重新開始。
- 不接受來自用戶端的 SQL、路徑或資料列 ID。每頁使用期限內、綁定站點、程式、批准、owner 和原 session 的加密接續憑證。資料列先鎖定內容摘要，再讀取及去除敏感欄位才回傳。R2 GET 使用該次目錄的 ETag、版本與長度。歷史引用驗證來源摘要。結束時覆查五表和物件目錄。收據的 observation 區間無法證明 D1、R2 有共同切點或排除未完成的舊版上傳，始終標記 `cutCertified:false`。
- 清單以三趟有序觀察（初始、擷取、結束複核）比對項數與摘要。每次掃描最多列出 128 筆，每次最多驗證 32 個資產索引成員或同一歷史資料列的附件引用，接續時重新比對索引版本或資料列摘要。圖驗證只查詢該列所需的文件、業務物件與媒體版本。小圖可在同頁傳送最多 8 個、共 256 KiB。超過 512 KiB 且以內容定址的 JPEG、PNG、GIF、WebP 照片，先對單一物件串流檢查簽名與整檔 SHA-256，再以最多 512 KiB 一段傳送，逐段核對版本、ETag、長度與摘要。每張照片受原 V2 32 MiB 上限保護。需完整解碼的文件／報告仍有獨立的單一請求預算（最多 6 MiB 的物件、每個圖讀取 8 MiB／64 次查詢）。D1 單列最多 2 MiB，V2 表及清單仍須放入 12 MiB header。每個回應資料頁最多 8 MiB，整輪資料頁序列化最多 1 GiB，V2 檔自身最多 512 MiB。接續憑證最長一小時。目前 owner 驗證只接受有界 inline 或 records-v1 現況，歷史可含舊 chunked 與單檔快照。超限會回應階段及原因。共享 TEST 實際容量與成功率尚未驗證。
- 支援目錄選擇的桌面瀏覽器會將去敏資料頁存入指定私人目錄的 `.capture`。它仍是敏感的明文中間檔。每 8 步或 2 MiB 將資料段寫入私人工作目錄，再更新本地 checkpoint。掉線可重送相同憑證；重新載入同一分頁並再次選取原目錄，可以從最後一次完整 checkpoint 繼續。最後組裝時覆核磁碟資料段的摘要鏈。過期或來源變更請從頭重做。重啟按鈕不刪除舊工作目錄；結束後應依約定期限清除私有暫存。最終檔不含 cookie、接續憑證或原有密碼。暫存 checkpoint 含加密的短效接續憑證，使用時仍需原有 owner 工作階段。只有完成下列離線驗證才發布一個 V2 備份及一份收據。兩者在同一個新的私人子目錄出現，收據包含資料頁摘要鏈、各表列數、成員數、manifest 與實際磁碟 SHA-256。收據是私有檔案比對證據，沒有獨立平台簽章。
- 離線工具需要本提交及已安裝的相容 Node 相依套件。以該提交的 esbuild 執行一次，從已核准的範圍填入參數。PRIVATE_DIRECTORY 應是擁有者專用的現有目錄（0700）。收據中的 SOURCE_PROGRAM 是來源執行程式 SHA。不透過網路傳送資料。

```sh
node_modules/.bin/esbuild scripts/site-backup-observation-receiver.mjs --bundle --platform=node --format=esm --outfile=/tmp/process-observation-receiver.mjs
node /tmp/process-observation-receiver.mjs CAPTURE PRIVATE_DIRECTORY SOURCE_PROJECT SOURCE_ORIGIN SOURCE_PROGRAM APPROVED_DESTINATION_ID
```

離線工具檢查資料頁序列、來源、目的地和摘要，重建 V2 後以原版 reader 驗證去敏資料、必要引用、成員內容與結束標記。目標還原仍須使用獨立空站與原有 preview/restore 確認。舊站不執行還原。此流程只代表指定範圍的觀察值。沒有跨儲存切點時，仍不能把這份備用檔宣告為可證實時間點的整站備份。


### 共享 TEST 的啟用與停用

審查本 PR 只核准程式能力，正式部署仍維持關閉。日後由 Frank 指定唯一收件人、只有該收件人可存取的離線目錄及其代號、資料範圍、保留時間與 UTC 起訖。該目錄與明文暫存均不可位於 Drive、同步目錄或共享資料夾。另開啟用 PR，在 `lib/site-backup-observation-approval.mjs` 唯一的 `reviewedGrant` 填入以下欄位，經本人核對、合併，再循既有 GitHub 部署流程發布。審批紀錄保存收件人、私有位置與期限；原始碼僅放不含實際磁碟路徑的目的地代號。

| 欄位 | 核准值與查核 |
|---|---|
| project / owner | 固定 `appgprj_6ad9abaff47c8191846eb9821034696b`／`frank`，另有原站 owner 綁定與平台身分查核 |
| origin / scope | 核對現有 TEST 的精確 HTTPS origin；唯一範圍 `v150-portable-business-v2` |
| destination | 綁定已批准收件人和私人離線目錄的 `private-offline-…` 代號。瀏覽器本身不能證明該目錄的 ACL 或同步設定 |
| notBefore / expires | 兩個 UTC epoch 毫秒整數，核准窗口最多七天；到期立即拒絕 |

有啟用批准後，用受支援的桌面 Chromium 從既有 owner 工作階段直接開啟該入口。iPhone Safari 不支援這個目錄選擇流程。取消選擇不會擷取；寫入失敗請保留原私人目錄並在期限內恢復。停用由 GitHub PR 把 `reviewedGrant` 還原為 `null` 並部署。其後 GET、POST 及接續請求在准入階段拒絕。全程無需修改環境、綁定、遷移或來源資料。Windows 個人裝置與共享 TEST 的實際結果必須另行驗收。

### 舊製程轉換資料的可攜條件

records-v1 的目前列及歷史列可在 `values`、`legacySources` 保留採用工具產生的 `processAuthoringRecovery`。擷取與 V2 還原會檢查每個原始 UTF-8 字串的 SHA-256、整組來源摘要、來源版本與保留草稿的版本、工段內容及識別。核對來源摘要可保留原工作流程的 generation 與基線識別。一般員工頁面仍透過既有製程工作流程讀取業務資料。

舊編輯器以分類和線別組成鍵名。既有 ASCII 規則以外的鍵，必須在同一引用群組內有已驗證的復原清單登記，且文件內的分類、線別必須逐字相符。支援每段最多 64 個 UTF-16 單位的字母、數字、組合符號、底線、連字號及內部單一空格；每段須具 NFKC 正規形式，受到保護或不可見名稱會拒絕。程式保留原字串，遇到身分碰撞、無法核對的來源或缺少媒體就停止。這項支援限於轉換工具有寫入依據的兩個群組。

若備份的機密欄位排除規則會改變受原雜湊保護的資料，擷取以 `BACKUP_AUTHORING_REDACTION` 停止。保留舊雜湊與改寫後的內容會使驗證失敗；重算雜湊又會產生不同的來源與工作流程識別。此種資料若要可攜，需要另行核准具有獨立來源與可攜摘要的資料格式。本版保留原始承諾，仍只允許隔離空站還原。

### 單次關聯讀取額度

站主擷取每次關聯巡覽最多執行 64 次 R2 HEAD、GET、LIST。大型 records-v1 目前列、歷史列及單層 R2 快照可依模組與不可變本文分批處理。重試時重新核對資料列及快照，完成每批本文、必要附件和原有轉換摘要檢查後才組回父文件。校正復原清單每批核對最多 32 份封存媒體的型別及大小。V2 接收器仍須獨立核對整份檔案。

若單一不可分割的子樹仍超過額度，站主錯誤畫面會顯示階段與本次三種讀取次數。不同資產的版本列舉、單檔 6 MiB、讀入合計 8 MiB、加密續傳狀態容量及其他既有上限仍可能阻擋擷取。收據保留 `cutCertified:false`。可用 `node tests/observation-read-budget-lab.mjs` 在本機 R2 模擬器比較 64 與 80 次的成本；兩個測試版本皆使用合成資料。
