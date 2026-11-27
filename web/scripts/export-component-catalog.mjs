import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";

const webDirectory = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const repositoryDirectory = resolve(webDirectory, "..");
const sourcePath = resolve(webDirectory, "src/entities/component-catalog/model/catalog.ts");
const outputPath = resolve(repositoryDirectory, "internal/services/componentcatalog/catalog.json");

const temporaryDirectory = await mkdtemp(resolve(tmpdir(), "sketchbox-component-catalog-"));
try {
  execFileSync(
    process.execPath,
    [
      resolve(webDirectory, "node_modules/typescript/bin/tsc"),
      "--target",
      "ES2022",
      "--module",
      "ESNext",
      "--moduleResolution",
      "bundler",
      "--skipLibCheck",
      "--ignoreConfig",
      "--outDir",
      temporaryDirectory,
      sourcePath,
    ],
    { cwd: webDirectory, stdio: "inherit" },
  );

  const javascriptPath = resolve(temporaryDirectory, "catalog.js");
  const outputText = await readFile(javascriptPath, "utf8");
  const moduleURL = `data:text/javascript;base64,${Buffer.from(outputText).toString("base64")}`;
  const catalogModule = await import(moduleURL);
  const catalog = {
    snapshot: catalogModule.componentCatalogSnapshot,
    categories: catalogModule.componentCategories,
    components: catalogModule.componentCatalog,
  };

  if (!catalog.snapshot || !Array.isArray(catalog.categories) || !Array.isArray(catalog.components)) {
    throw new Error("Component catalog module is missing its expected exports");
  }

  await writeFile(outputPath, `${JSON.stringify(catalog, null, 2)}\n`, "utf8");
} finally {
  await rm(temporaryDirectory, { recursive: true, force: true });
}
