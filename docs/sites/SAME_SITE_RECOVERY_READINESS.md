# 目前站點復原的啟用條件

**判定：同站可預檢，不能執行還原。** 以一組已有資料與帳號的 workerd、D1、R2 實測：一般上傳可在維護修訂提交後完成；D1 交易失敗後，正式讀取路徑可讀到已改動的 R2 資產。空站可以在第一次啟用前封閉，但原站已對外服務，而且有必須保留的現行憑證、撤銷與停用狀態。現有空站啟用標記不能證明原站已停止、排空或可以回退。

## 從實際入口重現

在 repo 根目錄執行 `node --test --test-name-pattern='same-site preflight' tests/site-backup-native.test.mjs`。測試自建本機綁定，拒絕對外網路。若要一併驗證空站瀏覽器確認流程，使用 [桌面備份的驗證指令](DESKTOP_BACKUP.md)。

| 隔離測試或檢查 | 觀察結果 |
| --- | --- |
| 從資料後台 bootstrap、owner 匯出，再由既有使用者 API 變更員工密碼 | 取得一份早於密碼變更的備份。測試授權的員工使用新密碼登入，透過實際設備照片 PUT 上傳。 |
| 在正常權限與 body 讀取完成後、R2 寫入前暫停該請求。以 D1 CAS 設置 `maintenanceMode=1` 並增加修訂，再放行原請求 | PUT 成功，R2 讀回 SHA 一致，維護修訂仍存在。測試暫停點只控制時序，沿用正式認證、D1 及 R2。 |
| 以原檔案在同站預檢、送出還原與再登入 | 預檢回傳檔案與目前的不同修訂、`restorable:false`。POST 回傳 409 `BACKUP_SAME_SITE_DISABLED`。目前 D1 保持一致，舊密碼仍失敗，新密碼可登入。這驗證了拒絕操作的效果。 |
| 另在同一組獨立 stores 以受控寫入模擬跨儲存切換：固定 R2 資產索引先切換，D1 batch 更新後以重複主鍵注入故障 | 整個 D1 batch 回退；具有正常權限的相同使用者，從同一個 `/process/iqc-media/…` URL 由 404 變為可讀取新 bytes。這個故障注入不會呼叫已停用的同站 activation。 |

## 寫入端與讀取端盤點

盤點範圍為本 PR 的 60 個 `app/api/**/route.ts`、3 個公司資產 route，以及委派的 storage adapters。可用 `rg --files app -g route.ts | sort` 對照。下表路徑省略 `/api/`。同一模組的查詢、預覽與正式寫入可能共用一個 handler。

