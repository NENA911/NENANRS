import { readFile, realpath } from "node:fs/promises";
import path from "node:path";
import { parsePortableBackup, restoreStore } from "../src/backup-core.mjs";
import { loadStore } from "../src/nrs-core.mjs";
import { DEFAULT_STORE_FILE, releaseRoot } from "../src/release-paths.mjs";

if (process.argv[2] !== "--confirm") throw new Error("Pass --confirm with the editor stopped to restore the previous release.");
const storeFile = process.env.NRS_STORE || DEFAULT_STORE_FILE;
const root = await realpath(releaseRoot(storeFile));
const previous = await realpath(path.join(root, "current", "previous"));
if (path.dirname(previous) !== root || !/^release-[A-Za-z0-9]{6}$/.test(path.basename(previous))) {
  throw new Error("The previous release pointer is invalid.");
}
const snapshot = parsePortableBackup(await readFile(path.join(previous, "store.json")));
snapshot.users = (await loadStore(storeFile)).users;
const { safetyBackup } = await restoreStore(JSON.stringify(snapshot), { storeFile });
console.log(`Restored ${path.basename(previous)}. Pre-rollback backup: ${safetyBackup.id}`);
