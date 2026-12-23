import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  copyFileSync,
  mkdirSync,
  readFileSync,
  existsSync,
  writeFileSync,
} from "node:fs";
import { resolve } from "node:path";
const windows = process.platform === "win32";
const dir = resolve("src-tauri/target/quick");
mkdirSync(dir, { recursive: true });
const worker = dir + (windows ? "/worker.exe" : "/worker");
const run = (cmd, ...args) =>
  execFileSync(cmd, args, { cwd: dir, stdio: "inherit" });
const hash = (file) =>
  createHash("sha256").update(readFileSync(file)).digest("hex");
const stamp =
  [process.platform, process.arch].join("-") +
  ["build.mjs", "save3ds-LICENSE", "worker.py", "requirements.txt"]
    .map((name) => hash("installer/" + name))
    .join("");
const cached = dir + "/stamp";
if (
  existsSync(cached) &&
  existsSync(worker) &&
  readFileSync(cached, "utf8") === stamp + hash(worker)
)
  process.exit(0);
function download(name, url, digest) {
  const dest = dir + "/" + name;
  if (!existsSync(dest) || hash(dest) !== digest)
    run(
      windows ? "curl.exe" : "curl",
      "-fsSL",
      "--retry",
      "2",
      url,
      "-o",
      name,
    );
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
  ...(windows ? ["bin/save3ds_fuse.exe"] : []),
  "custom-install-finalize.3dsx",
  "LICENSE.md",
  "bin/README",
];
run(
  windows ? "tar.exe" : process.platform === "linux" ? "bsdtar" : "tar",
  "-xf",
  "ci.zip",
  "--strip-components",
  "1",
  ...files.map((f) => "custom-install-standalone/" + f),
);
copyFileSync("installer/save3ds-LICENSE", dir + "/save3ds-LICENSE");
files.push("save3ds-LICENSE");
if (!windows) {
  const rev = "c42ef5356bcac92e679ebc95e2d4c263cda0a2f1";
  download(
    "save.tar.gz",
    "https://codeload.github.com/wwylele/save3ds/tar.gz/" + rev,
    "72852caabc1c1331086f299c47a4bbafaf192fa7b8166bcf8bbe9dba138af2a0",
  );
  run("tar", "-xzf", "save.tar.gz");
  const source = "save3ds-" + rev;
  run(
    "cargo",
    "build",
    "--locked",
    "--release",
    "--no-default-features",
    "--manifest-path",
    source + "/save3ds_fuse/Cargo.toml",
  );
  copyFileSync(
    dir + "/" + source + "/target/release/save3ds_fuse",
    dir + "/bin/save3ds_fuse",
  );
  files.push("bin/save3ds_fuse");
}
const python = dir + (windows ? "/env/Scripts/python.exe" : "/env/bin/python");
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
    f === "bin/save3ds_fuse" ? "--add-binary" : "--add-data",
    f + ":" + (f.startsWith("bin/") ? "bin" : "."),
  ]),
  resolve("installer/worker.py"),
);
run(worker, "--check");
writeFileSync(cached, stamp + hash(worker));
