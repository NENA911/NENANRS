import { createBackup } from "../src/backup-core.mjs";

function argValue(name, fallback = "") {
  const index = process.argv.indexOf(name);
  return index === -1 ? fallback : (process.argv[index + 1] ?? fallback);
}

const result = await createBackup({
  storeFile: process.env.NRS_STORE,
  backupDir: process.env.NRS_BACKUP_DIR,
  publicDir: process.env.NRS_PUBLIC_BACKUP_DIR,
  label: argValue("--label", process.env.NRS_BACKUP_LABEL || "manual")
});

console.log(`Created backup ${result.id}`);
console.log(result.path);
