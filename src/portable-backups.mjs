import { readFile } from "node:fs/promises";
import { MAX_BACKUP_BYTES, parsePortableBackup } from "./backup-core.mjs";
import { escapeHtml } from "./nrs-core.mjs";
import { listS3Backups, s3BackupsConfigured } from "./s3-backups.mjs";
import { activeStoreFile } from "./release-paths.mjs";

export const portableBackupControls = `<section><h2>Download or Upload</h2>
<p>Keep downloaded backups private. They contain user records and password hashes.</p>
<p><a class="button primary" href="/admin/backups/download">Download Current Backup</a> <a class="button" href="/admin/backups/s3">S3 Backups</a></p>
<form class="form" method="post" action="/admin/backups/upload" enctype="multipart/form-data">
<label>Backup file <input name="backup" type="file" accept=".json,application/json" required></label>
<label>Type RESTORE to replace current data <input name="confirm" autocomplete="off" required></label>
<button class="button danger-button" type="submit">Restore Uploaded Backup</button></form></section>`;

export async function readBackupUpload(req) {
  const type = req.headers["content-type"] ?? "";
  if (!type.toLowerCase().startsWith("multipart/form-data;")) throw new Error("Select a JSON backup file.");
  const chunks = [];
  let length = 0;
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    length += chunk.length;
    if (length > MAX_BACKUP_BYTES + 65536) {
      req.resume();
      throw new Error("Backup exceeds 16 MiB.");
    }
    chunks.push(chunk);
  }
  const form = await new Response(Buffer.concat(chunks), { headers: { "Content-Type": type } }).formData();
  if (form.get("confirm") !== "RESTORE") throw new Error("Type RESTORE to confirm.");
  const file = form.get("backup");
  if (!(file instanceof File) || !file.size || file.size > MAX_BACKUP_BYTES) throw new Error("Select a JSON backup file up to 16 MiB.");
  return Buffer.from(await file.arrayBuffer());
}

export async function sendBackupDownload(res, storeFile) {
  const file = await readFile(activeStoreFile(storeFile));
  parsePortableBackup(file);
  res.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-store", "Content-Disposition": `attachment; filename="nena-nrs-${new Date().toISOString().slice(0, 10)}.json"` });
  res.end(file);
}

export async function renderS3Backups(message = "") {
  let backups = [];
  if (s3BackupsConfigured()) {
    try { backups = await listS3Backups(); }
    catch (error) {
      console.error("Could not list S3 backups", error.message);
      message ||= "Could not list S3 backups. Check server logs.";
    }
  } else message ||= "S3 backups are not configured.";
  const rows = backups.map(({ Key, LastModified, Size }) => `<tr><td>${escapeHtml(Key)}</td><td>${escapeHtml(LastModified)}</td><td>${escapeHtml(String(Size))}</td><td><form method="post" action="/admin/backups/s3/restore" class="inline-form"><input type="hidden" name="key" value="${escapeHtml(Key)}"><label>Type RESTORE <input name="confirm" autocomplete="off" required></label><button class="button danger-button" type="submit">Restore</button></form></td></tr>`).join("");
  return `<main class="page"><div class="hero"><h1>S3 Backups</h1><a class="button" href="/admin/backups">Backups</a></div><p>Daily for 7 days, weekly for 30 days, monthly for 365 days, and yearly with no expiration.</p>${message ? `<p class="panel warn">${escapeHtml(message)}</p>` : ""}<div class="table-wrap"><table><thead><tr><th>Backup</th><th>Saved (UTC)</th><th>Bytes</th><th>Restore</th></tr></thead><tbody>${rows || '<tr><td colspan="4">No S3 backups listed.</td></tr>'}</tbody></table></div></main>`;
}
