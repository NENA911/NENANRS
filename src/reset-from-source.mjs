import { writeFile } from "node:fs/promises";
import { resetFromCachedSource } from "./source-import.mjs";
import { publishRelease } from "./publish-release.mjs";

async function main() {
  const store = await resetFromCachedSource({ sourceDir: process.env.NRS_SOURCE_DIR });
  await publishRelease(store, { storeFile: process.env.NRS_STORE });
  await writeFile("data/import-report.json", JSON.stringify(store.importReport, null, 2) + "\n");
  console.log(`Reset from cached source: ${store.importReport.registryCount} registries.`);
  console.log(`Published: ${store.importReport.publishedCount}; unpublished: ${store.importReport.unpublishedCount}.`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
