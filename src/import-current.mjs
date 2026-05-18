import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  parseRegistryXml,
  saveStore,
  todayIso,
  writePublicArtifacts
} from "./nrs-core.mjs";

const BASE_URL = "http://technet.nena.org/nrs/registry";
const SOURCE_DIR = "data/source";

async function fetchText(url) {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Fetch failed ${response.status} ${url}`);
  }
  return response.text();
}

function extractRootRows(xml) {
  const entries = [...xml.matchAll(/<entry\b[^>]*>([\s\S]*?)<\/entry>/g)];
  return entries.map((entry) => {
    const row = {};
    for (const cell of entry[1].matchAll(/<([A-Za-z_][A-Za-z0-9_.:-]*)\b[^>]*>([\s\S]*?)<\/\1>/g)) {
      row[cell[1]] = cell[2].trim()
        .replaceAll("&amp;", "&")
        .replaceAll("&quot;", '"')
        .replaceAll("&lt;", "<")
        .replaceAll("&gt;", ">");
    }
    return row;
  });
}

async function main() {
  await mkdir(SOURCE_DIR, { recursive: true });
  const rootXml = await fetchText(`${BASE_URL}/_registries.xml`);
  await writeFile(path.join(SOURCE_DIR, "_registries.xml"), rootXml);
  const rootRows = extractRootRows(rootXml);
  const tokens = ["_registries", ...rootRows.map((row) => row.Id)];
  const publishByToken = new Map(rootRows.map((row) => [row.Id, row.Publish === "true"]));
  const referenceByToken = new Map(rootRows.map((row) => [row.Id, row.Reference || ""]));
  const registries = [];
  const repairs = [];

  for (const token of tokens) {
    const xmlPath = path.join(SOURCE_DIR, `${token}.xml`);
    let xml;
    if (token === "_registries") {
      xml = rootXml;
    } else {
      xml = await fetchText(`${BASE_URL}/${token}.xml`);
      await writeFile(xmlPath, xml);
    }

    for (const ext of ["xsd", "xsl"]) {
      try {
        const artifact = await fetchText(`${BASE_URL}/${token}.${ext}`);
        await writeFile(path.join(SOURCE_DIR, `${token}.${ext}`), artifact);
      } catch {
        // Existing registries are not perfectly uniform. Generation will recreate missing files.
      }
    }

    const registry = parseRegistryXml(token, xml);
    registry.published = token === "_registries" ? true : (publishByToken.get(token) ?? true);
    registry.reference = referenceByToken.get(token) ?? registry.rows[0]?.Reference ?? "";
    if (registry.importRepair?.length) {
      repairs.push({ token, notes: registry.importRepair });
    }
    registries.push(registry);
  }

  const store = {
    version: 1,
    importedAt: new Date().toISOString(),
    nextBatchId: 1,
    activeBatchId: null,
    registries,
    batches: [],
    snapshots: [{
      id: 1,
      label: "Imported baseline",
      publishedAt: new Date().toISOString(),
      date: todayIso()
    }],
    importReport: {
      source: BASE_URL,
      registryCount: registries.length,
      publishedCount: registries.filter((registry) => registry.published).length,
      unpublishedCount: registries.filter((registry) => !registry.published).length,
      repairs
    }
  };

  await saveStore(store);
  await writePublicArtifacts(store);
  await writeFile("data/import-report.json", JSON.stringify(store.importReport, null, 2) + "\n");
  console.log(`Imported ${store.importReport.registryCount} registries.`);
  console.log(`Published: ${store.importReport.publishedCount}; unpublished: ${store.importReport.unpublishedCount}.`);
  if (repairs.length) {
    console.log(`Repairs: ${repairs.map((repair) => repair.token).join(", ")}`);
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
