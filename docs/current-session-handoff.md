# Current NRS Prototype Handoff

Last updated: 2026-05-18

## Repo And Runtime

- Local repo: `/Users/brosen/Downloads/nrs`
- GitHub repo: `https://github.com/brtech99/nrs`
- Remote: `git@github-personal:brtech99/nrs.git`
- Branch: `main`
- Latest pushed commit at handoff: `1075ec0 Adjust registry table column widths`
- Local dev server: `PORT=3001 npm run dev`
- Admin UI: `http://localhost:3001/admin`
- Public registry root: `http://localhost:3001/nrs/registry/_registries.xml`

This Codex chat's original working directory was `/Users/brosen/Documents/Playground`, which no longer contains the repo. Start the next session with `/Users/brosen/Downloads/nrs` as the working directory to avoid the desktop app warning about a missing cwd.

## GitHub Account Setup

This machine needs multiple GitHub accounts. For this repo:

- `.envrc` sets `GH_CONFIG_DIR="$HOME/.config/gh-personal"` so GitHub CLI auth is isolated.
- `~/.ssh/config` defines `Host github-personal` pointing at `github.com` with `~/.ssh/id_ed25519`.
- The repo remote uses the alias: `git@github-personal:brtech99/nrs.git`.

Useful checks:

```bash
cd /Users/brosen/Downloads/nrs
direnv allow
direnv exec . gh auth status
git remote -v
git ls-remote origin HEAD
```

## Default Test Accounts

On first login, if `data/store.json` has no users, the app bootstraps:

- `admin / admin`
- `superuser / superuser`

For anything shared beyond local testing, set bootstrap password environment variables before first login or replace the users in `data/store.json`.

## Important Files

- `src/server.mjs`: HTTP server, admin UI, auth, users, batches, CRUD workflows.
- `src/nrs-core.mjs`: registry store helpers, XML/XSD/XSL/JSON/HTML generation.
- `src/import-current.mjs`: imports current NRS source artifacts.
- `src/generate.mjs`: regenerates public artifacts under `public/nrs/registry`.
- `src/validate.mjs`: validates generated XML/XSD/XSL files.
- `scripts/make-deploy-bundle.mjs`: creates `deploy/nena-nrs-prototype.tar.gz`.
- `docs/nrs-modernization-design.md`: design doc.
- `docs/nrs-modernization-plan.md`: implementation plan.

Ignored local/runtime outputs include `data/store.json`, `data/source/`, `public/nrs/`, and `deploy/`.

## Implemented Behavior

Public registry behavior:

- Public paths under `/nrs/registry/{token}.xml`, `.xsl`, `.xsd`, `.json`, and `.html`.
- XML includes an XSL stylesheet instruction for human rendering.
- `?download` on XML strips the stylesheet instruction and serves raw XML as an attachment.
- `_registries.xml` is itself a registry and is generated from current registry metadata.
- `_registries` public rendering hides the `Publish` column.
- Registry rows link to registry pages where appropriate.
- Reference cells resolve through `_references.xml` using the XSL `document('./_references.xml')` pattern.
- URL-looking cell values render as clickable links.
- Front matter renders created, updated, parent, management policy, description, notes, and child registries.
- Current NENA logo is present in generated public pages.
- `_references.xml` and `_policies.xml` are support/system registries.
- Unpublished non-system registries are not served publicly.

Admin/auth behavior:

- Local username/password auth with `scrypt` password hashes in `data/store.json`.
- Roles: `admin` and `superuser`.
- All signed-in users can change their own password.
- Superusers can create, edit, reset password for, deactivate/reactivate, and delete users.
- Guardrail: cannot delete, deactivate, or demote the last active superuser.
- Inactive users are disabled but retained; deleted users are removed.

Batch behavior:

