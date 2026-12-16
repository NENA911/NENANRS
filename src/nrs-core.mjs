import { randomUUID } from "node:crypto";
import { copyFile, mkdir, readFile, readdir, rename, unlink, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { activeStoreFile } from "./release-paths.mjs";

export const ROOT_NAMESPACE = "urn:nena:xml:namespace:nrs";
export const REGISTRY_NAMESPACE_PREFIX = "urn:nena:xml:namespace:nrs";

export function todayIso() {
  return new Date().toISOString().slice(0, 10);
}

// The legacy site used this placeholder for missing dates and sometimes omitted zero padding.
export function normalizeLegacyDate(value) {
  if (value == null || value === "" || value === "undefined--undefined") return "";
  return String(value).replace(/^(\d{4})-(\d{1,2})-(\d{1,2})$/, (_, year, month, day) =>
    `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`);
}

export function escapeXml(value = "") {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

export function decodeXml(value = "") {
  return String(value)
    .replaceAll("&quot;", '"')
    .replaceAll("&apos;", "'")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&amp;", "&");
}

export function escapeHtml(value = "") {
  return escapeXml(value);
}

function firstTag(xml, tag) {
  const match = xml.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`));
  return match ? decodeXml(match[1].trim()) : "";
}

function allBlocks(xml, tag) {
  return [...xml.matchAll(new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)</${tag}>`, "g"))].map((m) => m[1]);
}

function parseEntry(block) {
  const row = {};
  for (const match of block.matchAll(/<([A-Za-z_][A-Za-z0-9_.:-]*)\b[^>]*>([\s\S]*?)<\/\1>/g)) {
    const name = match[1].includes(":") ? match[1].split(":").pop() : match[1];
    row[name] = decodeXml(match[2].trim());
  }
  return row;
}

function repairKnownMalformedXml(token, xml) {
  if (token !== "StreetNamePreTypeSeparators") return { xml, repaired: false, notes: [] };
  const repaired = xml.replace(/\n\s*<\/entry>\s*\n\s*<entry xmlns="urn:nena:xml:namespace:nrs\.StreetNamePreTypeSeparators">\s*\n\s*<Value>de los<\/Value>/, "\n        <entry xmlns=\"urn:nena:xml:namespace:nrs.StreetNamePreTypeSeparators\">\n            <Value>de los</Value>");
  return {
    xml: repaired,
    repaired: repaired !== xml,
    notes: repaired !== xml ? ["Removed extra closing </entry> before the 'de los' row."] : []
  };
}

function discoverColumns(rows) {
  const columns = [];
  const seen = new Set();
  for (const row of rows) {
    for (const key of Object.keys(row)) {
      if (!seen.has(key)) {
        seen.add(key);
        columns.push({ name: key, required: false, type: "string" });
      }
    }
  }
  return columns;
}

export function parseRegistryXml(token, xml) {
  const repair = repairKnownMalformedXml(token, xml);
  const source = repair.xml;
  const detailsBlock = firstTag(source, "details");
  const entriesBlock = firstTag(source, "entries");
  const rows = allBlocks(entriesBlock, "entry").map(parseEntry);
  const columns = discoverColumns(rows);
  const stylesheet = source.match(/<\?xml-stylesheet\s+type="text\/xsl"\s+href="([^"]+)"\?>/)?.[1] ?? `${token}.xsl`;

  return {
    token: firstTag(detailsBlock, "token") || token,
    title: firstTag(detailsBlock, "title") || token,
    created: normalizeLegacyDate(firstTag(detailsBlock, "created")),
    lastUpdated: normalizeLegacyDate(firstTag(detailsBlock, "last-updated")),
    parentRegistry: firstTag(detailsBlock, "parent-registry"),
    managementPolicy: firstTag(detailsBlock, "management-policy"),
    description: firstTag(detailsBlock, "description"),
    notes: firstTag(detailsBlock, "notes"),
    published: true,
    system: source.includes("<isSystemRegistry>true</isSystemRegistry>"),
    namespace: `${REGISTRY_NAMESPACE_PREFIX}.${token}`,
    stylesheet,
    columns,
    rows,
    importRepair: repair.repaired ? repair.notes : []
  };
}