| 入口 | 相關持久狀態／凍結邊界 |
| --- | --- |
| `shared-state`、`master/pages`、`master/workflow`、`bom/workflow`、`process-authoring/workflow` | 主資料、草稿、送審、版本與歷史，使用 D1 修訂 CAS、歷史列及 R2 記錄、快照或 chunk。編碼可以先寫 R2。見 [共用流程](../../lib/versioned-shared-workflow.ts) 和 [狀態編碼與歷史](../../lib/process-state.ts)。 |
| `fqc/workflow`、`iqc`、`iqc/workflow`、`ipqc-ab`、`ipqc-ab/workflow`、`ipqc-c`、`ipqc-c/workflow`、`routine-equipment`、`routine-equipment/workflow`、`tooling/workflow`、`quality-equipment-replacement`、`tooling/local-handoff` | 品質資料、設備／模具及交接。多個 route 直接更新 D1，部分先建立 R2 內容或另寫歷史列。各自修訂與確認程序仍須保留。 |
| `routine-fqc`、`routine-fqc/page`、`routine-iqc`、`mold-inspection`、`piece-calibration`、`routine-plan-intent`、`routine-start-retirement`、`routine-reset`、`routine-reset-enrollment` | 例行計畫、執行、送審及 Reset。校準逆向 checkpoint 與照片先寫 R2，再以 D1 提交對應業務異動。[校準 checkpoint](../../lib/piece-calibration-checkpoint.mjs) |
| `iqc/photo`、`ipqc-ab/photo`、`ipqc-c/photo`、`routine-equipment/photo`、`routine-fqc/photo`、`routine-fqc/page/photo`、`routine-iqc/photo`、`tooling/photo`、`mold-inspection/photo`、`piece-calibration/photo`、`process-authoring/photo` | 11 個 PUT 各自存放 R2 媒體，部分另寫 upload receipt。單筆照片可在沒有業務修訂增加時寫入。 |
| `web-feedback`、`access-events` | 回報有自己的 D1 revision、附件與報表 ZIP；事件、事件匯出有獨立資料表與 R2 ZIP。[回報](../../lib/web-feedback.ts) 與 [事件匯出](../../lib/access-event-export.ts) |
| `platform-login`、`user-access` | 登入限速和登出撤銷可修改各自的 D1 表；密碼、停用、角色與稽核寫入帳號資料，records 格式有 R2 帳號與稽核檔。[限速](../../lib/login-limit.ts)、[撤銷](../../lib/session-revocation.ts)、[帳號寫入](../../app/api/user-access/route.ts) |
| `process-bootstrap` 和 `shared-state` 的 GET | deferred-media 模式可在執行讀取時寫出 `delivery/media/` 及 `delivery/v1/`。只攔截 HTTP 寫入動詞無法靜止 R2。[媒體交付](../../lib/state-media.ts) |
| `setup/owner`、`setup/startup-assets`、`release-state`、`snapshots/import`、`site-backup` | 另有擁有者初始化、固定索引發佈、release 工具、舊傳輸／驗證／multipart／退休及空站 activation。部分工具有預設關閉或專案限定。既有 import budget 的 active request 只涵蓋該傳輸協定。 |
| `canonical-assets`、`effective-versions`、`master/references`、`master/stage-reference`、`master/stage-usage`、`process-ipqc`、`quality-review-count`、`routine-equipment/fixture-proof`、`state-media`、`tooling/checks`、`tooling/iqc`、`snapshots`、`users` | 查詢、診斷、匯出或停用的舊入口，包括以 POST 做查詢的入口。恢復期間也須防止透過讀取暴露尚未完成的切換。 |
| `/process/data/…`、`/process/iqc-media/…`、`/process/routine-media/…` | 三個讀取入口使用 D1 身分與 R2 固定的 `company-assets/index.json`，沒有共用的 active generation 選擇器。[資產讀取](../../lib/company-assets.ts) |
| 路由以外 | 已排入的請求、舊版 Worker、傳輸中 multipart、排程或其他具儲存寫權的程序，以及佈署／migration／平台維運均須納入停寫證明。原始碼盤點無法證明某個託管環境的外部權限已被停止。 |

## 為何現有保護不足

- [流量閘門](../../lib/snapshot-import-gate.mjs) 對指定的新目標控制公司流量，並保留登入與初始化例外。它在請求進入時判斷可見性，沒有涵蓋每個 writer 的持久租約或舊請求排空收據。單靠 `shared_state.revision` 也看不到獨立表或 R2 的寫入。
- 現行 schema 沒有可將所有業務表及固定 R2 索引一起切換的世代指標。D1 transaction 與 R2 conditional put 各自有效；匯出時的最後比對也不會替未來的還原持有鎖。
- 可攜 V1 檔刻意移除 credential、authEpoch、session 與站點狀態，不能單獨還原「開始復原前」的安全狀態。空站採用唯一且獨立初始化的 owner；原站要保留目前有效帳號、撤銷與停用的優先性，還須另行驗證帳號與權限合併。
- Sites manifest 綁定 `DB` 與 `STATE_ARCHIVE`。本次可用管理介面沒有提供可驗證的「停止所有舊 Worker 寫入並排空」或原子交換一組 D1/R2 的操作。同一 URL 重新發佈程式也不能回退已發生的資料寫入。

## 最小可交付的原站復原

