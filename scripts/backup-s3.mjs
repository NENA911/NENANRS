import { readFile } from "node:fs/promises";
import { DEFAULT_STORE_FILE } from "../src/backup-core.mjs";
import { saveS3Backups } from "../src/s3-backups.mjs";

await saveS3Backups(await readFile(process.env.NRS_STORE || DEFAULT_STORE_FILE));
console.log("S3 recovery points are present for the current day, week, month, and year.");
