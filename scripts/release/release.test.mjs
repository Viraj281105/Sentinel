// node --test scripts/release/release.test.mjs
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { releaseNotes } from "./notes.mjs";
import { checkVersions, isPrerelease, parseTag, readVersions, setVersion } from "./version.mjs";
import { manifests, PACKAGE_ID } from "./winget.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

function copyOfRepoVersionFiles() {
  const dir = mkdtempSync(join(tmpdir(), "sentinel-release-"));
  for (const f of ["Cargo.toml", "package.json", "package-lock.json"]) cpSync(join(root, f), join(dir, f));
  mkdirSync(join(dir, "src-tauri"));
  cpSync(join(root, "src-tauri", "tauri.conf.json"), join(dir, "src-tauri", "tauri.conf.json"));
  return dir;
}

test("tags: only vX.Y.Z and its alpha, beta and rc pre-releases", () => {
  assert.equal(parseTag("v1.2.3"), "1.2.3");
  assert.equal(parseTag("refs/tags/v0.2.0-rc.1"), "0.2.0-rc.1");
  for (const bad of ["1.2.3", "v1.2", "v1.2.3-preview", "v01.2.3", "v1.2.3-rc"]) assert.throws(() => parseTag(bad));
  assert.equal(isPrerelease("0.2.0-beta.2"), true);
  assert.equal(isPrerelease("0.2.0"), false);
});

test("the repository's versions agree with each other", () => {
  const versions = new Set(readVersions(root).map((v) => v.version));
  assert.equal(versions.size, 1, `versions differ: ${[...versions].join(", ")}`);
});

test("set writes every place, check then passes, and a dependency's version is untouched", () => {
  const dir = copyOfRepoVersionFiles();
  setVersion(dir, "9.8.7-rc.1");
  assert.deepEqual(checkVersions(dir, "v9.8.7-rc.1"), []);
  assert.equal(checkVersions(dir, "v9.8.7").length, 5);
  const cargo = readFileSync(join(dir, "Cargo.toml"), "utf8");
  assert.match(cargo, /\[workspace\.package\]\r?\nversion = "9\.8\.7-rc\.1"/);
  assert.equal((cargo.match(/9\.8\.7-rc\.1/g) ?? []).length, 1);
});

test("check names the file that is behind", () => {
  const dir = copyOfRepoVersionFiles();
  setVersion(dir, "2.0.0");
  const pkg = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
  pkg.version = "1.9.9";
  writeFileSync(join(dir, "package.json"), JSON.stringify(pkg));
  assert.deepEqual(checkVersions(dir, "v2.0.0"), ["package.json: 1.9.9, expected 2.0.0"]);
});

test("release notes come from the version's own changelog section", () => {
  const log = "# Changelog\n\n## [Unreleased]\n\n## [0.2.0] - 2026-12-20\n\n### Added\n- Tour\n\n---\n\n## [0.1.0] - 2026-10-14\n\n- First\n";
  assert.equal(releaseNotes(log, "v0.2.0"), "### Added\n- Tour\n");
  assert.throws(() => releaseNotes(log, "v0.3.0"), /no "## \[0\.3\.0\]" section/);
  assert.throws(() => releaseNotes("## [0.4.0]\n\n## [0.3.0]\n", "v0.4.0"), /empty/);
});

test("the changelog has an Unreleased section to collect changes in", () => {
  assert.match(readFileSync(join(root, "CHANGELOG.md"), "utf8"), /^## \[Unreleased\]/m);
});

test("winget manifests carry the version, the https URL and the checksum", () => {
  const sha = "a".repeat(64);
  const m = manifests("v0.2.0", "https://github.com/Viraj281105/Sentinel/releases/download/v0.2.0/Sentinel_0.2.0_x64-setup.exe", sha);
  assert.deepEqual(Object.keys(m).sort(), [`${PACKAGE_ID}.installer.yaml`, `${PACKAGE_ID}.locale.en-US.yaml`, `${PACKAGE_ID}.yaml`]);
  const installer = m[`${PACKAGE_ID}.installer.yaml`];
  assert.match(installer, /PackageVersion: 0\.2\.0/);
  assert.match(installer, /InstallerSha256: A{64}/);
  assert.match(installer, /Scope: user/);
  assert.match(m[`${PACKAGE_ID}.locale.en-US.yaml`], /License: Apache-2\.0/);
  assert.throws(() => manifests("v0.2.0", "http://example.com/x.exe", sha), /https/);
  assert.throws(() => manifests("v0.2.0", "https://example.com/x.exe", "abc"), /SHA-256/);
});
