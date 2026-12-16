import { copyFile, mkdir, mkdtemp, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { loadStore, saveStore, writePublicArtifacts } from "./nrs-core.mjs";

export const DEFAULT_BACKUP_DIR = "data/backups";
export const DEFAULT_STORE_FILE = "data/store.json";

function timestampId(date = new Date()) {
  return date.toISOString().replaceAll("-", "").replaceAll(":", "").replace(/\.\d{3}Z$/, "Z");
}

function slug(value = "") {
  return String(value).trim().toLowerCase().replace(/[^a-z0-9_.-]+/g, "-").replace(/^-|-$/g, "").slice(0, 64);
}

export function validateStore(store) {
  if (!store || typeof store !== "object") throw new Error("Backup store is not a JSON object.");
  if (store.version !== 1) throw new Error(`Unsupported store version: ${store.version}`);
  if (!Array.isArray(store.registries)) throw new Error("Backup store is missing registries.");
  if (!store.registries.some((registry) => registry.token === "_registries")) throw new Error("Backup store is missing _registries.");
  if (!Array.isArray(store.batches)) throw new Error("Backup store is missing batches.");
  if (!Array.isArray(store.snapshots)) throw new Error("Backup store is missing snapshots.");
  return store;
}

async function copyDir(src, dest) {
  if (!existsSync(src)) return;
  await mkdir(dest, { recursive: true });
  for (const entry of await readdir(src, { withFileTypes: true })) {
    const from = path.join(src, entry.name);
    const to = path.join(dest, entry.name);
    if (entry.isDirectory()) await copyDir(from, to);
    if (entry.isFile()) await copyFile(from, to);
  }
}

export async function createBackup(options = {}) {
  const storeFile = options.storeFile ?? DEFAULT_STORE_FILE;
  const backupDir = options.backupDir ?? DEFAULT_BACKUP_DIR;
  const publicDir = options.publicDir ?? "public/nrs";
  const label = slug(options.label ?? "manual");
  const id = `${timestampId()}-${label}`;
  const backupPath = path.join(backupDir, id);
  const store = validateStore(await loadStore(storeFile));

  await mkdir(backupPath, { recursive: true });
  await saveStore(store, path.join(backupPath, "store.json"));
  if (existsSync("data/import-report.json")) {
    await copyFile("data/import-report.json", path.join(backupPath, "import-report.json"));
  }
  await copyDir(publicDir, path.join(backupPath, "public-nrs"));
  const manifest = {
    id,
    label,
    createdAt: new Date().toISOString(),
    storeFile,
    registryCount: store.registries.length,
    publishedCount: store.registries.filter((registry) => registry.published).length,
    batchCount: store.batches.length
  };
  await writeFile(path.join(backupPath, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
  return { id, path: backupPath, manifest };
}

export async function listBackups(options = {}) {
  const backupDir = options.backupDir ?? DEFAULT_BACKUP_DIR;
  if (!existsSync(backupDir)) return [];
  const entries = [];
  for (const entry of await readdir(backupDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const backupPath = path.join(backupDir, entry.name);
    let manifest = { id: entry.name, createdAt: "" };
    try {
      manifest = JSON.parse(await readFile(path.join(backupPath, "manifest.json"), "utf8"));
    } catch {
      const info = await stat(backupPath);
      manifest.createdAt = info.mtime.toISOString();
    }
    entries.push({ id: entry.name, path: backupPath, manifest });
  }
  return entries.sort((a, b) => String(b.manifest.createdAt).localeCompare(String(a.manifest.createdAt)));
}

export async function restoreBackup(idOrPath, options = {}) {
  const storeFile = options.storeFile ?? DEFAULT_STORE_FILE;
  const backupDir = options.backupDir ?? DEFAULT_BACKUP_DIR;
  const backupPath = idOrPath.includes(path.sep) ? idOrPath : path.join(backupDir, idOrPath);
  const storePath = path.join(backupPath, "store.json");
  if (!existsSync(storePath)) throw new Error(`Backup does not contain store.json: ${backupPath}`);
  const result = await restoreStore(await readFile(storePath, "utf8"), options);
  return { ...result, restoredFrom: backupPath };
}

export const MAX_BACKUP_BYTES = 16 * 1024 * 1024;

export function parsePortableBackup(contents) {
  if (Buffer.byteLength(contents) > MAX_BACKUP_BYTES) throw new Error("Backup exceeds 16 MiB.");
  const store = validateStore(JSON.parse(contents));
  const tokens = new Set();
  for (const registry of store.registries) {
    const token = registry?.token;
    if (typeof token !== "string" || !/^[A-Za-z0-9_][A-Za-z0-9_.-]{0,199}$/.test(token) || tokens.has(token)) {
      throw new Error("Backup contains an invalid or duplicate registry identifier.");
    }
    tokens.add(token);
    if (!Array.isArray(registry.columns) || registry.columns.some(column => typeof column?.name !== "string") || !Array.isArray(registry.rows)) {
      throw new Error("Backup contains an invalid registry table.");
    }
  }
  if (store.users != null && (!Array.isArray(store.users) || store.users.some(user =>
    typeof user?.username !== "string" || !["admin", "superuser"].includes(user.role) ||
    !/^scrypt:[0-9a-f]{32}:[0-9a-f]{128}$/i.test(user.passwordHash ?? "")))) {
    throw new Error("Backup contains invalid user records.");
  }
  return store;
}

export async function restoreStore(contents, options = {}) {
  const storeFile = options.storeFile ?? DEFAULT_STORE_FILE;
  const backupDir = options.backupDir ?? DEFAULT_BACKUP_DIR;
  const outDir = options.outDir ?? "public/nrs/registry";
  const store = parsePortableBackup(contents);
  if (!store.users?.length) store.users = (await loadStore(storeFile)).users;
  if (store.users?.length && !store.users.some(user => user.role === "superuser" && user.active !== false)) {
    throw new Error("Backup has no active superuser.");
  }
  const staged = await mkdtemp(path.join(tmpdir(), "nrs-restore-"));
  try {
    await writePublicArtifacts(store, staged);
  } finally {
    await rm(staged, { recursive: true, force: true });
  }

  const safetyBackup = await createBackup({
    storeFile,
    backupDir,
    publicDir: options.publicDir,
    label: "pre-restore"
  });
  const pendingStore = await mkdtemp(path.join(path.dirname(storeFile), ".restore-"));
  try {
    await saveStore(store, path.join(pendingStore, "store.json"));
    try {
      await writePublicArtifacts(store, outDir);
      await rename(path.join(pendingStore, "store.json"), storeFile);
    } catch (error) {
      await writePublicArtifacts(await loadStore(storeFile), outDir);
      throw error;
    }
  } finally {
    await rm(pendingStore, { recursive: true, force: true });
  }
  return { safetyBackup };
}

function bucketKey(date) {
  return {
    day: date.toISOString().slice(0, 10),
    week: `${date.getUTCFullYear()}-W${String(Math.ceil((((date - Date.UTC(date.getUTCFullYear(), 0, 1)) / 86400000) + new Date(Date.UTC(date.getUTCFullYear(), 0, 1)).getUTCDay() + 1) / 7)).padStart(2, "0")}`,
    month: date.toISOString().slice(0, 7),
    year: String(date.getUTCFullYear())
  };
}

export function retentionKeepSet(backups, options = {}) {
  const daily = Number(options.daily ?? 7);
  const weekly = Number(options.weekly ?? 4);
  const monthly = Number(options.monthly ?? 12);
  const keep = new Set();
  const byDay = new Map();
  const byWeek = new Map();
  const byMonth = new Map();
  const byYear = new Map();
  const sorted = backups.slice().sort((a, b) => String(b.manifest.createdAt).localeCompare(String(a.manifest.createdAt)));
  for (const backup of sorted) {
    const date = new Date(backup.manifest.createdAt || backup.id.slice(0, 15));
    if (Number.isNaN(date.getTime())) continue;
    const keys = bucketKey(date);
    if (!byDay.has(keys.day)) byDay.set(keys.day, backup);
    if (!byWeek.has(keys.week)) byWeek.set(keys.week, backup);
    if (!byMonth.has(keys.month)) byMonth.set(keys.month, backup);
    if (!byYear.has(keys.year)) byYear.set(keys.year, backup);
  }
  for (const backup of [...byDay.values()].slice(0, daily)) keep.add(backup.id);
  for (const backup of [...byWeek.values()].slice(0, weekly)) keep.add(backup.id);
  for (const backup of [...byMonth.values()].slice(0, monthly)) keep.add(backup.id);
  for (const backup of byYear.values()) keep.add(backup.id);
  return keep;
}

export async function pruneBackups(options = {}) {
  const backups = await listBackups(options);
  const keep = retentionKeepSet(backups, options);
  const removed = [];
  for (const backup of backups) {
    if (keep.has(backup.id)) continue;
    await rm(backup.path, { recursive: true, force: true });
    removed.push(backup.id);
  }
  return { kept: [...keep], removed };
}
