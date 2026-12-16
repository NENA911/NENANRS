# Backup and Restore

The prototype treats `data/store.json` as the canonical runtime state. Generated files under
`public/nrs` are rebuildable from the store, but backups include a copy for inspection and quick
comparison.

## Commands

```bash
npm run import
npm run reset
npm run backup -- --label manual
npm run restore -- <backup-id-or-path>
npm run backup:prune
npm run backup:sync
```

`npm run import` converts the current public NRS registry site into `data/store.json` and refreshes
`data/source`. `npm run reset` rebuilds `data/store.json` from the cached XML files in `data/source`.

Backups are written under `data/backups/<timestamp>-<label>/` and contain:

- `store.json`
- `manifest.json`
- `import-report.json`, when present
- `public-nrs/`, when generated artifacts exist

The admin UI exposes local backup creation and superuser-only restore at `/admin/backups`. Restore
creates a pre-restore safety backup, restores `store.json`, regenerates public artifacts, and clears
active sessions.

## S3-Compatible Sync

Remote sync uses the AWS CLI so AWS S3 and Backblaze B2 can both be used without adding application
credentials or cloud SDK dependencies.

Example environment:

```bash
export NRS_BACKUP_TARGETS="aws=s3://nena-nrs-backups/prod,backblaze=s3://nena-nrs-backups/prod"
export NRS_BACKUP_PROFILE_AWS="nena-aws"
export NRS_BACKUP_PROFILE_BACKBLAZE="nena-b2"
export NRS_BACKUP_ENDPOINT_BACKBLAZE="https://s3.us-west-004.backblazeb2.com"
```

Then run:

```bash
npm run backup:sync
```

## Retention

The local pruning rule keeps:

- one backup per day for the latest 7 days
- one backup per week for the latest 4 weeks
- one backup per month for the latest 12 months
- one backup per year indefinitely

Tune with:

```bash
NRS_BACKUP_KEEP_DAILY=7
NRS_BACKUP_KEEP_WEEKLY=4
NRS_BACKUP_KEEP_MONTHLY=12
```

## Scheduled Operations

On the production host, the simple daily command is:

```bash
npm run backup -- --label scheduled
npm run backup:prune
npm run backup:sync
```

GitHub Actions can run the same commands once the hosting model is decided, but it needs a secure
way to reach the live `store.json`, such as running on the server, using SSH to execute the commands
there, or downloading the current store from a protected production endpoint before syncing.
