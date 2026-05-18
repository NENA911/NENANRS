import { loadStore, writePublicArtifacts } from "./nrs-core.mjs";

const store = await loadStore();
await writePublicArtifacts(store);
console.log("Generated public NRS artifacts.");
