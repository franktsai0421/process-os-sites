## FQC 標準與例行檢查進頁

「資料後台」的 FQC 標準分頁先讀取目前工作版本，再同時取得具權限的 AB 與檢具目錄。開始修改、儲存草稿、確認送審可收取精簡的操作回執。用戶端仍以重新授權的完整回讀核對版本與送審狀態。

「例行檢查」選 FQC 時，`GET /api/routine-fqc?entry=1` 在同一資料版本判斷啟用與版面。文件版只讀需要的目錄，整頁草稿版沿用原入口。已啟動排程的產生與回讀仍依原有權限執行。發生版本衝突時可從錯誤訊息重試。

可用 `scripts/benchmark-fqc-sidebar.mjs --routine-actions` 在本機編譯版量測兩個入口與例行文件操作，用 `scripts/benchmark-fqc-workflow-actions.mjs` 量測標準編輯。兩者使用拋棄式合成資料。

## 檢具刪除

設備草稿從檢具管理頁刪除，依照設備刪除、存取、送審與核准權限生效。伺服器回報引用模組，保留標準、例行與校準歷史。參見[設備規格](../../docs/specs/current/QUALITY_EQUIPMENT.md)。

## IPQC-AB 群組工段來源

分頁式主檔的 IPQC-AB 與畫布從同一組已核准的 AB.catalog 和 LINES 取得類別及工段。舊版主檔沿用 active.AB。有預設時依該順序顯示，空陣列顯示零個一般工段。缺少預設或為 null 時依同線別、同類別產品路線彙整排序。個別產品適用範圍、路線外舊標準和照片保留原有查閱入口。

## 2026-11-16 — 辦公室實測功能續修候選

AB無既存群組草稿時的開始修改僅建立RAM草稿，不預分配伺服器版本號；頁首明示本機未存。全模組最後快照時間明確標示全模組，不把A的儲存回執當成B本機內容已存；既存B內容、版本與同模組篩選保留規則不變。空群組與讀取失敗分開呈現。FQC目前main已含頻率預設刷新，新增『新增項目』的中越文與原生預設回歸，未將尚無部署證據的實站現象宣稱已重現／修復。[證據與限制](../../docs/acceptance/quality-office-followup-20261116.md)。
C另同步處理中Save／Submit按鈕狀態，保留既有busy防重送與原回執／權限保護；取消及明確錯誤後恢復，UNKNOWN須先查證。B保存重載、送審、撤回與C第二輪送審／撤回已被測試者證實成功，本次不誤列失敗。

## 2026-11-15 — 網頁實測根因修復候選

檢具移轉以合格的原操作回應／收據先呈現結果，關聯刷新獨立顯示；刷新中鎖住舊選取的重複確認，失敗不改已確認結果。檢具頁首區分本地未套用、共用未存、處理中、已持久化、讀取失敗與結果未知；未知操作 UI 僅查原收據。新增類別的本地代碼為暫編，伺服器依歷史保留號碼分配正式碼並回報差異，不重編既有資料。

IPQC AB `GET ?references=<equipmentId>` 為關聯專用精簡投影，僅回傳原可見版本中符合 stable equipmentId 的項目摘要；保留原讀取依賴、權限、歷史 SHA／格式錯誤。完整 records GET 使用有界 JSON 容器序列化；單份 immutable 原件仍先完整驗 SHA。檢具／模具工作流採用逐請求權限 phase，每個讀取／CAS 重試重新建立，保留回傳前、immutable 寫入後的 session 核對。

FQC「未設定→按批次」會同步顯示預設 AQL 欄與驗證訊息。共用操作紀錄的歷史 GET 失敗／409 過期，以唯讀查詢狀態呈現並提供明確重查，不使用「結果未知／同步失敗」描述寫入。[根因、測量、回歸與尚未實站驗收](../../docs/acceptance/quality-root-causes-20261115.md)。

## 2026-11-14 — IPQC operation speed (isolated candidate)

Exact IPQC page/workflow authorization phases reuse evaluation only inside the same request/selected state, with fresh session fences and per-CAS reconstruction. C retains exact platform final-approval cells. The existing bounded aggregate scheduler now also serves C reads/writes and scoped A/B Apply/restore/lifecycle writes; every selected object, integrity check, CAS, receipt and required readback remains. Client drafts, polling/deadlines and UNKNOWN recovery are unchanged. [Evidence, stage benchmark and limits](../../docs/acceptance/ipqc-operation-speed-20261114.md). No schema, live-data change or deployment.

## 2026-11-14 — 製程 IPQC 來源與反向引用候選

僅已核准 active version 的啟用未刪除子項可新建連接。A/B 按線別／類別／工段，產品欄位只作參考；C 按有效所選產品／工段，不增加產品路線門檻。來源改動保留舊版本 tuple 並標示；品質核准不核准製程。既有逆向引用讀取維持持久 PROCESS 版本／工作草稿，不查未完成表單。見[本輪矩陣](../../docs/acceptance/process-ipqc-link-rules-20261114.md)。

## 2026-11-13 — Equipment integration candidate

Inspection equipment retains per-page RAM across filters, offers one grouped
conflict decision and audited same-page readonly history. Photo header/body
waits are bounded; uncertain PUT uses only original-hash byte verification.
FQC/IQC atomic replacement Save and original receipt journals remain; IPQC
replacement does not gain automatic Save. No schema or persisted data changes.
[Evidence and limitations](../../docs/acceptance/equipment-integration-20261113/README.md).

## 2026-11-12 — FQC／IQC 單一整合候選（Draft #105）

FQC／IQC Save 以一次全域 Mine／Theirs／Cancel 決定目前整頁本機批次，最小同 ID／上層復活保留 peer 其他欄位；取消不寫入。未送表單與 IQC File 只留 RAM，首次照片 PUT 僅在明確 Save；UNKNOWN 保留原操作／照片收據，不盲重送，晚回應不得清除後來輸入。當前核准歷史同頁唯讀，顯示 owner、角色、revision、session 及換頁失效均隔離。設備頁替換 FQC／IQC 各自原子保存其整份共享 working，不含其他頁未送表單、不 Submit；IQC identified Begin 僅接受既有 bounded IQC client，失去 ACK 後只查原收據、不自動繼續 Save。其餘 IPQC 移轉維持既有協議。例行整頁資料關係見 [模型](../models/ROUTINE_FQC.md)。

main 已有 #70 缺漏統計及 #90 數值提示，不重複搬入或把歷史數字當現況。共用自審規則仍與 main 一致。來源、17 項對照、驗證與尚待真人／實站事項見[整合追蹤](../../docs/acceptance/fqc-iqc-integration-20261112/README.md)。本段取代下方候選中的「identified Begin 僅 FQC／IQC 仍 Apply 後手動 Save」敘述；舊紀錄保留。未合併、部署或修改正式資料。
## 2026-11-12 — Equipment-to-A/B transfer compatibility

The A/B transfer client now pins its expected actor to the original equipment dialog owner, preserving current authorization, intent and CAS fences. Compiled transfer 7/7 and ownership/save 27/27 pass; see the [A/B evidence ledger](../../docs/acceptance/ipqc-ab-integration-20261112/README.md). Draft only; no deployment or real-data changes.

## 2026-11-12 — Isolated IPQC A/B integration candidate

A/B grouped Save conflicts, original-ID retention, approved readonly history, explicit-check performance and completeness parity are integrated as a candidate based on main #100. Latest policy retains unsent RAM/Files/forms across A/B line/group/stage filters; only departure to another module discards unsent input. Photo ACK loss retains owner-scoped operation metadata, supports GET-only recovery and permits silent departure without restoring private forms. Whole-set mine retains multiple selected original identities with unchanged restore gates. No merge/deployment/live acceptance. [Sources, seven-scope coverage and test limits](../../docs/acceptance/ipqc-ab-integration-20261112/README.md).

## 2026-11-10 — Process IPQC source comparison notices

The process operation source comparator keeps changes in the current form, then the Canvas single Save persists the reference. It does not change the IPQC library, standards or photos. Both preview and adoption status describe this flow without a separate synchronization step; existing exact-history, fresh-permission, peer-occupancy and late-owner guards remain.

## 2026-11-08 — Equipment explicit recheck and structural ACK candidate

Equipment retry can revalidate retained input after delivery-only drift while actor object/id, epoch, host/target, generation and all original guards remain unchanged. A fresh exact-scope permission GET and private one-use confirmation renew only the existing runtime delivery; no journal, unknown command or receipt is replaced. Equipment Save snapshot equality ignores JSON object-key order but preserves array order and exact keys/types/values. Other shared workflows retain their comparison behavior. [Source proof, regression evidence and limits](../../docs/acceptance/equipment-no-poll-20261108/README.md). No model, persistence format, ACL or schema change.

## 2026-11-06 — PR93 display image proof follow-up

The merged dual-tab fixture now waits readonly for exact durable operation IDs: offline is emitted per observation, so it cannot fence all staged records. Missing/unexpected/duplicate IDs and probe errors still fail; actual reporter/IndexedDB controls preserve this boundary.

A test-only full-file/three-span display inverse preserves both distinct historical C image sites; actual current gauge images and eager/fullsize paths are tested directly. The separate Feedback outbox harness race is repaired with a non-creating reader/readiness fence. [Exact reproduction, test limits and CI gates](../../docs/acceptance/ipqc-c-display-ci-20261106/README.md). Product/source pins unchanged. Already merged main PR91 and #92 role presentation are inherited without alteration; no unpublished C409/B import. The direct reporting proof also composes its exact C I/O inverse before the unchanged historical pin.

## 2026-11-06 — IPQC C local gauge caption candidate

Local equipment ID edits keep the old server snapshot until Save. Display now uses that snapshot only for its own ID, otherwise the exact selected registry row; summary and expanded caption/photo agree. Matching historical snapshots and all wire/authority/guard behavior stay unchanged. [Root cause and isolated browser proof](../../docs/acceptance/ipqc-c-local-gauge-display-20261106/README.md). Independent of PR91 and the B scheduler/Save adapter work; only the C asset pin advances.

## 2026-11-06 — IQC numeric-rule advisory

Nonblank invalid batch numbers now receive an inline Chinese/Vietnamese advisory while local Apply, atomic Save and server Submit policies remain unchanged. Blank/custom/source/time and decimal policy are preserved; no schema or live-data changes. [Synthetic UI/API evidence and remaining gates](../../docs/acceptance/iqc-number-hint-20261106/README.md). Independent Draft candidate; no merge or deployment.

## 2026-11-06 — IPQC C performance/viewer follow-up candidate

Representative 1,735-row local API/browser profiling records actual bytes and separate observation windows; it does not reproduce or resolve hosted seconds-scale latency. Fixed-case rows now label disabled standards correctly; missing named review bases no longer appear as zero/all-added. Indexed first-match comparisons preserve diff results and avoid repeated scans. Exact fixed-before data is used when present; unloaded bases are explicitly unavailable. [Metrics, limits and tests](../../docs/acceptance/ipqc-c-performance-20261106/README.md). No server authority or persistent format change.

## 2026-11-06 — IPQC C explicit receipt settlement candidate

