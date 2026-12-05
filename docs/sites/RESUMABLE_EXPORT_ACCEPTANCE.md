# 可續傳匯出的來源一致性與量測

此紀錄核對 V150 的應用程式提交 `20026b725f0e7810b0e9b6e5658bbfc61c57320c`。2026-12-05 約 01:42–01:43 UTC，Frank 從共享 TEST 正式入口匯出，瀏覽器最後顯示 `BACKUP_EXPORT_HTTP_500`。未取得追蹤碼、完整檔案或 Worker 階段事件。沒有可判定 HTTP 500 原因的實站資料。以下均為本機隔離的合成測試。這次分支只提供驗收測試及證據，未啟用可續傳功能。

## 必須先解決的條件

完成時，匯出作業必須能辨識自來源快照起的業務變動，包括只寫 R2 的附件。現有 Site 綁定為 `DB` 及 `STATE_ARCHIVE`。設備照片 PUT 在權限檢查後可直接寫入 R2，沒有改動 `shared_state.revision`。來源還包括具有各自修訂的回報與存取事件。V150 在尾標之前重新讀取五張表與所有 R2 分頁，再確認 owner。新鍵可以排在已完成的分頁內。物件 ETag 或 version 能查驗已知鍵，無法證明已讀過的範圍沒有新增鍵。[照片寫入入口](../../app/api/routine-equipment/photo/route.ts) · [匯出與最後檢查](../../lib/site-backup-source.mjs) · [綁定](../../.openai/hosting.json)。

