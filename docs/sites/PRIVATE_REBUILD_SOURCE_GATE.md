# Owner-private rebuild Site: first source publication only

The guard recognizes the exact new Process OS rebuild Site project
`appgprj_6b16816098548191bf5668048ff40a69` and its exact native Sites Git URL.
This exception is separate from GitHub main, original TEST and formal deployment
targets. The initial lane does not permit follow-up writes; the specific owner
setup update below uses a separate lane and receipt.

Before publishing, verify the reviewed GitHub commit and tree, the owner-only
Sites audience, the unused target and that the source projection uses only fresh
schema migrations, new target bindings and no business data, credentials or
attachments. Install only in a dedicated clean Site-source checkout using
`node scripts/rebuild-first-source-guard.mjs --install` after committing the
reviewed projection. Existing unrelated hooks are refused; the default
collaboration and mold hooks are unchanged. Use the official Sites source workflow and separately verify the new Site audience
through the owner-private deployment tool.

The initial push requires its own one-use local receipt in
`.sites-runtime/rebuild-first-source-approval.json`. Its fields match the TEST
receipt schema, but its format is
`PROCESS_OS_REBUILD_FIRST_SOURCE_APPROVAL_V1`, its project is the rebuild Site,
and its expected prior remote commit is all zeros. The build profile must
explicitly require an empty target. The guard independently verifies identity,
source commit, tree, projection and expiry, then consumes the receipt. Never
retry an uncertain push without verifying the actual remote state.

A receipt does not authorize a remote operation or make the Site private. This
change does not connect to the original TEST or contain any restore, account
transfer, shared-draft write or production operation.

## One reviewed owner-setup update from the first source commit

A second scoped lane permits only the next fast-forward directly from the
already-published V1 source commit. The guard checks the exact source path
allowlist, rejects any authentication-stack replacement or migration-file
change, and consumes `.sites-runtime/rebuild-owner-setup-source-approval.json`
with format `PROCESS_OS_REBUILD_OWNER_SETUP_SOURCE_APPROVAL_V1`. It does not
authorize arbitrary updates or a third release. The source profile must identify
`rebuildReleasePurpose: "owner-setup"` and set
`requiresEmptyUnmigratedTarget: false`; the original schema is already deployed.

Set an independent session signer via private Site settings, never Git or chat.
The Frank setup route is disabled by default and needs the exact project, private
owner audience, matching verified ChatGPT identity, no import mode, session
revocation enabled, demo and legacy release disabled. Frank enters a new password
directly on the Site, not into Dot. Reruns and occupied targets are refused; no
data, old passwords, or sessions are copied. The route writes only the Frank
account, its setup receipt and existing rate-limit metadata to the new Site.