Explicit original Save receipt recovery now retires only the matching unchanged local batch, preventing already-saved creates from remaining staged. Unknown/404 still blocks writes; Done explains the barrier and Save disables immediately during dispatch. No persistent format change. Normal repeat creation and separate lost-ACK recovery are distinguished from the unconfirmed live click report. [Evidence and integration order](../../docs/acceptance/ipqc-c-repeat-save-20261106/README.md).

## 2026-11-05 — A/B scope read preserves current private input

A late scope permission reply captures current modal input before repainting only while its original actor object/id, epoch, delivery, scope generation, host, lifetime and client remain current. The same ownership predicate gates the permission result; stale completions neither capture nor repaint. Existing denial/Save/create/delete/Submit and receipt protections remain. The module asset pin advances to `20261105-ab-scope-input1`; no persistent format or data-model change. [Integration evidence](../../docs/acceptance/draft-save-batch3-20261105/README.md#pr87-late-permission-input-and-photo-decode-follow-up).

## 2026-11-05 — FQC 檢具移轉並存取候選

FQC preflight GET／準備失敗而未交給 POST 時，可由 client 私有 `isBeginNotSent` 證明原 attempt；來源同情境、同 identity／選取／journal 才撤未送 intent，重新明確確認。POST 例外／404 不適用。

審查後：明確 equipmentId set 即使同值也重驗生效／啟用；普通保存保留未重選的歷史 snapshot。來源先存 Begin ID，再用 FQC-only `beginWithIdentity` 核對 fresh basis 後發送；其他模組與原 Begin 不變。

FQC 原位置檢具移轉按鈕現在明確保存整份共享 working，含其他已套用修改；沿既有一次原子 Save、identified Begin／收據及原 guards。其他分頁未送輸入保留，其他品質模組維持 Apply＋手動 Save。 [實作與驗證界線](../../docs/acceptance/equipment-transfer-draft-20261105/README.md)。

## 2026-11-05 — 跨品質檢具替換安全候選

本輪跨品質檢具替換只補未知 Begin 證據保全、目標世代核對與成功項目重試隔離；仍為各 scope Apply 後由目標 Save，原子保存範圍尚待決。 [範圍、待決與驗證](../../docs/acceptance/equipment-transfer-draft-20261105/README.md)。

## 2026-11-05 — Equipment local editing / atomic Save candidate

Equipment forms/hierarchy/calibration/photos now stage in RAM. `save-local-v1` stages guarded Apply and allocation before one persisted Save; edit includes Save, submit remains separate and rechecks local input after confirmation. Exact normal POST authority is opt-in; unknown Begin/Save retains original receipt/guards and permits local abandonment. No quality product adapters or cross-module transaction changes. [Verification and remaining transfer boundary](../../docs/acceptance/equipment-local-atomic-save-20261105/README.md).

## 2026-11-05 — A/B local editing and atomic module Save candidate

`ipqc-ab.js` retains original group bases and local snapshots across selection changes. Forms and matrix change memory only; photos upload on explicit Save. `save-local-v1` guards each field/cell, allocates codes and saves the complete module in one CAS. Exact `IPQC-AB` bounded transport opt-in adds identified module Begin, original receipt lookup and unknown departure; unknown Begin never continues Save. Edit grants Save, while nested create/delete and Submit remain independently checked. No saved/formal/history cleanup or schema change. [Contract, tests and limitations](../../docs/acceptance/ipqc-ab-draft-save-20261105/README.md). Follow-up pins local Save/query completion to owner, delivery, lifecycle, model and original operation; stale callbacks cannot clear local data or repeat creates. Receipt recovery without a runtime snapshot adopts current authorized shared content. Legacy tests are migrated in place; prior server/data boundaries remain. The entry follow-up retains the owned confirmed local-Save ACK across denied rereads, shows saved-but-read-denied without replay, and refuses malformed epoch/delivery ports before any request. Current fixture-only inverses reconstruct the original historical bytes before compatibility proofs.

## 2026-11-04 combined candidate

FQC, IQC and IPQC C adapters coexist with module-scoped atomic Save and independent Submit. IPQC C maps server-assigned codes of earlier same-batch created rows before dependency comparison and preserves explicitly supplied optional creation reasons; existing/user-field guards remain exact. Shared navigation exclusions do not remove account mutation obligations; no schema or stored-data conversion. [Integration/source boundaries](../../docs/acceptance/draft-save-integration-20261104.md).

## 2026-11-04 FQC single-save candidate

FQC forms now stage in page memory; one save-local-v1 sends field guards and matrix cells to one atomic saved transition. Poll/global refresh cannot adopt over local changes. Edit includes Save only in FQC; submit remains separate. Navigation opts into checked silent local abandonment, preserving unknown receipt markers. No existing working/saved/history migration. [Evidence, compatibility and remaining gates](../../docs/acceptance/fqc-single-save-20261104/README.md).

## 2026-11-04 IQC candidate

IQC local forms now accumulate in document memory; `save-local-v1` performs guarded changes and server numbering before a single persisted saved result. Photos remain staged uploads. IQC edit also permits Save; submit stays independent. Submit must reject unsaved local snapshots before any confirmation/write and recheck after asynchronous confirmation, retaining the local edits until explicit Save. [Boundaries and verification](../../docs/acceptance/iqc-local-atomic-save-20261104.md).

## 2026-11-04 IPQC-C create-item candidate

`ipqc-c-create-record-mutation.ts` selects the fixed auth/C/master/equipment closure for canonical records create-item; the dedicated encoder changes only C plus its monotonic allocation index. Legacy/noncanonical states use full reading. CAS, create/edit/view, photo/equipment validation and receipt deduplication remain; session revocation is checked again after immutable encoding. The client gives only C create-item 45 seconds, retaining unknown on timeout/404. Unrelated record faults are now isolated, with opaque pointers preserved. [Tests and limits](../../docs/acceptance/ipqc-c-create-20261104.md). No schema or data change. The runtime create-item terminal GET now opts into a fixed auth/C read via `readback=ipqc-c-create-v1`; it retains fresh authorization and the full workflow response, while combined receipt/history/restore selectors keep the original path. Controlled POST+GET timing and its CPU/I/O tradeoff are in the linked evidence.

## 2026-11-04 — Combined IQC and FQC integration

The #72 integration includes merged #71/main `6247c00`: IQC receipt-only unknown recovery and scoped server timing coexist with FQC bounded aggregate reads. The shared client keeps bounded IQC/FQC deadlines at 45 seconds and other existing deadline scopes unchanged. Both test suites remain required; prior separate candidate results do not establish combined acceptance. [Integrated evidence](../../docs/acceptance/fqc-flow-performance-20261104/README.md).

## 2026-11-04 — FQC aggregate read overlap

FQC full/receipt/history GET and ordinary Apply/Save overlap fixed windows of at most five selected aggregate GETs per decoder phase. Aggregate text/JSON and nested body hydration stay ordered; independent snapshots and auth/business phases have separate readers. POST read overlap requires a command-only envelope and recognized ordinary or matrix syntax; mixed Begin and unknown fields retain serial fallback. Matrix Apply keeps its existing full dependency closure; only its waiting is overlapped. No wire, permission, CAS, schema or data changes. [Scope, fault behavior, paired measurements and acceptance limits](../../docs/acceptance/fqc-flow-performance-20261104/README.md). Earlier GET-unchanged statements describe their pinned historical candidates.

## 2026-11-04 — IQC uncertain operation recovery

Bounded IQC writes use 45 seconds; unknown errors retain separate original and receipt failures. Visible page/dialog queries never re-POST, and a write blocked by an existing unknown cannot query then continue. Inputs remain; normal unsent abandonment is unchanged. IQC-only server phase timings add no persistence or permission changes. [Evidence and limits](../../docs/acceptance/iqc-unknown-20261104/README.md).

## 2026-11-03 — Simple draft departure follow-up

The shared departure adapter offers input abandonment even beside acknowledged shared changes; it leaves shared content untouched. Routine FQC dialog cancellation is included. Non-FQC custom unknown paths remain blocked and need separate evidence contracts. [Scope, evidence and blockers](../../docs/acceptance/simple-draft-departure-20261103.md).

2026-11-03 IQC language follow-up: targeted pending-label/message text updates preserve open details and unsaved forms during same-page Chinese/Vietnamese switching; browser reproduction and verification are recorded in the IQC acceptance note.

2026-11-03 follow-up: nonblocking IQC frequency/supplier counts remain visible separately; legacy shared-draft fixtures now assert the existing revision, no-change and unsaved-content contracts. Baseline reproduction and final evidence remain in the linked IQC acceptance note.

## 2026-11-03 IQC missing-count correction

IQC workflow presentation returns generation/revision-bound draftContentIssues from the same iqcContentIssues checks used on submission. Missing counts count issues, accept valid source fallback, and exclude optional suppliers and import notices. Selected cases retain stored contentIssues; stale/absent draft results remain unchecked. Response metadata is never persisted; equipment structure, permissions and submission policy are unchanged. [Local evidence](../../docs/acceptance/iqc-content-issues-20261103/README.md).

## 2026-11-03 — FQC abandonment and unknown results

Explicitly abandoning unsent input permits SPA browsing while the original unknown Apply remains locked. The new client drops inputs without copying or restoring them; target preparation failure keeps the source. Original receipt lookup, generation/CAS and later collaborator changes remain authoritative. Other module departures require separate validation. [Evidence and limits](../../docs/acceptance/fqc-authority-body-20261103.md).

## 2026-11-03 — FQC authority audit hydration

Ordinary records-v1 Apply/Save hydrate the five pinned authority aggregates through the existing SHA-verified decoder, including normal `audit.before` bodies, before original authorization and business reads. Invalid JSON in an overridden maintenance aggregate still fails; hydrated unresolved bodies are refused before the override as well. Other commands/readers and frontend behavior are unchanged. [Evidence and recovery limits](../../docs/acceptance/fqc-authority-body-20261103.md).

## 2026-11-03 FQC unknown-result form recovery candidate

Open forms keep detached input baselines and submit guarded field deltas after model readback. Only a matching confirmed original operation advances that form's baseline; other editors' later values stay protected. Explicit in-dialog receipt lookup clears errors after authoritative readback, keeps input, and never re-POSTs. Matrix receipt lookup can settle with a form open. Stable creation IDs prevent duplicate inserts. Shared drafts, Save/review boundaries, permissions and schema are unchanged. [Evidence and live-incident limits](../../docs/acceptance/fqc-unknown-recovery-20261103/README.md).

## 2026-11-02 FQC whole-matrix Apply candidate

The primary matrix button sends `replace-matrix-v1`: the complete captured item/product selection replaces shared relations on the last successful CAS commit. The adapter projects only relation fields from current server rows; collection changes reject. Save separately snapshots the latest whole FQC working draft. Other forms retain guarded Apply. Narrow original refusal proof prevents nonexistent-receipt queries without weakening unknown outcomes. The new command currently uses the conservative full-state reader. [Implementation, recovery and evidence](../../docs/acceptance/fqc-matrix-last-apply-20261102/README.md). Private candidate, not deployed; supersedes the local-stage proposal.

## 2026-11-01 FQC same-field conflict Discard recovery (#60 / local integration)

Explicit matrix Discard now retires only exact current-client original pre-CAS guard409 failures after a fresh permitted draft read and local cleanup. It preserves peer data; Save remains explicit. Unknown/queued/in-flight/receipt and revoked/stale state remain blocked. [Implementation, original CI and remaining integrated gates](../../docs/acceptance/fqc-conflict-discard-20261101/README.md). No data-model or permission change; not deployed.

## 2026-11-01 — FQC required-dependency follow-on (local candidate)

Merged #57 is the baseline. Ordinary records-v1 FQC Apply (insert/edit, batch/matrix, soft-delete, adopted equipment replacement) and Save now have a separate eight-key POST capability: auth five first, then complete quality/AB/equipment dependencies from the same row. Unrelated aggregate pointers are preserved as unverified, not read or marked healthy. Required faults, structural checks, numbering, receipts, manual Save, fresh revocation and global CAS remain; ordinary/receipt GET and review/restore routes are unchanged. Whole selected aggregates remain conservative, including their other libraries. No schema/data/account/Site change. Scope, approved fault-boundary differences and pending evidence: [FQC required dependencies](../../docs/FQC_REQUIRED_DEPENDENCIES.md). The earlier entries below are historical acceptance statements for their pinned sources.

## 2026-11-01 — FQC Apply acceleration follow-on

Exact versioned Apply-only ACK omits duplicate POST live bodies after unchanged full projection validation; full fresh terminal GET, receipts, ownership and all fault/CAS checks remain. Synthetic n5 existing Apply 92.73→54.18 ms, wire 801,066→400,825 bytes; R2 counts unchanged, no live timing claim. See `docs/acceptance/fqc-apply-20261101/README.md` and reproducible benchmark. First CI lint found one test-only await diagnostic; fixed without weakening assertions. No migration/data/Site/deployment change.

## 2026-11-01 FQC Apply reliability candidate (not deployed)

FQC bounded commands now share the 45-second Begin/read budget; other scopes keep their existing budgets. Exact FQC request-local permission phases reduce repeated revocation round trips while preserving fresh phase/persistence/CAS/replay checks and state-revision retry. All ordinary FQC Apply callers share this transport; unknown/receipt, owner/tab/generation and manual-Save boundaries remain. Actual-handler synthetic evidence and native-CI limits: [FQC Apply acceptance](../../docs/acceptance/fqc-apply-20261101/README.md). No live data or schema change; not a live-speed or deployment claim.

2026-10-29 FQC browser-discovered dependency: current catalog APIs require ab.view and equipment.view in addition to fqc.view. Settings now show these existing prerequisites and reject newly introduced incomplete combinations; the FQC page explains missing grants before fetching. No automatic grant or broadened catalog API access.

2026-10-29 IPQC-C explicit-rights candidate (user approved): module view is required; view no longer grants withdraw, approval-platform view no longer grants module content, approve/return use their module cells. Restore is explicit and checked for create/delete effects. Legacy snapshot and owner/pending boundaries remain. Existing tests are updated to the accepted policy rather than retaining the earlier exception.

2026-10-29 equipment permissions candidate: V3 Save/Submit rendering and handlers use each right, not editable(); legacy full snapshot writes require edit+save(+submit), explicit create/delete and diff checks. Narrow effective dependency catalog authorization is unchanged. No live data changes.

2026-10-29 IPQC-AB permissions candidate: module Save/Submit use own rights; an existing whole-module draft is read without an unnecessary edit-gated begin POST. Initial draft creation still requires edit; group scopes, whole-module CAS/pending and membership fences remain. No data changes/publication.

2026-10-29 FQC permissions candidate: save/submit buttons use their own rights on existing V3 draft; edit is still needed to begin a draft. No workflow kernel or business state change. Stacked on users/IQC candidates; acceptance tracked in clear-rights report.

2026-10-29 IQC permissions candidate: V3 save/submit/withdraw buttons use their own rights, create uses create+edit; legacy snapshot writes require edit+save(+submit) and content create/delete checks. No data migration or publication. Depends on clear-rights shared permission foundation; browser acceptance recorded in users acceptance report.

## 2026-10-29 — 明示回應精簡與製程索引 / Explicit response projections and process indexing

- IQC 新 client 明示 `iqc-edit-v1`：編輯時保留 working/saved 及完整權限/metadata，active 正文於每次切換時重新讀取、核目前身份/權限/revision/generation。無草稿初讀與舊 client 仍完整回應；dirty modal、舊回應、撤權、跨 revision 與重試守衛保留。此為延後讀取，不改 storage、歷史、CAS 或資料格式。
- IPQC-C 新 client 僅對符合條件的 Save 明示精簡回應；權威 receipt/metadata 與相同 owner/base/working 才重建本次 saved/draft。舊 client、replay、非 Save、歷史修復/不匹配仍回 full。ACK 後有新輸入時不重送、不自動讀取覆蓋；pending notice 阻止新的寫入，保新鮮 permissions 檢查與拒絕後 poll pause，人工確認重新讀取或 owner reset 才解除；在途舊讀取不能清除 notice。伺服器完整驗證及既有 Save bounded 故障政策不變。
- 製程 incoming index 僅在正常字串 ID/edge 資料上消除重複掃描，legacy/異常形狀保原路徑與 issues 順序。1000 個無 edge 合成 operation 的 Apply median/max 291/1377→219/237 ms；第二次 Submit 176/192→182/306 ms，不能稱全面 Submit 提速，普通 Save 不主張此收益。

### 隔離程式測量與未完成目標

同條件固定樣本、真 handler + memory SQLite/R2；不含網路/DOM paint，不是網站實測。IQC 5000 筆、兩種 storage 模式各 3 pairs：回應約 5.91→3.10 MB（-47.5%），典型耗時下降但部分尾端較慢；Save/Submit 未全面低於 1 秒。切 active 額外 1 次 fresh GET+解碼，archive median/max 338/395 ms、records 182/217 ms，回應 2.81 MB；不是免費省去資料。

C 1000 產品/3000 項、records/revocation OFF、3 pairs：Save POST+解碼 median/max 1939/2034→1207/1824 ms，回應 2,405,122→1,113 bytes；獨立驗證 GET 另列，不是新成功路徑必經。相同真 handler corpus 的 actual writeShared CPU（不含 render/network）36/45→206/246 ms，新重建成本不可忽略；兩批分離不合造成實測端到端。這些正常路徑資料測於 response 版，後續 pending-notice 安全 gate 由專屬負測驗證，不重跑挑數。

IQC immutable alias、C allocation reuse/dedup/digest、AB index/whole-wire 試驗均未採；保留原失敗與 mixed 結果。原 180 秒 IQC runner 因收據末尾才輸出而 timeout；唯一授權恢復改逐 pair JSONL/300 秒，原固定樣本/產品/斷言未變。效能數字不是 CI 門檻，不承諾全部操作 <1 秒；AB 最終接受版 1000 項 Save 確認另列。尚未 PR、合併、發布或進行瀏覽器/真資料驗收，第四 19 項整體不視為全部完成。

## 2026-10-29 IQC 第二輪：同次 validation 重用

同一次 Submit adapter validate 只計算一次完整 issues，blocking 分類沿同一結果；helper 未傳結果時仍自行計算。錯誤內容／順序、設備政策、ACL、receipt、CAS、storage 與回應大小不變，無跨請求快取。

固定 5000 筆 valid/invalid 各 4 組交替配對的合成測量，每組 3/4 較快；valid POST 中位 2536→2101 ms、invalid 2247→1831 ms。此為 memory SQLite/R2、signed fixture session、revocation OFF；不是 live/browser 延遲，Save 沒有新增改善。原失敗 setup 與前輪不改善數據保留。新增 portable 14-case 全 issues parity／call count 2→1 回歸；本地及外部最終 checks 分別記錄。

## 2026-10-29 第四獨立增補：Begin、前景 polling 與 FQC 局部計算

在三個品質模組最後 source 上追加小 delta，不覆寫 single-read/owner/Save bounded 契約。Begin-only 45 秒包含 headers/body 等待；超過上限仍為 unknown、無自動 POST replay。新 busy admission 和訊息分類不替代後端權限/收據/CAS，也不是單次讀寫速度保證。

八個現有資料後台 polling owner 在 hidden/blur 停止、恢復立即查，idle 30 秒以 query-start 計；取消/替換後舊 response/finally 不投影、不重排新 owner。因 dirty-form 與網路等待，畫面更新可能晚於 30 秒。這減少不必要請求，不縮短單次 storage 等待。FQC diff/matrix/catalog/validation 工作量改善僅用 source 等價和合成 HTML 證據，不宣稱真頁面 latency。

Process review approve/withdraw/return 成功 ACK 先解除 busy，後置 advisory 仍執行，失敗明示驗證未完成；目前 owner 的 Review Reload 可明確重試。核准前 fresh inspection、POST/receipt/unknown 保留。製程 Sync/Apply/Save/Submit 沒有新加速程式；登入全程、初頁及多項 live latency 仍未驗。第四範圍不代表 19 項皆已完成。

## 2026-10-29 C 速度增補與 Save 完整性邊界

C 初頁依賴讀取重疊，Apply first-match 索引與 Submit coverage 索引為 request-local、無跨請求快取。正常 compact 15 paired 樣本不顯示完整 Submit 提速，storage/encode 仍主要成本；不宣稱 live 或 native-browser 驗收。

Canonical IPQC-C draft Save 使用一次性、模組限定的 bounded mutation capability：必要 C/master/equipment/auth 依賴完整驗證，保留無關 immutable reference，不重讀無關 body。使用者於 2026-10-29 明確接受此取捨：無關 body 缺失時原 full-read 拒絕、新 Save 可成功且原 reference 不變；這不是自動修復，也不等同全故障行為一致。required body/aggregate/foreign reference、allocation、fresh ACL、CAS retry 與 write failure 維持保護；legacy/不符合配置/其他 action 回到 full-read。沒有 schema 或資料遷移，不延伸 Submit/其他模組。

21 組隔離安全矩陣含 compressed legacy、已刪代碼保留、CAS 期間撤權、immutable PUT failure 零 CAS。大無關 body 的示範 GET 26→22、bytes 1,822,854→79,694；memory timing 不作 live speed 保證。新 portable suite 保留原 full-read 作對照並分列 accepted excluded-body policy。

## IPQC-C — 2026-10-29 stacked local candidate

C depends on AB's opt-in shared access-result ownership, retaining default client behavior elsewhere. Data and permissions are staged together; late responses, actor/epoch changes, and a newer local state cannot publish stale content. A receipt confirms the operation, not the follow-up read; 401/403 keeps the UI read-blocked. Explicit retry performs reads only and never automatically replays an acknowledged/unknown mutation. Quarantined private fields are not automatically restored.

Coverage calculation now builds an ephemeral strict-key index, preserving all existing conditions/order and leaving no persistent cache. Source/handler and synthetic-DOM checks are not native browser or live-data acceptance. This module has no migration/schema change.

## 2026-10-29 IQC 單 GET / lookup / render 速度增補

現有 full workflow endpoint 的單次 fresh compact response 取代 raw data + permissions 兩次讀取。必須完整 control（含所有 version snapshot）與九個 boolean permission 鍵同時有效；只採用 current owner，缺欄位、錯型、null version、current fence 或 owned 401/403 都保留可重讀的 blocked 狀態。POST/receipt、unknown、其他 client default read 的原契約不變，沒有以預取權限代替提交時驗證。

每次 request 建 first-match 結構索引；非字串 ID 沿原 strict lookup，snapshot 檢查及錯誤順序保留。每次 render 的 filtered parts 只重用於同次畫面，不跨事件快取，HTML 差分測試另列。固定 45 paired（187/1000/5000）memory handler 語義一致但 I/O 次數/bytes 相同，完整 Submit latency 未證改善；render CPU 改善也不是 DOM/live 驗收。原對照與不改善結果保留。

## IQC — 2026-10-29 stacked local candidate

IQC depends on AB's strict opt-in shared full-read ownership. Entry now uses one fresh full workflow GET (compact plus normal expansion), with complete control and all nine boolean operation permissions admitted together for the current actor/epoch/entry. It no longer combines two separately timed GETs; it does not reuse cached permissions or remove any server authorization. Read denials quarantine editor state, and explicit reread does not restore private input or resubmit an operation. Older ACK cannot describe a newer unknown operation as successful.

On an existing adopted draft, Save/Submit use their specific grants; new draft/legacy adoption still require edit. Photo upload uses the edit grant, with existing view/origin/content/CAS protections unchanged. Snapshot diff indexes remain local to each call, preserving strict ID/duplicate/field-order semantics. Synthetic handler/DOM and CPU evidence is not native browser or live-data acceptance. No data-model migration.

## 2026-10-29 AB 初頁與寫後讀取減量（本地速度增補）

AB metadata GET 的 `equipment=deferred` 保留完整品質資料，只不預載設備清單；明確設備入口使用 `catalog=equipment`，沿原 AB data-view 或 approval-view 授權，參數互斥及 unknown 查詢保持 fail closed。已知 scope 的權限與主資料可重疊，未知 scope 不臆造 grant；catalog 45 秒 deadline 是有界失敗處理，不是後端加速。scope/actor/revision/modal/ACK ownership 與正常編輯、保存、送審流程保持。

Synthetic 201 設備、真 UI/shared transport/記憶體 SQLite-R2 routes 的 1 warmup +3 交替樣本：entry/re-entry 回應由 62,078 降至 14,187 bytes；Save 73,368→25,477，Submit 75,895→28,004；請求數 2/2/4/5 不變。Apply 1 request/3,996 bytes 不變，這批樣本沒有提速。這些不是 live latency，draw 為測試 port、無 native DOM；只有使用設備選擇時才支付 catalog 額外讀取，不能稱整體零成本。

Shared client 的 full-read options 增加明確 current-owner/accepted-access 要求，供 IQC 單一新鮮回應使用。僅嚴格 opt-in 的非 JSON 401/403 保留 status 並隔離 owned grant；舊 read/POST/receipt/default partial-permission 規則不變，原 20 races/default/opt-in 回歸及新增 strict-read 負例保留。其他三模組的全流程與新 tree 仍須各自驗證。

## 2026-10-29 IPQC-AB 讀取歸屬、獨立操作權限與差異索引（隔離候選）

AB 是本輪三個獨立 PR 的 shared-client 父層。`shared-draft-client` 的 access-result guard 僅由模組 opt in：權限投影綁 actor／identity generation／delivery／讀取 owner，撤權後已在途的較舊允許不能復活按鈕；過期 401/403 保留原 HTTP 錯誤但不得污染新 owner。未 opt-in 頁面的既有行為另作回歸。命令排隊、UNKNOWN／receipt、server ACL、CAS、pending、歷史及儲存語意不變。

AB load 將獨立資料／目前權限讀取重疊，但只在兩者成功且 owner、scope、control／revision 均仍一致後投影；raw GET 401/403 立即隔離私有畫面／modal 並阻止寫入。已確認操作的 ACK 與後續讀取失敗分開呈現，不能因此重送操作；舊 scope、舊 revision、poll 或 ACK 不得接管新畫面。未套用內容保留在私有隔離狀態，不承諾新讀取後自動恢復。

依本輪明確操作政策，已採用草稿的 Save／Submit 分別看 save／submit，不再要求額外 edit；Begin／新建／legacy 採用仍需 edit。照片 PUT 改用 view＋edit，既有來源、格式、大小與儲存保護保持。真帳號、角色設定及資料未變。

Apply 的 `changes()` 使用本次呼叫的 first-match 索引，保留 patch／guard 順序、重複與特殊 ID／欄位行為；只改善同步 CPU，不減任何 server I/O 或檢查。測試是實際函式／handler＋synthetic DOM／memory storage，非 browser、實站速度或正式資料驗收。三 PR 最終 lint/type/build/CI 以各 exact tree 收據為準；本階段未上傳或發布，資料模型／schema 不變。

## 2026-10-28 核准後移轉／停用與退回修改流程補驗（使用者確認，未發布）

依使用者確認，正常流程調整為「新增兩器具→正常送審及獨立核准→四品質模組移轉草稿→明確保存／送審／退回修改／重新保存及重送核准」。無草稿時依權限 Begin；已有 editable draft 不多送 Begin。四模組的 pending／returned／revised saved 階段保持原正式標準，到原核准 route 成功才更新正式引用；返回案件內容及舊 save history／R2 bytes 不變。正常權限 actual route 回歸涵蓋四模組各一項標準；AB 採整份 module 審核，C 完整歷史內容由 fixture core.readState 核對，並非目的頁原生控件驗收。

用過的器具改測「停用」而非刪除：仍被正式標準引用時，停用 saved 的 Submit 回 422／EQUIPMENT_STILL_REFERENCED 且零持久寫入；先以正常四模組移轉、保存、送審與獨立核准清除該正式引用，再停用 Save／Submit／Return／改 notes／新 Save／Resubmit／Approve。核准前正式版器具仍啟用，核准後同一 ID 保留但 enabled=false，歷史仍在；反查確認舊器具無 current 引用、目標器具四模組一致。停用審核使用實際 UI writeShared＋routes；原分類流程的版本確認另有 bound review 控件測試，不把兩者混為目的頁控件驗收。刪除另用未核准、無引用／移轉紀錄的新 draft fixture，類別／子類只刪沒有下階資料者；不更改正式／來源／引用保護。

本輪只補兩個 actual suites 及流程文件，runtime／六命令 CI／shared core 與已審 d38ccbd 完全相同，沿用其未變 CPU 與安全回歸，不重跑無關大型項目。獨立審查與 exact source／log pin 另記隔離交接；無 browser、真資料、上傳或發布。這不是新業務規則或資料模型變更。

## 2026-10-28 檢具同步差異索引與原流程補驗（FINAL21 隔離候選，未發布）

`routine-equipment.js` 的 `snapshotChanges` 只在同一集合前後各至少 100 筆且 ID 全為字串時，建立本次同步呼叫的 first-match Map／ID Set，取代逐筆 `find`／`some`。保留 collection／row／field 的 patch 與 guard 順序、duplicate first-match、原 row reference；小集合或 legacy 非字串 ID 沿原掃描，不建立持久快取。原 32 筆樣本的時間沒有穩定改善，因此提高門檻至 100；1000／5000 筆隔離 lookup 計數分別由 2,002,001／50,010,001 降為 7,001／35,001。這只改善同步差異計算的 CPU 工作；不減任何授權、引用、I/O、CAS、pending、receipt 或故障檢查，不代表實站／原生畫面速度。

新增 paired 實際函式回歸 `test-routine-equipment-snapshot-changes.cjs`，完整比較有序 patches／guards、無變更、移除／新增、首筆重複、特殊／缺漏 ID、null／sparse／非陣列的 fallback／throw、原 reference 與連續呼叫。時間樣本無 PASS 門檻；功能及 lookup 計數才斷言。此第六命令加入原 `head_validation_06` 並獨立 fail-fast，前五命令與其它 jobs／gates 保留。

流程補驗使用正常 synthetic actor、實際 UI/shared transport 和記憶體 SQLite／R2 routes：新增兩類別／兩子類／兩器具；類別／子類的實際表單改名及一般照片 PUT、保留舊照；UI 拒刪有下階分類、可刪無引用且未生效的新增器具；編號／名稱搜尋、查看與編輯、Save／Submit／Return／Resubmit／Approve。四模組另建立兩個新器具，未核准目標拒絕且零 POST；經單獨明確 Save／Submit／獨立 reviewer Approve 後，再逐模組移轉與手動 Save，原正式標準／歷史不改。

**原順序的既有業務邊界**：新器具須先核准才能作為四品質模組的移轉目標；已生效／來源器具即使移空引用也不能刪，只能按原規則停用。未生效且無 active／pending／draft 引用的新 draft 器具才可刪。故不能宣稱「新建→未核准即轉移→核准後刪除」照原順序全部通過，更沒有為測試放寬保護。每步 timing 是 fixture／handler／synthetic DOM，不是 browser 進頁或原生渲染；瀏覽器維持未執行。資料模型及 shared core 無變更。

## 2026-10-28 檢具 Begin／跨品質移轉隔離候選（未發布）

範圍僅 `routine-equipment.js`（檢具與測試設備），不是 `tooling.js`（模具設備）。既有 shared transport 的 15 秒 timeout 不變；Begin 失去回應後以 actor／active baseline／generation 記錄 unknown，只做一次 GET，不能把匹配草稿歸因為原 POST 成功。普通重讀不清 unknown；使用者按「重新檢查並進入已存在草稿」後，以原權限、scope、唯一草稿、creator／已知 draft、projection 及 owner/epoch/delivery/view 核對，才選擇既有草稿。保留未套用內容；不重送 Begin、不自動 Apply。離開或換帳號的晚回應不得接管，自己的 busy latch 仍須釋放。

四品質模組移轉綁定原 actor／view／版本／來源／目標／勾選意圖；先 flush 已排入目標 client 的操作，再核對意圖後送 guarded Apply。target Begin unknown 以精確 endpoint+AB scope+意圖隔離；首次中止，後續明確 GET-only 復核仍不 Apply，需再次核對清單後移轉。既有 editable draft 不多送 Begin，pending/CAS/權限仍交原後端；AB unknown 停止後續 scope，其他 scope conflict 明列部分結果。只更新 working，不替使用者 Save、Submit 或 Approve。

編輯用引用 display 的四個既有讀取平行且同意圖 single-flight；模組失敗獨立呈現，寫入/引用更新事件使舊 in-flight 失效。刪除的 strict fresh/fail-closed 路徑不平行化。未增加背景輪詢。類別／子類別／設備目前已使用單一 `accept="image/*"` 上傳；沒有另設照片規格篩選，業務「規格群組」及設備規格不得誤刪，舊照片不移除。

隔離測試入口：`test-routine-equipment-begin-recovery.cjs`、`test-routine-equipment-transfer-intent.cjs`（full UI/shared transport，synthetic DOM/HTTP）；`test-routine-equipment-isolated-workflow.cjs`、`test-routine-equipment-four-module-transfer.cjs`（正常 synthetic 登入/審核與真 SQLite/R2 route handlers）。後者涵蓋四模組 Begin 失 ACK→GET-only 選既有草稿→明確移轉、existing draft 更新及 pending race；另以原授權 actual route 明確執行目的模組 Save（AB 為既有整份模組 Save），fresh read 確認持久快照，後續改 working 不改舊 saved／formal／case 與既有 object bytes；C 另以公開 workflow GET 核對 saved id/revision，完整 saved content 由 core.readState 核驗；另以原 shared client 接真 fixture routes，每輪先以正常移轉改 working，斷言新 saved id／save history +1／receipt.unchanged=false 與舊 snapshot 不變，再驗證四模組 Save 已 commit 失 ACK 時只查 receipt、receipt 503 時保留 unknown／阻止再次 Save POST、再以明確 GET 確認；不改 receipt 或重試政策。此段不是目的頁面的 browser 控件測試，亦未涵蓋目的頁面所有前置 Begin 控件。equipment suite 涵蓋 2 類別/2 子類/2 設備、只刪各一筆新 fixture、照片與原歷史保留、Save/Submit/Return/Resubmit/Approve。版本確認沿 shell `#review-equipment`，不是 authoring 正式版。

續修候選將四個新 suite 與修正後 session 契約共五命令加入既有 Local safety／head_validation_06，各命令保留獨立非零退出；不改其他 jobs、gates、permissions 或部署邊界。Node 24／鎖定 TypeScript／記憶體 SQLite-R2 沿既有依賴，官方 Windows CI 仍待獨立 PR 執行。

耗時只代表隔離 JS/handler；不構成 browser、native load/render、實站速度或 accessibility 驗收。未改資料模型、server writer、ACL、shared kernel、歷史或發布狀態。舊 session-recovery group 2 的「403 後自動 polling 恢復權限」期待與原基準 scoped read-pause 契約衝突，原 FAIL 證據保留；本次只修測試期待並加強第二 poll 零 GET／仍拒絕、明確 GET 成功與失敗／actor 漂移不恢復，原投影與輸入保全斷言保留。新契約完整 9 組通過；不是 runtime 權限修復，也不是 CI 或 browser 驗收。

## 2026-10-28 FQC 規則長文與矩陣雙軸顯示（本機候選，未發布）

檢查規則 badge 以欄寬為上限，長中越文及無空白自訂內容完整換行，不截斷、不侵入包含產品／操作欄；項目表保留固定欄與內部橫捲，操作鈕可分行。矩陣的 `✓`／`—` 只代表已納入／未納入該產品標準，與項目的啟用狀態分開；只有 `isEnabled === false` 在項目列標題顯示雙語停用 badge，legacy 未提供值與既有編輯 checkbox／項目清單相同視為啟用。停用但已選的產品仍保留 `✓`，不得用停用文字取代原選擇。雙語圖例及每格 aria-label 同時說明兩個狀態。

僅 FQC scoped selector 覆蓋 `.master-history button` 的共用 padding，固定 44px 單符號觸控格、保留鍵盤焦點；不改共用樣式。既有產品關聯點選、Apply／Save、permissions、pending、CAS、審核及歷史處理完全不改，無資料模型或資料回寫／遷移。JS／CSS cache tag 一起更新。

`node scripts/test-fqc-matrix-layout.mjs` 使用實際完整 renderer＋隔離 DOM 與 CSS 宣告契約，涵蓋中越四種啟用／選擇組合、legacy undefined、唯讀、篩選、重畫／切語言、長文 escaping 及零 I/O；`--before <原JS>` 另重現舊 selected+disabled 符號被替換與 legacy 顯示不一致。CSS 宣告測試不是瀏覽器 layout 證據，desktop／iPhone 及原生捲動、focus、寬窄畫面仍待唯一瀏覽器正常恢復後驗收，不能據此宣稱已部署或通過原生 UI。

## 2026-10-27 品質檢具替換預覽＋C 操作權限對齊（本機候選，未發布）

FQC／IQC／IPQC-C 已採 V3 的替換預覽依各自既有 `view && edit`；IPQC-AB 逐 scope 判斷 adoption，已採者用 `ipqc-ab.view && ipqc-ab.edit`，未採 scope 保留 legacy gate。待審不可選與原理由保留；AB whole-module pending 鎖定所有 scope。預覽零寫入；只有 working draft 會套用，手動 Save、固定 saved Submit、獨立審核各自分開。手動畫布 Sync、replacement legacy POST 不改。

使用者 2026-10-27 明確要求 C 對齊並與三模組一起送 PR。本次 C **只**把編輯／儲存／送審分別接到 `ipqc-c.edit/save/submit`，均須原 data view；不改頁面入口、navigation、view DTO、角色範本／帳號設定或全域 `can`。Review／history／withdraw 原權限與 legacy owner 邊界保留，不借本次重構所有 ACL。Delete DTO 收斂為 edit＋既有 delete，反映實際 mutation 原本同需 edit/delete，不新增刪除能力。

| C 動作 | 舊 gate | 新 gate／影響 |
| --- | --- | --- |
| V3 Begin／Apply／Restore | view | view＋edit；不再因可看即能改 |
| V3 Save | view | view＋save；已採草稿不另要求 edit |
| V3 Submit | view | view＋submit；只送最後成功 saved，不另要求 edit/save |
| Photo PUT、legacy Begin／Create | view＋submit | view＋edit；edit-only 新允許、submit-only/no-edit 新拒絕 |
| Legacy Delete | view＋submit＋delete | view＋edit＋delete；delete 權限仍必要 |
| Legacy Save | view＋submit | view＋edit＋save；因直接替換 snapshot，不能讓 save-only 偷改內容 |
| Legacy Submit | view＋submit | view＋edit＋save＋submit；舊端點同時替換 snapshot／保存／送審，不能旁路三動作權限 |

上述 legacy/photo 的 submit 是 C URL 映射後的 `ipqc-c.submit`，不是替換 preview 的 raw global Submit。Legacy seed、既有 pending review／withdraw 及 adopted `WORKFLOW_V3_REQUIRED` 保留。Photo GET 與物件 bytes／reference／歷史保留；未因本次新增自動授權或寫入真帳號。原始 shipped ADMIN/RD/STAFF cells 已開放三操作，但自訂角色／個別 overrides 的實際影響未知，需發布前呈現本表，不能聲稱已盤點所有真帳號。

C UI 將 draft 狀態與 edit 分開；Save／Submit 各讀實際 operation，不使用舊 `approval.submit→edit` alias。Server permission 未載入／撤銷、actor 改變或 delivery 需重載時 fail closed；保留正在輸入的資料及 unresolved receipt。未採 legacy 草稿要先經有 edit 者 Begin 採用，不能由 save-only 自動採用。

驗證：三模組既有 portable tests；`scripts/test-ipqc-c-operation-permissions.cjs` 正常登入、正常核准合成主檔／設備／C／非空圖片；legacy compatibility 是正常來源衍生投影，revocation 是隔離帳號 injection，非真帳號管理／legacy 匯入驗收。`tests/ipqc-c-operation-admission.test.cjs` 跑實際 C JS＋shared client VM，非原生瀏覽器。正常 build／完整 CI／目前候選的 native UI 與每鈕速度未接受，GitHub clean CI 必須通過；combined PR 不等於 merge／deploy 授權。資料模型無變更。

## 2026-10-20 FQC 審核報告的異常案件導覽

審核平台點選報告的異常案件連結時，沿用既有路由切回例行檢查，再顯示原案件；避免仍使用只接受文件的審核 renderer 而清空明細。保留原選取清理、路由權限、掛載讀取及非審核頁的焦點／捲動行為，不改 API、樣品、照片、歷史、角色、CAS 或核准規則。`node scripts/test-fqc-approval-case-route.mjs` 僅為抽取實際函式的可攜控制；此新修正的真 GUI、建置與最後 ZIP 須另以[唯一交接](../../HANDOFF.md)收據接受，不能沿用修正前4a3的通過聲明。持久資料模型無變更。

## 2026-10-20 FQC 合法空檢具庫與正式 AB 主檔讀取

檢具 API 正常回覆200、schema1、activeVersionId為null、versions為空陣列且基本控制欄位有效時，FQC保留空檢具選項，沿用既有目視檢查流程。HTTP失敗、無權限、格式破損或失效的正式版指標仍顯示錯誤；沒有建立或假造核准檢具版本。

FQC每次掛載透過現有AB共用草稿client的正常唯讀入口，取得唯一activeVersionId對應的approved snapshot，並核對view權限與products／lines／categoryGroups陣列。只保存在本頁RAM，不覆寫localStorage、主資料草稿或歷史；舊身分、過期掛載與被較新請求取代的回覆不得接管新畫面。原角色、API寫入、CAS、pending與審核規則不變；未新增跨模組自動輪詢。

可攜回歸入口：`node scripts/test-fqc-catalog-read.mjs`。此測試驗證實際產品函式的合法空庫、讀取拒絕與身分競態；原生GUI、最後ZIP與完整FQC業務閉環按[交接](../../HANDOFF.md)及唯一索引各自接受。持久資料模型無變更。

## 2026-10-19 FQC 審核摘要採相同有效項目母體

審核前後的缺陷與檢查項目數量均排除 isDeleted 墓碑，避免既有刪除紀錄被誤報成這次移除。這只修正摘要計數；版本內容、歷史、ID、草稿、權限與 CAS 不變。既有完整審核 renderer 的回歸共 7 組通過，其中新增 8 情境各驗中越文；兩檔語法與定向 lint 0。這是程式層證據，未冒稱新包真 GUI 通過；實際包與冷安裝狀態依唯一交接索引。

## 2026-10-17 檢具延遲開窗與 FQC 歷史篩選可見性

檢具編輯先等待既有引用讀取，完成後再核對最新操作序號、目前頁面、身分／登入世代、版本／同步世代與可編輯狀態，並重新取得目前檢具；過期回覆不能重開已關閉表單或重設編輯基線。新增、分類／版本選擇、有效 node/view/transfer 視窗意圖與重新掛載使舊編輯要求失效；已有視窗時不新增編輯要求。不改其他視窗自身的引用／預覽流程、照片、CAS 或權限。實際 input handler 原本會同步更新 working 與 DOM；額外 DOM-only fixture 不代表正常輸入不更新 model，H25 測試標記消失原因仍未證。

FQC 回查的歷史項目不在目前線別／類別選單時，保留並明示該篩選；使用者選「全部」才解除。保留原查詢值與 escaping，不改資料、API、排程或審核規則。新增兩個可攜測試入口 [延遲開窗](../../scripts/test-routine-equipment-edit-open-race.mjs)及 [FQC 篩選](../../scripts/test-routine-fqc-filter-selection.mjs)；實際 CLI 分別 41 案／7 組，加原續用 9 組皆通過。五檔語法通過，定向 lint 仍保留 FQC 原有 beforeunload 診斷 1 項，非全站 lint PASS。

H25 的舊名稱未修改關閉、正常停站後同步失敗標籤／輸入保全已有窄真畫面證據；FQC 測試計畫完成儲存重開、兩端撤回、內容保留、不同人核准與歷史，以及真人 Ctrl+R 提示／取消保留輸入。新兩項修正的受影響 GUI、建置與正式配對包仍依[整合進度](../../docs/local-integration/20261014-github-upload.md)及最新索引，不能以記憶體測試擴稱通過。資料模型無變更。

## 2026-10-17 檢具同步標籤與舊名稱編輯判斷

檢具讀取失敗時，以既有 `VersionDraftUI.updateSync` 將同步標籤更新為失敗；保留已儲存快照標籤、目前表單與明確重讀限制。編輯名稱的未套用判斷只把比較基線轉成單行文字欄位顯示值（移除 CR/LF、沿用 trim），避免含換行或首尾空白的舊名稱在未編輯時誤觸關閉確認。原始名稱與 formSnapshot 不回寫；真正名稱變更仍提示，Apply／Save、照片、角色、CAS 與所有其他 dirty 檢查不變。

既有九組續用測試擴充第九組，以實際共用 UI 模組核對失敗標籤與雙語名稱案例；前八組沿同產品候選結果，第九組補足 shell 初始化 seam 後通過，原初始化失敗保留。名稱值為明列 fixture，並非真瀏覽器 sanitizer／原生確認驗收。原生成果、來源、建置與未完項只依[整合進度](../../docs/local-integration/20261014-github-upload.md)及最新索引；資料模型無變更。

## 2026-10-17 檢具編輯視窗刪除權限

編輯視窗的 `#routine-delete` 納入既有 shared client 的 delete 權限控制；可編輯但無 equipment.delete 的使用者仍可套用內容，刪除鈕維持停用。`deleteEquipment` 入口及既有 sameContext 同時重查 `permitted('master.delete')`，阻擋引用等待或兩次確認期間單獨撤回刪除權限的本地移除。沿用實際 quality-routine-equipment 路由至 equipment.delete 的映射，不改角色、API 或製程的業務權限例外。

嚴格四模組引用、來源／正式版保護、原 actor／working／generation／version／item、雙確認及 server CAS 均保留。既有 permission-notices 測試增加實際產品函式／shared client 的九個角色與撤權情境，舊程式在預期 modal 斷言失敗、修後通過；原18項刪除引用防護經新增依賴的中性 fixture 適配後仍通過。這些是記憶體測試；修後原生 STAFF／RD、來源凍結與建置依[整合進度](../../docs/local-integration/20261014-github-upload.md)與最新索引逐項接受。未變更資料模型。

## 2026-10-17 檢具新增表單續用保全

檢具新增視窗讀取失敗時保留輸入，提供明確重讀入口。正常重讀重新核對伺服器 platform 同身分、公開登入世代、最新模組權限、版本、pending 與 generation；舊 working／syncBase 及欄位 guards 不推進，不代做 Apply／Save，不解決或重送未知命令。文字／群組及原 File／URL 留在原表單；等待時輸入、離頁再返回與舊請求收尾均限定原表單擁有者。這不修改角色、API、CAS、持久資料或既有審核規則。

可攜回歸入口：`node scripts/test-routine-equipment-session-recovery.mjs`，九組實際函式／client／kernel CLI 與既有18項刪除引用防護通過；仍是記憶體／假 DOM 測試。有回報浮鈕時，新增／編輯視窗確認區保留82px右側空間，檢具清單底部保留76px，讓末列操作可捲離浮鈕；不改卡片排序、分頁、刪除確認或引用防護。H18／H19 正常畫面已限域完成同身分真斷線、失敗重讀、斷線後補字、同表單／照片恢復，以及新增、儲存與 true reload；內部 File identity 仍只由記憶體證據覆蓋，並非整頁或所有未知結果接受。H17 原生 QA 照片增改刪的窄證據依受影響範圍沿用；[整合進度](../../docs/local-integration/20261014-github-upload.md)區分層級。

## 2026-10-16 品質標準欄位防覆寫與顯示提示

FQC、IQC、IPQC-AB／C 的既有欄位 set 由 client 帶入編輯基線 old-value guard，server 要求對應 path 並拒絕 stale 同欄位；移除文字欄位免 guard 捷徑。不同欄位仍可合併，原新增、刪除、照片／引用、pending、角色、CAS、operation receipt／retry 及核准規則不放寬。這不替代 V3 Save 結果不明的保全／恢復驗收。沒有持久 schema 改動。

品質欄位old-value guard維持同actor原值／世代檢查、拒絕與輸入保全；照片、頻率及其他欄位不由指定名稱／備註的窄證據擴稱接受。歷史顯示相容V3 reviewedBy／actorName／comment與既有label／actor／note，保留有效legacy字串及空comment；設備沿用legacy action並補approved／returned／withdrawn別名，已知動作依當頁中越文顯示，不改raw history。IPQC-AB整模組案件使用module client唯讀檢視；共用viewer依合法scope＋collection展開基準、errors／items，標題只省略空段、保留0／false及原值escaping，raw基準ID、固定前後內容與照片不改；舊BOM／workspaces／flat保留原輸出。已格式化快照的i18n-skip防止全域翻譯重寫原使用者理由與內容，當頁語言來源契約見[入口](RUNTIME.md)。所有修正未改API／schema、角色、CAS、pending、送審或核准規則。各次原FAIL、修後限域真GUI、四案流程與未驗範圍集中於[整合進度](../../docs/local-integration/20261014-github-upload.md)。 共用歷史僅於合法 history client 接管時移除本 renderer 直接擁有的初始空訊息，不刪 legacy／section 空狀態或錯誤；載入、分頁及權限契約保留。H13 真資料歷史中越文載入後14版本／6儲存且無假空訊息，真空、網路錯誤等仍以純測試與未驗範圍區分。

IQC 缺名稱屬 missing，依既有規則可儲存／送審，runner 修正與純 handler 不替代真 GUI。H9 IQC C1 已在正常審核畫面收到固定全庫案件，明確自審發回後 true reload draft19／active16；H15延續同份draft19後，C2一次原生confirm再遇focus timeout，未假定送出成功、未重複送出或用後端寫入替代，C2／C3／C4仍未接受。Routine FQC 的 F1 先前批准保留源於代理對持久初始化的判斷；H15 本日確認啟用已遭自動審查實際拒絕，啟用0寫入／未建計畫，待直接批准且之後仍須正式工具審查。未偽造物理結果；本日預覽與拒絕界線見[整合進度](../../docs/local-integration/20261014-github-upload.md)。品質 editor 路由與原權限契約見[入口實作](RUNTIME.md)。同 frank 自審不代表不同員工／審核者、全權限格或實體設備接受。

## 2026-10-15 引用查詢與編輯失敗保全

FQC deleteError 失敗會恢復 version／history／revision；Routine Equipment 反向引用保留 scope＋version＋item 身分，查詢失敗或缺內層 items 明確顯示 unknown，planned AB 回傳正確 scope。IPQC-C 建立案件以 receipt.operationId 對應 server 的 item-/error- ID，保留等待期間的新輸入並防止未知結果重複建立。既有 pending、CAS、角色及審核規則維持。

IQC 檢查項目／零件與 FQC 檢查項目表單在開啟時固定 actor 物件與 ID、generation、version ID；照片等待前後及 Apply 入口核對原表單擁有者與目前編輯／pending 權限。舊表單不能切換使用者後改以新使用者送出；已發出的命令不宣稱撤銷，舊 ACK 也不關閉其他身分／版本表單。FQC 多檔照片逐檔顯示成功部分，讀取失敗顯示錯誤、停止後續檔案並解鎖精準 input，避免畫面未顯示的照片被 Apply。

新增有限案例與來源／分支重綁見[按鈕證據](../../docs/local-integration/20261015-button-coverage.json)。Tooling nested forms 和 IPQC-C create/second-Apply 另有真簽章隔離 handler／Save／fresh read 尾端；Routine selected AB transfer 只證明 selected-scope working Apply 與 stale-preview zeroPOST，未執行 Save／Submit／Approve。不把純 VM、server、原生 GUI 三層合併為整頁通過。未變更 schema、正式資料或核准版本回滾規則。

## 2026-10-14 本機候選補正

routine FQC exportDocument等待blob並完成FileReader error/abort；設備deleteEquipment採strict fresh全引用讀取，任何缺資料／HTTP／解析失敗保留內容並阻擋，await前後重核actor、control actor、working identity、sync generation、version與item，確認後仍重核。server權限／CAS／pending／BOM interlock不改。5＋18函式VM PASS，真GUI未驗。

[驗證與界線](../../docs/local-integration/20261014-github-upload.md)。

## 2026-10-10 中越文與後台

資料後台 quality-routine-reports 僅建置中，不再重複掛載例行 FQC 頁；例行檢查入口及資料保留。FQC 語言切換重畫與失敗提示、IQC 標籤屬性及 IPQC-C 頻率使用當前語言。共用 interface-layout.css 控制按鈕不拆字、窄畫面分頁橫捲與流程名稱欄寬。[驗證界線](../../docs/local-integration/20261010-ui-language-review.md)。

# 品質實作現況\n\n2026-10-08最新例行FQC：[計畫報告入口、分類定位、改善複測合併與同樣品多次測試](../../docs/routine-fqc/20261008-plans-groups.md)。隔離3040已加入10個DEMO（建立時未安排；後續使用者可能已使用），不可重設。實作規則集中於[模型](../models/ROUTINE_FQC.md)。

2026-10-08例行FQC現況：[11項清單／階段／複測操作改善](../../docs/routine-fqc/20261008-navigation.md)包含捲軸保持、RPT/DSP分類、草稿未送審快捷、目前文件標示與固定原樣品引導；此前草稿捨棄／平台審核見[22項操作改善](../../docs/routine-fqc/20261007-operations.md)。演練資料已由使用者後續操作，不能再把3/4當作尚未安排。資料投影見[Routine FQC model](../models/ROUTINE_FQC.md)。

狀態：Current source notes；整理自本 checkout 既有現況文件。2026-10-05只定向核對來源，不重跑功能測試；歷史數量／版本與PASS僅屬原日期證據。確認需求見[現行規格](../../docs/specs/current/README.md)。

The Quality Management left navigation exposes five framework views: Overview, Standard Search, Quality Reports, Routine Inspection, and FPY. Both shells show the same permission-controlled Approval, Process Builder, and Master Data routes in a visually grouped navigation panel. Master Data remains one shared page and source: its Process section retains AB, C, BOM, line/stage, process data and users/permissions. Its Quality section exposes seven parallel workspaces: FQC, IQC, IPQC-AB, IPQC-C, Mold Equipment, Routine Reports Database, and Routine Equipment. FQC, IQC, IPQC-AB, IPQC-C, Routine Equipment, and Mold Equipment have functional workspaces; Routine Reports Database is a construction placeholder; the implemented Routine FQC page remains at the separate Routine Inspection route. Routine Inspection has four entries: complete FQC and explicit IQC/mold/calibration construction placeholders. The per-document shared drafts, item/period scheduling, actual samples, uploaded-photo validation, approvals, retests and explicit closure are described in [Routine FQC model](../models/ROUTINE_FQC.md); [3040 acceptance and 3000 integration](../../docs/routine-fqc/20261007-acceptance.md) distinguishes live API/UI evidence from isolated kernel fixtures. Tooling uses the current VersionDraftUI and its own shared scope; see [Tooling implementation/model](../models/TOOLING.md) and [3030 acceptance](../../docs/tooling/20261006-acceptance.md). Switching between Process and Quality tabs is scoped so process tab event listeners never overwrite quality tab click handlers. Left navigation buttons set both `data-view` and `data-dual-view`, `canView` acknowledges quality views, and `decorateSystemShell` re-applies after platform identity updates, preventing sidebar navigation buttons from being hidden after draft save or submit actions.

IQC has an editable versioned workspace; its daily Excel preview/import entrance is removed, while source audit and maintenance tooling remain. The Excel audit retains 187 parts, 538 original error codes, 538 check items, Vietnamese values and 185 photos matched by worksheet drawing anchors; parts `3030912` and `3040117` have no source image. The supplied category map was checked by part code and name (ignoring cell line-wrap whitespace only), assigning all 187 parts to eight categories. The source import began as an unapproved IQC V1 draft; later Local edits can add records without changing the 187/538 source baseline. The searchable left list filters by category and supplier without rebuilding the focused search input, and presents the first photo with small edit/delete controls; the right detail separates selectable error codes from always-expanded check items, with formal frequency and photo/equipment details. Part creation and supplier/category management are visible to permitted editors even on an active version, opening/selecting a draft without bypassing pending locks. Management uses searchable compact rows and two delete confirmations. List selection preserves the scroll position. New error/item codes preview reserved next numbers (server allocation remains authoritative), and item headers show the parent error code/name. Item dialogs keep scrolling inside the body with fixed Save/Cancel actions. Draft editing supports categories, ordered suppliers, parts and photos, error codes, check items and collapsible batch/time rule cards with a one-rule minimum. Original supplier text remains in the versioned source fields but is not shown in the daily list. Labels and fixed choices switch between Traditional Chinese and Vietnamese without translating source values. `/api/iqc` enforces role checks, shared-state revision conflict checks, server-allocated new numbers and draft/submit/return/withdraw/approve transitions; immutable photos use `/api/iqc/photo` and existing Local R2. IQC review cases appear in the existing Quality Database approval tab. The original blank check-item name, composite supplier strings and `3080601XI` supplier discrepancy remain visible source issues with direct part/item edit navigation rather than invented values.

IPQC-C uses the existing C-line product and stage master without overwriting names. Its Quality Master Data workspace shows product search with stable scroll position, stage routes, visible error/item view/edit/delete actions, separate standard and CPK flags, inspection descriptions with non-blocking missing reminders, an FQC-style visual/equipment switch and category/subcategory/specification-group equipment picker with photos, ordered private photos placed among instruction paragraphs, and a selectable first-photo list cover. Selected-equipment cards show a thumbnail above the standard and link to read-only Routine Equipment information. Specification-group display labels omit legacy independent/candidate prefixes without changing stored group IDs or source names. The editor places standard/CPK flags above standard and photos below the inspection description; context cards show product/stage/error/name/code. Removed reason, raw-tool, duplicate-method and non-applicability controls retain existing stored values. V3 working edits/manual saves may retain incomplete business fields; submission retains the existing standard requirement and invalid filled-rule checks; missing description/frequency/coverage follow the scoped [IPQC policy](../../docs/specs/current/IPQC_POLICY.md), not the removed method input. Its item editor offers FQC-style batch/time sampling rules, including custom values; historical free-text frequencies remain unchanged until deliberately edited. The draft shows a collapsed missing-data list with direct fix buttons, capped at 40 rendered entries for large imported snapshots, plus separate collapsed history. The last editor is derived from edit actions, not a later reviewer action. An audited Local-only Excel CLI built the verified 862-row source as 862 linked error codes and check items across 81 products in an `initial-build` V1; the original rows and SHA-256 remain preserved without inventing a supervisor approval event. Subsequent edits adopt a single V3 shared working draft through `/api/ipqc-c/workflow`; existing pending legacy cases must finish first. Dialog confirmation synchronizes guarded changed fields, manual Save snapshots all synced contributors, and Submit uses only the confirmed last successful save. Visible IPQC-C screens poll a revision token every four seconds while preserving open form inputs. Lost write responses use actor-owned operation receipts before retry. Return/withdraw require reasons and retain immutable cases; normal self-review is denied, while ADMIN self-review needs explicit confirmation and audit. Editing uses the current single vertical order with contained mobile fallback. Permission-gated case history uses a 20-row table and side-by-side fixed before/after content, photos, reasons and actor/time; historical restore previews current-versus-source differences, checks current permissions/generation/revision and pending locks, and applies only unsaved changes; newer allocated IDs remain soft-deleted instead of being removed. This Local integration shares port-3000 D1/R2 with IQC, FQC, and Routine Equipment; Staging and Production remain untouched.

IPQC-AB has a separate Quality Master Data workspace using the effective AB product, group and stage master. Error codes, check items and a product-column/item-row relation matrix are editable by line and group; item dialogs also edit product associations. The item list separates enabled state, selected-equipment photo/code/name and frequency; the equipment card links to read-only Routine Equipment information. The single inspection-photo editor preserves both legacy photo arrays. Enabled status, inspection mode, equipment selection and formal batch/time rules remain distinct. The category/subcategory/specification-group/search picker shows all effective equipment with photos; enabled equipment can be selected, matching FQC/IQC rather than adding calibration/source-confirmation exclusions. Unchanged historical equipment links remain valid. Product cards align code/name/checkboxes; modal redraws preserve scroll with fixed footer actions. Versioned draft, confirmed formal submission and review appear in the Quality Database approval panel. The daily test-submit button is removed; existing test cases/history remain distinguishable and never become effective. Routine Equipment lists IPQC-AB references by draft, pending, active and historical versions using stable equipment IDs, not Excel tool text. The pinned latest `IPQC_CHUAN_29092026_V.xlsx` IPQC sheet is audited against effective Local AB master (38 groups/299 products), fully expanding merged multiline product lists. Its 9,949 expanded relations yield 7,343 accepted rows and 1,065 distinct item/product links; 40 source-number standard splits are handled and four shared-basic-field conflict groups remain excluded. A separately maintenance-authorized Local incremental import reuses authenticated draft/CAS persistence, source provenance and three-way field baselines, not item code alone. Existing codes, photos and manual equipment/rules/text remain attached to their original item; ambiguous identity is deferred, and only confirmed untouched missing imported items can be soft-deleted. Port 3000 has 24 unapproved group drafts with 158 errors, 331 source items plus four preserved manual items; this reimport added 270 and updated 61 items while preserving two stored photos and manual frequency edits. No submission, active-version, unrelated shared-key or remote-data change occurred. Row-level CSVs, conflicts, backup restoration and reproducible commands are documented in `KD/IPQC-AB/08_Local重新匯入結果.md`.

Routine Equipment uses the existing Quality Master Data and Quality Database approval entrances. Its four-level editor persists categories and subcategories independently of groups, including empty nodes; each level has in-place add/edit/delete driven by in-page modal dialogs, auto-selects newly created items, strictly blocks deletion while it has children (including hidden/inactive equipment) with descriptive count banner alerts, and requires two consecutive confirmation dialogs for deletable empty nodes and draft-created equipment (effective and source equipment cannot be deleted and prompt disabling instead). Category, subcategory, and group dialogs support independent photo upload, preview, replacement, and removal (`photoId`), displayed on cards with normal aspect ratios. Missing representative photos for subcategories and groups under C01~C06 are auto-filled from member equipment, while C07 and later are excluded. A dedicated read-only "查看資訊" button is available across all 4 tiers (category, subcategory, group, and equipment) to view large uncompressed photos and complete metadata across all version states without triggering draft edits; the photo preview box enforces `flex: 0 0 auto`, `max-height: 240px`, and `overflow: hidden`, strictly preventing image overflow onto text details. Switching calibration methods or cycles updates DOM in-place without page or drawer scroll jumps, retaining unapplied inputs and focus. Initial API failure renders the backend error and a retry action without creating or persisting empty equipment state. Page layout maintains a strict sequence: 1) Version header, 2) Separate collapsible blocking-error, missing-field and advisory cards (automatically opened on saved-snapshot validation failure, with snapshot/request IDs and direct "前往修正" navigation; hidden when clear, separate from collapsed operation history), 3) Source pending issues (37 items), 4) Search toolbar, 5) Hierarchy tiles, and 6) Equipment list. "前往修正" locates the equipment by stable UUID, guards unapplied form modifications (`isFormDirty()`), preserves active searches when matching (exiting only if unmatched), scrolls smoothly to the problem field with a pulsing red highlight animation (`routine-field-highlight`), and provides inline field error indicators (`routine-field-error` / `.has-error`). Applying modifications re-validates current-working issues, but saved-snapshot blockers remain until a successful manual Save or a changed saved identity/generation. Equipment creation is streamlined into an Add Equipment Drawer (`#routine-add-modal`) with auto-filled read-only hierarchy, dynamic piece marks (`computeNextPieceMark`), single name, fixed quantity 1, unit selection, calibration method/cycle/expiry validation, optional draft dates, photo preview, specification group dropdown selection inside the drawer, auto-selection of single specification groups, and state-preserving input handling across re-renders. In legacy mode, submission persists draft equipment and photos before validation. In V3, form Apply synchronizes working edits, manual Save captures synchronized content, and Submit validates only the last successful save; it never automatically saves later input. Stable IDs keep descendants attached when names change. Vietnam-timezone expiration (`Asia/Ho_Chi_Minh`) remains valid through the expiry day. Search spans the selected version without rebuilding the focused input; the equipment editor drawer modal uses a fixed header, scrollable body, and sticky bottom actions bar responsive across desktop and iPhone-width viewports. Full-version export, blank workbook download, and re-import features have been removed from this module in favor of direct in-system editing. Legacy Save/Submit uses `/api/routine-equipment`; adopted workflows use `/api/routine-equipment/workflow`, upload confirmed photos before Apply, and keep Save and Submit distinct. Supervisor review shows classification, equipment, photo, calibration and confirmation changes. The 119-row source retains 37 original source issues across Local versions; each issue can receive a versioned resolution and backend-stamped actor/time, and unresolved issues block equipment availability even if the equipment is marked confirmed. No scrapped-equipment workflow is included. A separate Local equipment-replacement preview now shows source/target photos and per-module effective/draft references; selected links are applied to FQC, IQC, IPQC-C and line/group-scoped IPQC-AB editable drafts with protected pre-write backups and D1 revision checks. AB selections include scope plus stable item ID, preventing same-ID items in different groups from mixing. Pending and pending-test rows are disabled with a reason; direct requests do not create deferred writes. Historical waiting records remain readable but are never auto-applied. Each draft is all-or-nothing; independent AB scopes report separately. All four adopted quality modules use guarded V3 working patches without automatic Save/Submit; unadopted scopes retain their legacy flow. Mixed AB scopes report success/pending/permission failures independently with scope/item identity, and successful partial work is explicitly marked unsaved. One normal confirmation replaces the extra override checkbox and explicitly warns about selected manual draft equipment choices; refreshed preview changes require confirmation again. Photos, standards, source provenance and other manual settings remain unchanged. Equipment-card deep links open read-only information without initiating replacement reconciliation. Effective references change only after each quality module approves its own draft. Routine Equipment does not own a separate equipment-to-standard relation table: FQC item snapshots store the stable equipment UUID, and one shared reverse-reference query deduplicates by scope plus version plus item ID, groups active, draft/pending, and superseded history, and excludes history from the current total. The equipment list view/edit dialogs and FQC tool detail use that same query; a successful FQC save invalidates the cache and refreshes already-open details without rewriting approved standards or historical reports.

