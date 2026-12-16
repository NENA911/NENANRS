import { chmod, mkdir, cp, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { activeRegistryDirectory, activeStoreFile } from "../src/release-paths.mjs";

const outRoot = "deploy";
const bundleRoot = path.join(outRoot, "nena-nrs-prototype");
const archive = path.join(outRoot, "nena-nrs-prototype.tar.gz");

async function copyRequired(source, target) {
  if (!existsSync(source)) {
    throw new Error(`Missing required deployment input: ${source}`);
  }
  await cp(source, target, { recursive: true });
}

async function main() {
  await mkdir(outRoot, { recursive: true });
  await rm(bundleRoot, { recursive: true, force: true });
  await rm(archive, { force: true });
  await mkdir(bundleRoot, { recursive: true });

  await copyRequired("package.json", path.join(bundleRoot, "package.json"));
  await copyRequired("README.md", path.join(bundleRoot, "README.md"));
  await copyRequired("DEPLOY_HOSTINGER.md", path.join(bundleRoot, "DEPLOY_HOSTINGER.md"));
  await copyRequired("src", path.join(bundleRoot, "src"));
  await copyRequired(activeStoreFile(process.env.NRS_STORE), path.join(bundleRoot, "data/store.json"));
  await copyRequired(activeRegistryDirectory(process.env.NRS_STORE), path.join(bundleRoot, "public/nrs/registry"));

  await writeFile(path.join(bundleRoot, "PROTOTYPE_WARNING.txt"), [
    "NENA NRS prototype deployment bundle.",
    "Private archive: the store may contain password hashes and draft data.",
    "Configure HTTPS and strong bootstrap credentials before exposing the editor.",
    ""
  ].join("\n"));

  const result = spawnSync("tar", ["-czf", archive, "-C", outRoot, "nena-nrs-prototype"], {
    encoding: "utf8"
  });
  if (result.status !== 0) {
    throw new Error(result.stderr || "tar failed");
  }
  await chmod(archive, 0o600);

  console.log(`Created ${archive}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
