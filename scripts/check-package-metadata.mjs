// Static check that package and release metadata describe the public surface that the build and
// smoke test exercise. Runs without a build; `smoke:package` then proves the built entry points.
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = fileURLToPath(new URL("../", import.meta.url));
const repositorySlug = "moritzbrantner/graph-editor";
const failures = [];

const manifest = JSON.parse(await readText("package.json"));
const smokeScript = await readText("scripts/smoke-package-exports.ts");
const releaseNotes = await readText("RELEASE_NOTES.md");

expectEqual("name", manifest.name, "@moritzbrantner/graph-editor");
expectEqual("license", manifest.license, "MIT");
expectEqual("type", manifest.type, "module");
expectEqual("private", manifest.private, false);
expectEqual("publishConfig.access", manifest.publishConfig?.access, "public");
expectEqual("files", JSON.stringify(manifest.files), JSON.stringify(["dist"]));
expectEqual(
  "repository.url",
  manifest.repository?.url,
  `git+https://github.com/${repositorySlug}.git`,
);
expectEqual("homepage", manifest.homepage, `https://github.com/${repositorySlug}#readme`);
expectEqual("bugs.url", manifest.bugs?.url, `https://github.com/${repositorySlug}/issues`);
expectFile("LICENSE");

const exportsMap = manifest.exports ?? {};
const rootExport = exportsMap["."];
if (!rootExport) {
  failures.push('package.json: exports must declare "."');
} else {
  expectEqual("main", manifest.main, rootExport.import);
  expectEqual("types", manifest.types, rootExport.types);
}

const buildEntries = new Set(manifest.scripts?.build?.match(/src\/[\w-]+\.tsx?/g) ?? []);
const exportedEntries = new Set();
for (const [subpath, target] of Object.entries(exportsMap)) {
  const label = `exports["${subpath}"]`;
  const keys = Object.keys(target ?? {});
  if (keys.join(",") !== "types,import") {
    failures.push(`package.json: ${label} must declare exactly "types" then "import"`);
    continue;
  }
  const entryName = target.import.match(/^\.\/dist\/([\w-]+)\.js$/)?.[1];
  if (!entryName || target.types !== `./dist/${entryName}.d.ts`) {
    failures.push(`package.json: ${label} must map to ./dist/<entry>.js and ./dist/<entry>.d.ts`);
    continue;
  }
  const expectedSubpath = entryName === "index" ? "." : `./${entryName}`;
  if (subpath !== expectedSubpath) {
    failures.push(
      `package.json: ${label} points at dist/${entryName}; expected "${expectedSubpath}"`,
    );
  }
  const sourceEntry = [`src/${entryName}.ts`, `src/${entryName}.tsx`].find((candidate) =>
    existsSync(path.join(rootDir, candidate)),
  );
  if (!sourceEntry) {
    failures.push(`package.json: ${label} has no src/${entryName}.ts(x) entry module`);
    continue;
  }
  exportedEntries.add(sourceEntry);
  if (!buildEntries.has(sourceEntry)) {
    failures.push(`package.json: scripts.build does not build ${sourceEntry} for ${label}`);
  }
  const specifier = subpath === "." ? manifest.name : `${manifest.name}/${subpath.slice(2)}`;
  if (
    !smokeScript.includes(`specifier: "${specifier}",\n    path: "..${target.import.slice(1)}"`)
  ) {
    failures.push(`scripts/smoke-package-exports.ts: ${specifier} must smoke ${target.import}`);
  }
}
for (const buildEntry of buildEntries) {
  if (!exportedEntries.has(buildEntry)) {
    failures.push(`package.json: scripts.build builds ${buildEntry}, which no export exposes`);
  }
}
for (const [, specifier] of smokeScript.matchAll(/specifier: "([^"]+)"/g)) {
  const subpath =
    specifier === manifest.name ? "." : `./${specifier.slice(manifest.name.length + 1)}`;
  if (!(subpath in exportsMap)) {
    failures.push(`scripts/smoke-package-exports.ts: ${specifier} is not a package export`);
  }
}

const releaseHeading = releaseNotes.match(/^# (\S+) (\d+\.\d+\.\d+\S*)$/m);
if (!releaseHeading) {
  failures.push("RELEASE_NOTES.md: first heading must be `# <package> <version>`");
} else {
  expectEqual("RELEASE_NOTES.md package", releaseHeading[1], manifest.name);
  expectEqual("RELEASE_NOTES.md version", releaseHeading[2], manifest.version);
}

if (failures.length > 0) {
  process.stderr.write(
    `Package metadata check failed:\n${failures.map((failure) => `- ${failure}`).join("\n")}\n`,
  );
  process.exit(1);
}

process.stdout.write(
  `Package metadata check passed (${Object.keys(exportsMap).length} export entry points).\n`,
);

function expectEqual(field, actual, expected) {
  if (actual !== expected) {
    failures.push(
      `${field}: expected ${JSON.stringify(expected)}, found ${JSON.stringify(actual)}`,
    );
  }
}

function expectFile(relativePath) {
  if (!existsSync(path.join(rootDir, relativePath))) {
    failures.push(`${relativePath}: missing`);
  }
}

async function readText(relativePath) {
  return readFile(path.join(rootDir, relativePath), "utf8");
}
