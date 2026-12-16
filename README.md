# NENANRS

Proposed new NENA Registry System.

## How it works

NRS is a small Node.js editor backed by a JSON store. A publish generates and validates a complete public release before switching to it. The public site links between HTML pages and offers the original XML data format at stable `.xml` URLs. The HTML, XML, XSD, and JSON are generated together from the same registry data.

## Commands

Install Node.js 22 or newer and `xmllint` (`libxml2-utils` on Ubuntu). No npm install is required.

```bash
npm test         # uses an included synthetic fixture and temporary local stores
npm run reset    # seed from a trusted legacy XML cache in data/source
npm run validate # check the current release's XML against both namespaces' schemas
npm run dev      # listens on 127.0.0.1 by default
```

`npm run import` fetches the legacy source when a trusted cache is unavailable. `import` and `reset` replace the working registry, so use them on an offline copy, never as part of a live code deployment. To republish the existing store, use `npm run generate` with the editor stopped.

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

On a new store, supply distinct, strong `NRS_BOOTSTRAP_ADMIN_PASSWORD` and `NRS_BOOTSTRAP_SUPERUSER_PASSWORD` values of at least 12 characters through the environment. The editor refuses to initialize users without them. Existing stores use their saved accounts.

See [AWS deployment and recovery](docs/aws-deployment.md) and [backup and restore](docs/backup-restore.md) for the live setup.

## Notes

- The prototype uses no third-party runtime packages.
- `data/store.json` is the legacy input path. After the first publish, `data/store.json.releases/current/store.json` is canonical. The same `current` link selects the public files from `current/registry/`.
- `npm run reset` rebuilds the store from cached source XML in `data/source`.
- Use the release path for generated artifacts. The server can still read `public/nrs/registry` from older bundles before the first publish.
- The app models staged changes as batches even when the UI presents a simple "add one row" workflow.
- Admin routes require login; superuser-only row, column, and registry update/delete operations are staged into batches before publish.
- All signed-in users can change their own password from `Password`.
- Superusers can manage admin and superuser accounts from `Users`, including creating accounts, changing roles/status, resetting passwords, and deleting users. Inactive users are disabled but retained; deleted users are removed.
- `StreetNamePreTypeSeparators.xml` is repaired during import because the current public XML is malformed.
