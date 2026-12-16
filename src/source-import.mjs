import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { parseRegistryXml, todayIso } from "./nrs-core.mjs";

export const DEFAULT_SOURCE_URL = "http://technet.nena.org/nrs/registry";
export const DEFAULT_SOURCE_DIR = "data/source";

async function fetchText(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Fetch failed ${response.status} ${url}`);
  return response.text();
}

export function extractRootRows(xml) {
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

function registryTokens(rootXml) {
  const tokens = ["_registries", ...extractRootRows(rootXml).map(row => row.Id)];
  if (tokens.some(token => !/^[A-Za-z0-9_][A-Za-z0-9_.-]{0,199}$/.test(token ?? "")) || new Set(tokens).size !== tokens.length) {
    throw new Error("Source index contains an invalid or duplicate registry token.");
  }
  return tokens;
}

function storeFromXmlSet(rootXml, registryXmlByToken, sourceLabel, snapshotLabel) {
  const rootRows = extractRootRows(rootXml);
  const tokens = registryTokens(rootXml);
  const publishByToken = new Map(rootRows.map((row) => [row.Id, row.Publish === "true"]));
  const indexDescriptionByToken = new Map(rootRows.map((row) => [row.Id, row.Description]));
  const referenceByToken = new Map(rootRows.map((row) => [row.Id, row.Reference || ""]));
  const registries = [];
  const repairs = [];

  for (const token of tokens) {
    const xml = registryXmlByToken.get(token);
    if (!xml) throw new Error(`Missing source XML for ${token}`);
    const registry = parseRegistryXml(token, xml);
    registry.published = token === "_registries" ? true : (publishByToken.get(token) ?? true);
    if (indexDescriptionByToken.has(token)) registry.indexDescription = indexDescriptionByToken.get(token);
    registry.reference = referenceByToken.get(token) ?? registry.rows[0]?.Reference ?? "";
    if (registry.importRepair?.length) repairs.push({ token, notes: registry.importRepair });
    registries.push(registry);
  }

  return {
    version: 1,
    importedAt: new Date().toISOString(),
    nextBatchId: 1,
    activeBatchId: null,
    registries,
    batches: [],
    snapshots: [{
      id: 1,
      label: snapshotLabel,
      publishedAt: new Date().toISOString(),
      date: todayIso()
    }],
    importReport: {
      source: sourceLabel,
      registryCount: registries.length,
      publishedCount: registries.filter((registry) => registry.published).length,
      unpublishedCount: registries.filter((registry) => !registry.published).length,
      repairs
    }
  };
}

export async function importFromCurrentSite(options = {}) {
  const baseUrl = options.baseUrl ?? DEFAULT_SOURCE_URL;
  const sourceDir = options.sourceDir ?? DEFAULT_SOURCE_DIR;
  await mkdir(sourceDir, { recursive: true });

  const rootXml = await fetchText(`${baseUrl}/_registries.xml`);
  await writeFile(path.join(sourceDir, "_registries.xml"), rootXml);
  const tokens = registryTokens(rootXml);
  const registryXmlByToken = new Map([["_registries", rootXml]]);

  for (const token of tokens.filter((token) => token !== "_registries")) {
    const xml = await fetchText(`${baseUrl}/${token}.xml`);
    registryXmlByToken.set(token, xml);
    await writeFile(path.join(sourceDir, `${token}.xml`), xml);
  }

  for (const token of tokens) {
    for (const ext of ["xsd", "xsl"]) {
      try {
        const artifact = await fetchText(`${baseUrl}/${token}.${ext}`);
        await writeFile(path.join(sourceDir, `${token}.${ext}`), artifact);
      } catch {
        // Existing registries are not perfectly uniform. Generation will recreate missing files.
      }
    }
  }

  return storeFromXmlSet(rootXml, registryXmlByToken, baseUrl, "Imported baseline");
}

export async function resetFromCachedSource(options = {}) {
  const sourceDir = options.sourceDir ?? DEFAULT_SOURCE_DIR;
  const rootXml = await readFile(path.join(sourceDir, "_registries.xml"), "utf8");
  const tokens = registryTokens(rootXml);
  const registryXmlByToken = new Map();
  for (const token of tokens) {
    registryXmlByToken.set(token, await readFile(path.join(sourceDir, `${token}.xml`), "utf8"));
  }
  const store = storeFromXmlSet(rootXml, registryXmlByToken, sourceDir, "Reset from cached source baseline");
  store.resetFromSource = true;
  return store;
}
