// One version for everything a release ships (docs/RELEASING.md).
//
//   node scripts/release/version.mjs set 0.2.0        # write it everywhere before tagging
//   node scripts/release/version.mjs check v0.2.0     # the release workflow: tag == every file
//   node scripts/release/version.mjs show
//
// The places: the Cargo workspace (every crate and the app take it from there), package.json
// and its lockfile, and the Tauri configuration (which names the installer).
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-(alpha|beta|rc)\.(0|[1-9]\d*))?$/;
// The [workspace.package] table's own version line, not a dependency's.
const WORKSPACE_VERSION = /(\[workspace\.package\][^[]*?\nversion\s*=\s*")([^"]*)(")/;

export function parseTag(tag) {
  const t = String(tag).replace(/^refs\/tags\//, "");
  if (!t.startsWith("v") || !SEMVER.test(t.slice(1))) {
    throw new Error(`not a release tag: ${tag} (expected vX.Y.Z or vX.Y.Z-alpha|beta|rc.N)`);
  }
  return t.slice(1);
}

export function isPrerelease(version) {
  return version.includes("-");
}

const readJson = (file) => JSON.parse(readFileSync(file, "utf8"));
const writeJson = (file, data) => writeFileSync(file, JSON.stringify(data, null, 2) + "\n");

export function readVersions(root) {
  const lock = readJson(join(root, "package-lock.json"));
  return [
    { file: "Cargo.toml [workspace.package]", version: WORKSPACE_VERSION.exec(readFileSync(join(root, "Cargo.toml"), "utf8"))?.[2] ?? null },
    { file: "package.json", version: readJson(join(root, "package.json")).version ?? null },
    { file: "package-lock.json", version: lock.version ?? null },
    { file: 'package-lock.json packages[""]', version: lock.packages?.[""]?.version ?? null },
    { file: "src-tauri/tauri.conf.json", version: readJson(join(root, "src-tauri", "tauri.conf.json")).version ?? null },
  ];
}

export function setVersion(root, version) {
  if (!SEMVER.test(version)) throw new Error(`not a supported version: ${version}`);
  const cargo = join(root, "Cargo.toml");
  const text = readFileSync(cargo, "utf8");
  if (!WORKSPACE_VERSION.test(text)) throw new Error("no [workspace.package] version in Cargo.toml");
  writeFileSync(cargo, text.replace(WORKSPACE_VERSION, (_, a, __, c) => `${a}${version}${c}`));
  const pkg = readJson(join(root, "package.json"));
  pkg.version = version;
  writeJson(join(root, "package.json"), pkg);
  const lock = readJson(join(root, "package-lock.json"));
  lock.version = version;
  if (lock.packages?.[""]) lock.packages[""].version = version;
  writeJson(join(root, "package-lock.json"), lock);
  const tauri = readJson(join(root, "src-tauri", "tauri.conf.json"));
  tauri.version = version;
  writeJson(join(root, "src-tauri", "tauri.conf.json"), tauri);
}

/** Problems as readable lines; empty when every version equals the tag's. */
export function checkVersions(root, tag) {
  const version = parseTag(tag);
  return readVersions(root)
    .filter((v) => v.version !== version)
    .map((v) => `${v.file}: ${v.version ?? "none"}, expected ${version}`);
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
  const [cmd, arg] = process.argv.slice(2);
  try {
    if (cmd === "set" && arg) {
      setVersion(root, arg.replace(/^v/, ""));
      console.log(`Set ${arg.replace(/^v/, "")} in ${readVersions(root).length} places. Run \`cargo update --workspace\` to refresh Cargo.lock.`);
    } else if (cmd === "check" && arg) {
      const problems = checkVersions(root, arg);
      if (problems.length) {
        console.error(`Versions do not match ${arg}:\n  ${problems.join("\n  ")}`);
        process.exit(1);
      }
      console.log(`All ${readVersions(root).length} versions match ${arg}.`);
    } else if (cmd === "show") {
      for (const v of readVersions(root)) console.log(`${v.version ?? "none"}\t${v.file}`);
    } else {
      console.error("usage: version.mjs set X.Y.Z | check vX.Y.Z | show");
      process.exit(2);
    }
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
