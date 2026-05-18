import { spawnSync } from "node:child_process";
import { listArtifactFiles } from "./nrs-core.mjs";

const files = (await listArtifactFiles()).filter((file) => file.endsWith(".xml") || file.endsWith(".xsd") || file.endsWith(".xsl"));
let failures = 0;

for (const file of files) {
  const result = spawnSync("python3", ["-c", "import sys, xml.etree.ElementTree as ET; ET.parse(sys.argv[1])", file], {
    encoding: "utf8"
  });
  if (result.status !== 0) {
    failures += 1;
    console.error(`Invalid XML: ${file}`);
    console.error(result.stderr.trim());
  }
}

if (failures) {
  console.error(`${failures} validation failure(s).`);
  process.exit(1);
}

console.log(`Validated ${files.length} XML/XSD/XSL files.`);