R2 保證每一次 LIST 看見該次操作的物件狀態。Workers 介面提供單一物件的條件 GET，以及延續列舉的 cursor。此應用沒有可在單一交易中核對 D1 與整個 R2 來源的修訂憑據。Miniflare 使用最後一個鍵的位置繼續列舉；隔離測試直接驗證了實際操作結果。[R2 一致性](https://developers.cloudflare.com/r2/reference/consistency/) · [R2 Workers API](https://developers.cloudflare.com/r2/api/workers/workers-api-reference/)。

| 原生 workerd/D1/R2 測試 | 觀察結果 |
|---|---|
| 合法員工同一次照片 PUT，在最後盤點的第一個 LIST 之前完成 | D1 目前修訂不變。LIST 看見新增鍵，回傳 `BACKUP_SOURCE_CHANGED`，缺少完整尾標。 |
| 同一寫入排在最後盤點第一頁已讀出之後、第二頁開始之前，鍵的排序落在第一頁 | 員工收到 200，R2 實際取回新增照片並比對 SHA-256。初始及最後盤點各 13 次 LIST，都只看見 1,277 個物件。匯出的 141,097,803 bytes 含 128 筆歷史、有效清單摘要、逐物件正確的摘要及完整尾標，清單裡缺少新照片。 |
| 每頁最多 100 個物件，將 cursor、計數及含物件 version 的頁面摘要寫進獨立 SQLite 檢查點，每個呼叫重新開啟檢查點。頁面提交後丟掉回應，員工上傳完成後重送相同頁碼 | 重送命中既有收據，沒有多讀或重複計數。初始與封存檢查的總數同為 1,029 且摘要相同，獨立重掃見到 1,030。三輪共 33 次 LIST、1 次重送。該輪測試每頁中位 476 ms，重送小於 1 ms；時間含測試端 Miniflare 綁定與 SQLite 讀寫。 |

這證明 V150 可在來源已變更後仍交付一份內部校驗正確的舊檔。此測試沒有觀察到檔內雜湊損毀，也不能將同一時序歸因於共享站的 HTTP 500。增加掃描次數、將工作拆成多次請求、鎖住匯出工作自身或排除暫存前綴，都無法單獨證明來源在最後一頁完成前保持固定。

## 分開量測 Worker 與瀏覽器

Chromium 使用真正的 loopback HTTP、原 owner 頁面和單次下載。固定資料含 124 組引用鏈、四種歷史格式、1,277 個 R2 物件；每個 R2 GET 加 12 ms 人工延遲。瀏覽器網路設定為 20 ms 延遲、下載 20 MiB/s。每次從同一套來源點擊匯出，測三次。觀測器在瀏覽器第一次與最後一次收到非空 body 片段時記時，程式核對長度／尾標後才交付 Blob。測試另從落地檔核對回應提供的 V2 清單摘要、每份文件、每份媒體的 SHA-256 及精確尾標。

| 來源及計時邊界 | 三次中位數 |
|---|---:|
| 瀏覽器點擊 → 收到 HTTP 標頭 | 5,446 ms |
| 標頭 → 第一個非空 body 片段 | 2 ms |
| 第一個 → 最後一個 body 片段 | 8,023 ms |
| 瀏覽器點擊 → 程式通過長度／尾標檢查並交給下載 | 13,498 ms |
| 瀏覽器點擊 → 下載落地並完成獨立逐項校驗 | 14,912 ms |
| 完整檔案／傳輸有效吞吐量 | 141,097,791 bytes／16.77 MiB/s |
| Worker 從建立追蹤到完成 | 13,384 ms |
| Worker 的 database／inventory／graph／media／manifest | 9／43／5,259／33／73 ms |
| Worker 的 stream／completion | 7,907／54 ms |

每輪標頭前 276 次 R2 GET、13 次 LIST、16 個 D1 語句，標頭後為 264 次 GET、13 次 LIST、16 個語句。Worker 的 stream 包含來源讀取及瀏覽器背壓，會與網路傳送重疊。各列中位數各自計算。V150 的匯出是單一請求，沒有 job accepted、獨立 ready 收據或可續傳的圖／附件批次，這些欄位無適用值。尚無通過一致性門檻的新版本可提供相同資料／網路條件下的「修正後」數字。

## 需要獨立決策的最小變更

1. 建立來源變更序號，讓五張業務表及每個可移轉的 R2 寫入端參與。寫入前須先耐久登記、使舊序號失效，操作真正完成後才解除進行中標記。對中斷寫入必須能排空或封鎖延遲完成；只靠逾時不得視為已結束。匯出封存以單一交易確認 generation、沒有進行中的 writer、job checkpoint、owner 與 program。此方案涉及正常寫入端及 schema／權限邊界，應獨立核准並量測現有儲存、送審、附件與復原流程。若使用平台提供的來源快照，需先證明五表及全部在範圍 R2 物件共享同一固定切點；若允許快照後繼續寫入，亦須明定作業繼續或中止的語意。[寫入端盤點](SAME_SITE_RECOVERY_READINESS.md)。
2. 在上述保證成立後，使用與業務來源隔離的私有工作儲存。單一 owner/project 有限額的作業須有 CAS 版次、期限、冪等批次收據及可重試清理。每次開始、繼續、讀塊、取消及完成都重新驗證相同 owner 與 project。以工作起始時間、程式版本和來源切點固定 manifest。將 inventory 分頁、巢狀文件與舊 chunk 解析、模組引用上下文、媒體驗證與輸出次序持久化。每個步驟都需要原生實測件數、原始 bytes、記憶體與耗時界限。現有空站還原會檢查整個 bucket 是否被占用，舊 snapshot 匯出亦有獨立分類器，同一桶隨意新增暫存前綴會影響其他入口。[空站檢查](../../lib/site-backup-restore.mjs) · [舊快照來源](../../lib/snapshot-d1-r2.mjs)。
3. 最終交付應逐段讀已封存的私有內容，在瀏覽器完成一份 V2；任何中斷／壞塊均不得顯示成功。必測工作失聯後重載、重複及重疊請求、取消與到期、換人／撤銷、來源競態、截斷／損毀、完整空站還原與員工重新設定密碼後的授權操作。這些是下一版的放行條件，此草稿沒有宣告作業機制已驗證。

## 重跑與共享 TEST 驗收

在本機 repository 的 node_modules 及 Chromium 已備妥時執行，對外網路由 fixture 阻擋。只使用暫存合成 D1、R2、檢查點與下載目錄。

```sh
CHROMIUM_PATH=/usr/bin/chromium BACKUP_RESUME_AUDIT=1 node --test --test-name-pattern='real source upload|durable cursor retries|time native owner browser' tests/site-backup-native.test.mjs
CHROMIUM_PATH=/usr/bin/chromium BACKUP_BROWSER_RESTORE=1 BACKUP_STREAM_STRESS=1 node --test tests/site-backup-native.test.mjs
```

待後續實作通過隔離一致性門檻、發佈及一次實站下載另獲授權後，從同一資料後台以 owner 點擊一次。對同一 job 私下記錄 click、accepted、逐批完成／重送與 checkpoint、ready、標頭、第一及最後一塊、瀏覽器完成、檔案大小、吞吐及清單摘要／尾標驗證。區分 Worker 處理時間、重載或使用者停留、網路傳送與瀏覽器寫檔。每次重送沿用原作業與序號。若無 job、追蹤碼或完整檔，只記已觀察到的最後一步；不可將 HTTP 500 歸為特定階段。共享 TEST 的同站還原維持停用。
