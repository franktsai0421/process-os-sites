# IPQC-C Data Backend

Base `94a6b0d5d8281568b0990d540c5a91f2ca262ee8` on `review/v68-reset-base-20261123`. Product implementation `f887037088004fb269901049b78e053b74cb3276`. Final product `791222125f1715fab3a3e83e11f7cf0ceb5e9aa8` removes two redundant awaits on Boolean authorization checks. All data, logins, photos and storage used for testing were synthetic and private to each local run.

## What changed

- The C entry page requests the existing version-1 workflow wire format. Repeated whole-library snapshots travel once. The browser reconstructs independent copies, including legacy mirrored version fields. Unadopted libraries and older clients still receive their previous response shape.
- Changed Save reads a complete C working copy before comparing. Later comparisons in that Save send its global revision. An unchanged reply is usable only with fresh permissions and the matching complete snapshot from the same attempt. A changed revision returns the full working copy. The POST, receipt and terminal readback remain independent.
- A first-match row index and changed-child set avoid repeated scans during the three-way comparison. The result retains row order, duplicate handling, grouped conflict choices and original guards.
- Page-v1 now obtains products from the approved C.catalog source and stage definitions from the approved C partition of LINES. The base returned retired product/stage values and accepted creation against those values. Both inline and records-v1 fixtures reproduced the defect. Fresh writes check the approved source when needed. An original, authorized matching receipt or withdrawal can still succeed when new submission cannot validate the master source.
- Approved-history delivery creates a new C permission phase after reading the selected result, retaining final revision and session checks. One request-local decision serves each permission check.

## Chromium measurements

Same synthetic shape, initial state, device, viewport and role per paired run. One warmup plus five measured rounds at each revision with alternating order. Times include readiness or completion assertions. Max is the largest of five observations. API bytes are median response-body bytes. Request counts include the action's full observation window. Both columns had zero unexpected HTTP errors and zero failed assertions.

The first three rows used compiled Chromium/Miniflare at `/process/?system=quality&view=data&dataTab=quality-ipqc-c`, including C standard and process references. The compiled paired run preceded the final malformed-response guard. The following rows used the real C component, Chromium, actual handlers and isolated SQLite/in-memory R2. They used 869 errors and 866 standards. The component measurements include the final guard. Browser tests ran on a shared Cloud VM. Compiled response bytes reflect compression. Component response bytes are uncompressed. Neither measures hosted TEST latency.

| Action | Median ms, base → candidate | Max ms, base → candidate | Requests, total / API | API response B, base → candidate | API request B, both |
|---|---:|---:|---:|---:|---:|
| first direct C route | 1,252 → 1,051 | 1,595 → 1,156 | 21 / 4 | 96,150 → 21,529 | 0 |
| reload direct C route | 706 → 641 | 969 → 1,356 | 21 / 4 | 96,150 → 21,529 | 0 |
| open linked standard | 860 → 794 | 944 → 1,377 | 2 / 2 | 180 → 180 | 0 |
| first C module entry | 949 → 777 | 1,170 → 1,128 | 11 / 2 | 2,342,682 → 470,048 | 0 |
| return to C module | 365 → 285 | 830 → 324 | 2 / 2 | 2,342,682 → 470,048 | 0 |
| list/search | 63 → 55 | 78 → 60 | 0 / 0 | 0 → 0 | 0 |
| open standard | 702 → 572 | 916 → 603 | 0 / 0 | 0 → 0 | 0 |
| changed Save | 733 → 635 | 1,077 → 749 | 4 / 4 | 2,388,258 → 1,919,516 | 407 |
| reopen saved draft | 503 → 525 | 594 → 688 | 11 / 2 | 2,407,783 → 960,056 | 0 |
| submit | 781 → 661 | 1,257 → 1,609 | 4 / 4 | 1,942,187 → 1,942,187 | 304 |
| review arrival | 298 → 282 | 352 → 457 | 11 / 2 | 2,408,731 → 961,004 | 0 |
| withdraw | 583 → 632 | 1,157 → 799 | 2 / 2 | 1,451,025 → 1,451,025 | 312 |
| resubmit | 656 → 615 | 889 → 999 | 3 / 3 | 1,452,247 → 1,452,247 | 304 |
| eligible approval | 384 → 358 | 436 → 704 | 3 / 3 | 1,474,133 → 1,474,133 | 311 |

Reopening the saved draft and source withdrawal took longer in the component test. Some candidate maxima also increased. No measured group exceeded five seconds. The measurements support smaller entry and reconfirmation responses. They do not establish uniform write or tail latency gains.

