// Writes the three winget manifests for one release, ready to submit to
// microsoft/winget-pkgs (docs/RELEASING.md, "winget"). Nothing is submitted from here.
//
//   node scripts/release/winget.mjs v0.2.0 <installer-url> <sha256> <out-dir>
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { parseTag } from "./version.mjs";

export const PACKAGE_ID = "VirajJadhao.Sentinel";
const SCHEMA = "1.10.0";

export function manifests(tag, url, sha256) {
  const version = parseTag(tag);
  if (!/^https:\/\//.test(url)) throw new Error(`the installer URL must be https: ${url}`);
  if (!/^[0-9a-fA-F]{64}$/.test(sha256)) throw new Error(`not a SHA-256: ${sha256}`);
  const head = (type) =>
    `# yaml-language-server: $schema=https://aka.ms/winget-manifest.${type}.${SCHEMA}.schema.json\n` +
    `PackageIdentifier: ${PACKAGE_ID}\nPackageVersion: ${version}\n`;
  const tail = (type) => `ManifestType: ${type}\nManifestVersion: ${SCHEMA}\n`;
  return {
    [`${PACKAGE_ID}.yaml`]: head("version") + "DefaultLocale: en-US\n" + tail("version"),
    [`${PACKAGE_ID}.installer.yaml`]:
      head("installer") +
      "InstallerType: nullsoft\nScope: user\nInstallModes:\n  - interactive\n  - silent\n" +
      "UpgradeBehavior: install\nDependencies:\n  PackageDependencies:\n    - PackageIdentifier: Microsoft.EdgeWebView2Runtime\n" +
      `Installers:\n  - Architecture: x64\n    InstallerUrl: ${url}\n    InstallerSha256: ${sha256.toUpperCase()}\n` +
      tail("installer"),
    [`${PACKAGE_ID}.locale.en-US.yaml`]:
      head("defaultLocale") +
      "PackageLocale: en-US\nPublisher: Viraj Jadhao\nPublisherUrl: https://github.com/Viraj281105\n" +
      "Author: Viraj Jadhao\nPackageName: Sentinel\nPackageUrl: https://github.com/Viraj281105/Sentinel\n" +
      "License: Apache-2.0\nLicenseUrl: https://github.com/Viraj281105/Sentinel/blob/main/LICENSE\n" +
      "Copyright: Copyright 2026 Viraj Jadhao\n" +
      "ShortDescription: See what uses your disk space on Windows and get it back safely, built for developers.\n" +
      "Description: Sentinel analyzes drives, finds rebuildable developer folders, package caches, Docker and WSL disks, and moves only what you approve to a 14-day quarantine. No administrator rights, no telemetry.\n" +
      "Tags:\n  - disk-space\n  - cleanup\n  - developer-tools\n  - storage\n  - open-source\n" +
      `ReleaseNotesUrl: https://github.com/Viraj281105/Sentinel/releases/tag/v${version}\n` +
      tail("defaultLocale"),
  };
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  const [tag, url, sha, out] = process.argv.slice(2);
  try {
    if (!out) throw new Error("usage: winget.mjs vX.Y.Z <installer-url> <sha256> <out-dir>");
    const dir = join(out, PACKAGE_ID, parseTag(tag));
    mkdirSync(dir, { recursive: true });
    for (const [name, text] of Object.entries(manifests(tag, url, sha))) writeFileSync(join(dir, name), text);
    console.log(`Wrote winget manifests to ${dir}`);
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