export async function loadStore(file = "data/store.json") {
  const current = activeStoreFile(file);
  if (current === file && !existsSync(file)) {
    return {
      version: 1,
      importedAt: null,
      nextBatchId: 1,
      activeBatchId: null,
      registries: [],
      batches: [],
      snapshots: []
    };
  }
  return JSON.parse(await readFile(current, "utf8"));
}

export async function saveStore(store, file = "data/store.json") {
  file = activeStoreFile(file);
  await mkdir(path.dirname(file), { recursive: true });
  const temporary = path.join(path.dirname(file), `.store-${randomUUID()}.tmp`);
  try {
    await writeFile(temporary, JSON.stringify(store, null, 2) + "\n", { mode: 0o600, flag: "wx" });
    await rename(temporary, file);
  } finally {
    await unlink(temporary).catch(error => { if (error.code !== "ENOENT") throw error; });
  }
}

export function registryByToken(store, token) {
  return store.registries.find((registry) => registry.token === token);
}

export function rootRegistry(store) {
  return registryByToken(store, "_registries");
}

export function publicRegistries(store) {
  return store.registries.filter((registry) => registry.published);
}

function referenceRows(store) {
  return registryByToken(store, "_references")?.rows ?? [];
}

export function referenceEntries(store) {
  return referenceRows(store).map((row) => ({
    id: row.Id ?? "",
    url: (row.URL ?? "").trim(),
    description: row.Description ?? ""
  }));
}

export function referenceUrl(store, referenceId) {
  const row = referenceRows(store).find((item) => item.Id === referenceId);
  const url = typeof row?.URL === "string" ? row.URL.trim() : "";
  return /^https?:\/\//i.test(url) ? url : "";
}

export function policyValues(store) {
  return (registryByToken(store, "_policies")?.rows ?? []).map((row) => row.Value).filter(Boolean);
}

function isPubliclyServedRegistry(registry) {
  return registry.published || registry.system;
}

function visibleColumns(registry) {
  if (registry.token === "_registries") {
    return registry.columns.filter((column) => column.name !== "Publish");
  }
  return registry.columns;
}

function shouldRenderPublicRow(registry, row) {
  return registry.token !== "_registries" || row.Publish !== "false";
}

export function childRegistries(store, token) {
  return store.registries.filter((registry) => registry.parentRegistry === token);
}

export function childKey(parentToken, childToken) {
  if (!parentToken || !childToken) return childToken;
  if (childToken.startsWith(`${parentToken}-`)) return childToken.slice(parentToken.length + 1);
  return childToken;
}

export function registryUrnFromToken(token) {
  return String(token).replaceAll("-", ":");
}

export function parentHasLikelyChildRow(parent, childToken) {
  if (!parent) return false;
  const key = childKey(parent.token, childToken);
  const urn = registryUrnFromToken(childToken);
  return parent.rows.some((row) => {
    const candidates = [row.Value, row.Name, row.Id, row.Reference].filter(Boolean).map((value) => String(value).trim());
    return candidates.includes(key) || candidates.includes(childToken) || candidates.includes(urn);
  });
}

export function generateRegistryXml(registry) {
  const token = registry.token;
  const entryNs = registry.namespace || `${REGISTRY_NAMESPACE_PREFIX}.${token}`;
  const optionsXml = registry.system
    ? `    <options>\n        <isSystemRegistry>true</isSystemRegistry>\n    </options>`
    : "    <options />";
  const rows = registry.rows.map((row) => {
    const cells = registry.columns.map((column) => {
      const value = row[column.name] ?? "";
      return `            <${column.name}>${escapeXml(value)}</${column.name}>`;
    }).join("\n");
    return `        <entry xmlns="${entryNs}">\n${cells}\n        </entry>`;
  }).join("\n");

  const dateElements = [["created", registry.created], ["last-updated", registry.lastUpdated]]
    .map(([name, value]) => [name, normalizeLegacyDate(value)])
    .filter(([, value]) => value)
    .map(([name, value]) => `<${name}>${escapeXml(value)}</${name}>`)
    .join("\n        ");
  return `<?xml version="1.0" encoding="UTF-8" ?>\n<registry xmlns="${ROOT_NAMESPACE}" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:schemaLocation="${ROOT_NAMESPACE} _nrs.xsd ${entryNs} ${escapeXml(token)}.xsd">\n${optionsXml}\n    <details>\n        <token>${escapeXml(token)}</token>\n        <title>${escapeXml(registry.title)}</title>\n        ${dateElements}\n        <parent-registry>${escapeXml(registry.parentRegistry)}</parent-registry>\n        <management-policy>${escapeXml(registry.managementPolicy)}</management-policy>\n        <description>${escapeXml(registry.description)}</description>${registry.notes ? `\n        <notes>${escapeXml(registry.notes)}</notes>` : ""}\n    </details>\n    <entries>\n${rows}\n    </entries>\n</registry>\n`;
}

