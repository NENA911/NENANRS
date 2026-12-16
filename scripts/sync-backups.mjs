import { spawn } from "node:child_process";

const backupDir = process.env.NRS_BACKUP_DIR || "data/backups";
const targets = (process.env.NRS_BACKUP_TARGETS || "")
  .split(",")
  .map((item) => item.trim())
  .filter(Boolean)
  .map((item) => {
    const [name, url] = item.includes("=") ? item.split("=", 2) : [item.replace(/[^A-Za-z0-9]/g, "_").toUpperCase(), item];
    return { name: name.toUpperCase().replace(/[^A-Z0-9]/g, "_"), url };
  });

if (!targets.length) {
  console.error("Set NRS_BACKUP_TARGETS, for example: aws=s3://bucket/nrs,backblaze=s3://bucket/nrs");
  process.exit(1);
}

function run(command, args, env) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: "inherit", env: { ...process.env, ...env } });
    child.on("exit", (code) => code === 0 ? resolve() : reject(new Error(`${command} exited ${code}`)));
  });
}

for (const target of targets) {
  const profile = process.env[`NRS_BACKUP_PROFILE_${target.name}`];
  const endpoint = process.env[`NRS_BACKUP_ENDPOINT_${target.name}`];
  const args = ["s3", "sync", backupDir, target.url, "--delete"];
  if (profile) args.push("--profile", profile);
  if (endpoint) args.push("--endpoint-url", endpoint);
  console.log(`Syncing ${backupDir} to ${target.url}`);
  await run("aws", args, {});
}