FQC uses the verified workbook baseline (164 error codes and 508 unique check items) and the effective product/category master. Error codes and check items are independently editable. Check instructions support multiple ordered photos, per-photo notes, a primary thumbnail and a full-image viewer. Standard enablement is independent of the single inspection rule; disabled standards retain their content and associations but do not count toward coverage. Rules support none, batch (AQL, fixed pieces, batch quantity or custom) and time (weekly through yearly or custom); ambiguous legacy cycles remain pending confirmation. Equipment selection uses only the active approved Routine Equipment version, with stable UUID relations and reverse-reference cache invalidation after save; legacy tool text remains unchanged until mapped. Product associations are validated against the effective AB master without deleting links when that master is unavailable. Draft problems appear only when present, default collapsed with direct fix navigation; operation history is a separate collapsed section. The version header shows the last editor, submitter, reviewer and timestamps, with submission confirmation and withdrawal. Quality Database approval retains reviewed versions and accepts an optional approval opinion while return requires none. Explicit saves await shared-state revision checks. The `canonicalQuality.fqc` package is shareable, while private drafts and history remain in Local `qualityMasterControl` across Canonical sync. The FQC browser toolbar has no Excel import/export or approval-platform shortcut.

FQC matrix checkboxes toggle product associations directly in an editable draft, persist through shared-state revision checks, and keep the item editor synchronized without opening it. Matrix/page scroll positions are preserved, with repeat actions disabled while saving.

