# Restoring Data Backend → Lines and Stage Management

## Source history

The October 30 acceptance records the original AB/C line editor, add-stage control, in-use deletion refusal and distinct A/B/C stage lists. The November page editor gives LINES its own save, fixed review case, approval and receipt. AB and C are filters within this page. Products/categories and PROCESS keep independent writers.

| Source | Behavior at the line-admin entry |
| --- | --- |
| #52, `bb4e7e85e3b9a503e3c0793af98fe479548c1a7b` | The original AB/C editor was exercised with the October acceptance. |
| #108, `fc2e83d4a2d4974fab6274e3f0b79558dad8af64` | An adopted root opens the independent editor. Users with only line access already received approved-only content on unadopted roots. |
| First parent of #115, `c178ae227bcddf528a493dbf8b586cf310564c5b` | On an unadopted root, users with AB/C visibility could still enter the old combined editor. |
| #115, `379ae8deab89c0e90441cac50d6bb4f9f9cb22a0` | All unadopted roots show approved-only content. The feature-branch transition is `a85caf5a8f14770b02481f52f96e0ec1364458d3` → `2ffd22772fa00729048cd5d996972b170d02902a`. This source change shipped without a real-data cutover. |
| Candidate against `94a6b0d5d8281568b0990d540c5a91f2ca262ee8` | Reuses the independent editor, fixes approved dependency delivery and topology review, retains fixed-line controls and preserves access to retired approvals. Includes offline preparation for eligible legacy roots. |

The first parent of #115 was rebuilt and replayed on synthetic legacy data. Through the original line-admin controls, an authorized user added distinct A, B and C stages, saved and reloaded all three. The historical broad test also opened the original editor but stopped at its expectation that applying a modal edit immediately updates shared working state. The targeted replay used the explicit Save control.

[October UI acceptance](LINES_STAGES_FINAL_20261030.md) · [November independent workflow acceptance](lines-flow-integration-20261113/README.md)

## Identify which repair applies

With a signed-in user with line view, capture both requests on one revision. Check the layout in the destination's projected `values.masterDataControl` at `/api/process-bootstrap?view=data&dataTab=line-admin`. Request `/api/master/pages?scope=LINES&caseMetadata=1` directly with the same session. Compare against a verified complete record read including the referenced R2 bodies. A private master export or HTTP responses can contain business data. Keep these within the approved environment.

* A proven adopted root and a successful owner GET require the adopted branch. If the entry projection drops the marker, repair the projection and repeat. The fixtures retain the marker for both inline and records storage. A real independent PROCESS workflow exposed a separate 503 in the effective projection on the base source.
* A verified legacy root and owner 409 `MASTER_PAGE_CUTOVER_REQUIRED` require eligibility review before adoption. The screenshot establishes the client branch only. A 403 calls for checking the existing account's grants. A conflicting owner, missing immutable body, 503, mixed revisions or unidentified layout stops the cutover.
* A genuine adopted root must never be passed to legacy preparation. Test its current grants, queues, references and histories directly in a restored copy. For C, as for AB, the candidate derives routes from independent approved catalog and LINES owners.

## Offline legacy preparation

Use a full **private disposable restore** of the original D1 row and all R2 records. Verify the exact source release, complete manifest/object hashes, archive closure, old client/writer inventory, original receipt outcomes, referenced media and all review/case/version deep links. Capture independent approved AB, C and PROCESS version IDs and the SHA-256 of the full hydrated master root serialized by `stableDraftJSON`. The expected vector and revision come from the independently verified source. An empty operation list means every previously submitted operation has a known result.

The input is JSON with `source: {revision, root}`, `pins: {revision, rootDigest, versions: {AB, C, PROCESS}}` and `outstandingOperations: []`. The output includes the source pins, candidate digest and a complete private master root. Use protected local files.

```sh
umask 077
node scripts/prepare-master-page-candidate.cjs < private-input.json > private-candidate.json
```

