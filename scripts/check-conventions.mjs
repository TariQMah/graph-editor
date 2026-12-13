// Offline integrity check for the installed coding-agent-conventions snapshot.
// It mirrors `coding-tooling conventions check`: the module selection in conventions.json, the
// lock, and every managed file under .conventions/ must agree. It does not prove freshness;
// refresh the snapshot with `coding-tooling conventions update` (see AGENTS.md).
import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = fileURLToPath(new URL("../", import.meta.url));
const snapshotDir = path.join(rootDir, ".conventions");
const failures = [];

const manifest = await readJson("conventions.json");
const lock = await readJson("conventions.lock.json");

if (manifest.registry !== "coding-agent-conventions") {
  failures.push(`conventions.json: registry must be "coding-agent-conventions"`);
}

const selected = sorted(manifest.modules ?? []);
const requested = sorted(lock.requestedModules ?? []);
if (selected.join(",") !== requested.join(",")) {
  failures.push(
    `conventions.lock.json: requestedModules [${requested}] do not match conventions.json modules [${selected}]; run coding-tooling conventions update`,
  );
}

const resolved = new Set(lock.resolvedModules ?? []);
for (const moduleName of ["base", ...selected]) {
  if (!resolved.has(moduleName)) {
    failures.push(`conventions.lock.json: resolvedModules is missing "${moduleName}"`);
  }
}

const lockedFiles = lock.files ?? {};
const snapshotFiles = await listFiles(snapshotDir);
for (const relativePath of snapshotFiles) {
  if (!(relativePath in lockedFiles)) {
    failures.push(`.conventions/${relativePath}: not recorded in conventions.lock.json`);
  }
}
for (const [relativePath, expectedDigest] of Object.entries(lockedFiles)) {
  const moduleName = relativePath.match(/^modules\/([^/]+)\//)?.[1];
  if (moduleName && !resolved.has(moduleName)) {
    failures.push(
      `conventions.lock.json: ${relativePath} belongs to unresolved module ${moduleName}`,
    );
  }
  let content;
  try {
    // Lock entries are independent; sequential reads keep the report order stable.
    // oxlint-disable-next-line no-await-in-loop
    content = await readFile(path.join(snapshotDir, relativePath));
  } catch {
    failures.push(`.conventions/${relativePath}: missing managed file`);
    continue;
  }
  const actualDigest = createHash("sha256").update(content).digest("hex");
  if (actualDigest !== expectedDigest) {
    failures.push(
      `.conventions/${relativePath}: content differs from the lock; managed snapshots are not edited locally (record exceptions in AGENTS.md)`,
    );
  }
}

const agents = await readFile(path.join(rootDir, "AGENTS.md"), "utf8");
if (!agents.includes("## Repository-local convention exceptions")) {
  failures.push("AGENTS.md: missing the `## Repository-local convention exceptions` section");
}

if (failures.length > 0) {
  process.stderr.write(
    `Convention snapshot check failed:\n${failures.map((failure) => `- ${failure}`).join("\n")}\n`,
  );
  process.exit(1);
}

process.stdout.write(
  `Convention snapshot check passed (${selected.length} selected modules, ${snapshotFiles.length} managed files).\n`,
);

function sorted(values) {
  return [...values].sort((left, right) => left.localeCompare(right));
}

async function readJson(relativePath) {
  return JSON.parse(await readFile(path.join(rootDir, relativePath), "utf8"));
}

async function listFiles(directory, prefix = "") {
  const entries = await readdir(directory, { withFileTypes: true });
  const nested = await Promise.all(
    entries.map(async (entry) => {
      const relativePath = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        return listFiles(path.join(directory, entry.name), relativePath);
      }
      return [relativePath];
    }),
  );
  return sorted(nested.flat());
}
