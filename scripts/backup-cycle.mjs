import { createBackup, pruneBackups } from "../src/backup-core.mjs";

const backup = await createBackup({
  storeFile: process.env.NRS_STORE,
  backupDir: process.env.NRS_BACKUP_DIR,
  publicDir: process.env.NRS_PUBLIC_BACKUP_DIR,
  label: process.env.NRS_BACKUP_LABEL || "scheduled"
});
console.log(`Created scheduled backup ${backup.id}`);

const result = await pruneBackups({
  backupDir: process.env.NRS_BACKUP_DIR,
  daily: process.env.NRS_BACKUP_KEEP_DAILY ?? 7,
  weekly: process.env.NRS_BACKUP_KEEP_WEEKLY ?? 4,
  monthly: process.env.NRS_BACKUP_KEEP_MONTHLY ?? 12
});
console.log(`Pruned ${result.removed.length} local backups.`);

if (process.env.NRS_BACKUP_TARGETS) {
  await import("./sync-backups.mjs");
} else {
  console.log("Skipped remote sync because NRS_BACKUP_TARGETS is not set.");
}
