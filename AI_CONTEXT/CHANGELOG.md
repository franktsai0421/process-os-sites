## 2026-12-05 · 資料備份匯出診斷

隔離校正與離線匯入保留 records-v1／分塊來源格式和歷史引用，兩種可攜檔均通過空站還原。[驗證範圍與啟用條件](../docs/sites/COORDINATED_BACKUP.md#encoded-maintenance-sources)。

隔離候選支援較大校正與離線照片的分批私有準備、固定版本提交及安全清理。[容量、故障驗證和發布條件](../docs/sites/COORDINATED_BACKUP.md#resumable-private-maintenance-preparation)。

隔離候選已驗證校正重設與多圖離線匯入的單次提交，以及受保護重設的登錄、取消與授權。詳見[範圍、故障測試及上線條件](../docs/sites/COORDINATED_BACKUP.md#calibration-reset-offline-import-and-protected-reset-authority)。

The isolated candidate now permits IQC create with unavailable, unchanged FQC evidence. [Retained reference proof, blank-site restore and remaining gates](../docs/sites/COORDINATED_BACKUP.md#unavailable-fqc-evidence-during-iqc-create).

Bounded external-row and checkpoint/feedback writer coverage, in-flight rollback, and full-pack randomized employee arrivals are tracked in the [isolated draft evidence](../docs/sites/COORDINATED_BACKUP.md#external-rows-repairs-and-deletion). Production export remains guarded.

The isolated two-generation handover, inline shared/history/audit row capture, and matched pack scheduling tests are documented in [coordinated backup](../docs/sites/COORDINATED_BACKUP.md#distinct-media-generations-and-handover-evidence). A final platform source-generation barrier remains required.

#241 blocks an uncertified public download; native D1 enrollment, private bounded V2 packing and owner-bound cleanup are exercised only on isolated sources. [Proof and remaining gates](../docs/sites/COORDINATED_BACKUP.md).

owner 匯出依階段記錄耗時及讀取計數。D1 維持容量與修訂檢查，減少重複統計；媒體預檢可在固定大小與件數內並行讀取。瀏覽器核對預期長度與完整尾標後才提供檔案。[診斷、資料範圍與限制](../docs/sites/DESKTOP_BACKUP.md)。

## 2026-12-04 · 資料備份與還原

加入 Frank 專用的單檔匯出、建立隔離站點與目前站點唯讀預檢。資料表預檢識別 D1 產生的 SQLite 查詢統計表、核對 Sites 部署遷移帳本的完整建表定義，並提供 owner 專用的唯讀結構診斷。單檔 V2 將歷史文件本文改為逐筆串流，匯入可驗證 V1／V2，主要管理員可唯讀檢查文件數與大小。[範圍與限制](../docs/sites/DESKTOP_BACKUP.md)。

## 2026-12-04 · 例行檢查送審及回讀

四項例行檢查共用的紀錄讀寫減少逐欄非同步處理。FQC／IQC 縮小月計畫來源重複的回讀資料，模具與檢具減少獨立請求內複製整本台帳的成本。送審後沿用原有回執與重讀。

## 2026-12-04 · 品質側欄進頁

例行 FQC 的進頁回應只傳一份相同標準快照，瀏覽器還原每筆工作的獨立副本。版本確認優先取得主資料案件清單，模具與校準的待審數在同一次進頁已讀成功時可直接顯示。中控總覽只載入總覽所用的核准目錄與派工資料。

## 2026-12-03 · 工段新增與清單

新增工段視窗將代碼、名稱分成兩列。手機工段卡保留逐筆引用和狀態操作，原有設備資料保留在版本與 Excel。

## 2026-12-03 · 工段頁版面

工段頁的開稿、存取、送審及待審入口集中到原生版本卡。手機逐列顯示工段欄位，Excel 工具依原權限提供。

## 2026-12-03 · 線別工段與主資料審核候選

首次開啟 LINES 可保留已開啟但內容仍與核准版相同、尚未存取或送審的 PROCESS 草稿。保留原識別與歷史，後續流程編輯沿用同一份草稿。

線別獨立篩選、工段停用／恢復與有條件刪除，沿用原主資料審核。下游在自己的案件核准時再次核對新增引用。[共用草稿規格](../docs/specs/current/SHARED_DRAFT.md)。

## 2026-12-02 · 線別與工段管理復原候選

修正獨立頁的核准來源投影、審查比較與舊版歷史讀取。舊產品與群組的工段引用網址沿用原識別與權限；已退役工作副本僅供精確查閱。原始資料切換條件、離線準備及桌機／手機試用見[驗收紀錄](../docs/acceptance/lines-restore-20261202.md)。

## IPQC-AB 全模組送審與核准報錯

資料頁顯示伺服器對該次已存快照的逐項驗證結果。跨群組修正會重新核對目的群組權限，開啟對應工段及項目；待審案件的核准報錯供唯讀核對。存取及送審前以同一資料修訂核對已載入的全模組快照，修訂不符時完整重讀。存取回執區分當次操作者與原快照儲存人。詳見[送審政策](../docs/specs/current/IPQC_POLICY.md)。

## 2026-12-01 · 一般設備刪除引用查核

並行讀取必要的標準版本，合併 IPQC-AB 小範圍的讀取批次，沿用逐件校驗及核准前的修訂核對。見[設備規格](../docs/specs/current/QUALITY_EQUIPMENT.md)。

## 2026-11-30 · TEST 檢具主檔單件清理

一般檢具刪除依標準、例行檢驗與校準實際引用判定，核准後保留原設備 ID 與歷史。見[設備規格](../docs/specs/current/QUALITY_EQUIPMENT.md)。

新增預設關閉的逐件 TEST 授權。原始建立與核准證據、停用狀態、標準及校準歷史通過後，可循設備版本流程移出現行清單。曾校準的測試分件可使用獨立授權逐件列舉已完成 Reset 的檢查點，核對匯入世代及帳本前後校驗值。核准保留歷史及 ID，最終寫入核對資料修訂與 TEST D1。詳見 [規則](../docs/specs/current/QUALITY_EQUIPMENT.md) 與 [驗收](../docs/acceptance/equipment-test-fixture-removal.md)。

TEST 單件取證與清理會核對現行匯入。若原匯入曾由擁有者中止，則須由已完成的退役紀錄直接指定這次生效匯入，並核對封存資料。[匯入承接驗收](../docs/acceptance/equipment-test-pin-discovery.md#test-import-lineage)

TEST 設備單件資格查詢與核准會逐一驗證標準歷史物件，重複版本共用同一筆內容時沿用該次校驗結果。詳見[歷史引用驗收](../docs/acceptance/equipment-test-fixture-removal.md#bounded-standard-history-verification)。

## 例行 FQC 每項每期排程

每個已核准定期項目每期建立一筆工作，無關聯產品也排程。新計畫鎖定候選產品；新報告單選樣品，複測沿用原樣品。舊產品工作與文件保留。詳見[排程規格](../docs/specs/current/ROUTINE_FQC.md)。

## 檢具與測試設備校準

校準報告與復測草稿在清單顯示已存照片張數，開啟單件可查閱或於儲存時移除舊照片。設備後台清單、查看資訊與編輯頁首以紅字顯示已核准的不合格或報廢狀態。

待審數量只讀取帳號權限與校準台帳。清單、草稿與審核共用同一次請求的權限判定，交付資料與寫入前重新核對登入狀態。重設發生版本衝突後，管理員關閉並重新預覽即可看到新修訂，再決定是否確認。[量測方法與回歸範圍](../docs/acceptance/calibration-native-isolated.md#校準效能與衝突驗證)。

清單讀取生效設備與群組，只帶回本階段的數量、狀態及顯示資料。單件紀錄和文件明細在開啟時讀取。儲存草稿、送審與撤回沿用現行設備與完整台帳核對，保留版本衝突、照片驗證及寫後讀回。[清單與工作階段的隔離驗收](../docs/acceptance/calibration-native-isolated.md#清單與工作階段的分項量測)。

## 例行 FQC／IQC Reset 與 IQC 開始日期

特殊功能會區分 Reset 授權到期、帳號遭拒與暫時讀取失敗。IQC 已啟動時，日期鎖定提示改為說明重新設定日期的流程。詳見[例行檢查模型](models/ROUTINE_FQC.md)。

## 例行 IQC 排程

管理員預覽、啟動及重讀排程時，只展開開始日適用的核准快照與其後生效的變更。需要的快照讀取失敗仍會停止操作。

## 設備主檔草稿與送審收據

設備主檔沿用未變快照時顯示原儲存者與時間。送審保留原操作識別，使用存檔識別與案件收據核對待審狀態。設備送審及核准只需展開四個品質模組的生效標準；刪除及還原仍檢查既有歷史。

## 例行 Reset 確認與 FQC 產品識別

管理員送出 Reset 前會重新讀取最新資料。若版本、待審數或待確認操作改變，須再核對並確認一次。FQC 期別卡顯示各產品代碼與名稱，以便區分同一規則套用的產品。

## 校準草稿與歷史照片

校準草稿的送審提示保留在按鈕下方，歷史紀錄獨立顯示輪次狀態。從紀錄開啟照片時，讀取失敗會顯示中越文說明。上傳收到明確的照片撤銷回應時，可在原欄位替換該檔並保留其他選取。

## 設備替換的草稿與回執讀取

四個品質模組的設備替換共用原有儲存與核准流程。替換時只讀取選定模組的儲存相依資料，已送出而結果待確認的操作可從原按鈕查詢收據。詳見 [品質檢具規格](../docs/specs/current/QUALITY_EQUIPMENT.md)。

## IPQC-AB 類別工段

IPQC-AB 與製程編輯台共用已核准群組預設與缺少預設時的工段排序。路線外的舊標準可從既有入口查看。

## 檢具單件分類與手機套用

新增時可手填資產號與分件號，重複組合會提示修正。單件「修改」可直接依序選擇類別、子類別與規格群組，群組選項列出代碼與名稱，核對原分類及目的分類後按「套用」。手機表單內容可獨立捲動。存取草稿與送出審核沿用既有流程。

## IQC start preview and selectable periods

The start preview, calendar selection and plan writer apply the same job eligibility check. Superseded or expired periods remain in calendar history and existing plans keep their jobs.

## IQC date preview and Reset receipt recovery

The IQC date dialog requires a successful read-only preview of the selected date and shared revision before enabling confirmation. Preview and activation use the same approved-source timeline and natural calendar periods. The normal generation command and IQC Reset can replace just the IQC record on canonical immutable storage. Legacy envelopes retain revision-checked full writes. A returning IQC tab can settle an explicitly Reset-retired operation after the server matches its account, operation and scoped ledger evidence and the tab reads the current generation. An absent receipt stays unresolved.

## FQC abnormal retest drafts

Selecting abnormal handling on a calendar retest leaves the current measured-sample list empty across repaint and Save. The original failed sample and its report remain available through case history.

## FQC Reset record storage

Canonical records-v1 FQC Reset reads the FQC control and its authorization dependencies, then replaces its single manifest reference with the existing global revision and database proof. Missing referenced FQC content blocks the write. Unrelated record bodies retain their references without being fetched; this operation does not validate their contents. Supported legacy containers retain full decoding. IQC storage and the optional read probe are unchanged.

## 2026-11-23 — Operator diagnostic for the FQC Reset state read

[Temporary Admin access, read limits and fixed diagnostic results](../docs/acceptance/fqc-reset-read-probe.md).

## 2026-11-23 — Reset diagnostic-only candidate

Allowlisted server exception stage/category logging; no public response, authority, receipt or persistence changes. Local 233-test and TypeScript verification; root cause still unknown, no hosted retry or deployment. [Evidence and limits](../docs/acceptance/routine-reset-diagnostics-20261123.md).

## 2026-11-23 — Local Admin Reset and start-date access

Separate FQC/IQC Reset and date controls stay visible to module viewers and disabled for non-Admins in both languages. Server checks current platform Admin plus module permissions; default-OFF Reset retains exact Site/DB protection without individual owner enrollment for explicit version-2 activation. Date locks and unrelated owner-only operations remain. [Tests, limits and review path](../docs/acceptance/routine-admin-reset-20261123.md). No live changes.

## 2026-11-23 — Rebuilt scoped owner Reset

Rebuilt default-off owner Reset and non-destructive native identity enrollment from surviving scoped Reset implementation. Separate FQC/IQC controls, durable pending settlement and replay fencing retained. New validation and source-only draft; no live activation or SQL changes. [Evidence](../docs/acceptance/routine-reset-local-20261123.md).

## 2026-11-20 — 版本確認的例行檢查待審數

先確認例行檢查啟用與模組權限，再讀取 FQC／IQC 待審數。PROCESS 審核的非預期請求錯誤仍保留，原操作、待審資料及審核歷史沿用既有流程。

## 2026-11-19 — 例行 FQC 與 IQC 整合

例行檢查新增 IQC 定期來源與各 ERP 批次紀錄，沿用正式登入、權限、原回執及資料版本保護。FQC 保留現有工作流並新增定期排程和中越文版面改善。見 [整合範圍與驗證](../docs/acceptance/routine-inspection-integration-20261119.md)。

## 2026-11-16 — AB範圍版本與FQC新增回歸候選

以已合併#123的main a1775a8建立獨立功能分支，修正AB本機草稿Vundefined與全模組快照誤認；補FQC新增預設AQL回歸，不重複速度優化。無schema／資料／ACL／合併或部署。[隔離根因與驗證界線](../docs/acceptance/quality-office-followup-20261116.md)。
C另同步處理中Save／Submit按鈕狀態，保留既有busy防重送與原回執／權限保護；取消及明確錯誤後恢復，UNKNOWN須先查證。B保存重載、送審、撤回與C第二輪送審／撤回已被測試者證實成功，本次不誤列失敗。
## 2026-11-16 — #121 與已合併 #124 的共同候選

保持原檢具／模具 runtime 及 main 帳號修正，六個文件／來源衝突逐段整合。來源 proof 新增真實 accountMain 目標，原 manifests／負控保留；未納入並行 IQC 優化。[整合證據](../docs/acceptance/tooling-equipment-speed-20261115/README.md#整合後續已合併-124)。未合併或部署。

## 2026-11-16 — #121 恢復與最新品質 main 整合

環境更換後，從已保存 a70ab7e2／tree 57c04f99 恢復同一速度工作，合入 main a1775a8a（#122／#123）。七個內容衝突逐段保留兩邊文件、來源 proof 與測試；shared workflow 自動合併已核對同時保留 inventory read-ahead 與 request-local inventory phase。原刪除／回饋／AB 修復均採 main，未重做或覆蓋。雙真實父版 inverse 保留所有原 manifests 與負控。之後另核查 IQC 與 bootstrap 的讀取成本，不把單次 Network／Worker 日誌直接歸因 DB/R2。[證據與限制](../docs/acceptance/tooling-equipment-speed-20261115/README.md)。不合併 PR、不部署、不改實站資料。

## 2026-11-15 — #121 第二輪效能與 #122 整合

保留已發布 cd17b877 的讀取排程及已合併 main 346c5eef 的 AQL 修復。Tooling checks 改為直接讀取原完整模型、原 IQC 與版本 fence，免除未使用的完整 workflow 回應和寫入按鈕權限計算；保留認證前置、選定資料及最終 session 撤銷檢查。實際 compact 客戶端與 checks 分開成對量測，舊非 compact 證據保留歷史界線。設備主要剩餘權限成本歸 #123，未抄入並行修復。[第二輪證據](../docs/acceptance/tooling-equipment-speed-20261115/README.md#第二輪實際客戶端與完整性檢查)。不合併 PR、不部署、不操作實站資料。

## 2026-11-15 — #121 整合已合併 #120 的 main

原速度 8f94d0f 與 main c6ac41a6 在同一 #121 分支逐段整合。四個文件／來源測試衝突保留雙方內容，原 manifests 不改，以獨立雙父版本 exact inverse 核對完整前身；產品檔分別 byte-exact 保留。共同候選需重跑適用回歸與以 c6ac41a6 為基準的速度量測。[共同證據與 CI 界線](../docs/acceptance/tooling-equipment-speed-20261115/README.md#整合已合併-120-的共同候選)。不納入其他功能工作、不合併 PR、不部署或操作實站資料。

## 2026-11-15 — Inventory R2 read scheduling candidate

Measured sequential aggregate waits in Tooling/equipment reads and lifecycle writes; opt into existing bounded scheduling while preserving complete records, ordered validation, receipts/CAS and original destructive paths. Three-pair synthetic before/after evidence and limits: [record](../docs/acceptance/tooling-equipment-speed-20261115/README.md). Independent speed draft only; no deployment/live-data action.

## 2026-11-15 — 角色與人員保存／原回執候選

帳號專用 verified records overlay 移除不相關業務讀取；非密碼操作保留獨立 requestId/audit 回執直到 fresh readback，UNKNOWN 只查原操作、不重送，POST 可明確停止等候。status.view 導出明細/照片/影片舊只讀別名；管理員安全邊界、effective inheritance、角色例外、fresh auth/CAS 保留。沒有 live 帳號/資料/schema/政策採用/合併或部署。[根因、量測、完整權限對照與驗證界線](../docs/acceptance/account-role-save-20261115/README.md)。

## 2026-11-15 — 檢具／模具與品質頁實測修復候選

獨立 main e040a7e 候選：移轉回應與查詢解耦、AQL 預設欄位、本地／已存／未知狀態及伺服器編碼提示；AB 關聯精簡投影與有界序列化；檢具／模具逐請求權限評估；唯讀歷史過期與寫入結果分開呈現。無資料遷移、實站寫入、權限變更或部署。[證據與限制](../docs/acceptance/quality-root-causes-20261115.md)。

## 2026-11-15 — 製程 IPQC 頻率顯示修正候選

獨立 main c6ac41a6 分支修正 C 的 AQL 重複前綴，AB／其他頻率內容保留，中越文與唯讀 DOM 補測。[根因、測試及 CI 界線](../docs/acceptance/process-ipqc-frequency-20261115.md)。不改資料、權限或檢具／模具功能與速度工作，不合併或部署。

## 2026-11-15 — 製程 IPQC 明確採用及切換後送審驗證

獨立 main e040a7e 修復候選：A/B/C 舊關聯明確採用核准新版，保留詳細區與唯一占用／權限／CAS；修復 filter 舊 history watcher 誤觸 CANVAS_REVIEW_CHANGED 及切換後未重新檢查的 disabled Submit。[根因、隔離證據、並行工作交接與未驗範圍](../docs/acceptance/process-ipqc-adopt-review-20261115.md)。無資料／schema／部署變更。

## 2026-11-14 — IPQC request-local authorization and required-read scheduling

Independent speed candidate reduces repeated C session verification and overlaps bounded required aggregate reads for A/B and C without changing operation, draft, permission or persistence semantics. [Actual-handler baseline parity, measurements and validation limits](../docs/acceptance/ipqc-operation-speed-20261114.md). Draft PR only; no merge, deployment or live business data change.

## 2026-11-14 — Windows IPQC retention 載具接線

第31步舊 stale regex 在候選0筆匹配，改為執行現行完整警示函式；保留歷史 first-match／collision／checkbox guard 與零請求，補來源接線／語意負例和 LF/CRLF。同一原命令提早在 Linux／Windows 執行，原全套 gates 不變，產品程式及資料未改。[根因與界線](../docs/acceptance/process-ipqc-assignment-consistency-20261114.md#windows-integrated-entry-載具相容修正)。

## 2026-11-14 — 製程 IPQC 舊關聯與現行選取一致性

修正 A/B/C 同 ID 舊來源顯示綠色已選取、及明確重選後警示未更新的歧義；保留真失效、歷史及重複占用防護。獨立 main8bfc036 分支，只有隔離 fixture。[根因與驗證](../docs/acceptance/process-ipqc-assignment-consistency-20261114.md)。未合併、部署或操作真站資料。

## 2026-11-14 — Process IPQC link-rule candidate

A/B choices/validation/completeness/source comparisons no longer use operation products or product routes. C editor now selects and saves item references, with product/error grouping and explicit stale-reference handling. Backend checks cross-workspace C occupancy and saved-release transfer under existing CAS. [Generated lifecycle evidence and limits](../docs/acceptance/process-ipqc-link-rules-20261114.md). No live-data rewrite, migration, merge or deployment.

## 2026-11-14 — #115 整合 main #116

主資料明確等待與製程審核 180 秒／原收據修復共同保留，四份原 manifest 不變、加入第三真前身 inverse。共同候選須獨立重跑；不是沿用舊綠燈。未操作真資料、設定、既有 UNKNOWN、合併或部署。詳見 lines-flow 驗收續篇。

## 2026-11-14 — Process review outcome candidate

Add version-confirmation original-receipt recovery and review dialog ownership/revision/single-flight guards. Bounded long-response tolerance for process lifecycle actions; preserve UNKNOWN and no replay. No live account/data/schema change, merge or deployment. [Evidence and limitations](../docs/acceptance/process-review-recovery-20261114.md).

## 2026-11-14 — 移除兩頁前端固定 45 秒中斷

LINES／PROCESS canonical 讀寫與 PROCESS 引用查詢改為明確等待、單次提示及安全停止；保留原 UNKNOWN／回執、CAS、權限與晚到 fence。補充跨離頁原 marker accounting 及錯誤回執負例、兩套原生 Stop 案例。未採用 page-v1 與舊 linkedProcess 分頁再送限制仍保留；不遷移、不操作真資料。詳見既有 lines-flow 驗收紀錄。

## 2026-11-14 — #115 整合已合併的密碼與 IPQC 修復

原 #115 分支合入 main 4aa0f24，保留兩頁獨立草稿／審核及 #113／#114 的 password、IPQC 進度與原回執修復。三份原 source manifest 不變，新增雙前身精確 inverse，統一共同 runtime cache；共同候選結果及實站未驗範圍見[驗收](../docs/acceptance/lines-flow-integration-20261113/README.md#2026-11-14--與已合併-113114-的共同候選)。沒有資料／設定／備份變更或合併部署。

## 2026-11-13 — 線別／工段與流程資料獨立候選

獨立 main f0f425d 分支整合兩個主資料頁；線別不代核准流程、PROCESS 明確補齊缺漏工段、保存整組衝突／照片／晚到意圖、安全重載與有界回應、唯讀歷史和真正核准來源。選擇性回收真 #102 PROCESS helper，保留新 main 權限／history guards；不帶入 AB/C 或例行 FQC；已保留新 main 合併的 #111。資料採用／真人／原生限制見[驗收](../docs/acceptance/lines-flow-integration-20261113/README.md)，保持 Draft，不合併部署。
## 2026-11-13 — Password-only persistence and slow response candidate

Isolate records-v1 credential/audit writes from unrelated business hydration; avoid artificial password POST aborts while retaining UNKNOWN/no-replay, authorization, old-password and CAS fences. [Isolated evidence and limits](../docs/acceptance/password-outcome-20261113.md). Draft only; no deployment/account/data migration.

## 2026-11-13 — AB/C主資料雲端草稿候選

修正明確Save的慢處理進度、結果重讀、類別篩選／中越文切換，以及page-v1 Save後bootstrap503；原核准來源proof驗證與私有草稿分界保留。只增加固定來源的read-only舊資料歸屬盤點，未切換真資料或部署。[來源、21項與驗證界線](../docs/acceptance/abc-master-integration-20261113/README.md)。

## 2026-11-13 — Equipment and Submit integration

Merged #110 main into existing #111 with a combined shared-client cache tag and both exact source projection chains. No backend/schema or policy change; [risk and validation](../docs/acceptance/process-submit-outcome-20261113.md).

## 2026-11-13 — Process Submit refusal feedback

Confirmed NO_SUBSTANTIVE_CHANGE now retains actionable draft feedback without a false UNKNOWN badge; genuine unknown writes keep their original receipt inquiry. Bilingual UI/transport/actual-route isolation and exact source evidence: [record](../docs/acceptance/process-submit-outcome-20261113.md). No backend/schema or publication change.

## 2026-11-13 — Tooling/equipment cloud integration draft

Integrated selected old-branch conflict, photo staging, page retention and
approved-history UI into main2434507. Added bounded photo/IQC reads with original
hash-only uncertain-upload verification. Preserved FQC/IQC transfer Save and
IPQC manual boundary. [Sources, tests and native-browser blocker](../docs/acceptance/equipment-integration-20261113/README.md).

## 2026-11-12 — #109 quality + merged main continuation

New isolated follow-up retains #105/#106/#107 and merged #108 main without overwriting earlier candidates. [Current scope and verification limits](../docs/acceptance/quality-main-joint-20261112/README.md). Older checkpoint statuses below remain historical. No deployment or production mutation.

## 2026-11-12 — FQC／IQC＋IPQC C 共同測試候選

合併 #105 d14808c 與 #106 21a1765 的六個衝突，保留共同歷史、C 產品保留、例行頁載入及嚴格來源證明；新增三模組同 DB 隔離回歸。[範圍與待驗](../docs/acceptance/quality-c-joint-20261112/README.md)。未合併 main、部署或修改正式資料。

## 2026-11-12 — Draft #105 未完成項續修

Snapshot 目錄在 POSIX 正規化前拒絕 UNC／裝置根，保留原負例與 symlink 拒絕。補 FQC／IQC 實際 route 的隔離故障／零重送、延遲與合成缺漏診斷，以及例行舊核准歷史／收據保留的離線準備及雙格式 route 演練。未修改品質權限／CAS／pending、未執行正式遷移或部署；[證據與欠缺台帳](../docs/acceptance/fqc-iqc-integration-20261112/README.md#本輪未完成項續修跨平台路徑與隔離演練)。

## 2026-11-12 — FQC／IQC 全域 Save、整頁例行與唯讀歷史整合候選

以 main、已驗 52 份 patch 與選定舊分支成果交付單一 Draft #105。補齊 FQC／IQC 一次全域衝突選擇、最小復活、RAM 照片及原收據恢復；同頁唯讀核准歷史、例行整頁單草稿、兩個 quality 目標原子設備替換及編碼後 session fence。後半段真實 handler 修正 IQC identified Begin 的 FQC-only 誤拒；精確 fixture／來源複審維持所有 guard。實作索引見[QUALITY](modules/QUALITY.md)，需求對照、證據與未驗項見[單一追蹤](../docs/acceptance/fqc-iqc-integration-20261112/README.md)。未合併／部署／動正式資料。

# 2026-11-12 — IPQC C Save comparison and readonly history candidate

Selective Cloud integration adds whole-group choices retaining nonconflicts, fresh re-comparison after async peer changes, original-ID structural guards, duplicate-photo groups and silent unsent departure. Same-page immutable approved history and distinct platform review permissions are included. Main #91/#93/#96/#100 foundations remain. [Evidence and limits](../docs/acceptance/ipqc-c-cloud-integration-20261112/README.md). No schema/data/merge/deployment.
## 2026-11-12 — Equipment-to-A/B transfer compatibility

The A/B transfer client now pins its expected actor to the original equipment dialog owner, preserving current authorization, intent and CAS fences. Compiled transfer 7/7 and ownership/save 27/27 pass; see the [A/B evidence ledger](../docs/acceptance/ipqc-ab-integration-20261112/README.md). Draft only; no deployment or real-data changes.

## 2026-11-12 — A/B Cloud integration follow-up

Received and verified all 41 source patches, reused main/old-branch changes selectively, and fixed photo-PUT revision races, actor-scoped original upload outcome queries and receipt-only departure. Whole-set mine preserves multiple original item IDs under existing authorization/CAS guards. Synthetic performance and validation limits: [A/B integration](../docs/acceptance/ipqc-ab-integration-20261112/README.md). No schema migration, merge, deployment or real-data writes.

## 2026-11-12 — Isolated IPQC A/B integration candidate

A/B grouped Save conflicts, original-ID retention, approved readonly history, explicit-check performance and completeness parity are integrated on main #100. Latest policy retains unsent RAM/Files/forms across A/B line/group/stage filters; only departure to another module discards unsent input. No merge/deployment/live acceptance. [Sources, seven-scope coverage and test limits](../docs/acceptance/ipqc-ab-integration-20261112/README.md).

# 2026-11-12 — Joint account choices and PROCESS original-page history

The same #108 follow-up adds group comparison with fresh authority/revision checks and a readonly PROCESS approved-source view with fresh return to draft. [Full requirement matrix and acceptance limits](../docs/acceptance/accounts-process-joint-20261112/requirements.md). Keep old backups; stop new backup/recovery rehearsals; no deletion, live switch, merge or deployment. Earlier verification notes are historical.

# 2026-11-12 — Independent account/process joint verification

Latest isolated #103 fb62c259 + #104 15a5acb4 composition and exact limits: [joint verification](../docs/acceptance/accounts-process-joint-20261112/README.md). Source heads remain unchanged Draft; no live activation, schema/data/account change, merge or deployment. Older checkpoint statuses below remain historical.

## 2026-11-12 — Reviewed 57-module shell bundle contract

Replace the stale compiled-root total with a test-only independent ordered inventory: pinned main50, seven #103 additions and the already-reviewed VersionDraftUI move before page/history modules. Verify each module, exact source bytes, hash/cache URL and final completion receipt; preserve native status/MIME/served-byte and root security checks. Missing, duplicate, reordered, wrong-byte/receipt and failed-module negatives remain mandatory. Keep all product and Windows workflow bytes unchanged; add early source coverage and the original root/retired-entrypoint scenarios to the independent CI job. Native/latest Windows acceptance remains separate.

## 2026-11-12 — Current Canvas pending-readiness contract

Reproduce the retired pending selector on #103 in four actual-controller Chinese/Vietnamese inline/record fixtures. Align the test probe with the uniquely visible current Canvas selector, preserving linked pending case, Save, generation, locks, no draft writes and one usable Withdraw; reject approved history and missing/duplicate/hidden/disabled controls. Outside this helper the full native process runner is byte-identical, retaining five cycles, 90 action samples, one-POST and authoritative verification. Run these source guards early and add the existing #104 independent compiled Begin/process/FQC scenarios without changing the Windows chain. No product, authority, schema or data change; native acceptance still requires the new HEAD CI.

## 2026-11-12 — Composed inverse negative-fixture boundary

The source-EOL negative fixture could replace an obsolete raw departure span without changing any bytes after the exact source projection evolved. Mutate each uniquely present span at the actual projected inverse input instead, after unchanged HEAD admission. Changed/missing/duplicate cases now prove an effective mutation and must fail the original exact-anchor check for both LF and CRLF. Keep production code, projection helpers, inverse JSON and all historical/control hashes unchanged. Native step 36 and later validation remain separate.

## 2026-11-12 — Silent Canvas navigation correction

Reproduce CANVAS_REVIEW_CHANGED on #103 stage departure using actual controllers and isolated ports. Redraw a surviving authorized source only after releasing its checked abandonment lease, preserving original target/epoch and UNKNOWN protections. Retain genuine public preimages through exact source inverses and wire the 36 new handoff regressions into existing process-platform CI. Local targeted tests, source proofs, normal lint/TypeScript and guarded build pass; later source/synthetic steps 37, 48 and 51 pass, while 45/50 have source-only coverage. Compiled browser/Worker and Windows acceptance remain unrun locally. No UNKNOWN32 replay, merge, deployment or true-data mutation.

## 2026-11-11 — Authoring Begin recovery fences

Reproduce eight failures against the #103 product using the real transport/history mount, then align authoring's initial guard and idle-owner marker discovery with the independently reviewed #104 candidate. Keep all other account/Routine and readback-comparison changes. Native failure reporting emits only bounded allowlisted state; an exact LF/CRLF inverse retains the original assertions, one-POST/receipt identity and 30-second deadline. Shared source evidence still reverses to both unchanged public predecessors. No account, database, schema, flag, merge or deployment change; native/latest-head acceptance remains separate.

## 2026-11-11 — Consolidated permission CI fixture compatibility

Bind the real account-review preview explicitly in bootstrap/readiness fixtures and retain missing, duplicate, altered and unknown-import rejection. Lifecycle route fixtures share the exact two-policy URL resolver, keeping query module identity, one Error realm and source boundary checks. FQC bootstrap checks distinguish effective feedback visibility from unchanged stored ACLs and denied feedback operations. Snapshot directory validation rejects network roots before host normalization. This is local isolated verification; Windows/native CI and hosted acceptance remain separate. No schema, account, DB/R2, flag, merge or deployment change.

## 2026-11-10 — Joint local permissions/process verification

在獨立分支組合已公開 #103 5f9d34b 與 #104 dd9be45 的產品／測試，保留線別 Edit→Save、Save-only、Routine owner、回報來源與中央最終核准證明，以及 Canvas 私有拒絕能力、原收據、一次 Save 與歷史保護。九個共享來源檔有雙公開前身精確逆向證據；共同 runtime/source、TypeScript/lint/preflight/safe build 通過。未公開較大候選、未合併 PR、未改真資料或旗標。唯一目前紀錄：[共同隔離候選](ACCOUNT_PROCESS_JOINT_LOCAL.md)。

## 2026-11-10 — Local independent-page permission composition

Draft #103 publishes the exact four-file legacy-rights correction at 22567b26. A larger, separately local candidate composes AB/C/LINES owners, Routine FQC whole-page/photo/history, explicit primary final-approval proof, effective dialog previews, platform fixed-case review and dependency-ordered assets. The line Save resolver changes effective rights before adoption but preserves raw ACL and legacy/cross-module denials. New page UNKNOWN recovery is original-receipt GET-only; empty-batch Save is independent while editing still requires Edit. No real data flag, schema, account or deployment change. Final current-source/build/native validation remains separate. [Sources, checks and limits](ACCOUNT_PERMISSION_INTEGRATION_LOCAL.md).

# 2026-11-10 — Legacy Save rights matrix

Test IQC/equipment Edit-derived legacy Save with actual mutation/readback, while retaining view-only/Save-only/create/delete/Submit denials and zero DB/R2 changes. Authorized legacy Submit still rejects missing V3 saved-version proof. Product authorization is unchanged. [Evidence](../docs/acceptance/account-permissions-20261110.md#81791d18-legacy-權限矩陣續修).

# 2026-11-10 — Account reset and fresh CAS authority

Fix the actual individual reset handler's obsolete baseline reference, then recompute inherited effective permissions without persisting derived grants. Preserve native error assertions. Process Save paired tests now distinguish raw Save from remaining Edit-derived authorization at CAS retry; FQC old policy is explicitly pinned to genuine source so old403/new200 remains meaningful. [Evidence and limits](../docs/acceptance/account-permissions-20261110.md#a9b33d83-local-safety-根因與續修).

# 2026-11-10 — Retained reporting source proof for approved lines

Compose the exact approved-line view increment back to genuine main before the unchanged historical reporting pin. Reject complete rollback, altered authority, moved spans and corrupted evidence; align both actual asset tags and include these existing safety gates in Account permissions. Feedback fetches source history for actual preimage validation. Product code and authorization remain at the preceding reviewed tree. [Evidence](../docs/acceptance/account-permissions-20261110.md#72dfacf5-來源契約續修不變更產品授權).

# 2026-11-10 — Lines-only approved view and master Save readback

Render the existing verified approved line/stage catalog for lines.view-only users without opening AB/C workflows or writes. Compare AB/C Save readback JSON content independent of object-key order; retain real mismatches, fresh authorization and UNKNOWN no-resend. Add exact source layers and read-only native failure receipts; original C timeout cause still awaits CI. Final-approval provenance and page-boundary dependencies are explicitly audited. [Evidence](../docs/acceptance/account-permissions-20261110.md#線別獨立查看與-abc-保存讀回續作).

# 2026-11-10 — Editor and Routine Edit includes Save

Extend the requested Edit→Save rule to existing process:platform and routine per-document transactions. Preserve explicit Save-only grants, raw ACLs, scope/pending/CAS/receipts and separate review/create/delete rights. Actual HTTP tests cover inline and records storage, zero-write replay and fresh revocation. Whole-page cutovers and final-approval separation remain separate work. [Scope](../docs/acceptance/account-permissions-20261110.md#editorroutine-save-獨立續作).

# 2026-11-10 — Feedback-only authorized shell admission

Fix the staff feedback native-entry timeout by admitting only the current verified feedback delivery to the data shell. Generic data API/view rights remain absent; source/images/archives/private notes/writes are unchanged. Native latest-head verification remains separate. [Evidence](../docs/acceptance/account-permissions-20261110.md#6f2bf38-原生員工回報入口修正).

# 2026-11-10 — Permission CI baseline composition

Preserve source/image export denials while separating those two fixture conditions. Restore the original 172-row AB matrix digest from configured Save rather than derived Save. Retain PR44 source hashes through an exact two-file account inverse and reject drift. Full affected source CI commands pass locally; native/latest-head outcomes remain separate. [Root causes and boundaries](../docs/acceptance/account-permissions-20261110.md#8c06cb8-ci-相容修正產品授權不放寬).

# 2026-11-10 — Account permissions and feedback source checks

Align effective Edit→Save across ten existing atomic workflows, preserve raw overrides, and admit active accounts to feedback without a generic data grant. Original images and both archive profiles require all current source/envelope permissions, fresh revocation and byte integrity. Role help is bilingual. Page-v1/final approval and lines/editor/routine boundary gaps remain explicit. [Scope and evidence](../docs/acceptance/account-permissions-20261110.md#2026-11-10-擴充需求核對與本批結果). No schema, real-account, merge or deployment change.

# 2026-11-10 — Account feedback and credential diagnostics

Account-priority extraction adds authorized credential-state diagnostics, uniform anonymous login errors, typed password validation and prewrite/readback feedback with persistent bilingual results. Existing CAS/session/unknown guards remain. [Scope, branch preservation and verification limits](../docs/acceptance/account-permissions-20261110.md).

<!-- Retained #104 source checkpoint; historical, not current joint acceptance. -->
## 2026-11-11 — Preserve current authoring Begin reads when history mounts

Independent native diagnostics identify process-authoring native reopen, not IQC. Actual client/history-constructor response gating reproduces ACCESS_READ_SUPERSEDED: late access-guard activation changes the epoch of an in-flight receipt. Enable the same guard from construction for durable authoring clients only, keeping every identity/revision/denial/receipt/marker fence. Add actual history-mount success plus six negative variants, preserve one original POST and unknown evidence, and advance the exact client cache/source proof. Native30s assertions remain untouched; final compiled/Windows acceptance is pending. No data-model or live-data change.

## 2026-11-11 — Make the pinned Begin inverse reproducible without history

Public735e014 Feedback depth-one checkout exposes a new test-only historical-object dependency. Keep the exact original native-source SHA256 and complete reverse byte assertion using embedded deterministic original bytes; remove the old-tree Git read. Verify Git-unavailable execution and LF/CRLF-only checkout equivalence, with effective deadline/receipt/POST/commit-state/suffix/invalid-CR negatives. Begin90 and the exact full Feedback synthetic command315 pass locally. The same315 command passes in an actual local depth-one checkout with the historical tree absent. Prepare an additional independent compiled Begin CI job in the existing integration workflow, retaining the original Windows scenario and all assertions/deadlines; the new native job is not run locally. No browser runner, timeout, native assertion, product or data-model change; the original public CI completed without cancellation: Local safety passed1–30 then failed31 on the reproduced CRLF inverse, so36 was skipped and remains unresolved.

## 2026-11-11 — Pre-run later regressions and current AB departure contracts

Before publication, execute all inspected socket-free follow-on CI checks and broader shared-draft authority/submission/recovery suites. Fix two stale AB test extractions that referenced removed shared-departure aggregation: execute the actual current RAM-only navigation object and retain tab attribution, saved global cutoff, identity retirement, local/modal/UNKNOWN and no-request checks. Register attribution/prepared regressions alongside the existing Begin CI tests. All17 local command groups pass after this test-only repair; one socket-bound FQC oracle and compiled/native/Windows checks remain unrun locally. Step36 root cause is unresolved; bounded diagnostics remain necessary. No product, data-model or acceptance/deployment claim is added.

## 2026-11-11 — Preserve unresolved compiled Begin evidence

5707352 still fails compiled Begin recovery after original receipt200 as well as the independently reproduced equipment regression. The nine-file equipment repair does not establish a step36 fix. Actual-handler/shared-client memory probes pass for four modules, and the full IQC closure probe passes, so the last IQC write in CI is not proof of the failing module or cause. Add failure-only allowlisted stage/account/marker-count/navigation/error-code output, with privacy negatives. Native assertions,30s deadline, original receipt and no-extra-POST checks remain unchanged. No new runtime fix or native PASS is claimed.

## 2026-11-11 — Limit idle Begin ownership guard to authoring

The shared guard introduced at5707352 was too broad: the unchanged equipment delivery test correctly found that explicit stale-delivery permission renewal could overlook an unresolved Begin marker. Restrict the idle-runtime guard to the exact process-authoring route; preserve all other modules' existing marker discovery and the original equipment rejection assertions. Add five non-authoring explicit-observation regressions alongside the authoring succession negatives. No marker cleanup, new retry, timeout extension, permission broadening or data-model change. Active CI is not cancelled or rerun.

## 2026-11-11 — Preserve Begin receipt ownership across idle runtimes

Fix a reproduced authoring defect where a stale idle transport lazily adopted a newer Begin marker, then reported permanent UNKNOWN after the rightful successor completed exact receipt recovery. Only record-free, error-free invalidated runtimes stop acquiring newer markers; captured original/invalid evidence and other operation barriers remain. Add six module succession cases plus stale owned-record and identity/epoch/pagehide negatives; retain one POST and exact operation/readback requirements. Version the shared-client asset and preserve exact historical source composition. No polling, deadline, schema, real policy/account/data or deployment change.

## 2026-11-11 — Bootstrap inactive-policy DTO regression contract

The pinned historical bootstrap expectation inserts exactly draftReviewPolicyActive:false after cells; the observed actor DTO is retained whole. Explicit inactive metadata and absent reviewPolicy are required, with 81 negative controls per owner/reader covering rights, privacy, metadata shape/order/duplication and unchanged historical fields. Separate actual-handler checks cover active policy provenance/revocation and zero-write private delivery in records, inline, chunks and whole-R2 synthetic storage. Existing read counts, final identity/revision/session checks and legacy loader remain unchanged. Test-only local follow-up; no runtime or data-model changes, marker activation, merge or deployment.

## 2026-11-10 — Access-template policy-state regression contract

The historical role-reuse differential now requires the complete legacy result plus explicit inactive policy metadata. Active page-v1 projection is tested separately for same-call reuse, explicit primary-admin audit provenance, revocation, invalid layout, fresh returned values and zero input mutation. Exact Canvas inverses precede the unchanged PR44/AB/FQC source guards and their negative controls. No runtime grants, policy activation, source pins or production behavior change.

## 2026-11-10 — Compiled transfer fixture acquisition cleanup

Test setup closes every acquired context/browser/Worker if navigation or earlier setup fails, and retains the original error when cleanup also fails. Repeated close calls share one result. Native scenario assertions and deadlines are unchanged; memory-only fault injection checks the actual setup body without starting a browser.

## 2026-11-10 — IPQC source adoption follows single Canvas Save

Comparison and adoption notices now explain that only the current operation form changes; completing the operation stays local until one explicit Save. The notices no longer instruct users to press the removed synchronization control. Source/history/permission/occupancy checks and reference-only persistence are unchanged. The actual source-adoption regression follows that single atomic Save path in both languages.

## 2026-11-10 — Save and Submit revision messaging contracts

Align three independent shared-client fixtures with the existing revision-conflict message used by both Save and Submit. Extend raw409/Save-fence assertions without changing production behavior, error identities, quota, UNKNOWN receipts or actor guards. Keep exact full-panel/source differential checks with separately asserted bilingual Save-time conflict notices. Actual race stack139, three client modes and panel17 pass; record one indirectly native fixture blocked by the existing environment, not retried. [CI failure and validation boundaries](../docs/acceptance/process-platform-integration-20261110.md).

## 2026-11-10 — Retain complete post-Flow safety contracts

Verify all synthetic checks beyond the earlier Flow failure. Preserve final own-approval denial/zero writes while testing own Return as correction (179 paired groups), compose the exact approved-history route back to the original read-scope pins (37 pairs/74 GETs), execute the complete master initializer with no scheduler/background reads, and retain UNKNOWN quota/late-tamper/rollback guards alongside RAM-only silent departure. Fit still checks geometry, layout and journal consistency while requiring removed undo/redo actions to stay inert. The separate legacy poll-wiring suite now explicitly requires the removed master scheduler/callers absent while running all other callback and IQC owner negatives. No production changes, polling restoration or UNKNOWN32 replay.

## 2026-11-10 — Process platform lifecycle and CI continuation

Retain the production single-Save behavior and align two Local safety fixtures without dropping historical DOM equivalence, guarded command preparation or CAS/receipt negatives. Add real memory-backed category/new-stage-to-canvas and page-role lifecycle tests (16 and 14 checks), including C/GIA CONG five-stage defaults, hidden canvas retention and fresh approval revocation. Record the five-file #103 semantic merge boundary and exact remaining UNKNOWN32, full-page and real cutover dependencies in the [matrix](../docs/acceptance/process-platform-integration-20261110.md). No product code, data or trusted markers changed.

## 2026-11-10 — Process platform integration Draft #104

Integrated scoped Canvas Save, grouped fresh conflicts, silent unsent departure, scaffold-aware dirty state, projected counts and same-page approved Canvas history. Added independent AB/C catalog and LINES writer/UI dependencies, immutable approved-source validation and separate review-policy projection behind trusted stored markers. Kept main no-poll behavior and prior branch sources; no #103 password/Feedback policy changes, real migration or publication. [Twenty-item implementation/acceptance matrix](../docs/acceptance/process-platform-integration-20261110.md) records the remaining UNKNOWN32, cross-module, native, staging and performance blockers.

## 2026-11-09 — Retire periodic web checks

Source candidate stops shared draft/master polling and direct process/reference/effective-version/history permission timers. Entry and explicit operations retain fresh permissions/CAS/original receipt checks. [Scope and validation boundary](../docs/acceptance/global-background-checks-20261109.md).

## 2026-11-09 — New-stage approved catalog inheritance candidate

New stage review snapshots include approved preset names/media and global custom flow types with new stage-specific IDs and no copied machine assignments. Missing custom type gets an explicit custom choice; divergent catalog keys refuse before submission. Existing stages, fixed source approval, permissions, locks, receipts and CAS remain. Independent review found ID collision/reference masking and lone-surrogate URI failures. Shared ID reservation and total UTF-16 encoding fix generation; approval validates fixed new IDs without rewriting cases or historical identities. No migration or deployed data change. See [scope and acceptance boundaries](../docs/acceptance/process-platform-tracking-20261109.md).

## 2026-11-09 — Routine FQC explicit generation

Remove the 15-second reader/generator. Normal entry and the bilingual Update button use fresh permissions and the existing server generation/CAS path, retaining unsent input and original UNKNOWN receipts. History/review remain read-only; stale responses cannot update another view. [Scope and verification](../docs/acceptance/routine-fqc-explicit-generation-20261109.md).

## 2026-11-08 — Equipment explicit recheck and ACK comparison candidate

Equipment Save confirms complete saved/working JSON content without object-key-order dependence. Keys, primitive types/values, array positions, receipt/generation/revision and owner fences remain required. Explicit same-owner/epoch/generation delivery recheck reads fresh permissions through the existing client, then uses a private one-use confirmation after all caller checks to renew only runtime delivery. Original client, journal, guards and UNKNOWN receipt destinations remain; no automatic POST or permission bypass. Both equipment and shared-client cache tags advance together. The historical source pins are retained through an exact test-only composition back to PR 97. [Scope and verification limits](../docs/acceptance/equipment-no-poll-20261108/README.md). No schema, live data, deployment or conflict-resolution feature.

## 2026-11-07 — Reject inactive master document selectors

The master workflow rejects explicit inactive catalog/line split selectors before they can fall through to the combined legacy workflow. Ordinary requests retain their dispatch; no independent workflow, data adoption or permission change is activated. [Scope and validation command](../docs/acceptance/independent-master-selector-20261107.md).

## 2026-11-06 — PR93 display CI contract and outbox probe candidate

Main #92 integration retains role presentation and both asset-pin changes. A new compiled test exposed per-observation offline status before the whole outbox drained; a bounded readonly exact-ID fence and deterministic real-storage negative control preserve all original assertions without changing product behavior.

Historical bounded-image assertions now compose with an exact display-only inverse while current image/render behavior stays directly tested. The dual-tab telemetry test uses a non-creating, transaction-complete IndexedDB reader and actual product readiness, with negative controls. Exact0d5 image failure was reproduced; CI's Feedback GC message was not, although its old probe's empty-schema/unresolved-Promise race was controlled independently. [Evidence and remaining CI/review gates](../docs/acceptance/ipqc-c-display-ci-20261106/README.md). Test/workflow-only follow-up; no runtime, data or deployment changes. After main PR91 merged, the direct reporting test composes its exact C I/O inverse before the unchanged historical reporting pin; the actual combined tree is tested.

## 2026-11-06 — IPQC C local gauge preview

Local Complete now shows the selected gauge caption/photo immediately when its ID differs from the retained server snapshot. Matching historical snapshots remain authoritative; Save derives approved registry metadata as before. No wire, permission, guard, schema or live-data changes. [Root cause, isolated UI/API coverage and separate existing boundaries](../docs/acceptance/ipqc-c-local-gauge-display-20261106/README.md). Independent Draft candidate; no merge or deployment.

## 2026-11-06 — Role-template presentation

UI-only alignment, wrapping, responsive matrix and clear extra-operation disclosure; V41 follow-up uses actual workspace width and one dialog body scroll, with expanded full-page geometry evidence and retained Windows CI failure diagnosis; all stored permission values and authorization remain. [Candidate scope, tests and limitations](../docs/acceptance/role-template-layout-20261106/README.md). No live changes.

## 2026-11-06 — IQC numeric-rule advisory

Nonblank invalid batch numbers now receive an inline Chinese/Vietnamese advisory while local Apply, atomic Save and server Submit policies remain unchanged. Blank/custom/source/time and decimal policy are preserved; no schema or live-data changes. [Synthetic UI/API evidence and remaining gates](../docs/acceptance/iqc-number-hint-20261106/README.md). Independent Draft candidate; no merge or deployment.

# 2026-11-05 — Feedback integration with merged main

Integrate main `bad04632d354f290850632976bf6eb69b8e2d3c9` (#85/#87) into Draft #86. Main pre-dispatch proofs, transfer, A/B and PROCESS late-input/ACK readback safeguards are retained; only metadata observations are added. Exact byte projection and historical inverses remain strict. Cache references combine both changes. Access collection remains default-off, candidate schema is not adopted, cold-start reporting gaps remain, and no live data/migration/merge/deployment occurs. Exact-head evidence and remote CI must be evaluated separately.

## 2026-11-05 — 回報冷啟動漏報界線與 ZIP 一致性

未核驗啟用前不持久保存；新增記憶體待送與重載可能漏報的明確提示，不把重新連線視為已收齊。ZIP 生成核對版本及投影內容雜湊，原結果核驗變化遞增事件版本，同批重試保留不可變快照；不改原操作 guard。[現行需求](../docs/specs/current/WEB_FEEDBACK.md)。

## 2026-11-05 — 回報候選的 CI 載入契約同步

新增最小事件上報器後，殼層打包來源由 49 增為 50；更新單元及原生入口的過期固定數量斷言，補驗上報器恰好一次且先於共享 client；原生入口仍逐位元組比對實際送出的打包內容。原有兩組打包、逐檔原始內容／順序、語法、私有 seed 排除及內容快取檢查保留。另同步共享 client 的實際事件版快取標籤，納入上報器與回報入口的精確唯一版本及必要載入順序；其他未改模組的 Begin 版本保持不變。無產品、權限、資料或 CI 門檻變更。

## 2026-11-05 — 已核准保存與分頁 ZIP（本機候選，未發布）

未處理與可恢復的已解決事件／備註保留、不自動刪除。新增分頁獨立 ZIP 預覽、授權圖片選擇、容量分批與固定批次重試，生成與下載分開呈現；不改原操作結果、收據或防重送。標準 migration／實站啟用尚未執行。[現行需求及容量界線](../docs/specs/current/WEB_FEEDBACK.md)。

## 2026-11-05 — 最小事件集中後續候選（本機，未啟用）

使用者核准最小事件自動集中及沿現行頁面／操作權限分工。新增獨立來源 API、帳號隔離上報佇列及事件專屬管理；原收據與防重送不由中央頁修改。該階段尚待確認的保存及匯出已由上方後續候選取代；標準 migration／啟用仍未執行，無實站資料操作。[現行需求](../docs/specs/current/WEB_FEEDBACK.md)。

## 2026-11-05 — 網頁問題回報雙來源候選（未發布）

新增分開的小幫手／存取待確認頁，小幫手待處理與可恢復完成歷史、100 筆分頁。存取來源未接通時明示範圍與同步未知；新匯出顯示待確認選項。無新事件保存或共用草稿／權限變更。[現行需求](../docs/specs/current/WEB_FEEDBACK.md)。

## 2026-11-05 — PR87 A/B late permission input preservation

Fix a scope-permission completion clearing a newly typed error name. Capture before redraw only for the original current owner and guard the permission response by the same owner. Add deterministic response-gated input/stale-owner/denial regressions. Compiled photo acceptance waits for decode before its unchanged assertion; fix the PR87 diagnostic checkout/guard commit identity. No schema, migration or live-data changes. [Evidence and remaining acceptance](../docs/acceptance/draft-save-batch3-20261105/README.md#pr87-late-permission-input-and-photo-decode-follow-up).

## 2026-11-05 — Third-batch local source integration

Fixed equipment #81, IPQC A/B #82, PROCESS #83 and FQC transfer #84 merged by ancestry onto merged #85; no upload/main merge/deployment/live-data change. Shared exact-route, permission, ACK/readback, unknown and historical-source contracts are composed semantically. Final verification ledger and recoverable artifacts accompany the task handoff. [Scope, merge decisions and evidence boundary](../docs/acceptance/draft-save-batch3-20261105/README.md).

## 2026-11-05 — Draft workflow batch 2 integration

Combine tooling/BOM/AB-C local Save and scoped recovery, preserving BOM session/413 guards, tooling photo view+edit and PROCESS exclusion. Strengthen exact historical source and departure contracts; no schema/data migration. Windows integration follow-up aligns AB effective-catalog Save metadata with full workflow edit-or-save permissions, preserving independent Submit and revalidation after edit revocation. The AB/C bridge now reads fresh authority directly after a valid Save ACK, eliminating a redundant receipt GET while retaining original-receipt recovery and sent markers when readback fails. [Evidence and gates](../docs/acceptance/draft-save-batch2-20261105/README.md).

## 2026-11-05 — Tooling local edits and atomic Save candidate

Document-local tooling edits, guarded atomic Save with code allocation, edit-grants-save server scope and durable Begin/Save recovery. Preserve legacy markers and all review/history protections; photo PUT now requires tooling.edit. No schema/data/deployment change. [Evidence](../docs/acceptance/tooling-local-save-20261105/README.md).

## 2026-11-05 BOM 原子存取與無提示離頁候選

獨立依賴 PR77 的 BOM 增量：有序原子 Save、edit 可存取、既有匯入／guard 保護與未知 Begin／Save 原收據恢復。隔離 handler／編譯版 Chromium 驗證，實站、IME、實機與跨機未驗；未合併／部署。[證據](../docs/acceptance/bom-atomic-save-20261105/README.md)。

## 2026-11-05 PROCESS receipt-recovery data-loss follow-up

Independent review found that resolving a lost Save ACK cleared later local
batches. Share normal-ACK/receipt settlement using the original runtime batch
prefix; retain later/replacement input and its guards, while reload/departure
still abandons unsent input. Add actual-handler and compiled-browser coverage;
no permission/receipt/generation protection is disabled. [Evidence and limits](../docs/acceptance/process-local-save-20261105/README.md#receipt-recovery-follow-up-after-independent-review).

## 2026-11-05 PROCESS master atomic local Save candidate

Independent PROCESS templates/machines candidate on fixed #80, depends on #80→#77. Local completions and name input no longer POST working changes; explicit Save persists guarded batches and saved snapshot in one CAS. Preserve late input, original bounded recovery/identified Begin, independent permissions, references and linked stage approval. No routine-FQC changes, merge or deployment. [Scope, validation and existing baseline limitations](../docs/acceptance/process-local-save-20261105/README.md).

## 2026-11-05 — AB／C 主資料草稿統一候選

表單完成改為本機暫存，一次存取原子保存 AB 或 C 的有序 guarded 變更及共享快照。修改／保存與其他動作權限分開，保留引用、群組成員、世代、CAS、固定審核及舊資料格式；未存本機內容不送審。無提示離頁保留未知收據，晚到 ACK 不回退較新投影。[驗證與未發布界線](../docs/acceptance/abc-local-save-20261105/README.md)。

## 2026-11-05 — FQC 檢具移轉並存取候選

追加：Begin preflight 讀取失敗、尚未進入 POST 時，以原 runtime 的私有 attempt／identity 證據撤掉自己的未送 intent，避免永久查不存在收據；POST 例外與 404 仍保留 unknown。

審查後修正已選 target 的有效性重驗，以及 Begin ACK／來源 journal 交接失去原 ID 的窄邊界；只新增 FQC prepared identity 入口，保留原 Begin 與普通歷史引用保存。

依確認只讓 FQC 檢具移轉在原按鈕一起原子保存整份工作草稿；其餘模組不延伸。保留本機表單、未知證據、歷史與權限，不自動送審或保存檢具。 [實作與驗證界線](../docs/acceptance/equipment-transfer-draft-20261105/README.md)。

## 2026-11-05 — 跨品質檢具替換安全候選

跨品質檢具替換安全修正：保留未識別 Begin marker，核對目標世代／生效版本，略過已符合目標項目的重送。沒有擴張 Save 範圍或全域交易。 [範圍、待決與驗證](../docs/acceptance/equipment-transfer-draft-20261105/README.md)。

## 2026-11-05 — 檢具本機草稿候選

後續僅修測試：以真記憶體 SQLite batch／既有 migrations 補齊舊登入 fixture，仍驗證 503 fail closed 與 429 額度；同步檢具離頁／送審共用 fixture 至現行本機保存契約。原始 Draft PR #81 的 CI 與本機後續結果分列，不宣稱跨品質替換全部原子化。[調查與邊界](../docs/acceptance/equipment-local-atomic-save-20261105/FOLLOWUP.md)。

分類／群組、檢具、校正與照片先在頁面完成，明確一次原子 Save；修改可存取、送審分開，unknown 保留原收據及寫入鎖並可離頁。修正取消表單清掉其他本機批次與既有群組照片不能移除的問題。未發布，四品質模組替換的全部原子統一仍建置中。 [候選與驗證](../docs/acceptance/equipment-local-atomic-save-20261105/README.md)。

## 2026-11-05 — Local A/B draft editing and Save

A/B error/item/matrix changes now stay in page memory until one explicit module Save. First initialization uses the approved identified Begin + Save; subsequent Save is one POST/CAS. Added bounded original-receipt recovery, silent local departure, precise field/cell merge, server-side permission separation and synthetic browser/API checks. Uploaded as Draft #82; no migration, merge or deployment. [Evidence and limitations](../docs/acceptance/ipqc-ab-draft-save-20261105/README.md). Follow-up migrates the four legacy immediate-Apply caller suites, adds original-operation completion guards and fixes stale recovery display after reload/peer Save; no shared-core or data-model change.

## 2026-11-05 — A/B confirmed Save and read denial

Retain the checked local-Save ACK and bilingual saved-but-read-denied feedback when the subsequent read fails; never retry the write. Reject missing/malformed epoch/delivery interfaces before any request. Migrate remaining polling/permission fixtures and compose byte-pinned source inverses without changing historical hashes or backend permissions. [Evidence and limits](../docs/acceptance/ipqc-ab-draft-save-20261105/README.md).

## 2026-11-04 — Unknown Begin recovery candidate

Add an opt-in identified Begin protocol for the four integrated draft modules, with original-operation receipts, receipt-only recovery and preserved unsent input/baselines. Keep legacy clients, existing shared data and independent Submit rights. The first-Save follow-up refuses binding retained FQC/IQC edits to a successor generation after Begin, including repeated Save and unknown-result recovery. No merge, deployment or live-data conversion. [Verification and release gates](../docs/acceptance/draft-save-integration-20261104.md).

## 2026-11-04 — Draft integration review fixes

Reject IQC Submit with unsaved local input before confirmation and again before dispatch; preserve explicit Save and independent permission. Correct canvas acknowledgement of a legitimate reused saved ID while retaining original receipt/readback checks. Normalize server-assigned codes for earlier same-batch IPQC C rows and retain explicitly supplied optional creation reason; preserve exact peer dependency guards across both create/delete orders. [Evidence](../docs/acceptance/draft-save-integration-20261104.md).

## 2026-11-04 — Canvas follow-up integration

Compose process canvas atomic Save004b2ff into the isolated three-module candidate; coordinate stage/line/top-level checked abandonment and versioned assets without clearing unknown durable evidence. [Integration evidence](../docs/acceptance/draft-save-integration-20261104.md). No data conversion or deployment.

## 2026-11-04 — Isolated draft-save integration candidate

Compose FQC/IPQC C/IQC without changing main or data; preserve scoped departure/receipt behavior, align cache/preload versions, and repair legacy first-Save compatibility. Canvas is not yet included. [Integration evidence](../docs/acceptance/draft-save-integration-20261104.md).

## 2026-11-04 — FQC single-save candidate

Stage form/matrix edits locally, atomically merge and save once, retain independent submit permission, and opt FQC into silent checked abandonment without clearing unknown receipts. No schema/data migration or publication. [Candidate evidence](../docs/acceptance/fqc-single-save-20261104/README.md).

## 2026-11-04 IQC local editing candidate

Local Apply + atomic shared Save, preserved field conflicts/receipts, IQC-only silent abandonment. Not deployed. [Evidence](../docs/acceptance/iqc-local-atomic-save-20261104.md).

## 2026-11-04 — IPQC-C create-item reliability/performance candidate

Canonical create-item now reads fixed required records and preserves unrelated manifest pointers; commits the C allocation index atomically. Session revocation is checked after storage I/O. Its 45-second wait retains receipt-only unknown protection. Follow-up narrows the mandatory create terminal GET while retaining its authority/version fences; five-round 100/1000-item POST+GET timing includes the no-delay CPU limitation. No schema/data change or live-speed claim. [Verification](../docs/acceptance/ipqc-c-create-20261104.md).

## 2026-11-04 — Integrate IQC recovery and FQC read overlap

Bring merged #71/main `6247c00` into #72, retaining both workflow changes, the IQC 45-second bounded deadline and strict FQC read-ahead admission. Preserve both CI suites and earlier documentation. Refresh integrated-source verification and performance baselines in the [FQC acceptance report](../docs/acceptance/fqc-flow-performance-20261104/README.md); no deployment or data/schema change.

## 2026-11-04 — FQC flow latency candidate

Overlap selected aggregate R2 GETs in bounded windows of five for FQC reads and Apply/Save without reducing validation/read counts or terminal freshness. Add paired main359 handler/client and native Chromium click-to-usable benchmarks and ordered-failure/stream-cleanup/route-isolation regressions. Full CI and expanded local validation exposed mixed Begin and unsupported Save envelopes entering read-ahead; restore exact outer-envelope and command classification while preserving both original integration assertions. Independent review found and fixed malformed-next-pointer error precedence; historical benchmark baseline pins remain intact. [Evidence and remaining live/CI gates](../docs/acceptance/fqc-flow-performance-20261104/README.md). No deployment or data/schema/account change.

## 2026-11-04 — IQC unknown-result candidate

Add bounded wait, original failure diagnostics, visible receipt-only query and duplicate-creation prevention. Add isolated delayed ACK, 404, ownership/permission, media/equipment, replay/CAS and browser regressions. No deployment or live operation changes. [Evidence](../docs/acceptance/iqc-unknown-20261104/README.md).

## 2026-11-03 — Scoped non-FQC unknown departure candidate

Added a navigation-only lease for intact shared-transport unknown operations in master data, IPQC-AB, Tooling and routine equipment. Explicit abandonment clears only local inputs; original operation evidence, receipt-only recovery and mutation locks remain. Custom Begin recovery and other module-specific unknown flows are excluded. [Scope and evidence](../docs/acceptance/shared-unknown-departure-20261103.md).

Independent review reproduced old navigation coverage reviving after an observed
view denial followed by projection-cache reset. View denial now retires that
lease permanently; later grants require a new explicit abandonment. Operation
markers and mutation admission are unchanged; transport and compiled AB
regressions cover denial/reset/regrant. See the same acceptance note for evidence
and remaining dependency/CI/review gates.

## 2026-11-03 — Simple draft departure follow-up

Subsequently integrate IQC #70/main `f1a16f9`, retaining its source and both sets of documentation and cache contracts. Prior-head CI exposed a six-second unknown-fixture setup timeout during concurrent Chromium startup; sequence the three independent FQC browser files without changing their assertions, deadlines or internal races. New-head CI/review remain required; no test-site publication.

Integrate merged #65/#67 main `62631e2` into #66 without rewriting either parent: retain FQC unknown evidence, ordinary abandonment and approval deep links; advance combined asset cache tags with exact assertions. Integration-head CI/review remain separate gates; #68 waits for #66.

Independent #66 review reproduced stale source canvas content after abandonment followed by failed destination preparation. Refresh the checked local projection before handoff; add desktop/mobile browser coverage and cross-module late-state regression cases. No shared write or restoration is added.

Re-review also reproduced the selected-link variant. Explicit local discard now cancels owned canvas interactions before repaint, including without a form; reopening already read the correct value, and the defect concerned the stale card display only.

Added a scoped simple-abandonment navigation path for common draft pages and a process-canvas local-only path that never submits a server inverse. No checkpoint/archive feature. Original unknown protections remain; non-FQC unknown navigation is still explicitly blocked. [Scope, evidence and blockers](../docs/acceptance/simple-draft-departure-20261103.md).

2026-11-03 IQC language follow-up: targeted pending-label/message text updates preserve open details and unsaved forms during same-page Chinese/Vietnamese switching; browser reproduction and verification are recorded in the IQC acceptance note.

2026-11-03 follow-up: nonblocking IQC frequency/supplier counts remain visible separately; legacy shared-draft fixtures now assert the existing revision, no-change and unsaved-content contracts. Baseline reproduction and final evidence remain in the linked IQC acceptance note.

## 2026-11-03 — IQC draft/case missing count and source

Replaced the client-only completeness heuristic with the existing server content checks; separated import notices and clarified working versus fixed-case sources. Local-only candidate; no data or rule change. [Verification and limitations](../docs/acceptance/iqc-content-issues-20261103/README.md).

## 2026-11-03 — FQC explicit input abandonment

User clarified that unsent inputs should be discarded, without checkpoint or restoration. Removed the unmerged full-input archive feature. FQC unknown Apply now has a separate verified navigation lease: it drops current form buffers at successful handoff while retaining receipt identity and write locks. No automatic resend, 404 settlement or shared rollback. [Evidence and limits](../docs/acceptance/fqc-authority-body-20261103.md).

## 2026-11-03 — FQC Apply/Save normal authority-body compatibility

Fixed a reproducible `required-state-read / AUTHORITY_BODY_INVALID` when normal storage externalizes permission audit `before` values. Preserve original hash checks, authority admission, CAS, receipts and unknown-result protection. Added serializer-backed tests and desktop/mobile zh/vi browser regression for recovery and confirmed departure. No model/schema/data migration or live change. [Acceptance and limits](../docs/acceptance/fqc-authority-body-20261103.md).

## 2026-11-03 — Approval tab deep-link candidate

Cold load/reload and indexed history now resolve one enumerated approval tab;
login carries the same bounded display intent. Server authorization and data are
unchanged. [Scope, evidence and pending native/CI gates](../docs/acceptance/approval-deeplink-20261103/README.md).
Candidate only; not deployed.

## 2026-11-03 — Remove PR #61 speed diagnostics

Removed the diagnostic page/API, browser recorder, timing wrappers and dedicated tests/documents at the user's request. Normal login, authorization, revocation, storage/CAS and merged #62 FQC behavior remain. No schema, business data, account, access or runtime-setting changes. [Removal acceptance and release gates](../docs/acceptance/remove-navigation-diagnostics-20261103/README.md). Full CI log audit also found and repaired an existing equipment Begin fixture/runner false-success defect; product code remains unchanged by that follow-up. See the same acceptance report.

## 2026-11-02 — FQC whole-matrix last-successful-Apply candidate (not published)

Matrix Apply immediately replaces shared matrix relations in server CAS order; Save remains a separate whole-FQC snapshot. Full collection-scope checks reject adds/deletes without resurrecting rows. Original pre-CAS refusal classification fixes the reproduced nonexistent-receipt query, while true unknown outcomes remain receipt-only. Supersedes the unpublished local-stage proposal. No schema migration or live-data change. [Evidence and limitations](../docs/acceptance/fqc-matrix-last-apply-20261102/README.md).

## 2026-11-01 — FQC matrix conflict Discard → Save (#60 / local integration)

Fixed the stale synchronization failure left after discarding a proven no-write same-field 409. Exact actor/operation/response proof plus fresh read, no generic failure reset or automatic POST. [Acceptance boundaries](../docs/acceptance/fqc-conflict-discard-20261101/README.md). No data/schema/account/Site change or deployment.

## 2026-11-01 — FQC necessary-dependency candidate

Separate follow-on to merged #57: ordinary records-v1 Apply/Save authorize from five verified identity aggregates before hydrating complete quality/AB/equipment dependencies from the same manifest. A private one-use immutable overlay preserves unread unrelated references; selected faults never fall back to another snapshot. New policy/capability tests cover denial before business reads, corruption, numbering, all ordinary Apply families, Save/reload and CAS. GET/terminal/receipt, review/restore and #57 transport stay unchanged. [Scope and validation](../docs/FQC_REQUIRED_DEPENDENCIES.md). No migration or live data change; unpublished candidate, not a live-speed claim.

## 2026-11-01 — FQC Apply ACK acceleration

Exact versioned Apply-only ACK omits duplicate POST live bodies after unchanged full projection validation; full fresh terminal GET, receipts, ownership and all fault/CAS checks remain. Synthetic n5 existing Apply 92.73→54.18 ms, wire 801,066→400,825 bytes; R2 counts unchanged, no live timing claim. See `docs/acceptance/fqc-apply-20261101/README.md` and reproducible benchmark. First CI lint found one test-only await diagnostic; fixed without weakening assertions. No migration/data/Site/deployment change.

## 2026-11-01 — FQC Apply early-abort repair candidate

The 15-second FQC mutation cutoff reproduced an unknown outcome with slow R2. Exact bounded FQC commands now wait up to 45 seconds, and FQC-only request-local authorization reduces repeated revocation round trips without changing permissions or receipt/CAS protections. New actual-handler/form, concurrency, timeout and authority regressions plus native CI coverage are documented in [acceptance](../docs/acceptance/fqc-apply-20261101/README.md). No schema/data migration or deployment; unresolved receipts are not cleared or replayed.

2026-10-30 dot 整合 #54：保留最新 #51/#52 主資料、IQC、引用與離頁 guard；製程離頁 Save 改為阻擋未同步畫布，不暗中 Apply/Sync。來源與驗證界線見[交接](../docs/acceptance/PR54_DOT_INTEGRATION_20261030.md)，未發布。

2026-10-30 製程平台續修：Begin 不再等待非必要 advisory；同請求重用 authoring BOM／master、IPQC 錯誤索引，AB 標準明細按展開建立 DOM，審核提示局部更新保留操作按鈕；方塊 Apply 減少複製並增加離頁 ownership／lease 保護。製程三選項離頁依確定收據保存或本人撤銷；未知撤銷跨 reload 只查原收據，不重送。未發布，其他模組仍需各自接入及驗收。完整實測與限制見[本輪報告](../docs/acceptance/performance-draft-20261030/PROCESS_PLATFORM_ROUND5.md)。

2026-10-30 最後效能收尾：減少editor冷載入重畫、非Apply命令無用草稿深拷貝、正式基準canonical JSON；修正未接線本人撤銷planner的ABA漏判並澄清舊整份文稿規則。完整Worker前後與同程式對照、流程細項及未完成三選項見[最終交接](../docs/acceptance/performance-draft-20261030/FINAL_OPTIMIZATION.md)。無schema／依賴／真資料／發布；效能波動不冒稱已全部改善。

2026-10-30 第三輪效能：Excel 改為操作時載入並保留選檔／所有權與重試安全；審核清單消除重複掃描及日期格式器建立，PROCESS 重用請求內模型序列化。510 筆入口比較、逐項限制及 dot 交接見[第三輪報告](../docs/acceptance/performance-draft-20261030/PERFORMANCE_500MS_ROUND3.md)。無遷移／真資料／發布；並非所有操作已達 500ms。

2026-10-30：針對超過 500ms 的入口加入有序樣式／腳本建置合併與完整執行檢查，保留身分／資料 gate；510 筆五輪前後量測及瀏覽器回歸見[報告](../docs/acceptance/performance-draft-20261030/PERFORMANCE_500MS.md)。多數項目仍未達 500ms，未發布。

2026-10-30：修復被阻擋的新導航未取消舊 prepare、稍後可能切到過期目標的競態；詳見[本輪交接](../docs/acceptance/performance-draft-20261030/README.md)。全站三選項與效能任務尚未完成。

## 2026-10-30 PR #52 整合 main（本地候選）

保留新版權限與一般線別修正，本次不包含舊資料自動轉換；新增轉換專用程式與驗收已移除；補穩定 ID 相容與回歸。見[整合交接](../docs/acceptance/PR52_MAIN_INTEGRATION_20261030.md)。未發布。

## 2026-10-30 線別／工段完整原始碼交接

線別編輯重試、scope／輪詢保護、引用刪除與精確明細、權限說明及 saved 送審確認完成。一般 AB/C 寫入保留既有格式相容；新增首次自動轉換已依決定移出，既有 records-v1 讀寫與歷史／CAS／收據保留。公開交接整併原五個本機提交及後續未提交原始碼；無新 SQL schema，未改正式資料，未合併或部署。[版本與驗證](../docs/acceptance/LINES_STAGES_FINAL_20261030.md)。

## 2026-10-30 PR #51 整合 main（本地候選）

保留新版權限/還原/流程與 AB/C 功能；補 bridge 還原權限、送審確認所有權、publishedProcess 引用保護。見[整合交接](../docs/acceptance/PR51_MAIN_INTEGRATION_20261030.md)。未發布。

## 2026-10-30 AB／C 後續釐清與速度優化（本地候選，未發布）

送審顯示 saved 時間／人員、分頁列出未送出的變更，整合歷史入口、分開線別／工段還原計數、解釋無差異停用與無產品經過工段。減少零捲動排版與同頁審核摘要重複讀取，歷史分頁讀取期間鎖定連點、失敗保留游標；補驗並修正整頁重畫後瀏覽器捲動錨定造成的 100px 跳動。驗收及完整前後速度見[後續修正](../docs/acceptance/AB_C_DOT_HANDOFF_20261030.md)。GitHub／PR／CI 由 dot 處理，沒有合併或發布。

## 2026-10-30 AB／C 操作釐清與效能追加（本地候選）

修正同路線獨立產品的標示，明示整份儲存／送審及還原範圍、未儲存取代提醒，區分歷史唯讀／還原入口與同步／儲存狀態。減少每列重算群組路線、重複掃描及不必要快照複製，保留伺服器保護。追加同條件全部按鈕、1000 產品及雙語窄版驗收；數字與限制見[追加優化](../docs/acceptance/AB_C_DOT_HANDOFF_20261030.md)。補驗再修正歷史載入中的快速切換競態，延遲回覆在修前 AB/C 均重現、修後通過。GitHub 由 dot 處理，未發布。

## 2026-10-30 AB／C 產線與類別＋草稿切頁修復（獨立候選，未發布）

修復目的頁投影下表單跨 scope 空值、儲存確認後切頁與 UNKNOWN 查詢競態；補結構化引用防刪、已核准群組路線畫布與舊引用 advisory。隔離瀏覽器／編譯 API 驗收和效能數據見[唯一交接](../docs/acceptance/AB_C_DOT_HANDOFF_20261030.md)。未 merge、未發布既有站台。

## 2026-10-30 測速／驗證腳本補件

整理五個本機工具，移除固定工作路徑與登入常數、歷史文件覆寫；新增輸出白名單及失敗／中斷保全檢查。詳見 [工具說明](../scripts/benchmark/README.md)。沒有重送已合併功能或部署。

補件審查修正：預覽 smoke 拒絕 HTTP redirect，登入前核對 origin，阻止跨來源 GET 及 POST 307／308 傳遞；以兩個隔離 loopback fixture 驗證第二個來源零請求／零帳密。新增 CI 工具回歸並修正 Node 測試未 await 的 typed lint，完整測速仍限定既有 Linux 相依；Windows／正式站效能未驗證。

2026-10-29 最後版面複核：修正詳細權限展開被壓在單欄，展開使用全矩陣寬度；桌面／390px compiled頁及17組UI重測通過，最新五次速度與未達100ms目標見下方交接。程式33a1fd0，未發布。

## 2026-10-29 清楚權限設定與草稿權限落差修復（未發布）

使用者已接受四欄主矩陣／詳細展開、角色先選再調例外、保存前差異、明確依賴及獨立還原。修復品質頁保存／送審／撤回按鈕、IPQC-C 例外、線別 scope 說明、IQC 新增與 dispatch 寫入越權；新增162格 catalog中的11個restore，原151格不重設。compiled瀏覽器、actual handler、門檻效能及相依分支證據見[本輪交接](../docs/acceptance/USERS_CLOUD_CLEAR_RIGHTS_29102026.md)。外部預覽／Draft PR 尚未建立，部分效能門檻未達，不能宣稱整站完成；無schema／真資料／發布變更。

## 2026-10-29 使用者權限第二輪載入優化（未發布）

同請求權限投影重用、已驗證初載讀取與腳本初始化重疊、50 人清單分頁及角色矩陣避免重算。完整頁面重複量測與驗證見[載入報告](../docs/acceptance/USERS_CLOUD_LOADING_29102026.md)；沒有真站寫入或發布。

## 2026-10-29 — 使用者與權限 CLOUD（獨立候選，未發布）

修正 admin 自己改密碼跳過舊密碼、舊帳號個別權限草稿未初始化、一般使用者缺少自身有效權限顯示。改善請求內權限投影及矩陣局部更新；加入保存後讀回、逾時／連點／晚到回應與衝突核對。保留伺服器權限、authEpoch、CAS、備份及邏輯刪除。無資料遷移或真實帳號變更。[隔離驗收／性能與交接](../docs/acceptance/USERS_CLOUD_29102026.md)。尚有跨模組例外及外部預覽／Draft PR 阻礙，非全站完成或發布。

## 2026-10-29 — 全站照片無損優先統一（獨立候選，未發布）

補做原生照片表單、保存回讀、重試與方向／小字測試；共用燈箱增加放大／適合視窗操作。依使用者確認沿用現行照片 policy；FQC inline 入口補上共用處理，刪除過時尺寸／壓縮說明，不改既有附件、歷史或非照片規則。入口盤點、隔離驗證與整合重疊見 [照片驗收](../docs/sites/PHOTO_STANDARD_CLOUD_29102026.md)。

## 2026-10-29 流程資料首次進頁

入口僅在 process-master 的 boot 期間停用隱藏 shell 排版；不變更授權、資料請求或完成時點。五組交替測量與最慢未改善限制、回歸及既有測試失敗見 [報告](../docs/sites/PROCESS_ENTRY_PROFILE_29102026.md)。

## 2026-10-29 — 流程資料離開提醒補驗與修正（未發布）

修復未套用設備及未手動保存 working 在關分頁／重整時沒有提醒；原生 Chromium 18 項通過，無自動套用或儲存。最終測速與限制見 [補驗](../docs/sites/PROCESS_FLOW_DEPARTURE_PERFORMANCE_29102026.md)。

2026-10-29 按鈕補驗修正：版本平台只載入有權查看的模組，流程專屬審核者可正常退回／核准；不再被無權 AB／C／BOM 讀取阻擋。10 項補驗與 39 項完整流程通過；共用檔及最新三輪測速見 [驗收](../docs/sites/PROCESS_FLOW_CLOUD_29102026.md)。

2026-10-29 速度續修：減少名稱連續輸入的待送命令，修正 Chromium 組字結束事件；已完成隔離完整草稿／審核瀏覽器流程與三輪前後測速。公開預覽與 Draft PR 尚受工具／網路政策限制。見 [驗收紀錄](../docs/sites/PROCESS_FLOW_CLOUD_29102026.md)。

## 2026-10-29 — 流程資料 CLOUD 修復（獨立候選，未發布）

修復設備搜尋、流程類型選用、照片查看／更換、設備未套用取消、權限按鈕與引用安全刪除；局部重繪減少操作等待。保留共用草稿、CAS、receipt、固定送審版本及歷史。測試使用合成隔離 D1/R2。詳見 [流程驗收](../docs/sites/PROCESS_FLOW_CLOUD_29102026.md)；照片統一另分支，交 dot 整合。

## 2026-10-29 — 網頁問題回報／小幫手隔離修復（未發布）

- 畫面與呈現優化（feedback7）：明細成功保存局部更新、保留圖片／控制項；交接按需展開完整原文，初始 3,456→192 節點，HTML 建立 9.4→0.8 ms，但整體交接約 149 ms 無明顯差異。新增明細／交接／鍵盤與雙語窄版驗證及可重現量測，詳見交付最新段落。
- 追加建議 1–4：回報網址只預載公開靜態資源、就緒提示／標記後聚焦、位置附件送出狀態、按帳號保留清單偏好及桌面 sticky 工具列。當輪 iframe 首幀失敗已由後續同步暫代外框修復；保留原失敗證據，立即點擊、焦點／Esc、原輸入與無重載驗證見交付最新段落。前後效能與既有 32 組正常流程見前段。
- 補原生剪貼簿驗證：實際合成頁面截圖＋Clipboard API＋鍵盤 Ctrl+V，3 組圖片／中越文文字／草稿還原與送出後像素一致性通過；本次功能程式未變更，未冒稱已測使用者的實體截圖工具。
- 操作恢復補驗重現並修復三項：交接超過 20 案造成鎖定、備註版本衝突缺少保留輸入的恢復入口、保存期間後續輸入被成功回覆清除。新增 6 組真實 Chromium 恢復檢查，連同既有 17 組流程通過；詳細失敗／修復證據見交付文件最新段落。
- 右下角面板、任意位置標記攔截、中越文／組字、清單單筆更新與失 ACK 備註重試。
- 追加首次載入並行：JS/CSS 與經授權清單讀取重疊。5 次隔離冷啟動中位數 596→566 ms；模組每請求固定延遲 120 ms 情境 1,021→859 ms，非實站速度。新增 stale owner／delivery、載入失敗重試與瀏覽器回歸。
- 再追加讀取／交接優化：明確問題頁提前準備首讀及靜態資源，受控交替測試約 579→571 ms／延遲情境 811→678 ms；共用原圖每請求只讀一次、最多 4 個並行、ZIP CRC 查表。20 案／8 原圖／儲存延遲 40 ms 的合成生成時間 1,754→141 ms。一般備註保存無顯著改善；量測條件、原始波動與不變的權限／CAS 限制詳見交付文件。
- Frank primary 專屬軟刪除，私人備註／附件／歷史保持既有保護；無共用權限或業務 schema 變更。
- API、VM、編譯 Worker＋Chromium 合成驗證與效能比較見 [交付](../docs/web-feedback/20261029-isolated-helper.md)。公開預覽、既有站台同帳號比較及 PR API 存取仍受環境限制。

## 2026-10-29 — 明示回應精簡與製程索引 / Explicit response projections and process indexing

- IQC 新 client 明示 `iqc-edit-v1`：編輯時保留 working/saved 及完整權限/metadata，active 正文於每次切換時重新讀取、核目前身份/權限/revision/generation。無草稿初讀與舊 client 仍完整回應；dirty modal、舊回應、撤權、跨 revision 與重試守衛保留。此為延後讀取，不改 storage、歷史、CAS 或資料格式。
- IPQC-C 新 client 僅對符合條件的 Save 明示精簡回應；權威 receipt/metadata 與相同 owner/base/working 才重建本次 saved/draft。舊 client、replay、非 Save、歷史修復/不匹配仍回 full。ACK 後有新輸入時不重送、不自動讀取覆蓋；pending notice 阻止新的寫入，保新鮮 permissions 檢查與拒絕後 poll pause，人工確認重新讀取或 owner reset 才解除；在途舊讀取不能清除 notice。伺服器完整驗證及既有 Save bounded 故障政策不變。
- 製程 incoming index 僅在正常字串 ID/edge 資料上消除重複掃描，legacy/異常形狀保原路徑與 issues 順序。1000 個無 edge 合成 operation 的 Apply median/max 291/1377→219/237 ms；第二次 Submit 176/192→182/306 ms，不能稱全面 Submit 提速，普通 Save 不主張此收益。

### 隔離程式測量與未完成目標

同條件固定樣本、真 handler + memory SQLite/R2；不含網路/DOM paint，不是網站實測。IQC 5000 筆、兩種 storage 模式各 3 pairs：回應約 5.91→3.10 MB（-47.5%），典型耗時下降但部分尾端較慢；Save/Submit 未全面低於 1 秒。切 active 額外 1 次 fresh GET+解碼，archive median/max 338/395 ms、records 182/217 ms，回應 2.81 MB；不是免費省去資料。

C 1000 產品/3000 項、records/revocation OFF、3 pairs：Save POST+解碼 median/max 1939/2034→1207/1824 ms，回應 2,405,122→1,113 bytes；獨立驗證 GET 另列，不是新成功路徑必經。相同真 handler corpus 的 actual writeShared CPU（不含 render/network）36/45→206/246 ms，新重建成本不可忽略；兩批分離不合造成實測端到端。這些正常路徑資料測於 response 版，後續 pending-notice 安全 gate 由專屬負測驗證，不重跑挑數。

IQC immutable alias、C allocation reuse/dedup/digest、AB index/whole-wire 試驗均未採；保留原失敗與 mixed 結果。原 180 秒 IQC runner 因收據末尾才輸出而 timeout；唯一授權恢復改逐 pair JSONL/300 秒，原固定樣本/產品/斷言未變。效能數字不是 CI 門檻，不承諾全部操作 <1 秒；AB 最終接受版 1000 項 Save 確認另列。尚未 PR、合併、發布或進行瀏覽器/真資料驗收，第四 19 項整體不視為全部完成。

## 2026-10-29 — 有界身份讀取重疊與 panel 局部重用 / Bounded identity reads and panel reuse

- 相鄰、已驗 reference 的 identity aggregates 最多兩個 GET 重疊；只有兩個 provider size 都是 0..256 KiB 整數時才預先 text/SHA，未知或大型仍依原順序讀 body。token collect/reuse/disabled 原路徑不套預取；最早錯誤、business hydration/adoption 順序、fresh ACL/revocation 保留。early failure 最多多一個合法 selected GET，未用 body 取消；不宣稱全部 Worker 記憶體上限或 live 提速。
- Authoring panel 在原同步身份 reset 邊界之後，只於本次 mount/updateSaved 共用 dirty 結果；合成 saved panel workspace 序列化 6→4、dirty canvas 6→2，identity reset 2→2。無跨 render cache、請求／receipt／Submit 前驗證不減。
- 第二輪 AB 結構索引、AB whole-read wire、C Submit digest memo 因 mixed timing／小資料回退或記憶體不確定未採用；不把 payload 下降當總耗時改善。原四層 freeze 與失敗／不改善實驗保留，僅本地整合、無發布。

## 2026-10-29 — IQC 單次送審驗證重用 / Single-pass IQC validation

同一次 Submit adapter validate 只計算一次完整 issues，blocking 分類沿同一結果；helper 未傳結果時仍自行計算。錯誤內容／順序、設備政策、ACL、receipt、CAS、storage 與回應大小不變，無跨請求快取。

固定 5000 筆 valid/invalid 各 4 組交替配對的合成測量，每組 3/4 較快；valid POST 中位 2536→2101 ms、invalid 2247→1831 ms。此為 memory SQLite/R2、signed fixture session、revocation OFF；不是 live/browser 延遲，Save 沒有新增改善。原失敗 setup 與前輪不改善數據保留。新增 portable 14-case 全 issues parity／call count 2→1 回歸；本地及外部最終 checks 分別記錄。

## 2026-10-29 — Begin 有界回應與前景查詢 / Bounded Begin and foreground polling

- Begin 專用等待 45 秒、忙碌與分類訊息保留 unknown；超時不代表安全取消，不自動重送。其他操作原 timeout/receipt、fresh ACL/CAS 不變。這是避免原 15 秒提前中止的緩解，不是後端速度修復或 live 根因證明。
- 八個資料後台 owner 在 hidden/blur 暫停背景查詢，恢復前景即查，閒置 30 秒開始下一輪；舊回應與 finally 不得接管新 owner。單次慢 GET 並不因此變快。
- FQC 本次 diff/render/catalog 局部計算重用、bootstrap 重複 authoritative readiness 移除；process review ACK 不等待後置 advisory，失敗提示真實並可由目前 owner 明確重讀，核准前驗證未減。IPQC assignment 查找維持 first-match/原順序。
- 所有數據為 source/合成測試；未修改製程 Sync/Apply/Save/Submit 加速路徑，登入與部分入口/總延遲仍未測。不把整份 19 項清單標成已完成；browser/live/部署未做。

## 2026-10-29 — C 初頁與 Save 有界讀取 / C entry and bounded Save

- C 初頁必要資料並行，Apply 與送審涵蓋查找使用局部索引；原權限、順序、CAS、收據與保留歷史不變。固定 compact 測量未證完整 Submit 提速，不以 CPU 改善代表實站速度。
- 僅 canonical draft Save 讀驗 C 所需依賴，無關 immutable body 不重讀、保留原 reference。已接受差異：無關 body 遺失不再阻擋 Save，但不修復該 body；必要依賴錯誤仍拒絕。其他 command/legacy/不適用配置沿原 full-read。
- Synthetic 大無關 body 樣本 GET 26→22、讀取 1,822,854→79,694 bytes；完整 state/ref parity、ACL/CAS、legacy、opaque capability 與 PUT 失敗回歸，並非 live latency 或全故障等價。

## 2026-10-29 — IPQC-C read ownership and coverage indexing / 讀取隔離與涵蓋計算

- Local stacked candidate on the AB shared-client parent. C applies complete data/access reads only for the current actor/epoch/page; receipt-only ACK followed by read denial remains locked, with no automatic mutation replay.
- Denied private editor state is quarantined and not automatically restored by retry. Actor changes cannot reuse the prior acknowledgement label or expose the prior form.
- Coverage uses a per-calculation lookup preserving duplicates, NaN and output order. CPU work only; no claimed network or real-site timing gain.
- Added portable synthetic DOM and coverage-parity regressions. Browser/real-data acceptance and external CI are not claimed. No schema, credentials, hosting, or data changes.

## 2026-10-29 — IQC 單一新鮮讀取與局部索引 / Fresh combined IQC reads

- IQC 初頁由兩個獨立 GET 改為現有 full workflow GET，完整 control 與九個 boolean 權限同次採用；missing/partial/non-JSON 401/403、actor/access fence、ACK 後讀取失敗仍隔離，沒有權限快取或寫入重播。
- 同次 backend 結構 lookup 與畫面 filtered parts 重用保留 duplicate/first-match、錯誤順序與 HTML。固定 15 paired memory 樣本 I/O 未減，完整 Submit 未證提速；不主張 live latency。
- 新 portable 入口、完整 payload、精確舊函式語義與 handler 差分回歸。此段取代下方較早候選的雙 GET 初頁方式；歷史測量保留，非 browser 驗收。

## 2026-10-29 — IQC action/read boundaries / 獨立動作及讀取邊界

- Local stacked candidate on AB's opt-in shared client. Save/Submit follow their existing adopted-draft operation grants; Begin/create/legacy adoption retain edit gating. Photo PUT uses edit, while view/origin/file/CAS and pending rules remain intact.
- Independent model/permission reads start together, but publish only together for the current actor/epoch/entry. Denied follow-up reads quarantine private editors; receipt ACK is not misreported as a fresh read or newer unknown operation success. Retry is GET-only, not mutation replay.
- Snapshot comparison uses per-call first-match indexes preserving strict IDs, duplicate order and patch/guard semantics. No claim of network or real-site seconds saved.
- Five portable suites cover semantic parity, actual-handler action/photo rules, deferred read races, entry ownership and denied-read recovery. Browser/live-data and final external CI remain unclaimed. No schema/credential/hosting change.

## 2026-10-29 — AB 首頁設備延後讀取 / Deferred AB equipment catalog

- 初頁與寫後重讀延後設備清單；明確選設備時才以 AB 原 view-or-approval ACL 取得。原完整 GET、照片、CAS、receipt 與獨立操作權限保持，catalog 逾時有界且不重送寫入。
- 固定 synthetic 201 工具樣本，初頁回應 62,078→14,187 bytes；Save/Submit 的回讀 payload 亦下降。3 個 memory/VM 樣本不代表實站速度，Apply 未提速，打開設備清單會另讀，並非省掉所有總成本。
- 父 PR 同時承載 IQC 所需可選 full-read ownership/accepted-access 防護；未選用的 read、POST/receipt 契約保留。新增完整 portable 回歸；browser/live 未驗。詳見 [QUALITY](modules/QUALITY.md)。

## 2026-10-29 — IPQC-AB 安全讀取與差異計算 / Owned AB reads and change indexing

- AB 首次／切 scope 的資料與權限讀取可重疊，只有最新且完整成功的 owner 能投影；撤權、ACK 後讀取拒絕、modal／poll／revision 競態保持 fail closed，UNKNOWN 不重送。
- Adopted draft Save/Submit use their independent operation permissions; photo PUT belongs to editing. Begin/create/legacy adoption retain edit authorization, with all server locks and integrity checks unchanged.
- Shared access-result protection is opt-in and shipped once in the AB parent PR; C/IQC depend on this exact parent. CPU lookup improvement does not remove network/security checks.
- 新可攜回歸涵蓋 shared default/opt-in、權限競態、AB modal／load／poll／ACK、正常角色／多 scope 及嚴格差異語義。Synthetic evidence is not native browser or live-performance acceptance. See [QUALITY](modules/QUALITY.md).

## 2026-10-28 — 依確認保留保護的檢具測試流程（隔離補驗）

- 新增兩器具先正常核准才接收移轉；四模組分無草稿／已有草稿，加入退回後真正改選器具、新 Save、重送與獨立核准，正式標準只在核准後改變。
- 用過器具測停用：有正式引用時拒絕送審；正常移轉並核准清引用後，停用／退回修改／重新保存重送核准，同 ID 與歷史保留。刪除只測另一未核准無引用的新 draft。
- 僅兩個 actual regression 與文件，runtime／CI／授權／CAS／receipt／刪除保護不動；無 browser／live／上傳。詳見 [QUALITY](modules/QUALITY.md)。

## 2026-10-28 — 檢具差異計算與完整流程補驗（隔離候選，未發布）

- 同步 Apply 差異計算改為大集合單次 first-match 索引，小集合／legacy fallback；不減 I/O、ACL、CAS、receipt 或故障檢查。CPU 樣本不是實站速度。
- 在原草稿／四模組移轉與失 ACK 保存回歸上，補類別／子類一般照片修改、查看／編輯／搜尋、正常 UI 刪除保護及新兩器具四模組移轉保存。
- 明確保留「目標先核准」及「已生效器具不可刪」邊界；未核准拒轉與核准後拒刪皆有零寫入負測，不冒稱原需求順序完全可行。
- 新 paired lookup suite 加入既有 CI，保留獨立 fail-fast；兩頁獨立 PR，未上傳／發布／執行 browser。細節與限制見 [QUALITY](modules/QUALITY.md)。

## 2026-10-28 — 檢具 Begin 與跨品質移轉安全候選（未發布）

- 續修只補 CI 五命令註冊與四模組明確 Save／fresh read／舊 saved 不變及失 ACK→receipt／UNKNOWN 不重送的 actual-route 證據（AB 整份 Save）；不新增 runtime 修正，不冒稱目的頁面 browser 或正式 CI 已驗收。

- routine-equipment 的 Begin unknown 改為保留結果不確定、明確 GET-only 選擇匹配既有草稿；不提高 deadline、不重 POST、不自動串接 Apply。
- 跨 FQC/IQC/IPQC-C/IPQC-AB 固定意圖、目標 client queue drain、精確 scope unknown 防護；display 引用平行/single-flight 並在寫後使舊讀取失效，strict delete 不變。
- 舊 403 polling 測試契約對齊既有 scoped-read-pause：加強自動讀取零重送、明確 GET 成功／失敗與換帳號保護；不改 shared guard 或權限行為，保留舊失敗證據。
- 新增 full UI/synthetic DOM 與正常權限 actual-handler 隔離流程回歸；分開記錄能力邊界，無資料模型或 live 記錄變更。見 [品質模組](modules/QUALITY.md)。

## 2026-10-28 模具設備保留歷史的收尾測試流程
- 依使用者同意，兩新器具完成修改／移轉後測停用與必填原因；刪除另用未核准、無引用／移轉的獨立器具。已有移轉拒刪仍是負測，無 cascade 或 runtime 政策改動。
- 補兩輪退回後修改、手動重存、重送核准與正式版本／案件 immutable history GET 讀回；原瀏覽器取消不變。詳見 [coverage](../docs/tooling/20261028-isolated-flow-coverage.md)。

## 2026-10-28 模具設備查詢成本與完整隔離流程（未發布）
- 在 FINAL21 獨立基準保留已審草稿流程與 checks 輸入存活期改善；不採用 CPU 索引／compact 原型。
- 器具與 IQC 查詢字串每次篩選只 normalize 一次；位置計算保留首筆／更正順序，逐筆掃描移轉而不先複製匹配陣列。無快取、server I/O／權限／故障政策改變。
- 補兩現有＋兩新器具照片／日期／啟停／IQC／移轉重複流程、逐步隔離計時及新器具已有移轉時拒刪。完整步驟與限制見 [coverage](../docs/tooling/20261028-isolated-flow-coverage.md)；非瀏覽器、128 MB 或實站速度驗收。

## 2026-10-28 模具設備檢查輸入生命週期（隔離候選）
- 接到最新 PR38 測試基準，保留已審草稿流程；未納入 a3ab CPU 索引候選。
- advisory checks 維持原 full workflow 讀取，跨 IQC await 僅保留檢查所需 snapshot／metadata，未省略權限、revision fence 或任何 issue。
- compact／alias 原型在不同 working/saved 內容出現反例，已撤出最終 source；Node 觀測與離線 workerd 語義不能當 128MB／browser 驗收。詳見 [TOOLING](models/TOOLING.md)。

## 2026-10-28 模具設備流程／回讀穩定化（雲端候選）
- tooling-local Begin 未知結果回讀、背景讀不閃灰與提示檢查後載入；不改共享 timeout／receipt／kernel。
- 日期遺失、啟用／停用理由、移除封存操作 UI、IQC 雙語搜尋；既有歷史資料保留。
- actual-handler／synthetic UI-state 流程與計時分列；新器具已有移轉時拒刪仍保留。詳見 [TOOLING](models/TOOLING.md)；未發佈、未執行瀏覽器。

## 2026-10-28 剩餘 lint 與 Windows 測試相容性 / Remaining lint and Windows test compatibility
- 匯入頁改採 per-mount 原始 query snapshot；SSR/loading、exact observe/continue 與原 mount-only 行為保留，取消的 config 回覆不採用。Hydration 的 config GET 晚一個 commit，非速度改善；proxy、帳號權限與寫入保護不變。
- Native URL observer uses own data-method descriptors without changing dynamic receivers, wrapper order, resource assertions or context lifetime. Portable synthetic tests do not replace native browser acceptance.
- 經使用者明確同意，Spinner 以 output 包裝並保持 SVG ref/事件/大小/動畫；form="" 防止 form.reset 清除 SVG。Routine FQC 移除 legacy returnValue，保留 dirty/preventDefault/manual Save；新版 Chrome/Edge 能力界線與未驗證項目詳見 LINT_CONTRACT_POLICY。
- R1 inspection now requires an explicit --pair argument. Existing fixed-content pin, decoder, metadata-only reporting and exclusive output remain; no real package was read or imported. Source guard and reviewed historical blobs are unchanged.
- Windows child-node preload uses file URL; source-bound regression comparisons normalize CRLF only and still reject non-line-ending mutations while retaining historical raw hashes. Native Windows CI is still required; the separate 9000-byte compiled transport ECONNRESET is not declared fixed.
- 本批測試、型別、建置與 lint 以精確整合收據為準；不把原生瀏覽器/AT/離頁提醒未驗當通過，不合併或發布。Both PRs remain draft until all independent CI and review blockers are resolved.

## 2026-10-28 登入初始意圖 / Server-owned initial login intent
- 登入頁以正式server searchParams（保留重複值）交原loginIntent判斷初始系統／線別，SSR與hydration不再先顯process/A再跳動。
- Initial system/line now come from the server entry through the unchanged intent allowlist. Manual choices persist; submit still reads the current URL after its actual response, with original attempt fencing, marker handling and authorization.
- 新增23組query/SSR/submit負測，獨立ReactDOM hydration13例；不等同原生瀏覽器登入驗收，也不改raw-query匯入觀察規則。

## 2026-10-28 管理導航操作與 abort 型別契約 / Management navigation actions and abort contracts
- 經確認，7個設定／匯入頁的14個入口改為13個原生GET表單按鈕及1個本頁核對按鈕；保留原query值、4個_top及replaceState，不改中控首頁／FQC業務導航。接受不再提供連結專屬另開／複製操作。
- Owner-approved action-button semantics replace 14 management links. Native GET destinations, targets and local verification transition are retained; no framework prefetch or automatic business POST is introduced.
- 兩個真正不讀this的snapshot abort producer補明receiver-independent型別，body／回傳函式identity／儲存順序不變；受保護R1 consumer原始碼不動。新增14個假資料正負測，不等於真實R1資料驗收。
- Normal source/SSR and ReactDOM-emulator regression cover form ownership, repeated activation, precise query and cleanup. Native keyboard/frame navigation and responsive browser layout remain untested; full CI/lint blockers are still reported, not waived.

## 2026-10-28 初次觀察收據 owned GET（隔離候選）
- 首畫面即等待收據，不先短暫顯示可點；初次GET由effect獨立持有controller，僅實際回覆後更新狀態。
- 手動GET/單次POST、60秒終止、錯誤/未知回覆與unmount最新controller仍遵原規則；13 source/SSR及8 ReactDOM負測，不代表原生瀏覽器或R1匯入驗收。

## 2026-10-28 匯入停止按鈕 committed state（隔離候選）
- 原 AbortController 同步建立/清空與 abort handler 不動，僅以同時更新的 state 顯示可停止狀態，避免 render 讀取 mutable ref。
- 正常 React SSR/source 邊界10例及獨立 jsdom ReactDOM commit/event6例通過；後者是測試 DOM，非實體瀏覽器或資料匯入驗收。應用依賴/鎖檔未更動。

## 2026-10-28 FQC parent 查找索引（隔離候選）
- 完整結構/identity檢查後，以單次呼叫索引取代每個項目掃描全部錯誤碼；保留原錯誤順序、首筆比對、收據與存檔結果。
- 三十組 historical/current paired 回歸；120錯誤碼/1000項目的比較工作減少，但單一早命中項目會多建索引，並非每份資料更快。R2/SQL/權限檢查不減，未宣稱解決10–25秒I/O等待。

## 2026-10-28 CI lint 基準輸入鑑別（隔離候選）
- 保留 head typed lint 與固定 db190 baseline 的原失敗退出碼、正常獨立 checkout/install 及全部後段檢查。
- 七個輸入仍逐一核對原始 Git blob；僅已審查的 main-push-guard 未用 import 刪除 exact pair 可分類為非功能差異，其他差異/缺檔仍 NOT_COMPARABLE。不是 lint 豁免，也不是位元組完全相同。
- 新增十五項正負回歸；Windows 原生 CI 與完整 ancestry 仍須在精確遠端提交驗證。

## 2026-10-28 FQC 規則溢出與矩陣狀態（本機候選）
- 長自訂規則完整換行於原欄位；FQC 單符號矩陣格不受共用歷史按鈕 padding 擠壓。
- 產品納入 `✓`／未納入 `—` 與啟用狀態分開；明確 false 才顯示列標題停用 badge，雙語及 legacy default 對齊編輯頁，不改選擇資料或寫入路徑。
- 新增純 DOM／CSS 契約回歸及 CI 入口；非原生 layout／發布驗收。實作與證據界線見 [QUALITY](modules/QUALITY.md)。

## 2026-10-27 FQC bootstrap active body 去重（本機候選）
- 只在實際已採用 FQC records metadata 合格時，將重複 active body 讀取留給原 mandatory workflow GET；其他 quality libraries、canonical fallback、fresh authority 不動。
- 保留明確 full-GET 錯誤／readiness；body fault 時點變化有隔離實證，不宣稱整體延遲或 OOM 已解決。詳見 RUNTIME 與 portable paired regression。

## 2026-10-27 — 設備反查逐模組唯讀候選

- 查看資訊先開 metadata，展開模組才查引用；未查詢/失敗不再冒充零筆。
- FQC 改用既有授權 full workflow GET，保留 active/history 與 exact snapshot readonly 明細，不採入編輯 model。
- 保留嚴格 edit/delete/replacement 查核與所有持久語義；本機隔離證據不等於發布/native驗收。見 modules/RUNTIME.md。

# 2026-10-27 - Local FQC structure first-match lookup (not published)

- Reuse a lazy per-structure previous-row index for FQC errors/items, preserving first duplicate, malformed-row fallback, order and equipment snapshots.
- Add portable historical-source paired adapter regression and one normal CI command. Synthetic handler pairs retain exact DTO/persistence/I/O, current authorization and CAS path.
- CPU lookup work only; no selective hydration, auth cache, live speed/heap claim, schema or real data change. See [Runtime](modules/RUNTIME.md).

## 2026-10-27 scoped automatic-read pause（本機候選）
- 401/403 只暫停同owner／endpoint／read-kind的後續自動輪詢；保留資料與未知操作，不自動登出或重送。
- 單次清楚提示＋獨立GET-only核對，晚到舊回應不能解除新拒絕；各自動consumer加精確guard並同步cachetag。
- 403原因與native整頁仍待確認；非TTL/ACL或密碼修正，詳見RUNTIME。

## 2026-10-27 C 線 IPQC 查詢顯示隔離候選
- 啟用查詢後顯示已核准標準與產品／照片／檢具／頻率；保留 C query-only 與 AB assignment 差異。
- 明確空來源／未核准／錯誤；same-actor／delivery／產品／工段／modal 晚到守衛與 GET-only 手動重讀。
- 不改後端 ACL／資料或原 unknown 操作；詳見 RUNTIME 與 portable focused test。

## 2026-10-27 Save／Submit rapid-intent 隔離修補
- 第一次 await 前保留同 owner 意圖；重複點擊不新增命令或錯誤，不自動排程下一個 Save／Submit。
- 精確待審 receipt/control 綁定後，Submit 不再等待 advisory inspection 才解操作 busy；送出前與後端驗證不變。
- 不一致 ACK 僅一次 fresh GET，再提供獨立唯讀確認出口；未確認禁止寫入，歷史 Restore 的當下入口亦守衛，不更改共享 transport 或原未知重試協定。

## 2026-10-27 製程送審回饋隔離候選
- 理由對話框先顯示，確認後仍 fresh inspection＋同身分／版本／編輯狀態 fence；阻擋重複點擊與已知未知結果。
- 真正 code/details 放入「報錯」，恢復按鈕依 receipt／inspection 等狀態命名；不移除必要恢復或新增自動重送。
- 保留手動畫布同步、固定 Save、backend 檢查與全部歷史；本地針對性證據不代表 live memory／POST timeout 已修復。詳見 RUNTIME 最新候選段。

## 2026-10-27 IPQC 待補檢查的單次解析重用（本機候選）

`process-ipqc.ipqcIssues` 在一次同步檢查內按需解析 master／AB／C 來源各一次，
同次各工段與既有關聯沿用該已解析來源。完整項目、照片、rules、順序、缺少／失效
提醒與 malformed 錯誤不刪減；對外 `ipqcChoices` 每次仍建立 fresh 來源及輸出，
不跨請求保存、沒有 ACL cache。`validateIPQCAssignments`、workflow POST、CAS、
readState／record hydration、手動同步與核准來源選擇未改。

`test-authoring-ipqc-read-reuse.cjs` 用 exact PR34 基線與候選 actual handler 配對，
正常合成登入／Apply／Save／Submit／獨立發回；品質核准來源明標 derived synthetic，
不冒充實際品質核准生命週期。17 pairs／34 GET 保持 DTO/status/header/I/O 與零寫入，
另 10 domain 條件含 C、失效、空值及 malformed；完整 photos/rules、回傳別名與
只讀來源保留另有斷言。候選 actual Apply／Save／Submit／獨立發回另走通，
3 組拒絕 POST（過期 revision、無 Save 權限、pending Apply lock）保持零寫入；
拒絕 DTO 僅個別生成且驗形的 requestId UUID 不作位元相等。24 個關聯的 AB fixture 重解析 25→1，屬 parsed byte／
次數減少，不代表真實 Worker 記憶體峰值、毫秒等比例改善或 v25 OOM 已排除。

# 2026-10-27 - Combined quality replacement preview and C operation policy alignment (not published)

- Carry the reviewed FQC/IQC/scoped-AB preview correction onto current main; align adopted C preview with its explicit view/edit capability. Preserve AB scope and whole-module pending fences.
- At the user's explicit request, separate C edit/save/submit operations without changing entry/view, global access catalog, role defaults or actual accounts. Preserve review/history/withdraw/seed and V3 legacy refusal; delete metadata reflects existing edit-plus-delete mutation checks.
- C Photo PUT uses edit. Direct legacy Save/Submit require every operation they perform because they replace snapshots; list every new allow/deny in [Quality implementation](modules/QUALITY.md).
- C UI gates Save/Submit independently and fails closed for unknown/revoked operation permissions while retaining input and uncertain receipts. Add normal-login isolated backend and actual-JS VM regressions, exact cache-tag expectation and CI invocations.
- No schema or manual canvas Sync change. Local dependency/build environment remains unaccepted; GitHub clean CI and independent review are required. Combined draft PR is authorized; merge/deploy still need the final specific gate.

- Local rework onto merged main `4e1eaca` / tree `f079f1b` preserves PR32 login/recovery and PR34 Save/deadline/validation fixes, tags and tests. No new permission policy or actual account changes; new-base CI and final permission-impact decision remain required before upload/merge/publication.

# 2026-10-27 - Local authoring deadline tolerance (not published)

- Bound only the canonical relative authoring workflow mutations at 45 seconds; other mutations stay at 15 seconds and GETs at 45 seconds. No new permission, retry, receipt or storage policy.
- Keep exact unknown operation bytes and all actor/generation fences. Longer waiting is neither a performance improvement nor proof of commit; failed or malformed acknowledgements remain receipt-first.
- Add fake-clock authoring/other-module/deadline/late-receipt cases to existing CI-covered recovery tests and update only the shared-client cache tag. See [Runtime](modules/RUNTIME.md).

# 2026-10-27 - Local authoring contentIssues validation reuse (not published)

- Reuse pure validation only for the same decoded content object within one contentIssues GET. Keep separate projections and immutable fixed-case issues.
- Preserve authorization/storage reads and failure priority; no I/O reduction, POST change, schema/data mutation or live latency claim.
- Portable actual-handler regression covers exact DTO/status/header/I/O parity and zero writes; see [runtime boundary](modules/RUNTIME.md).

# 2026-10-27 - Local canvas unknown-recovery hardening (not published)

- Bind command ACK/receipt to the existing six-field receipt and exact operation ID;
  Apply additionally binds generation while review generation changes and Begin remain compatible.
- Preserve original unknown/journal and newly blocked input. Only a distinct unsent command gains
  matching explicit Cancel eligibility; Retry preserves remaining local failures. Late receipt
  lookups cannot erase a newer unknown. See [runtime boundaries](modules/RUNTIME.md).
- Synthetic old-failure/new-pass evidence covers manual eight-node Sync, recovery, Cancel-to-Save,
  malformed receipts and delivery fences. No claim about the first live failure cause or native
  acceptance; no timeout/server/ACL/data/automatic-retry change or publication.

# 2026-10-26 - Local authoring BOM map removal fix (not published)

- Preserve the existing product-removal requirement: the authoring-only diff emits a guarded whole `bomSelections` field when supported string-array map keys are removed. Shared generic diff, server protocol/integrity, permissions and schema are unchanged.
- Same-map concurrent changes require reconfirmation. Manual canvas Sync, Save, product-specific history and effective/fixed snapshots retain their boundaries. See [V3 implementation](modules/V3.md); exact local checks are task evidence, not native or hosted acceptance.

# 2026-10-25 - Cloud-only asset read candidate (not published)

- Accept the exact canonical producer URL fragment, not arbitrary fragments or
  substring matches. Share SHA-verified, pre-hydration public/role projection
  between canonical-assets and state-media, preserving legacy/adoption rules.
- Preserve sanitized caller identity references and mixed master snapshot
  equality. Fence image delivery by fresh actor/revision and cancel undelivered
  bodies, including read errors; never cache across requests or actors.
- Read notification IDs from control metadata without immutable snapshot
  bodies, retaining existing ordering. Projected records cannot be written.
- Add isolated handler and exact producer/state-media compiled regressions to
  existing CI. This is source-only work: no data, schema, account, remote source,
  package or deployment change; live latency/memory and owner/staff UI remain
  separate acceptance. Details: [Runtime](modules/RUNTIME.md).

# 2026-10-24 - Local one-shot observation (not published)

- Add a default-off, exact-case c273 read/hash observation using the existing
  owner session, with a consumed independent receipt and no new API credential.
- Bound fetch/body/hash, reject replays and drift, disclose only fixed diagnostic
  fields, and leave the original unknown request/lock/cursor/charges unchanged.
- Schema-only 0007 adds one control table. Synthetic and compiled tests are local
  evidence; no real observation, live schema mutation or business activation.
- The recovery preparation below is historical: version 6 was deployed, the
  first version-19 window failed unknown at c273, and recovery was closed.

# 2026-10-23 - Local restricted verification recovery

- Consume/hash bounded R2 bodies before successful read intent settlement.
- Add exact-incident guarded hold/maintenance/resume transactions, separate
  persistent verify/audit-only authority and same-process secret custody.
- Preserve old charges/history, keep baseline unverified, deny payload/business
  writes, and pause after the first clean verification window for exact review.
- Recheck server time after the final asynchronous owner read and bind the fresh
  timestamp into the durable maintenance expiry guard; delayed-owner regression
  refuses expired dispatch while retaining unknown receipt/lock.
- Register schema-only 0006 and align the fresh schema model with all 19 tables.
  This is local implementation; no live recovery, credential or deployment.

# 2026-10-23 - Native import precision regressions

- Cover both-first-admission nonce races (including different hashes), failed
  intent settlement, pre-dispatch revocation, and readback across expiry.
- Bound native inventory to128 pages of100 names within the existing512 total
  operation ceiling. Incomplete scans refuse; existing quarantine checks remain.
- Exercise native multi-page pollution detection and a small fixed capability
  operation limit without changing live grants, schema, data or credentials.

# 2026-10-23 - Dormant native staging importer

- Add exact-target independent application capability checks and generation
  revocation, durable nonce/request/provider intents, conservative unknown
  outcomes and expiry-safe admitted metadata settlement. No normal session is
  fabricated; copy, restore and activation remain excluded.
- Read back previously receipted chunks before staging new ones. Direct fixed
  folders and bounded pipe input replace browser selection for the dormant CLI;
  request/registration deadlines, cancellation and receipt-only reconciliation
  do not automatically retry an uncertain write or clear its lease.
- Add local synthetic authority, provider, partial-effect, pipe and guarded
  latency-model tests. Migration0005 and native runtime flags are NOT applied
  remotely; security review and real credential approval remain required.

# 2026-10-23 - Scoped offline photo references

- Replace bare digest substitutions with explicit resource/module photo mapping;
  unchanged feedback attachments retain their original checksum/size pins even
  when identical pixels are also used in another module. Module-bound id-only
  records and large encoded JSON retain bounded reference handling.
- Check any preexisting optimized target regardless of inventory order. Unequal
  bytes or business metadata refuse completion instead of losing metadata.
- Add shared-image audit/export, both collision orders, fragmented large-state
  and ambiguous/pin-mismatch regressions. No schema, live data, credential,
  audience, upload or publication change is performed by this correction.

# 2026-10-23 - Operational offline import preparation

- Cancelled full-package direction: derive a new pinned operational view from
  current business references, all standalone media/private mappings and feedback.
  Separate global backups offline; preserve current approval/version dependencies.
- Audit selected payloads/references and create a small new browser handoff using
  original aliases. No source/target deletion, live reset, credential change or
  resume of the cancelled campaign.
- Add bounded 16-chunk/8MiB framed optional-gzip transport, server-computed durable
  reservations and transactional receipts, with no refund or lock reset. Audit/
  copy can process four bounded resources; single-chunk compatibility remains.
- Display receipt-backed phase/bytes/chunks/speed and stable-sample stage ETA,
  start sending after the first missing-page scan, and reconcile stop/error
  receipts. Import login returns only to a fixed allowed admin destination.
  Real hosted import and browser pixel QA remain separate from code/fixture PASS.

# 2026-10-23 - Bounded initial import preparation

- Correct progress display: bounded preflight explicitly retains unknown quota;
  activation-status, final reply and client result use the same fail-closed
  target/budget predicate as actual data visibility. No phase-only enabled claim.

- Preserve verified-capacity mode and add an explicit unknown-capacity attempt
  for the one test Site/owner/manifest. Server-owned persistent admission and
  debit counters include retries and partial/uncertain writes without refund.
- Append two control tables through 0003; preserve old migrations, target owner
  verifier, source records and all integrity/CAS/activation safeguards. A retained
  in-flight/stopped budget keeps company visibility closed even after an active
  marker. No live configuration, paid upgrade, credential change or true upload
  is performed by this source batch. See docs/sites/IMPORT_READINESS.md.

## Sites isolated derivative - inactive root entry

Known inactive GET/HEAD / now has a bilingual, no-store HTML entry with login and
owner-setup links. Database failures and every existing API/business/image gate
retain their refusal. No authentication, schema, secret or platform change.
See [root entry](../docs/sites/ROOT_ENTRY.md) for evidence boundaries.

## Sites isolated derivative - default-off owner setup and pinned Site main

Added the fixed private-test, same-origin, key/expiry/target-pinned first owner
flow with existing scrypt login compatibility and a durable singleton receipt.
The fresh schema appends one table; original migrations/business schema remain.
The main guard retains GitHub/other-target refusal and supports only the exact
registered Site source with reviewed commit/tree, expected remote ancestry and
one-use non-secret execution receipt. Installed hooks, real accounts/secrets,
permissions, source access and publication are not configured by this change.
See [phase twenty-three](../docs/sites/PHASE_TWENTY_THREE_OWNER_SETUP.md).

## Sites isolated derivative - source-only PR CI and history bridge

Joined the private repository's initial README history without rewriting either
root. Replaced CI's unpublished canonical-package execution dependency with
bounded source/history scanning, exact reviewed synthetic classifications and
negative fixtures; retained full types, real-SHA build and applicable synthetic
permissions/import/native isolation tests. No business code, schema, dependency,
true data or platform/security setting changes. See
[CI evidence boundaries](../docs/sites/PHASE_TWENTY_SOURCE_ONLY_CI.md).

## Sites isolated derivative - canonical import and consumed owner storage

Added a bounded recipe-backed normalization view with source/curation pins,
current/history/feedback reference rebuilding, shared-content provenance and full
output audit. Activation now updates consumed record/R2 owner storage through
the resumable immutable-object writer and retains the closed gate until CAS.
Added an explicit fresh-target source projection for the official root-drizzle
packager without rewriting applied migration history or installing dependencies.
See [phase eighteen](../docs/sites/PHASE_EIGHTEEN_NORMALIZED_IMPORT.md) for evidence
boundaries and the remaining parent-controlled platform steps.

## Sites isolated derivative - protected initial import and option type repair

Preserved the sole private test project ID; implemented default-off owner/origin/
target/manifest-pinned import with resumable D1/R2 receipts, incremental semantic
audit, multipart copy, bounded restore and gated activation. Generated a separate
schema-only fresh-target profile without changing legacy migration history.
Explicit numeric option types repair two TS2353 errors. Post-import export keeps
all business objects and excludes only known duplicate internal transfer keys;
unknown layouts refuse. Legacy R2 owner overlay and disabled owner activation
refuse rather than falsely claiming a working login. Latest source-specific
tests/build are separate receipts; no real credential/data/platform action or
acceptance. See [current contract](../docs/sites/PHASE_SEVENTEEN_IMPORT_BUILD.md).

## Sites isolated derivative - source delivery preparation

Added the missing deployment entry with supported portable Sites source workflow,
independent test/formal targets and precise unimplemented import/account steps.
Verified installed helper paths without executing remote operations. Preserve the
main push guard and migration history; a returned main source branch and the
historical empty-singleton INSERT need disposition before hosted publication.
This phase is documentation/source packaging only; existing actual build and
12/12 synthetic compiled-app evidence remain pinned to efaedbd, with no repeated
runtime, true-data conversion or dependency changes. See [deployment](../DEPLOYMENT.md).

## Sites isolated derivative - source-backed local import staging

The importer now reuses verified read-only snapshot chunks without a full staging
payload copy. Four targeted fake-binding cases pass; no runtime, account or real
restore was started. The accepted real R1 conversion remains pinned separately.
See [phase ten](../docs/sites/PHASE_TEN_RUNTIME_SOURCE_PREP.md).

## Sites isolated derivative - selected real R1 local data verified

True curated496 conversion completes with full input/checksum, output readback,
history/account/image/reference audit. JSON batching and a bounded canonical
object path retain safeguards; checked incomplete-prefix reuse avoids overwrites.
Owner-selected inherited E permissions remain unchanged. No SDK, real login,
credentials, Git or platform action. See [phase nine](../docs/sites/PHASE_NINE_TRUE_R1_LOCAL.md).

## Sites isolated derivative - bounded outer ZIP and local integrity audit

Read-only STORE/DEFLATE reader, typed real-header extension and independent output
audit have targeted synthetic evidence. Real archive pin/directory and metadata
pass, but complete real conversion is unexecuted pending the exact new private E
directory security confirmation. Hard-link optimization returned EPERM once and
was removed without retry. No runtime, credentials, Git or platform change. See
[phase eight](../docs/sites/PHASE_EIGHT_LOCAL_R1_CHECKPOINT.md).

## Sites isolated derivative - confirmed R1 member contract

The strict parser connects confirmed database/static/curation metadata to the
existing Snapshot V1 pipeline. Twelve synthetic strict cases and affected
regression suites pass. Unknown/extra/missing/conflicting members refuse; SQL
is never executed. Credential exclusion preserves business identities/roles,
while the local receipt remains authReady:false. No true R1/archive/runtime or
platform acceptance is claimed. See [phase seven](../docs/sites/PHASE_SEVEN_STRICT_R1.md).

## Sites isolated derivative - explicit logical bridge

Explicit logical-member conversion and private image ACL mapping now have
synthetic end-to-end/refusal evidence. Commit presence is enforced before build
preparation, and the unused auth-mode template field is removed; normal account
authentication remains. The true R1 descriptor/outer archive is not accepted.
No real data, verifier, runtime or platform change occurred. See
[phase six](../docs/sites/PHASE_SIX_LOGICAL_BRIDGE.md).

## Sites isolated derivative — snapshot format integration

Large immutable JSON streaming now integrates with mock-verified snapshot export/local restore. Known feedback STORE ZIP and legacy chunked v1 now have complete mock export/transport/local-restore coverage, including shared-history and pack-slot coverage, ZIP record metadata, corruption and interrupted-stage retention. Default DEMO remains closed, hosted account/role boundaries remain, templates have no Site ID, and no live data or credential was moved. See [snapshot formats](../docs/sites/PHASE_FOUR_INTEGRATION.md) and [phase one](../docs/sites/PHASE_ONE.md). Fake-only verification does not qualify runtime publication.

## 2026-10-20 FQC 審核案件連結導覽修正

修正審核報告的異常案件連結只換選取、未離開審核 renderer 造成空白明細。僅此分支走既有例行檢查路由，維持路由權限、原樣品／照片／歷史與所有核准規則。抽碼正反控制與獨立來源核對屬限定證據；修正後 GUI、建置及實際包另行驗證，詳見[品質實作](modules/QUALITY.md)與[交接](../HANDOFF.md)。無資料模型或帳密變更。

## 2026-10-20 FQC 空白環境讀取修正

修正合法空檢具庫阻擋整個FQC頁，以及冷瀏覽器只依本機快取而缺少正式AB產品的問題。保留API失敗／權限／格式錯誤，使用現有正常唯讀入口載入唯一正式AB快照至RAM，維持身分與掛載競態保護；原草稿、審核、角色與CAS規則不變。可攜正反回歸及適用範圍見[品質實作](modules/QUALITY.md)，實際GUI與最終包證據由[交接索引](../HANDOFF.md)定位。沒有資料清理、schema、migration或帳密變更。

## 2026-10-20 Miniflare Undici 精確安全修補候選

以專案 override 將 Miniflare 4.20260515.0 所用 Undici 7.24.8 精確解析為7.30.1，既有 image-size override 保留；SDK／native 本體、儲存格式、角色與審核規則不變。這是專案待驗候選，並非上游相容性承諾。乾淨安裝、13項公開離線 consumer 與4項公開 Miniflare 正向測試有各自限定證據；完整容量、最後ZIP及冷裝仍依當次實測接受。audit 18與lint 2仍FAIL，未放寬檢查或豁免風險。詳見[依賴門](../docs/testing/DEPENDENCY_RELEASE_GATES.md)、[lint 契約](../docs/testing/LINT_CONTRACT_POLICY.md)及[唯一交接入口](../HANDOFF.md)。無業務資料、schema、migration、帳密或權限變更。

## 2026-10-19 建置認證輸出防護

正常 npm build 保留框架原認證與網路防護，子程序輸出改由有容量限制的記憶體捕獲產生固定欄位診斷；原始行、錯誤視窗、認證值及個別值雜湊不進日誌。接入建置後 client 已知認證邊界檢查，缺少／重複結果與捕獲超限皆失敗。新增診斷及入口／掛鉤兩個離線測試，合成正反控制 64 項通過；實際新依賴建置、最終 ZIP 與冷安裝仍需各自證據，不將模擬視為實建通過。詳見[建置認證邊界](../docs/testing/BUILD_AUTH_BOUNDARY.md)。舊編譯包私有保留、禁止分發部署；不把停止服務當撤銷，也未修改員工帳密或正式權限。

## 2026-10-19 借用方法契約與兩項命令列依賴安全修正

三處借用方法改以 Reflect.get 擷取，保留原動態 call／apply、接收端、參數及拒絕行為；TLS 邏輯未改。限定正反控制與獨立源碼核對通過，實際全專案 lint 由五項降為兩項，未關閉規則；Spinner 與 FQC legacy 離頁提醒仍列管，不宣稱原生功能全面通過。

鎖檔僅更新 MCP SDK 1.30.0→1.31.0 與 shadcn 內層 Undici 7.29.1→7.30.1，package.json 及其餘節點保持原樣。官方套件完整性及限定函式對照通過；官方 audit 仍 FAIL19，Miniflare 根部 Undici 風險保留。新版本乾淨安裝、正常建置入口、實際 ZIP 與完整資料驗證尚待取得證據，詳見[發布檢查](../docs/testing/DEPENDENCY_RELEASE_GATES.md)及[HANDOFF](../HANDOFF.md)。本項沒有業務資料、權限、schema 或 migration 變更。

## 2026-10-19 source-map-js 有限範圍安全修補

將 lock 中 source-map-js 由 1.2.1 精確升為 1.2.2，採官方 tarball SRI／SHA1，修補 GHSA-68fv-2mgg-jv7q 的異常 indexed source map offset 資源耗盡風險；只改該節點的 version／resolved／integrity，不更動 SDK/native、其他 lock 節點或 package.json。新增不展開超大映射的離線回歸及[發布檢查](../docs/testing/DEPENDENCY_RELEASE_GATES.md)。已知 indexed 邊界／轉換限制與原失敗測試保留；新安裝、建置、ZIP 及剩餘安全風險分別驗證，未宣稱 audit 或 lint 全通過。無業務資料、角色、schema 或 migration 變更。

## 2026-10-19 FQC 摘要計數與新版 ZIP 冷安裝查驗

修正 FQC 審核摘要前後使用不同計數母體造成的假刪除提示，兩側都排除舊墓碑；不修改業務資料、歷史或審核規則。完整 renderer 7 組、兩檔語法及定向 lint 通過，實作見[品質](modules/QUALITY.md)。

格式工具 oxfmt 固定升至 0.67.0／tinypool 2.1.2，以修補已公告的工具依賴漏洞；lock 僅替換官方解析的 21 個 formatter 節點及根引用，其餘 764 節點與 SDK 不變。這不是完整稽核歸零，實際乾淨安裝、CLI 與依賴讀回需另有收據；未放寬檢查或更換 Cloudflare SDK。

本輪固定使用原 2026-10-14 rev495 私有資料，不混入 QA 或日常資料。舊 42de 首次安裝、f722 完整更新及 17e0 關站證據依程式與依賴差異限定沿用；新版實際 ZIP 的冷安裝須另有收據。IQC UNKNOWN、Master AB HOLD、完整 lint 五項與依賴風險保留；唯一當前狀態與版本依[HANDOFF](../HANDOFF.md)索引，沒有 GitHub 或部署操作。

## 2026-10-18 離線完整快照更新分層驗收與交付待完成

離線更新保留版本／來源相容性、完整實體備份、交易切換及精確恢復守門；正常儲存入口以存活期間互斥保護 SDK／SQLite，未知關閉保持 HOLD。業務格式、SQL schema、原角色／個別權限與首次匯入語意不變。

f722 的完整容量 TEST A→B、同包重複、修改／草稿／pending 拒絕與實體還原、階段匯入失敗恢復及 NEW_ACTIVE 真備份複製恢復已分別取得完整讀回證據；42de 的首次 ZIP 匯入及正常／三 DEMO 登入 GUI 另有窄證據。原 rev495 的 pending／草稿仍應拒絕更新，未清理原業務資料。不能把 TEST 或舊來源結果外推成新版 ZIP 冷安裝通過。

工程來源：17e06098a104…（1,560 檔；`Temp/sol61-i1-u1-execution-root-20261017/current-u1-source-checkpoint-v5.json`），完整容量更新器行為證據另屬 f722。17e0 的啟站程序已將本程序 SIGINT／SIGTERM 清理順序化：先等候既有 Vite／公開資料引擎與 HTTP 關閉及租約釋放，再透過原 EventEmitter 執行原有回呼。原安裝執行環境 Node 24.19.0 的實際正常啟站／關站已通過；七個自有程序全部退出、主程序回傳 0、無強制停止，私有安全檔未變。69 項純時序控制與該檔 lint 0 另有證據。這不證明全部 SDK 私有佇列或舊版原生失敗根因；舊失敗保留。直接證據依唯一索引的 `serialized-signal-normal-root-actual.json`。 配對包只作私有 TEST 保存，不代表正式發布或全站驗收。實際來源／建置清單、程式／資料 ZIP、版本、大小、SHA-256 及另一代理的實際核對結果，以外置 `PAIR-RESULT.json` 與唯一交接索引為準。資料固定為使用者接受的 2026-10-14 rev495，不混入 QA 站或日常3000；新版 ZIP 全新匯入及 Git clone 尚未重跑。

完整 lint 保留原五項診斷與規則，IQC UNKNOWN、Master AB HOLD、實機擱置及 Git clone 未驗等限制保留。操作契約見[快照更新](../docs/local-integration/OFFLINE_SNAPSHOT_UPDATE.md)，當前與歷史證據的版本界線依[HANDOFF](../HANDOFF.md)及其唯一索引。

## 2026-10-17 檢具延遲開窗防護與 FQC 歷史篩選顯示

檢具引用讀取晚到時，核對操作序號、頁面、身分／世代、版本與目前視窗，防止重開已關閉表單、接管其他視窗或重設原編輯基線；重取當前檢具，不改引用等待、照片、CAS 或業務權限。FQC 清單外的歷史回查條件改為可見選項，由正常「全部」解除，避免畫面顯示全部但仍被隱藏條件篩掉。詳見[品質實作](modules/QUALITY.md)。

新增回歸實際 CLI 為 41 案／7 組通過，原續用 9 組與五檔語法通過；定向 lint 保留既有 FQC returnValue 1 診斷。H25 FQC 測試計畫兩端撤回、再送審、不同人核准及真人原生離頁取消已有窄 GUI 證據；新修正原生回歸、新來源建置與正式包依[整合進度](../docs/local-integration/20261014-github-upload.md)逐項接受。沒有 schema、帳號或角色變更，marker 消失原因未證，舊 v1 HOLD 與失敗證據保留。

## 2026-10-17 檢具同步狀態與未修改表單誤判

修正檢具讀取失敗後同步標籤仍顯示已同步，以及含換行的舊名稱在未修改時誤觸關閉確認。僅更新失敗標籤和名稱 dirty 比較基線，保留原始多語名稱、Apply／Save、照片、權限、CAS 與確認規則，詳見[品質實作](modules/QUALITY.md)。受影響九組記憶體回歸及兩檔 lint 通過，fixture 初始化原失敗保留；修後真 GUI、新來源建置與正式包尚待各自驗證，不能沿用18e5建置為新版通過。資料模型無變更。

## 2026-10-17 檢具編輯視窗刪除權限一致性

修正 STAFF 可編輯但無刪除權時，編輯視窗刪除鈕仍啟用的前端缺口；補既有 delete gate，並在入口及等待／確認後重核刪除權。保留引用、來源、雙確認、CAS 與原 API 拒絕規則，詳見[品質實作](modules/QUALITY.md)。新增真產品函式／client 反例與撤權回歸，原18項引用防護保留；修後原生驗收、新來源／建置及交付狀態依[整合進度](../docs/local-integration/20261014-github-upload.md)，不沿用 d98 為修後全面通過。資料模型無變更。

## 2026-10-17 檢具末列避讓與 CommonJS lint 適用性

檢具搜尋結果捲到最底時，末列刪除按鈕會與全站回報浮鈕重疊；只在有浮鈕時為該清單保留76px底部空間，既有視窗82px確認區避讓保留，排序、分頁與刪除／引用防護不變。新原生幾何、操作及裝置接受依[整合進度](../docs/local-integration/20261014-github-upload.md)逐項記錄。H18／H19同身分真離線表單恢復至正常新增／Save／true reload已有窄真GUI證據；內部File identity、全頁與多人未知結果不由此擴稱。

僅對 `**/*.cjs` 調整 `typescript/no-require-imports` 適用性，保留非CJS及所有其他檢查。七檔正反控測證明CJS require不報、非CJS仍報、CJS no-var仍報；完整lint468→5／692files，精確移除463項、0新增、原5診斷不變，仍FAIL exit1。[單一lint政策](../docs/testing/LINT_CONTRACT_POLICY.md)保存契約、舊FAIL及SVG／beforeunload未驗界線。沒有產品JS、API、角色、CAS、審核或資料模型變更；舊build／ZIP不替代新來源驗證。

## 2026-10-17 檢具表單續用與確認區避讓

新增檢具在登入讀取失敗後，可明確重讀並保留未套用文字、群組與照片；重讀核對同身分、權限、版本及同步狀態，保留舊欄位基線與未知結果限制。離頁／返回和延後請求只處理原操作，輸入事件不重畫或干預組字。檢具新增／編輯確認區為全站回報浮鈕預留空間。沒有 API、角色、CAS、審核或資料模型變更。

新增可攜 ESM 回歸入口，實際 CLI 九組與既有18項刪除引用防護通過；完整 lint 仍 FAIL468，與前次完整診斷逐項相同，這次產品／測試檔無診斷。H17 QA 檢具中越文、日期、頻率及照片增改刪各有正常儲存／true reload 證據；新續用／版面不因此改標真 GUI 通過。H17 正常停止仍 late cleanup UNKNOWN，當下自有程序與監聽缺席另證，不混為收尾成功。實作見[品質](modules/QUALITY.md)，來源、建置與交付界線見[整合進度](../docs/local-integration/20261014-github-upload.md)。

## 2026-10-16 欄位原值防護與流程名稱排程

master AB／C／PROCESS、process authoring、equipment、FQC、IQC、IPQC-AB／C 的既有欄位 Apply 帶入並要求原值 guard；過期同欄位拒絕，無關欄位可合併，保留原角色、pending、CAS、operation identity／fingerprint 與成功命令 replay。缺 guard 的新命令會拒絕，屬驗證行為收緊；持久 schema／資料關係未改。共用兩個衝突碼只在顯示出口轉中越文，raw error、unknown、receipt、retry 維持。PROCESS 名稱輸入固定編輯基線，逐次 ACK 才推進；Save 等待完整輸入鏈，Submit 仍只送最後成功儲存快照。

保留欄位 old-value guard、PROCESS repaint 輸入保全與品質 editor 初始路由等最小修正；歷史 renderer 相容 V3 actor／動作／理由，依當頁中越文顯示並保留使用者原文。H13 真畫面補驗正常登入後 BOM 即時投影與共用歷史假空訊息修正。shared-state GET 在原公開期限後，額外接受既有 identity 驗證通過的正常 platform session；原 ADMIN、匿名期限、DEMO、其他身分通道、角色、POST/CAS及審核規則不變。18項 handler／HMAC與既有 auth suite、TypeScript、定向 lint及獨審通過，H14 已限域接受正常 STAFF／RD 登入；指定製程／模具不同人四分支及P0恢復已依各自真收據接受，其他模組／角色／API不由此擴稱。另僅修改製程 review view 入口：等候既有讀取後，以同 client 正常 fresh GET 取得權限／案件，重核 owner、generation、pending 與頁面，失敗維持 HOLD、STAFF false 不升權；23組實際 module／client 記憶體測試及獨審通過，H15同件STAFF deny／RD首次查看可審且無reload workaround、正常196確認與P0核准／true reload已限域通過；其他timing／失敗／換身分情境仍按記憶體與未驗範圍區分。實作見[主資料](modules/MASTER_DATA.md)、[品質](modules/QUALITY.md)及[入口](modules/RUNTIME.md)，各來源驗收與限制集中於[整合進度](../docs/local-integration/20261014-github-upload.md)。未改持久 schema；舊 build／ZIP 不作新來源結果。

## 2026-10-16 隔離還原、有限真 GUI 與兩項顯示修正

原 2cd 來源完成乾淨 npm ci、V5 冷還原及 F 啟動／8 項 HTTP 與兩條私有哨兵檔拒絕讀取；原來源與證據保持不變。65527 真 Chrome 已可進行有限匿名 GUI 觀察；依實際畫面處理入口／播放頁越文與工段 label 混語，以及非全螢幕空播放頁／LIVE 對比。原 FAIL、V1 鄰接選項回歸與後續候選／修後結果分別保留。兩個靜態檔的[實作範圍](modules/RUNTIME.md)與[當前整合證據](../docs/local-integration/20261014-github-upload.md)為準，未改審核、身份、角色、資料模型或 schema；來源持續另建檢查點，不重標原 HTTP。當時正常後台 GUI 登入尚待接手；其後 H6 已經正常 frank 表單登入核對，最新現況見整合進度，完整驗收與最終建置／封裝尚未完成。

## 2026-10-15 上傳證據索引可攜性與員工操作說明

修正兩份驗收 JSON 的512個本機絕對路徑表示，保留所有hash、資料、狀態與原收據，原件在專案外可恢復；[整合進度](../docs/local-integration/20261014-github-upload.md)定義證據路徑基準。補足完整私有快照的安裝順序、ADMIN／正常／DEMO登入區別、後續更新與失敗還原說明。244個純換行差異已由Git真clean證明無有效提交變更，267個內容候選保留原target變更。無產品行為或schema修改；一次直接批准的隔離還原仍遭native參數guard停止，沒有功能或GUI接受。

## 2026-10-15 Canvas 成果整合與精確 lint 契約例外

將已驗證 dd4b 候選的兩個同步 core、CJS facade、內容比對修復、可攜式測試及工程文件備份後整合至開啟 checkout。只對兩個 facade 的四個確切 require specifier 增加 anchored allow，保持 error 與所有其他規則；正反對照 PASS，完整 checkout 仍 FAIL 415（共同來源 411、manifest 外歷史證據四項）。[單一 lint 政策](../docs/testing/LINT_CONTRACT_POLICY.md)保留分類、契約與未驗界線。另明確更正私有還原會新增開發用 ADMIN，不能誤作普通員工。無產品行為、schema、資料或 Git 發布變更；隔離環境尚待直接批准，尚未最終建置／封裝。

## 2026-10-15 第二支同步 Canvas 工具收尾

新增 final-manifest ESM core 並保留同步 CJS facade／空 exports／逐次 helper、spawnSync 及錯誤退出契約。Node 22／24 各補 30 項定向案例，另驗原生 cache／同步錯誤與實際目錄新增後重載；固定 golden／規則及既有有效案例不變。真 exit 1，全 lint 418→415，其他診斷 multiset 不變；兩支同步工具累減 6。方法與限制見[測試說明](../docs/testing/CANVAS_EVIDENCE_TOOLS.md)。資料模型與業務資料無變更；停止額外 lint／重包，把後續重點交回功能驗收。

## 2026-10-15 Canvas task diff：首檔同步 ESM core

保留 canvas-task-diff.cjs 同步入口、空 exports 與逐次 helper 解析，實作移入無頂層業務 IO 的 ESM core；不改寫另外兩個工具或 lint 規則。Node 22.13／24.19 的原生輸出、cache／重載、同步錯誤與回復契約對照通過；兩版各 67 項離線 fixture 通過，Git 使用 stub。全 lint 實查由 421 降至 418，首檔由 5 降至 2；其餘診斷 multiset 不變。載入圖差異與範圍見[測試說明](../docs/testing/CANVAS_EVIDENCE_TOOLS.md)。

封存 4cc417 已另在新副本普通權限離線 build，exit 0／dist 510 檔。該實際 build 屬於 4cc417，不能改標為本次工具／工程文件候選的實際 build。舊來源 ZIP、V5、restore approval 與原工作目錄均未修改；沒有還原、服務、Git 寫入或部署。

## 2026-10-15 Canvas 證據工具：可攜式離線回歸入口

新增單一 Node ESM 入口及相對 synthetic fixture，沿用已驗證的 21 項回歸、8 項固定輸出契約、30 項 IO 與 8 項 native CLI 案例。所有 native 子程序都先載入 Git／網路 stub，並以 child audit 核對指定故障確實觸發，避免環境錯誤造成負向案例誤報成功。支援從其他 cwd 執行及指定持久證據目錄；只有 Node 內建模組，不新增套件或更動 package.json。用法、退出碼及範圍見[測試說明](../docs/testing/CANVAS_EVIDENCE_TOOLS.md)。

本階段只在 b0b4cef 之後的新工作副本整合測試與工程文件，三工具產品碼未變。舊候選、建置、V5 及 restore approval 保持不動；不是產品功能、真 Git、GUI 或還原的新增 PASS。

## 2026-10-15 Canvas 證據工具 V2：Git 失敗判斷與跨檔回復

在新的隔離候選修正三個工具：內容比對依 workspace id 取得 baseline，找不到即停止；兩個 diff 工具拒絕 Git 執行失敗與 status 1 但 stdout 空白，保留合法的 CRLF 警告。兩份報告先完整暫存，以獨佔 lock、備份及 rename 發布；可捕捉的寫入或發布例外會回復舊檔。回復失敗保留 lock／backup 並明確報錯，發布後清理失敗則提示警告。輸出檔以 lstat 檢查，只有 ENOENT 視為不存在；拒絕一般／失效符號連結、目錄及多重 hard link。正常 CLI／JSON 輸出契約保持一致。

驗證：實際 Git 的新 Temp fixture 觀察同檔 exit 0、差異 exit 1、非 repository exit 129、缺少輸入 exit 1 且 stdout 空白。21/21 隔離回歸（重測受影響的 16 項，沿用 SHA 未變的內容工具 5 項）、8/8 輸出位元組／console／require 契約、30/30 IO 故障案例、8/8 Windows synthetic CLI 與三檔語法檢查通過。三檔 lint 仍為 exit 1／12 項既有 CJS 診斷，沒有新增，設定未變；先前全站 FAIL 421 僅沿用紀錄，未宣稱 lint clean。

新候選與來源指紋由 Temp/current-github-upload-tools-candidate-20261015.json 指向；舊 01b904 來源、build、V5 與 restore approval 均保持原始位元組。沒有修改 schema、業務資料、歷史、圖片或產品入口。此次僅完成本機工具候選，未 commit／push／PR／merge／部署或啟動應用程式。回復保證限可捕捉的例外；不保證斷電交易原子性、inode／Windows ACL／ownership metadata 完全相同，也不支援繞過 lock 的其他寫入者。

## 2026-10-15 最低Node相容與三區按鈕驗收

最低 Node22.13 sqlite backup 相容修復及先前引用／設備／Editor／IPQC-C ownership 修正保留。本輪再修正 IQC item／part、FQC item 舊表單跨使用者送出，以及 FQC 多檔部分成功照片未顯示卻被保存；修正範圍限瀏覽器擁有者核對、錯誤顯示與輸入保全，不放寬 server 規則。

14入口有限補驗含品質25、Master/users26、Tooling/AB23個具名 VM 案例；Editor新節點3、IPQC-C2、BOM File/field2、範本照片5、Routine transfer2、Tooling nested form2另有簽章隔離持久化或明列的 callback 證據。範本5含 data-only reorder，並非5案全為 UI caller；Routine2只有 working Apply／stale-preview，不含正式 Save／Submit／Approve。BOM另8事件案例，現版Master入口生命週期為7 checks／13 requests。這些是各自限定場景，不能加總成不同按鈕或整頁 GUI 已通過。詳見[驗收／未驗界限](../docs/local-integration/20261015-button-coverage.json)。資料模型、正式 records、核准／回滾規則未變更；Git／正式發布仍暫停。

## 2026-10-15 收回Spinner API變更與未驗工具遷移

2026-10-15 UTC續修：Spinner本任務新增output包裝、focus／keyboard currentTarget及tabIndex移轉、強制SVG hidden／focusable均撤回，恢復修改前exact SVG bytes；7項element／prop／ref／callback／SSR核對及現行TypeScript PASS，非native DOM接受。112工具遷移中7支既有normalpositive沿用，test-local-backup在清外部backup env、固定owned TMP／SQL／tar／delete防護後，原／新版真正API／SQLite／tar／encryption／backup／restore／failed rollback normal流程各exit0且stdout相同；總共保留8支。其餘104非必要未驗遷移逐SHA備份後恢復原CJS，僅刪本任務生成且無其他Source consumer的core，全部可還原。67cold原收據保留，其中65不是normalacceptance，未強迫跑歷史GUI／缺資料工具。

收斂早期快照421診斷／678 lint files／1533source（416literal require＋1 SVG prefer-tag-over-role＋3dynamic receiver＋1beforeunload deprecated），設定SHA b27badef835862a105b58ad08a924b366fba7ae7fb0bdef7cfee0398b3829db6未改。從20回升是收回未驗遷移與API變更後的誠實警告，不以消除lint擴大重構。三個receiver另補Node22.13／24純memory等價評估；apply/call-bound adapter雖保留普通this／args／return／throw，會提早捕捉method.apply/call，具體custom property變更反例證明非strict等價。保持原每次lookup契約，仍未解屬技術問題，不是需user批准的選擇；scoped candidate type-aware lint缺tsgolint未跑。

沒有Main／schema／正式migration／Git或部署變更；完整V5不變payload/runtime的cold及HTTP證據沿用，新的來源／建置／binding由獨立檔案核對。詳細版本與未驗界線只維護[整合紀錄](../docs/local-integration/20261014-github-upload.md)。

## 2026-10-14 GitHub本機候選持續修復

補正式begin的authoring／tooling隔離生命週期29項，與原八頁124項共153項scoped HTTP；保留來源綁定，無Main假案件。修shared-state非object body回400且無資料異動；FQC／equipment VM/memory、canvas journal及BOM fixture按現行流程補正，逐項失敗與復驗保留。JSON轉字串、排序與unused整理保留runtime契約；React SSR不冒稱GUI。

官方image-size 2.0.2→2.0.4，鎖檔只有該依賴版本變動、原依賴及來源可逐SHA還原，daily／candidate正常圖片四格式四入口各16PASS；漏洞重現／Maincache／罕見格式未驗。20:52最新runtime另23項真HTTP PASS；現行typecheck／四SSR、clean-init／微型Miniflare還原PASS且保留原身份／policy／history。全庫lint23:21 20／782仍FAIL，原規則未降；三組builtin-only sidecar保留公開sync函式反射／getter／cache，Node22.13及24定向PASS。完整新V5真冷還原、24正常signedHTTP與27業務鍵／14原身份／100history事後精確保留PASS。參考圖120unique全覆蓋，5human／2vendor flags保留，不作公開READY；技能可重用修訂僅可審閱草稿、原writer不可用。112個actual-diagnostic工具完成分範圍原／新版對照，另12組定向修正及現行UI-reader fixture修復；未驗GUI仍列未驗。同步guard反射契約FAIL保留原件，6個零診斷fixture遷移已撤回。PR13仍草稿，使用者Git暫停有效；新修正無schema/Main資料變動。詳細來源、證據與未完成項僅維護[整合紀錄](../docs/local-integration/20261014-github-upload.md)。

## 2026-10-14 正常重開後的未同步輸入恢復入口

修自動恢復登入後帳號選單漏掉未同步輸入下載入口，儲存失敗及語言切換亦即時更新，下載時重核owner，中文／越文各自顯示並保留44px單行按鈕。新純合成3035真失ACK後，保全登出、同tab reload、跨帳號隔離、原帳號兩次UI下載完全相同284 bytes通過；最後rev6／POST[200,409]與唯一commit不變。新5項定向及受影響桌面／手機viewport PASS，舊suite不重跑。無schema、Main3000資料／登入、C2C／Git／部署變更。[精確路徑、原FAIL及未驗界線](../docs/local-integration/20261010-permissions-admin.md)。

## 2026-10-14 未知儲存結果改回原值保全

修shared-state在ACK遺失／衝突後改回舊baseline時清掉dirty，導致發送誤報成功的問題。paused／blocked批次保留desired與recovery，沿用CAS及明確確認；不自動重送。新3項直接記憶體情境及必要identity4項PASS，舊功能及rev5 UI不重跑。前版ZIP／build與FAIL保留，新候選另封存對齊；無schema、現有資料／登入／服務、Git／C2C／部署操作。[唯一進度與驗收層級](../docs/local-integration/20261010-permissions-admin.md)。

## 2026-10-14 原merge：BOM清單與唯讀投影／派送可靠性

BOM版本清單改metadata讀取，compact6.3MB→370KB（-94.12%傳輸量），完整動作前才讀案件／權限，未變輪詢不重繪。修流程說明混譯及手機44px頂列；唯讀核准PROCESS鏡像不再排寫入，有master/V3資料時不做legacy啟動補種。修V3派送漏計進出站端點，以及未等伺服器儲存就提示成功。新API/controller10、純讀投影5、dispatch7定向PASS；完整副本495不變，新合成UI核准／派送／正常重開player與實體rev5讀回PASS。不是全站／實體手機／跨機或LCP/INP驗收；既有lint失敗與未驗項保留。最終封存與建置以[同一進度及收據](../docs/local-integration/20261010-permissions-admin.md)為準，59b/e9b只證明各自舊來源。無新schema或日常3000資料／登入、Git、C2C、部署操作。

## 2026-10-13 FQC 文件色彩／草稿照片／不可復原捨棄

3040 文件類型配色統一，草稿照片可移除並保存重開驗證，缺照片仍擋送審；移除已捨棄顯示及復原入口，後端亦拒絕。新增 10 筆未安排 DEMO 保留，專用照片驗收草稿 COR-0048 未送審；原文件 flow／案件／工作保全。六組定向檢查 PASS，桌面中越文及鍵盤焦點已核；390px 全域選單遮擋、3050 缺檔造成全庫型別失敗及既有 lint 問題如實保留。無 schema、3000、埠或部署變更。[同一验收與證據](../docs/routine-fqc/20261013-colors-photos-discard.md)。

## 2026-10-13 最後放棄事後驗證

隔離3035由使用者按原生確定放棄合成角色說明，代理核對dialog關閉、重開原值及持久修訂33/wf26未變，分項PASS；沒有程式、權限、憑證或資料模型變更。代理自動native工具仍受句柄／網址辨識限制，不冒稱全自動驗收。續接排程已停用、原生控制歸還；[結果與分工](../docs/local-integration/20261010-permissions-admin.md)。

## 2026-10-13 隔離權限補驗與總覽混語

直接合成登入授權已收到；ADMIN既有分項、primary越文搜尋與STAFF本人／管理限制補驗通過，越文BOM下階像素已補。總覽補「尚未發送產品」完整越文、即時標籤及不限定早晨的標題，cache dashboard8；不改業務資料、權限或API。原生未儲存確認保留輸入通過，最後放棄受工具提示競爭影響尚未通過。[同一進度與版本界線](../docs/local-integration/20261010-permissions-admin.md)。

## 2026-10-13 BOM 真實報表閉環與權限介面修正

追加角色dialog搜尋排除：新production-handler案例先FAIL後PASS，姓名／角色／權限真正變更仍有取消／Escape保護；user舊已載入頁提示另列未核，不混稱回歸或browser PASS。登入頁中越文標題／說明、英文章節標籤與中文「工段」誤字修正，新隔離頁ZH／VI桌面限定驗證；完整角色與本人／他人browser互動待具體合成登入直接批准。Main保全獨立9/9 PASS，不重做、不上傳；[同一進度](../docs/local-integration/20261010-permissions-admin.md)。

新版1338來源私有ZIP／CRC／解壓逐SHA及Dot7/7通過；另一新Temp乾淨来源＋既有依賴build exit0、509outputs／18.58MB、Dot11/11通過。不是npm ci、新機或真資料啟動驗收；未複製business DB/session、未網路／開服務／登入／Git／發布。包保持生成時文件版本，後續階段紀錄另補、不回填。新舊翻譯lint同29项既有FAIL及剩餘browser／同步／手機界線見同一進度表。

停機marker PID被重用為瀏覽器的誤擋已补程序建立時間、entry與data-root/runtime證據；真正服務／metadata失敗／新PID／未知worker仍拒絕。20項合成與真正OS stop gate通過，Main marker／程序未動。早期私有複製拒絕收據保留；使用者在本任務直接授權後，日常3000完整物理資料唯讀保全及新Temp還原通過，2,380檔／8.17GB及rev495所有資料表精確保留。原資料、登入與分頁不改寫，不上傳或發布；結果及未測界線見[同一驗收紀錄](../docs/local-integration/20261010-permissions-admin.md)。

補SQLite Windows長路徑開啟，實際268字元stage原ERR14與338字元回歸採證；撤銷／feature還原閘門保留。3035舊rev27真fixture53檔／1.625GB／25歷史精確還原通過，另新六合成帳號工作副本CLI移轉與冪等27→28→28、8業務鍵／ID／hash／25歷史／35immutable blobs保留。真Main／14帳號未移轉，舊353f程式包保留，長path修正後的新source清單／包另外生成。

3035真實大／少報表副本正常匯入、保存重開及完整發回／再送／核准／撤回通過，354主件6128列、原位置與正式投影保留；誤建合成AB空草稿先備份後精準CAS復原。修正零差異匯入假未儲存、權限搜尋假dirty、窄版回報浮鈕遮確認及越文按鈕高度；protected啟動不再跑legacy seed。舊頁工具逾時與專用UI runtime初始化失敗均未取得提示像素，UI补驗擱置；C2C已依指示取消。本輪改補actual隔離API的合成primary／ADMIN／普通身分投影，33→33無資料變動；網站備份补排除`.dev.vars*`並保留程式／D1／R2／圖片，定向archive測試PASS。dirty source另完成私有程式ZIP／解壓完整性；日常3000與登入未改寫，無schema／Git發布。[驗證与限制](../docs/local-integration/20261010-permissions-admin.md)。

## 2026-10-12 FQC樣品與複測顯示

依14項回饋改為單列單樣品、同項不重複、固定原樣品；移除兩種再測按鈕，草稿照片可移除，展開狀態保留。新增RTS／COR識別，既有編號與正式歷史不回寫。[驗證及限制](../docs/routine-fqc/20261012-sample-feedback.md)。

## 2026-10-12 BOM 增量保存、有效授權與輪詢

BOM 用語意摘要保存、保留缺列／引用、配對state revision快徑及正確未儲存／413標記；相對層級僅顯示。ADMIN模板更新只撤銷有效權限真正變更的帳號session，主要管理員及metadata變更不登出。製程待審數不採過期legacy數。3035實際BOM完整送審／發回／再送審／核准／撤回及持久保全通過，3032真client只讀輪詢中位數約450–472ms降至54–57ms；不代表初讀或整頁效能驗收。真實3000输入保全尚待新匯出證據，未動其資料／登入；無schema migration／commit／push／merge／部署。[最新結果与未測界線](../docs/local-integration/20261010-permissions-admin.md)。

## 2026-10-10 權限／BOM／製程候選與保全

新增專用帳號權限API與共用151格、Frank/peer/self/DEMO保護、原密碼相容＋明確移轉/復原工具、response epoch fence與前世代输入保全。BOM穩定composition查詢、完整後代索引與品名/用量強調；製程固定案件審核整合。14帳號獨立舊backend逐格、CAS/冪等/rollback/recovery、workerd、feedback checkbox與routine gate定向PASS；真实帳號未移轉。3032固定8852c696…交Dot UI，lint有小項待checkpoint；實體手機/原生IME/CLI實體端到端等限制見[收據](../docs/local-integration/20261010-permissions-admin.md)。沒有commit/push/merge/部署。

## 2026-10-10 BOM 離頁最小修復

依實際欄位差異判定離頁，阻止未套用匯入保存舊內容；保存未知結果保護保留。函式／API 定向 PASS，瀏覽器部分與未完驗證見[檢查點](../docs/local-integration/20261010-bom-navigation.md)。未修改日常業務資料。

## 2026-10-10 統一主資料審核（最新）

統一主資料 pending／history 清單與 BOM 審核操作；修正資料頁誤開報表、路由與選案，保留撤回歷史、角色及競態防護。12 組隔離動作與雙語桌機／390px 驗證通過，真實案件未操作。 [完整驗證](../docs/local-integration/20261010-unified-master-review.md)。

## 2026-10-10 中越文與版本確認平台

本機 UI 整理、回報競態修复、BOM 輪詢與主資料案件入口、製程固定案件頁、差異／歷史延遲載入；雙帳號合成驗證通過，未發布。範圍、測量與未完成驗證見[報告](../docs/local-integration/20261010-ui-language-review.md)。

## 2026-10-10 BOM Digiwin 與 V3 草稿

新增十欄原檔解析、原始層級與occurrence路徑、欄位／結構比對、四頁籤樹圖及精簡匯出，沿既有核心接入BOM草稿與審核。A/B分母與C欄位限制、歷史檢視、canonical/一般寫入保護同步調整。日常原25鍵及回報表不變，新11/227真實案件於revision455待人工審核，未生效。原檔零差異、備份／獨立復原與定向測試PASS；兩项舊回歸FAIL與未測項見[交付](../docs/local-integration/20261010-bom-rebuild.md)。無SQL migration或Git／遠端發布。

## 2026-10-09 日常3000增量整合與Local復原保障

明確Local migration/功能設定、較新登出撤銷聯集還原、staging驗證先於切換、回報歷史防倒退；真實3020與日常資料按穩定ID整合，歷史分歧另留版本。修正390手機作業項目網格水平溢出。日常450→451、來源3020不改、無Git或遠端發布。正常啟動後25鍵／196媒體／原歷史與API讀回通過。收尾拒絕還原舊設定關閉撤銷檢查，補回adoption附加檔案還原，隔離真實簽章函式重播與回報歷史保護PASS。續修auth欄位SQL投影及原始型別拒絕、點擊並行授權與資產、defer注入、隔離route啟動編譯；原129MB/90s完整paint最終273/57/58ms，全部36連續LCP樣本中位-0.55%，48樣本含分組+1.21%。隔離API/保存/登入重啟/回報ZIP等通過；原效能FAIL、輪次波動、正式INP與實機未測保留，見[報告](../docs/local-integration/20261009-3020-to-3000.md)。

## 2026-10-09 作業七項標註、登入撤銷與安全交接

共用／產品專用作業三欄、產品選擇標題、緊湊清單與卡片摘要完成；歷史關聯／舊說明保留並改可讀收合。原3020 348不變，合成Save45精確驗證。登入撤銷opt-in與完整checkpoint讀取修正已實作，API與private COPY定向驗證通過；真正restart-replay協調FAIL、同負載完整開啟／手機未完成，保留證據。最新服務8500、primary348／synthetic45；沒有日常3000寫入、其他port／Git發布，依接手協調停止新增修改。[標註](../docs/ipqc-reference/20261009-work-items.md)、[登入](../docs/ipqc-reference/20261009-session-revocation.md)、[交接界線](../docs/web-feedback/20261009-integration.md)。

## 2026-10-09 網頁回報彈窗避讓與獨立驗收

小幫手於原native dialog內依tablist／footer幾何避讓，收合清理ResizeObserver，保留原取消與確認。新增分段效能診斷；試驗的先顯示私有草稿快取已撤回。續驗入口可立即輸入新文字，待新鮮登入驗證與JS/CSS就緒後才讀取／合併私人草稿，保留中文組字、图片、原起始頁及pending收據；9項隔離測試通過，同負載UI重驗待協調。獨立API／定位／ZIP／適用IQC與IPQC回歸通過；負載開啟仍超300ms，正式INP等未驗證，原畫布及業務資料不變。[獨立驗收](../docs/web-feedback/20261009-independent-acceptance.md)。

## 2026-10-09 網頁問題回報小幫手 V1

3020 opt-in 小幫手、帳號隔離的附件草稿、原位置攔截、公開案件／私人管理／immutable 交接 ZIP 已實作；独立資料列 CAS 與原圖權限，不混入製程共享草稿。大型狀態權限讀取改 revision 核驗快取，保留登入與變更即時失效；原 dialog top-layer、語言更新與失效定位已補驗。正式資料庫、3000／其他隔離服务与 Git 發布未操作。完整逐項結果及容量／效能／實體手機限制見 [交付](../docs/web-feedback/20261009-implementation.md)。

## 2026-10-08 製程畫布首屏載入

主資料 render 與待補／歷史讀取分離；bootstrap 在画布模組註冊後等待主資料再揭開。保留權限及並行編輯，加入延遲／失敗／跨帳號回歸。[證據](../docs/ipqc-reference/20261008-editor-startup.md)。

## 2026-10-08 FQC分類定位、計畫入口與原樣品多次測試

核准計畫明示報告建立狀態與接續入口；文件／案件／工作分框，分類按鈕附數量並只捲左清單，進度切換保留頁面位置。改善內容與複測文件同次CAS寫入。樣品可跨列重測，新增空白結果；同份報告任一失敗不被合格列抵銷，正式快照及固定原樣品保留。隔離3040增量加入10個未安排DEMO，保留原資料與使用者後續操作；無schema／migration／發布。[測試與界線](../docs/routine-fqc/20261008-plans-groups.md)。

## 2026-10-08 畫布本機編輯與手動整批同步

已接上獨立canvas journal、自動整理、復原／重做、固定批次guarded同步及Save前同步確認。3020原資料revision327保留，合成驗收使用同服務localhost。未操作3000/3030、未commit/push/merge/deploy。驗收及未完成項目以[本機畫布報告](../docs/ipqc-reference/20261008-canvas-local.md)為準；不沿用舊報告的全數PASS。ChatGPT connector仍MCP -32603，複審未完成，未改共享C2C指標。

## 2026-10-08 FQC複測狀態、收回草稿與清單標記

異常案件顯示已有複測與編號，未送審可確認收回並留歷史；已有後續申請、未記改善、待審及正式文件的下一步就近明示。統計與不合格快捷改同色標記及再次取消，其他資料保留；移除異常清單錯用的文件審核數量。前端沿用現有API／權限／CAS，未新增持久欄位。[隔離命令、UI與剩餘限制](../docs/routine-fqc/20261008-actions.md)。

## 2026-10-08 製程拖曳、預覽拉線與背景同步

整理改為僅重算連線，座標由使用者手動定位；移除自動避讓搬動。手勢與位置寫入延後render，poll去重及讀取不鎖編輯，純metadata不重畫。端點雙向預覽、合法綠線及點線確認刪除；保留CAS、BOM、權限及手動儲存。原3020 revision303／13鍵不變，無schema或其他服務修改。[驗證、限制與回復](../docs/ipqc-reference/20261008-editor-gestures.md)。

## 2026-10-08 FQC 清單進度與複測操作修復

桌機選取保持捲軸；文件明示階段、下一步、RPT/DSP/WVR與目前選取。草稿未送審快捷及置頂、計畫接續同系譜草稿、原樣品名稱／唯讀歷史／建立本次列、Routine專用緊湊版本卡與三色區塊。前端沿用既有資料与寫入規則，未修改使用者既有文件、未新增欄位或部署。[驗收及限制](../docs/routine-fqc/20261008-navigation.md)。

## 2026-10-08 畫布走線、回應與機器照片修復

V3直接渲染新工作區，減少舊畫布計算；動態尺寸避讓、直線優先路由、快取、機器來源照片、套用待補非同步與畫布鎖定狀態更新。3020大快照隔離服務新增序列處理與磁碟恢復快照。原資料292保全；[驗證及限制](../docs/ipqc-reference/20261008-editor-feedback.md)。

## 2026-10-08 製程編輯台畫布與 BOM 選取

3020 以原 revision262 延續：單工段橫向切換、可讀摘要卡片、2／6／7 頁、共用與產品補充作業、機器來源、正交整理與復原、全工段 BOM 唯一占用及 CAS 保護。原3020資料逐鍵不變；新操作均在同3020獨立 localhost 合成副本或記憶體 handler 測試。沒有本輪 commit／部署。狀態 EXECUTED，獨立複審與未測界線見 [驗收報告](../docs/ipqc-reference/20261008-process-editor.md)。

## 2026-10-08 群組路線與畫布保留

群組最大路線、產品例外直顯與換類別保留路徑；畫布隱藏工段不刪內容，輪詢競態及捲動保留。僅本機程式提交，未發布。見 [範圍與驗證](../docs/ipqc-reference/20261008-local-commit.md)。

# PROCESS OS — 重要變更入口

2026-10-08 IPQC 接續：兩筆 C/PVC 產品移至 INOX 且保留路徑；移除產品查看路線，畫布依核准最大路線顯示、隱藏工段完整保留。3020 正常整份 C 自審核准與 37 項定向測試 PASS；複審因唯讀連線 -32603 暫阻。[報告](../docs/ipqc-reference/20261008-group-route-canvas.md)。

2026-10-07 群組最大路線：以全部產品工段聯集取代眾數建議，保留產品先後關係並提示順序衝突；AB/C 例外路徑直接顯示，新增／修改產品可套用預設，取消不寫入。保留手動預設、原路線及原子／並行保護。[本輪報告](../docs/ipqc-reference/20261007-group-routes-max.md)。

2026-10-07 例行 FQC 第二輪操作改善：可復原捨棄草稿／無相依正式計畫、同一計畫更正版接續原報告、分開計畫與報告分類、版本確認平台新增例行檢查四入口、無理由送審／撤回／核准與固定案件自審勾選、必要照片與樣品修改導引。保留所有原3040使用者紀錄，不回填日常資料；[逐項验收與證據](../docs/routine-fqc/20261007-operations.md)。

## 2026-10-07 群組路線與工段连動

新增AB/C群組預設路線及產品例外，核准後投影畫布／IPQC；修正跨線同名群組、流程預設頁籤、全scope輪詢及重繪捲動。3020真實UI及原子／並行保護定向PASS；日常資料未改。本輪保留既有Routine FQC與模具工作。[驗收／未測界線](../docs/ipqc-reference/20261007-group-routes.md)。

2026-10-07 Routine FQC操作回饋：完整FQC後台分類與時間項目分開、三級連動與历史回查、同欄結果／鎖定原因／下一步、批次勾選與多人同步清理；後台每半年half_yearly可正常排程。3040四項未安排手動演練及定向PASS／NOT_RUN見 [回饋報告](../docs/routine-fqc/20261007-feedback.md)。原日常資料保留、起始日未設。

2026-10-07 模具 V12 最終銜接與 3030 退役：新增精確目標摘要／CAS 與完整歷史後繼保護，正常 Local ADMIN API dry-run／備份後接續原 3000 revision 449→450；366 筆、239 原圖、38 IQC 引用、12 版本與6案件延續，只改模具 pointer。3030 已停止且原 runtime 封存，舊腳本拒絕退役環境，未來另建新隔離基準。22 定向測試及型別檢查通過；收據、備份、驗證與界線見 [退役報告](../docs/tooling/20261007-retirement.md)。未 commit/push/Git merge/部署。

2026-10-07 例行 FQC 第二輪複審：無法測試保留逐份應複測義務而不偽造實測樣品；正式報告／複測／補測計畫／免做／處置更正保留案件連結與歷史，已結案報告更正需重新確認。真實3040補測、手機與匯出及核心回歸見 [驗收報告](../docs/routine-fqc/20261007-acceptance.md#第二輪獨立複審修正)。

2026-10-07 例行 FQC V2：四入口、按項目期別排程、涵蓋產品／逐項實測樣品分離、真實照片必要驗證、每文件共享草稿、計畫／報告／免做／處置審核、改善複測後明確結案、歷史與正式匯出。3040實體隔離驗收與日常資料保全、備份及增量啟用結果見 [驗收報告](../docs/routine-fqc/20261007-acceptance.md)；[正式規格](../docs/specs/current/ROUTINE_FQC.md)為V2唯一需求來源。保留並行模具／IPQC／整份文稿工作，日常起始日未設定。

2026-10-07 模具完整流程：修復普通身分讀取／媒體／歷史權限、新移轉唯讀來源、更正原紀錄帶入、歷史人員／時間／版本與不明目的保留已知位置；IQC 正式來源穩定 ID、停用／移除留存及來源詳情返回。保持 VersionDraftUI 與手動 Save 後 Submit 最後快照。3031 正常登入隔離驗證 16 組、定向 handler 21 組通過；3030 實際 V4 模組撤回、V6 平台撤回、整份 V8 明確 ADMIN 自審核准。備份／CAS 後只銜接模具控制與 239 原圖到原 3000 revision 447→448，366 筆與完整歷史延續，其他模組 pointer 未變。尚待補及未測界線見 [完整驗收](../docs/tooling/20261007-flow-acceptance.md)。未 commit/push/merge/部署。

2026-10-07 整份文稿：AB 單一原子案件／全群組鎖定與投影；一般員工模組存取與 ADMIN 跨帳號處理一致；FQC／IQC／檢具／主資料／製程使用頁內理由及明確自審。修正舊案件覆蓋有效版本、錯誤權限提示與模具 Submit 隱性儲存。模具後續以最後成功手動 Save 送審，覆蓋下方較早的送審自動 Save 描述。3000 Windows 文件監看 EBUSY 改排除 docs。使用者指定 demo-admin，經備份後正常核准日常 AB 全24群組與 C V8，依授權清除111…測試資料，原製程分配及其他品質資料保留；實際版本、隔離與日常證據、回復與未測界線見 [報告](../docs/ipqc-reference/20261007-whole-module-progress.md)。

2026-10-07 模具 16 項頁面批註：查看／修改／刪除分開、單語控制、基本頁照片與位置、五種檢查頻率、IQC 所選縮圖；送審先儲存全模組已套用共同修改。移轉先選新增／更正，待審與核准歷史保持鎖定。品質六模組確認總覽及歷史收折沿用原權限。測試、3030 環境及剩餘項目見 [介面驗收](../docs/tooling/20261007-ui-acceptance.md)。未提交、未合回 3000。

2026-10-07 接續驗收：IPQC 藍色占用卡片實際畫面、FQC／IQC／檢具實際 handler 送審與自審補測 PASS；僅新增隔離測試與證據，未改 production 程式或日常資料。見 [驗收紀錄](../docs/ipqc-reference/20261007-continuation.md)。

2026-10-06 review5：IPQC 狀態色卡／單語介面、C/INOX 跨線空工段修復、AB 全群組 Save/Submit、共同待補及授權自審政策；本機隔離證據見 [review5](../docs/ipqc-reference/20261006-review5.md)。

本檔只記重要變更，不替代現行規格、進度或驗收報告。

## 2026-10-07 — 模具設備與 3030 未核准草稿（未提交）

- 新增模具設備 API／資料模型、同頁 Danh mục、六頁器具編輯、原圖與已核准 IQC 引用、新移轉紀錄；復用 VersionDraftUI／品質樣式、共享草稿與版本確認平台。
- 依唯一 20261006 Excel dry-run／備份後匯入 366 筆至 3030，未送審核准；239 原圖完整核對，5 張照片與 19 筆 IQC 對應仍待識別。原 3000 資料未改。
- 修復新 prepared model 未登記資料鍵而重讀遺失；整庫還原納入模具待審鎖。保留並行工作，模具自審／無變更限制在自身 adapter 維持。詳見 [驗收與剩餘項目](../docs/tooling/20261006-acceptance.md)。

## 2026-10-06 — IPQC 瀏覽器操作與收折修復（第 4 輪，未提交）

- 以頁面內視窗修復內建瀏覽器不支援 `prompt()` 導致的發回／撤回失敗；AB 審核錯誤顯示於版本確認平台，固定案件與取消捲動保留。
- ADMIN 全環境自送自審沿用後端明確確認與稽核；3020 修正強制員工 `a` 的測試身分，採專屬隔離 cookie，保留當前完整草稿／歷史／收據。
- IPQC 項目與審核內容收折；占用、未核准來源、未選產品分別解釋並提供處理入口。見 [review4](../docs/ipqc-reference/20261006-review4.md)。

## 2026-10-06 — IPQC 最新送審政策、AB 儲存與 C 撤回（未提交）

- 三項明確分類待補不阻擋 AB/C 送審與核准；保留標準、非法格式、引用、角色、CAS、待審與無實質修改限制。V3、legacy API 與前端同步。
- AB 修復舊失效產品關聯使無關修改也無法保存的問題；保留舊關聯待明確修正，失敗保留彈窗輸入及錯誤。C 版本確認平台增加獨立撤回入口。
- 3020/3021 測試統一到 3020，原狀態先保全，以 3020 為延續副本。經明確授權，以正常隔離送審／核准實測 AB/C 全流程及反向引用；3000 僅確認程式更新，沒有代核准。见 [review3](../docs/ipqc-reference/20261006-review3.md)。

## 2026-10-06 — 流程 IPQC 分配與反向引用（前兩輪歷史）

- 第 2 輪審查修正：日常引用限 working／pending／active，歷史明確分頁且沿用權限；revision 相同不讀製程快照。來源與引用成功／失敗皆防止舊帳號及舊請求回寫。日誌、截圖與保全 diff 已移入專案供獨立讀取。見 [修正驗收](../docs/ipqc-reference/20261006-review2.md)。
- 既有流程彈窗新增基本資料／IPQC 分頁，AB／C 核准項目按穩定 ID 分配；V3 與 legacy 寫入均防重複，失效關聯保留，未分配只列待補。
- AB／C 卡片與查看／修改視窗在頻率下顯示真實已保存引用；C 單欄順序及頻率名稱更新。僅隱藏指定預設流程媒體，保留舊文字、原媒體及共享草稿機制。
- 實際來源 revision 409 的唯讀副本用於隔離驗收。C 完整來源與多人競爭已驗證；AB 無已核准來源，不自行核准。詳細結果見 [驗收紀錄](../docs/ipqc-reference/20261006-acceptance.md)。未 commit、push、merge 或部署。

## 2026-10-05 — 本機V3檢查點與既有修復分支整合

- `b2b1f6b`保全目前V3程式、測試與整理後規格；原始表格、截圖、匯入報告、Local資料及備份保留本機，不納入本次提交。
- 整合`codex/hotfix-shared-state-memory-20260928`，補入byte snapshot傳輸、legacy安全revision重試後的stale-key保護、儲存錯誤雙語提示及CI回歸；保留現行V3帳號隔離、CAS備份與digest照片重用。PR #11個人草稿依現行規格不合入。
- 隔離通過：snapshot round trip／引用備份、照片還原與媒體API、legacy容量／重試／競爭、帳號隔離、stale-key已排隊與後續寫入拒絕、V3 authoring、實際瀏覽器儲存競爭及1366／390中越提示。未全面重跑T01–T45；無真實業務寫入、push或部署。

## 2026-10-05 — 文件分工整理

- 精簡AGENTS、建立正式規格與全文件索引；依模組拆分AI_CONTEXT及資料欄位路由，保留整理前未提交文件內容與歷史證據。
- 明訂單一共享草稿、製程待補放寬及其安全邊界；需求／實作／實測分開，沒有功能、資料、schema、migration或release變更。
- 文件驗證結果見[索引](../docs/DOCUMENTATION_INDEX.md)，當前交接見[HANDOFF](../HANDOFF.md)。

## 截至2026-10-03的歷史

完整原紀錄（含本次開始前未提交更新）保留於[歷史CHANGELOG](../docs/archive/CHANGELOG_THROUGH_20261003.md)。原文的PASS、Localrevision、branch及release只屬當時環境；不作新checkout或本次驗收證明。
## 2026-10-08 畫布緊密排版與走線再優化

消除進站後額外500px空欄，雙向分支排序及緊密中心對齊；依畫面位置分配端點與折線通道。5/10/15中越文幾何、3020合成UI整理/復原/重做及資料保全見[報告](../docs/ipqc-reference/20261008-canvas-routing-compact.md)。不改拓撲或同步規則，未操作3000、提交或部署。
## Sites isolated derivative - build/runtime evidence and source handoff

Build prerequisite refused the unset reviewed derivative commit before compiler
startup. A distinct synthetic-only native Workers operation failed with
ERR_RUNTIME_FAILURE before cases, separately from old stopped C1/observer actions.
Nested private-source boundaries now have 4 fake checks; affected security checks
18 PASS and scoped types have zero diagnostics. Data/schema/lock are unchanged.
The source allowlist and staged/resumable hosted-import design are preparation,
not a build, real login or platform PASS. See
[phase eleven](../docs/sites/PHASE_ELEVEN_RUNTIME_HANDOFF.md).

## Sites derivative - pinned dependencies and native compatibility evidence

Installed unchanged lock (567 packages), with no lifecycle/Git writes. Native
socketless Worker basics and existing password/HMAC source pass 1 + 4 cases.
Native listener readiness and Node loopback EACCES narrow the remaining runtime
failure; no network-permission bypass. Full types are zero after replacing the
missing bundled IQC legacy import source with an explicitly pinned private read
(5 fake cases); its real source remains unconfigured. Normal IQC data flows and
true R1 remain unchanged. See [phase twelve](../docs/sites/PHASE_TWELVE_PINNED_NATIVE_DIAGNOSTICS.md).

## Sites derivative - offline native probe configuration repaired

Use the supported deny-all outbound callback in active Miniflare probes; the old
native network-service object reproduced a host-specific startup crash. Node
outbound guard remains; native GET/POST denial sentinel verifies zero connections.
Shared guard 3 and full D1/R2/password/HMAC 8 PASS. Compiled application development
HTTP fixture 12 PASS on the retained deb0e90 build; fresh-version receipts remain
separately pinned. No production authentication/data model or dependency change.
See [phase fourteen](../docs/sites/PHASE_FOURTEEN_OFFLINE_RUNTIME_FIX.md).

## Sites isolated derivative - post-login pending import and recipe upload client

The legacy bootstrap now recognizes only a 503 JSON IMPORT_TARGET_NOT_ACTIVE
response, shows a bilingual pending-import view and makes no private-script
preload or execution requests. Other auth, server and network failures retain
their prior error path. Drafts/recovery and server authorization remain intact.

Added a transport-neutral recipe upload controller, explicit data-write/capacity
gates, bounded checksummed chunks, paged resume, lost-ack reconciliation and CAS
activation orchestration. Transfer status now exposes its existing ledger version
for correct resume. The read-only CLI reuses completed normalization receipts;
no full snapshot copy, dependency, schema, credential or live data changes.
An owner/platform/admin/export-only import page supplies same-origin browser
requests. A new exclusive local handoff writer copies only <=16 MiB of replay
chunks and aliases the remaining original files. It does not read cookies or
request a new password. Unknown capacity also blocks server-side begin. Only
synthetic handoff files were created; actual file selection/upload remain pending.
See [import readiness](../docs/sites/IMPORT_READINESS.md) for remaining supported
authentication, capacity/fee and real-transfer prerequisites.
# 2026-10-23 - Cancelled campaign fencing preparation

- Archive a specifically approved receiving campaign and isolate its namespace;
  retain old staging/receipts and original owner credentials. Atomic counter/policy
  comparison fences late writers before switching a new active pointer/budget.
- Add lost-batch-ACK, late-provider completion, concurrent retirement and paged
  inventory tests. Normal owner/same-origin authorization remains required.
- New dataset activation waits for the user's current3000 parity requirement;
  the operational R1 view is historical input, not proof of current live parity.
# 2026-10-23 Independent Sites photo uploads

Use one bounded, lossless PNG optimizer across six existing photo PUT routes,
preserving dimensions, pixel samples, metadata and existing authorization.
Non-PNG and special layouts keep original bytes; no schema/data migration.
See [photo policy](../docs/sites/PHOTO_UPLOAD.md) for limits and test boundaries.


### 2026-10-27 — isolated authoring Save / advisory inspection candidate

- Release Save operation busy only after acknowledged/adopted success; run advisory
  inspection separately with honest pending/failure status and current-snapshot Submit gate.
- Coalesce same-scope background inspection, fence late scope/identity replies and
  retain explicit retry rather than silent polling retries.
- Distinguish a newly admitted in-flight Save recovery record from settled unknown
  failure without altering transport storage, navigation, backend validation or deadlines.
- Add focused deferred-transport regression, exact cache expectation and CI command.
  This entry is local candidate documentation, not publication/native acceptance.

### 2026-10-30 — AB/C 完整按鈕補驗與 FQC 切頁草稿層級修正

- 使用同一合成 fixture 比較 main 與候選的 AB/C 操作；補驗歷史、未知結果恢復、多人與跨模組切頁。
- 修正 FQC 切頁 adapter 讀取 `libraries.fqc.workflow`，更新單一資源版本與回歸測試。
- GitHub、PR 與後續整合由使用者指定 dot 處理；本輪只保留本地程式與證據，未發布。

## 2026-11-10 — Account status/alert and exact cache source composition

Fix pending account reads being announced as errors and prematurely satisfying the role fixture's error wait. Preserve the unchanged role test and UNKNOWN protections. Compose a pinned account cache inverse ahead of the unchanged background proof instead of changing historical hashes. [CI root causes](../docs/acceptance/account-permissions-20261110.md#local-safety-ci-follow-up-status-regions-and-composed-source-evidence).

<!-- Retained #104 source checkpoint; historical, not current joint acceptance. -->

## 2026-11-12：#104 靜默導航重用 #103 已完成修正

cb12823 的 Local safety run 43126874931／job130881088426：1–35 通過，第36步實際製程 lifecycle 在第一輪 silent-navigation-stage 等待30秒失敗；Begin、local-layout、local-apply及Save已通過，pageErrors為空。不是已修的 Begin access epoch 競態。來源 controller 在 abandon 租約回傳前 refreshRecovery 重繪 editor，改變 history display epoch，後續既有工段 guard 拒絕目標切換。

選擇性重用 #103 固定 c92c43b46f3a7f35494efdbc5b3147be37f7e9ac 的 process-authoring-v3.js 修正與 canvas-silent-handoff 36案例：先完成 checked handoff／釋放租約，只有取消且來源 owner、identity、epoch、delivery、generation、view 權限及原 DOM root 仍有效才刷新來源；成功切換不重刷已替換的頁。修前4過32失敗，修後36全過，涵蓋中越文、inline/records、取消／換帳號／epoch／delivery／reload／generation／歷史選取，保持零工作流程POST及合成資料列不變。

#104 共用 client 的既有 Begin 修正與21個三種 runtime 收據案例保持原樣。#103 共用 client 的另三處差異為 routine-FQC departure/history 路由，以及只用於 AB/C master Save 的內容等價比較；不屬本次 process-authoring 失敗路徑，留在 #103，沒有整包覆寫。原 UNKNOWN32 未解決、未重送；新差異以已公開 #103 來源與本 PR 固定 predecessor 8eff928e 的26項精確逆向獨立驗證。

製程編輯程式快取標籤更新為20261112-silent-handoff1，兩個既有 fixture 仍逐字要求版本及單次載入。原 Windows lifecycle／30秒／五循環／防額外POST斷言未改，另在較早的獨立原生job執行同一原始 process-draft-lifecycle-browser runner。

集中本機驗證：導航／Begin292、畫布493、後續 lifecycle source184、精確來源127、handoff36案例通過；lint與完整非增量 TypeScript通過。第37／48及45／50 source、51合成檢查通過；16個後段原生入口語法通過但未執行。FQC source17通過；誤用篩選曾令已知原生Worker oracle被額外網路拒絕攔下，原失敗保留，該案例未完成且未重試。tsx四次可選本機IPC也被拒絕，23項 source仍通過，不能稱零嘗試。未在本機重試原生瀏覽器或改executor。依賴為同lockfile既有實體副本，不宣稱fresh npm ci；建置、來源預檢與新HEAD CI各以其獨立回執為準。

維持 Draft；不合併、部署、啟用真資料或變更真人權限。完整20項、#103/#104共同HEAD及實站／實體裝置／效能驗收仍未完成。


### 2026-11-12 #104：待審就緒探針對齊當前 Canvas UI（測試修正）

十檔已獲明確公開授權，#104 遠端56e4051／tree f1dc86e 上傳、單一parent及非強制ref回執已確認；原拒絕歷史保留。該head的新獨立原生job130920153852證實Begin及stage／line／top-navigation皆通過（零workflow POST、未存輸入放棄、持久內容不變），但第一輪submit-confirm原30秒等待失敗。POST及GET的200不是完整送審驗收。

查到就緒探針仍要求已被Canvas核准歷史元件移除的authoring-version-choice；既有歷史測試也明確要求此舊selector不存在。四組實際controller、signed handler與隔離SQLite/R2待審畫面重現舊探針false，新UI映射true。只修pendingProcessUIReady，對齊唯一、可見、可用且具有approved-choice標記的canvas-approved-version當前值，並明確要求非歷史模式及歷史展示隱藏。原案件／savedId／generation、pending status、兩種唯讀鎖、禁止修改、零Save/Submit及唯一可用Withdraw全部保留；另加缺少／重複／隱藏／停用／錯誤選擇及真實核准歷史的反例。

相關93項source／合成測試通過，包括四種中越文與inline/records真實controller及原五輪完整伺服器lifecycle。除上述helper外，整份browser runner bytes相同：五循環、90次action、所有等待、POST計數、native advisory、權威資料核對均未改。沒有產品程式、權限或資料模型修改。此候選尚待上傳後原生CI；目前Windows仍跑56e4051，不取消、不重跑、不以新push中斷。先前56批次的「原runner未改」是該批次歷史狀態。完整目標、共同HEAD與實站驗收仍未完成。


續作集中CI：既有獨立原生job在原Process runner後，追加原Windows第36步後半完全相同的FQC source／原生lifecycle及多人矩陣runner；重用同一build／瀏覽器，不改原Windows、不刪斷言、不延長25分鐘job上限。已知本機原生Worker限制不重試，完整新增CI結果待遠端新HEAD確認。此增量只有CI與紀錄，產品輸入不變。


### 2026-11-12 Windows終態補正：來源inverse反例必須實際變造

56e4051 的 Windows run43138700763／job130920154400 已自然結束：1–30通過，第31步 scripts/entry-performance/source-eol.test.cjs:50 的「Missing expected exception」失敗，32–57未跑；未取消或重跑。導航修正使第六個歷史departure片段不再直接出現在原始HEAD，舊raw.replace成為無效變造，並非產品接受了變造。

已核對並逐blob重用 #103 公開302e7515e8b5f7343352f1b0d5aa6066a4d9409b 的source-eol修正（blob8b4b9c65ef6ee6523eb2e5ce2a9df3fe6c08be72）。只在測試port、真正HEAD admission與既有完整投影之後，變造實際departure inverse輸入；每個反例強制有效，LF/CRLF、六個span的changed/missing/duplicate共36種，必須以原exact-anchor錯誤拒絕，不能由先前HEAD hash拒絕冒充。原歷史inverse JSON、85fa來源與全部完整baseline/hash未改。96項全過；第31步失敗點與後續21個原命令集中預檢全過，全部網路邊界回執零實際嘗試。原helper93項與產品輸入保持不變。

此source-EOL檢查也前置到整合job；原Windows命令與全部原生案例保留。來源修正獨立來自已確認的本輪HEAD與公開302e751，不取用或重送原UNKNOWN32，該狀態仍未解決。後續只在所有舊CI自然結束、核對ref後更新分支；最終新HEAD原生／完整Windows仍須獨立確認，不以前身或本機PASS替代。


### 2026-11-12 #104：compiled root bundle來源與回執契約

429d3bf 的 Windows Local safety run43147004029／job130947047036已自然結束：1–38通過，第39步sites-root-entry-native的served script bundles階段actual55／expected50失敗，40–57跳過。前七個root入口／關閉資料API／shell HTML／stylesheet案例已通過；舊數量斷言在抓取JavaScript bundle前就失敗。

固定main9fbba823的兩組bundle合計50個來源；#104只新增page-draft-merge、master-page-transfer、master-page-approved-history、master-page-editor與canvas-approved-history五個IIFE，沒有移除舊來源。master-page-excel原本就在main，未誤算新增。#103固定2d2d79cb的root測試仍為舊50，沒有可直接重用的修正；其其他帳號／例行FQC增量不帶入。原UNKNOWN32／舊62-source候選未取用或重送。

新增test-only獨立oracle：固定main有序50清單加五個具名插入點，與builder輸出的兩組逐項核對，不能從目前輸出反推期望。依已審閱來源清單和各來源原始bytes獨立組合預期內容，核對SHA／cache URL、整份bundle與末端成功回執；compiled root仍驗200、JavaScript MIME、每個served byte與reporter單次／先於shared-client。其他root安全檢查不變，沒有改為單純55常數。

49項本機回歸通過（新oracle、原build及startup source）：遺漏／額外／重複／亂序來源、私有seed與global邊界、錯誤cache／回執identity、改動byte、缺少／提前／false回執、尾端額外程式、served狀態／MIME／內容／EOL漂移都拒絕；LF/CRLF正向與真builder合成55個模組執行通過，兩組各自的途中來源失敗不得產生完成回執或執行後續模組。負向byte比較用等精度Buffer.equals與短錯誤，避免在assert錯誤中展開大型JS內容。

CI提前跑同一原始compiled root與retired-entrypoint runner，重用既有build及瀏覽器；原Windows第39步與25分鐘job上限保留。此批只改測試／CI／紀錄，產品、權限與資料模型不變。guarded build及編譯產物另依本輪精確HEAD回執核對；本機沒有重試受限原生Worker，新HEAD的HTTP／Windows完整結果仍待CI。先前429d3bf的Process90／導航15、FQC160及矩陣60原生合成成功仍是前身證據，不代表本批或測試站／真人／共同HEAD驗收完成。維持Draft，不合併部署。
