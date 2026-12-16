import { restoreBackup } from "../src/backup-core.mjs";

const id = process.argv[2];
if (!id) {
  console.error("Usage: npm run restore -- <backup-id-or-path>");
  process.exit(1);
}

const result = await restoreBackup(id, {
  storeFile: process.env.NRS_STORE,
  backupDir: process.env.NRS_BACKUP_DIR,
  publicDir: process.env.NRS_PUBLIC_BACKUP_DIR
});

console.log(`Restored from ${result.restoredFrom}`);
console.log(`Pre-restore safety backup: ${result.safetyBackup.id}`);
