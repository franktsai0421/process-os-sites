## 2026-12-04 · Desktop backup candidate

隔離校正與離線匯入保留 records-v1／分塊來源格式和歷史引用，兩種可攜檔均通過空站還原。[驗證範圍與啟用條件](docs/sites/COORDINATED_BACKUP.md#encoded-maintenance-sources)。

隔離候選支援較大校正與離線照片的分批私有準備、固定版本提交及安全清理。[容量、故障驗證和發布條件](docs/sites/COORDINATED_BACKUP.md#resumable-private-maintenance-preparation)。

隔離候選已驗證校正重設與多圖離線匯入的單次提交，以及受保護重設的登錄、取消與授權。詳見[範圍、故障測試及上線條件](docs/sites/COORDINATED_BACKUP.md#calibration-reset-offline-import-and-protected-reset-authority)。

The isolated candidate now permits IQC create with unavailable, unchanged FQC evidence. [Retained reference proof, blank-site restore and remaining gates](docs/sites/COORDINATED_BACKUP.md#unavailable-fqc-evidence-during-iqc-create).

Bounded external-row and checkpoint/feedback writer coverage, in-flight rollback, and full-pack randomized employee arrivals are tracked in the [isolated draft evidence](docs/sites/COORDINATED_BACKUP.md#external-rows-repairs-and-deletion). Production export remains guarded.

The isolated two-generation handover, inline shared/history/audit row capture, and matched pack scheduling tests are documented in [coordinated backup](docs/sites/COORDINATED_BACKUP.md#distinct-media-generations-and-handover-evidence). A final platform source-generation barrier remains required.

#241 blocks an uncertified public download; native D1 enrollment, private bounded V2 packing and owner-bound cleanup are exercised only on isolated sources. [Proof and remaining gates](docs/sites/COORDINATED_BACKUP.md).

Owner-only backup, isolated target activation and the disabled same-Site mode are documented in [desktop backup](docs/sites/DESKTOP_BACKUP.md). Shared TEST acceptance requires a separate publication and read-only verification.

## 2026-11-23 — Reset diagnostic-only candidate

Allowlisted server exception stage/category logging; no public response, authority, receipt or persistence changes. Local 233-test and TypeScript verification; root cause still unknown, no hosted retry or deployment. [Evidence and limits](docs/acceptance/routine-reset-diagnostics-20261123.md).

## 2026-11-23 — Separate Admin Reset/date candidate (local)

New branch from #141 merge b6d9b3fd: both module viewers see disabled controls unless current application Admin and applicable permissions allow them. Reset retains original-site/DB proof and default OFF; version-2 activation needs no individual owner enrollment. Date locks, independent reset/pending fences and unrelated owner controls remain. [Evidence and next off-main review step](docs/acceptance/routine-admin-reset-20261123.md). No live actions or remote upload.

## 2026-11-23 — Rebuilt scoped owner Reset

New reconstruction on `fix/scoped-reset-rebuild-20261123` from surviving #139 work. Owner-only public-entry Reset plus separate protected enrollment rebuilt; 210 fresh isolated tests and TypeScript. Not the lost c8b0c198 candidate. No live changes; private recovery bundle required before draft upload. [Evidence](docs/acceptance/routine-reset-local-20261123.md).

## 2026-11-16 — 辦公室Chrome功能續修

獨立clone／fix/quality-office-fqc-ab-20261116，自最新main a1775a8（#123已合併）開始；與速度工作分開。AB provisional版本與模組儲存資訊分開顯示；FQC新增入口回歸擴至中越文與未碰取樣選單的原生預設。[根因、測試及未確認實站條件](docs/acceptance/quality-office-followup-20261116.md)。未操作Diem／業務草稿、帳號、實站API、合併或部署；公開靜態資產GET403，無法驗實際部署版本。
C另同步處理中Save／Submit按鈕狀態，保留既有busy防重送與原回執／權限保護；取消及明確錯誤後恢復，UNKNOWN須先查證。B保存重載、送審、撤回與C第二輪送審／撤回已被測試者證實成功，本次不誤列失敗。
## 2026-11-16 #121 整合後續已合併 #124

以已發布 174fb8a 與最新 main 64e44b2 為雙真實前身，保留檢具／模具速度與 #122／#123，並逐段保留 #124 帳號回執修正。僅整合最新 main；不包含另行研究的 IQC body 優化，不混入未合併 #125／#126。六個文件／source proof 衝突保留雙方原測試與 hash／EOL 負例；產品檔分別精確保留前身。[方法與交付界線](docs/acceptance/tooling-equipment-speed-20261115/README.md#整合後續已合併-124)。不合併 PR、不部署。

## 2026-11-16 — #121 恢復與最新品質 main 整合

環境更換後，從已保存 a70ab7e2／tree 57c04f99 恢復同一速度工作，合入 main a1775a8a（#122／#123）。七個內容衝突逐段保留兩邊文件、來源 proof 與測試；shared workflow 自動合併已核對同時保留 inventory read-ahead 與 request-local inventory phase。原刪除／回饋／AB 修復均採 main，未重做或覆蓋。雙真實父版 inverse 保留所有原 manifests 與負控。之後另核查 IQC 與 bootstrap 的讀取成本，不把單次 Network／Worker 日誌直接歸因 DB/R2。[證據與限制](docs/acceptance/tooling-equipment-speed-20261115/README.md)。不合併 PR、不部署、不改實站資料。

## 2026-11-15 — #121 第二輪效能與 #122 整合

保留已發布 cd17b877 的讀取排程及已合併 main 346c5eef 的 AQL 修復。Tooling checks 改為直接讀取原完整模型、原 IQC 與版本 fence，免除未使用的完整 workflow 回應和寫入按鈕權限計算；保留認證前置、選定資料及最終 session 撤銷檢查。實際 compact 客戶端與 checks 分開成對量測，舊非 compact 證據保留歷史界線。設備主要剩餘權限成本歸 #123，未抄入並行修復。[第二輪證據](docs/acceptance/tooling-equipment-speed-20261115/README.md#第二輪實際客戶端與完整性檢查)。不合併 PR、不部署、不操作實站資料。

## 2026-11-15 — #121 整合已合併 #120 的 main

原速度 8f94d0f 與 main c6ac41a6 在同一 #121 分支逐段整合。四個文件／來源測試衝突保留雙方內容，原 manifests 不改，以獨立雙父版本 exact inverse 核對完整前身；產品檔分別 byte-exact 保留。共同候選需重跑適用回歸與以 c6ac41a6 為基準的速度量測。[共同證據與 CI 界線](docs/acceptance/tooling-equipment-speed-20261115/README.md#整合已合併-120-的共同候選)。不納入其他功能工作、不合併 PR、不部署或操作實站資料。

## 2026-11-15 — 獨立檢具／模具速度候選

`perf/tooling-equipment-speed-20261115` 自核實 main e040a7e 建立隔離 worktree；只補 bounded R2 讀取排程。保留原品質工作權限／回饋／反查／AB OOM 分工及 #120 製程採用新版範圍。[根因、全步驟前後量測、測試及整合風險](docs/acceptance/tooling-equipment-speed-20261115/README.md)。不合併、部署或改真資料。

## 2026-11-15 — 角色與人員保存／原回執候選

帳號專用 verified records overlay 移除不相關業務讀取；非密碼操作保留獨立 requestId/audit 回執直到 fresh readback，UNKNOWN 只查原操作、不重送，POST 可明確停止等候。status.view 導出明細/照片/影片舊只讀別名；管理員安全邊界、effective inheritance、角色例外、fresh auth/CAS 保留。沒有 live 帳號/資料/schema/政策採用/合併或部署。[根因、量測、完整權限對照與驗證界線](docs/acceptance/account-role-save-20261115/README.md)。

## 2026-11-15 — 網頁實測根因修復候選

獨立 checkout／`fix/quality-save-read-root-causes-20261115`，基於已核對 #119 main e040a7e。涵蓋檢具／模具、FQC、IPQC AB 回應與 C 歷史查詢誤報；既有部署 checkout／服務與測試資料未動。[逐項根因、隔離測量與交付關卡](docs/acceptance/quality-root-causes-20261115.md)。無 merge／部署／帳號或正式資料操作；實站真人驗收另行。

## 2026-11-15 — 獨立 IPQC 頻率顯示候選

`fix/process-ipqc-frequency-display-20261115` 從最新遠端 main c6ac41a6（已合併 #120）建立隔離 worktree，只修製程共用頻率中的重複 AQL 標籤。[本輪紀錄](docs/acceptance/process-ipqc-frequency-20261115.md)。資料模型、原資料與權限不變；不合併或部署，檢具／模具兩工作未搬入。

## 2026-11-15 — 獨立製程採用新版／送審修復候選

`fix/process-ipqc-adopt-latest-20261115` 自最新已核對遠端 main e040a7e 建立獨立 worktree；A/B/C 明確採用核准新版，修復 filter history watcher 與檢查排程失效，保留所有 saved snapshot／權限／版本與占用防護。[本輪根因、測試、重疊檔案及交付界線](docs/acceptance/process-ipqc-adopt-review-20261115.md)。只提交 Draft PR，未合併、部署或修改測試站資料；另一品質工作仍獨立。

## 2026-11-14 — Independent IPQC operation-speed candidate

Branch `perf/ipqc-operation-speed-20261114` starts at main `c178ae2`, separate from #115/#117. Request-local permission evaluation and bounded full-read scheduling retain UNKNOWN/original receipts, CAS, final approval and all draft boundaries. [Current evidence and remaining CI/hosted acceptance](docs/acceptance/ipqc-operation-speed-20261114.md). No merge/deployment or existing QA/browser/data mutation. Earlier checkpoints below remain historical.

## 2026-11-14 — IPQC 關聯顯示一致性候選

獨立 main8bfc036 checkout／`fix/process-ipqc-assignment-consistency-20261114`。完整追查比對身分與原版本條件，重現 A/B/C 已選取＋舊版本警示及明確重選後警示殘留；保留歷史與所有後端防護。IPQC 速度工作區和 AB/C runtime 不變。[本輪根因、隔離證據及未驗證項](docs/acceptance/process-ipqc-assignment-consistency-20261114.md)。Windows 第31步舊 stale 擷取載具已定向接回完整現行警示函式；原 guards、負例及全套 gates 保留，前置 Linux／Windows checks 以同一 PR 最新 head 為準。無合併、部署或真資料操作。

## 2026-11-14 — Process ↔ IPQC link-rule candidate

Independent branch now integrates main 379ae8d (merged #115 and #116); source PR refs untouched. Upstream master boundaries, explicit wait/stop/original receipts and process review recovery are retained. C IPQC choices resolve approved page-v1 catalog/LINES owners consistently with authoring validation. A/B product-independent approved choices, C editable persisted assignments, cross-workspace C occupancy and saved-release transfer. Generated new errors/items travel through real Save/Submit/approval routes. [Matrix, provenance, test and native/live limits](docs/acceptance/process-ipqc-link-rules-20261114.md). Draft only, no real data/account/schema/merge/deployment.

## 2026-11-14 — #115 整合 main #116

主資料明確等待與製程審核 180 秒／原收據修復共同保留，四份原 manifest 不變、加入第三真前身 inverse。共同候選須獨立重跑；不是沿用舊綠燈。未操作真資料、設定、既有 UNKNOWN、合併或部署。詳見 lines-flow 驗收續篇。

## 2026-11-14 — Process review recovery candidate

Independent main-b41b993 checkout; no #114/#115 branch mutation or wholesale import. [Root cause, isolation matrix, verification and live limitations](docs/acceptance/process-review-recovery-20261114.md). Retained real V31 withdrawal remains UNKNOWN and untouched; no test-Site access, merge or deployment.

## 2026-11-14 — #115 固定時限續修

原 checkout 缺失後，在同一 Dot 原路徑從公開 #115 729bcf9 恢復原分支。實際取消兩頁 canonical transport／PROCESS references 的 45 秒前端 abort，改為可停止的明確等待；不更動其他模組預算或 CAS／權限。原 marker、晚到與重進保護及 source negatives 保留。LINES 未採用 page-v1 仍唯讀；舊 linkedProcess 案件需有權人分別重送，未代執行或遷移。新 head／CI 及未驗項以同一 PR 最終回報為準；公開 PR body 更新先前遭自動審查拒絕，不藉其他入口繞過。

## 2026-11-14 — #115 在原分支續整合 main #114

Frank 已手動合併 #113／#114；原 #115 合入真 main 4aa0f24，保留所有原 UNKNOWN、權限／CAS／冪等及來源負例。三套原 manifest 不改，以雙前身精確共同來源證明串接。共同候選 SHA／CI、衝突矩陣及未驗範圍見[同一驗收紀錄](docs/acceptance/lines-flow-integration-20261113/README.md#2026-11-14--與已合併-113114-的共同候選)及同一 Draft #115。委派時站點 v45 為歷史 checkpoint；另行主線發布不在此工作範圍，Diem V31 撤回與兩筆 IPQC QA 結果仍未知，沒有站點資料或既有 UNKNOWN 操作。不得合併或部署。

## 2026-11-13 — 線別與流程資料獨立草稿 PR 候選

以原 main f0f425d 開始，已快轉至實際新 main ba31514 並保留已合併 #111；使用獨立 Dot worktree。主資料兩頁的需求、真正入口、舊資料啟用／切換與驗收分開記於[本輪對照](docs/acceptance/lines-flow-integration-20261113/README.md)。#102 真遠端已包含 body 稱本機的候選祖先，只擷取 PROCESS helper，不整包重播。未改真資料、marker、schema、ACL、備份、發布或原 PR 分支；不合併。
## 2026-11-13 — Password outcome repair candidate

Independent main-based password-only records overlay and response-wait repair; administrator reset, own-password and fresh-login isolation with UNKNOWN/no-replay guards. [Evidence, source cause and live limitations](docs/acceptance/password-outcome-20261113.md). Draft review only; no real account, data, schema, merge or deployment change.

## 2026-11-13 — AB/C master catalog cloud candidate

Independent main-f0f425d draft candidate improves explicit catalog I/O, fresh Save verification, progress and new-row visibility. Read-only pinned legacy ownership inventory; no adoption/data/backup/deployment. [Sources,21 requirements and verification limits](docs/acceptance/abc-master-integration-20261113/README.md). LINES and PROCESS remain separately owned work.

## 2026-11-13 — #111 integrates merged #110

Existing #111 now merges main f0f425d and preserves both equipment/media/history and process Submit outcome behavior. Exact two-origin source proof, risk matrix and merge-gate limits: [record](docs/acceptance/process-submit-outcome-20261113.md). No deployment or real-data changes; historical checkpoints below retain their original scope.

## 2026-11-13 — Process Submit outcome candidate

Independent main-based draft-only repair separates confirmed refusal from UNKNOWN, preserves no-change/resubmission policy and receipt-only recovery. [Scope, reproduction and verification limits](docs/acceptance/process-submit-outcome-20261113.md). No merge/deployment/live-data/account change; equipment #110 remains independent.

## 2026-11-13 — Tooling/equipment cloud draft candidate

Fresh main2434507 integration; [scope, provenance, safety and pending checks](docs/acceptance/equipment-integration-20261113/README.md). Preserve FQC/IQC transfer saves and IPQC manual Save boundary. No merge/deployment/live-data action.

## 2026-11-12 — #109 quality + merged main continuation

New isolated follow-up retains #105/#106/#107 and merged #108 main without overwriting earlier candidates. [Current scope and verification limits](docs/acceptance/quality-main-joint-20261112/README.md). Older checkpoint statuses below remain historical. No deployment or production mutation.

# 2026-11-12 — #105＋#106 共同測試候選

隔離整合固定 d14808c 與 21a1765，保留各來源和草稿邊界，供 Frank 決定合併及實測；未納入 #107／#108。以[共同證據與界線](docs/acceptance/quality-c-joint-20261112/README.md)為準。下方是各來源分支的歷史交接，不是本候選已通過的新證據。

# 2026-11-12 — FQC／IQC 集中整合：Draft #105

本工作續用 `codex/fqc-iqc-cloud-integration-20261112` 與 [Draft #105](https://github.com/franktsai0421/process-os-sites/pull/105)，不得重建或重複搬 main 成果。52/52 私人 patch 已驗 bytes/SHA256；manifest／傳輸包留 repo 外。main／#102／#103／#104 的固定來源與選擇、17 項需求、資料切換及真人／實站待驗界線，以[整合追蹤](docs/acceptance/fqc-iqc-integration-20261112/README.md)為準；目前實作入口見 [QUALITY](AI_CONTEXT/modules/QUALITY.md)及[例行模型](AI_CONTEXT/models/ROUTINE_FQC.md)。

本輪續修 Linux UNC 正規化漏判，保留完整原 adapter 負例；新增實際 FQC／IQC 注入故障、只查原收據／零重送、隔離延遲與 IQC 合成缺漏診斷，以及例行舊核准資料轉換在 inline／records 兩種 route 的隔離演練。正式 500／缺漏數字／延遲、真人／手機／IME 與正式切換仍待證據；見同一[整合追蹤](docs/acceptance/fqc-iqc-integration-20261112/README.md#本輪未完成項續修跨平台路徑與隔離演練)。

最新候選增補 IQC identified Begin／原收據恢復與原子替換；歷史來源 witness 來自真實 Git 物件。來源預檢曾因單一 DOM fixture 新 blob 拒絕，已保留失敗並完成精確 tuple 複審與正反例；不得擴充為通用豁免。遠端 SHA／最新 CI 以同一 PR 為準，歷史 PASS 不當作最新提交 PASS。共用自審規則沿用 main，未改 #103／#104 refs，未合併／部署／操作正式資料。

# 2026-11-12 — IPQC C Cloud integration candidate

New independent C branch from main9fbba823; reuses the verified Dot source and selected C boundary fixes, with whole-group choices and automatic re-comparison. #103/#104 are unchanged comparison sources. [Provenance, scope and validation](docs/acceptance/ipqc-c-cloud-integration-20261112/README.md). Draft only; no merge/deployment/real-data change or human acceptance.
## 2026-11-12 — Equipment-to-A/B transfer compatibility

The A/B transfer client now pins its expected actor to the original equipment dialog owner, preserving current authorization, intent and CAS fences. Compiled transfer 7/7 and ownership/save 27/27 pass; see the [A/B evidence ledger](docs/acceptance/ipqc-ab-integration-20261112/README.md). Draft only; no deployment or real-data changes.

## 2026-11-12 — Isolated IPQC A/B integration candidate

A/B grouped Save conflicts, original-ID retention, approved readonly history, explicit-check performance and completeness parity are integrated as a candidate based on main #100. All 41 text patches were verified. Latest policy retains unsent RAM/Files/forms across A/B line/group/stage filters; only departure to another module discards unsent input; original photo/Save receipts remain queryable after departure. Cloud follow-ups handle post-upload version races and same-value resolved conflicts without another Save click. No merge/deployment/live acceptance. [Sources, seven-scope coverage and test limits](docs/acceptance/ipqc-ab-integration-20261112/README.md).

# 2026-11-12 — Joint account choices and PROCESS original-page history

The same #108 follow-up adds group comparison with fresh authority/revision checks and a readonly PROCESS approved-source view with fresh return to draft. [Full requirement matrix and acceptance limits](docs/acceptance/accounts-process-joint-20261112/requirements.md). Keep old backups; stop new backup/recovery rehearsals; no deletion, live switch, merge or deployment. Earlier verification notes are historical.

# 2026-11-12 — Independent account/process joint verification

Latest isolated #103 fb62c259 + #104 15a5acb4 composition and exact limits: [joint verification](docs/acceptance/accounts-process-joint-20261112/README.md). Source heads remain unchanged Draft; no live activation, schema/data/account change, merge or deployment. Older checkpoint statuses below remain historical.

# 2026-11-10 — Local account/process joint composition

The isolated candidate combines known #103/#104 products and preserves both exact public source histories. No PR merge, publication, flags or live-data action. Current composition, verification state and remaining approval/activation boundaries: [joint local record](AI_CONTEXT/ACCOUNT_PROCESS_JOINT_LOCAL.md).

# 2026-11-10 — Independent page/account local candidate

The exact legacy-rights four-file correction is published at Draft #103 `22567b26`. Owner confirmation also permitted applying the previously reviewed local configuration proposal; it was applied once and isolated tests passed. Additional line/Routine page and platform review work remains local, with no real activation. Sources, effective pre-adoption line ACL impact, fresh authority/UNKNOWN guards and precise validation limits: [continuation](AI_CONTEXT/ACCOUNT_PERMISSION_INTEGRATION_LOCAL.md).

# 2026-11-10 — Account-priority independent integration

New main-based account branch extracts login/password/operation feedback from closed #102 and preserves imported older permission work. Expanded batch aligns twelve installed workflow Edit→Save resolvers and fixed active-account feedback view with source/image/archive checks; Lines-only accounts now render the existing approved catalog without AB/C workflow grants; AB/C Save readback accepts equal JSON objects regardless of key order and retains genuine UNKNOWN mismatches. Independent line editing/routine whole-page boundaries and legacy reviewer/final-approval separation remain incomplete. a9b33d83 AB C, PROCESS and Feedback full native workflows passed, including the prior C group/product stage. Local safety still required the individual reset baseline fix and fresh-CAS paired-policy updates; latest-head native verification remains separate. The 72dfacf5 source-gate follow-up retains original reporting hashes through an exact approved-lines inverse and aligns both asset tags; complete AB C/PROCESS and Feedback source steps pass locally, latest native CI remains separate. Scope, exact old-branch inventory, isolated checks and unrun native/real-account gates: [acceptance](docs/acceptance/account-permissions-20261110.md). No page-v1 activation, account migration, old UNKNOWN replay, branch deletion, merge or deployment.

<!-- Retained #104 source checkpoint; historical, not current joint acceptance. -->
# 2026-11-11 — Reproduced authoring native Begin/history access-epoch race

Publica503b7a is the verified five-file successor of735e014 (tree53f1ee2); Feedback now passes. Its independent native job42970482533/130357562436 fails at process-authoring:native:reopen with original receipt200, queued0/UNKNOWNtrue, one Begin marker, current runtime/owner and visible ACCESS_READ_SUPERSEDED. The head's CI has now naturally completed: Feedback, AB C, PROCESS and IPQC C workflows and the original integration job pass. Local safety42970482282/130357561477 passes1–35 then fails36 on the same ACCESS_READ_SUPERSEDED after SPA authoring reentry;37–57 are skipped. No CI was cancelled or rerun.

The actual shared client plus actual approved-history constructor reproduce the same error deterministically: hold the original receipt response, mount approved history, then release. Mounting enabled accessGuard late and incremented accessEpoch, so the valid in-flight request no longer owned its access result. Earlier memory-only probes omitted that real history mount; the IQC write was not the failing module. Start the existing guard at construction only for durable /api/process-authoring/workflow clients. Keep the exact projectAccess/owner/revision/denial fences, original marker validation, authoritative fresh readback and no-repost behavior. Other modules and Canvas secondary transports keep their existing modes. No guard is removed and no timeout is extended.

The new positive race clears only the exact original marker after valid receipt/readback. Identity, epoch, delivery, view revocation, newer403 and malformed-receipt variants retain the original bytes and UNKNOWN and send no extra POST. The same runtime, an actual successor transport with the original predecessor marker, and a fresh VM realm sharing only the original storage/server state run all seven variants. This covers the native-reload and SPA client lifetimes without claiming native execution. Full original native runner and30s deadline remain unchanged. This local reproduction/fix is not native acceptance: both the independent job and original Windows step must validate the final public head. Exact source inverse and cache tag are updated independently of UNKNOWN32. No schema, real data, accounts, policy activation, merge or deployment.

# 2026-11-11 — Shallow-checkout Begin proof compatibility, local follow-up

The exact approved twelve-file candidatebc84bf9 was uploaded successfully as public735e014 with tree025b41aae7769e8b917867eb33676342ec447a01, single parent5707352 and verified nonforce lease/ref/PR. #104 remains Draft; no merge/deploy. Current735e014 CI has naturally completed: four module workflows pass; Local safety run42964143164/job130337323130 passes steps1–30 and fails step31 only at the new inverse newline anchor (1!==2 at112:370) under Windows CRLF. Steps32–57, including36, are skipped. No new compiled Begin result exists. Feedback run42964143200/job130337322705 fails314/315 only because the new Begin inverse asks git show for an older tree absent from its depth-one checkout; the inverse comparison had not run there.

The local follow-up embeds the exact11,155 original browser-source bytes as a deterministic gzip fixture in the existing Begin test. The original SHA2567a2275f825ca24163ffe718630541ce5a2eda75ff32b0cacd06f86427d2cd1f6 and full reverse byte comparison remain fixed; no Git history/executable is required. Reproduce the raw CRLF anchor failure independently, then accept LF/CRLF checkout conversion alone before the same full-byte comparison. Ten effective negatives reject changed30s timeout, removed POST/receipt assertions, changed commit state, extra suffix and unpaired CR; four semantic mutations run under both LF and CRLF. This does not change the browser runner or its actual deadlines/assertions.

Current full Begin90 passes with Git unavailable; the exact Feedback synthetic command passes315/315. A true local-disk depth-one checkout of4c998fb, with one commit and the original tree absent, also passes the exact315-case command using the same locked dependencies; this is not a fresh install/native claim. An additional independent Ubuntu CI job is prepared in the existing integration workflow: locked install, Begin contracts, exact build and the unchanged native Begin runner. It keeps the original Windows step and all30s/receipt/data/no-extra-POST checks, so a later serial failure cannot hide the early compiled evidence. Native execution of this new job remains unrun locally under the existing restriction. Native compiled step36 is still unresolved; do not label this test-only follow-up a product fix or native PASS. This is a new five-file local payload after the approved twelve-file publication (test, CI workflow and three history/module documents); retain and review its exact scope before a subsequent upload. No UNKNOWN32 replay, real data, schema, policy/account mutation, CI rerun/cancellation, merge or deployment.

# 2026-11-11 — Consolidated pre-upload local sweep

At Frank's request, run later available checks before another publication rather than waiting for each serial CI failure. All17 inspected socket-free command groups now pass after repairing two stale AB fixture calls to the removed departureOwnShared. The real current RAM-only navigation object is executed without substituting product logic: acknowledged shared writes do not become a leave prompt, while local input/modal and UNKNOWN remain visible; same-account tab ownership, saved global cutoff, subsequent ACK/identity retirement and zero-request repeated inspection remain checked. The unchanged legacy/invalid-scope/foreign receipt/revision-zero negatives remain. The attribution/prepared suites pass57; register both in the existing integration Begin step without removing any prior suite.

The sweep also passes canvas180, process lifecycle90, FQC route/matrix/readiness87, shared submission222, master authority54, terminal/receipt214, startup16, incident42, v1922, observation state23 and two existing V3 scripts. Seven synthetic native-authority/transport/source entry files pass; FQC contract17 passes with its one socket-requiring record-oracle case explicitly not run. Observation route/client direct scripts pass. These overlap existing evidence and are not a total coverage claim. Current native browser/root Worker cases remain unavailable locally under the prior socket/ptrace restriction. Step36 compiled root cause is still unresolved; the candidate contains diagnostics, not a claimed fix. GitHub Windows ZIP/Pwsh/clean-install and native compiled checks still require the authorized CI environment. No test deadlines/assertions are reduced. No real data, schema, merge or deployment change.

Local consolidated candidate has12 changed paths: the prior ten plus tests/shared-draft-tab-attribution.test.mjs and .github/workflows/process-platform-integration.yml. Earlier nine-file upload was denied and known not executed; the prior ten-file diagnostic question is superseded by this final consolidated scope. No new upload has been attempted. Public #104 remains Draft5707352; UNKNOWN32 is not replayed.

# 2026-11-11 — Step36 unresolved; bounded diagnostics prepared locally

5707352 Local safety naturally completed failure: step7 matches the unchanged equipment-sent-batch test259/261 rejection reproduced locally, and step36 again times out at begin-recovery-browser83 after original receipt200. Steps37–57 skipped; role-layout and delivery browser preceding Begin passed. Artifacts are empty. The e3b8a17 nine-file equipment repair remains correct locally (282/182/43 plus lint/types/build/preflight PASS), but does not cover the repeated compiled failure. Its upload was rejected as a later modified payload outside the exact earlier approval; no tree/ref was created and no retry occurred.

Private socket-free probes using the exact browser seed, real handlers and actual shared client recover all four modules with one POST, original receipt, no remaining markers and account UNKNOWN false. The full IQC closure/load/post/reset/reopen/checkOperation probe also passes. Last IQC write in CI is only a clue; no module/cause is proven. Do not change production logic from that inference, extend the browser timeout, remove assertions, rerun/cancel CI or switch executors around the native restriction. Add one browser-fixture edit and tests in the existing Begin suite for failure-only allowlisted diagnostics and privacy-negative verification; these initially expanded the public candidate to10 paths. The consolidated local sweep below adds two more paths; all12 require a new exact public scope. An exact pinned inverse proves every original browser assertion and its30s deadline unchanged. No full repair or compiled/staging acceptance is claimed.

# 2026-11-11 — Equipment step7 compatibility repair, local pending active CI

5707352 Local safety run42954544869/job130306421564 is still running but step7 failed. Complete job logs were unavailable (GitHub BlobNotFound404); the exact five inspected memory-only suites independently reproduce281/282 PASS, with only equipment-sent-batch.test.mjs:259 missing the expected unresolved-Begin rejection. The previous generic stale-idle discovery guard interfered with equipment's explicit permission-renewal contract. Narrow that guard to /api/process-authoring/workflow, preserve the equipment test unchanged, and add non-authoring explicit-observation tests so this boundary cannot silently broaden again. Keep the original authoring receipt/anti-resend fix and sent-marker protections. Do not publish while the current workflow is active: its concurrency policy would cancel it. No CI rerun/cancellation, native local retry, real data, UNKNOWN32 replay, merge or deployment.

# 2026-11-11 — Begin receipt stale-idle runtime fix

Published e85b048 Local safety run42943336090/job130270108084 passes steps1–35, including bootstrap13; step36 fails the unchanged compiled Begin recovery browser assertion after original-operation receipt200. Memory-only actual-client reproduction isolates one process-authoring failure out of74 tests: an idle stale transport can capture a later runtime's marker during account inspection and retain invalid evidence after the successor clears it. The product fix prevents only that stale empty acquisition; original captured/invalid records retain all UNKNOWN/owner/admission guards. Six module successions and stale owned-marker/identity/epoch/pagehide negatives cover the boundary. Local220 receipt/module/readiness/cache/source/deadline checks, lint, nonincremental TypeScript, source preflight and exact product build/postbuild-auth check PASS; overlapping tests are not a coverage sum. The native browser scenario, its30s deadline, exact receipt, zero-extra-POST and unchanged-server-data assertions remain intact. Local native execution remains unavailable under the earlier socket/ptrace restriction; do not retry or change executor. Final head CI must validate compiled recovery; no old CI result substitutes for it. Full requirements, UNKNOWN32 and joint/staging acceptance limits remain as recorded below.

# 2026-11-11 — Local bootstrap policy-metadata continuation

Published #104 head8d78c70 passes five module workflows; Local safety run42934382324/job130240714452 passes steps1–32 then fails step33 on the expected DTO missing draftReviewPolicyActive:false. Steps34–57 were not functionally run. Local test-only changes preserve the complete observed response, insert one explicitly inactive field into the fixed v20 expectation, and reject 81 mutations for each owner/reader. All 13 bootstrap groups pass, including separate real-handler active-policy checks in four synthetic memory formats with explicit audit provenance, fresh-call revocation, no private control/role delivery and zero writes. Existing legacy fallback/read-count/storage/epoch/final-session negatives remain. The two modified bootstrap scripts are outside the previous exact six-file public-upload approval; retain this follow-up locally and report its full payload before any upload. No production code, policy activation, schema, real accounts/data, UNKNOWN32 replay, merge or deployment changes.

# 2026-11-10 — Access-template policy-state contract

Local safety run42867042538/job130008127877 stopped at step32 because effectiveAccess now deliberately exposes draftReviewPolicyActive:false for legacy state. Keep that runtime contract: compare every historical field plus explicit false, reject missing/spurious metadata or grants, and test active policy independently with real synthetic audit provenance, fresh-call revocation and malformed-layout fail-closed behavior. Compose the exact Canvas inverse before the unchanged historical authorization guards; never remove fields from the observed DTO. The dedicated integration workflow now runs this regression earlier. Local validation: seven groups/116 exact legacy comparisons, policy12, actual page roles14, historical source guards91, cleanup16, lint and nonincremental TypeScript PASS. These overlapping checks are not a coverage sum. No policy marker, live account, data, merge or deployment is changed. Full requirements and combined-PR/staging acceptance remain incomplete as recorded below.

# 2026-11-10 — Transfer fixture acquisition cleanup

A navigation error before setup returned could leave the browser/Worker outside the caller's finally block. The test-only patch closes acquired resources on setup failure and preserves both setup and cleanup errors; no native assertions or wait budgets change. Pure fault injection runs without sockets or browsers. The dd9be45 CI is terminal: five module workflows passed; Local safety failed at the separate access-template policy-state assertion. The cleanup patch can accompany that next test-only update; no running CI is cancelled or rerun.

# 2026-11-10 — IPQC comparison single-Save notices

The source comparison preview and adoption result now direct users to finish the operation and press one Save, without a removed synchronization step. Source-adoption regressions use the actual current-stage renderer and single atomic Save; unsent assignments stay in the form and source libraries remain unchanged. No data-model or permission changes, merge or deployment.

# 2026-11-10 — Revision messaging and post-failure safety continuation

71feb2f five module workflows passed; Local safety passed steps1–30 and the previous Flow/FQC/read-scope/departure/Fit fixes, then failed on a later shared-client fixture expecting Submit-only revision text. All three client modes now verify the correct Save/Submit-neutral bilingual message plus raw revision409/Save fences, keeping quota/UNKNOWN/actor/immutable-error negatives (10 groups each). Actual Canvas/controller/handler race stack139 and exact panel differential17 pass. Of61 later scripts,60 now pass; one indirectly launched native AB fixture is blocked by socket/ptrace and was not retried. #103 fixed22567b2 remains independent; original policy-only union evidence81791d1 is historical. [Full evidence and blockers](docs/acceptance/process-platform-integration-20261110.md). No product edits, UNKNOWN32 replay, real data, merge or deployment.

# 2026-11-10 — Lifecycle and Local safety continuation

88f8 five module workflows passed, including original AB C native 17 cases; Local safety failed two stale fixture extractions. Both affected scripts now pass with full DOM/guard/CAS assertions retained (IPQC 8 groups, Flow 114). New actual memory-backed page lifecycle 16 and role 14 checks join dedicated CI. #103 has five product overlaps requiring semantic composition; offline policy-only union passes 17 checks but is not merged acceptance. See [matrix and precise blockers](docs/acceptance/process-platform-integration-20261110.md). Follow-on synthetic checks found five stale contracts: own Return versus final approval (179 paired cases), exact approved-history route composition (37 pairs/74 GETs), removed master scheduler, RAM-only unsent departure with durable UNKNOWN quota/tamper guards, and removed undo/redo staying inert during Fit. All five now pass locally; the separate poll-wiring test also requires master scheduler/callers absent while retaining all six other legacy producers and IQC owner negatives. Five additional entry-performance VM suites pass. Final successor CI must verify them. No product edits, marker activation, real data, UNKNOWN32 replay, merge or deploy.

# 2026-11-10 — Full process integration candidate, incomplete acceptance

Draft #104 includes Canvas Save/departure/grouped conflict/history/count changes plus AB/C catalog and LINES independent-owner dependencies. Core 510 and history/policy/bundle 88 synthetic cases pass; actual SQLite/MapR2 page handlers and synthetic UI have dedicated regression tests. Trusted layout/review-policy markers remain off. Main #77/#96/#99/#100 are preserved, #101/#102 remain closed sources, #103 account work is separate. [Twenty-item matrix, UNKNOWN32 boundary and outstanding real acceptance](docs/acceptance/process-platform-integration-20261110.md). PROCESS master repaint from the original UNKNOWN32 operation was not replayed. No data migration, real ACL, merge or deployment.

# 2026-11-09 — Process platform stage catalog batch

Isolated b06394c successor with main d4ac309 (#98) merged handles the missing approved custom types when adding a stage. It does not absorb the concurrently dirty unified-draft/canvas work. [Tracking matrix](docs/acceptance/process-platform-tracking-20261109.md) records ownership, sources, tests and outstanding decisions. No business data/schema/account permissions changed; no merge/deployment/live acceptance is implied.

## 2026-11-09 — Routine FQC explicit generation candidate

Independent successor to merged main b06394c. Routine FQC removes its fixed interval and generates eligible work only on normal entry or explicit Update; stale view failures are fenced. Other modules, shared clients, backend and schema stay at main. [Behavior and verification limits](docs/acceptance/routine-fqc-explicit-generation-20261109.md). No deployment or live-data change.

# 2026-11-06 — Role-template layout candidate

UI-only matrix alignment/disclosure fix, with main `339df75` (#89/#90) integrated; independent documentation headers retained. V41 follow-up adds workspace-width role placement and short-dialog scrolling; expanded full-page evidence retains the separate Windows visibility CI gate. No permission/data/API policy changes. [Scope, isolated/compiled browser checks, readonly mapping and Draft PR boundary](docs/acceptance/role-template-layout-20261106/README.md). No merge/deployment; original reference image download failed and pixels remain unviewed.

## 2026-11-06 — IQC numeric-rule advisory

Nonblank invalid batch numbers now receive an inline Chinese/Vietnamese advisory while local Apply, atomic Save and server Submit policies remain unchanged. Blank/custom/source/time and decimal policy are preserved; no schema or live-data changes. [Synthetic UI/API evidence and remaining gates](docs/acceptance/iqc-number-hint-20261106/README.md). Independent Draft candidate; no merge or deployment.

## 2026-11-06 — Access queue read race follow-up

The Draft #86 candidate fences access-list replies by request generation, status filter and cursor, and prevents a prior event's textarea from accepting input during a pending read or writing into a new event. Deterministic synthetic response-order coverage is added. The original business receipt/no-resend path is untouched; cold first-capability offline reporting remains a documented gap. Verify the new exact head and CI separately; no migration, activation, merge or deployment occurred here.

# 2026-11-05 — Feedback integration with merged main

Integrate main `bad04632d354f290850632976bf6eb69b8e2d3c9` (#85/#87) into Draft #86. Main pre-dispatch proofs, transfer, A/B and PROCESS late-input/ACK readback safeguards are retained; only metadata observations are added. Exact byte projection and historical inverses remain strict. Cache references combine both changes. Access collection remains default-off, candidate schema is not adopted, cold-start reporting gaps remain, and no live data/migration/merge/deployment occurs. Exact-head evidence and remote CI must be evaluated separately.

# 2026-11-05 — Reporting review follow-up

Cold reporting startup before any verified capability is intentionally memory-only: no unverified persistent collection; reload can lose that central copy while the original unknown guard remains. UI states the gap and current-queue scope. Full offline navigation without a cached shell is unsupported; reopening an identified original client may observe again, without business resend.

Observe confirmation now advances the event version once and retains first verification time. Both ZIP sources pin a hash of the authorized export projection plus selected image metadata, in addition to version; stale content rejects before archive creation, while frozen accepted retries retain their original archive. No original receipt access expansion, schema migration, live data or deployment. Exact synthetic API and compiled-browser evidence must be checked at the candidate HEAD.

# 2026-11-05 — Feedback CI follow-up

At 4818263, Local safety step 13 reproduced a stale shell-script inventory assertion: 50 bundled sources versus the former 49 after adding the event reporter. The focused candidate updates that inventory in both the unit and compiled root-entry checks, and asserts the reporter occurs once before the shared client; native responses still require exact source-derived bytes. At 7856c71, step 21 also exposed the former shared-client cache tag in the navigation contract. The candidate pins the actual events tag, explicitly verifies reporter/feedback-entry uniqueness and order, and leaves unchanged modules on their existing Begin tags. Existing bundling, source-byte/order, cache, safety and performance contracts remain. No production code, authority, data, migration or activation changes; remote checks must be evaluated at the follow-up HEAD.

# 2026-11-05 — Approved retention and per-source ZIP (local only)

Latest user decisions approve recoverable event/notes history with no automatic deletion and a separate ZIP per source. The local candidate implements read-only export review, authorized screenshots for helper only, minimal access metadata/notes, selected-only size-bounded packages, frozen retries and explicit generated/download distinction. See [current requirements and capacity](docs/specs/current/WEB_FEEDBACK.md). Original receipt/unknown protections remain independent. PR #86 remains a08384a; follow-up publication, migration adoption, site activation, merge and deployment have not occurred. Exact-head verification is reported separately.

# 2026-11-05 — Minimal access-event collection follow-up (local only)

Draft PR #86 remains pinned to approved a08384a. The separate local follow-up collects only approved metadata and follows existing view/edit/exchange permissions, without other-account receipt access. Retention is now approved: keep open and recoverable handled events/notes without automatic deletion. Candidate SQL and owner-isolated reporting queue remain default-off pending rollout adoption; no migration adoption, data change, merge or deployment. Raw input/media/secrets are excluded. Exact validation is reported separately; not all legacy scopes or module lifecycles are covered.

# 2026-11-05 — First feedback dual-source candidate (historical scope)

Independent from main `2b58eae`; only feedback UI/API, synthetic tests and focused documentation. Helper pending/completed views reuse existing storage and authority. Access-confirmation source is explicitly disconnected; centralized retention/authorization/history and the new export format remain decisions. No shared workflow/client changes, migration, live data, merge or deployment. Exact validation is reported with the candidate commit; source and test files describe partial implementation only.

## 2026-11-05 — PR87 Windows A/B follow-up

Native Windows `4a9f2ec` logs expose two original failures: a pending scope-permission completion redraws the new-error form after typing; the narrow photo assertion can precede decode. The controller now captures input only for the unchanged owner (actor object/id, epoch/delivery, scope/generation, host/lifetime/client) and supplies that guard to the permission request. Stale replies cannot capture/repaint. The photo test awaits real decode before its unchanged complete/naturalWidth assertion; no test timeout or business/permission assertion is relaxed. The PR87-only diagnostic now checks out GitHub's PR merge commit, matching GITHUB_SHA and the unchanged source guard. [Reproduction, verification and remaining gates](docs/acceptance/draft-save-batch3-20261105/README.md#pr87-late-permission-input-and-photo-decode-follow-up).

## 2026-11-05 — Third-batch local source integration

Fixed equipment #81, IPQC A/B #82, PROCESS #83 and FQC transfer #84 merged by ancestry onto merged #85; no upload/main merge/deployment/live-data change. Shared exact-route, permission, ACK/readback, unknown and historical-source contracts are composed semantically. Final verification ledger and recoverable artifacts accompany the task handoff. [Scope, merge decisions and evidence boundary](docs/acceptance/draft-save-batch3-20261105/README.md).

## 2026-11-05 — Draft PR85 Save readback follow-up

Current integration is [Draft PR85](https://github.com/franktsai0421/process-os-sites/pull/85), targeting main after the separately completed PR77 merge. Earlier upload-denial entries below are historical snapshots; their public-disclosure approvals were subsequently obtained and publication succeeded. Keep Draft; this task does not merge, deploy or alter review/protection state.

The actual AB/C bridge/handler reproduction at `25b35d39` found successful Save ACKs incorrectly falling through receipt recovery because POST control lacked fresh permissions. The follow-up reads authoritative state directly: normal Save is one POST + one GET + one CAS; lost ACK retains original receipt GET + authoritative GET and never resends. Readback refusals retain the sent operation instead of becoming write-rejection proof. Identity/epoch/delivery, generation, fresh access and original receipt checks remain; all four catalog fault-policy HOLD decisions are unchanged. Shared-client pin advances to `20261105-batch2-integration2`, preserving module tags and the exact server source inverse. [Reproduction, paired measurements and gates](docs/acceptance/draft-save-batch2-20261105/README.md). Final exact-head CI is recorded on PR85 without a reporting-only commit after verification.

## 2026-11-05 — Second-batch isolated integration

Tooling #78, latest BOM #79 `8c4a73b` test follow-up and AB/C #80 are locally integrated on fixed #77 with exact source projection and module cache contracts. The follow-up preserves the union hash, adds raw-Buffer rejection, ten dual-source contract cases, five-module historical rejection and the Windows test gate; product bytes are unchanged. Local integration, build and focused/compiled regressions PASS. Public GitHub source upload was denied by automatic approval review; no remote integration branch/PR was created and full integrated Windows CI is BLOCKED/NOT_RUN. Preserve the local branch/bundle pending exact public-publication authorization. No IPQC A/B candidate, main merge or deployment. [Evidence and gates](docs/acceptance/draft-save-batch2-20261105/README.md).

## 2026-11-05 — Tooling second-batch dependent candidate

Tooling local edits / atomic Save builds on fixed PR #77 `0af6d57e912e5615250959c9e76210fecd55d96b`. Keep dependent PR base `integration/draft-save-20261104`; no repeated first-batch patches, merge, live-data operation or publication. [Implementation, isolated tests and remaining gates](docs/acceptance/tooling-local-save-20261105/README.md).

## 2026-11-05 — BOM dependent atomic-Save candidate

BOM-only increment from PR77 `0af6d57`: one ordered atomic Save, edit grants Save, checked silent departure and original-receipt Begin/Save recovery. Shared opt-ins must be semantically integrated with PR78/A/B. No merge, deployment, real data, migration or account change. [Scope, evidence and unrun gates](docs/acceptance/bom-atomic-save-20261105/README.md).

## 2026-11-05 PROCESS master local Save independent candidate

`feature/process-local-save-20261105` starts at fixed #80 `d05a85eab2a49e735a604078873578898edf1535`; intended PR base remains `feature/abc-local-save-20261105`, depends on #80→#77. Templates/name/type/photos and machine master use local input plus one guarded atomic Save. Receipt-only recovery and stage/reference/permission guards remain. [Implementation, verification and outstanding gates](docs/acceptance/process-local-save-20261105/README.md). Do not merge/deploy or mix the separately denied second-batch integration into this branch; routine FQC is excluded.

## 2026-11-05 — AB/C local editing / atomic Save dependent candidate

`feature/abc-local-save-20261105` starts from exact #77 `0af6d57e912e5615250959c9e76210fecd55d96b`. AB/C products/categories/routes and line/stage entry complete locally, then save ordered guards and snapshot through one CAS. Scoped durable Begin/Save recovery, permission/reference/history protections and pinned PROCESS stage approval remain. [Evidence, shared-file integration delta and remaining gates](docs/acceptance/abc-local-save-20261105/README.md). No merge/deployment/live data; BOM/tooling/IPQC A/B candidates are not included.

## 2026-11-05 — FQC 檢具移轉並存取候選

追加 preflight GET 503 的 0 POST 孤兒 intent 修正：只有私有 exact-attempt 未發送證據可退休自己的 intent，404／公開 notSent flags 無效。新最終 HEAD／CI 另核對。

目前追加審查修復：明確設備同值重選也須在最終 CAS context 有效；來源先持久化 Begin ID，FQC-only beginWithIdentity 保留原身分且不自動續存。最終新 CI／獨立複核另核對。

接續 #84／45545ef 實作已確認的 FQC 移轉並存取。一次 CAS、原操作唯讀恢復與跨頁未送表單保全；未合併或部署。 [實作與驗證界線](docs/acceptance/equipment-transfer-draft-20261105/README.md)。

## 2026-11-05 — 跨品質檢具替換安全候選

本輪跨品質檢具替換沿 #81 固定基準獨立修正；不自動保存品質草稿，#82／#77 相依與待決保存範圍分開。 [範圍、待決與驗證](docs/acceptance/equipment-transfer-draft-20261105/README.md)。

## 2026-11-05 — 檢具本機編輯／原子 Save 獨立候選

後續：已依明確同意建立 Draft PR #81，仍 depends on #77、未合併／部署。舊 workflow／validation 的 LOGIN_LIMIT_UNAVAILABLE 已定位為 fixture 缺 DB.batch／既有 schema；合成 SQLite 修復在候選與固定基準通過，未動產品登入限制。兩個測試／文件提交已上傳至 `277964a`；其 exact-head CI 通過共用離頁／送審與檢具測試，另暴露舊伺服器來源契約未接檢具 opt-in 的固定雜湊。已補精確三處逆轉且保留全部原歷史 hash／offset／未知來源拒絕斷言，產品未變；最終結果須看最新 head CI。[修復、CI 證據與跨品質替換待決邊界](docs/acceptance/equipment-local-atomic-save-20261105/FOLLOWUP.md)。

由 #77 / `0af6d57e912e5615250959c9e76210fecd55d96b` 建立 `feature/equipment-atomic-save-20261105`。完成表單只留本機，原 guards 下的一次 Save 保存檢具全模組；原收據恢復與無提示離頁保留 unknown barrier。跨品質設備替換維持既有各 scope Apply／manual Save，完整統一尚需交易邊界決策；不能宣稱已全部完成。不合併／部署或變更真實資料。 [實作、驗證、既有 fixture 失敗與交付界線](docs/acceptance/equipment-local-atomic-save-20261105/README.md)。

## 2026-11-05 — IPQC A/B local editing and atomic Save candidate

Draft [PR #82](https://github.com/franktsai0421/process-os-sites/pull/82), **depends on #77** `0af6d57`; intended base `integration/draft-save-20261104`. A/B forms, photos and matrix stage locally; one employee Save uses identified Begin only for initialization, then guarded atomic module Save. Original receipt recovery and safe unknown departure reuse the exact scoped #77 core. Edit includes Save; create/delete/submit remain separate. Prior candidates retained; the old denied delivery remains excluded. New acceleration source was separately authorized and uploaded. [Evidence, limits and handoff](docs/acceptance/ipqc-ab-draft-save-20261105/README.md). Legacy caller tests are now migrated in place to current-source browser/handler checks; owner/completion fences and reload-without-snapshot recovery are covered. CI follow-ups migrate departure/submission/polling VM fixtures and compose a strict AB source inverse with the unchanged historical Begin proof. The entry follow-up restores confirmed-Save/read-denied feedback and strict epoch/delivery admission before any GET/POST; no backend permission, server protocol or safety-budget change. See the same report for validation and native Windows limits.

## 2026-11-04 — Unknown Begin follow-up in Draft PR77

The isolated candidate adds identified Begin and durable receipt-only recovery for FQC/IQC/IPQC C/process authoring. Preserve pending operations, local comparison bases and existing data; no blind retry, cleanup, merge or deployment. Exact-head CI and compiled browser results must be checked separately from prior cfb5429 success. [Current evidence, V39 source gap and remaining gates](docs/acceptance/draft-save-integration-20261104.md).

## 2026-11-04 — Draft PR77 independent-review follow-up

Fixed the reviewed IQC unsaved Submit, canvas reused-saved-ID acknowledgement and IPQC C create/delete batch-order issues in the same isolated integration branch. Preserve explicit Save, exact receipt recovery and genuine peer-conflict guards. [Latest evidence and remaining gates](docs/acceptance/draft-save-integration-20261104.md). No main merge, publication or business-data changes.

## 2026-11-04 — 隔離草稿整合候選（未合併／未發布）

FQC #74、IPQC C #75、IQC #76 在獨立 integration 分支語意整合；畫布004b2ff已交接並納入，追加檢查式無提示離頁與跨模組驗證。共用離頁／收據與快取保留各模組範圍，修復舊草稿首次保存相容性。[來源、測試與剩餘門檻](docs/acceptance/draft-save-integration-20261104.md)。

## 2026-11-04 — FQC 草稿流程統一與加速首階段候選

Based on main `85fa4a3`, independent `feat/fqc-single-save-20261104`: local editing, atomic shared Save, cell merge and checked automatic departure. No live data cleanup, merge or deployment. [Scope, test evidence, legacy inventory limits and integration risks](docs/acceptance/fqc-single-save-20261104/README.md).

## 2026-11-04 — IQC local editing / atomic Save candidate

Independent branch from main 85fa4a3. Local Apply, guarded atomic Save and opt-in silent departure; legacy shared data remains intact. No deployment. [Evidence and integration gates](docs/acceptance/iqc-local-atomic-save-20261104.md).

## 2026-11-04 — IPQC-C create-item independent candidate

Fixed necessary-record creation read, atomic allocation update, post-storage session check and a bounded 45-second create-item wait. Isolated tests and independent review passed; real latency/original unknown remain unverified. Draft PR #73 is open. Follow-up narrows the mandatory create readback and adds measured POST+GET evidence; original unknown stays intact. No deployment/FQC V31 change. [Scope, evidence and limits](docs/acceptance/ipqc-c-create-20261104.md).

## 2026-11-04 — FQC #72 integration with merged IQC #71

Integrate main `6247c00220bf366e41c92c5b684d9f9744076cad`, retaining IQC unknown-result recovery/timing and FQC bounded read overlap. Both document histories remain below. Integrated-source regressions, build, independent review, paired performance against main6247 and complete CI are separate gates from earlier candidate results. [Current evidence](docs/acceptance/fqc-flow-performance-20261104/README.md). No PR merge, deployment, live data change or V31 unlock.

## 2026-11-04 — FQC flow latency candidate

[Draft PR #72](https://github.com/franktsai0421/process-os-sites/pull/72) from main `3594944`: bounded five-aggregate GET overlap for FQC reads and Apply/Save, retaining fresh readback, authority phases, integrity validation and CAS. Full CI found overly broad POST admission; the follow-up excludes mixed Begin and unsupported commands without changing the original integration assertions. No deployment, live record change or V31 unlock. [Measured scope, regression evidence and limitations](docs/acceptance/fqc-flow-performance-20261104/README.md). This candidate does not diagnose or repair IQC.

## 2026-11-04 — Independent IQC unknown-result candidate

Based on main `35949445`, branch `fix/iqc-unknown-operation-20261104`. Preserve the live unknown operation; no retry, lock clearing or deployment. Longer client waiting is not a speed improvement. Draft PR, exact-head CI and final independent review are reported separately. [Scope, tests and limitations](docs/acceptance/iqc-unknown-20261104/README.md).

## 2026-11-03 — Simple draft departure follow-up

A separate draft branch extends simple input abandonment across ordinary draft adapters and process authoring. #66 now integrates IQC #70/main `f1a16f9` after #65/#67, preserving all three prerequisites. Prior-head CI failed one FQC fixture setup deadline before abandonment; independent FQC browser files now run sequentially with all assertions, deadlines and internal races intact. Fresh exact-head CI and independent review remain required. #68 waits for #66; do not merge #66 or publish the test site before the coordinated completion instruction. All-pages support is NOT complete: non-FQC unknown and feedback paths remain blocked/unimplemented. Do not merge/release as complete user acceptance. [Scope, evidence and blockers](docs/acceptance/simple-draft-departure-20261103.md).

2026-11-03 IQC language follow-up: targeted pending-label/message text updates preserve open details and unsaved forms during same-page Chinese/Vietnamese switching; browser reproduction and verification are recorded in the IQC acceptance note.

2026-11-03 follow-up: nonblocking IQC frequency/supplier counts remain visible separately; legacy shared-draft fixtures now assert the existing revision, no-change and unsaved-content contracts. Baseline reproduction and final evidence remain in the linked IQC acceptance note.

## 2026-11-03 — IQC content-issue source correction (local only)

Draft missing counts now use the same server content checks as submission; import notices are separate, unknown results stay unchecked, and fixed-case results retain their original snapshot source. No business-rule/data/permission change. [Implementation, tests and limits](docs/acceptance/iqc-content-issues-20261103/README.md). No push, PR, merge or deployment.

## 2026-11-03 — FQC PR #65 departure simplification

Current task follows the user’s later preference: abandon unsent input and browse other pages, with no new input archive or restore UI. The unmerged checkpoint implementation was removed. All-draft-page support is a separate expansion because process canvas discard can perform server rollback. PR #65 and the old live v37 session are not declared deployed/fixed; complete CI and independent review remain gates. [Evidence and limits](docs/acceptance/fqc-authority-body-20261103.md).

## 2026-11-03 — FQC authority-body compatibility candidate

Based on fetched main `f23fb5e` (merged #63/#64), this candidate fixes normal serializer-produced authority audit bodies being rejected by ordinary FQC Apply/Save. SHA/JSON, current permissions, revocation, CAS and receipt-only unknown recovery remain enforced. No live data, account, schema, merge or deployment changes. Root-cause scope, isolated regression and unresolved historical-operation limits: [acceptance](docs/acceptance/fqc-authority-body-20261103.md).

## 2026-11-03 — Remove PR #61 speed diagnostics

Removed the diagnostic page/API, browser recorder, timing wrappers and dedicated tests/documents at the user's request. Normal login, authorization, revocation, storage/CAS and merged #62 FQC behavior remain. No schema, business data, account, access or runtime-setting changes. [Removal acceptance and release gates](docs/acceptance/remove-navigation-diagnostics-20261103/README.md). Full CI log audit also found and repaired an existing equipment Begin fixture/runner false-success defect; product code remains unchanged by that follow-up. See the same acceptance report.

## 2026-11-01 — FQC conflict Discard recovery (#60 / local #59 integration)

Original Draft #60 passed supported CI on merged #58 / `0008df7`. The local integration now preserves merged #59 / `77e62ce` UI and advances only the two changed JS cache versions; it is not yet published. The separate #56 tests-only handoff is not included. The exact scoped repair and verification boundaries are maintained in [one acceptance note](docs/acceptance/fqc-conflict-discard-20261101/README.md). Unknown and other operations stay blocked; no employee data, permission, schema or deployment change. Integrated exact-head native/CI and source review remain release gates.

## 2026-11-01 — FQC required dependencies (independent local follow-on)

Baseline is merged #57 / `848be13da54c7ae747bcdd96df19e01129fe980a`; that earlier release is not this candidate's acceptance. This branch implements the separately approved FQC necessary-dependency fault boundary for ordinary records-v1 Apply/Save only. GET/terminal freshness and all other commands remain unchanged. No employee data, schema, accounts, deployment/access or Site changes. Exact closure, tests, performance limitations and remaining gates are maintained in [one engineering note](docs/FQC_REQUIRED_DEPENDENCIES.md). Not yet published or deployed; older entries below retain their original historical context.

## 2026-11-01 — FQC Apply ACK acceleration follow-on

Exact versioned Apply-only ACK omits duplicate POST live bodies after unchanged full projection validation; full fresh terminal GET, receipts, ownership and all fault/CAS checks remain. Synthetic n5 existing Apply 92.73→54.18 ms, wire 801,066→400,825 bytes; R2 counts unchanged, no live timing claim. See `docs/acceptance/fqc-apply-20261101/README.md` and reproducible benchmark. First CI lint found one test-only await diagnostic; fixed without weakening assertions. No migration/data/Site/deployment change.

# FQC Apply reliability — independent candidate

The current FQC early-abort repair, all-Apply caller coverage and verification boundaries are in [the isolated acceptance note](docs/acceptance/fqc-apply-20261101/README.md). It is based on merged #55 and does not incorporate routine-FQC, AB performance, login or canvas candidates. No Site/data/account change or deployment.

# #54 dot 本地整合（未發布）

最新來源、手動同步邊界與驗證進度見[本地交接](docs/acceptance/PR54_DOT_INTEGRATION_20261030.md)。#51/#52成果保留；私人43條另候選。下方 #54 原始報告保留其當時版本與限制。

2026-10-30 公開來源分支交接：[dot 最新交接](docs/acceptance/performance-draft-20261030/DOT_GITHUB_HANDOFF.md)。依使用者新授權，僅將本任務必要程式、測試與文字報告提交至 `handoff/sitewide-performance-drafts-20261030`；保留原基準，不合併 main／#51／#52、不建立 PR 或部署。舊文「未 push」是各驗收時點紀錄，遠端交付以此次 Git HEAD 核對為準。

2026-10-30 製程平台續修：最新狀態與完整交接以[本輪報告](docs/acceptance/performance-draft-20261030/PROCESS_PLATFORM_ROUND5.md)為準；[規則與剩餘建議](docs/acceptance/performance-draft-20261030/ROUND5_RULES_AND_REMAINING.md)、[獨立審查](docs/acceptance/performance-draft-20261030/ROUND5_INDEPENDENT_REVIEW.md)。接續原未提交工作，新增製程 Begin／Apply／Save 與 IPQC 讀取優化、製程三選項離頁及撤銷結果唯讀恢復。其餘模組不能沿用製程驗收。交 dot 統一上傳與整合，未 push／PR／merge／發布。下方各輪為保留的歷史交接，其「三選項未接入」是當輪狀態。

2026-10-30 最後收尾：[讀取／寫入／載入與矛盾交接](docs/acceptance/performance-draft-20261030/FINAL_OPTIMIZATION.md)、[規則與未完成清單](docs/acceptance/performance-draft-20261030/FINAL_CONTRADICTIONS.md)。減少畫布／草稿／基準比對重複工作，補本人撤銷ABA保守拒絕；完整Worker測量與同程式對照顯示明顯波動，不宣稱全站穩定500ms。三選項UI仍未接入；交dot統一整合，未發布。

2026-10-30 最新續作：[500ms 第三輪實測與完整交接](docs/acceptance/performance-draft-20261030/PERFORMANCE_500MS_ROUND3.md)。本輪加入 Excel 按需載入、審核 render／PROCESS 序列化優化；入口 39／51 項中位 ≤500ms，仍有超標與回退。未發布，原三選項 UI 待完成。

2026-10-30 續作：[500ms 入口優化、五輪前後量測與 dot 交接](docs/acceptance/performance-draft-20261030/PERFORMANCE_500MS.md)。共用樣式／腳本建置合併已驗證；未發布，三選項離頁仍待完成。

本輪進行中：[20261030 導航修復與待完成項目](docs/acceptance/performance-draft-20261030/README.md)。

# #51 → #52 順序整合候選（僅本地）

共同檔案已語意整合，本次不包含舊資料自動轉換，新增轉換專用程式已移除；交付順序與保留行為見[整合紀錄](docs/acceptance/PR5152_SEQUENCE_INTEGRATION_20261030.md)。獨立兩候選均保留，遠端 PR/base 未改。

# PR #52 本地整合候選（未推送）

一般線別／工段修正保留，本次不包含舊資料自動轉換，新增轉換專用程式已移除；來源、決策及相依見[整合交接](docs/acceptance/PR52_MAIN_INTEGRATION_20261030.md)。

# 線別與工段：指定分支交接

`handoff/lines-stages-final-20261030` 收錄本任務五個既有本機提交及其後未提交成果的必要程式／測試，從原始基準 a870fc5882a1ec6ebe3308e540c1c69282e05dc1 整理，不合入其他 AB/C 任務。原始本機成果完整保留；公開分支排除資料、憑證、ZIP、截圖與產生報表。版本、測試、既有格式相容及未完成事項，統一見 [DOT 交接](docs/acceptance/LINES_STAGES_FINAL_20261030.md)。不授權合併／部署。

# PR #51 已推送候選（未合併）

已正常 fast-forward 推送 e8c44a3855bc4cd2916f9a76903ae05b6875a413，保留最新 main 及 AB/C 成果；來源、衝突處理與驗證界線見[整合交接](docs/acceptance/PR51_MAIN_INTEGRATION_20261030.md)。#52 及全站離頁新方案分開。

本次 AB／C 產線與類別＋草稿切頁修復交給 dot 審查及建立 PR，最新公開來源交接見[AB／C 交接](docs/acceptance/AB_C_DOT_HANDOFF_20261030.md)。分支 `handoff/ab-c-final-20261030`，基準 `a870fc5882a1ec6ebe3308e540c1c69282e05dc1`；不整合線別／工段任務，不合併或部署。原始本地成果與證據保留。

測速／驗證工具補件（2026-10-30）：五個本機腳本已整理為參數化工具，輸出不覆寫歷史文件；規格、使用方式與針對性驗證見 [補件說明](scripts/benchmark/README.md)。產品功能與資料模型不變，圖片／trace 保留待安全附件交付。

補件審查已修正 preview smoke 跨來源 redirect 缺口與新增測試的 typed lint；CI 增加 Python／Node 工具及兩個 loopback 的 redirect 回歸。等待 root 核對本地提交及遠端 CI，尚未由此修復任務 push、merge 或部署。完整 runner 的 Linux 限制與 Windows 清理未驗證範圍見補件說明。

# 使用者權限 CLOUD 29102026 — 已修正，未部署

最新：[清楚權限修復／驗收交接](docs/acceptance/USERS_CLOUD_CLEAR_RIGHTS_29102026.md)、[設定→頁面→API 對照](docs/acceptance/USERS_CLOUD_PERMISSION_MAP.md)。使用者確認方案後完成簡化矩陣、明確依賴、獨立還原、5 個品質模組單獨保存／送審／撤回、線別範圍說明及發送查看者拒寫。基準 `2cac307f29b8017a2bb6dc5229d47720f2deab33`；完整編譯瀏覽器版本 `4b8c0d2ba5e6642f67eb13725a4c5212f4f5c9e6`；最終 UI build `33a1fd04a2abc9aeb2e2dd0477872f0ef2174223`（展開排列補修、完整頁面及五次測速補驗）；最終相依驗收分支 `cloud/users-permissions-layout-29102026`。各模組分支分開交接，不整檔覆蓋其他任務。

只用隔離合成資料；原站／正式站沒有修改。外部預覽及 Draft PR 受工具／GitHub API 網路政策限制仍未建立，PR body／base-head 清單已備妥；嚴格100ms開啟設定目標仍未達，真站效能與實體輸入法未驗證。不能標完整交付或放行整合。dot 須先核對 web-feedback-helper 與 ipqc-ab-read-ownership 的共用 index／讀取所有權等重疊，詳見交接。沒有 merge、auto-merge 或發布。

先前載入優化見[歷史載入報告](docs/acceptance/USERS_CLOUD_LOADING_29102026.md)；早期 audit-only 未修復狀態已由本輪候選取代，原始證據仍保留。

本次獨立候選：全站照片 CLOUD 29102026，基準 `2cac307f29b8017a2bb6dc5229d47720f2deab33`，分支 `codex/photo-standard-cloud-29102026`。已補做實際照片表單及小字放大修正。與流程修復 PR 分開，交 dot 按區塊整合；未合併或發布。入口與驗證見 [照片紀錄](docs/sites/PHOTO_STANDARD_CLOUD_29102026.md)。

首次進頁已拆量並局部減少遮罩後排版；五輪中位 708→658ms、最慢 759→927ms，完整流程 25 項通過，既有資產字串測試仍有 1 項失敗。見 [最新入口報告](docs/sites/PROCESS_ENTRY_PROFILE_29102026.md)。未發布既有站台。

流程資料補驗發現離開提醒缺口並局部修復；18 項原生離開／重整／背景恢復驗收通過。最後整合測速另見 [本輪紀錄](docs/sites/PROCESS_FLOW_DEPARTURE_PERFORMANCE_29102026.md)。

流程 CLOUD 29102026 最新產品來源 `74ab03f`：已補修流程專屬 reviewer 的平台載入，10 項審核／取消驗收與 39 項完整流程通過。已實際核對權限／小幫手固定分支：前三個共用 JS 無同檔變更，index 的最小入口補丁及文件衝突見 [整合核對](docs/sites/integration-cloud-29102026/README.md)；仍未建立公開預覽或 Draft PR。

流程 CLOUD 29102026 續修已驗：產品來源 `212a730`、瀏覽器 39 記錄及 native 14 組；名稱 Apply 併寫與真實 IME 事件修正。完整逐步清單、前後三輪測速、未測與公開交付阻礙見 [驗收](docs/sites/PROCESS_FLOW_CLOUD_29102026.md)。原獨立分支與 dot 整合界線不變。

本次獨立候選：流程資料頁面 CLOUD 29102026，基準 `2cac307f29b8017a2bb6dc5229d47720f2deab33`，分支 `codex/process-flow-cloud-29102026`。照片 PR 獨立；未合併或發布既有站台。實作、逐步驗收與預覽阻礙見 [流程紀錄](docs/sites/PROCESS_FLOW_CLOUD_29102026.md)。

本次獨立回報／小幫手工作： [隔離交付與 dot 整合事項](docs/web-feedback/20261029-isolated-helper.md)。分支 `codex/web-feedback-helper-20261029`；僅模組程式、專屬測試與文件，入口只更新 helper 快取版本。未 merge、未覆蓋任何 Site；公開預覽與 Draft PR 需要目前未提供的外部能力。建議 1–4 與 iframe 首幀修復證據見交付末段：同步暫代 iframe 畫面並恢復原節點，立即點擊診斷已通過；入口版本為 feedback7；最新明細局部更新、交接按需呈現及速度／雙語驗證見同一交付末段。下方其他工作的內容保持原樣。

# Isolated Sites implementation handoff

Current isolated performance candidate: [FQC readiness](AI_CONTEXT/modules/RUNTIME.md#2026-10-25-fqc-readiness-candidate-not-published).
Built from reviewed merged PR 24 commit `0620d0b7bca29888045a868ca027bf27c8baf9dc`
(tree `b989908f163345c75bce0f6adbf9f969f1d08e91`) without changing the release
checkout. The baseline sequential loader and a narrow active-equipment GET reduce
unneeded hydration, with actor/generation/event fences and no new client
permission round-trip or all-module revision retry barrier.
This candidate has not been pushed or published; full-page navigation is
unchanged. Exact local candidate commit/check receipts are retained by the task. All-major-pages persistent-shell design remains a separate material
lifecycle decision, not completed by this first bottleneck fix.


Current cloud-only candidate: [asset delivery read repair](AI_CONTEXT/modules/RUNTIME.md#2026-10-25-sites-圖片讀取候選未發布).
The frozen nine-file local handoff was hash/base-blob checked against Site source
`dbe84ce7b46c52f099df2be60136ec3970e0eb14` (reviewed GitHub baseline
`3f3b5594ae2103b782762809aaae6ef8fb2c26e3`). Cloud is the sole source writer;
the workstation task remains stopped. Exact producer fragments, bounded visible
asset scans and version metadata reads retain existing permission/adoption and
CAS fences. Compatibility and failed-body cleanup regressions were added during
review. Build stamps identify the reviewed baseline, not these uncommitted
changes. No commit/push/package/deployment or live data/session transfer occurred.
Synthetic checks are not live image, latency, memory or full owner/staff acceptance.
Historical phase notes below retain their original evidence boundaries.

Current local follow-up: [verification control cost](docs/sites/VERIFY_CONTROL_COST_REVIEW.md).
Three synthetic restricted GETs now execute 74 rather than 128 SQL statements;
fresh per-I/O authority/fence checks and all writes are retained. This patch is
uncommitted and not deployed. It does not implement version-19 recovery.

The [one-shot c273 observation](docs/sites/C273_OBSERVATION_20261024.md) was deployed
as private version 7. The owner observed matching 14,234 bytes/SHA in 675 ms;
the durable singleton receipt is retained. Observation was closed in env revision
14, deployment appgdep_6adc348aee848191a25e951c028f20a3. Recovery remains OFF.
Original request 787e1f35 remains unknown at version 19/cursor 272, with the lock
and charges unchanged. All payloads remain staged; no business restore/activation
occurred. Current readability does not establish the historical failure cause.
The preparation paragraphs below are historical, not current publication status.

Latest local follow-up: [restricted incident verification protocol](docs/sites/VERIFY_INCIDENT_PROTOCOL_20261023.md).
The default-off HTTP entry, separate persistent verify/audit scope and same-process
host are implemented locally. Evidence: 21 initial unit/schema, 6 compiled HTTP
and 7 local workerd-D1 probes pass; a subsequent delayed-owner expiry test passes
individually. The previous 34 were not rerun after that narrow fix. The final
build/type receipts and exact file hashes are recorded in the task-local final
review handoff. The build stamp is a real
ancestor, not a commit for these uncommitted changes. No true credential, source
push, live schema/control-table change, deployment or real recovery occurred.
The original [planner rehearsal](docs/sites/VERIFY_RESUME_DECISION_20261023.md)
is historical evidence, superseded for implementation status by this protocol.

Latest local-only incident work: [stalled native verify recovery](docs/sites/VERIFY_RECOVERY_20261023.md).
All 1,401 payload ACKs exist, but last observed committed verify cursor is 272;
the original host is absent and no online recovery was attempted. Bounded body
consumption / intent proof changes and an exact stopped-only CAS are prepared
for review. No lock release, credential renewal, deployment or activation is implied.

Current local preparation: [native import transport](docs/sites/NATIVE_IMPORT_PLAN.md).
The owner closed the stalled browser sender. A read-only 10:56:30Z live receipt
still showed open/no active request and unchanged counters. Native source reading
and drained four-way within-request writes are local changes only; the new
application capability/private Sites entry design awaits parent review. No new
credential, source push, deployment or resumed business transfer is implied.

The same branch now includes a Node CLI preflight/runner structure and guarded
injected transport. Cancellation/deadlines freeze further sends and perform
separate bounded read-only reconciliation; no provider, credential intake or
new hosted auth route is installed. See the proposed capability/nonce/revocation
protocol and explicit unknown official Sites entry-token lifetime in the plan.
The owner wants fixed-folder automatic import, not renewed browser file picking.

Stage-two photo work extends the portable lossless-first policy to process
editor and feedback uploads. Technical dimensions/alpha and existing JPEG/WebP
remain; no repeated lossy canvas pass. An offline new-copy converter rebuilds
image/JSON/private-index/ZIP references with independent pixel verification.
See [current photo policy](docs/sites/PHOTO_UPLOAD.md) and exact task receipts;
earlier startup-EACCES checkpoints below are historical. One formally reviewed
same-executor run connected and reached five native groups; the invalid-body-
length fixture is corrected for the final compiled run. No live import/deploy.

Photo work is saved on `sites/unified-photo-policy`, with no source push or live
change. [Shared photo policy](docs/sites/PHOTO_UPLOAD.md) records 19 helper plus
19 route fixture checks and the compiled-runtime startup EACCES blocker. Do not
retry that connection by changing permissions/executor. Owner reports current3000
unchanged; 13 fixed business source files match M1. No live DB comparison is
claimed, and old backup dates alone are not evidence of changed data.

Current work: [cancelled campaign quarantine](docs/sites/CANCELLED_IMPORT.md).
PR6 operational batching merged; a later approved retirement action archives old
control values without deleting staging or using cancelled progress. Keep source
validation separate from live retirement. User now requires program/data parity
with current3000 before activation; R1/rev496 cannot establish this. Browser and
current workstation connector are unavailable; never reconnect or retry refused
D-drive Git/CIM actions to fill that evidence gap. Media inventory/compression
evaluation remains local and does not alter originals or authorize old-data use.

Current work: [operational import preparation](docs/sites/OPERATIONAL_IMPORT.md).
The owner cancelled the full R1 transfer. Do not resume or activate that transfer,
reset its budget marker or delete its staging. Prepare a separate offline view
that retains current business dependencies/all media and leaves global backups
in the original local source. Actual slimming audit/progress/batching results
are separate from the earlier full-package CI and live version 3. The offline
candidate audit passed; bounded transport and receipt-backed UI are implemented
in this branch. Hosted acceptance/old campaign disposition are not implied.

Current work: [post-login pending import and recipe upload readiness](docs/sites/IMPORT_READINESS.md).
Incremental progress correction retains unknown capacity wording and shares the
authoritative traffic gate with activation-status/final reply; the client never
turns phase active alone into enabled success. No storage/auth guard is relaxed.
The client recognizes only the exact inactive-import refusal before preloading
private scripts. A recipe-backed resumable upload controller and read-only local
preflight reuse the completed normalized view. A protected owner-only browser
uploader now uses the existing same-origin session and a bounded local replay
handoff instead of cookie extraction or a new credential. Provider quota and real
file/transfer acceptance remain unverified. The verified-capacity mode remains;
an explicitly approved bounded-attempt mode now keeps capacity unknown and uses
durable server admission/counters rather than fabricated remaining quota. An
append-only migration adds two control tables; no owner password, signer or live
setting is changed by source preparation. Exact checks
and the current PR/merge are recorded in the task; do not treat source readiness
as successful live data import.

Current work: [inactive root entry](docs/sites/ROOT_ENTRY.md). Known inactive
GET/HEAD / renders a bilingual HTML entry shell instead of the data-gate JSON.
Database failures, other methods, APIs, Worker-handled business routes and images retain the
closed gate. No auth, secret, data or live platform setting changes. Exact local
and CI evidence remains in the task/PR; Frank merges before any publication.

Retained owner/source context: [private-test owner setup and pinned source main](docs/sites/PHASE_TWENTY_THREE_OWNER_SETUP.md).
The default-off owner initializer appends a schema-only one-time receipt table;
source guard changes are reviewable source only. Existing installed hooks and
platform settings remain unchanged. Real owner/signer/source access/publication
still require their precise actions. Frank reviews and merges the new PR.

Current source delivery: [source-only PR validation](docs/sites/PHASE_TWENTY_SOURCE_ONLY_CI.md).
The new private repository README root is joined without rewriting the derivative
history. The work branch's CI no longer requires an unpublished canonical data
package. Frank alone performs the final merge; this is not Site publication.
Exact new local/CI results and PR head are recorded in the parent task and PR.

Base M1: `7f5dc57239d6db483f096d96df6bd6cdd7357f5a`.
Current phase: [normalized initial import](docs/sites/PHASE_EIGHTEEN_NORMALIZED_IMPORT.md).
Phase eighteen adds recipe-backed content-address reconstruction, actual consumed
record/R2 owner storage adapters and a source-only fresh-migration projection.
Source-specific validation receipts remain outside the checkout. Platform/source
push, real credentials and live import remain separate and unaccepted.

Historical phase seventeen follows:
The selected test project ID is now preserved. New default-off protected initial
import, durable chunk/semantic/copy/restore/activation ledgers and the separate
schema-only fresh-target migration candidate have synthetic checks. Explicit
numeric options repair the two TS2353 errors without weakening CAS. Post-import
export recognizes only the reserved transport V1 namespace; unknown layouts fail.
Latest receipts are phase-seventeen files outside source, with real source/commit
pins. Real credentials/data/platform remain untouched and unaccepted. Source main
guard and adoption of fresh migrations still require a platform-source decision.

Historical phase fifteen: [Sites source and release handoff](DEPLOYMENT.md).
Last application build and compiled synthetic HTTP acceptance use commit
`efaedbd4893347a968b65cfa237358ffa8821316`; this source-delivery phase changes
documentation only and reuses those explicitly versioned results.
Hosting manifest has only DB/STATE_ARCHIVE bindings and no project_id. Installed
Sites 1.1.1 portable helpers and Windows tar are present; remote work has not run.
Parent-controlled creation must return the real project ID/source branch first.
An existing main-push guard may conflict with a returned main source branch;
preserve it and resolve the exact source workflow before pushing. The historical
0002 empty-singleton INSERT needs a schema-only fresh-target migration strategy.
Protected hosted resumable import and real account/bootstrap remain unimplemented.
The current source archive/manifest/safety receipt live outside the checkout in
the parent task's phase-fifteen handoff directory. A source ZIP is not a Sites
publication archive. No platform ID, credential, real data or remote action added.

Previous phase: [offline runtime configuration fix](docs/sites/PHASE_FOURTEEN_OFFLINE_RUNTIME_FIX.md).
The native outbound network-service object reproduced the probe crash on this
host; a supported deny-all callback fixes startup while preserving both Worker
and Node outbound denial. Shared guard native cases 3 PASS; full password/D1/R2/
HMAC probe 8 PASS. Actual compiled application development fixture 12/12 PASS
against the retained deb0e90 build, with synthetic/nonpersistent DB/R2/users only.
Final commit, fresh build and fresh application HTTP receipts are kept separately
in the parent task with actual commit fields; do not conflate those versions.
No true credential/data/platform acceptance or remote action. Existing R1 remains
unchanged. The old native failures and negative reductions remain evidence.

Historical phase-twelve checkpoint:
Fixed-lock install: 567 packages, exit 0; no lifecycle or package/lock change.
Full TypeScript: 0 diagnostics after the private IQC baseline source repair
(5 synthetic cases). Socketless native workerd: 1 basic + 4 password/HMAC PASS.
Miniflare serve still fails; direct workerd listener reaches ready, but an owned
Node loopback diagnostic proves connect EACCES. Network tests stopped; no elevated
retry. Real derivative commit remains parent-owned; no fake SHA/build bypass.
Current source freeze/diff/handoff: parent-task phase-twelve JSON receipts;
.npmrc and held legacy files are excluded without rereading. No true data changed.

Historical phase-eleven checkpoint:
Build prerequisite refused the missing reviewed derivative commit; no compiler
started and no dependency installation occurred. One distinct synthetic-only
Miniflare operation encountered native workerd failure (`ERR_RUNTIME_FAILURE`),
zero cases reached; it was not an old C1/observer retry. Source-boundary 4 and
affected security 18 checks pass; scoped types/syntax have separate receipts.
No actual application login, account configuration, Sites or release acceptance.
Current source manifest/delta: parent-task sites-source-freeze-phase-eleven.json /
sites-source-diff.phase-eleven.json. Handoff allowlist excludes three held legacy
package scripts without reopening them; it is not an uploaded/full legacy bundle.
The phase-ten source-backed stage remains; no full true snapshot was copied.

Accepted true-data checkpoint: [phase nine](docs/sites/PHASE_NINE_TRUE_R1_LOCAL.md).
The owner chose ordinary inherited E permissions and confirmed no sync; do not
request protected ACL approval again or claim the directory is ACL-private.
The real conversion is COMPLETE: session 78719 exit 0; source checks and full
9,387-chunk / 8,143,387,205-byte readback/reference audit pass. COMPLETE and
CONVERSION-VERIFIED exist; INCOMPLETE/FAILED do not. Parent report:
sites-r1-real-conversion-03.json. Data-only acceptance includes 100 histories,
14 identities/3 roles and 304 private image mappings; authReady remains false.
No SDK, runtime, true login, GitHub/Site or publication acceptance. Conversion's
exact source pin/delta: sites-source-freeze-phase-nine.json / sites-source-diff.phase-nine.json.

Historical phase-eight checkpoint:
Real selected archive size/hash and ZIP directory pass; real metadata contract
passes after an observed typed header extension. Full real conversion has NOT
run: exact new E private-directory ACL confirmation is pending, and no real-data
output exists. Added synthetic checks: strict parser 13, ZIP reader 8, read-only
audit/staging 5 PASS. No SDK/DB/runtime/platform acceptance. Continue using the
exact blocker/receipt instructions in phase eight; never fabricate permission.
Current source pin/delta: parent-task sites-source-freeze-phase-eight.json and
sites-source-diff.phase-eight.json. Schema and lock remain unchanged.

Historical phase-seven checkpoint:
Strict confirmed-contract synthetic cases: 12 PASS; affected logical bridge 10,
adapter 20, mixed formats 10 and account/role/media 18 PASS. Scoped compiler:
0 diagnostics (`checkJs:false`). Source pin/delta: parent-task
sites-source-freeze-phase-seven.json / sites-source-diff.phase-seven.json.
The schema-contract parser gap below is resolved for the known profile only.
Outer delivery ZIP reader, true R1 conversion, real credentials and runtime/
platform acceptance remain unverified; no real-data phase started.

Historical phase-six checkpoint:
New normalized-member bridge/configuration fixtures: 10 PASS; affected adapter:
20 PASS, format integration: 10 PASS, account/role/media: 18 PASS; scoped types:
0 diagnostics (`checkJs:false`). The real R1 descriptor parser is stopped pending
one de-identified schema contract; no real package/runtime/platform work occurred.
The earlier [static freeze](docs/sites/PHASE_FIVE_STATIC_AUDIT.md) is historical;
use parent-task sites-source-freeze-phase-six.json for that historical source pin.
Large JSON, known feedback STORE ZIP and legacy chunked v1 are connected to
export/transport/isolated-local restore with synthetic verification. Mixed
integration: 10 PASS; adapter: 20; account/role: 18; JSON codec: 8; ZIP/chunked
codecs: 4 each; scoped types: 0 diagnostics (`checkJs:false`). The outer R1
delivery ZIP is not a direct snapshot input. Full R1, runtime, authentication
provisioning and publication remain unverified.
Read [phase one](docs/sites/PHASE_ONE.md) and the parent task's copy, fixture,
type-check and diff evidence before continuing. This source-only copy does not
represent the running 3000 version and must not reconnect the old C2C workflow.

Test audience intent: Frank only. Formal audience intent: public login entry,
application-authenticated business data. No Site registration/sharing/deployment
has happened. Local derivative commits are recorded in the parent-task receipts;
the statement above does not prohibit the already approved local source commits.
The old R20/G3 work and refusal boundaries remain
separate and unresolved.
# Photo optimization in the independent derivative

Six authenticated photo routes share a bounded lossless PNG upload baseline;
see [policy and verification](docs/sites/PHOTO_UPLOAD.md). Other formats retain
their bytes; no original media or candidate is rewritten. This local source
work does not establish current3000 parity or authorize publication/import.

PR8 review correction: offline photo references are resource/module scoped;
unchanged feedback attachments no longer share bare-digest rewrites. Existing
optimized targets require order-independent byte/hash/full business metadata
equality. Nineteen synthetic copy cases and affected codecs cover these rules.
The prior local candidate is retained but requires a corrected JSON-reference
handoff; no live upload or activation is implied. See PHOTO_UPLOAD.md and the
parent-task photo-review-real-audit-20261023.json receipt.

# Native staging importer: local implementation, live HOLD

The `sites/native-import-transport` branch adds default-off capability/nonce/
operation metadata and an explicit pipe-only CLI using the existing fixed
handoff directories. See [current native contract](docs/sites/NATIVE_IMPORT_PLAN.md)
for the three-table migration0005, <=4h write/<=5h receipt windows, baseline
readback, unknown-effect rules and exact staging-only scope. No live schema,
credential, upload, audience, owner password or deployment has changed.
Security architecture requires independent review and informed per-action
credential approval before enabling. Copy/restore/activate are excluded.

## 2026-11-10 — PR103 CI follow-up

Local safety f608 step 9 is an account status/alert regression; step 31 needs exact account-cache composition before the retained background predecessor proof. Product status semantics and independent source evidence are corrected without changing the UNKNOWN-32 role fixture or replaying its request. [Details and final CI gate](docs/acceptance/account-permissions-20261110.md#local-safety-ci-follow-up-status-regions-and-composed-source-evidence).

<!-- Retained #104 source checkpoint; historical, not current joint acceptance. -->

## 2026-11-12 #104 靜默工段導航續修

cb12823 的 Windows第36步已越過 Begin，但第一輪 silent-navigation-stage 30秒失敗；重用 #103 固定c92c43b的租約釋放後再刷新來源修正，36個真controller合成案例由4過32失敗變為全過。保留 #104 Begin與UNKNOWN／收據／防重送保護，未搬入FQC路由及AB/C Save等價增量。製程編輯cache tag與兩份精確fixture更新；原Windows runner未改，另加入獨立原生job提早執行原完整五循環製程runner。

來源、測試及限制詳見 AI_CONTEXT/modules/PROCESS.md 的同日續修節。本機集中source回歸、lint／非增量TypeScript已通過；原生Worker oracle一次選取失誤被額外網路拒絕攔下，保留失敗、不重試、不算PASS；後段原生與Windows仍需新HEAD CI。真實資料、可信切換、共同HEAD與完整20項驗收仍未完成。原UNKNOWN32未重送；保持Draft，不合併部署。


### #104 56e4051 後續：送審待審探針

十檔已成功公開至56e4051／tree f1dc86e。新原生job確認Begin與三種靜默導航通過，後續submit-confirm仍30秒失敗；200不可視為驗收完成。已用四組真controller證實探針引用已移除的legacy selector，後續僅對齊當前Canvas selector與強化反例，相關93項通過。原案件／Save／generation／唯讀／Withdraw與五循環、90次action、所有等待、POST及權威資料斷言保留，產品不變。詳見PROCESS同日「待審就緒探針」節。新候選尚未上傳；不取消仍在執行的Windows CI，未合併部署或操作真資料。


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
