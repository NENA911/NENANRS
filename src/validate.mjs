import { activeRegistryDirectory } from "./release-paths.mjs";
import { validateRegistryDirectory } from "./schema-validation.mjs";

try {
  const count = await validateRegistryDirectory(process.argv[2] ?? activeRegistryDirectory(process.env.NRS_STORE));
  console.log(`Validated ${count} registry XML documents against their schemas.`);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
