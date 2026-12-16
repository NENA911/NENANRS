import { createHash } from "node:crypto";

export function editFingerprint(registry, rowIndex) {
  const rows = rowIndex === undefined ? registry.rows : [registry.rows[rowIndex]];
  return createHash("sha256").update(JSON.stringify([registry.columns, registry.rows.length, rows])).digest("hex");
}

export function requireUnchangedDraft(registry, change) {
  if (!change.expected || editFingerprint(registry, change.rowIndex) !== change.expected) {
    throw new Error("The registry changed after this edit was staged, or this is an older draft. Remove this change and stage it again.");
  }
}