export function generateRegistryXsd(registry) {
  const token = registry.token;
  const entryNs = registry.namespace || `${REGISTRY_NAMESPACE_PREFIX}.${token}`;
  const elements = registry.columns.map((column) => `            <xs:element name="${escapeXml(column.name)}" type="xs:string" minOccurs="${column.required ? "1" : "0"}" maxOccurs="1"/>`).join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<xs:schema\n        xmlns:xs="http://www.w3.org/2001/XMLSchema"\n        xmlns:tns="${entryNs}"\n        targetNamespace="${entryNs}"\n        elementFormDefault="qualified"\n        attributeFormDefault="unqualified">\n\n    <xs:complexType name="entryType">\n        <xs:sequence>\n${elements}\n        </xs:sequence>\n    </xs:complexType>\n\n    <xs:element name="entry" type="tns:entryType"/>\n</xs:schema>\n`;
}

export function generateSharedXsd() {
  return `<?xml version="1.0" encoding="UTF-8"?>\n<xs:schema\n        xmlns:xs="http://www.w3.org/2001/XMLSchema"\n        xmlns:tns="${ROOT_NAMESPACE}"\n        targetNamespace="${ROOT_NAMESPACE}"\n        elementFormDefault="qualified"\n        attributeFormDefault="unqualified">\n\n    <xs:element name="registry" type="tns:registryType"/>\n\n    <xs:complexType name="registryType">\n        <xs:sequence>\n            <xs:element name="options" type="tns:optionsType" minOccurs="0" maxOccurs="1"/>\n            <xs:element name="details" type="tns:detailsType" minOccurs="1" maxOccurs="1"/>\n            <xs:element name="entries" type="tns:entriesType" minOccurs="1" maxOccurs="1"/>\n        </xs:sequence>\n    </xs:complexType>\n\n    <xs:complexType name="optionsType">\n        <xs:sequence>\n            <xs:element name="isSystemRegistry" type="xs:boolean" minOccurs="0" maxOccurs="1"/>\n        </xs:sequence>\n    </xs:complexType>\n\n    <xs:complexType name="detailsType">\n        <xs:sequence>\n            <xs:element name="token" type="xs:token" minOccurs="1" maxOccurs="1"/>\n            <xs:element name="title" type="xs:string" minOccurs="1" maxOccurs="1"/>\n            <xs:element name="created" type="xs:date" minOccurs="0" maxOccurs="1"/>\n            <xs:element name="last-updated" type="xs:date" minOccurs="0" maxOccurs="1"/>\n            <xs:element name="parent-registry" type="xs:token" minOccurs="1" maxOccurs="1"/>\n            <xs:element name="management-policy" type="xs:string" minOccurs="1" maxOccurs="1"/>\n            <xs:element name="description" type="xs:string" minOccurs="1" maxOccurs="1"/>\n            <xs:element name="notes" type="xs:string" minOccurs="0" maxOccurs="1"/>\n        </xs:sequence>\n    </xs:complexType>\n\n    <xs:complexType name="entriesType">\n        <xs:sequence>\n            <xs:any minOccurs="0" maxOccurs="unbounded" processContents="lax"/>\n        </xs:sequence>\n    </xs:complexType>\n</xs:schema>\n`;
}

function xslReferenceChoose(columnName) {
  return `              <xsl:variable name="cell" select="*[local-name()='${escapeXml(columnName)}']"/>\n              <xsl:variable name="href" select="$nrs-references/*[local-name()='URL'][../*[local-name()='Id']/text() = $cell]"/>\n              <xsl:choose>\n                <xsl:when test="normalize-space($href) != ''"><a href="{$href}" target="_blank"><xsl:value-of select="$cell"/></a></xsl:when>\n                <xsl:otherwise><xsl:value-of select="$cell"/></xsl:otherwise>\n              </xsl:choose>`;
}

function xslCell(columnName, registry) {
  if (registry.token === "_registries" && columnName === "Id") {
    return `              <xsl:variable name="cell" select="*[local-name()='Id']"/>\n              <a href="{$cell}.xml"><xsl:value-of select="$cell"/></a>`;
  }
  if (columnName === "Reference") return xslReferenceChoose(columnName);
  return `              <xsl:variable name="cell" select="*[local-name()='${escapeXml(columnName)}']"/>\n              <xsl:choose>\n                <xsl:when test="starts-with(normalize-space($cell), 'http://') or starts-with(normalize-space($cell), 'https://')"><a href="{$cell}" target="_blank"><xsl:value-of select="$cell"/></a></xsl:when>\n                <xsl:otherwise><xsl:value-of select="$cell"/></xsl:otherwise>\n              </xsl:choose>`;
}

function xslChildLinks(store, registry) {
  const children = childRegistries(store, registry.token).filter((child) => child.published);
  if (!children.length) return "";
  const links = children
    .map((child) => `          <li><a href="${escapeXml(child.token)}.xml">${escapeXml(child.title || child.token)}</a></li>`)
    .join("\n");
  return `\n        <h3>Child Registries</h3>\n        <ul>\n${links}\n        </ul>`;
}

export function generateRegistryXsl(registry, store) {
  const title = escapeXml(registry.title);
  const columns = visibleColumns(registry);
  const headers = columns.map((column) => `              <th class="registry-column-${escapeXml(column.name)}">${escapeXml(column.name)}</th>`).join("\n");
  const cells = columns.map((column) => `              <td class="registry-column-${escapeXml(column.name)}">\n${xslCell(column.name, registry)}\n              </td>`).join("\n");
  const entrySelect = registry.token === "_registries"
    ? "/*[local-name()='registry']/*[local-name()='entries']/*[local-name()='entry'][not(*[local-name()='Publish'] = 'false')]"
    : "/*[local-name()='registry']/*[local-name()='entries']/*[local-name()='entry']";
  return `<?xml version="1.0" encoding="UTF-8" ?>
<xsl:stylesheet xmlns="http://www.w3.org/1999/xhtml" xmlns:xsl="http://www.w3.org/1999/XSL/Transform" version="1.0">
  <xsl:param name="nrs-references" select="document('./_references.xml')/*[local-name()='registry']/*[local-name()='entries']/*"/>
  <xsl:output method="html" encoding="UTF-8" indent="yes"/>
  <xsl:template match="/">
    <html>
      <head>
        <title>${title}</title>
        <style>
          body { font-family: Arial, sans-serif; margin: 2rem; color: #172033; }
          h1 { font-size: 1.8rem; margin-bottom: .25rem; }
          h3 { margin-bottom: .2rem; }
          .registry-detail { margin-top: 0; }
          .header { display: flex; align-items: center; gap: 1.25rem; margin-bottom: 1.5rem; }
          .header img { width: 96px; height: auto; }
          .header h1 { margin: .2rem 0 0; }
          .header h2 { font-size: .95rem; font-weight: normal; margin: 0; color: #5c667a; }
          table { border-collapse: collapse; table-layout: fixed; width: 100%; }
          th, td { border: 1px solid #cfd6e4; overflow-wrap: anywhere; padding: .45rem .55rem; text-align: left; vertical-align: top; }
          th { background: #edf2f7; }
          tr:nth-child(even) td { background: #fafbfd; }
          .registry-column-Id { width: 20%; }
          .registry-column-Description { width: 42%; }
          .registry-column-Reference { width: 38%; }
        </style>
      </head>
      <body>
        <div class="header"><a href="https://www.nena.org" target="_blank"><img src="resources/nena-logo-small.png" alt="NENA: The 9-1-1 Association"/></a><div><h2>NENA: The 9-1-1 Association</h2><h1><a href="_registries.xml">NENA Registry System</a></h1></div></div>
        <h1><xsl:value-of select="/*[local-name()='registry']/*[local-name()='details']/*[local-name()='title']"/></h1>
        <p><a href="{/*[local-name()='registry']/*[local-name()='details']/*[local-name()='token']}.xml?download">download xml</a> | <a href="{/*[local-name()='registry']/*[local-name()='details']/*[local-name()='token']}.xsd?download">download schema</a> | <a href="{/*[local-name()='registry']/*[local-name()='details']/*[local-name()='token']}.json">json</a></p>
        <h3>Created</h3><p class="registry-detail"><xsl:value-of select="/*[local-name()='registry']/*[local-name()='details']/*[local-name()='created']"/></p>
        <h3>Last Updated</h3><p class="registry-detail"><xsl:value-of select="/*[local-name()='registry']/*[local-name()='details']/*[local-name()='last-updated']"/></p>
        <h3>Parent Registry</h3><p class="registry-detail"><xsl:choose><xsl:when test="normalize-space(/*[local-name()='registry']/*[local-name()='details']/*[local-name()='parent-registry']) != ''"><a href="{/*[local-name()='registry']/*[local-name()='details']/*[local-name()='parent-registry']}.xml"><xsl:value-of select="/*[local-name()='registry']/*[local-name()='details']/*[local-name()='parent-registry']"/></a></xsl:when><xsl:otherwise>None</xsl:otherwise></xsl:choose></p>
        <h3>Management Policy</h3><p class="registry-detail"><xsl:value-of select="/*[local-name()='registry']/*[local-name()='details']/*[local-name()='management-policy']"/></p>
        <h3>Description</h3><p class="registry-detail"><xsl:value-of select="/*[local-name()='registry']/*[local-name()='details']/*[local-name()='description']"/></p>
        <xsl:if test="normalize-space(/*[local-name()='registry']/*[local-name()='details']/*[local-name()='notes']) != ''"><h3>Note</h3><p class="registry-detail"><xsl:value-of select="/*[local-name()='registry']/*[local-name()='details']/*[local-name()='notes']"/></p></xsl:if>${xslChildLinks(store, registry)}
        <h2>Entries</h2>
        <table>
          <thead>
            <tr>
${headers}
            </tr>
          </thead>
          <tbody>
            <xsl:for-each select="${entrySelect}">
            <tr>
${cells}
            </tr>
            </xsl:for-each>
          </tbody>
        </table>
      </body>
    </html>
  </xsl:template>
</xsl:stylesheet>
`;
}

export function registryJson(registry) {
  return {
    token: registry.token,
    title: registry.title,
    created: registry.created,
    lastUpdated: registry.lastUpdated,
    parentRegistry: registry.parentRegistry,
    managementPolicy: registry.managementPolicy,
    description: registry.description,
    notes: registry.notes,
    published: registry.published,
    columns: registry.columns.map((column) => column.name),
    entries: registry.rows.map((row) => Object.fromEntries(registry.columns.map((column) => [column.name, row[column.name] ?? ""])))
  };
}

function linkedValueHtml(value, columnName, registry, store) {
  const text = value ?? "";
  if (registry.token === "_registries" && columnName === "Id") {
    return `<a href="${encodeURIComponent(text)}.html">${escapeHtml(text)}</a>`;
  }
  const refUrl = columnName === "Reference" ? referenceUrl(store, text) : "";
  if (refUrl) return `<a href="${escapeHtml(refUrl)}" target="_blank">${escapeHtml(text)}</a>`;
  if (/^https?:\/\//.test(text.trim())) return `<a href="${escapeHtml(text.trim())}" target="_blank">${escapeHtml(text)}</a>`;
  return escapeHtml(text);
}

export function renderRegistryHtml(registry, store) {
  const columns = visibleColumns(registry);
  const headers = columns.map((column) => `<th scope="col" class="registry-column-${escapeHtml(column.name)}">${escapeHtml(column.name)}</th>`).join("");
  const rows = registry.rows
    .filter((row) => shouldRenderPublicRow(registry, row))
    .map((row) => `<tr>${columns.map((column) => `<td class="registry-column-${escapeHtml(column.name)}">${linkedValueHtml(row[column.name] ?? "", column.name, registry, store)}</td>`).join("")}</tr>`)
    .join("");
  const parent = registry.parentRegistry ? `<a href="${encodeURIComponent(registry.parentRegistry)}.html">${escapeHtml(registry.parentRegistry)}</a>` : "None";
  const notes = registry.notes ? `<details class="registry-notes"><summary>Registry notes</summary><p>${escapeHtml(registry.notes)}</p></details>` : "";
  const children = childRegistries(store, registry.token).filter((child) => child.published);
  const childLinks = children.length
    ? `<section class="registry-children"><h2>Child Registries</h2><ul>${children.map((child) => `<li><a href="${encodeURIComponent(child.token)}.html">${escapeHtml(child.title || child.token)}</a></li>`).join("")}</ul></section>`
    : "";
  const indexLink = registry.token === "_registries" ? "" : '<a class="button" href="_registries.html">Registry Index</a>';
  const xmlLink = `<a class="button button-primary" href="${encodeURIComponent(registry.token)}.xml?download" download>Download XML</a>`;
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(registry.title)} | NENA Registry System</title>
<link rel="stylesheet" href="/nrs/registry/resources/registry.css"></head><body>
<header class="masthead"><div class="page masthead-inner">
  <a class="masthead-logo" href="https://www.nena.org/"><img src="/nrs/registry/resources/nena-logo-small.png" alt="NENA: The 9-1-1 Association" width="170" height="130"></a>
  <a class="masthead-title" href="/">NENA Registry System</a>
</div></header>
<main class="page public-preview">
  <div class="registry-heading"><h1>${escapeHtml(registry.title)}</h1><nav class="actions" aria-label="Registry navigation">${indexLink}${xmlLink}</nav></div>
  <dl class="registry-meta">
    <div><dt>Created</dt><dd>${escapeHtml(normalizeLegacyDate(registry.created) || "Unknown")}</dd></div>
    <div><dt>Last updated</dt><dd>${escapeHtml(normalizeLegacyDate(registry.lastUpdated) || "Unknown")}</dd></div>
    <div><dt>Parent registry</dt><dd>${parent}</dd></div>
    <div><dt>Management policy</dt><dd>${escapeHtml(registry.managementPolicy || "None")}</dd></div>
  </dl>
  <section class="registry-description"><h2>Description</h2><p>${escapeHtml(registry.description)}</p>${notes}</section>
  ${childLinks}
  <h2 id="entries">Entries</h2>
  <div class="table-wrap" role="region" aria-labelledby="entries" tabindex="0"><table><thead><tr>${headers}</tr></thead><tbody>${rows}</tbody></table></div>
</main></body></html>`;
}

export function generateRootRegistries(store) {
  const root = rootRegistry(store);
  if (!root) return;
  root.rows = store.registries
    .filter((registry) => registry.token !== "_registries")
    .map((registry) => ({
      Publish: registry.published ? "true" : "false",
      Id: registry.token,
      Description: registry.indexDescription ?? registry.description,
      Reference: registry.reference ?? registry.rows[0]?.Reference ?? "(None)"
    }));
}

export async function writePublicArtifacts(store, outDir = "public/nrs/registry") {
  generateRootRegistries(store);
  const resourceDir = path.join(outDir, "resources");
  await mkdir(resourceDir, { recursive: true });
  for (const name of ["nena-logo-small.png", "registry.css"]) {
    await copyFile(new URL(`./assets/${name}`, import.meta.url), path.join(resourceDir, name));
  }
  for (const file of await readdir(outDir)) {
    if (/^[^/]+\.(xml|xsd|xsl|json|html)$/.test(file)) {
      await unlink(path.join(outDir, file));
    }
  }
  await writeFile(path.join(outDir, "_nrs.xsd"), generateSharedXsd());
  for (const registry of store.registries) {
    if (!isPubliclyServedRegistry(registry)) continue;
    await writeFile(path.join(outDir, `${registry.token}.xml`), generateRegistryXml(registry));
    await writeFile(path.join(outDir, `${registry.token}.xsd`), generateRegistryXsd(registry));
    await writeFile(path.join(outDir, `${registry.token}.xsl`), generateRegistryXsl(registry, store));
    await writeFile(path.join(outDir, `${registry.token}.json`), JSON.stringify(registryJson(registry), null, 2) + "\n");
    await writeFile(path.join(outDir, `${registry.token}.html`), renderRegistryHtml(registry, store));
  }
}

export async function listArtifactFiles(dir = "public/nrs/registry") {
  if (!existsSync(dir)) return [];
  return (await readdir(dir)).map((file) => path.join(dir, file));
}

export function clone(value) {
  return JSON.parse(JSON.stringify(value));
}
