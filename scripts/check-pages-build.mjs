// Checks the GitHub Pages playground artifact produced by `bun run build:pages`: the entry
// document must load only assets that exist in the artifact under the project-site base path.
import { access, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = fileURLToPath(new URL("../", import.meta.url));
const artifactDir = path.join(rootDir, "dist-examples");
const basePath = "/graph-editor/";
const failures = [];

let html = "";
try {
  html = await readFile(path.join(artifactDir, "index.html"), "utf8");
} catch {
  failures.push("dist-examples/index.html: missing; run `bun run build:pages` first");
}

if (html) {
  if (!/<title>[^<]+<\/title>/.test(html)) {
    failures.push("dist-examples/index.html: missing a document title");
  }
  if (!html.includes('<div id="root"></div>')) {
    failures.push("dist-examples/index.html: missing the playground mount point");
  }
  const references = [...html.matchAll(/\b(?:src|href)="([^"]+)"/g)].map((match) => match[1]);
  const localReferences = references.filter((reference) => !/^(?:https?:)?\/\//.test(reference));
  if (!localReferences.some((reference) => reference.endsWith(".js"))) {
    failures.push("dist-examples/index.html: does not load a script bundle");
  }
  await Promise.all(
    localReferences.map(async (reference) => {
      if (!reference.startsWith(basePath)) {
        failures.push(
          `dist-examples/index.html: ${reference} is outside the ${basePath} base path`,
        );
        return;
      }
      try {
        await access(path.join(artifactDir, reference.slice(basePath.length)));
      } catch {
        failures.push(`dist-examples/index.html: ${reference} is not in the artifact`);
      }
    }),
  );
}

if (failures.length > 0) {
  process.stderr.write(
    `Pages build check failed:\n${failures.map((failure) => `- ${failure}`).join("\n")}\n`,
  );
  process.exit(1);
}

process.stdout.write("Pages build check passed.\n");
