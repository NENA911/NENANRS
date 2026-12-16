import { loadStore } from "./nrs-core.mjs";
import { publishRelease } from "./publish-release.mjs";

const storeFile = process.env.NRS_STORE;
const { count } = await publishRelease(await loadStore(storeFile), { storeFile });
console.log(`Published ${count} validated registry documents.`);
