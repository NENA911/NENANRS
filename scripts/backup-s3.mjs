import { readFile } from "node:fs/promises";
import { activeStoreFile } from "../src/release-paths.mjs";
import { saveS3Backups } from "../src/s3-backups.mjs";

await saveS3Backups(await readFile(activeStoreFile(process.env.NRS_STORE)));
console.log("S3 recovery points are present for the current day, week, month, and year.");