The tool only prepares a copy. It preserves original version/case/save/receipt identities and original workflow bodies. It adds three deterministic page baselines derived from the approved source versions, uses the existing stable-ID normalizer for rows without IDs, and pins the original AB/C archives. PROCESS retains its owner and original draft. Review the before/after projections and extensions, row IDs, routes, historical link targets, original actor receipts and effective data. An unresolved AB/C working or saved draft, pending case including an older linked PROCESS case, ambiguous approval, unknown receipt or unhydrated body blocks preparation. The original owner can finish an open draft or withdraw/return a linked case and reconcile its saved work. Do not discard saved work to make the check pass.

## Isolated acceptance and manual trial

Use Node 24 and the repository's pinned packages. From the candidate checkout:

```sh
npm ci --no-audit --no-fund
export PROCESS_PROGRAM_COMMIT="$(git rev-parse HEAD)"
npm run build
npx --no-install playwright install chromium
node --test tests/lines-cutover.test.cjs
node --test --test-concurrency=1 tests/lines-cutover-entry.acceptance.mjs
node scripts/preview-lines-cloud.mjs --page-v1
```

Open the printed loopback origin on the same computer at `/login?system=process&view=data&dataTab=line-admin`. Use the generated private credential file. Sign in as `staff`, then as `reviewer` in a separate browser profile. `reader` exercises view-only access. Omitting `--page-v1` starts a separate legacy fixture. Stopping the process removes the preview password file.

On desktop Chinese and 390px Vietnamese, edit A and B under AB and C under C. Add a stage, save, reload, submit, withdraw, resubmit, compare the fixed case and approve with the reviewer. Existing in-use stages remain protected. Before approval, downstream stage options stay on the original catalog. After approval each product line offers only its corresponding stages. Reopen a historical version by its original ID. The browser suite exercises both review entry points, central withdrawal/resubmission, and actual product line selection. The route tests cover inline/records, integrity refusals, old receipts and separate PROCESS drafts.

## Retained stage-reference links

Replay the links issued by the old deletion dialog for products and groups on A, B and C. Include explicit row IDs and the original code or group-name selectors on rows that lacked IDs. The active link follows the currently approved row only when its stable identity and stage still match. The retired working link reads its own retained working copy only when its body, active pointer and base agree with the original approval. An older adopted root without a cutover pin can still serve its proven working slot and current stable IDs. It refuses an unproven legacy alias. Both the requested scope and the source scope must still grant view. Ambiguous targets, conflicting lineage and changed revisions fail closed. Deletion checks continue to use current references.

`tests/lines-cutover-stage-reference.test.cjs` exercises the signed URLs in inline and immutable-record storage. Separately, the synthetic revision-2369 rehearsal uses three clean original working copies, A/B/C stage counts of 6/5/11, and 47 archived saves. Use independently verified private source pins for an actual-data rehearsal.

## Staged verification, cutover and rollback

1. First reproduce both the real owner read and the destination read on the same verified release and revision. Select the matching branch above. Keep the original immutable graph reachable and validate restoration in isolation.
2. For an eligible legacy source, apply the *candidate model only in the restored copy* using the normal inline/records encoder. Verify the entire storage diff including the original manifests, object digests, unrelated keys, grants, old signed-in writers, versions, cases and operation IDs. Rehearse rollback before a business write, then repeat after a simulated save and approval to verify recovery preserves new work.
3. Any shared cutover requires separate approval for the exact site, build, source pins, candidate digest and storage operation. Fence writers and resolve outstanding client intents. Recheck the D1 revision and source manifest pointer, verify the new graph is durable, then use a revision-checked compare-and-swap on the unchanged source row. Keep other keys and the original storage family. A stale revision or pointer cancels the operation. This PR contains no shared apply command.
4. With writes fenced, confirm the two entry reads, approved A/B/C lists, permissions, historical links and receipts. If verification fails before writes, compare-and-swap back to the retained original pointer/model only if the candidate revision and pointer still match. Restore the matching application revision as needed.
5. If any new save, receipt, case or approval exists, preserve the new graph, fence further writers and reconcile forward in a restored copy. A blind pointer rollback would hide those new records. Resume writes only after all affected owners, histories and read paths are reconciled.
