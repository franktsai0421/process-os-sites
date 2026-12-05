## 2026-12-04 · 可攜備份

隔離校正與離線匯入保留 records-v1／分塊來源格式和歷史引用，兩種可攜檔均通過空站還原。[驗證範圍與啟用條件](../docs/sites/COORDINATED_BACKUP.md#encoded-maintenance-sources)。

隔離候選支援較大校正與離線照片的分批私有準備、固定版本提交及安全清理。[容量、故障驗證和發布條件](../docs/sites/COORDINATED_BACKUP.md#resumable-private-maintenance-preparation)。

隔離候選已驗證校正重設與多圖離線匯入的單次提交，以及受保護重設的登錄、取消與授權。詳見[範圍、故障測試及上線條件](../docs/sites/COORDINATED_BACKUP.md#calibration-reset-offline-import-and-protected-reset-authority)。

隔離候選 D1 新增 FQC 可攜引用收據、不可釋放的版本保留關係，以及共享列各次提交的收據連結。未能驗證的原有引用會明確阻擋該切點封裝。[適用欄位與驗證](../docs/sites/COORDINATED_BACKUP.md#unavailable-fqc-evidence-during-iqc-create)。

Bounded external-row and checkpoint/feedback writer coverage, in-flight rollback, and full-pack randomized employee arrivals are tracked in the [isolated draft evidence](../docs/sites/COORDINATED_BACKUP.md#external-rows-repairs-and-deletion). Production export remains guarded.

The isolated two-generation handover, inline shared/history/audit row capture, and matched pack scheduling tests are documented in [coordinated backup](../docs/sites/COORDINATED_BACKUP.md#distinct-media-generations-and-handover-evidence). A final platform source-generation barrier remains required.

#241 blocks an uncertified public download; native D1 enrollment, private bounded V2 packing and owner-bound cleanup are exercised only on isolated sources. [Proof and remaining gates](../docs/sites/COORDINATED_BACKUP.md).

V2 以五個業務資料表及可驗證的 R2 物件建立單檔，依引用次序串流歷史文件並支援讀取 V1。目標擁有者的憑證獨立初始化；沒有資料表異動。[資料與帳號關係](../docs/sites/DESKTOP_BACKUP.md)。

## 2026-12-03 · 工段可用狀態

LINES 核准快照中的工段可含布林欄位 `active`；既有缺少欄位的工段維持啟用。停用時保留線別、工段 ID、全域工段代碼與各 owner 的完整原始路線。可選項目是核准來源的投影。儲存及審核沿用原有 D1 修訂、R2 不變物件及工作流收據。[審核規格](../docs/specs/current/SHARED_DRAFT.md)。

## 2026-11-23 — Admin authorization, unchanged reset storage

Optional native activation version 2 selects application-Admin authorization with the same exact Site/DB lineage and expiry. It is not a stored business record. Existing module reset generations, audit/tombstones and actor-bound receipts are unchanged; no new SQL, JSON business fields or migration. [Contract](../docs/acceptance/routine-admin-reset-20261123.md).

## 2026-11-23 — Rebuilt scoped owner Reset

Optional protected routineResetEnrollments JSON key stores bounded one-use pending/confirmed hash proofs. Public projection omits it and generic writers cannot mutate it. Per-module resetGenerationRevision/resetLedger remain independent. No SQL/schema/binding migration. [Evidence](../docs/acceptance/routine-reset-local-20261123.md).

## 2026-11-15 帳號操作回執

既有 processAccessControl.audit 的非密碼帳號/角色操作可增加 optional requestId、revision；與同次帳號/角色 CAS 原子保存。只讀查證依最新 actor 與原 requestId，回傳原操作是否已 commit 及目前 raw target 是否仍等於原 after，不暴露 credential。account-only overlay 保留其他 records/allocations/legacy refs，generic partial writer 仍禁止；無 SQL/schema/migration/binding 新增或實帳回填。詳見[驗證與限制](../docs/acceptance/account-role-save-20261115/README.md)。

## 2026-11-14 — IPQC 關聯呈現，無資料遷移

既有 source／scope／itemId 定位關聯，sourceVersionId 保留來源版本，C productCodes 保留適用產品。UI 新增 retained 顯示狀態及即時計算警示；不新增保存欄位、不重寫歷史、不自動升版。無 SQL、schema、R2 格式、權限或來源資料異動。[驗證與界線](../docs/acceptance/process-ipqc-assignment-consistency-20261114.md)。

## 2026-11-14 — IPQC assignment 規則候選

沿用 operation.ipqcAssignments 的 source／scope／itemId／sourceVersionId／productCodes tuple 與原工作草稿／immutable Save／CAS，不新增 SQL、儲存鍵、migration 或批次資料改寫。A/B productCodes 為來源參考，不再作選取資格或缺項／來源變更判定；C 仍驗證單產品身分。C 占用驗證跨同工段所有工作區，包含既有不再適用的歷史引用。舊 ipqcQueryEnabled 保留、無自動勾選。見[變更及驗收](../docs/acceptance/process-ipqc-link-rules-20261114.md)。

## 2026-11-13 — LINES 與 PROCESS 核准邊界候選

沿用 `masterDataControl` page-v1 owner／versions／workflowScopes 與現有 CAS／immutable Save／原收據。LINES 新案件不攜帶 linkedProcess；舊案件保留，需撤回／退回後重新分頁送審。PROCESS 缺漏 stage array 由顯式本機輸入及 guarded atomic Save 建立，需獨立 create/edit/save 權限與已核准 LINES；核准以前不投影為正式資料。沒有 SQL、schema、marker 或既有資料變更。PROCESS active／pointer／unique approved snapshot 由獨立來源核對。[完整界線](../docs/acceptance/lines-flow-integration-20261113/README.md)。

## 2026-11-12 — Quality 整合候選的資料界線

FQC／IQC 沿用既有共享 workflow、不可變保存／審核快照與原操作收據；同頁核准歷史是授權讀取，不新增歷史還原寫入。例行 FQC 的 opt-in `page-v1` 結構仍位於 `routineFqcControl`，整頁 baseline／workflow 與 document dependency 索引見[例行模型](models/ROUTINE_FQC.md)。舊 document layout、ID／歷史／收據保留；離線工具只輸出候選，沒有執行正式切換、schema 或 migration。來源與驗收界線見[整合追蹤](../docs/acceptance/fqc-iqc-integration-20261112/README.md)。
## 2026-11-12 — IPQC A/B filter retention (RAM only)

All A/B scopes remain one module draft. Filter views retain original page-local
snapshots/bases, unfinished dialogs and original File/preview references under
the same actor/epoch/delivery/host/lifetime. These view maps are never persisted
or sent as separate drafts; confirmed Save or module departure clears them.
Original UNKNOWN operation metadata remains separate. No schema, SQL, server
protocol, role, saved/approved snapshot or persistent photo format change.

## 2026-11-12 — IPQC A/B photo operation outcomes (candidate)

Optional `X-Process-Upload-Id` binds a photo attempt to an opaque UUID. R2
`ipqc-ab/photo-uploads/<encoded actor ID>/<UUID>` retains immutable JSON
`{actorId,uploadId,id}` referencing the normalized photo hash. GET by uploadId
requires the same signed actor and current view/edit access; absent outcome or
media remains UNKNOWN. Browser sessionStorage retains only operation ID and
File fingerprint under an actor-scoped key until explicit verification, not a
form, draft, File or history snapshot. No SQL schema/migration or existing data
adoption is performed. See [candidate evidence](../docs/acceptance/ipqc-ab-integration-20261112/README.md).

# 2026-11-12 — Independent account/process joint verification

Latest isolated #103 fb62c259 + #104 15a5acb4 composition and exact limits: [joint verification](../docs/acceptance/accounts-process-joint-20261112/README.md). Source heads remain unchanged Draft; no live activation, schema/data/account change, merge or deployment. Older checkpoint statuses below remain historical.

## 2026-11-10 — Isolated joint account/process candidate

沿用既有 shared_state、R2、process:platform 與原 UNKNOWN 收據；未新增 SQL/schema 或執行 migration。AB.catalog、C.catalog、LINES、routine-fqc:page 各保留自己的 JSON owner、核准來源與 CAS；LINE 的 AB/C 是同頁兩個分區。Canvas 未送輸入只在 RAM，既有 IPQC 來源採用只變更當前表單的 assignment tuple，完成後以一次畫布 Save 保存，不複製來源標準／原圖。帳號 v2 approvalConfirmation 與原始 before、個別拒絕、authEpoch 撤權保護保留；最小預覽不是寫入授權。沒有改動真實標記、ACL、baseline、pending 或收據。[共同候選與驗證](ACCOUNT_PROCESS_JOINT_LOCAL.md)。

## 2026-11-10 — Local page and final-approval evidence candidate

無 SQL/schema/migration 或真資料修改。候選沿用 shared_state/R2 工作流，增加明確 owner 的 AB.catalog/C.catalog/LINES 與 routine-fqc:page JSON 形狀；不自動建立 adoption 標記或 baseline。processAccessControl v2 audit 可含主要管理員產生的 approvalConfirmation（schemaVersion=1、permission=approval.approve、granted=true、subjectKind/subjectId）；before 保留真值，最小前端投影不是寫入授權。原帳號 ID、raw ACL、歷史、個別拒絕與 UNKNOWN 收據保留。[實作及未啟用界線](ACCOUNT_PERMISSION_INTEGRATION_LOCAL.md)。

<!-- Retained #104 source checkpoint; historical, not current joint acceptance. -->
## 2026-11-10 — Existing IPQC reference persistence clarified

Source adoption updates only the existing operation assignment tuple in the current form. After operation completion, one current-canvas Save persists it in the existing process snapshot; source standards/photos are not copied. No field, storage format, ownership, schema or data migration changes.

## 2026-11-10 — Independent process/master-page candidate

No SQL schema or migration runs. Canvas retains the existing process:platform workflow, immutable whole saved snapshot and original UNKNOWN receipts; only unsent overlays/forms are RAM-only. Candidate masterDataControl page-v1 uses independent AB.catalog, C.catalog and LINES owners, each with its own approved version/workflow. LINES owns both AB/C topology partitions; catalog owners exclude lines. Compatibility/public projections resolve original approved owner IDs before omitting private workflows. A trusted existing processAccessControl.draftReviewPolicy=page-v1 separates module submit/correction from high approval; absent marker keeps legacy projection, invalid provenance fails closed. No real marker, ACL, baseline, archive or data cutover was created. [Scope and unresolved acceptance](../docs/acceptance/process-platform-integration-20261110.md).

## 2026-11-05 — 事件版本與匯出預覽內容核對

無新增 schema。access_events 原結果首次核驗改變時 version 遞增，verified_at 保留首次證據時間；管理版本與原業務收據獨立。ZIP versions 預覽／生成協定增加非持久 contentHash，僅計算已授權的脫敏投影與所選圖片中繼資料，不含原操作 ID／收據。匯出原有 digest 自然涵蓋固定 pins，重試仍回原快照。首次 capability 失敗的新上報 metadata 不持久保存，無新資料保留架構。

## 2026-11-05 — 最小事件集中本機候選

新增候選 access_events 表，獨立於 shared_state、web_feedback_store 及原業務收據；保存最小員工／模組／操作／時間資訊、私人操作關聯、核驗結果、CAS 管理狀態與備註／歷史／去重收據。候選 SQL 僅供隔離 fixture，未採用或套用標準／實站 migration。獨立 IndexedDB process-access-event-outbox-v1 僅保存帳號隔離的最小上報資訊；原 recovery stores 不修改。保存已確認為待處理／已解決與備註先保留、不自動刪除；啟用仍預設關閉。新增候選 access_event_exports 表，保存生成 ZIP 的最小索引、模組權限關聯、選取 ID、actor/op 去重摘要與雜湊；ZIP 存獨立 access-events/v1/exports/ R2 命名空間，無原始收據。小幫手新匯出沿既有 handoffs 加 optional approved-helper-v1 profile，保存脫敏最小快照。[需求與界線](../docs/specs/current/WEB_FEEDBACK.md)。

## 2026-11-05 第一階段雙來源管理候選（歷史）

沒有 schema、migration、持久欄位或新事件保留。既有 feedback list 新增非持久 source metadata（來源、讀取時間、revision、範圍）；access-queue GET 僅回未接通及 null 最後同步，不回傳跨帳號收據。集中事件的保存／投影／處理歷史需另作決策。[需求與界線](../docs/specs/current/WEB_FEEDBACK.md)。

## 2026-11-05 BOM 原子保存命令

BOM `save-local-v1` 只增加命令輸入 `input.operations[]`（原手動 patches/guards 或 Digiwin moduleAction/input），依序在記憶體驗證再一次 CAS 保存既有 working／saved／receipt。Begin opt-in 沿用現有 workflow receipt 與 session journal。未新增實體、資料欄位、SQL schema、migration、binding 或回填；舊版本、import metadata 與引用保留。[契約與驗證](../docs/acceptance/bom-atomic-save-20261105/README.md)。

## 2026-11-05 PROCESS master local Save candidate

PROCESS master reuses `save-local-v1` ordered batches: guarded intermediate Apply results exist only within one Save request; a successful CAS persists working, saved snapshot and receipt together. Browser overlays are not persisted business records. Template/equipment IDs, media storage, authoring/history references and linked AB/C cases retain their existing model. No schema or data migration. [Behavior and evidence](../docs/acceptance/process-local-save-20261105/README.md).

## 2026-11-05 AB/C atomic Save candidate: no persistence migration

The AB/C editor retains a RAM-only overlay and ordered guarded batches until explicit `save-local-v1`. The command uses existing `DraftCommand` input/receipt persistence and one shared-state CAS to save working plus its immutable saved snapshot. Begin markers add an actor+AB/C scoped client key; they do not create a business-data scope/table. Existing master AB/C/PROCESS control, IDs, category defaults, effective routes, linked cases and inline/R2/records-v1 formats remain. No SQL/schema/data conversion or cleanup. [Contract and evidence](../docs/acceptance/abc-local-save-20261105/README.md).

## 2026-11-05 — FQC 檢具移轉並存取候選

追加未發送證明只保留於 client 私有 WeakMap／attempt sequence，不新增持久欄位。不能從既有 journal 或 receipt 404 推論未執行；已送／不確定標記保留。

審查後：新來源 Begin journal 在發送前保存原 operationId；舊 version 1 journal 仍讀取／保留。FQC-only `beginWithIdentity` 沿用原 begin-v1 wire shape，沒有 SQL／schema／migration。

FQC 替換 caller 新增 actor-scoped version 1 來源 journal，記錄原 intent／basis／phase／command 供原收據核對；不存未送表單或照片 bytes。沒有 DB／R2 schema、migration 或資料轉換。 [實作與驗證界線](../docs/acceptance/equipment-transfer-draft-20261105/README.md)。

## 2026-11-05 — Equipment local atomic Save

No SQL/table/migration/data conversion. Equipment reuses existing workflow receipts and #77 Begin markers; Save retains the original complete command in the existing actor/endpoint session marker. Photo bytes may be staged, but shared photoId references and allocated codes become effective only with the final Save CAS. [Evidence](../docs/acceptance/equipment-local-atomic-save-20261105/README.md).

## 2026-11-04 — Begin receipt candidate

Add Begin identity/receipt metadata to the existing workflow receipt map, plus a content-free actor/module browser recovery marker. No SQL migration, legacy-data rewrite or automatic deletion. Old unidentified Begin outcomes remain unprovable. [Exact protocol and compatibility limits](models/V3.md).

## 2026-11-04 IQC atomic Save candidate

No persistent schema change. `save-local-v1` stages IQC patches and number allocation in request memory, then persists final working/saved with existing CAS and one original receipt. No migration or deletion of legacy working/saved/history or browser operation records. [Evidence](../docs/acceptance/iqc-local-atomic-save-20261104.md).

## 2026-11-03 — Simple draft departure follow-up

No new server/browser schema, storage key or migration. Departure consumes only existing current local cleanup; shared drafts and original unknown receipt evidence remain. Canvas cleanup now checks its durable result before reporting success. [Scope, evidence and blockers](../docs/acceptance/simple-draft-departure-20261103.md).

## 2026-11-03 — FQC departure data boundary

No server model/schema/migration changes and no new browser input archive. The proposed fqc-input-checkpoint-v1 feature has been removed before merge. Existing unknown receipt markers remain unchanged; runtime-only navigation coverage never authorizes writes or settles an operation. [Evidence and limits](../docs/acceptance/fqc-authority-body-20261103.md).

## 2026-11-02 — FQC complete-matrix relation projection

No persistent schema or shared-draft model change. FQC `apply` with `moduleAction: replace-matrix-v1` accepts complete live item ID/category/productCodes and effective product code/category sets; the server validates membership and derives only productCodes/productRefs/legacy products from latest rows before existing CAS. Saved snapshots and review states are unchanged. Browser recovery adds a completeMatrix payload; old incomplete copies are retained but cannot be converted silently into whole-matrix overwrites. [Behavior and limits](../docs/acceptance/fqc-matrix-last-apply-20261102/README.md).

## 2026-11-01 — FQC Apply/Save scoped immutable overlay

The follow-on to merged #57 adds no persistent field, table, schema, key, binding or migration. An in-memory, one-use capability for ordinary records-v1 FQC Apply/Save pins the original manifest, actor/operation and exact adapter result, then overlays only quality and its derived allocation pointer. Unread unrelated aggregate references/metadata remain unchanged and explicitly unverified; required auth/quality/AB/equipment faults still reject. GET/review/restore remain on their previous readers. This narrowly supersedes the older “all aggregate” requirement for the eligible FQC POSTs only; complete selected quality/master/equipment bodies remain conservative. See [exact boundaries](../docs/FQC_REQUIRED_DEPENDENCIES.md).

## 2026-10-30 整合候選格式界線

本次不包含舊資料自動轉換，新增首次轉換專用程式與驗收已移除。一般 master writer 維持既有 encodeValues，state-records codec 與 main 相同；既有 records-v1 正常讀寫，legacy 可沿既有路徑儲存 whole-R2，無 schema 或實際資料變更。見[整合交接](../docs/acceptance/PR52_MAIN_INTEGRATION_20261030.md)。

## 2026-10-30 AB／C 路線／引用補充

沿用 `categoryGroups[].defaultStages`、`products[].stages`、穩定 stage code 及 V3 saved/case/version；沒有 schema migration。runtime catalog 增加已核准 `categoryGroups`（line/name/defaultStages），不輸出草稿。產品引用查詢為即時計算，涵蓋 authoring、舊製程、FQC／IQC／IPQC、設備／模具、定期 FQC、BOM 與 dispatch 的明確關係欄位及保護歷史，不建立第二份引用資料庫。刪除相關命令完整讀取相依歷史；普通頁面讀取不增加歷史載入。見[範圍與限制](../docs/acceptance/AB_C_DOT_HANDOFF_20261030.md)。

2026-10-29 權限候選：仍使用既有角色／accessOverrides JSON 和 authEpoch／revision；catalog 增加11個明確restore鍵，原151格及舊線別值不批次遷移。新增鍵不從edit/admin推導，Frank例外；無schema變更。規則與驗證見[權限規格](../docs/specs/current/PERMISSIONS_ADMIN.md)及[交接](../docs/acceptance/USERS_CLOUD_CLEAR_RIGHTS_29102026.md)。

## 2026-10-29 流程類型與刪除引用候選

PROCESS 工段模板的選用 `editorType` 為 entry/manual/inspection/machine/exit/custom；舊資料未填時沿 preset 或 custom 判斷，不批次遷移。設備仍內嵌於 PROCESS 機器設定模板，沒有新表、schema 或附件識別。`/api/master/references` 只讀，按 templates.view 與 editor.view 限制引用詳情；刪除檢查不更動產品、方塊、歷史與媒體。詳見 [流程紀錄](../docs/sites/PROCESS_FLOW_CLOUD_29102026.md)。

## 2026-10-28 有界寫入能力 / Bounded mutation capabilities

製程 guarded Apply／手動 Sync／Submit／Approve 與 FQC Save／Submit／Withdraw／Return／Approve 使用服務端固定必要 body 閉包及單次、snapshot-bound request-memory capability。所有 aggregate、必要完整來源、fresh auth/revocation、全域 CAS、收據與不可變歷史保留；只對指定 target overlay，public partial-save 禁止規則不變。不新增持久欄位、SQL schema、migration 或 shared_state key，不轉換既有資料。

Owner 同意 eligible path 不因完全無關 body 異常而阻擋，原 refs/content 不動，必要錯誤仍按原規則。Legacy／非canonical／未納入動作回原路，fallback 可能多讀。詳見 [有界寫入](../docs/testing/BOUNDED_WRITER_OPTIMIZATION.md)。Begin／restore／insert/delete 未納本次新能力；未修改實站資料。

## 2026-10-25 唯讀資產與版本投影

沒有持久欄位、SQL/schema、migration、資料轉換或 R2 寫入。records decoder 的
server-owned `projectValue` 在 aggregate SHA 驗證後、immutable body hydration 前
執行；結果一律標記 partial，不能 encode 為寫入 baseline。只供可見圖片引用與
effective-version metadata 讀取；既有完整 workflow／備份解碼不改。
相容性與驗收界線見 [Runtime](modules/RUNTIME.md#2026-10-25-sites-圖片讀取候選未發布)。

## Sites normalized import view and target owner

Local-only 0007 adds singleton `process_import_c273_observation`: a consumed,
owner-authorized diagnostic receipt/reservation, not a new credential or business
table. It never updates original request/operation/cursor/budget records. See
[one-shot observation](../docs/sites/C273_OBSERVATION_20261024.md).

Deployed incident recovery: native r2-get intent settles only after
bounded body read/hash; the committed transfer cursor remains authoritative.
Schema-only 0006 adds process_import_verify_capabilities (separate persistent
verify/audit-only scope) and singleton process_import_verify_maintenance (three
durable maintenance nonce receipts and retained before-image/plan). No business
table changes. These operational records are not business snapshot content.
The old staging table and history remain intact. Hold retains cursor/charges/lock;
resume atomically revokes only the pinned old grant, adds the restricted record
and releases only the pinned stopped request. Failed assertions roll back all
effects. Baseline verification stays zero; only committed body-hash windows can
advance the trusted continuation. See [current protocol](../docs/sites/VERIFY_INCIDENT_PROTOCOL_20261023.md).

Native transport preparation uses the same handoff/manifest, chunk receipt,
budget and retirement schemas, without adding a table or changing credentials.
Within-request R2 concurrency remains inside one durable request/reservation;
started writes drain before failure handling. These preparation notes predate
the separate incident recovery work described above; see
[native import plan](../docs/sites/NATIVE_IMPORT_PLAN.md).

Operational selection is documented in [operational import](../docs/sites/OPERATIONAL_IMPORT.md).
It changes no schema: a NEW offline candidate keeps current shared_state and
feedback bytes plus reachable business/version records and all standalone media.
Only its global state_backups becomes []; the original 100 backups remain in
the full local R1/view. This is retention separation, not source deletion or a
reset/cleanup path for an existing hosted transfer or owner.

See [phase eighteen](../docs/sites/PHASE_EIGHTEEN_NORMALIZED_IMPORT.md). Private
normalization recipes reconstruct canonical R2 names and references from the
already verified Snapshot V1, preserving all source mappings/history/account
business fields without a duplicate payload store. The manifest carries versioned
normalization provenance and pins the real source commit and input manifest.
No new business or operational table is introduced. Existing resource-audit
ledgers also retain resumable target-owner object copy progress. Activation
updates the actual __processRecords users reference or __processR2 root reference
and advances owner authEpoch; an inline-only overlay is insufficient.
Real source credentials are excluded; target credentials are separately configured.
Fresh-source projection selects schema-only root drizzle for an empty target and
archives unchanged legacy migration bytes; original applied migrations stay intact.

## Sites isolated derivative

IQC's optional legacy first-Excel-import baseline is no longer a bundled business
JSON import. Its existing maintenance/role/CAS and content checks now consume an
explicit private object key/file SHA pin; unset/unavailable source refuses. No
source object, schema or business row was created/changed, and it is not inferred
from the R1 current data. See [phase twelve](../docs/sites/PHASE_TWELVE_PINNED_NATIVE_DIAGNOSTICS.md).

The default-off hosted initial-import source now implements five operational
ledger tables: process_snapshot_transfers, process_snapshot_target,
process_snapshot_chunks, process_snapshot_activations and
process_snapshot_resource_audits. They bind owner/project/target/manifest, pin
chunk receipts and semantic/resource/multipart/row cursors, and gate activation.
They are excluded from the three-table business snapshot. Transport chunks in
the exact reserved process-import/v1 namespace are duplicate private operational
payloads, excluded from later business export; unknown reserved layouts refuse.
No real binding/schema/data was changed. A separately generated ten-table
schema-only candidate lives in drizzle-sites-fresh; old applied drizzle history
remains unchanged and the publication helper has not selected the new profile.
See [current contract](../docs/sites/PHASE_SEVENTEEN_IMPORT_BUILD.md); phase eleven's
earlier design is historical. Isolated-local target guards remain unchanged.

Local import staging now references the pinned Snapshot V1 chunks read-only,
rechecking every read, instead of persisting a duplicate transfer payload. The
target local DB/R2 ownership model and schema remain unchanged; this new importer
path is simulated-only. See [runtime preparation](../docs/sites/PHASE_TEN_RUNTIME_SOURCE_PREP.md).

True selected R1 -> Snapshot V1 local conversion now passes full data integrity:
1 current/100 history/1 feedback row, 14 identities and 3 roles, original 1,734
logical objects plus 299 unique private images and their index (304 URLs).
No schema/SQL migration was applied. Credential fields remain excluded and
authReady:false; real runtime restore/login is unaccepted. See
[verified local result](../docs/sites/PHASE_NINE_TRUE_R1_LOCAL.md).

The real R1 manifest's observed counters, account counts and policy metadata now
have a complete typed header profile. Real metadata passes; 1 current, 100 history,
1 feedback row and 1,734 logical objects are declared. No real data snapshot or
runtime restore has executed. Source SQL/table contracts are unchanged. See
[local R1 checkpoint](../docs/sites/PHASE_EIGHT_LOCAL_R1_CHECKPOINT.md).

The known R1 profile now requires exact `schemas`/`tables`, four source table
metadata records, typed static records and checksums, curation links and complete
member classification. SQL strings are metadata only, never executed. Snapshot
V1 adds the checked `source.origin.delivery` custody receipt; existing SQL and
table contracts are unchanged. See [strict parser](../docs/sites/PHASE_SEVEN_STRICT_R1.md).
The following phase-six description is historical:

Snapshot V1 additionally labels explicit logical-member conversions as
`r1-logical-members` with manifest/database/layout provenance hashes; it does not
label them as live Site exports. SQL and the three exported table/column lists
are unchanged. Private image URL/ACL mappings are generated only from explicit
normalized descriptors; the true R1 descriptor parser remains unavailable.
See [phase six](../docs/sites/PHASE_SIX_LOGICAL_BRIDGE.md).

Migration 0003 declares process_login_limits (hashed key, bucket_start, attempts); it is not applied. Snapshot V1 source/local adapter code is verified with mock bindings only. Large immutable JSON can stream, scrub and rekey current/history references; Known feedback STORE ZIP and legacy chunked v1 are now integrated with fake-verified export/transport/local restore; real R1 and runtime remain unqualified. No business schema, original data or credentials were migrated. Business immutable/CAS contracts remain. See [snapshot formats](../docs/sites/PHASE_FOUR_INTEGRATION.md).

## 2026-10-17 離線完整快照的本機操作紀錄

更新器新增私有 `.process-update` 版本基準、交易指標、雜湊鏈事件、完整實體備份與恢復證據，以及交易期間的 `.u1s` SDK 暫存；成功基準置於 `.wrangler/local-only/installed-package.json`。這些不是業務記錄或 Git 資料，不增加 SQL 表、migration 或 shared_state 鍵。業務格式、身分角色與個別權限不變；本機 CAS revision 與發布來源 revision 分別記錄。私有憑證不進資料包，較新的撤銷紀錄在恢復時保全。f722 的隔離完整容量 TEST 更新、拒絕、實體還原與備份複製恢復已有分項完整讀回證據；這不接受原 rev495 含 pending／草稿的業務更新，也不代表正常服務關站或新版製包通過。當前階段依 [HANDOFF](../HANDOFF.md)，操作見[操作契約](../docs/local-integration/OFFLINE_SNAPSHOT_UPDATE.md)。

## 2026-10-12 傳輸與授權補充

BOM 匯入 command.input 新增 `baseDigest` 與 `importMode:incremental-v1`；只影響傳輸及比對規則，持久 BOM occurrence、版本／快照／引用 ID 與 SQL schema 不變。一般缺列保留，新兄弟接至穩定父位置。角色範本更新依有效授權差異遞增既有 authEpoch；名稱／說明與不受範本影響的主要管理員不遞增。無 migration、遠端 binding 或真實帳號／業務資料移轉。見[BOM 規格](../docs/specs/current/BOM_REBUILD.md)、[權限規格](../docs/specs/current/PERMISSIONS_ADMIN.md)。

## 2026-10-10 帳號權限候選模型

沿用platformUsers，新增passwordHash（scrypt）、authEpoch、accessOverrides、deletedAt等可選欄位；processRoleTemplateOverrides/custom roles保留legacy欄位並支持151格access。processAccessControl保存schemaVersion/primaryAdminId/mappingVersion與無秘密audit。無SQL/schema migration；現有D1/R2records/CAS不變。真實14帳號尚未移轉，登入不自动hash。帳號/角色/模板不得经generic shared-state改寫；只由user-access专用API或明確離線工具处理。敏感password/hash/其他人設定由publicState/media/409投影移除。[欄位](models/CORE.md)、[規格](../docs/specs/current/PERMISSIONS_ADMIN.md)。

## 2026-10-10 BOM occurrence 與共享草稿

新增shared_state值`bomMasterControl`（scope `bom`），沿既有V3版本／working／saved／cases及R2 immutable record。`{bom,referenceIssues}`以根主件分組；每列十欄字串、原始level、id、parentId、path與来源。ID由根＋每層項次／料號建立，L2以上數值固定空白。核准才同一CAS投影`bomOverrides`的`PROCESS_OS_BOM_OCCURRENCES_V3` replaceAll wrapper；其他scope及舊製程選取不改。新BOM選取以產品＋occurrence ID套用原互鎖；舊code-only引用仍保留待確認。canonical保持ID且拒絕繞過工作流修改有效BOM。無SQL表／migration，日常BOM已經明確授權核准V6並投影生效；原最初待審為歷史證據。[規格](../docs/specs/current/BOM_REBUILD.md)、[收據](../docs/local-integration/20261010-bom-rebuild.md)。下方2026-10-08「產品＋零件碼」描述保留舊格式適用範圍，新格式以上述識別補充。

## 2026-10-09 會話撤銷（僅明確啟用的目標）

新增獨立 `process_revoked_sessions(token_digest,expires_at,revoked_at)`，token_digest為SHA-256及主鍵；不含原cookie、password或業務ID。不新增shared_state鍵，不修改流程／BOM／IPQC／案件歷史。公開API不建schema，`PROCESS_SESSION_REVOCATION_ENABLED=1`在明確migration後啟用。3020用自身private SQLite ledger；經2026-10-09使用者明確授權，0002 migration已在日常3000新增表並保留原業務；切換與驗證見[整合報告](../docs/local-integration/20261009-3020-to-3000.md)。保全與fail-closed界線見[登入撤銷報告](../docs/ipqc-reference/20261009-session-revocation.md)。共用／產品專用項目仍沿原name/text/standard JSON欄位，無業務模型遷移。

## 2026-10-29 網頁回報 payload 相容欄位

僅 `web_feedback_store.payload` 的案件新增可選 `deletedAt/deletedBy` 與每案最多 32 筆 `updateReceipts`（核驗帳號＋operationId、payload digest）。刪除為 tombstone，不刪原案件、附件、批次與交接；一般清單排除已刪除案件，舊 ZIP 保持不可變。location 新增可選受界限檢查的頁面座標／視窗尺寸與 locator label，用於安全備援及拒絕錯貼。既有 payload 不需 migration；沒有 shared_state／業務表變更。舊前後端版本不理解刪除欄位，整合須一起部署此模組前後端，不能以舊 handler 回滾解讀已軟刪除清單。詳見 [模組](modules/WEB_FEEDBACK.md)。

## 2026-10-09 網頁回報 V1（3020及日常Local明確啟用）

獨立 web_feedback_store(id,revision,payload) 以 CAS 保存 issues／attachments／batches／handoffs；不加 shared_state 鍵，不變更製程／BOM／IPQC模型。Drizzle 0002納入schema；既有Local使用明確upgrade，空環境沿正常初始化，公開API不建表。本機日常已啟用，遠端未部署。STATE_ARCHIVE 使用 web-feedback/v1/ 原圖與 immutable ZIP，附件記錄 owner／原存取 envelope／SHA-256。瀏覽器 IndexedDB process-web-feedback-v1 保存按 origin＋核驗帳號隔離的 Blob 草稿及固定待確認批次。另以 sessionStorage 的 `<origin>|feedback-v1|<核驗帳號>|board` 保存同分頁清單 UI 偏好（篩選、勾選 ID、目前 ID、scrollTop），不含案件內容／私人備註；只在 fresh list 核驗後套用有效 ID，不能作為權限來源。資料流與容量／授權限制見 [WEB_FEEDBACK](modules/WEB_FEEDBACK.md)，實測保全見 [交付](../docs/web-feedback/20261009-implementation.md)。

## 2026-10-08 畫布本機 journal

伺服器資料模型、D1/R2 schema與BOM/IPQC所有權不變。新增瀏覽器localStorage恢復紀錄，以origin／頁面／actor／generation／tab隔離，entries以workspace、stage、operation ID、x/y/nextIds欄位辨識，保留base與value；pending存固定patch/guard及operationId供收據查核。這是本機預覽，不是共享working或Save內容。細節與界線見[製程編輯台規格](../docs/specs/current/PROCESS_EDITOR.md)及[本機画布報告](../docs/ipqc-reference/20261008-canvas-local.md)。

## 製程編輯台相容欄位（2026-10-08）

operation JSON 新增可選 `editorType`（entry/manual/inspection/machine/exit/custom）及 `ipqcQueryEnabled`（C 查詢開關）。沿用 productCodes、bomSelections[productCode]、machineIds、instructions/instructionSteps、productInstructions/productInstructionSteps、mediaItems/productMediaItems、nextIds、x/y；不另建 BOM 表或改用量。沒有 SQL/schema migration、持久鍵或日常資料移轉。舊缺 editorType 依 template.presetKey 判斷；模板已退休時沿用穩定 mode=machine，其他未知類型通用顯示，不依名稱猜能力；原 C ipqcAssignments 保留。唯一占用鍵為產品＋正規化零件碼，涵蓋完整 working workspace 隱藏工段；來源改動或舊非法分配列待確認。新非法占用由最終 CAS 寫入驗證拒絕。視角／產品高亮不持久化。見 [規格](../docs/specs/current/PROCESS_EDITOR.md) 與 [保全結果](../docs/ipqc-reference/20261008-process-editor.md)。

## 群組路線相容欄位（2026-10-08）

categoryGroups[].defaultStages 為群組有序預設（null 表示已移除）；products[].routeMode 為 group 或 exception，products[].stages 仍保存實際有效路線。移除群組設定轉為保留路徑的例外；製程 workspace 保留隱藏工段完整內容。無 schema migration。見 [本機提交範圍](../docs/ipqc-reference/20261008-local-commit.md)。

# PROCESS OS — 實際資料模型入口

狀態：Current checkout source；2026-10-05核對db/schema.ts及serializer/adapter。純文件分工，無資料／schema／migration改動。本次未驗證實際DBrevision或scope狀態。

| 任務 | 正式欄位／資料流來源 |
| --- | --- |
| 使用者、角色、主資料、workspace/node、版本、BOM、dispatch、backup | [CORE](models/CORE.md) |
| FQC、IQC、IPQC-AB/C、設備與來源稽核欄位 | [QUALITY](models/QUALITY.md) |
| 模具設備／目錄／IQC引用／移轉／初始來源 | [TOOLING](models/TOOLING.md) |
| 例行 FQC 工作／計畫／報告／逐樣品結果／異常／照片 | [ROUTINE_FQC](models/ROUTINE_FQC.md) |
| V3shared draft、records-v1、receipts、照片wire／legacy相容 | [V3](models/V3.md) |
| Canonicaldomain／manifest、bootstrap、同步base | [CANONICAL](models/CANONICAL.md) |

## Persistence Overview

2026-10-07 Routine FQC回饋：新增唯讀`routineCatalog`完整分類投影，與正式時間排程來源分開；`half_yearly`對應既有半年曆期。沒有新增持久鍵、欄位、SQL或migration；既有Source快照不回寫。[模型](models/ROUTINE_FQC.md)／[驗收](../docs/routine-fqc/20261007-feedback.md)。

2026-10-07 模具完整流程：新移轉可選 `quantity`／`unit` 保存當時數量，由伺服器固定來源與操作身分；IQC 零件可選 `isEnabled`，模具引用仍以穩定 ID 讀取正式版本，停用／移除顯示保留歷史投影。loopback ADMIN 的模具銜接保全完整 workflow、cases、saves、receipts 與照片，只變更模具 record pointer，CAS 前建立精確原指標備份。無 SQL schema、migration 或遠端 binding 變更，欄位及演算法見 [TOOLING](models/TOOLING.md)，實際 3030→3000 驗收見 [報告](../docs/tooling/20261007-flow-acceptance.md)。

2026-10-06: optional operation-level `ipqcAssignments[]` and derived process references are documented in [CORE / Process Operation](models/CORE.md#process-operation--node). They use the existing process snapshot and CAS lifecycle; no table, migration, source-standard rewrite or live-data conversion occurs.

2026-10-05本機整合維持既有資料模型：legacy大型snapshot直接上傳已計算digest的UTF-8 bytes，讀取以同一份bytes驗hash後解碼，減少重複編碼；原JSON／R2引用格式不變。保留V3 records/chunks路徑與revision保護的原始儲存引用備份，無schema、migration或既有資料轉換。

Request-only `commandWireVersion:1` envelopes intern repeated raster data URLs using `media[]` and bounded `__commandMedia` references. They are expanded before module validation, permission checks and idempotency fingerprinting; they are not persisted storage references. Old commands and recovery records remain readable. The request limit is unchanged; invalid/unused references fail closed. Browser recovery uses the same envelope but preserves the original operation identity and guards on retry.

New receipts store action plus canonical interned-command SHA-256 (`commandDigestV1`), avoiding photo-sized receipt metadata. Replay uses the stored receipt's old/new fingerprint format; legacy raw fingerprints remain valid. Envelopes allow 64 unique raster strings, 256 references, depth48 and 8 MB expanded repeated-media characters; violations reject before mutation. These bounded request/receipt changes do not convert existing Local records.

Quality photo endpoints read only live account/role/maintenance keys for authorization, not historical workflows. User-reference protection first inspects legacy/V3 actor metadata, then scans verified immutable bodies serially when needed. Operational records restore validates every reachable body/index plus byte-exact legacy sources, streaming source SHA in Workers, and commits the original backup pointer via CAS instead of re-encoding complete historical JSON. Effective pending cases across all applicable scopes prohibit whole-state restore. Legacy restore retains its compatible path; reads and restore previews never automatically adopt a workflow.

### Hosted D1 / SQLite

`db/schema.ts` and the Drizzle migrations define four tables. Local upgrade 0002 adds `web_feedback_store(id,revision,payload)` and `process_revoked_sessions(token_digest,expires_at,revoked_at)` as described above; no remote migration was executed. The two business state tables remain:

#### `shared_state`

| Field | Type | Meaning |
| --- | --- | --- |
| `id` | integer PK | Singleton row; current code uses `1`. |
| `revision` | integer | Optimistic-concurrency version for the whole logical state. |
| `values` | text/JSON | Map of allowed shared-state keys to serialized JSON strings. |
| `updated_at` | text | ISO timestamp of the latest accepted write. |

#### `state_backups`

| Field | Type | Meaning |
| --- | --- | --- |
| `id` | text PK | UUID, hourly key, or scheduled-backup key. |
| `revision` | integer | Source shared-state revision. |
| `values` | text/JSON | Complete `shared_state.values` snapshot. |
| `reason` | text | Backup trigger/reason. |
| `actor` | text | Platform user ID or `system`. |
| `created_at` | text | ISO creation timestamp. |

The database does **not** currently have normalized tables for products, BOM rows, process nodes, users, roles, SOPs, QC results, dispatch records, or media.

### Browser and sync layer

The SPA retains its legacy `localStorage` call sites, but `public/process/shared-state.js` intercepts every allowed shared key into an in-memory mirror, batches changes, and sends them to `/api/shared-state`. Asynchronous server reads populate that mirror from D1/R2 before the application scripts run; script downloads run in parallel. New business writes and embedded media never enter native `localStorage`; it stores device-local preferences and preserved preexisting process-draft recovery copies. D1/R2 remains the durable shared source.

The opt-in `X-Process-Media: deferred-v1` read representation replaces large raster/video data URIs with `/api/state-media?id=<sha256>` delivery URLs. R2 `delivery/media/` contains byte-identical immutable copies, and `delivery/v1/` caches sanitized snapshot projections by content digest. The media route retains the shared-state read policy and supports ranges. POST resolves delivery URLs and verifies their hashes before validation/persistence, retaining the original data-URI representation and backup/export compatibility. `X-Process-Receipt: sha256` requests a compact receipt for each exact submitted value after the revision-checked write; the client verifies every digest before reporting success. Older clients still receive the existing full response. No SQL table, field, key or migration is added, and existing R2 objects are never deleted.

Legacy writes include a base revision; V3 commands instead carry scope generation, operation ID, client sequence and dependency guards, with backend shared-row CAS. HTTP 401/403/409 blocks writes for login/conflict handling and preserves unsynced updates in memory, with a best-effort `sessionStorage` copy under `process-unsynced-recovery` when it fits. A network/temporary failure pauses automatic writes; an explicit Save retries it once. Concurrent Saves share the same pending operation and drain later dirty updates before reporting success. The generic client has no polling or automatic failure retry; the IPQC-C V3 client polls scoped revision tokens and queries durable operation receipts. Failed initial loading refuses writes until data is reloaded.

An old native `processEditor:<category>:<line>` cache is validated against its envelope and stage-array shape and is never deleted merely by loading. When its server key is absent, the valid cached workspace remains readable and is staged for an authenticated editor. A differing server snapshot remains authoritative until explicit legacy recovery and Save. Clearing the cache requires a successful API echo of the current write, identical complete stage content to the old cache, an unchanged native copy, and no later queued update. Modified or invalid caches are retained. Reopening a draft uses its saved workspace when `savedAt` is at least its version's `updatedAt`/`createdAt`; protected version snapshots keep their existing authority. This uses the existing workspace/version JSON and adds no shared-state key, table, entity, SQL schema change or migration.


## Source of Truth and Data Flow

1. `data/canonical/` is the shared reviewed collaboration baseline. New Local bootstraps from it; bundled product/BOM files remain legacy adapters, not the latest baseline.
2. `masterDataControl.active` is the approved source of truth for operational products, categories, lines, stages, and routes.
3. Master approval reconciliation updates permitted runtime projections. Stage deletion protects pre-mutation product routes and formal/pending/draft/workspace references; it cannot clear those references to bypass protection. Necessary template activation follows the pinned PROCESS source and atomic linked-case checks described above.
4. `processAuthoringControl.activeVersionId` is the process-content source after explicit whole-platform adoption; otherwise `approvalVersions` retains the legacy source. Working or saved drafts never affect line playback until approved.
5. `dispatchBoard` selects which approved products appear on each line.
6. Shared changes are written as a new singleton-state revision. Cloud and host backups snapshot that state before protected mutations/restores.


## File and Media Storage

- Static application assets are tracked under `public/process`; legacy demo PNG references are not proof that their files exist. Saved template photos live in the process-version snapshot and, after approval, in the existing `processMasterData` projection. Fresh Clone real-image availability requires the separately reviewed Canonical image package rather than browser caches or untracked files.
- Existing BORUAXE demo defaults first reuse matching operation media from approved versions of the same category, line and stage, preferring current approval over historical superseded versions. This changes fallback resolution only, introduces no image field/entity, and never replaces existing operation media.
- R2 binding `STATE_ARCHIVE` stores content-addressed `snapshots/<sha256>.json` objects when a serialized state reaches 512 KiB. The D1 `values` column then contains a `__processR2` reference, digest, platformUsers metadata for host-backup authentication, and an optional maintenance-mode overlay. The public API always expands the snapshot and removes account passwords; it never exposes a bucket URL or maintenance credential. Legacy inline JSON is still supported, with no schema migration.
- Every shared-state, user, backup, scheduled-backup and release write uses the same serializer; R2 is written before the D1 compare-and-swap. A failed D1 write can leave an unreferenced immutable R2 object, never a missing referenced object. Reads verify the hash and fail closed if unavailable. Current objects are retained, including older backup references.
- Local full ZIP backups include consistent SQLite snapshots of the R2 metadata plus its blob files. Restore copies blobs and replaces metadata rows transactionally, avoiding overwriting a live SQLite/WAL file. Portable maintenance exports expand all business JSON and embedded media and must be paired with the static asset package.


## Integrity and Security Constraints

2026-10-07 例行 FQC 操作：既有 Document 增加 optional cancelled（操作者／時間／原狀態）與 lifecycle[]，取消不刪草稿／照片／案件歷史。planFamily、reportAvailability、dependencies 與驗證 issues 為 GET 唯讀投影；CAS、actor 收據及 saved/pending 固定快照不變。無 SQL schema、migration、D1/R2 binding 或日常資料回填。參見 [ROUTINE_FQC 模型](models/ROUTINE_FQC.md)。

- Shared keys are allowlisted and must contain valid JSON.
- Server permissions gate protected key families and approval/deletion operations.
- Active master-data changes require approval; deletion requires `master.delete` and is blocked while relevant reviews are pending.
- Restore enters maintenance mode and prevents normal writes.
- Public API responses remove user passwords.
- Current password values are not modeled as hashes; improving credential storage would be a future data-model and migration change, not an existing capability.


## Key ownership

Generic /api/shared-state allowlist由lib/process-state.ts的allowedKey決定；platformUsers、processCustomRoles、processRoleTemplateOverrides寫入已由route拒絕，其他項含approvalVersions、dispatchBoard、publishedProcess、processMasterData、masterDataControl、bomOverrides、versionSampleSeed4、backupSettings、canonicalQuality、qualityMasterControl及processEditor:*。專用品質／authoringworkflow routes可經各自權限寫入其control／recovery keys，不因此把這些keys放進generic allowlist。細節見QUALITY及V3模型。

DB binding保持DB，R2為STATE_ARCHIVE。舊檢具原型EQUIPMENT_DB、equipment_*表及/api/equipment/draft只是淘汰提案，不是實際schema。

2026-10-06 IPQC policy: optional `DraftIssue.code` and `contentIssues.policy=ipqc-completeness-v1` classify fixed non-blocking submission reminders in existing workflow/version records. See [V3 model](models/V3.md). No new entity, SQL schema, migration, binding, storage architecture, bulk history rewrite or daily-data conversion.

2026-10-06 review5 的逐群組 AB 操作已由 2026-10-07 [整份文稿規格](../docs/specs/current/WHOLE_MODULE_DRAFT.md)取代。`ipqcABMasterControl.moduleDraft` 保存全庫 `scopes`／`bases` 的 working、saved、固定 cases；一次 shared-state CAS 更新整份案件及各群組的兼容版本投影，穩定項目 ID 與歷史案件保留。未增加跨模組資料鍵、SQL schema、migration、D1／R2 binding。`reviewer-completeness-v2` 仍分類非阻擋待補。

2026-10-07 模具介面：optional `inspectionFrequency` 與既有 `frequencyMonths` 共同表示週／月／季／半年／每年，舊快照保留原值；更正沿用既有 `correctionOf` 穩定 ID 關係。確認總覽只讀原模組 adapter，不存新關聯或事件。詳見 [TOOLING](models/TOOLING.md)；D1／R2、SQL schema 與 migrations 不變。

2026-10-08 路線隱藏：核准產品最大路線僅控制 canvas 可見投影；legacy 與 V3 完整 workspace 保留隱藏工段及其引用。未新增 entity、schema、migration 或 storage key。3020 兩產品只改 category；ID、stages 與其他 control 不變。見[保全報告](../docs/ipqc-reference/20261008-group-route-canvas.md)。

2026-10-08例行FQC：既有ResultRow[]允許跨列同樣品多次測試，既有followup notes同次CAS記錄改善及複測；無新增欄位、SQL或migration。正式快照不改寫，單樣品失敗依每份正式報告各次結果聚合，細則見[ROUTINE_FQC模型](models/ROUTINE_FQC.md)。

2026-10-12例行FQC：維持ResultRow.samples既有陣列及Document.number格式，不新增欄位／SQL／migration。新選樣單一且同項跨列不重複，未變更舊樣品保存相容；新複測RTS／更正COR號，舊號不回寫。照片移除僅文稿引用，正式歷史與R2實體保留。[模型](models/ROUTINE_FQC.md)。

# Private-test owner bootstrap receipt

The fresh Sites profile appends `process_owner_bootstrap`, a singleton security
receipt with project/target/manifest/program/owner/attempt and time pins. It holds
no password, verifier or setup key. Conditional D1 batch writes create this
receipt and one maintenance-only shared_state owner; repeat/occupied targets
refuse, including after owner deletion. Existing three-table snapshot data and
applied legacy migrations are unchanged; this table is not snapshot business
data and is not restored/exported with credentials. No live schema/owner change
is implied. See [setup contract](../docs/sites/PHASE_TWENTY_THREE_OWNER_SETUP.md).
## Sites bounded import control metadata

Append-only fresh-Sites migration 0003 adds process_import_budget (singleton
immutable policy, cumulative reserved counters and active request) and
process_import_attempts (bounded per-request admission/result records). They are
control metadata, not business tables or snapshot resources. Prior migrations
and the three-table Snapshot V1 schema/fingerprint remain unchanged. Existing
targets migrate forward; no owner or business reset is implied. These counters
do not represent measured provider storage or a billing limit. The runtime
contract is docs/sites/IMPORT_READINESS.md.
# Cancelled import lifecycle

`process_import_retirements` (fresh append-only migration0004) stores the fenced
old campaign's policy/counters/target/transfer snapshot and approved next pins.
Old attempts, receipts and R2 staging remain separate from the active singleton.
Only a pinned owner action may switch the pointer/budget after atomic fencing;
no deletion/refund/lease expiry or account mutation. See
[cancelled import](../docs/sites/CANCELLED_IMPORT.md). Current3000 parity must be
resolved before selecting/activating new live data; an older R1 is not parity.

## Dormant native staging control metadata

Append-only fresh migration0005 adds process_import_capabilities (digest, exact
pins, owner epoch/generation, bounded windows/counters and existing-chunk
baseline), process_import_native_requests (capability+nonce, immutable request
digest/lease and outcome) and process_import_native_operations (per staged
provider/receipt operation planned/pending/succeeded/failed/unknown state).
These three operational tables contain no business rows, raw key, password or
session signer. The local fresh schema has17 tables; the real Site remains on
its previous14-table schema. No prior migration is edited. The default-off
Authorization path refuses mixed cookies and grants no normal user session.
See [native contract](../docs/sites/NATIVE_IMPORT_PLAN.md); live enablement is
held for independent security review and exact credential/action approval.
