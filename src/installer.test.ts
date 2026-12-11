// Guards for the customised Windows installer (docs/RELEASING.md, "Upgrades"). They read the
// installer sources, so they catch drift between files; the behaviour itself is verified by
// running the built installer.
import { describe, expect, it } from "vitest";
import configText from "../src-tauri/tauri.conf.json?raw";
import startupRs from "../src-tauri/src/startup.rs?raw";
import lockText from "../package-lock.json?raw";

const files = import.meta.glob<string>("../src-tauri/windows/*", {
  query: "?raw",
  import: "default",
  eager: true,
});
// Comparisons ignore line endings: a Windows checkout may use CRLF.
const read = (name: string) =>
  (files[`../src-tauri/windows/${name}`] ?? "").replace(/\r\n/g, "\n");
const template = read("installer.nsi");
const hooks = read("installer-hooks.nsh");
/** The hooks without comment lines, so a comment cannot satisfy an assertion. */
const hookCode = hooks.replace(/^\s*;.*$/gm, "");

const config = JSON.parse(configText) as {
  productName: string;
  bundle: { windows: { nsis: { template?: string; installerHooks?: string } } };
};

const rustConst = (name: string) =>
  new RegExp(`const ${name}: &str = "([^"]*)";`).exec(startupRs)?.[1];

describe("Windows installer customisation", () => {
  it("is the one the bundler is told to use", () => {
    expect(config.bundle.windows.nsis.template).toBe("windows/installer.nsi");
    expect(config.bundle.windows.nsis.installerHooks).toBe("windows/installer-hooks.nsh");
  });

  it("was copied from the Tauri CLI version that is installed", () => {
    // A CLI upgrade can change the stock template. Re-extract it and re-apply our change.
    const lock = JSON.parse(lockText) as { packages: Record<string, { version: string }> };
    const installed = lock.packages["node_modules/@tauri-apps/cli"]?.version;
    expect(/Based on tauri-cli v([\d.]+)/.exec(template)?.[1]).toBe(installed);
  });

  it("skips the 'Already Installed' page on upgrade, so the old uninstaller is not offered", () => {
    const upgradeBranch = /; Upgrading\n\s*\$\{ElseIf\} \$R0 = 1\n([\s\S]*?); Downgrading/.exec(
      template,
    )?.[1];
    expect(upgradeBranch).toContain("${IfThen} $WixMode <> 1 ${|} Abort ${|}");
  });

  it("writes the sign-in entry exactly as the app reads it", () => {
    expect(rustConst("VALUE_NAME")).toBe(config.productName);
    const command = `'"$INSTDIR\\\${MAINBINARYNAME}.exe" ${rustConst("BACKGROUND_ARG")}'`;
    expect(hookCode).toContain(
      `WriteRegStr HKCU "\${SIGNIN_RUN_KEY}" "\${PRODUCTNAME}" ${command}`,
    );
    expect(hookCode).toContain(
      '!define SIGNIN_RUN_KEY "Software\\Microsoft\\Windows\\CurrentVersion\\Run"',
    );
  });

  it("removes a previous install only in update mode, so data and settings are kept", () => {
    const runs = hookCode.split("\n").filter((line) => line.includes("ExecWait"));
    expect(runs).toHaveLength(1);
    expect(runs[0]).toContain("uninstall.exe\" /S /UPDATE _?=");
  });

  it("never deletes a folder recursively (the quarantine can sit under the install folder)", () => {
    expect(hookCode).toMatch(/RMDir/);
    expect(hookCode).not.toMatch(/RMDir\s+\/r/i);
  });

  it("finds an install made under the old publisher name, and removes only that bookkeeping key", () => {
    expect(config.productName).toBe("Sentinel");
    expect(hookCode).toContain('!define LEGACY_PRODUCTKEY "Software\\Sentinel\\Sentinel"');
    expect(hookCode).toMatch(/ReadRegStr \$4 SHCTX "\$\{LEGACY_PRODUCTKEY\}" ""/);
    const deletes = hookCode.split("\n").filter((l) => l.includes("DeleteRegKey"));
    expect(deletes.map((l) => l.trim())).toEqual([
      'DeleteRegKey SHCTX "${LEGACY_PRODUCTKEY}"',
      'DeleteRegKey /ifempty SHCTX "Software\\Sentinel"',
    ]);
  });

  it("pre-fills the folder of an install made under the old publisher name", () => {
    const restore = /Function RestorePreviousInstallLocation\n([\s\S]*?)FunctionEnd/.exec(template)?.[1];
    expect(restore).toMatch(/ReadRegStr \$4 SHCTX "\$\{MANUPRODUCTKEY\}" ""[\s\S]*ReadRegStr \$4 SHCTX "\$\{LEGACY_PRODUCTKEY\}" ""/);
    expect(template.match(/; Sentinel:/g)).toHaveLength(2);
  });
});
