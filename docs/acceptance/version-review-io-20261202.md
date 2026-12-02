# Version confirmation I/O

Compared the review base `b1ed7ad463962408c631083897f8ec51b73b3b06` with this change on the same Linux computer. Compiled app measurements used Chromium, a signed synthetic account and newly created nonpersistent Miniflare D1/R2 bindings. No hosted data was used.

| Isolated operation | Base | Change |
| --- | ---: | ---: |
| Dashboard sidebar → version confirmation → first BOM comparison, browser API requests | 10 | 8 |
| Same entry, bootstrap JSON body bytes (80 synthetic BOM parts) | 153,921 | 119,612 |
| Same entry, quality and routine count requests combined | 4 | 2 |
| Selected BOM case body reads after opening twice | 1 | 1 |
| Process review tab, confirmed withdrawal through visible completion, browser API requests | 4 | 2 |
| Same withdrawal, mutation POSTs | 1 | 1 |
| Legacy AB/C master withdrawal or return, R2 GETs (per decision) | 10 | 6 |
| AB withdrawal, bytes read through the instrumented R2 binding | 12,135 | 10,000 |
| C withdrawal, bytes read through the instrumented R2 binding | 12,128 | 9,993 |
| Legacy process list, full-array filter calls for 400 versions on 10 routes | 804 | 2 |

The sidebar still performs authorized destination bootstrap, permitted master reads, BOM review metadata and one fixed-body read on comparison. Drawing the updated master or process panel leaves other tabs' counters in place. The BOM business workspace keeps its own bootstrap data. The build hashes each script bundle's content.

The R2 counts use real master route logic backed by instrumented in-memory SQLite and object storage with an unrelated quality aggregate. Both decisions retained one immutable object write and one successful D1 CAS. The canonical record path retains the selected master case and its history. Inline storage retains its existing writer. Page-v1 and other modules retain their existing mutation handlers. The legacy-list comparison produced identical 86,187-byte HTML in the isolated renderer.

## Regression coverage

- `tests/version-review-entry.browser.mjs` opens the actual sidebar item, selects a pending BOM case, checks the diff and reopens it. `tests/version-review-process.browser.mjs` confirms withdrawal through the process review dialog and independently checks its persisted case, saved content and original receipt.
- `tests/ab-c-nonowner-review-browser.mjs` exercises AB and C with signed identities through Save, Submit, Return, Withdraw, resubmission of the same save and approval by another account. The original and candidate each issued one POST per decision.
- `tests/master-review-close-io.test.mjs` checks saved content, historical cases, unaffected manifest entries, receipt replay and an overlapping two-reviewer CAS. The losing decision returns 409 without a second commit.
- `tests/process-review-recovery-browser.mjs` covers approval, cancelled withdrawal, a lost reply, a 404 receipt lookup and eventual recovery without another POST in Chinese desktop and Vietnamese phone-sized viewports.
- `tests/version-review-list.test.mjs` checks numbering ties, approved/superseded badges, route separation and the selected comparison. Existing master authorization and review tests cover restricted view, revocation and stale state.

Browser request counts include calls started through the stated UI completion; background activity after completion is outside the interval. Bytes are uncompressed JSON or bytes returned by the isolated object binding. Local wall times vary with scheduling. Production latency, deployed caching, physical devices and live D1/R2 were not measured.

Two supplemental legacy checks also fail on the unmodified base. The extracted BOM reader in `scripts/test-ui-review-refresh.mjs` lacks its `workspaceOwner` dependency. One assertion in `tests/shared-draft-receipt-recovery.test.mjs` expects an older FQC asset tag. The compiled cases above run the current reader and bundled assets.
