import { writeFile } from "node:fs/promises";
import { importFromCurrentSite } from "./source-import.mjs";
import { saveStore, writePublicArtifacts } from "./nrs-core.mjs";

async function main() {
  const store = await importFromCurrentSite({
    baseUrl: process.env.NRS_SOURCE_URL,
    sourceDir: process.env.NRS_SOURCE_DIR
  });
  await saveStore(store);
  await writePublicArtifacts(store);
  await writeFile("data/import-report.json", JSON.stringify(store.importReport, null, 2) + "\n");
  console.log(`Imported ${store.importReport.registryCount} registries.`);
  console.log(`Published: ${store.importReport.publishedCount}; unpublished: ${store.importReport.unpublishedCount}.`);
  if (store.importReport.repairs.length) {
    console.log(`Repairs: ${store.importReport.repairs.map((repair) => repair.token).join(", ")}`);
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
