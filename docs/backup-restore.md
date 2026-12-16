# Backup and restore

The JSON store is the recovery payload. Public HTML, XML, and schemas can be rebuilt from it. A backup contains registry rows, draft batches, and user records including password hashes. Treat both downloads and S3 objects as private.

## Production backup

`nena-nrs-backup.timer` runs at 3:15 a.m. Eastern and invokes `node scripts/backup-s3.mjs`. The service uses `NRS_BACKUP_BUCKET`, `AWS_REGION`, and the EC2 instance role. The role lists, reads, and writes backup objects in the private encrypted bucket. It cannot delete them. The job writes one immutable key per UTC period, with weeks starting on Monday. Retries do not overwrite recovery points.

| Prefix | S3 expiration after upload |
| --- | --- |
| `daily/` | 7 days |
| `weekly/` | 30 days |
| `monthly/` | 365 days |
| `yearly/` | No expiration |

The first successful backup in each period fills that tier. Loss between recovery points can cost up to a day of edits. Confirm the latest daily backup from `/admin/backups/s3` or `journalctl -u nena-nrs-backup.service`.

## Restore or rollback

Sign in as a superuser and open `/admin/backups`. Upload a JSON download or select a recovery point under **S3 Backups**. Type `RESTORE` to confirm. The app saves a local safety copy and validates the replacement release before switching to it. It signs out existing sessions after a successful switch. Restoring a historical backup can restore its historical user accounts and passwords.

For a quick rollback to the prior publication, stop the editor and run `npm run release:rollback -- --confirm` as the service user from the installation directory. This keeps current user accounts, saves a safety copy, and republishes the previous snapshot. Nginx continues serving the public site during the editor stop. Restart the editor and verify HTML and XML after the rollback.

For a disaster recovery drill, download a selected S3 object into a fresh private `data/store.json` on a separate test host or directory. Run `npm run generate` and `npm run validate`. Verify the HTML index, one detail page, the XML download, and an authorized login before considering that copy ready. Do not set the test Nginx config to serve the live directory.

## Older local tools

`npm run backup`, `npm run restore -- <id-or-path>` and `npm run backup:prune` are local operator tools. Stop the editor before using a CLI command that writes the store. `npm run backup:sync` is an optional legacy S3-compatible upload helper. It no longer propagates deletions and is separate from the live S3 tier policy. Keep it pointed at a separate destination if you still use it.