- Top-level Start Batch creates an active empty batch.
- Empty active batch is valid; it shows guidance and actions, not a validation error.
- New changes join the active batch automatically.
- Batches can stage add-row, add-column, create-registry, add-reference, row update/delete, column rename/delete, and registry delete changes.
- Staged create-registry, add-row, and add-column changes can be edited or removed before publish.
- Batch preview shows affected registries with rendered/XML/JSON preview links.
- Publish applies the batch atomically, regenerates `_registries`, writes public artifacts, and clears the active batch.
- Empty batches cannot be published.
- Admins can publish their own batches.

Superuser CRUD:

- Published row edit/delete is staged into a batch.
- Column rename/delete is staged into a batch.
- Registry delete is staged into a batch and requires typing `DELETE`.
- System registries cannot be deleted.
- Registries with child registries cannot be deleted until children are deleted or re-parented.

New registry behavior:

- Columns field is empty with placeholder `Value,Description,Reference,Date`.
- `Date` is automatically added if omitted.
- Row `Date` values are generated automatically and are not edited in normal row forms.
- Management policy is selected from `_policies`.
- Optional notes field exists.
- Visibility is explicit: public or internal after publish.
- Optional parent-row creation can stage a parent row and child registry in the same batch.

## Recent Fixes

- `_registries` table widths adjusted so Description no longer crowds Reference:
  - `Id`: 20%
  - `Description`: 42%
  - `Reference`: 38%
- The change is in both generated public XSL (`src/nrs-core.mjs`) and admin preview CSS (`src/server.mjs`).
- Latest commit pushed: `1075ec0 Adjust registry table column widths`.

## Verification From Last Session

Commands run successfully:

```bash
node --check src/server.mjs
node --check src/nrs-core.mjs
npm run generate
npm run validate
npm run bundle
```

Validation output:

```text
Validated 157 XML/XSD/XSL files.
```

End-to-end smoke flow passed on `localhost:3001`:

- logged in as `superuser`
- started an empty batch
- verified empty batch page has no staged-change error
- created a throwaway registry inside the active batch
- edited the staged registry before publish
- published it and verified public XML returned 200
- added a row in a new batch
- edited the staged row before publish
- published it and verified public XML contained the edited values
- deleted the throwaway registry with `DELETE` confirmation
- published deletion and verified public XML returned 404

`npm run bundle` created:

```text
deploy/nena-nrs-prototype.tar.gz
```

## Current Local Data Caveat

`data/store.json` is ignored by git and holds local runtime state. It may contain user-created test registries, users, and published/canceled batches from manual and smoke testing.

For clean baseline testing, run the reset/import workflow before comparison testing:

```bash
npm run reset
npm run generate
npm run validate
```

Only do this if preserving local test state is not important.

## Deployment State

Deployment is paused while NENA arranges a new VPS. Hostinger or a similar low-cost VPS remains acceptable for the prototype. NENA is expected to own DNS and backups; Brian currently owns technical operations/incident response as volunteer tech lead.

The design expectation is that NENA only needs to point a DNS entry such as `nrs.nena.org` at the new host. The main NENA site is contractor-managed and should not need to host app/static files.

## Likely Next Work

1. Let Brian manually test the current batch and CRUD flows on `localhost:3001`.
2. Polish any UX issues found in testing.
3. Add backup/restore tooling for `data/store.json` and generated artifacts.
4. Harden production auth/session settings before external testing.
5. Decide deployment target and create a repeatable VPS deployment recipe.
6. Add column type metadata and validation once the standards requirements are reviewed.
7. Improve production initialization so bootstrap credentials are never accidentally used on a public host.

## How To Continue In A Fresh Codex Session

Start Codex with `/Users/brosen/Downloads/nrs` as the working directory, then say:

```text
Read docs/current-session-handoff.md and continue the NRS prototype work.
```

Then run:

```bash
git status --short
PORT=3001 npm run dev
```

If port `3001` is already in use, either reuse the running server or stop/restart it from this repo.
