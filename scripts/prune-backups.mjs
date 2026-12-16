import { pruneBackups } from "../src/backup-core.mjs";

const result = await pruneBackups({
  backupDir: process.env.NRS_BACKUP_DIR,
  daily: process.env.NRS_BACKUP_KEEP_DAILY ?? 7,
  weekly: process.env.NRS_BACKUP_KEEP_WEEKLY ?? 4,
  monthly: process.env.NRS_BACKUP_KEEP_MONTHLY ?? 12
});

console.log(`Kept ${result.kept.length} backup buckets.`);
console.log(`Removed ${result.removed.length} backups.`);
for (const id of result.removed) console.log(`removed ${id}`);
