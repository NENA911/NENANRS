import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { MAX_BACKUP_BYTES, parsePortableBackup } from "./backup-core.mjs";

const exec = promisify(execFile);
const keyPattern = /^(?:daily|weekly)\/\d{4}-\d{2}-\d{2}\.json$|^monthly\/\d{4}-\d{2}\.json$|^yearly\/\d{4}\.json$/;

export function s3BackupsConfigured() {
  return Boolean(process.env.NRS_BACKUP_BUCKET);
}

async function s3(command, args = []) {
  const bucket = process.env.NRS_BACKUP_BUCKET;
  if (!bucket) throw new Error("S3 backups are not configured.");
  const { stdout } = await exec(process.env.NRS_AWS_CLI || "aws", ["s3api", command, "--bucket", bucket,
    "--region", process.env.AWS_REGION || "us-east-2", "--no-cli-pager", "--output", "json", ...args
  ], { timeout: 45_000, maxBuffer: 4 * 1024 * 1024 });
  return JSON.parse(stdout || "{}");
}

export async function listS3Backups() {
  const response = await s3("list-objects-v2");
  return (response.Contents ?? []).filter(item => keyPattern.test(item.Key))
    .sort((a, b) => b.LastModified.localeCompare(a.LastModified) || a.Key.localeCompare(b.Key));
}

async function withBackupFile(callback) {
  const directory = await mkdtemp(path.join(tmpdir(), "nrs-s3-"));
  try {
    return await callback(path.join(directory, "store.json"));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

export async function readS3Backup(key) {
  if (!keyPattern.test(key)) throw new Error("Invalid S3 backup key.");
  const head = await s3("head-object", ["--key", key]);
  if (head.ContentLength > MAX_BACKUP_BYTES || !head.ETag) throw new Error("Invalid S3 backup size or metadata.");
  return withBackupFile(async file => {
    await s3("get-object", ["--key", key, "--if-match", head.ETag, file]);
    return readFile(file);
  });
}

export function backupKeys(date) {
  const day = date.toISOString().slice(0, 10);
  const monday = new Date(`${day}T00:00:00Z`);
  monday.setUTCDate(monday.getUTCDate() - (monday.getUTCDay() + 6) % 7);
  return [
    `daily/${day}.json`,
    `weekly/${monday.toISOString().slice(0, 10)}.json`,
    `monthly/${day.slice(0, 7)}.json`,
    `yearly/${day.slice(0, 4)}.json`
  ];
}

export async function saveS3Backups(contents, date = new Date()) {
  parsePortableBackup(contents);
  return withBackupFile(async file => {
    await writeFile(file, contents, { mode: 0o600 });
    for (const key of backupKeys(date)) {
      try {
        await s3("put-object", ["--key", key, "--body", file, "--content-type", "application/json",
          "--server-side-encryption", "AES256", "--if-none-match", "*"]);
      } catch (error) {
        if (!String(error.stderr ?? "").includes("(PreconditionFailed)")) throw error;
      }
    }
  });
}
