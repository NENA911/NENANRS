import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp, readFile, readlink, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { loadStore, saveStore } from "../src/nrs-core.mjs";
import { activeRegistryDirectory, releaseRoot } from "../src/release-paths.mjs";
import { publishRelease } from "../src/publish-release.mjs";
import { resetFromCachedSource } from "../src/source-import.mjs";
import { validateRegistryDirectory } from "../src/schema-validation.mjs";

const repo = fileURLToPath(new URL("../", import.meta.url));
const adminPassword = "Test-only-admin-password";
const superuserPassword = "Test-only-superuser-password";

async function fixture(t) {
  const dir = await mkdtemp(path.join(tmpdir(), "nrs-test-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const source = path.join(dir, "source");
  await mkdir(source);
  await writeFile(path.join(source, "_registries.xml"), `<registry><details><token>_registries</token><title>NRS Registries</title><created>2017-1-3</created></details><entries><entry><Id>example</Id><Publish>true</Publish><Description>Short summary.</Description></entry></entries></registry>`);
  await writeFile(path.join(source, "example.xml"), `<registry><details><token>example</token><title>Example</title><last-updated>undefined--undefined</last-updated><description>A longer description for the detail page.</description></details><entries><entry><Name>First</Name><Purpose>One</Purpose></entry><entry><Name>Second</Name><Purpose>Two</Purpose></entry><entry><Name>Third</Name><Purpose>Three</Purpose></entry></entries></registry>`);
  const store = await resetFromCachedSource({ sourceDir: source });
  const storeFile = path.join(dir, "data", "store.json");
  return { dir, store, storeFile };
}

async function startServer(t, dir, storeFile, bootstrap = {}) {
  const child = spawn(process.execPath, [path.join(repo, "src/server.mjs")], {
    cwd: dir,
    env: { ...process.env, ...bootstrap, PORT: "0", NRS_BIND: "127.0.0.1", NRS_STORE: storeFile },
    stdio: ["ignore", "pipe", "pipe"]
  });
  let output = "";
  child.stderr.on("data", data => { output += data; });
  const exit = once(child, "exit");
  t.after(async () => { child.kill(); await exit; });
  const port = await Promise.race([
    new Promise(resolve => child.stdout.on("data", data => {
      const match = String(data).match(/NRS listening on (\d+)/);
      if (match) resolve(match[1]);
    })),
    exit.then(() => { throw new Error(`Server exited during startup: ${output}`); })
  ]);
  return (url, options = {}) => fetch(`http://127.0.0.1:${port}${url}`, {
    redirect: "manual", signal: AbortSignal.timeout(10000), ...options
  });
}

function post(request, url, values, headers) {
  return request(url, { method: "POST", headers, body: new URLSearchParams(values) });
}

async function login(request, username, password) {
  const response = await post(request, "/admin/login", { username, password });
  assert.equal(response.status, 303);
  return { cookie: response.headers.get("set-cookie").split(";")[0] };
}

test("validates an imported release and keeps the active pointer when schema validation fails", async t => {
  const { dir, store, storeFile } = await fixture(t);
  const empty = spawnSync(process.execPath, [path.join(repo, "src/validate.mjs")], { cwd: dir, env: { ...process.env, NRS_STORE: storeFile } });
  assert.equal(empty.status, 1);
  const first = await publishRelease(store, { storeFile });
  assert.equal(first.count, 2);
  const artifacts = activeRegistryDirectory(storeFile);
  const index = await readFile(path.join(artifacts, "_registries.html"), "utf8");
  assert.match(index, /Short summary\./);
  assert.match(index, /example\.html/);
  assert.match(index, /registry\.css/);
  assert.match(index, /name="viewport"/);
  assert.match(index, /scope="col"/);
  assert.match(index, /role="region" aria-labelledby="entries"/);
  assert.equal(await validateRegistryDirectory(artifacts), 2);
  const before = await readFile(path.join(artifacts, "example.xml"), "utf8");
  assert.doesNotMatch(before, /undefined--undefined|xml-stylesheet/);
  assert.match(await readFile(path.join(artifacts, "_registries.xml"), "utf8"), /2017-01-03/);
  const invalid = structuredClone(store);
  invalid.registries[1].lastUpdated = "2025-02-31";
  await assert.rejects(publishRelease(invalid, { storeFile }), /invalid artifacts/);
  assert.equal(await readlink(path.join(releaseRoot(storeFile), "current")), path.basename(first.release));
  assert.equal(await readFile(path.join(artifacts, "example.xml"), "utf8"), before);
  assert.equal((await loadStore(storeFile)).registries[1].lastUpdated, "");
  const next = structuredClone(store);
  next.registries[1].title = "A new title";
  await publishRelease(next, { storeFile });
  assert.equal(await readlink(path.join(releaseRoot(storeFile), "current", "previous")), `../${path.basename(first.release)}`);
  assert.match(await readFile(path.join(artifacts, "example.xml"), "utf8"), /A new title/);
  assert.equal((await loadStore(storeFile)).registries[1].title, "A new title");
  const rollback = spawnSync(process.execPath, [path.join(repo, "scripts/rollback-release.mjs"), "--confirm"], { cwd: dir, encoding: "utf8", env: { ...process.env, NRS_STORE: storeFile } });
  assert.equal(rollback.status, 0, rollback.stderr);
  assert.equal((await loadStore(storeFile)).registries[1].title, "Example");
  assert.equal(await readFile(path.join(artifacts, "example.xml"), "utf8"), before);
});

test("a fresh editor refuses default credentials and throttles repeated sign-in attempts", async t => {
  const { dir, store, storeFile } = await fixture(t);
  await saveStore(store, storeFile);
  const request = await startServer(t, dir, storeFile, { NRS_BOOTSTRAP_ADMIN_PASSWORD: "", NRS_BOOTSTRAP_SUPERUSER_PASSWORD: "" });
  for (let i = 0; i < 8; i++) {
    const response = await post(request, "/admin/login", { username: "admin", password: "admin" });
    assert.equal(response.status, 503);
    assert.doesNotMatch(await response.text(), /Error:|at loginPost/);
  }
  const limited = await post(request, "/admin/login", { username: "admin", password: "admin" });
  assert.equal(limited.status, 429);
  assert.ok(Number(limited.headers.get("Retry-After")) > 0);
  assert.equal((await loadStore(storeFile)).users, undefined);
});

test("publishes through HTTP, blocks a stale row edit, and restores a downloaded backup", async t => {
  const { dir, store, storeFile } = await fixture(t);
  await publishRelease(store, { storeFile });
  const request = await startServer(t, dir, storeFile, { NRS_BOOTSTRAP_ADMIN_PASSWORD: adminPassword, NRS_BOOTSTRAP_SUPERUSER_PASSWORD: superuserPassword });
  const admin = await login(request, "admin", adminPassword);
  assert.equal((await request("/admin/backups/download", { headers: admin })).status, 403);
  const headers = await login(request, "superuser", superuserPassword);
  const download = await request("/admin/backups/download", { headers });
  assert.match(download.headers.get("content-disposition"), /attachment/);
  const original = await download.blob();
  const edit = "/admin/registry/example/row/1/edit";
  const remove = "/admin/registry/example/row/0/delete";
  const fingerprint = async route => (await (await request(route, { headers })).text()).match(/name="nrs:expected" value="([a-f0-9]+)"/)[1];
  const editVersion = await fingerprint(edit);
  const staged = await post(request, edit, { "nrs:expected": editVersion, Name: "Wrong row", Purpose: "Changed" }, headers);
  const oldDraft = staged.headers.get("location");
  assert.match(oldDraft, /\/admin\/batch\/\d+/);
  await post(request, "/admin/batches/start", { title: "Delete the first row" }, headers);
  const deleted = await post(request, remove, { "nrs:expected": await fingerprint(remove), confirm: "DELETE" }, headers);
  assert.equal((await post(request, `${deleted.headers.get("location")}/publish`, {}, headers)).status, 303);
  const stale = await post(request, `${oldDraft}/publish`, {}, headers);
  assert.equal(stale.status, 303);
  assert.match(await (await request(oldDraft, { headers })).text(), /changed after this edit/);
  const live = await (await request("/nrs/registry/example.xml")).text();
  assert.match(live, /Second/);
  assert.match(live, /Third/);
  assert.doesNotMatch(live, /First|Wrong row/);
  assert.equal((await request("/nrs/registry/resources/registry.css")).status, 200);
  assert.match(await (await request("/admin/styles.css")).text(), /--accent: #9f263b/);
  const invalidBatch = await post(request, "/admin/new-registry", { token: "invalid-sample", title: "Invalid", description: "Invalid column example", columns: "Bad Name" }, headers);
  const rejected = await post(request, `${invalidBatch.headers.get("location")}/publish`, {}, headers);
  assert.equal(rejected.status, 422);
  assert.match(await rejected.text(), /current release is still live/);
  assert.equal(await (await request("/nrs/registry/example.xml")).text(), live);
  assert.equal((await request("/nrs/registry/invalid-sample.xml")).status, 404);

  const upload = new FormData();
  upload.set("confirm", "RESTORE");
  upload.set("backup", original, "backup.json");
  const restored = await request("/admin/backups/upload", { method: "POST", headers, body: upload });
  assert.equal(restored.status, 200);
  assert.match(await restored.text(), /Restore Complete/);
  const xml = await request("/nrs/registry/example.xml?download");
  assert.match(xml.headers.get("content-disposition"), /attachment/);
  assert.match(await xml.text(), /First/);
  assert.equal((await request("/admin/backups", { headers })).status, 303);
});