The IQC check-item editor keeps visual/equipment mode, enabled status, ordered item photos and editable batch/time rules separate. `methodVi` is the primary Vietnamese inspection method; distinct legacy `inspectionSpecVi`, Excel `toolVi` and source-only rules remain preserved without inferred equipment links. Error-code selection is separate from always-expanded check-item details; thumbnails open the full album. The equipment picker shows the active approved hierarchy, photo, full code and availability, then saves a stable ID. The draft header identifies the last editor, submitter and reviewer; operation history and pending items are collapsed with fix navigation. Language switching preserves the quality tab. Quality approval accepts an optional opinion, while return requires none. Dedicated saves keep backend revision checks and never overwrite concurrent changes silently.

2026-10-07 整份文稿取代 review5 逐群組批次：IPQC-AB 使用 moduleDraft 單一固定快照／案件，涵蓋全部 A/B 群組，以同次 CAS 整份鎖定、核准、發回或撤回。FQC／IQC／C／檢具及模具各自 whole-library，Submit 僅使用最後成功手動 Save；不代替使用者儲存。一般員工依模組存取權可編輯／儲存／送審／撤回，審核仍另查權限，自審明確確認並留下理由。根因、測試與日常限制見 [整份文稿驗收](../../docs/ipqc-reference/20261007-whole-module-progress.md)。

