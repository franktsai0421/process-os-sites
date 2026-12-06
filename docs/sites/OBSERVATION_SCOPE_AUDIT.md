# Owner observation export and restore acceptance

V155's owner-facing `OBS_MODULE_SCOPE` does not identify a module or a storage layout. The V155 reader rejected each of the following names independently with disposable records. These are repository contracts, not observations of a hosted database.

| Accepted state | Contract evidence |
| --- | --- |
| `bomMasterControl` | The [BOM workflow adapter](../../lib/bom-workflow.ts) owns this state. |
| `processAuthoringControl` | The [authoring workflow](../../app/api/process-authoring/workflow/route.ts) reads this state, including snapshots. |
| `routineFqcEnabled` | The [routine FQC route](../../app/api/routine-fqc/route.ts) writes the scalar enable flag. |
| `processEditor:<category>:<line>` | The [editor](../../public/process/app.js) builds the two-part key. The [conversion reader](../../lib/process-authoring-conversion.ts) separates category and line. Observation admits one or two ASCII identifier segments of 1–64 characters. |

The three fixed names also appear in the [permission registry](../../lib/site-security.mjs) and [chunked snapshot codec](../../lib/snapshot-chunked.mjs). The observation validator applies the same names to inline values, retained wrappers and records-v1 groups. Known module names do not grant access to new storage prefixes. Unknown root names still return a fixed refusal. A rejected records-v1 group, malformed state or excessive wrapper depth can be distinguished without exposing the key or payload.

## Reproducible combined check

Run `OBSERVATION_CIPHER_SCALE=1 node --test tests/site-backup-encrypted-observation.test.mjs` against the repository's native synthetic harness and local Chromium. The standing-owner case uses reversed short R2 pages, a wide first D1 row, records-v1 current values and legacy sources, three retained history layouts, a shared immutable child, canvas media, an indexed GIF larger than 6 MiB, independent images and a 32 MiB photo. The same capture has at least 1,277 source objects, 513 index entries and a V2 file of at least 141 MB. The fixture sets the expected membership, hashes and metadata before capture.

| Stage | Verified behavior and remaining bound |
| --- | --- |
| Inventory | Opaque cursors and partial-page digests bind count, version, ETag and metadata. The companion directory tests reject duplicate, drifting or unusable pages. A stable provider omission of an independent object is unobservable. |
| Rows, documents and history | The sliced row is authenticated at every resume. Missing dependencies and unknown modules refuse. Unknown record-group names have fixed error codes. Read limits still include 64 graph operations, 8 MiB aggregate input and 6 MiB per unsliced object. Oversized indivisible subtrees or more than 64 versions of one canonical-asset prefix can still refuse. |
| Media | Registered company JPEG, PNG, GIF and WebP objects use the existing content-hash and MIME signature check before bounded ranges. The index still binds path, permissions, size, MIME and SHA. The restore independently verifies the resulting bodies. Structured company JSON and executable startup assets continue through their existing validators. |
| Continuations and transport | The session, project, owner and recipient remain bound. An overlong or unauthenticated continuation is rejected. Persisted progress must fit 6,300 characters. Range bodies are at most 512 KiB, a projected page at most 8 MiB, and a JWE line at most 12 MiB. The receiver's ciphertext size ceiling is 1,500 MiB. A browser disk quota or expired login may stop a real transfer. |
| Receipt and restore | Interruption, changed identity, wrong chain, truncation and corrupt ciphertext are exercised. The receiver checks counts, ordinal chain, SHA and completion before creating a validated V2 file. The empty target previews and restores that same file. The combined case checks restored history, common child, media bytes and asset-index permissions. V2 still caps header at 12 MiB, each object at 32 MiB and total stream at 512 MiB including header/footer. The parser tests the exact total and one byte over using synthetic streamed blocks. |

The owner capture has no source business, database, cache or object writes. Synthetic fixture setup and the separate empty restore target require local writes. No common D1/R2 cut is certified. Hosted storage shape, data size, timing, the identity of the rejected key and availability of a real capture remain unverified. Deployment would require separate review and a fresh owner capture.
