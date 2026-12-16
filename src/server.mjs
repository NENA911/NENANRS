import { createServer } from "node:http";
import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { createBackup, listBackups, restoreBackup, restoreStore } from "./backup-core.mjs";
import { portableBackupControls, readBackupUpload, renderS3Backups, sendBackupDownload } from "./portable-backups.mjs";
import { readS3Backup } from "./s3-backups.mjs";
import { activeRegistryDirectory } from "./release-paths.mjs";
import { publishRelease } from "./publish-release.mjs";
import { editFingerprint, requireUnchangedDraft } from "./draft-conflicts.mjs";
import {
  clone,
  childKey,
  childRegistries,
  escapeHtml,
  generateRootRegistries,
  loadStore,
  parentHasLikelyChildRow,
  policyValues,
  referenceEntries,
  registryJson,
  registryByToken,
  registryUrnFromToken,
  renderRegistryHtml,
  saveStore,
  todayIso
} from "./nrs-core.mjs";

const PORT = Number(process.env.PORT || 3000);
const STORE_FILE = process.env.NRS_STORE || "data/store.json";
const SESSION_COOKIE = "nrs_session";
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const sessions = new Map();
const loginAttempts = new Map();
const LOGIN_WINDOW_MS = 15 * 60 * 1000;

const contentTypes = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".xml": "text/xml; charset=utf-8",
  ".xsl": "application/xslt+xml; charset=utf-8",
  ".xsd": "text/xml; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png"
};

function page(title, body) {
  if (existsSync("/var/lib/nena-nrs-health/failed")) {
    body = body.replace(/<main\b[^>]*>/, opening => `${opening}<p class="panel danger" role="alert">The last server maintenance check failed. Contact the NRS server administrator.</p>`);
  }
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(title)}</title><link rel="stylesheet" href="/admin/styles.css"></head><body><header class="top"><a href="/admin" class="brand">NRS Admin</a><nav><a href="/admin">Registries</a><a href="/admin/batches">Batches</a><a href="/admin/batches/start">Start Batch</a><a href="/admin/references">References</a><a href="/admin/new-registry">New Registry</a><a href="/admin/users">Users</a><a href="/admin/backups">Backups</a><a href="/admin/change-password">Password</a><a href="/nrs/registry/_registries.xml">Public XML</a><a href="/nrs/registry/_registries.json">JSON</a><form method="post" action="/admin/logout"><button class="link-button" type="submit">Logout</button></form></nav></header>${body}</body></html>`;
}

function authPage(title, body) {
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(title)}</title><link rel="stylesheet" href="/admin/styles.css"></head><body>${body}</body></html>`;
}

function redirect(res, location) {
  res.writeHead(303, { Location: location });
  res.end();
}