IPQC-AB 整份草稿的最近成功存取人與時間記於 `moduleDraft.lastSaveAction`，與該次操作收據同一個 CAS 提交。內容無變更仍會留下本次操作者，既有快照的作者、時間與 ID 保留。重播收據不更新操作時間。舊紀錄沒有相符操作戳記時顯示尚無紀錄。按批次的自訂規則可先存草稿；送審需同時有名稱及取樣內容。全模組報錯欄指出缺少的欄位與規則序號；處理舊資料時保留原文、方式與規則 ID，只填寫業務已確認的名稱。

## Source routes

2026-10-07 例行檢查操作回饋：主頁分開計畫／報告清單與申請分類，方框旁標草稿／待審。版本確認平台新增「例行檢查」第四分頁與 FQC／IQC／模具設備／檢具與測試設備四入口；目前僅 FQC 實作，計畫、執行／複測、免做、處置分組，固定案件在平台直接審核，品質資料庫不再重複計數。捨棄／復原、版本系譜、必要缺漏導引與理由政策詳見 [ROUTINE_FQC 模型](../models/ROUTINE_FQC.md)；[22 項回饋驗收](../../docs/routine-fqc/20261007-operations.md)。此理由例外只適用 routine-fqc scope，不修改品質標準及其他模組。

