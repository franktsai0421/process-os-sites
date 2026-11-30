# Approved fixture removal on the isolated TEST catalog

The existing catalog protects every source-backed or previously approved piece. An application admin with equipment view and delete rights can stage removal of one owner-verified synthetic fixture on the configured TEST only. Its current approved row must already be disabled. An ordinary catalog save, a QA label, a client flag, or an empty calibration page cannot enroll a fixture. Revoke the grant by clearing it; a pending removal can still be withdrawn.

## Owner decision and scope

The TEST owner must independently establish that the piece was created as a fixture, then select its stable ID, original save receipt and first approval. Existing records from regular entry do not automatically establish test intent. A piece without that independent evidence remains protected. This feature is default-off and requires separate authorization for any hosted setting. The limited binding is separate from any FQC/IQC or calibration Reset authority.

The optional server binding `PROCESS_EQUIPMENT_TEST_REMOVAL` holds one JSON object. Its purpose is `remove-verified-test-fixture-v1`. The following values are verified on the server.

| Fields | Verification |
| --- | --- |
| `projectId`, `origin`, `dbTarget`, `transferId`, `ownerId`, `bootstrapAttemptId` | Fixed shared TEST project and URL, completed integrity-verified import and matching owner-bootstrap identity in its bound D1. |
| `programCommit`, `expiresAt` | Exact deployed commit and future ISO expiry. The final guarded database update rechecks DB identity, expiry and shared-state revision. |
| `pieceId`, `creationCaseId`, `creationSaveOperationId`, `creationRowSha256` | UUID of the one fixture, approved case in which it first appeared, receipt for the first saved snapshot containing the piece, in the same draft generation as that case's submission and SHA-256 of the created row. |
| `ledgerSha256` | SHA-256 of the owner-reviewed complete current calibration ledger. Digests use UTF-8 from the existing stableDraftJSON canonicalizer. Current usage and retained Reset checkpoints are checked independently. |

The first save and the submitted save may differ. The first save must be a changed save by its recorded actor.

Versioned records in the four quality modules include effective, working, saved, pending and historical records. Any mention of the exact piece ID in these records is conservative grounds to stop. An absent calibration ledger, full scan failure, unavailable history, missing/corrupt Reset manifests, or possible imported provenance block cleanup. An unrelated calibration change invalidates the pinned ledger. Missing source proof or a changed ledger needs a new owner review. All current, retired, and checkpointed calibration use is protected, including reset rounds. Only leaf-first removals of empty parents pass normal structure checks.

The approved case captures its before/after snapshots. The catalog retains the approved case ID, creation case ID and authorized program revision for the removed fixture. The corresponding save receipt stays in the workflow receipt store with its existing access restrictions. Prior versions, media, reservations and unrelated catalog entries keep their existing data. Restore filters a previously removed fixture from a historical draft and continues to expose the original approved version through history. Rights, calibration date locks, withdrawal, compare-and-swap and the existing explicit approval confirmation continue to apply.

## Isolated verification

Run the repository build with PROCESS_PROGRAM_COMMIT set to the tested Git head, then run `node --test tests/equipment-test-removal-browser.test.mjs`. The fixture creates an approved piece, resets a separate real synthetic calibration plan, and approves disabling the piece. Chromium uses the application’s data-backend equipment list, hierarchy, save, submit and quality-review approval controls. All requests for the native TEST origin are dispatched in memory to the isolated Worker. Desktop and mobile re-entry check the current catalog and preserved history.

The test also introduces standards and calibration use after submission, changes the D1 target proof, and exercises an absent checkpoint and a fixture that had calibration use before a Reset. It checks that rejected approvals leave the pending case intact. Generic draft reference fencing is covered by `node scripts/test-routine-equipment-delete-fence.cjs`.

At reviewed base f859a53, three isolated desktop/mobile clicks on a disabled, approved and never-calibrated piece took 267, 244 and 262 ms. The strict deletion preflight did an in-browser FQC lookup and four sequential GETs for IQC, IPQC-C, IPQC-AB and pending replacements. The four GETs accounted for 183, 175 and 188 ms, respectively. The source/effective check followed this preflight. These measurements describe the synthetic fixture only.
