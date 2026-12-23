import { chromium } from "playwright-core";
import { preview } from "vite";
import { mkdirSync } from "node:fs";
import assert from "node:assert/strict";
mkdirSync(".test-data", { recursive: true });
const server = await preview({
  preview: { host: "127.0.0.1", port: 4194, strictPort: true },
});
let browser;
try {
  browser = await chromium.launch({ channel: "msedge", headless: true });
  const p = await browser.newPage({ viewport: { width: 1140, height: 730 } });
  p.setDefaultTimeout(3500);
  const errors = [];
  p.on("pageerror", (e) => {
    console.error(e);
    errors.push(e);
  });
  await p.addInitScript(() => {
    window.isTauri = true;
    let games = [];
    const art = {};
    const callbacks = [],
      handlers = {};
    window.stops = 0;
    window.tick = (done) =>
      callbacks[handlers.progress]({ payload: { done, job: window.job } });

    window.__TAURI_INTERNALS__ = {
      metadata: {
        currentWebview: { label: "main" },
        currentWindow: { label: "main" },
      },
      transformCallback: (callback) => callbacks.push(callback) - 1,
      unregisterCallback: () => {},
      invoke: async (cmd, args) => {
        switch (cmd) {
          case "plugin:event|listen":
            handlers[args.event] = args.handler;
            return args.handler;
          case "stop":
            window.stops++;
            return;
          case "plugin:dialog|open":
            return args.options?.directory && !args.options?.multiple
              ? "C:/profile"
              : ["C:/Games"];
          case "scan":
            if (args.paths.length)
              games = [
                "Sky Harbor",
                "Ember",
                "Moon Rally",
                "Sprout",
                "Alpine",
                "Coral",
                "Pocket Orchestra",
                "Sunday Picnic",
              ].map((name, i) => ({
                name,
                id: String(i),
                region: "US",
                publisher: "Studio",
                size: 800000000,
                path: name + ".cia",
                tid: "",
                missing: name === "Sunday Picnic",
              }));
            return { games, folders: [], ip: "" };
          case "cover":
            if (args.data) art[args.id] = args.data;
            return art[args.id] || "";
          case "drives":
            if (window.noSD) return [];
            return [
              {
                path: "F:/",
                name: "SD",
                free: window.sdFree ?? 5000000000,
                capacity: 16000000000,
                format: "FAT32",
                setup: {
                  launcher: !window.missingLauncher,
                  archive: true,
                  movable: !!window.filesReady,
                  boot9: !!window.filesReady,
                  seeddb: false,
                },
              },
              ...(window.otherCard
                ? [
                    {
                      path: "H:/",
                      name: "Spare",
                      free: 400000000,
                      capacity: 8000000000,
                      format: "FAT32",
                      setup: { launcher: true },
                    },
                  ]
                : []),
            ];
          case "quick_sd":
            if (args.token) {
              window.job = args.job;
              window.closeDuringWrite = () =>
                callbacks[handlers["sd-close-blocked"]]({ payload: args.job });
              if (args.action === "clean") {
                window.cleaned = true;
                return { cleaned: true };
              }
              if (args.action === "retry") {
                window.retryArgs = args;
                return { prepared: 1 };
              }
              window.quickTick = (job, done) =>
                callbacks[handlers["quick-progress"]]({
                  payload: { job, done },
                });
              return new Promise((resolve) => {
                window.prepared = () => resolve({ prepared: args.ids.length });
              });
            }
            if (!window.profile && !args.folder) return { setup: true };
            const storage = {
              free: window.sdFree ?? 5000000000,
              reserve: 1048576,
              sizes: Object.fromEntries(args.ids.map((id) => [id, 805306368])),
              replaced:
                window.installed && !window.interrupted
                  ? Object.fromEntries(args.ids.map((id) => [id, 800000000]))
                  : {},
            };
            if (window.interrupted)
              return {
                storage,
                token: "recovery",
                states: { [args.ids[0]]: "pending", [args.ids[1]]: "retry" },
                partialFolders: window.cleaned ? 0 : 1,
                partialBytes: window.cleaned ? 0 : 568328192,
              };
            if (args.folder) window.lastFolder = args.folder;
            window.profile = true;
            return {
              token: "test",
              storage,
              partialFolders: 0,
              partialBytes: 0,
              states: Object.fromEntries(
                args.ids.map((id) => [
                  id,
                  window.installed ? "installed" : "new",
                ]),
              ),
            };
          case "copy_sd":
            window.job = args.job;
            return new Promise((resolve) => {
              window.copyDone = () => resolve("F:/cias/Transfer 001");
            });
          case "send":
            window.job = args.job;
            return ["http://192.168.1.2:9000/sample.cia"];
          case "change":
            if (args.action === "remove")
              games = games.filter(
                (g) => !JSON.parse(args.value).includes(g.id),
              );
            if (args.action === "edit")
              games[Number(args.id)] = JSON.parse(args.value);
            return { games, folders: [], ip: "" };
        }
      },
    };
    window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: () => {} };
  });
  await p.goto("http://127.0.0.1:4194");
  const click = async (name) =>
    p.getByRole("button", { name, exact: true }).click();
  const shot = async (name) => {
    await p.waitForTimeout(350);
    await p.screenshot({ path: ".test-data/" + name + ".png" });
  };
  await p.getByText("Start your collection").waitFor();
  await p.getByText(/free of 14.90 GB/).waitFor();
  await shot("empty");
  await click("Add folder");
  const sorter = p.getByLabel("Sort games", { exact: true }).first();
  await sorter.click();
  const recent = p.getByRole("option", { name: "Recent" });
  await recent.hover();
  await p.waitForTimeout(200);
  await p.screenshot({
    path: ".test-data/sort.png",
    clip: { x: 892, y: 86, width: 236, height: 270 },
  });
  await recent.click();
  await p
    .locator("article")
    .first()
    .getByText("Sunday Picnic")
    .first()
    .waitFor();
  await sorter.focus();
  await p.keyboard.press("Enter");
  await p.keyboard.press("ArrowDown");
  await p.keyboard.press("Enter");
  await p.locator(".sort").getByText("Size").waitFor();
  await sorter.click();
  await p.keyboard.press("Escape");
  await p.getByRole("listbox").waitFor({ state: "hidden" });
  await sorter.click();
  await p.getByRole("option", { name: "Name" }).click();
  await p.locator("article").first().getByText("Alpine").first().waitFor();
  const searchGames = p.getByPlaceholder("Search games");
  await click("Select all");
  await p.getByText("7 selected").waitFor();
  assert.equal(
    await p.getByRole("checkbox", { name: "Select Sunday Picnic" }).isChecked(),
    false,
  );
  await p.getByText(/MB short/).waitFor();
  await shot("select-all");
  await searchGames.fill("sky");
  await click("Deselect all");
  await p.getByText("6 selected").waitFor();
  await p
    .getByRole("button", { name: "Select all", exact: true })
    .press("Space");
  await p.getByText("7 selected").waitFor();
  await searchGames.fill("Sunday Picnic");
  assert.ok(
    await p
      .getByRole("button", { name: "Select all", exact: true })
      .isDisabled(),
  );
  await searchGames.fill("");
  await click("Deselect all");
  await p
    .getByRole("button", { name: "Install on SD" })
    .waitFor({ state: "hidden" });
  for (const n of ["Sky Harbor", "Sprout"])
    await p.getByRole("checkbox", { name: "Select " + n }).click();
  await p.getByText(/3.17 GB left/).waitFor();
  await shot("storage");
  await click("Details for Ember");
  await p.getByText("2 selected").waitFor();
  await shot("library");
  await click("Edit details");
  await p.locator("form input[required]").fill("Golden Ember");
  await p.locator("input[type=file]").setInputFiles("src/console.png");
  await p.locator(".detailArt img").waitFor();
  await click("Save");
  await p.locator("article img").waitFor();
  await p.getByText("Golden Ember").first().waitFor();
  await click("Close details");
  await p.getByPlaceholder("Search games").fill("sky");
  assert.equal(await p.locator("article").count(), 1);
  await click("Send to 3DS");
  await p.getByPlaceholder("192.168.1.42").fill("192.168.1.12");
  await p
    .getByRole("dialog")
    .getByRole("button", { name: "Send to 3DS" })
    .click();
  await p.getByText(/Waiting for FBI/).waitFor();
  await p.keyboard.press("Escape");
  await p.getByRole("progressbar").waitFor();
  await p.evaluate(() => window.tick(640000000));
  await p.getByText("40%").waitFor();
  await p.getByPlaceholder("Search games").fill("");
  await click("Library settings");
  await click("Close");
  await shot("transfer");
  assert.equal(await p.evaluate(() => window.stops), 0);
  await click("Details");
  await click("Cancel transfer");
  assert.equal(await p.evaluate(() => window.stops), 1);
  await click("Send to 3DS");
  await click("QR code");
  await click("Show QR code");
  await p.getByAltText("Scan with FBI").waitFor();
  const code = await p.getByAltText("Scan with FBI").getAttribute("src");
  await click("Close");
  await click("View QR code");
  assert.equal(await p.getByAltText("Scan with FBI").getAttribute("src"), code);
  await click("Hide");
  await p.evaluate(() => window.tick(1600000000));
  await p.getByText("Files served", { exact: true }).waitFor();
  await click("Dismiss");

  await p.getByRole("checkbox", { name: "Select Sprout" }).click();
  await click("Install on SD");
  await click("Copy for FBI");
  await p
    .getByRole("dialog")
    .getByRole("button", { name: "Copy to SD" })
    .click();
  await click("Close");
  await p.evaluate(() => window.tick(400000000));
  await p.getByText("50%").waitFor();
  await p.evaluate(() => {
    window.tick(800000000);
    window.copyDone();
  });
  await p.getByText("Copied to SD", { exact: true }).waitFor();
  await click("Details");
  await p.getByText(/Transfer 001/).waitFor();
  await click("Done");
  assert.equal(await p.evaluate(() => window.stops), 1);
  await p.setViewportSize({ width: 760, height: 560 });
  await p.getByPlaceholder("Search games").fill("");
  await shot("compact");
  await p.evaluate(() => {
    window.noSD = true;
    window.dispatchEvent(new Event("focus"));
  });
  await p.getByText("No SD detected").waitFor();
  await p.evaluate(() => {
    window.noSD = false;
    window.otherCard = true;
    window.dispatchEvent(new Event("focus"));
  });
  await p.getByLabel("Storage preview drive").selectOption("H:/");
  await p.getByRole("checkbox", { name: "Select Sprout" }).click();
  await p.getByText(/381.5 MB short/).waitFor();
  await click("Install on SD");
  await p.getByText("Check profile files").waitFor();
  assert.equal(
    await p.getByLabel("SD card", { exact: true }).inputValue(),
    "H:/",
  );
  await click("Close");
  await p.evaluate(() => {
    window.otherCard = false;
    window.dispatchEvent(new Event("focus"));
  });
  await p.getByText(/3.91 GB left/).waitFor();
  await click("Install on SD");
  await p.getByText("Check profile files").waitFor();
  await shot("setup");
  await p.getByText("Get the launcher on your SD").click();
  await click("Show QR");
  await p
    .getByAltText("Scan to open Official Homebrew Launcher releases")
    .waitFor();
  await p.getByText("Get the launcher on your SD").click();
  await p.getByText("No Homebrew Launcher icon?").click();
  await p.getByText(/Press HOME/).waitFor();
  await click("Check profile files");
  await p.getByText(/Found essential.exefs/).waitFor();
  await shot("profile-files");
  await click("Choose profile folder");
  await p.getByText(/3.91 GB left · after install/).waitFor();
  await p.evaluate(() => {
    window.sdFree = 536870912;
  });
  await click("Refresh drives");
  await p.getByText(/257.0 MB short/).waitFor();
  assert.ok(
    await p
      .getByRole("dialog")
      .getByRole("button", { name: "Install on SD" })
      .isDisabled(),
  );
  await shot("low-space");
  await p.evaluate(() => {
    window.sdFree = 5000000000;
  });
  await click("Refresh drives");
  await p.getByText(/3.91 GB left · after install/).waitFor();
  await p
    .getByRole("dialog")
    .getByRole("button", { name: "Install on SD" })
    .click();
  await click("Hide");
  await p.evaluate(() => window.quickTick(window.job, 400000000));
  await p.getByText("50%").waitFor();
  await p.evaluate(() => window.quickTick("previous-job", 650000000));
  await p.getByText("50%").waitFor();
  await p.evaluate(() => window.closeDuringWrite());
  await p.getByText(/stayed open to protect/).waitFor();
  await click("Hide");
  await p.evaluate(() => window.prepared());
  await p.getByText("Finish on your 3DS").waitFor();
  await click("Details");
  await click("Show the console step");
  await shot("finalize");
  await p.keyboard.press("Escape");
  await click("Details");
  await click("Check HOME Menu");
  await click("Games confirmed");
  await p.evaluate(() => {
    window.installed = true;
  });
  await p.getByRole("checkbox", { name: "Select Sprout" }).click();
  await click("Install on SD");
  await p.getByText(/0 to prepare/).waitFor();
  await click("Setup guide");
  await click("Return to games");
  await p.evaluate(() => {
    window.missingLauncher = true;
    window.filesReady = true;
  });
  await click("Refresh drives");
  await p.getByText(/Missing boot.3dsx/).waitFor();
  await click("Setup guide");
  await p.getByText("Official Homebrew Launcher releases").waitFor();
  await click("Check profile files");
  await click("Use files from this SD");
  await p.getByText(/0 to prepare/).waitFor();
  assert.equal(await p.evaluate(() => window.lastFolder), "F:\\gm9\\out");
  await p.getByLabel("Reinstall").check();
  await p.getByText(/4.65 GB left · after install/).waitFor();
  await click("Review reinstall");
  await p.getByText("Confirm reinstall").waitFor();
  await click("Close");
  await p.evaluate(() => {
    window.interrupted = true;
    window.missingLauncher = false;
  });
  await p.getByRole("checkbox", { name: "Select Alpine" }).click();
  await click("Install on SD");
  await p.getByText("Pending on 3DS").waitFor();
  await p.getByText("Unfinished", { exact: true }).waitFor();
  await p.getByText(/4.43 GB left · after retry/).waitFor();
  await shot("recovery");
  await click("Clean temporary files only");
  await click("Cancel cleanup");
  assert.equal(await p.evaluate(() => !!window.cleaned), false);
  await click("Clean temporary files only");
  await click("Confirm cleanup without retry");
  await p.getByText(/Partial files backed up/).waitFor();
  await click("Retry unfinished games");
  await p.getByText(/2 prepared/).waitFor();
  assert.deepEqual(await p.evaluate(() => window.retryArgs.reinstall), []);
  await click("Finish later");
  await click("Dismiss");
  await p.getByRole("checkbox", { name: "Select Alpine" }).click();
  await p.getByRole("checkbox", { name: "Select Sprout" }).click();
  await click("Review last batch");
  await p.getByText("Resume this batch").waitFor();
  await click("Close");
  await click("Dismiss");
  await click("Details for Sunday Picnic");
  await click("Remove from library");
  await click("Cancel");
  assert.equal(await p.locator("article").count(), 8);
  await click("Remove from library");
  await shot("remove");
  const confirmRemoval = () =>
    p
      .getByRole("dialog")
      .getByRole("button", { name: "Remove", exact: true })
      .click();
  await confirmRemoval();
  await p
    .getByText("Sunday Picnic", { exact: true })
    .first()
    .waitFor({ state: "hidden" });
  assert.equal(await p.locator("article").count(), 7);
  for (const name of ["Sprout", "Coral"])
    await p.getByRole("checkbox", { name: "Select " + name }).click();
  await click("Remove");
  await confirmRemoval();
  await p.locator("footer").waitFor({ state: "hidden" });
  assert.equal(await p.locator("article").count(), 5);
  await click("Library settings");
  await click("Close");
  assert.equal(errors.length, 0);
  console.log("UI smoke checks passed");
} finally {
  await browser?.close();
  server.httpServer.close();
}