async function requestBody(req) {
  const chunks = [];
  let length = 0;
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    length += chunk.length;
    if (length > 1024 * 1024) {
      req.resume();
      throw Object.assign(new Error("Form exceeds 1 MiB."), { statusCode: 413 });
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

async function formData(req) {
  return Object.fromEntries(new URLSearchParams(await requestBody(req)));
}

function hashPassword(password, salt = randomBytes(16).toString("hex")) {
  const hash = scryptSync(password, salt, 64).toString("hex");
  return `scrypt:${salt}:${hash}`;
}

function verifyPassword(password, storedHash) {
  const [scheme, salt, expected] = String(storedHash ?? "").split(":");
  if (scheme !== "scrypt" || !salt || !expected) return false;
  const actual = scryptSync(password, salt, 64);
  const expectedBuffer = Buffer.from(expected, "hex");
  return actual.length === expectedBuffer.length && timingSafeEqual(actual, expectedBuffer);
}

function ensureAuthStore(store) {
  if (!Array.isArray(store.users)) store.users = [];
  if (store.users.length) return false;
  const adminPassword = process.env.NRS_BOOTSTRAP_ADMIN_PASSWORD;
  const superuserPassword = process.env.NRS_BOOTSTRAP_SUPERUSER_PASSWORD;
  if (adminPassword?.length < 12 || superuserPassword?.length < 12 || !adminPassword || !superuserPassword || adminPassword === superuserPassword) {
    throw new Error("Set two distinct bootstrap passwords of at least 12 characters to initialize admin access.");
  }
  const createdAt = new Date().toISOString();
  store.users.push(
    {
      username: process.env.NRS_BOOTSTRAP_ADMIN_USER || "admin",
      passwordHash: hashPassword(adminPassword),
      role: "admin",
      active: true,
      createdAt
    },
    {
      username: process.env.NRS_BOOTSTRAP_SUPERUSER_USER || "superuser",
      passwordHash: hashPassword(superuserPassword),
      role: "superuser",
      active: true,
      createdAt
    }
  );
  return true;
}

function parseCookies(req) {
  return Object.fromEntries(String(req.headers.cookie ?? "").split(";").map((cookie) => {
    const [name, ...value] = cookie.trim().split("=");
    return [name, decodeURIComponent(value.join("=") || "")];
  }).filter(([name]) => name));
}

function currentUser(req) {
  const token = parseCookies(req)[SESSION_COOKIE];
  const session = token ? sessions.get(token) : null;
  if (!session) return null;
  if (session.expiresAt <= Date.now()) {
    sessions.delete(token);
    return null;
  }
  session.expiresAt = Date.now() + SESSION_TTL_MS;
  return { username: session.username, role: session.role };
}

function setSessionCookie(res, token) {
  res.setHeader("Set-Cookie", `${SESSION_COOKIE}=${encodeURIComponent(token)}; HttpOnly; SameSite=Lax; Path=/admin; Max-Age=${SESSION_TTL_MS / 1000}`);
}

function clearSessionCookie(res) {
  res.setHeader("Set-Cookie", `${SESSION_COOKIE}=; HttpOnly; SameSite=Lax; Path=/admin; Max-Age=0`);
}

function loginForm(res, message = "") {
  const alert = message ? `<section class="panel danger"><p>${escapeHtml(message)}</p></section>` : "";
  res.end(authPage("NRS Login", `<main class="page narrow login"><h1>NRS Admin</h1><p class="muted">Sign in to maintain registries.</p>${alert}<form method="post" class="form"><label>Username<input name="username" required autocomplete="username"></label><label>Password<input name="password" type="password" required autocomplete="current-password"></label><button class="button primary" type="submit">Sign In</button></form></main>`));
}

async function loginPost(req, res) {
  const peer = req.socket.remoteAddress;
  const client = process.env.NRS_TRUST_LOOPBACK_PROXY === "1" && ["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(peer)
    ? req.headers["x-real-ip"] || peer
    : peer;
  const now = Date.now();
  for (const [key, attempt] of loginAttempts) if (attempt.until <= now) loginAttempts.delete(key);
  const attempt = loginAttempts.get(client) ?? { count: 0, until: now + LOGIN_WINDOW_MS };
  if (attempt.count >= 8 || (!loginAttempts.has(client) && loginAttempts.size >= 4096)) {
    res.statusCode = 429;
    res.setHeader("Retry-After", Math.max(1, Math.ceil((attempt.until - now) / 1000)));
    return loginForm(res, "Too many sign-in attempts. Try again later.");
  }
  attempt.count++;
  loginAttempts.set(client, attempt);
  const store = await loadStore(STORE_FILE);
  let changed;
  try { changed = ensureAuthStore(store); }
  catch (error) {
    console.error(error.message);
    res.statusCode = 503;
    return loginForm(res, "Administrator setup is incomplete.");
  }
  if (changed) await saveStore(store, STORE_FILE);
  const form = await formData(req);
  const user = store.users.find((item) => item.active !== false && item.username === form.username);
  if (!user || !verifyPassword(form.password ?? "", user.passwordHash)) {
    return loginForm(res, "Username or password was not recognized.");
  }
  loginAttempts.delete(client);
  const token = randomBytes(32).toString("base64url");
  sessions.set(token, {
    username: user.username,
    role: user.role,
    expiresAt: Date.now() + SESSION_TTL_MS
  });
  setSessionCookie(res, token);
  redirect(res, "/admin");
}

async function logout(req, res) {
  const token = parseCookies(req)[SESSION_COOKIE];
  if (token) sessions.delete(token);
  clearSessionCookie(res);
  redirect(res, "/admin/login");
}

function requireRole(res, user, role) {
  if (role === "superuser" && user?.role !== "superuser") {
    res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Forbidden");
    return false;
  }
  return true;
}

function activeSuperuserCount(store, excludeUsername = "") {
  return store.users.filter((item) => item.username !== excludeUsername && item.active !== false && item.role === "superuser").length;
}

function purgeUserSessions(username) {
  for (const [token, session] of sessions.entries()) {
    if (session.username === username) sessions.delete(token);
  }
}

function roleOptions(selectedRole) {
  return ["admin", "superuser"].map((role) => `<option value="${role}" ${role === selectedRole ? "selected" : ""}>${role}</option>`).join("");
}

function userByUsername(store, username) {
  return store.users.find((item) => item.username === username);
}

async function changePasswordForm(res, user, message = "", danger = false) {
  const alert = message ? `<section class="panel ${danger ? "danger" : "warn"}"><p>${escapeHtml(message)}</p></section>` : "";
  res.end(page("Change Password", `<main class="page narrow"><h1>Change Password</h1><p class="muted">${escapeHtml(user.username)}</p>${alert}<form method="post" class="form"><label>Current password<input name="currentPassword" type="password" required autocomplete="current-password"></label><label>New password<input name="newPassword" type="password" required autocomplete="new-password" minlength="8"></label><label>Confirm new password<input name="confirmPassword" type="password" required autocomplete="new-password" minlength="8"></label><button class="button primary" type="submit">Change Password</button></form></main>`));
}

async function changePasswordPost(req, res, user) {
  const store = await loadStore(STORE_FILE);
  const form = await formData(req);
  const record = userByUsername(store, user.username);
  if (!record) return redirect(res, "/admin/logout");
  if (!verifyPassword(form.currentPassword ?? "", record.passwordHash)) {
    return changePasswordForm(res, user, "Current password is incorrect.", true);
  }
  if ((form.newPassword ?? "").length < 8) {
    return changePasswordForm(res, user, "New password must be at least 8 characters.", true);
  }
  if (form.newPassword !== form.confirmPassword) {
    return changePasswordForm(res, user, "New passwords do not match.", true);
  }
  record.passwordHash = hashPassword(form.newPassword);
  record.passwordChangedAt = new Date().toISOString();
  await saveStore(store, STORE_FILE);
  res.end(page("Change Password", `<main class="page narrow"><h1>Change Password</h1><section class="panel"><p>Password changed.</p></section><p><a href="/admin">Back to admin</a></p></main>`));
}

async function usersPage(res) {
  const store = await loadStore(STORE_FILE);
  const rows = store.users.map((item) => `<tr><td>${escapeHtml(item.username)}</td><td>${escapeHtml(item.role)}</td><td>${item.active === false ? "Inactive" : "Active"}</td><td>${escapeHtml(item.createdAt ?? "")}</td><td>${escapeHtml(item.passwordChangedAt ?? "")}</td><td><div class="actions"><a class="button" href="/admin/users/${encodeURIComponent(item.username)}/edit">Edit</a><a class="button" href="/admin/users/${encodeURIComponent(item.username)}/password">Reset Password</a><a class="button danger-button" href="/admin/users/${encodeURIComponent(item.username)}/delete">Delete</a></div></td></tr>`).join("");
  res.end(page("Users", `<main class="page"><div class="hero"><div><h1>Users</h1><p class="muted">Manage admin and superuser access.</p></div><a class="button primary" href="/admin/users/new">New User</a></div><div class="table-wrap"><table><thead><tr><th>Username</th><th>Role</th><th>Status</th><th>Created</th><th>Password Changed</th><th>Actions</th></tr></thead><tbody>${rows}</tbody></table></div></main>`));
}

async function newUserForm(res, message = "") {
  const alert = message ? `<section class="panel danger"><p>${escapeHtml(message)}</p></section>` : "";
  res.end(page("New User", `<main class="page narrow"><h1>New User</h1>${alert}<form method="post" class="form"><label>Username<input name="username" required pattern="[A-Za-z0-9_.-]+" autocomplete="off"></label><label>Role<select name="role">${roleOptions("admin")}</select></label><label>Password<input name="password" type="password" required minlength="8" autocomplete="new-password"></label><label>Confirm password<input name="confirmPassword" type="password" required minlength="8" autocomplete="new-password"></label><button class="button primary" type="submit">Create User</button></form></main>`));
}

async function newUserPost(req, res) {
  const store = await loadStore(STORE_FILE);
  const form = await formData(req);
  const username = form.username?.trim() ?? "";
  if (!/^[A-Za-z0-9_.-]+$/.test(username)) return newUserForm(res, "Username contains unsupported characters.");
  if (userByUsername(store, username)) return newUserForm(res, "That username already exists.");
  if (!["admin", "superuser"].includes(form.role)) return newUserForm(res, "Unsupported role.");
  if ((form.password ?? "").length < 8) return newUserForm(res, "Password must be at least 8 characters.");
  if (form.password !== form.confirmPassword) return newUserForm(res, "Passwords do not match.");
  store.users.push({
    username,
    passwordHash: hashPassword(form.password),
    role: form.role,
    active: true,
    createdAt: new Date().toISOString()
  });
  await saveStore(store, STORE_FILE);
  redirect(res, "/admin/users");
}

async function editUserForm(res, username, message = "") {
  const store = await loadStore(STORE_FILE);
  const record = userByUsername(store, username);
  if (!record) return notFound(res);
  const alert = message ? `<section class="panel danger"><p>${escapeHtml(message)}</p></section>` : "";
  res.end(page("Edit User", `<main class="page narrow"><h1>Edit User</h1><p class="muted">${escapeHtml(username)}</p>${alert}<form method="post" class="form"><label>Role<select name="role">${roleOptions(record.role)}</select></label><fieldset class="field-group"><legend>Status</legend><label class="check-row"><input type="radio" name="active" value="true" ${record.active === false ? "" : "checked"}><span>Active</span></label><label class="check-row"><input type="radio" name="active" value="false" ${record.active === false ? "checked" : ""}><span>Inactive</span></label></fieldset><button class="button primary" type="submit">Save User</button></form></main>`));
}

async function editUserPost(req, res, username) {
  const store = await loadStore(STORE_FILE);
  const record = userByUsername(store, username);
  if (!record) return notFound(res);
  const form = await formData(req);
  if (!["admin", "superuser"].includes(form.role)) return editUserForm(res, username, "Unsupported role.");
  const nextActive = form.active !== "false";
  const wouldLoseSuperuser = record.active !== false && record.role === "superuser" && (form.role !== "superuser" || !nextActive);
  if (wouldLoseSuperuser && activeSuperuserCount(store, username) < 1) {
    return editUserForm(res, username, "At least one active superuser is required.");
  }
  record.role = form.role;
  record.active = nextActive;
  record.updatedAt = new Date().toISOString();
  await saveStore(store, STORE_FILE);
  purgeUserSessions(username);
  redirect(res, "/admin/users");
}

async function resetUserPasswordForm(res, username, message = "") {
  const store = await loadStore(STORE_FILE);
  const record = userByUsername(store, username);
  if (!record) return notFound(res);
  const alert = message ? `<section class="panel danger"><p>${escapeHtml(message)}</p></section>` : "";
  res.end(page("Reset Password", `<main class="page narrow"><h1>Reset Password</h1><p class="muted">${escapeHtml(username)}</p>${alert}<form method="post" class="form"><label>New password<input name="password" type="password" required minlength="8" autocomplete="new-password"></label><label>Confirm password<input name="confirmPassword" type="password" required minlength="8" autocomplete="new-password"></label><button class="button primary" type="submit">Reset Password</button></form></main>`));
}

async function resetUserPasswordPost(req, res, username) {
  const store = await loadStore(STORE_FILE);
  const record = userByUsername(store, username);
  if (!record) return notFound(res);
  const form = await formData(req);
  if ((form.password ?? "").length < 8) return resetUserPasswordForm(res, username, "Password must be at least 8 characters.");
  if (form.password !== form.confirmPassword) return resetUserPasswordForm(res, username, "Passwords do not match.");
  record.passwordHash = hashPassword(form.password);
  record.passwordChangedAt = new Date().toISOString();
  await saveStore(store, STORE_FILE);
  purgeUserSessions(username);
  redirect(res, "/admin/users");
}

async function deleteUserForm(res, username, message = "") {
  const store = await loadStore(STORE_FILE);
  const record = userByUsername(store, username);
  if (!record) return notFound(res);
  const alert = message ? `<section class="panel danger"><p>${escapeHtml(message)}</p></section>` : "";
  res.end(page("Delete User", `<main class="page narrow"><h1>Delete User</h1>${alert}<section class="panel danger"><p>Deleting a user permanently removes the account. Type DELETE to confirm.</p></section><form method="post" class="form confirm-form"><label>Username<input value="${escapeHtml(username)}" readonly></label><label>Role<input value="${escapeHtml(record.role)}" readonly></label><label>Status<input value="${record.active === false ? "Inactive" : "Active"}" readonly></label><label>Confirm<input name="confirm" required autocomplete="off"></label><button class="button danger-button" type="submit">Delete User</button></form></main>`));
}

async function deleteUserPost(req, res, username) {
  const store = await loadStore(STORE_FILE);
  const record = userByUsername(store, username);
  if (!record) return notFound(res);
  const form = await formData(req);
  if (form.confirm !== "DELETE") return deleteUserForm(res, username, "Type DELETE to confirm.");
  if (record.active !== false && record.role === "superuser" && activeSuperuserCount(store, username) < 1) {
    return deleteUserForm(res, username, "At least one active superuser is required.");
  }
  store.users = store.users.filter((item) => item.username !== username);
  await saveStore(store, STORE_FILE);
  purgeUserSessions(username);
  redirect(res, "/admin/users");
}

async function backupsPage(res, message = "", danger = false) {
  const backups = await listBackups();
  const alert = message ? `<section class="panel ${danger ? "danger" : "warn"}"><p>${escapeHtml(message)}</p></section>` : "";
  const rows = backups.map((backup) => {
    const manifest = backup.manifest;
    return `<tr><td>${escapeHtml(backup.id)}</td><td>${escapeHtml(manifest.createdAt ?? "")}</td><td>${escapeHtml(String(manifest.registryCount ?? ""))}</td><td>${escapeHtml(String(manifest.publishedCount ?? ""))}</td><td><form method="post" action="/admin/backups/${encodeURIComponent(backup.id)}/restore" class="inline-form"><input name="confirm" placeholder="RESTORE" autocomplete="off"><button class="button danger-button" type="submit">Restore</button></form></td></tr>`;
  }).join("");
  res.end(page("Backups", `<main class="page"><div class="hero"><h1>Backups</h1><form method="post" action="/admin/backups/create"><button class="button" type="submit">Create Local Backup</button></form></div>${alert}${portableBackupControls}<section><h2>Local Backups</h2><div class="table-wrap"><table><thead><tr><th>Backup</th><th>Created</th><th>Registries</th><th>Published</th><th>Restore</th></tr></thead><tbody>${rows || `<tr><td colspan="5">No backups found.</td></tr>`}</tbody></table></div></section></main>`));
}

async function createBackupPost(req, res) {
  const result = await createBackup({ storeFile: STORE_FILE, label: "manual" });
  return backupsPage(res, `Created backup ${result.id}.`);
}

async function restoreBackupPost(req, res, backupId) {
  const form = await formData(req);
  if (form.confirm !== "RESTORE") return backupsPage(res, "Type RESTORE to confirm.", true);
  if (!/^\d{8}T\d{6}Z-[a-z0-9_.-]+$/.test(backupId)) return backupsPage(res, "Invalid backup identifier.", true);
  const result = await restoreBackup(backupId, { storeFile: STORE_FILE });
  return restoreComplete(res, result);
}

function restoreComplete(res, result) {
  sessions.clear();
  clearSessionCookie(res);
  res.end(authPage("Restore Complete", `<main class="page narrow"><h1>Restore Complete</h1><section class="panel"><p>Restored from ${escapeHtml(result.restoredFrom)}.</p><p>Pre-restore safety backup: ${escapeHtml(result.safetyBackup.id)}.</p></section><p><a href="/admin/login">Sign in again</a></p></main>`));
}

async function restorePortableBackup(req, res, fromS3) {
  try {
    const form = fromS3 ? await formData(req) : null;
    if (fromS3 && form.confirm !== "RESTORE") throw new Error("Missing restore confirmation.");
    const contents = fromS3 ? await readS3Backup(form.key ?? "") : await readBackupUpload(req);
    const result = await restoreStore(contents, { storeFile: STORE_FILE });
    return restoreComplete(res, { ...result, restoredFrom: fromS3 ? form.key : "Uploaded JSON backup" });
  } catch (error) {
    console.error("Portable backup restore failed", error.message);
    const message = "Restore failed. Check the selected backup and type RESTORE to confirm.";
    res.statusCode = 400;
    if (fromS3) return res.end(page("S3 Backups", await renderS3Backups(message)));
    return backupsPage(res, message, true);
  }
}

function pendingBatches(store) {
  return store.batches.filter((batch) => batch.status === "draft");
}

function activeBatch(store) {
  return store.batches.find((batch) => batch.id === store.activeBatchId && batch.status === "draft" && batch.kind === "batch") ?? null;
}

function batchChanges(batch) {
  return ["batch", "compound"].includes(batch.kind) ? (batch.changes ?? []) : [batch];
}

function changeTarget(change) {
  return change.token ?? change.registry?.token ?? change.targetToken ?? "";
}

function affectedTokens(batch) {
  return [...new Set(batchChanges(batch).map(changeTarget).filter(Boolean))];
}

function publishRedirectToken(batch) {
  const firstToken = affectedTokens(batch)[0] ?? batch.targetToken ?? "_registries";
  return batchChanges(batch).some((change) => change.kind === "delete-registry" && change.token === firstToken) ? "_registries" : firstToken;
}

function changeLabel(change) {
  if (change.kind === "add-row") return `Add row to ${change.token}`;
  if (change.kind === "add-column") return `Add column ${change.columnName} to ${change.token}`;
  if (change.kind === "create-registry") return `Create registry ${change.registry?.token ?? ""}`;
  if (change.kind === "update-row") return `Update row ${change.rowIndex + 1} in ${change.token}`;
  if (change.kind === "delete-row") return `Delete row ${change.rowIndex + 1} from ${change.token}`;
  if (change.kind === "rename-column") return `Rename column ${change.oldName} in ${change.token}`;
  if (change.kind === "delete-column") return `Delete column ${change.columnName} from ${change.token}`;
  if (change.kind === "delete-registry") return `Delete registry ${change.token}`;
  return "Change";
}

function batchTitle(batch) {
  if (batch.kind === "batch") return batch.title ?? `Batch ${batch.id}`;
  if (batch.kind === "compound") return batch.title ?? `Batch ${batch.id}`;
  if (batch.kind === "add-row") return `Add row to ${batch.token}`;
  if (batch.kind === "add-column") return `Add column ${batch.columnName} to ${batch.token}`;
  if (batch.kind === "create-registry") return `Create registry ${batch.registry?.token ?? ""}`;
  if (batch.kind === "delete-registry") return `Delete registry ${batch.token}`;
  return `Batch ${batch.id}`;
}

function nextChangeId(batch) {
  batch.nextChangeId = (batch.nextChangeId ?? 1) + 1;
  return batch.nextChangeId - 1;
}

function createBatch(store, title, changes = []) {
  const batch = {
    id: store.nextBatchId++,
    kind: "batch",
    title,
    targetToken: changeTarget(changes.at(-1) ?? {}),
    status: "draft",
    createdAt: new Date().toISOString(),
    nextChangeId: 1,
    changes: []
  };
  for (const change of changes) {
    batch.changes.push({ changeId: nextChangeId(batch), ...change });
  }
  store.batches.push(batch);
  return batch;
}

function stageChange(store, change, fallbackTitle) {
  const batch = activeBatch(store) ?? createBatch(store, fallbackTitle, []);
  batch.changes.push({ changeId: nextChangeId(batch), ...change });
  batch.targetToken = changeTarget(change) || batch.targetToken || "";
  return batch;
}

function staleForm(res, token) {
  res.statusCode = 409;
  return res.end(page("Registry changed", `<main class="page"><h1>Registry changed</h1><p>Open a fresh form before staging this edit.</p><a href="/admin/registry/${encodeURIComponent(token)}">Back to registry</a></main>`));
}

function referenceDatalist(store) {
  const options = referenceEntries(store)
    .filter((reference) => reference.id)
    .map((reference) => `<option value="${escapeHtml(reference.id)}">${escapeHtml(reference.description || reference.url)}</option>`)
    .join("");
  return `<datalist id="reference-values">${options}</datalist>`;
}

function referenceInput(store, column, value = "") {
  if (column.name === "Reference") {
    return `<input name="${escapeHtml(column.name)}" value="${escapeHtml(value)}" autocomplete="off" list="reference-values">`;
  }
  return `<input name="${escapeHtml(column.name)}" value="${escapeHtml(value)}" autocomplete="off">`;
}

function todayUs() {
  const [year, month, day] = todayIso().split("-");
  return `${month}/${day}/${year}`;
}

function applyBatchToStore(store, batch) {
  const working = clone(store);
  if (batch.kind === "batch" || batch.kind === "compound") {
    for (const change of batch.changes ?? []) {
      const applied = applyBatchToStore(working, change);
      working.registries = applied.registries;
    }
    return working;
  }
  if (batch.kind === "add-row") {
    const registry = registryByToken(working, batch.token);
    if (!registry) throw new Error(`Unknown registry ${batch.token}`);
    registry.rows.push(batch.row);
    registry.lastUpdated = todayIso();
  }
  if (batch.kind === "add-column") {
    const registry = registryByToken(working, batch.token);
    if (!registry) throw new Error(`Unknown registry ${batch.token}`);
    requireUnchangedDraft(registry, batch);
    if (registry.columns.some((column) => column.name === batch.columnName)) {
      throw new Error(`Column already exists: ${batch.columnName}`);
    }
    registry.columns.push({ name: batch.columnName, required: false, type: "string" });
    for (const [index, row] of registry.rows.entries()) {
      row[batch.columnName] = batch.columnValues?.[index] ?? "";
    }
    registry.lastUpdated = todayIso();
  }
  if (batch.kind === "create-registry") {
    if (registryByToken(working, batch.registry.token)) {
      throw new Error(`Registry already exists: ${batch.registry.token}`);
    }
    working.registries.push(batch.registry);
  }
  if (batch.kind === "update-row") {
    const registry = registryByToken(working, batch.token);
    if (!registry) throw new Error(`Unknown registry ${batch.token}`);
    if (!registry.rows[batch.rowIndex]) throw new Error(`Unknown row ${batch.rowIndex + 1}`);
    requireUnchangedDraft(registry, batch);
    registry.rows[batch.rowIndex] = Object.fromEntries(registry.columns.map((column) => {
      const current = registry.rows[batch.rowIndex][column.name] ?? "";
      return [column.name, column.name === "Date" ? current : (batch.row[column.name] ?? "")];
    }));
    registry.lastUpdated = todayIso();
  }
  if (batch.kind === "delete-row") {
    const registry = registryByToken(working, batch.token);
    if (!registry) throw new Error(`Unknown registry ${batch.token}`);
    if (!registry.rows[batch.rowIndex]) throw new Error(`Unknown row ${batch.rowIndex + 1}`);
    requireUnchangedDraft(registry, batch);
    registry.rows.splice(batch.rowIndex, 1);
    registry.lastUpdated = todayIso();
  }
  if (batch.kind === "rename-column") {
    const registry = registryByToken(working, batch.token);
    if (!registry) throw new Error(`Unknown registry ${batch.token}`);
    const column = registry.columns.find((item) => item.name === batch.oldName);
    if (!column) throw new Error(`Unknown column ${batch.oldName}`);
    if (registry.columns.some((item) => item.name === batch.newName)) throw new Error(`Column already exists: ${batch.newName}`);
    column.name = batch.newName;
    for (const row of registry.rows) {
      row[batch.newName] = row[batch.oldName] ?? "";
      delete row[batch.oldName];
    }
    registry.lastUpdated = todayIso();
  }
  if (batch.kind === "delete-column") {
    const registry = registryByToken(working, batch.token);
    if (!registry) throw new Error(`Unknown registry ${batch.token}`);
    const index = registry.columns.findIndex((item) => item.name === batch.columnName);
    if (index === -1) throw new Error(`Unknown column ${batch.columnName}`);
    registry.columns.splice(index, 1);
    for (const row of registry.rows) delete row[batch.columnName];
    registry.lastUpdated = todayIso();
  }
  if (batch.kind === "delete-registry") {
    if (batch.token === "_registries") throw new Error("_registries cannot be deleted");
    const index = working.registries.findIndex((registry) => registry.token === batch.token);
    if (index === -1) throw new Error(`Unknown registry ${batch.token}`);
    working.registries.splice(index, 1);
    const root = registryByToken(working, "_registries");
    if (root) root.lastUpdated = todayIso();
  }
  return working;
}

function validateBatch(store, batch) {
  const errors = [];
  const warnings = [];
  try {
    const preview = applyBatchToStore(store, batch);
    if (batch.kind === "add-row") {
      const registry = registryByToken(preview, batch.token);
      for (const column of registry.columns) {
        if (column.required && !batch.row[column.name]) errors.push(`Required value missing for ${column.name}.`);
      }
      if (batch.row.Reference && !referenceEntries(store).some((reference) => reference.id === batch.row.Reference)) {
        warnings.push(`Reference "${batch.row.Reference}" does not exist in _references.`);
      }
    }
    if (batch.kind === "create-registry") {
      if (!/^[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(batch.registry.token)) errors.push("Registry token contains unsupported characters.");
      if (!batch.registry.columns.length) errors.push("New registry must have at least one column.");
      if (batch.registry.parentRegistry) {
        const parent = registryByToken(store, batch.registry.parentRegistry);
        if (!parent) {
          errors.push(`Parent registry "${batch.registry.parentRegistry}" does not exist.`);
        } else if (!parentHasLikelyChildRow(parent, batch.registry.token)) {
          const key = childKey(parent.token, batch.registry.token);
          warnings.push(`Parent registry "${parent.token}" does not appear to contain a row for "${key}" or "${registryUrnFromToken(batch.registry.token)}". Consider adding the parent row in the same release.`);
        }
      }
    }
    if (batch.kind === "update-row") {
      const registry = registryByToken(store, batch.token);
      if (!registry?.rows[batch.rowIndex]) errors.push(`Unknown row ${batch.rowIndex + 1}.`);
      if (batch.row.Reference && !referenceEntries(store).some((reference) => reference.id === batch.row.Reference)) {
        warnings.push(`Reference "${batch.row.Reference}" does not exist in _references.`);
      }
    }
    if (batch.kind === "rename-column") {
      if (!/^[A-Za-z_][A-Za-z0-9_.-]*$/.test(batch.newName)) errors.push("Column element name contains unsupported characters.");
    }
    if (batch.kind === "delete-column") {
      warnings.push(`Deleting column "${batch.columnName}" changes the XML schema for ${batch.token}.`);
    }
    if (batch.kind === "delete-registry") {
      const registry = registryByToken(store, batch.token);
      if (!registry) errors.push(`Unknown registry ${batch.token}.`);
      if (registry?.system) errors.push(`System registry ${batch.token} cannot be deleted.`);
      const children = childRegistries(store, batch.token);
      if (children.length) errors.push(`Registry ${batch.token} has ${children.length} child registries. Delete or re-parent them first.`);
      warnings.push(`Deleting registry "${batch.token}" removes its public XML, XSD, XSL, JSON, and HTML artifacts on publish.`);
    }
    if (batch.kind === "batch" || batch.kind === "compound") {
      let runningStore = clone(store);
      for (const change of batch.changes ?? []) {
        const result = validateBatch(runningStore, change);
        errors.push(...result.errors);
        warnings.push(...result.warnings);
        if (!result.errors.length) runningStore = applyBatchToStore(runningStore, change);
      }
    }
  } catch (error) {
    errors.push(error.message);
  }
  return { errors, warnings };
}

function registryTable(registry, limit = 200, options = {}) {
  const actionHeader = options.superuserActions ? "<th>Actions</th>" : "";
  const headers = registry.columns.map((column) => `<th>${escapeHtml(column.name)}</th>`).join("") + actionHeader;
  const rows = registry.rows.slice(0, limit).map((row, index) => {
    const cells = registry.columns.map((column) => `<td>${escapeHtml(row[column.name] ?? "")}</td>`).join("");
    const actions = options.superuserActions
      ? `<td><div class="actions"><a class="button" href="/admin/registry/${encodeURIComponent(registry.token)}/row/${index}/edit">Edit</a><a class="button danger-button" href="/admin/registry/${encodeURIComponent(registry.token)}/row/${index}/delete">Delete</a></div></td>`
      : "";
    return `<tr>${cells}${actions}</tr>`;
  }).join("");
  const note = registry.rows.length > limit ? `<p class="muted">Showing first ${limit} of ${registry.rows.length} rows.</p>` : "";
  return `${note}<div class="table-wrap"><table><thead><tr>${headers}</tr></thead><tbody>${rows}</tbody></table></div>`;
}

async function adminHome(res) {
  const store = await loadStore(STORE_FILE);
  const pending = pendingBatches(store);
  const rows = store.registries.map((registry) => `<tr><td><a href="/admin/registry/${encodeURIComponent(registry.token)}">${escapeHtml(registry.token)}</a></td><td>${escapeHtml(registry.title)}</td><td>${registry.published ? "Published" : "Internal"}</td><td>${registry.rows.length}</td><td>${escapeHtml(registry.lastUpdated)}</td></tr>`).join("");
  const batchList = pending.length ? `<section><h2>Draft Changes</h2><div class="list">${pending.map((batch) => `<a class="item" href="/admin/batch/${batch.id}"><strong>${escapeHtml(batchTitle(batch))}</strong><span>${escapeHtml(batch.createdAt)}</span></a>`).join("")}</div></section>` : "";
  res.end(page("NRS Admin", `<main class="page"><div class="hero"><div><h1>NRS Registries</h1><p class="muted">${store.registries.length} registries - ${store.registries.filter((r) => r.published).length} published</p></div><div class="actions"><a class="button" href="/admin/batches">Batches</a><a class="button primary" href="/admin/new-registry">New Registry</a></div></div>${batchList}<section><h2>Registries</h2><div class="table-wrap"><table><thead><tr><th>Token</th><th>Title</th><th>Status</th><th>Rows</th><th>Last Updated</th></tr></thead><tbody>${rows}</tbody></table></div></section></main>`));
}

async function registryDetail(res, token, user) {
  const store = await loadStore(STORE_FILE);
  if (token === "_registries") generateRootRegistries(store);
  const registry = registryByToken(store, token);
  if (!registry) return notFound(res);
  const children = childRegistries(store, registry.token);
  const childList = children.length
    ? `<section><h2>Child Registries</h2><div class="list">${children.map((child) => `<a class="item" href="/admin/registry/${encodeURIComponent(child.token)}"><strong>${escapeHtml(child.token)}</strong><span>${escapeHtml(child.title)}</span></a>`).join("")}</div></section>`
    : "";
  const parent = registry.parentRegistry
    ? `<a href="/admin/registry/${encodeURIComponent(registry.parentRegistry)}">${escapeHtml(registry.parentRegistry)}</a>`
    : "(None)";
  const columnTools = user?.role === "superuser"
    ? `<section><h2>Columns</h2><div class="table-wrap"><table><thead><tr><th>Name</th><th>Actions</th></tr></thead><tbody>${registry.columns.map((column) => `<tr><td>${escapeHtml(column.name)}</td><td><div class="actions"><a class="button" href="/admin/registry/${encodeURIComponent(token)}/column/${encodeURIComponent(column.name)}/edit">Rename</a><a class="button danger-button" href="/admin/registry/${encodeURIComponent(token)}/column/${encodeURIComponent(column.name)}/delete">Delete</a></div></td></tr>`).join("")}</tbody></table></div></section>`
    : "";
  const deleteRegistry = user?.role === "superuser" && !registry.system
    ? `<a class="button danger-button" href="/admin/registry/${encodeURIComponent(token)}/delete">Delete Registry</a>`
    : "";
  res.end(page(registry.title, `<main class="page"><div class="hero"><div><h1>${escapeHtml(registry.title)}</h1><p class="muted">${escapeHtml(registry.token)} - ${registry.rows.length} rows - ${registry.published ? "Published" : "Internal"}</p></div><div class="actions"><a class="button primary" href="/admin/registry/${encodeURIComponent(token)}/add-row">Add Row</a><a class="button" href="/admin/registry/${encodeURIComponent(token)}/add-column">Add Column</a><a class="button" href="/nrs/registry/${encodeURIComponent(token)}.xml?download">XML</a><a class="button" href="/nrs/registry/${encodeURIComponent(token)}.json">JSON</a><a class="button" href="/nrs/registry/${encodeURIComponent(token)}.html">View</a>${deleteRegistry}</div></div><section class="meta-grid"><div><span>Created</span><strong>${escapeHtml(registry.created)}</strong></div><div><span>Last Updated</span><strong>${escapeHtml(registry.lastUpdated)}</strong></div><div><span>Policy</span><strong>${escapeHtml(registry.managementPolicy || "(None)")}</strong></div><div><span>Parent</span><strong>${parent}</strong></div></section>${childList}<section><h2>Description</h2><p>${escapeHtml(registry.description)}</p></section>${columnTools}<section><h2>Rows</h2>${registryTable(registry, 200, { superuserActions: user?.role === "superuser" })}</section></main>`));
}

async function addRowForm(res, token) {
  const store = await loadStore(STORE_FILE);
  const registry = registryByToken(store, token);
  if (!registry) return notFound(res);
  const inputs = registry.columns
    .filter((column) => column.name !== "Date")
    .map((column) => `<label>${escapeHtml(column.name)}${referenceInput(store, column)}</label>`)
    .join("");
  const dateNote = registry.columns.some((column) => column.name === "Date")
    ? `<p class="muted">Date will be generated automatically as ${todayUs()}.</p>`
    : "";
  res.end(page(`Add Row: ${registry.title}`, `<main class="page narrow"><h1>Add Row</h1><p class="muted">${escapeHtml(registry.title)}</p>${dateNote}<form method="post" class="form">${inputs}${referenceDatalist(store)}<button class="button primary" type="submit">Preview Row</button></form></main>`));
}

async function addRowPost(req, res, token) {
  const store = await loadStore(STORE_FILE);
  const registry = registryByToken(store, token);
  if (!registry) return notFound(res);
  const form = await formData(req);
  const row = Object.fromEntries(registry.columns.map((column) => [column.name, column.name === "Date" ? todayUs() : (form[column.name] ?? "")]));
  const batch = stageChange(store, { kind: "add-row", token, row }, `Add row to ${token}`);
  await saveStore(store, STORE_FILE);
  redirect(res, `/admin/batch/${batch.id}`);
}

async function editPublishedRowForm(res, token, rowIndex) {
  const store = await loadStore(STORE_FILE);
  const registry = registryByToken(store, token);
  if (!registry?.rows[rowIndex]) return notFound(res);
  const row = registry.rows[rowIndex];
  const inputs = registry.columns
    .filter((column) => column.name !== "Date")
    .map((column) => `<label>${escapeHtml(column.name)}${referenceInput(store, column, row[column.name] ?? "")}</label>`)
    .join("");
  const dateNote = registry.columns.some((column) => column.name === "Date")
    ? `<p class="muted">Date is preserved as ${escapeHtml(row.Date ?? "")}.</p>`
    : "";
  res.end(page("Edit Published Row", `<main class="page narrow"><h1>Edit Published Row</h1><p class="muted">${escapeHtml(registry.title)} row ${rowIndex + 1}. This will be staged into a batch.</p>${dateNote}<form method="post" class="form"><input type="hidden" name="nrs:expected" value="${editFingerprint(registry, rowIndex)}">${inputs}${referenceDatalist(store)}<button class="button primary" type="submit">Stage Row Update</button></form></main>`));
}

async function editPublishedRowPost(req, res, token, rowIndex) {
  const store = await loadStore(STORE_FILE);
  const registry = registryByToken(store, token);
  if (!registry?.rows[rowIndex]) return notFound(res);
  const form = await formData(req);
  const expected = editFingerprint(registry, rowIndex);
  if (form["nrs:expected"] !== expected) return staleForm(res, token);
  const row = Object.fromEntries(registry.columns.map((column) => [column.name, column.name === "Date" ? (registry.rows[rowIndex][column.name] ?? "") : (form[column.name] ?? "")]));
  const batch = stageChange(store, { kind: "update-row", token, rowIndex, row, expected }, `Update row ${rowIndex + 1} in ${token}`);
  await saveStore(store, STORE_FILE);
  redirect(res, `/admin/batch/${batch.id}`);
}

async function deletePublishedRowForm(res, token, rowIndex) {
  const store = await loadStore(STORE_FILE);
  const registry = registryByToken(store, token);
  if (!registry?.rows[rowIndex]) return notFound(res);
  const row = registry.rows[rowIndex];
  const summary = registry.columns.map((column) => `<tr><th>${escapeHtml(column.name)}</th><td>${escapeHtml(row[column.name] ?? "")}</td></tr>`).join("");
  res.end(page("Delete Published Row", `<main class="page narrow"><h1>Delete Published Row</h1><section class="panel danger"><p>This stages a row deletion for publish. Type DELETE to confirm.</p></section><div class="table-wrap"><table><tbody>${summary}</tbody></table></div><form method="post" class="form confirm-form"><input type="hidden" name="nrs:expected" value="${editFingerprint(registry, rowIndex)}"><label>Confirm<input name="confirm" required autocomplete="off"></label><button class="button danger-button" type="submit">Stage Row Deletion</button></form></main>`));
}

async function deletePublishedRowPost(req, res, token, rowIndex) {
  const store = await loadStore(STORE_FILE);
  const registry = registryByToken(store, token);
  if (!registry?.rows[rowIndex]) return notFound(res);
  const form = await formData(req);
  if (form.confirm !== "DELETE") return redirect(res, `/admin/registry/${encodeURIComponent(token)}/row/${rowIndex}/delete`);
  const expected = editFingerprint(registry, rowIndex);
  if (form["nrs:expected"] !== expected) return staleForm(res, token);
  const batch = stageChange(store, { kind: "delete-row", token, rowIndex, expected }, `Delete row ${rowIndex + 1} from ${token}`);
  await saveStore(store, STORE_FILE);
  redirect(res, `/admin/batch/${batch.id}`);
}

async function addColumnForm(res, token) {
  const store = await loadStore(STORE_FILE);
  const registry = registryByToken(store, token);
  if (!registry) return notFound(res);
  const rowInputs = registry.rows.map((row, index) => {
    const label = row.Value || row.Name || row.Id || row.StatusCode || `Row ${index + 1}`;
    return `<label>${escapeHtml(label)}<input name="row_${index}" autocomplete="off"></label>`;
  }).join("");
  res.end(page(`Add Column: ${registry.title}`, `<main class="page narrow"><h1>Add Column</h1><p class="muted">${escapeHtml(registry.title)}</p><form method="post" class="form"><input type="hidden" name="nrs:expected" value="${editFingerprint(registry)}"><label>Column element name <span class="hint">XML element name only, for example Value or Reference. Do not enter a namespace or URN.</span><input name="columnName" required pattern="[A-Za-z_][A-Za-z0-9_.-]*"></label><h2>Values For Existing Rows</h2>${rowInputs}<button class="button primary" type="submit">Preview Column</button></form></main>`));
}

async function addColumnPost(req, res, token) {
  const store = await loadStore(STORE_FILE);
  const registry = registryByToken(store, token);
  if (!registry) return notFound(res);
  const form = await formData(req);
  const expected = editFingerprint(registry);
  if (form["nrs:expected"] !== expected) return staleForm(res, token);
  const batch = stageChange(store, {
    kind: "add-column",
    token,
    columnName: form.columnName,
    columnValues: registry.rows.map((_, index) => form[`row_${index}`] ?? ""),
    expected
  }, `Add column ${form.columnName} to ${token}`);
  await saveStore(store, STORE_FILE);
  redirect(res, `/admin/batch/${batch.id}`);
}

async function renameColumnForm(res, token, columnName) {
  const store = await loadStore(STORE_FILE);
  const registry = registryByToken(store, token);
  if (!registry?.columns.some((column) => column.name === columnName)) return notFound(res);
  res.end(page("Rename Column", `<main class="page narrow"><h1>Rename Column</h1><p class="muted">${escapeHtml(registry.title)}: ${escapeHtml(columnName)}</p><form method="post" class="form"><label>New XML element name<input name="newName" required pattern="[A-Za-z_][A-Za-z0-9_.-]*" value="${escapeHtml(columnName)}"></label><button class="button primary" type="submit">Stage Column Rename</button></form></main>`));
}

async function renameColumnPost(req, res, token, columnName) {
  const store = await loadStore(STORE_FILE);
  const registry = registryByToken(store, token);
  if (!registry?.columns.some((column) => column.name === columnName)) return notFound(res);
  const form = await formData(req);
  const newName = form.newName?.trim() ?? "";
  const batch = stageChange(store, { kind: "rename-column", token, oldName: columnName, newName }, `Rename column ${columnName} in ${token}`);
  await saveStore(store, STORE_FILE);
  redirect(res, `/admin/batch/${batch.id}`);
}

async function deleteColumnForm(res, token, columnName) {
  const store = await loadStore(STORE_FILE);
  const registry = registryByToken(store, token);
  if (!registry?.columns.some((column) => column.name === columnName)) return notFound(res);
  res.end(page("Delete Column", `<main class="page narrow"><h1>Delete Column</h1><section class="panel danger"><p>Deleting a column changes the XML schema and removes the value from every row. Type DELETE to confirm.</p></section><form method="post" class="form confirm-form"><label>Registry<input value="${escapeHtml(token)}" readonly></label><label>Column<input value="${escapeHtml(columnName)}" readonly></label><label>Confirm<input name="confirm" required autocomplete="off"></label><button class="button danger-button" type="submit">Stage Column Deletion</button></form></main>`));
}

async function deleteColumnPost(req, res, token, columnName) {
  const store = await loadStore(STORE_FILE);
  const registry = registryByToken(store, token);
  if (!registry?.columns.some((column) => column.name === columnName)) return notFound(res);
  const form = await formData(req);
  if (form.confirm !== "DELETE") return redirect(res, `/admin/registry/${encodeURIComponent(token)}/column/${encodeURIComponent(columnName)}/delete`);
  const batch = stageChange(store, { kind: "delete-column", token, columnName }, `Delete column ${columnName} from ${token}`);
  await saveStore(store, STORE_FILE);
  redirect(res, `/admin/batch/${batch.id}`);
}

async function deleteRegistryForm(res, token) {
  const store = await loadStore(STORE_FILE);
  const registry = registryByToken(store, token);
  if (!registry) return notFound(res);
  if (registry.system) {
    return res.end(page("Delete Registry", `<main class="page narrow"><h1>Delete Registry</h1><section class="panel danger"><p>System registry ${escapeHtml(token)} cannot be deleted.</p></section></main>`));
  }
  const children = childRegistries(store, token);
  const childWarning = children.length
    ? `<section class="panel danger"><p>This registry has child registries and cannot be deleted until they are deleted or re-parented.</p><ul>${children.map((child) => `<li><a href="/admin/registry/${encodeURIComponent(child.token)}">${escapeHtml(child.token)}</a></li>`).join("")}</ul></section>`
    : "";
  const disabled = children.length ? "disabled" : "";
  res.end(page("Delete Registry", `<main class="page narrow"><h1>Delete Registry</h1>${childWarning}<section class="panel danger"><p>Deleting a registry stages removal of the registry and its public artifacts. Type DELETE to confirm.</p></section><form method="post" class="form confirm-form"><label>Registry<input value="${escapeHtml(token)}" readonly></label><label>Title<input value="${escapeHtml(registry.title)}" readonly></label><label>Rows<input value="${registry.rows.length}" readonly></label><label>Confirm<input name="confirm" required autocomplete="off" ${disabled}></label><button class="button danger-button" type="submit" ${disabled}>Stage Registry Deletion</button></form></main>`));
}

async function deleteRegistryPost(req, res, token) {
  const store = await loadStore(STORE_FILE);
  const registry = registryByToken(store, token);
  if (!registry) return notFound(res);
  if (registry.system) return redirect(res, `/admin/registry/${encodeURIComponent(token)}`);
  const form = await formData(req);
  if (form.confirm !== "DELETE") return redirect(res, `/admin/registry/${encodeURIComponent(token)}/delete`);
  const batch = stageChange(store, { kind: "delete-registry", token }, `Delete registry ${token}`);
  await saveStore(store, STORE_FILE);
  redirect(res, `/admin/batch/${batch.id}`);
}

async function newRegistryForm(res) {
  const store = await loadStore(STORE_FILE);
  const policyOptions = policyValues(store).map((policy) => `<option value="${escapeHtml(policy)}">${escapeHtml(policy)}</option>`).join("");
  const parentOptions = store.registries
    .filter((registry) => registry.token !== "_registries")
    .map((registry) => `<option value="${escapeHtml(registry.token)}">${escapeHtml(registry.token)}</option>`)
    .join("");
  res.end(page("New Registry", `<main class="page narrow"><h1>New Registry</h1><form method="post" class="form"><label>Token<input name="token" required pattern="[A-Za-z0-9][A-Za-z0-9_.-]*"></label><label>Title<input name="title" required></label><label>Parent Registry<select name="parentRegistry"><option value="">None</option>${parentOptions}</select></label><label class="check-row"><input type="checkbox" name="addParentRow" checked><span>Add matching row to parent registry in the same batch</span></label><label>Management Policy<select name="managementPolicy"><option value=""></option>${policyOptions}</select></label><label>Description<textarea name="description" required></textarea></label><label>Notes<textarea name="notes"></textarea></label><label>Columns <span class="hint">Comma-separated XML element names. Date will be added automatically if omitted.</span><input name="columns" required placeholder="Value,Description,Reference,Date"></label><fieldset class="field-group"><legend>Visibility after publish</legend><label class="check-row"><input type="radio" name="visibility" value="public" checked><span>Public registry: include in _registries and serve public XML</span></label><label class="check-row"><input type="radio" name="visibility" value="internal"><span>Internal registry: keep unpublished, like support registries</span></label></fieldset><button class="button primary" type="submit">Preview Registry</button></form></main>`));
}

async function newRegistryPost(req, res) {
  const store = await loadStore(STORE_FILE);
  const form = await formData(req);
  const token = form.token.trim();
  const columnNames = form.columns.split(",").map((name) => name.trim()).filter(Boolean);
  if (!columnNames.includes("Date")) columnNames.push("Date");
  const columns = columnNames.map((name) => ({ name, required: false, type: "string" }));
  const registry = {
    token,
    title: form.title.trim(),
    created: todayIso(),
    lastUpdated: todayIso(),
    parentRegistry: form.parentRegistry?.trim() ?? "",
    managementPolicy: form.managementPolicy?.trim() ?? "",
    description: form.description.trim(),
    notes: form.notes?.trim() ?? "",
    published: form.visibility !== "internal",
    system: false,
    namespace: `urn:nena:xml:namespace:nrs.${token}`,
    stylesheet: `${token}.xsl`,
    columns,
    rows: []
  };
  let changes = [{
    kind: "create-registry",
    registry
  }];
  if (registry.parentRegistry && form.addParentRow === "on") {
    const parent = registryByToken(store, registry.parentRegistry);
    if (parent) {
      const key = childKey(parent.token, registry.token);
      const urn = registryUrnFromToken(registry.token);
      const parentRow = Object.fromEntries(parent.columns.map((column) => {
        if (column.name === "Date") return [column.name, todayUs()];
        if (["Value", "Name", "Id"].includes(column.name)) return [column.name, key];
        if (["Description", "Purpose"].includes(column.name)) return [column.name, registry.description || registry.title];
        if (column.name === "Reference") return [column.name, urn];
        return [column.name, ""];
      }));
      changes = [
        { kind: "add-row", token: parent.token, row: parentRow },
        { kind: "create-registry", registry }
      ];
    }
  }
  const batch = activeBatch(store) ?? createBatch(store, `Create ${registry.token}`, []);
  for (const change of changes) {
    batch.changes.push({ changeId: nextChangeId(batch), ...change });
  }
  batch.targetToken = registry.token;
  await saveStore(store, STORE_FILE);
  redirect(res, `/admin/batch/${batch.id}`);
}

async function referencesPage(res) {
  const store = await loadStore(STORE_FILE);
  const refs = referenceEntries(store);
  const rows = refs.map((reference) => `<tr><td>${escapeHtml(reference.id)}</td><td>${reference.url ? `<a href="${escapeHtml(reference.url)}" target="_blank">${escapeHtml(reference.url)}</a>` : ""}</td><td>${escapeHtml(reference.description)}</td></tr>`).join("");
  res.end(page("References", `<main class="page"><div class="hero"><div><h1>References</h1><p class="muted">${refs.length} reference mappings from _references.</p></div><a class="button primary" href="/admin/references/add">Add Reference</a></div><div class="table-wrap"><table><thead><tr><th>Id</th><th>URL</th><th>Description</th></tr></thead><tbody>${rows}</tbody></table></div></main>`));
}

async function addReferenceForm(res) {
  res.end(page("Add Reference", `<main class="page narrow"><h1>Add Reference</h1><form method="post" class="form"><label>Id<input name="Id" required autocomplete="off"></label><label>URL<input name="URL" autocomplete="off"></label><label>Description<textarea name="Description" required></textarea></label><button class="button primary" type="submit">Preview Reference</button></form></main>`));
}

async function addReferencePost(req, res) {
  const store = await loadStore(STORE_FILE);
  const form = await formData(req);
  const registry = registryByToken(store, "_references");
  if (!registry) return notFound(res);
  const row = Object.fromEntries(registry.columns.map((column) => [column.name, form[column.name] ?? ""]));
  const batch = stageChange(store, { kind: "add-row", token: "_references", row }, "Add reference");
  await saveStore(store, STORE_FILE);
  redirect(res, `/admin/batch/${batch.id}`);
}

async function startBatchForm(res) {
  res.end(page("Start Batch", `<main class="page narrow"><h1>Start Batch</h1><p class="muted">Start a draft batch when several changes should publish together. Single-row adds can still be done directly without starting here.</p><form method="post" class="form"><label>Batch name<input name="title" required value="Registry update"></label><button class="button primary" type="submit">Start Batch</button></form></main>`));
}

async function startBatchPost(req, res) {
  const store = await loadStore(STORE_FILE);
  const form = await formData(req);
  const batch = createBatch(store, form.title?.trim() || "Registry update");
  store.activeBatchId = batch.id;
  await saveStore(store, STORE_FILE);
  redirect(res, `/admin/batch/${batch.id}`);
}

async function activateBatch(req, res, id) {
  const store = await loadStore(STORE_FILE);
  const batch = store.batches.find((item) => item.id === id);
  if (!batch || batch.status !== "draft") return redirect(res, "/admin/batches");
  if (batch.kind !== "batch") {
    const replacement = createBatch(store, batchTitle(batch), batchChanges(batch).map((change) => {
      const { status, createdAt, id: _id, ...rest } = change;
      return rest;
    }));
    batch.status = "canceled";
    batch.canceledAt = new Date().toISOString();
    store.activeBatchId = replacement.id;
    await saveStore(store, STORE_FILE);
    return redirect(res, `/admin/batch/${replacement.id}`);
  }
  store.activeBatchId = batch.id;
  await saveStore(store, STORE_FILE);
  redirect(res, `/admin/batch/${batch.id}`);
}

async function clearActiveBatch(req, res) {
  const store = await loadStore(STORE_FILE);
  store.activeBatchId = null;
  await saveStore(store, STORE_FILE);
  redirect(res, "/admin/batches");
}

async function batchPreview(res, id) {
  const store = await loadStore(STORE_FILE);
  const batch = store.batches.find((item) => item.id === id);
  if (!batch) return notFound(res);
  if (batch.status !== "draft") {
    return res.end(page(`Batch ${id}`, `<main class="page"><h1>${escapeHtml(batchTitle(batch))}</h1><p class="muted">Status: ${escapeHtml(batch.status)}</p><p><a href="/admin/batches">Back to batches</a></p></main>`));
  }
  const validation = validateBatch(store, batch);
  const previewStore = validation.errors.length ? null : applyBatchToStore(store, batch);
  const errors = validation.errors.map((error) => `<li>${escapeHtml(error)}</li>`).join("");
  const warnings = validation.warnings.map((warning) => `<li>${escapeHtml(warning)}</li>`).join("");
  const changes = batchChanges(batch);
  const active = store.activeBatchId === batch.id ? `<span class="badge">Active</span>` : `<form method="post" action="/admin/batch/${id}/activate"><button class="button" type="submit">Make Active</button></form>`;
  const changeRows = changes.map((change, index) => {
    const changeId = change.changeId ?? index + 1;
    const edit = ["add-row", "add-column", "create-registry"].includes(change.kind) ? `<a class="button" href="/admin/batch/${id}/change/${changeId}/edit">Edit</a>` : "";
    return `<tr><td>${index + 1}</td><td>${escapeHtml(changeLabel(change))}</td><td>${escapeHtml(changeTarget(change))}</td><td><div class="actions">${edit}<form method="post" action="/admin/batch/${id}/change/${changeId}/remove"><button class="button" type="submit">Remove</button></form></div></td></tr>`;
  }).join("");
  const emptyBatchActions = `<div class="actions"><a class="button primary" href="/admin/new-registry">New Registry</a><a class="button" href="/admin">Registry List</a><a class="button" href="/admin/references/add">Add Reference</a></div>`;
  const changeList = `<section><h2>Staged Changes</h2>${changeRows ? `<div class="table-wrap"><table><thead><tr><th>#</th><th>Change</th><th>Target</th><th>Actions</th></tr></thead><tbody>${changeRows}</tbody></table></div>` : `<p class="muted">No changes staged yet. Choose a registry to edit, create a new registry, or add a reference. New changes will be added to this active batch.</p>${emptyBatchActions}`}</section>`;
  const previewLinks = previewStore
    ? affectedTokens(batch).map((token) => {
      const registry = registryByToken(previewStore, token);
      if (!registry) return "";
      return `<section><div class="hero compact"><div><h2>${escapeHtml(registry.title)}</h2><p class="muted">${escapeHtml(token)}</p></div><div class="actions"><a class="button" href="/admin/batch/${id}/preview/${encodeURIComponent(token)}.html">Rendered Preview</a><a class="button" href="/admin/batch/${id}/preview/${encodeURIComponent(token)}.xml">XML</a><a class="button" href="/admin/batch/${id}/preview/${encodeURIComponent(token)}.json">JSON</a></div></div>${registryTable(registry)}</section>`;
    }).join("")
    : "";
  const previews = previewLinks || "";
  const publish = validation.errors.length || !changes.length ? "" : `<form method="post" action="/admin/batch/${id}/publish"><button class="button primary" type="submit">Publish</button></form>`;
  const cancel = `<form method="post" action="/admin/batch/${id}/cancel"><button class="button" type="submit">Discard Batch</button></form>`;
  res.end(page(`Preview ${id}`, `<main class="page"><div class="hero"><div><h1>${escapeHtml(batchTitle(batch))}</h1><p class="muted">Active batch ${id}</p></div><div class="actions">${active}${publish}<a class="button" href="/admin">Registry List</a>${cancel}</div></div>${errors ? `<section class="panel danger"><h2>Errors</h2><ul>${errors}</ul></section>` : ""}${warnings ? `<section class="panel warn"><h2>Warnings</h2><ul>${warnings}</ul></section>` : ""}${changeList}${previews}</main>`));
}

function findBatchChange(batch, changeId) {
  return batchChanges(batch).find((change, index) => String(change.changeId ?? index + 1) === String(changeId));
}

async function editChangeForm(res, id, changeId) {
  const store = await loadStore(STORE_FILE);
  const batch = store.batches.find((item) => item.id === id);
  if (!batch || batch.status !== "draft") return notFound(res);
  const change = findBatchChange(batch, changeId);
  if (!change) return notFound(res);
  if (change.kind === "add-row") {
    const registry = registryByToken(store, change.token);
    if (!registry) return notFound(res);
    const inputs = registry.columns
      .filter((column) => column.name !== "Date")
      .map((column) => `<label>${escapeHtml(column.name)}${referenceInput(store, column, change.row[column.name] ?? "")}</label>`)
      .join("");
    const dateNote = registry.columns.some((column) => column.name === "Date")
      ? `<p class="muted">Date is generated automatically as ${escapeHtml(change.row.Date ?? todayUs())}.</p>`
      : "";
    return res.end(page("Edit Staged Row", `<main class="page narrow"><h1>Edit Staged Row</h1><p class="muted">${escapeHtml(registry.title)}</p>${dateNote}<form method="post" class="form">${inputs}${referenceDatalist(store)}<button class="button primary" type="submit">Save Staged Row</button></form></main>`));
  }
  if (change.kind === "add-column") {
    const registry = registryByToken(store, change.token);
    if (!registry) return notFound(res);
    const rowInputs = registry.rows.map((row, index) => {
      const label = row.Value || row.Name || row.Id || row.StatusCode || `Row ${index + 1}`;
      return `<label>${escapeHtml(label)}<input name="row_${index}" value="${escapeHtml(change.columnValues?.[index] ?? "")}" autocomplete="off"></label>`;
    }).join("");
    return res.end(page("Edit Staged Column", `<main class="page narrow"><h1>Edit Staged Column</h1><form method="post" class="form"><input type="hidden" name="nrs:expected" value="${editFingerprint(registry)}"><label>Column element name<input name="columnName" required pattern="[A-Za-z_][A-Za-z0-9_.-]*" value="${escapeHtml(change.columnName)}"></label><h2>Values For Existing Rows</h2>${rowInputs}<button class="button primary" type="submit">Save Staged Column</button></form></main>`));
  }
  if (change.kind === "create-registry") {
    const registry = change.registry;
    const policyOptions = policyValues(store).map((policy) => `<option value="${escapeHtml(policy)}" ${policy === registry.managementPolicy ? "selected" : ""}>${escapeHtml(policy)}</option>`).join("");
    const parentOptions = store.registries
      .filter((item) => item.token !== "_registries")
      .map((item) => `<option value="${escapeHtml(item.token)}" ${item.token === registry.parentRegistry ? "selected" : ""}>${escapeHtml(item.token)}</option>`)
      .join("");
    return res.end(page("Edit Staged Registry", `<main class="page narrow"><h1>Edit Staged Registry</h1><form method="post" class="form"><label>Token<input name="token" required pattern="[A-Za-z0-9][A-Za-z0-9_.-]*" value="${escapeHtml(registry.token)}"></label><label>Title<input name="title" required value="${escapeHtml(registry.title)}"></label><label>Parent Registry<select name="parentRegistry"><option value="">None</option>${parentOptions}</select></label><label>Management Policy<select name="managementPolicy"><option value=""></option>${policyOptions}</select></label><label>Description<textarea name="description" required>${escapeHtml(registry.description)}</textarea></label><label>Notes<textarea name="notes">${escapeHtml(registry.notes)}</textarea></label><label>Columns<input name="columns" required value="${escapeHtml(registry.columns.map((column) => column.name).join(", "))}"></label><fieldset class="field-group"><legend>Visibility after publish</legend><label class="check-row"><input type="radio" name="visibility" value="public" ${registry.published ? "checked" : ""}><span>Public registry: include in _registries and serve public XML</span></label><label class="check-row"><input type="radio" name="visibility" value="internal" ${registry.published ? "" : "checked"}><span>Internal registry: keep unpublished, like support registries</span></label></fieldset><button class="button primary" type="submit">Save Staged Registry</button></form></main>`));
  }
  notFound(res);
}

async function editChangePost(req, res, id, changeId) {
  const store = await loadStore(STORE_FILE);
  const batch = store.batches.find((item) => item.id === id);
  if (!batch || batch.status !== "draft") return notFound(res);
  const change = findBatchChange(batch, changeId);
  if (!change) return notFound(res);
  const form = await formData(req);
  if (change.kind === "add-row") {
    const registry = registryByToken(store, change.token);
    if (!registry) return notFound(res);
    change.row = Object.fromEntries(registry.columns.map((column) => [column.name, column.name === "Date" ? (change.row.Date ?? todayUs()) : (form[column.name] ?? "")]));
  }
  if (change.kind === "add-column") {
    const registry = registryByToken(store, change.token);
    if (!registry) return notFound(res);
    const expected = editFingerprint(registry);
    if (form["nrs:expected"] !== expected || change.expected !== expected) return staleForm(res, change.token);
    change.columnName = form.columnName;
    change.columnValues = registry.rows.map((_, index) => form[`row_${index}`] ?? "");
  }
  if (change.kind === "create-registry") {
    const columnNames = form.columns.split(",").map((name) => name.trim()).filter(Boolean);
    if (!columnNames.includes("Date")) columnNames.push("Date");
    change.registry = {
      ...change.registry,
      token: form.token.trim(),
      title: form.title.trim(),
      parentRegistry: form.parentRegistry?.trim() ?? "",
      managementPolicy: form.managementPolicy?.trim() ?? "",
      description: form.description.trim(),
      notes: form.notes?.trim() ?? "",
      published: form.visibility !== "internal",
      namespace: `urn:nena:xml:namespace:nrs.${form.token.trim()}`,
      stylesheet: `${form.token.trim()}.xsl`,
      columns: columnNames.map((name) => ({ name, required: false, type: "string" }))
    };
  }
  batch.targetToken = affectedTokens(batch).at(-1) ?? batch.targetToken ?? "";
  await saveStore(store, STORE_FILE);
  redirect(res, `/admin/batch/${id}`);
}

async function removeChange(req, res, id, changeId) {
  const store = await loadStore(STORE_FILE);
  const batch = store.batches.find((item) => item.id === id);
  if (!batch || batch.status !== "draft") return notFound(res);
  if (batch.kind === "batch" || batch.kind === "compound") {
    batch.changes = (batch.changes ?? []).filter((change, index) => String(change.changeId ?? index + 1) !== String(changeId));
    batch.targetToken = affectedTokens(batch).at(-1) ?? "";
    await saveStore(store, STORE_FILE);
  }
  redirect(res, `/admin/batch/${id}`);
}

async function batchDashboard(res) {
  const store = await loadStore(STORE_FILE);
  const active = activeBatch(store);
  const batches = [...store.batches].sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  const rows = batches.map((batch) => {
    const target = affectedTokens(batch).join(", ") || batch.targetToken || "";
    const link = batch.status === "draft" ? `<a href="/admin/batch/${batch.id}">${escapeHtml(batchTitle(batch))}</a>` : escapeHtml(batchTitle(batch));
    const status = batch.id === store.activeBatchId ? `${escapeHtml(batch.status)} <span class="badge">Active</span>` : escapeHtml(batch.status);
    return `<tr><td>${batch.id}</td><td>${link}</td><td>${escapeHtml(batch.kind)}</td><td>${escapeHtml(target)}</td><td>${status}</td><td>${escapeHtml(batch.createdAt ?? "")}</td><td>${escapeHtml(batch.publishedAt ?? "")}</td></tr>`;
  }).join("");
  const empty = rows ? "" : `<p class="muted">No batches yet.</p>`;
  const activePanel = active ? `<section class="panel"><h2>Active Batch</h2><p><a href="/admin/batch/${active.id}">${escapeHtml(batchTitle(active))}</a> will receive new admin changes.</p><form method="post" action="/admin/batches/clear-active"><button class="button" type="submit">Stop Adding To This Batch</button></form></section>` : "";
  res.end(page("Batches", `<main class="page"><div class="hero"><div><h1>Batches</h1><p class="muted">Draft, published, and canceled change sets.</p></div><a class="button primary" href="/admin/batches/start">Start Batch</a></div>${activePanel}${empty}<div class="table-wrap"><table><thead><tr><th>ID</th><th>Title</th><th>Kind</th><th>Target</th><th>Status</th><th>Created</th><th>Published</th></tr></thead><tbody>${rows}</tbody></table></div></main>`));
}

async function cancelBatch(req, res, id) {
  const store = await loadStore(STORE_FILE);
  const batch = store.batches.find((item) => item.id === id);
  if (!batch) return notFound(res);
  if (batch.status !== "draft") return redirect(res, "/admin/batches");
  if (batch.status === "draft") {
    batch.status = "canceled";
    batch.canceledAt = new Date().toISOString();
    if (store.activeBatchId === id) store.activeBatchId = null;
    await saveStore(store, STORE_FILE);
  }
  redirect(res, "/admin/batches");
}

async function batchArtifact(res, id, type, token = null) {
  const store = await loadStore(STORE_FILE);
  const batch = store.batches.find((item) => item.id === id);
  if (!batch) return notFound(res);
  const previewStore = applyBatchToStore(store, batch);
  const targetToken = token ?? affectedTokens(batch)[0] ?? batch.targetToken;
  const registry = registryByToken(previewStore, targetToken);
  if (!registry) return notFound(res);
  if (type === "html") {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    return res.end(renderRegistryHtml(registry, previewStore));
  }
  if (type === "json") {
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
    return res.end(JSON.stringify(registryJson(registry), null, 2));
  }
  if (type === "xml") {
    const { generateRegistryXml } = await import("./nrs-core.mjs");
    res.writeHead(200, { "Content-Type": "text/xml; charset=utf-8" });
    return res.end(generateRegistryXml(registry));
  }
  notFound(res);
}

async function publishBatch(req, res, id) {
  const store = await loadStore(STORE_FILE);
  const batch = store.batches.find((item) => item.id === id);
  if (!batch) return notFound(res);
  if (batch.status !== "draft") return redirect(res, "/admin/batches");
  const validation = validateBatch(store, batch);
  if (!batchChanges(batch).length) return redirect(res, `/admin/batch/${id}`);
  if (validation.errors.length) return redirect(res, `/admin/batch/${id}`);
  const nextStore = applyBatchToStore(store, batch);
  const nextBatch = nextStore.batches.find((item) => item.id === id);
  nextBatch.status = "published";
  nextBatch.publishedAt = new Date().toISOString();
  if (nextStore.activeBatchId === id) nextStore.activeBatchId = null;
  generateRootRegistries(nextStore);
  nextStore.snapshots.push({
    id: nextStore.snapshots.length + 1,
    label: batchTitle(batch),
    batchId: id,
    publishedAt: nextBatch.publishedAt,
    date: todayIso()
  });
  const root = registryByToken(nextStore, "_registries");
  if (root) root.lastUpdated = todayIso();
  try {
    await publishRelease(nextStore, { storeFile: STORE_FILE });
  } catch (error) {
    console.error("Registry publication failed", error.message);
    res.statusCode = 422;
    return res.end(page("Publish failed", `<main class="page"><h1>Publish failed</h1><p>The current release is still live.</p><pre>${escapeHtml(error.message)}</pre><a href="/admin/batch/${id}">Back to draft</a></main>`));
  }
  redirect(res, `/admin/registry/${encodeURIComponent(publishRedirectToken(batch))}`);
}

async function servePublic(req, res, url) {
  const prefix = "/nrs/registry/";
  if (!url.pathname.startsWith(prefix)) return notFound(res);
  const requested = decodeURIComponent(url.pathname.slice(prefix.length));
  if (requested.split("/").some(part => !part || part === "." || part === ".." || part.startsWith("."))) return notFound(res);
  const file = path.join(activeRegistryDirectory(STORE_FILE), requested);
  const contents = await readFile(file).catch(error => {
    if (["ENOENT", "EISDIR", "ENOTDIR"].includes(error.code)) return null;
    throw error;
  });
  if (!contents) return notFound(res);
  const ext = path.extname(file);
  const headers = { "Content-Type": contentTypes[ext] ?? "application/octet-stream" };
  if (url.searchParams.has("download")) {
    headers["Content-Disposition"] = `attachment; filename="${path.basename(file)}"`;
    if (ext === ".xml") {
      let body = contents.toString("utf8");
      body = body.replace(/<\?xml-stylesheet[^?]*\?>\n?/, "");
      res.writeHead(200, headers);
      return res.end(body);
    }
  }
  res.writeHead(200, headers);
  res.end(contents);
}

async function styles(res) {
  const css = await readFile(new URL("./assets/admin.css", import.meta.url));
  res.writeHead(200, { "Content-Type": "text/css; charset=utf-8" });
  res.end(css);
}

function notFound(res) {
  res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
  res.end("Not found");
}

async function route(req, res) {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const method = req.method;

  try {
    if (url.pathname === "/admin/styles.css") return styles(res);
    if (url.pathname === "/admin/login" && method === "GET") return loginForm(res);
    if (url.pathname === "/admin/login" && method === "POST") return loginPost(req, res);
    const user = url.pathname.startsWith("/admin") ? currentUser(req) : null;
    if (url.pathname.startsWith("/admin") && url.pathname !== "/admin/styles.css" && !url.pathname.startsWith("/admin/login") && !user) {
      return redirect(res, "/admin/login");
    }
    if (url.pathname === "/") return redirect(res, "/nrs/registry/_registries.html");
    if (url.pathname === "/admin" && method === "GET") return adminHome(res);
    if (url.pathname === "/admin/logout" && method === "POST") return logout(req, res);
    if (url.pathname === "/admin/change-password" && method === "GET") return changePasswordForm(res, user);
    if (url.pathname === "/admin/change-password" && method === "POST") return changePasswordPost(req, res, user);
    if (url.pathname === "/admin/users" && method === "GET") {
      if (!requireRole(res, user, "superuser")) return;
      return usersPage(res);
    }
    if (url.pathname === "/admin/users/new" && method === "GET") {
      if (!requireRole(res, user, "superuser")) return;
      return newUserForm(res);
    }
    if (url.pathname === "/admin/users/new" && method === "POST") {
      if (!requireRole(res, user, "superuser")) return;
      return newUserPost(req, res);
    }
    if (url.pathname === "/admin/backups" && method === "GET") {
      if (!requireRole(res, user, "superuser")) return;
      return backupsPage(res);
    }
    if (url.pathname === "/admin/backups/create" && method === "POST") {
      if (!requireRole(res, user, "superuser")) return;
      return createBackupPost(req, res);
    }
    if (url.pathname === "/admin/backups/download" && method === "GET") {
      if (!requireRole(res, user, "superuser")) return;
      return await sendBackupDownload(res, STORE_FILE);
    }
    if (url.pathname === "/admin/backups/s3" && method === "GET") {
      if (!requireRole(res, user, "superuser")) return;
      return res.end(page("S3 Backups", await renderS3Backups()));
    }
    if ((url.pathname === "/admin/backups/upload" || url.pathname === "/admin/backups/s3/restore") && method === "POST") {
      if (!requireRole(res, user, "superuser")) return;
      return await restorePortableBackup(req, res, url.pathname === "/admin/backups/s3/restore");
    }
    let backupMatch = url.pathname.match(/^\/admin\/backups\/([^/]+)\/restore$/);
    if (backupMatch && method === "POST") {
      if (!requireRole(res, user, "superuser")) return;
      return restoreBackupPost(req, res, decodeURIComponent(backupMatch[1]));
    }
    let userMatch = url.pathname.match(/^\/admin\/users\/([^/]+)\/edit$/);
    if (userMatch && method === "GET") {
      if (!requireRole(res, user, "superuser")) return;
      return editUserForm(res, decodeURIComponent(userMatch[1]));
    }
    if (userMatch && method === "POST") {
      if (!requireRole(res, user, "superuser")) return;
      return editUserPost(req, res, decodeURIComponent(userMatch[1]));
    }
    userMatch = url.pathname.match(/^\/admin\/users\/([^/]+)\/password$/);
    if (userMatch && method === "GET") {
      if (!requireRole(res, user, "superuser")) return;
      return resetUserPasswordForm(res, decodeURIComponent(userMatch[1]));
    }
    if (userMatch && method === "POST") {
      if (!requireRole(res, user, "superuser")) return;
      return resetUserPasswordPost(req, res, decodeURIComponent(userMatch[1]));
    }
    userMatch = url.pathname.match(/^\/admin\/users\/([^/]+)\/delete$/);
    if (userMatch && method === "GET") {
      if (!requireRole(res, user, "superuser")) return;
      return deleteUserForm(res, decodeURIComponent(userMatch[1]));
    }
    if (userMatch && method === "POST") {
      if (!requireRole(res, user, "superuser")) return;
      return deleteUserPost(req, res, decodeURIComponent(userMatch[1]));
    }
    if (url.pathname === "/admin/batches" && method === "GET") return batchDashboard(res);
    if (url.pathname === "/admin/batches/start" && method === "GET") return startBatchForm(res);
    if (url.pathname === "/admin/batches/start" && method === "POST") return startBatchPost(req, res);
    if (url.pathname === "/admin/batches/clear-active" && method === "POST") return clearActiveBatch(req, res);
    if (url.pathname === "/admin/references" && method === "GET") return referencesPage(res);
    if (url.pathname === "/admin/references/add" && method === "GET") return addReferenceForm(res);
    if (url.pathname === "/admin/references/add" && method === "POST") return addReferencePost(req, res);
    if (url.pathname === "/admin/new-registry" && method === "GET") return newRegistryForm(res);
    if (url.pathname === "/admin/new-registry" && method === "POST") return newRegistryPost(req, res);

    let match = url.pathname.match(/^\/admin\/registry\/([^/]+)$/);
    if (match && method === "GET") return registryDetail(res, decodeURIComponent(match[1]), user);
    match = url.pathname.match(/^\/admin\/registry\/([^/]+)\/delete$/);
    if (match && method === "GET") {
      if (!requireRole(res, user, "superuser")) return;
      return deleteRegistryForm(res, decodeURIComponent(match[1]));
    }
    if (match && method === "POST") {
      if (!requireRole(res, user, "superuser")) return;
      return deleteRegistryPost(req, res, decodeURIComponent(match[1]));
    }
    match = url.pathname.match(/^\/admin\/registry\/([^/]+)\/row\/(\d+)\/edit$/);
    if (match && method === "GET") {
      if (!requireRole(res, user, "superuser")) return;
      return editPublishedRowForm(res, decodeURIComponent(match[1]), Number(match[2]));
    }
    if (match && method === "POST") {
      if (!requireRole(res, user, "superuser")) return;
      return editPublishedRowPost(req, res, decodeURIComponent(match[1]), Number(match[2]));
    }
    match = url.pathname.match(/^\/admin\/registry\/([^/]+)\/row\/(\d+)\/delete$/);
    if (match && method === "GET") {
      if (!requireRole(res, user, "superuser")) return;
      return deletePublishedRowForm(res, decodeURIComponent(match[1]), Number(match[2]));
    }
    if (match && method === "POST") {
      if (!requireRole(res, user, "superuser")) return;
      return deletePublishedRowPost(req, res, decodeURIComponent(match[1]), Number(match[2]));
    }
    match = url.pathname.match(/^\/admin\/registry\/([^/]+)\/column\/([^/]+)\/edit$/);
    if (match && method === "GET") {
      if (!requireRole(res, user, "superuser")) return;
      return renameColumnForm(res, decodeURIComponent(match[1]), decodeURIComponent(match[2]));
    }
    if (match && method === "POST") {
      if (!requireRole(res, user, "superuser")) return;
      return renameColumnPost(req, res, decodeURIComponent(match[1]), decodeURIComponent(match[2]));
    }
    match = url.pathname.match(/^\/admin\/registry\/([^/]+)\/column\/([^/]+)\/delete$/);
    if (match && method === "GET") {
      if (!requireRole(res, user, "superuser")) return;
      return deleteColumnForm(res, decodeURIComponent(match[1]), decodeURIComponent(match[2]));
    }
    if (match && method === "POST") {
      if (!requireRole(res, user, "superuser")) return;
      return deleteColumnPost(req, res, decodeURIComponent(match[1]), decodeURIComponent(match[2]));
    }
    match = url.pathname.match(/^\/admin\/registry\/([^/]+)\/add-row$/);
    if (match && method === "GET") return addRowForm(res, decodeURIComponent(match[1]));
    if (match && method === "POST") return addRowPost(req, res, decodeURIComponent(match[1]));
    match = url.pathname.match(/^\/admin\/registry\/([^/]+)\/add-column$/);
    if (match && method === "GET") return addColumnForm(res, decodeURIComponent(match[1]));
    if (match && method === "POST") return addColumnPost(req, res, decodeURIComponent(match[1]));
    match = url.pathname.match(/^\/admin\/batch\/(\d+)$/);
    if (match && method === "GET") return batchPreview(res, Number(match[1]));
    match = url.pathname.match(/^\/admin\/batch\/(\d+)\/activate$/);
    if (match && method === "POST") return activateBatch(req, res, Number(match[1]));
    match = url.pathname.match(/^\/admin\/batch\/(\d+)\/change\/([^/]+)\/edit$/);
    if (match && method === "GET") return editChangeForm(res, Number(match[1]), match[2]);
    if (match && method === "POST") return editChangePost(req, res, Number(match[1]), match[2]);
    match = url.pathname.match(/^\/admin\/batch\/(\d+)\/change\/([^/]+)\/remove$/);
    if (match && method === "POST") return removeChange(req, res, Number(match[1]), match[2]);
    match = url.pathname.match(/^\/admin\/batch\/(\d+)\/preview\/([^/]+)\.(html|xml|json)$/);
    if (match && method === "GET") return batchArtifact(res, Number(match[1]), match[3], decodeURIComponent(match[2]));
    match = url.pathname.match(/^\/admin\/batch\/(\d+)\/preview\.(html|xml|json)$/);
    if (match && method === "GET") return batchArtifact(res, Number(match[1]), match[2]);
    match = url.pathname.match(/^\/admin\/batch\/(\d+)\/publish$/);
    if (match && method === "POST") return publishBatch(req, res, Number(match[1]));
    match = url.pathname.match(/^\/admin\/batch\/(\d+)\/cancel$/);
    if (match && method === "POST") return cancelBatch(req, res, Number(match[1]));

    if (url.pathname.startsWith("/nrs/")) return servePublic(req, res, url);
    return notFound(res);
  } catch (error) {
    throw error;
  }
}

// Restore and other administrative writes must not replace the store concurrently.
let pendingWrite = Promise.resolve();
const server = createServer((req, res) => {
  const run = () => route(req, res).catch(error => {
    console.error("Request failed", error);
    if (res.headersSent) return res.destroy();
    res.writeHead(error.statusCode === 413 ? 413 : 500, { "Content-Type": "text/plain; charset=utf-8" });
    res.end(error.statusCode === 413 ? "The request was too large." : "The request failed.");
  });
  if (req.method === "POST") pendingWrite = pendingWrite.then(run);
  else void run();
});
server.listen(PORT, process.env.NRS_BIND || "127.0.0.1", () => {
  console.log(`NRS listening on ${server.address().port}`);
});
