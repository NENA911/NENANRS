# Hostinger/VPS Prototype Deployment

This prototype can run as a small Node.js service on a VPS-style Hostinger plan.

## Build Bundle Locally

From the repo:

```bash
npm run generate
npm run validate
npm run bundle
```

This creates:

```text
deploy/nena-nrs-prototype.tar.gz
```

The bundle includes:

- `package.json`
- `src/`
- `data/store.json`
- `public/nrs/registry/...`
- `README.md`

It intentionally does not require `node_modules`.

## Upload And Run

On the server:

```bash
mkdir -p ~/nena-nrs
cd ~/nena-nrs
tar -xzf nena-nrs-prototype.tar.gz
PORT=3001 npm start
```

Then put a reverse proxy in front of it so the public URL points to the Node service.

For a prototype, a path or hostname like this is fine:

```text
https://nrs-test.example.org/
```

## Important Prototype Notes

- Admin routes require local password authentication.
- If the store has no users, the first login attempt bootstraps `admin` and `superuser` accounts. Set `NRS_BOOTSTRAP_ADMIN_PASSWORD` and `NRS_BOOTSTRAP_SUPERUSER_PASSWORD` before first login on any shared host.
- Superusers can manage users from `/admin/users`; all users can change their own password from `/admin/change-password`.
- Do not expose the admin UI publicly until the bootstrap passwords are changed and HTTPS/reverse proxy headers are configured.
- `data/store.json` is the writable prototype data store.
- Public registry artifacts are generated under `public/nrs/registry`.
- Current local data may include manual test data unless `npm run reset` or `npm run import` is run first.

## Clean Baseline Before Bundling

If you want the deployed prototype to start from the cached imported baseline:

```bash
npm run reset
npm run validate
npm run bundle
```

If you want the deployed prototype to fetch the current live NRS registry first:

```bash
npm run import
npm run validate
npm run bundle
```

`npm run import` requires network access to `technet.nena.org`.

## Suggested Reverse Proxy Shape

Any reverse proxy should pass all paths to Node during prototype testing:

```text
/admin/...
/nrs/registry/...
```

For a later production deployment, the public static registry paths and the admin app can be split.
