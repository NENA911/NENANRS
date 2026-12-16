import { randomUUID } from "node:crypto";
import { chmod, mkdir, mkdtemp, readdir, readlink, rename, rm, stat, symlink } from "node:fs/promises";
import path from "node:path";
import { normalizeLegacyDate, REGISTRY_NAMESPACE_PREFIX, rootRegistry, saveStore, writePublicArtifacts } from "./nrs-core.mjs";
import { DEFAULT_STORE_FILE, releaseRoot } from "./release-paths.mjs";
import { validateRegistryDirectory } from "./schema-validation.mjs";

const releaseName = /^release-[A-Za-z0-9]{6}$/;

async function pruneOldReleases(root, keep) {
  for (const item of await readdir(root, { withFileTypes: true })) {
    if (!item.isDirectory() || !releaseName.test(item.name) || keep.includes(item.name)) continue;
    const target = path.join(root, item.name);
    const info = await stat(target);
    // Give in-flight file requests time to finish before removing old build output.
    if (Date.now() - info.mtimeMs > 24 * 60 * 60 * 1000) await rm(target, { recursive: true, force: true });
  }
}

export async function publishRelease(store, { storeFile = DEFAULT_STORE_FILE } = {}) {
  if (!rootRegistry(store)) throw new Error("Cannot publish a store without the registry index.");
  const snapshot = structuredClone(store);
  const tokens = new Set();
  for (const registry of snapshot.registries) {
    const token = registry.token;
    const namespace = registry.namespace ?? `${REGISTRY_NAMESPACE_PREFIX}.${token}`;
    if (typeof token !== "string" || !/^[A-Za-z0-9_][A-Za-z0-9_.-]{0,199}$/.test(token) || tokens.has(token) ||
        !namespace.startsWith(`${REGISTRY_NAMESPACE_PREFIX}.`) || !/^[A-Za-z0-9_.-]+$/.test(namespace.slice(REGISTRY_NAMESPACE_PREFIX.length + 1))) {
      throw new Error("Store contains an invalid or duplicate registry token or namespace.");
    }
    tokens.add(token);
    registry.created = normalizeLegacyDate(registry.created);
    registry.lastUpdated = normalizeLegacyDate(registry.lastUpdated);
  }
  const root = releaseRoot(storeFile);
  await mkdir(root, { recursive: true, mode: 0o755 });
  const previous = await readlink(path.join(root, "current")).catch(error => {
    if (error.code !== "ENOENT") throw error;
    return null;
  });
  const release = await mkdtemp(path.join(root, "release-"));
  const pending = path.join(root, `.current-${randomUUID()}`);
  try {
    const registry = path.join(release, "registry");
    await writePublicArtifacts(snapshot, registry);
    const count = await validateRegistryDirectory(registry);
    await saveStore(snapshot, path.join(release, "store.json"));
    if (previous && releaseName.test(previous)) await symlink(path.join("..", previous), path.join(release, "previous"));
    await chmod(release, 0o755);
    await symlink(path.basename(release), pending);
    // One rename changes both the published files and canonical store together.
    await rename(pending, path.join(root, "current"));
    await pruneOldReleases(root, [path.basename(release), previous]).catch(error => console.error("Old release cleanup failed", error.message));
    return { count, release };
  } catch (error) {
    await rm(pending, { force: true });
    await rm(release, { recursive: true, force: true });
    throw error;
  }
}
