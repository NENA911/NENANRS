# NENANRS

Proposed new NENA Registry System.

## Modernization Prototype

This is a first runnable implementation of the NRS modernization design.

It imports the current NRS XML registries, stores them in a small application data file, generates public XML/XSD/XSL/JSON artifacts, and serves a lightweight admin UI for staged changes and publishing.

## Commands

```bash
npm run import
npm run reset
npm run generate
npm run validate
npm run dev
```

The public compatibility paths are served under:

```text
http://localhost:3000/nrs/registry/_registries.xml
http://localhost:3000/nrs/registry/{token}.xml
http://localhost:3000/nrs/registry/{token}.json
```

The admin UI starts at:

```text
http://localhost:3000/admin
```

The first login bootstraps two local users if the store has none:

```text
admin / admin
superuser / superuser
```

For anything shared outside local testing, set `NRS_BOOTSTRAP_ADMIN_PASSWORD` and `NRS_BOOTSTRAP_SUPERUSER_PASSWORD` before the first login, or replace the generated users in the store.

## Notes

- The prototype uses no third-party runtime packages.
- `data/store.json` is the current lightweight persistence layer.
- `npm run reset` rebuilds the store from cached source XML in `data/source`.
- Generated public artifacts live under `public/nrs/registry`.
- The app models staged changes as batches even when the UI presents a simple "add one row" workflow.
- Admin routes require login; superuser-only row, column, and registry update/delete operations are staged into batches before publish.
- All signed-in users can change their own password from `Password`.
- Superusers can manage admin and superuser accounts from `Users`, including creating accounts, changing roles/status, resetting passwords, and deleting users. Inactive users are disabled but retained; deleted users are removed.
- `StreetNamePreTypeSeparators.xml` is repaired during import because the current public XML is malformed.