2026-10-06: IPQC-AB/C cards and read/edit dialogs display read-only process references immediately below frequency. C uses a single vertical order through photos, equipment, frequency, references, then notes; its former rule heading is renamed frequency without changing rule semantics. `/api/process-ipqc` reads persisted process snapshots by source/scope/item ID. Assignment never rewrites quality standards. Loading, no authorized references and read failure are distinct. See [requirements](../../docs/specs/current/PROCESS_WORKFLOW.md) and [acceptance](../../docs/ipqc-reference/20261006-acceptance.md). Real Local AB had no active approved source at capture. With explicit later authorization, normal Save/Submit/Approve and real AB/C assignment/reverse references passed on the 3020 isolated copy; daily records remain unchanged. See [review3](../../docs/ipqc-reference/20261006-review3.md).

`public/process/fqc-master.js`, `iqc-master.js`, `ipqc-ab.js`, `ipqc-c.js`, `routine-equipment.js` and dedicated `app/api/*/workflow` routes coexist with legacy APIs. V3 scope activation is explicit; merely reading is not adoption. `lib/quality-equipment-replacement.ts` coordinates replacements across four standard modules. FQC editing follows module access, not ADMIN-only. Explicit missing/no-change issues are advisory under reviewer-completeness-v2; malformed data and invalid references remain blocking. AB working saves retain unchanged invalid product links for explicit repair, while newly invalid links and submission/approval remain blocked. Its editor shows invalid choices and preserves failed input/errors. C review offers withdrawal with approval-view plus withdrawal permission independently of approve/reject, using a reason and fixed case ID.

