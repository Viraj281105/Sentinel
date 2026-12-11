// Release notes for one version, taken from CHANGELOG.md (Keep a Changelog).
//
//   node scripts/release/notes.mjs v0.2.0 > notes.md
//
// A release without its own `## [X.Y.Z]` section fails: write the changelog first.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { parseTag } from "./version.mjs";

export function releaseNotes(changelog, tag) {
  const version = parseTag(tag);
  const lines = changelog.split(/\r?\n/);
  const heading = new RegExp(`^## \\[${version.replace(/[.+-]/g, "\\$&")}\\](\\s|$)`);
  const start = lines.findIndex((l) => heading.test(l));
  if (start < 0) throw new Error(`CHANGELOG.md has no "## [${version}]" section; move the Unreleased notes under it first`);
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) {
    if (/^## \[/.test(lines[i])) {
      end = i;
      break;
    }
  }
  const body = lines.slice(start + 1, end).join("\n").replace(/^\s*-{3,}\s*$/gm, "").trim();
  if (!body) throw new Error(`the CHANGELOG.md section for ${version} is empty`);
  return body + "\n";
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
  try {
    process.stdout.write(releaseNotes(readFileSync(join(root, "CHANGELOG.md"), "utf8"), process.argv[2] ?? ""));
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