## Handler and integrity evidence

Independent handler measurements used 12 C products × 3 stages × 24 error/standard pairs, 864 errors and 864 standards, a real synthetic photo upload, records-v1, signed C-only editors and an eligible platform reviewer. Full-response groups used one warmup and five interleaved measured runs on each revision. A separate sequential cohort showed variation in write timings. Each group consumed and checked the whole response. HTTP headers and compression are excluded.

| Action | Median ms, base → candidate | Max ms, base → candidate | Requests | Response B, base → candidate | R2 GET / PUT, both |
|---|---:|---:|---:|---:|---:|
| full library GET | 93 → 36 | 183 → 92 | 1 | 2,298,297 → 461,791 | 9 / 0 |
| permission GET | 22 → 7 | 32 → 13 | 1 | 215 → 215 | 1 / 0 |
| compare: working GET + fresh state reconfirm | 51 → 25 | 65 → 40 | 2 | 919,824 → 460,114 | 22 / 0 |
| changed save POST + durable full reopen | 382 → 328 | 535 → 642 | 2 | 3,305,036 → 1,884,447 | 22 / 2 |
| submit POST + owner pending readback | 460 → 401 | 539 → 692 | 2 | 1,423,946 → 1,423,946 | 25 / 1 |
| reviewer pending library + case detail | 68 → 120 | 157 → 140 | 2 | 3,304,374 → 1,883,785 | 22 / 0 |
| withdraw POST + full reopen | 294 → 365 | 443 → 664 | 2 | 3,306,036 → 1,885,447 | 23 / 1 |
| resubmit POST + pending readback | 473 → 331 | 638 → 630 | 2 | 1,424,454 → 1,424,454 | 25 / 1 |
| approve POST + full active readback | 376 → 283 | 421 → 482 | 2 | 1,929,669 → 968,189 | 22 / 1 |
| approved history list + immutable detail | 163 → 67 | 308 → 88 | 2 | 482,807 → 482,807 | 25 / 0 |

No unexpected statuses. The unchanged underlying R2 counts are consistent with full reads and integrity checks. Fifteen alternating isolated CPU measurements for one changed standard reduced the median three-way comparison from 32.02 to 9.28 ms. A further 1,024 differential comparisons produced identical patches, guards, choices and input preservation.

## Verification

- **PASS**. Compiled independent C writer/reviewer on actual Data Backend and quality approval routes. Changed Save and reopen verified the same saved ID, changed value and actor. Separate cases covered source withdrawal and review-platform withdrawal, fixed-snapshot resubmission and independent final approval. Final active content, two withdrawn cases, one approved case and cleared pending were verified. The signed C-only writer received 403 on the AB API. The exact final product commit passed all 12 compiled actions with zero unexpected HTTP or browser errors. In this single final smoke, entry was 1,216 ms, Save 786 ms, reopen 694 ms, review-platform withdrawal 406 ms and approval 325 ms.
- **PASS**. Normal reads, restricted roles, granted/revoked sessions, two-account stale/independent edits, duplicate-submit protection, missing photos, byte-identical photo readback, catalog proofs, scoped history and original-actor receipts. An identical Save by another account retains the original saved snapshot ID and author. The second actor owns their operation receipt. Existing approval/process photo and reverse-reference permissions remain in effect. Physical cross-device handoff and an unrevoked session switched between browser tabs were not measured.
- **PASS**. 49 focused Node tests, 244 calls in the rights fixture, 33 comparison assertions, atomic Save/rollback, source and server Save-projection suites, plus TypeScript, changed-product lint and guarded build. The three edited legacy fixtures now exercise valid synthetic manual codes or explicit server allocation, retaining their original assertions.
- **FAIL on base and candidate**. Of ten older byte-exact C integration/read-I/O provenance checks, eight fail on both revisions. The historical final source assertions in the bounded-read and permissions scripts also fail on both after their C1–C7/P0–P7 behavioral checks pass. Those archived pins cover wider baseline drift including shared code. This PR leaves those pins intact.
- **PASS for the proposed diff**. Repository safety scanner found no sensitive material in the published changes. The repository-wide scanner reports two pre-existing matches in unrelated security-negative test fixtures on the base.
- **NOT_RUN**. Hosted TEST and production timings, authenticated hosted writes, physical device/office network measurements. Integration should repeat the compiled smoke on the shared candidate and check returning-entry, saved-draft reopen and withdrawal tails on an isolated TEST fixture.

No schema, data migration, boot, shared storage or shared workflow implementation changes. A read-only PR workflow runs scoped tests; the existing review workflow also checks its common build gate.