## Policy conflicts

2026-10-06 review4: AB/C review and withdrawal use `VersionDraftUI.confirmReview`, an in-page reason dialog with explicit ADMIN self-review acknowledgement. Existing shared-draft server rules allow ADMIN self-review in all environments and record `result.selfReview`; ordinary accounts without approval permission remain forbidden; existing authorized reviewers may explicitly confirm self-review under the newer whole-module policy. Fixed case IDs, identity checks, permission/CAS/pending protections remain. AB review displays errors and both modules group cases in collapsed cards; cancellation avoids redraw and preserves scroll. Process choices collapse detailed content and explain occupied/missing-source/missing-product states with correction entry points. The 3020 fixture now uses its own signed session cookie and an explicit account picker instead of overriding every API request as staff `a`. No data-model changes. Evidence: [review4](../../docs/ipqc-reference/20261006-review4.md).

FQC per-action reason removal, later V3 overall Submit reason and return/withdraw rules are not silently unified. See DOCUMENTATION_INDEX. Equipment V5 pending and selectable-count observations are historical, not current DB guarantees.

2026-10-08 例行FQC新增原案件的已建立複測／收回草稿入口、就近阻擋原因與統計範圍色彩標記；沿用既有文件取消、權限與CAS，標記只影響檢視。[實作及驗收](../../docs/routine-fqc/20261008-actions.md)。

