import { lstatSync } from "node:fs";
import path from "node:path";

export const DEFAULT_STORE_FILE = "data/store.json";

export function releaseRoot(storeFile = DEFAULT_STORE_FILE) {
  return `${path.resolve(storeFile)}.releases`;
}

function activeRelease(storeFile) {
  const current = path.join(releaseRoot(storeFile), "current");
  try {
    // Check the link itself. A broken current link is an error, never a reason to use stale data.
    lstatSync(current);
    return current;
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    return null;
  }
}

export function activeStoreFile(storeFile = DEFAULT_STORE_FILE) {
  const current = activeRelease(storeFile);
  return current ? path.join(current, "store.json") : storeFile;
}

export function activeRegistryDirectory(storeFile = DEFAULT_STORE_FILE) {
  const current = activeRelease(storeFile);
  return current ? path.join(current, "registry") : "public/nrs/registry";
}
