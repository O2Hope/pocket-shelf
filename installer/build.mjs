import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, existsSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
const dir = resolve("src-tauri/target/quick");
mkdirSync(dir, { recursive: true });
const run = (cmd, ...args) =>
  execFileSync(cmd, args, { cwd: dir, stdio: "inherit" });
const hash = (file) =>
  createHash("sha256").update(readFileSync(file)).digest("hex");
const stamp = ["build.mjs", "worker.py", "requirements.txt"]
  .map((name) => hash("installer/" + name))
  .join("");
const cached = dir + "/stamp";
if (
  existsSync(cached) &&
  existsSync(dir + "/worker.exe") &&
  readFileSync(cached, "utf8") === stamp + hash(dir + "/worker.exe")
)
  process.exit(0);
function download(name, url, digest) {
  const dest = dir + "/" + name;
  if (!existsSync(dest) || hash(dest) !== digest)
    run("curl.exe", "-fsSL", "--retry", "2", url, "-o", name);
  if (hash(dest) !== digest) throw Error("Unexpected download: " + name);
}
download(
  "custominstall.py",
  "https://raw.githubusercontent.com/ihaveamac/custom-install/v2.1/custominstall.py",
  "647caf7e36e35587425fb55ab9513d92e9ed0d6552b7e0a8595f9339f6f1b0d9",
);
download(
  "ci.zip",
  "https://github.com/ihaveamac/custom-install/releases/download/v2.1/custom-install-standalone.zip",
  "dec9923ab0e18f70eb09760fd3281694bffbe975ad2e149cbd043c8a0f7a2426",
);
const files = [
  "bin/save3ds_fuse.exe",
  "custom-install-finalize.3dsx",
  "LICENSE.md",
  "bin/README",
];
run(
  "tar.exe",
  "-xf",
  "ci.zip",
  "--strip-components",
  "1",
  ...files.map((f) => "custom-install-standalone/" + f),
);
const python = dir + "/env/Scripts/python.exe";
if (!existsSync(python)) run("uv", "venv", "--python", "3.11", "env");
run(
  "uv",
  "pip",
  "sync",
  "--require-hashes",
  "--python",
  python,
  resolve("installer/requirements.txt"),
);
run(
  python,
  "-m",
  "PyInstaller",
  "--onefile",
  "--noconfirm",
  "--log-level",
  "WARN",
  "--paths",
  dir,
  "--distpath",
  dir,
  ...files.flatMap((f) => [
    "--add-data",
    f + ":" + (f.startsWith("bin/") ? "bin" : "."),
  ]),
  resolve("installer/worker.py"),
);
run(dir + "/worker.exe", "--check");
writeFileSync(cached, stamp + hash(dir + "/worker.exe"));