2026-10-12 FQC14項回饋：單列單樣品、同項不重複、複測固定原樣品、移除再測快捷；草稿照片可移除，結果列展開保留，RPT/RTS/COR識別與舊號相容。[模型](../models/ROUTINE_FQC.md)／[本輪驗證](../../docs/routine-fqc/20261012-sample-feedback.md)。
# Shared Sites photo upload implementation

IQC, IPQC-AB/C, routine-equipment and routine-FQC share the same bounded lossless
PNG upload helper as tooling. Existing permissions and module limits remain;
see [policy and verification boundary](../../docs/sites/PHOTO_UPLOAD.md).

### FQC parent-error lookup（2026-10-28 隔離候選）
- `fqc-workflow.structure` 完成原 identity/collection 檢查後，單次呼叫建立 parent 索引；保留首筆匹配、錯誤順序、equipment snapshot、DTO、收據與原存檔路徑。
- 30 組 paired synthetic 回歸比對兩個 stack 層各自的歷史 blob。資料量大且重複查找時減少比較工作；低基數早命中可增加索引工作，不能聲稱所有情境更快。
- 不減 R2/SQL/fresh permission/CAS 次數，不改窄寫入依賴閉包，尚非實站 I/O 延遲或原生 UI 驗收。

2026-10-30 AB/C 草稿切頁補驗：FQC navigation.requiresSave 使用 `control.libraries.fqc.workflow`，與 FQC 現行儲存 API 同一草稿來源；不讀外層不存在的 workflow。參見 `tests/ab-c-cross-module-browser.mjs` 與 AB/C acceptance 報告。

## 2026-11-12 — IPQC C Cloud candidate

C retains whole-group mine/theirs/cancel comparison, nonconflicts, necessary original IDs/relations/matrix, group-scoped duplicate photos, gauge/delete protections, readonly approved history and platform-review separation; no new restore.

Frank's latest statement confirms retaining unsaved changes and pending photos across explicit product switches inside C, while actual module departure to FQC/other pages silently discards unsent RAM without Save. It supersedes the previous discard answer and10:14 conclusion. The product selector retains the same C draft and operation owner; stored versions and exact sent UNKNOWN receipts/dedup remain. Other selectors (stage/coverage/correction locators) are not newly confirmed or expanded by this example. Search and modal restrictions are unchanged. No schema/data change, merge or deployment is implied. [Effective decision and full requirement evidence](../../docs/acceptance/ipqc-c-cloud-integration-20261112/product-switch-decision.zh-TW.md).

### 2026-11-12 C product-local unapplied forms
IPQC C product filtering now retains an unapplied editor in RAM under its original product and stage, including pending photo objects. Returning to that product restores it only in the same version/generation and current actor/edit context. Product browsing never applies, uploads or saves it. Leaving the module (or the existing scope-discard action) clears retained forms and unapplied object URLs; no durable recovery is added. This is local implementation, not hosted or physical-device acceptance.

## 2026-11-15 — 檢具／模具 R2 讀取排程候選

兩個 inventory workflow 以 exact route/key/scope 選用既有上限五個 aggregate GET 預讀；body 解碼及 hash／原錯誤順序不變，完整依賴與 CAS 不變。移除／新增 patches、還原、import、混合 Begin envelope 保留原排程；檢具畫面 GET 與 Tooling IQC 唯讀來源亦採 bounded 預讀。權限 phase、反查、回饋與刪除由獨立品質工作負責，沒有帶入其未合併內容。[隔離量測、回歸與分工界線](../../docs/acceptance/tooling-equipment-speed-20261115/README.md)。不是 Diem／測試站效能驗收。
C Begin 補充：合格原收據後的 full readback 顯示已確認／讀回中，不等同 marker 清除；保留 GET-only 原收據恢復與全部 barrier，兩語系真 handler fixture 見 `quality-c-begin-feedback.test.mjs`。

AB整份Submit：MODULE_CHANGED_RECONFIRM只在精確原POST拒絕證明下結束marker並要求重新讀取／人工再確認；receipt404不是未寫入證明。舊未知保留鎖與GET-only入口，不盲重送。設備照片完成表單仍為本地未存，Save回執／必要讀回完成才顯示持久化。
