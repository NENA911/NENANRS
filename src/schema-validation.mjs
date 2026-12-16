import { spawnSync } from "node:child_process";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { escapeXml, ROOT_NAMESPACE } from "./nrs-core.mjs";

function xmllint(args, input) {
  const result = spawnSync("xmllint", ["--nonet", "--noout", ...args], { input, encoding: "utf8", timeout: 10000 });
  if (result.error) throw new Error(`Could not run xmllint: ${result.error.message}`);
  return result;
}

export async function validateRegistryDirectory(directory) {
  const files = await readdir(directory).catch(error => {
    if (error.code === "ENOENT") throw new Error("No registry artifacts found. Generate a release first.");
    throw error;
  });
  const xml = files.filter(name => name.endsWith(".xml"));
  const failures = [];
  if (!xml.includes("_registries.xml")) throw new Error("Registry index XML is missing.");
  const schemaLocation = name => escapeXml(pathToFileURL(path.resolve(directory, name)).href);
  for (const name of xml) {
    const entrySchema = name.replace(/\.xml$/, ".xsd");
    const schema = await readFile(path.join(directory, entrySchema), "utf8");
    const namespace = schema.match(/\btargetNamespace="([^"]+)"/)?.[1];
    if (!namespace) throw new Error(`Missing target namespace in ${entrySchema}.`);
    const wrapper = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
      <xs:import namespace="${ROOT_NAMESPACE}" schemaLocation="${schemaLocation("_nrs.xsd")}"/>
      <xs:import namespace="${namespace}" schemaLocation="${schemaLocation(entrySchema)}"/>
    </xs:schema>`;
    const result = xmllint(["--schema", "-", path.resolve(directory, name)], wrapper);
    if (result.status !== 0) failures.push(`${name}: ${result.stderr.trim()}`);
  }
  for (const name of files.filter(file => /\.(xsd|xsl)$/.test(file))) {
    const result = xmllint([path.resolve(directory, name)]);
    if (result.status !== 0) failures.push(`${name}: ${result.stderr.trim()}`);
  }
  if (failures.length) throw new Error(`${failures.length} invalid artifacts:\n${failures.join("\n")}`);
  return xml.length;
}
