import { accessSync, constants, realpathSync, statSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { basename, isAbsolute, join } from "node:path";
import { chromium } from "playwright-core";
import { browserNames } from "./shared.js";
import { Notice } from "./state.js";
function browserKind(path) {
  const name = basename(path).toLowerCase();
  if (process.platform === "win32" && !name.endsWith(".exe")) return;
  if (/^(msedge(?:\.exe)?|microsoft edge|microsoft-edge(?:-stable)?)$/.test(name)) return "edge";
  if (/^(chrome(?:\.exe)?|google chrome(?: for testing)?|google-chrome(?:-stable)?)$/.test(name))
    return "chrome";
  if (/^chromium(?:\.exe|-browser)?$/.test(name)) return "chromium";
}
function executable(path) {
  if (!isAbsolute(path) || /[\0\r\n"]/.test(path)) return;
  if (process.platform === "win32" && !/^[a-z]:[\\/]/i.test(path)) return;
  const kind = browserKind(path);
  if (!kind) return;
  try {
    if (!statSync(path).isFile() || browserKind(realpathSync(path)) !== kind) return;
    accessSync(path, constants.X_OK);
    return { kind, path };
  } catch {
    return;
  }
}
function cleanBrowserChoice(choice) {
  if (choice.mode !== "custom") return choice;
  const path = choice.path.trim().replace(/^"([^"]+)"$/, "$1");
  if (!isAbsolute(path)) throw new Notice("\u8BF7\u8F93\u5165\u6D4F\u89C8\u5668\u53EF\u6267\u884C\u6587\u4EF6\u7684\u5B8C\u6574\u8DEF\u5F84\u3002");
  return { mode: "custom", path };
}
function resolveBrowser(choice = { mode: "auto" }) {
  if (choice.mode === "custom") {
    const file = executable(choice.path);
    if (!file) throw new Notice("\u8DEF\u5F84\u65E0\u6548\u6216\u65E0\u6CD5\u6267\u884C\u3002\u8BF7\u9009\u62E9\u672C\u673A Edge\u3001Chrome \u6216 Chromium \u7684\u53EF\u6267\u884C\u6587\u4EF6\u3002");
    return file;
  }
  const candidates = [
    ...[process.env["ProgramFiles(x86)"], process.env.ProgramFiles, process.env.LOCALAPPDATA].filter((p) => Boolean(p)).flatMap((p) => [
      join(p, "Microsoft/Edge/Application/msedge.exe"),
      join(p, "Google/Chrome/Application/chrome.exe")
    ]),
    "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/usr/bin/microsoft-edge",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/usr/bin/microsoft-edge-stable",
    "/usr/bin/google-chrome-stable"
  ];
  if (choice.mode === "auto") {
    if (process.env.DSH_ROAM_BROWSER) candidates.unshift(process.env.DSH_ROAM_BROWSER.trim());
    candidates.push(chromium.executablePath());
  }
  for (const path of candidates) {
    if (choice.mode !== "auto" && browserKind(path) !== choice.mode) continue;
    const file = executable(path);
    if (file) return file;
  }
  const name = choice.mode === "auto" ? "Edge\u3001Chrome \u6216 Chromium" : browserNames[choice.mode];
  throw new Notice("\u672A\u627E\u5230 " + name + "\u3002\u8BF7\u5728\u300C\u8D26\u53F7\u767B\u5F55 \u2192 \u9AD8\u7EA7\u8BBE\u7F6E\u300D\u4E2D\u9009\u62E9\u6D4F\u89C8\u5668\u6216\u586B\u5199\u81EA\u5B9A\u4E49\u8DEF\u5F84\u3002");
}
async function profilePath(root, kind) {
  await mkdir(root, { recursive: true, mode: 448 });
  const marker = join(root, ".dsh-roam-browser");
  let primary;
  try {
    primary = await readFile(marker, "utf8");
  } catch (e) {
    if (e.code !== "ENOENT") throw e;
    primary = kind;
    if (statSync(join(root, "Local State"), { throwIfNoEntry: false })) {
      try {
        primary = resolveBrowser().kind;
      } catch {
        primary = "legacy";
      }
    }
    await writeFile(marker, primary, { flag: "wx", mode: 384 });
  }
  if (primary === kind) return root;
  const path = join(root, "RoamProfiles", kind);
  await mkdir(path, { recursive: true, mode: 448 });
  return path;
}
export {
  cleanBrowserChoice,
  profilePath,
  resolveBrowser
};
