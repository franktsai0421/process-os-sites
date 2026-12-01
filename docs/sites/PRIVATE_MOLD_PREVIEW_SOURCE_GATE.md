# Private mold preview: reviewed source synchronization

This is an opt-in release-tooling procedure for one existing owner-private Sites
preview. It does not publish, provision credentials, register a Site, change
sharing/bindings, or touch TEST, formal Sites, GitHub main or business data.
Do not use it to resolve platform access, checkout or tool refusals. The opaque
destination pins cover the exact native source URL and project; do not copy
those private identifiers, the private source or any secrets into GitHub.

## One-time installation on an existing authorized preview checkout

1. Have Frank review and merge the release-tooling PR into
   `review/v68-reset-base-20261123`. Confirm its GitHub checks and source scope.
   The canonical GitHub working copy and TEST continue installing their original
   guard. This procedure activates no gate in either checkout.
2. After actual approval for the installed-hook update, use the normal Sites
   source-opening workflow for the exact existing owner-private preview. Preserve
   the original checkout and live version. Carry only the reviewed guard and
   installer files from the exact canonical merge into a reviewed Site-bound
   candidate. The unchanged legacy guard and pre-push wrapper must also match
   the canonical merge. Commit the candidate as one clean child of the currently
   advertised preview source commit. Check the Site identity/audience through
   the native service; the hosting manifest must be byte-identical to the parent.
3. From that standalone preview checkout only, with its original working hook
   still enabled, run:

   ```
   node scripts/collaboration-setup.mjs --upgrade-private-preview-gate <gate-PR-number> <exact-native-source-URL>
   ```

   Pass the **URL only**, never a token/credential object. The installer verifies
   the destination digest, clean source, known installed hook, GitHub merge by
   the owner into the review branch and exact reviewed source bytes. It replaces
   only the known installed implementation atomically and keeps the same launcher
   and active hooks directory. An unknown hook, unmerged PR, changed/reverted
   canonical guard, private manifest mismatch or inaccessible GitHub fails
   closed. Ordinary dependency installation verifies this existing preview
   installation without changing its guard. Do not delete the registration or
   bypass hooks.

## Each separately approved candidate

1. Build/verify the exact clean committed candidate locally and use the native
   Sites source credential for this one project. Keep authentication in the
   official helper; never pass authentication in argv or store it in a receipt.
   `expires_at` below is *only* the non-secret expiry timestamp returned with
   that credential, not an independently chosen time:

   ```
   node scripts/mold-preview-main-push-guard.mjs --prepare <expires_at> <exact-native-source-URL>
   ```

   The local receipt is ignored by Git and does not authorize any action. The
   command prints the canonical gate PR link, one opaque approval phrase and
   the expiration (at most five minutes).
2. After Frank has independently reviewed/authorized that exact candidate,
   **Frank personally posts** the single exact approval phrase, unchanged, as a
   GitHub comment on that merged gate PR. Do not post it for him or reuse an old
   comment. The public comment contains the opaque digest only. Copy its number
   from the comment link to `reviewCommentId` in the ignored local receipt.
   Do not edit any other receipt field. Provider identity, PR URL, unedited
   comment, matching digest and time are checked live with anonymous read-only
   calls to the canonical GitHub API; no GitHub API key is required. API errors
   and revoked/mismatched tool source refuse. A GitHub account approval is not
   an OpenAI permission grant or a provider credential.
3. Use the official Sites source save/package helper with the retained opening
   result, same candidate and still-valid native credential. Do not allow the
   helper to generate a different commit. The normal pre-push hook accepts at
   most one ref update to the exact destination; advertised main must be the
   exact direct parent, and the checked-out commit/tree must match. The attempt
   is reserved atomically before work leaves Git, so a retry with the same
   approval cannot write again. Re-read actual remote state after any ambiguous
   failure; a new update needs a fresh independent approval. If the same commit
   already synchronized and only packaging failed, retain the used receipt,
   verify exact remote state, and rerun the official helper for its checked
   no-op/read-back and packaging. This never allows another ref update.
4. A successful source synchronization is not a release. Before saving and
   deploying the checked archive, verify the source commit/read-back and retain
   the current owner-only audience. Apply the separately authorized native
   publishing step. Do not use this gate to publish to any other Site.

Keep the installation registration and used-attempt evidence local and private.
Before issuing a **new** local receipt (after read-back/disposition), archive the
previous ignored receipt outside source; the preparation command will not
overwrite it. This is a local accident-prevention guard, not server-side
protection against a malicious administrator or a substitute for platform
approval. A live installation, authorization or publication is not part of the
release-tooling PR itself.