1. 採用完整停機窗口。由平台 ingress 關閉外部讀寫，並取得所有舊請求、外部任務與 multipart 的排空證據；或在應用層替整份盤點建立可持久化的 admission epoch、在途工作與最終寫入 fence。到期／失聯的請求須能證明已終止，否則保持關閉。正常使用不增加備份 inventory／內容掃描，另驗證 #232／#233 的請求成本。
2. 在凍結後比對精確 Site、origin、程式、schema、D1 各根與 R2 pins。拒絕過期預檢；顯示備份後會被取代的實際範圍，要求輸入目標站名與獨立確認。驗證現有容量足以同時保留完整舊狀態、暫存及必要的復原紀錄。
3. 先建立目標私有、不可變、經獨立讀回驗證的 rollback：五個業務表、涉及的 R2 固定 key 與 metadata、帳號安全狀態及必要的間接引用。安全資料維持在目標受保護的關係中，不能進入可攜檔或前端。舊世代保留到新世代驗收完畢。
4. 在隔離命名空間驗證候選資料，從凍結後的目標依穩定帳號 ID 對應現行 verifier、authEpoch、撤銷、停用／刪除及 owner。還原核准的角色與覆寫，拒絕 ID 重用、衝突、未知身分及未經確認的權限擴張。備份後新增的現行帳號必須有明確處置。安全 epoch／revocation 需保持單調，不從舊資料倒退。
5. 在外部讀寫持續關閉期間，以持久操作紀錄、明確的舊／新 hashes 與 CAS 切換。若採世代指標，所有固定 key 讀者與獨立業務表也須使用同一世代；若採停機 journal，須逐一記錄可重試的前後狀態。重啟或失去回應時只允許受控的續行／回退。遇到未知狀態不得重開流量。
6. 在獨立實作的驗證程序注入故障：凍結前後的舊 writer、途中固定 key 交換、D1 提交前後、回應遺失、Worker 重啟、重複還原及 rollback 本身中斷。用資料後台、資產 URL、員工舊／新密碼、停用帳號和被撤銷的工作階段驗證前後行為，並比對業務表及物件。只有完成還原或完成 rollback 的驗收，才能解除維護。

## TEST 擁有者綁定與匯出驗收

取用 checkout 的 `.openai/hosting.json` 中精確的 project ID。Sites `get_environment_variables(project_id)` 讀的是該站 production environment；在記憶體中比對 `PROCESS_IMPORT_OWNER_ID` 與 [現有主要帳號 ID](../../public/process/access-policy.mjs)，只記錄比對結果。同時以 `list_site_versions` 和 `get_deployment_status` 比對已部署的版本、來源 SHA 與 `env_set_revision`。讀到設定並不等同實際登入成功。

若需要修正，由獲授權的發布者以 `update_environment_variables` 只設定已驗證的目標 key，再部署指定版本以套用該 environment revision。不得從顯示名、通用 ADMIN、Sites owner 角色或服務 token 推測應用帳號。此功能所驗證的是該站已簽章的 Process OS 平台工作階段及其穩定帳號。程式相容性使用 `PROCESS_PROGRAM_COMMIT`；發布前核對獲審核 SHA 與實際部署來源的關聯，不能以「看起來是 SHA」代替核對。此流程不需要啟用舊 import 或空站模式。

安全發布後，可先由真正的 owner 在資料後台驗證 bootstrap/status、另以非 owner 驗證拒絕。實際單檔驗收需要當次授權的 owner 在其私人瀏覽器完成顯式匯出，驗證完整結束標記及成功收件；紀錄結果即可，勿回傳業務 bytes。若要求備份 bytes 完全不離開 Worker，目前只有 status／能力檢查可以無傳輸執行，它們無法證明匯出成功。需另加顯式、同等 owner 驗證的伺服器端驗收：讀完相同 exporter 到最後授權／來源 fence、驗證結束標記，只回傳成功／拒絕及有限統計。HTTP 200 headers、取消下載或舊版 capabilities 均不足以驗收。
