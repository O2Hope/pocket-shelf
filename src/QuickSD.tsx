import { useEffect, useRef, useState, type ReactNode } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { open } from "@tauri-apps/plugin-dialog";
import { HardDrive, CheckCircle2 } from "lucide-react";
import { SetupGuide, LauncherHelp } from "./SetupGuide";
import { estimate, SpaceMeter, type Drive, type StoragePlan } from "./Storage";
import { Modal } from "./Modal";
import { size, type Game } from "./library";

type Card =
  | { setup: true }
  | {
      token: string;
      states: Record<
        string,
        "installed" | "new" | "review" | "pending" | "retry"
      >;
      partialFolders: number;
      partialBytes: number;
      missingFinalizer: boolean;
      storage: StoragePlan;
    };
type Update = { job: string; stage?: string; done?: number };
type Action = "install" | "retry" | "clean" | "finalizer";
export const recoveryKey = "quickSD.lastBatch";

function ConsoleGuide({
  step,
}: {
  step: "setup" | "insert" | "launch" | "confirm";
}) {
  const insert = step === "insert";
  const [screen, item] = {
    setup: ["Check availability", "Homebrew Launcher"],
    insert: ["Power off", "Insert SD card"],
    launch: ["Homebrew Launcher", "custom-install-finalize"],
    confirm: ["HOME Menu", "Check your games"],
  }[step];
  return (
    <svg
      className="consoleGuide"
      viewBox="0 0 344 177"
      aria-label={screen + " · " + item}
      role="img"
    >
      <ellipse cx="172" cy="168" rx="115" ry="6" fill="#ccdfef" />
      <g stroke="#466986" strokeWidth="2" fill="#edf7ff">
        <rect x="64" y="4" width="216" height="78" rx="14" />
        <rect x="64" y="83" width="216" height="84" rx="14" />
        <rect x="96" y="13" width="152" height="61" rx="5" fill="#18406a" />
        <rect x="105" y="91" width="134" height="66" rx="4" fill="white" />
        <circle cx="85" cy="108" r="11" fill="#c4ddec" />
        <path d="M81 126h8v8h8v8h-8v8h-8v-8h-8v-8h8z" />
        {[
          [259, 105],
          [270, 116],
          [248, 116],
          [259, 127],
        ].map(([cx, cy]) => (
          <circle key={cx + "-" + cy} cx={cx} cy={cy} r="4" fill="#abdcef" />
        ))}
      </g>
      <g fontSize="12" fontWeight="800" textAnchor="middle">
        <text x="172" y="49" fill="white">
          {screen}
        </text>
        {step === "confirm" ? (
          [120, 157, 194].map((x, i) => (
            <rect
              key={x}
              x={x}
              y="110"
              width="30"
              height="30"
              rx="7"
              fill={["#48bed5", "#f7bc6f", "#6fc8a3"][i]}
            />
          ))
        ) : (
          <>
            <rect
              x="109"
              y="110"
              width="126"
              height="28"
              rx="5"
              stroke="#0099c7"
              strokeWidth="2"
              fill="#d6f9ff"
            />
            <text x="172" y="128" fontSize="11" fill="#123e64">
              {item}
            </text>
          </>
        )}
        {insert && (
          <>
            <path fill="#164872" d="M15 87h24l8 8v29H15z" />
            <text x="30" y="112" fill="white">
              SD
            </text>
          </>
        )}
      </g>
      <path
        d={insert ? "M24 133h34m-8-8 8 8-8 8" : "M93 124h12m-7-7 7 7-7 7"}
        stroke="#be471b"
        fill="none"
        strokeWidth="4"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function QuickSD({
  drive,
  path,
  selector,
  refresh,
  games,
  visible,
  hide,
  reopen,
  finish,
  copy,
}: {
  path: string;
  drive?: Drive;
  selector: ReactNode;
  refresh: number;
  games: Game[];
  visible: boolean;
  hide: () => void;
  reopen: () => void;
  finish: (success: boolean) => void;
  copy: () => void;
}) {
  const checklist = drive?.setup;
  const [card, setCard] = useState<Card>();
  const [checking, check] = useState(false);
  const [error, warn] = useState("");
  const [reinstall, choose] = useState<string[]>([]);
  const [stage, report] = useState("");
  const [done, count] = useState(0);
  const [step, go] = useState<"insert" | "launch" | "confirm">();
  const [prepared, setPrepared] = useState(0);
  const [review, confirm] = useState(false);
  const [guide, setGuide] = useState(false);
  const [action, setAction] = useState<Action>("install");
  const [blocked, setBlocked] = useState(false);
  const [cleaning, setCleaning] = useState(false);
  const [notice, setNotice] = useState("");
  const job = useRef("");
  const args = { path, ids: games.map((g) => g.id) };
  const states = card && "states" in card ? card.states : {};
  const selected = games.filter(
    (g) => states[g.id] === "new" || reinstall.includes(g.id),
  );
  const pending = games.filter((g) => states[g.id] === "pending").length;
  const retry = games.filter((g) => states[g.id] === "retry");
  const bytes = (items: Game[]) => items.reduce((n, g) => n + g.size, 0);
  const total = bytes(action === "retry" ? retry : selected);
  const percent = step
    ? 100
    : Math.min(99, Math.floor((done * 100) / (total || 1)));
  async function inspect(folder?: string) {
    const id = crypto.randomUUID();
    job.current = id;
    check(true);
    setCleaning(false);
    setNotice("");
    warn("");
    setCard(undefined);
    choose([]);
    confirm(false);
    try {
      const result = await invoke<Card>("quick_sd", {
        ...args,
        job: id,
        folder,
        reinstall: [],
      });
      if (job.current === id) {
        setCard(result);
        setGuide(false);
      }
    } catch (e) {
      if (job.current === id) warn(String(e));
    } finally {
      if (job.current === id) check(false);
    }
  }
  useEffect(() => {
    setGuide(false);
    if (path) void inspect();
    else {
      setCard(undefined);
      check(false);
      warn("");
    }
    return () => {
      job.current = "";
    };
  }, [path, refresh]);
  async function setup(existing?: string) {
    try {
      const folder =
        existing ??
        (await open({
          directory: true,
          multiple: false,
          title: "Select your console profile folder",
        }));
      if (typeof folder === "string") await inspect(folder);
    } catch (e) {
      warn(String(e));
    }
  }
  async function install(operation: Action = "install") {
    if (!card || !("token" in card) || stage) return;
    const id = crypto.randomUUID();
    job.current = id;
    report("Checking card");
    setAction(operation);
    setBlocked(false);
    setNotice("");
    count(0);
    warn("");
    let off: (() => void) | undefined;
    let stopCloseListener: (() => void) | undefined;
    try {
      stopCloseListener = await listen<string>(
        "sd-close-blocked",
        ({ payload }) => {
          if (payload === job.current) {
            setBlocked(true);
            reopen();
          }
        },
      );
      off = await listen<Update>("quick-progress", ({ payload }) => {
        if (payload.job !== job.current) return;
        if (payload.stage) report(payload.stage);
        if (typeof payload.done === "number") count(payload.done);
      });
      if (operation === "install" || operation === "retry")
        localStorage.setItem(recoveryKey, JSON.stringify(args.ids));
      const result = await invoke<{ prepared: number }>("quick_sd", {
        ...args,
        job: id,
        token: card.token,
        action: operation,
        reinstall: operation === "install" ? reinstall : [],
      });
      if (job.current === id) {
        if (operation === "clean") {
          report("");
          await inspect();
          setNotice(
            "Partial files backed up on this PC and removed from the SD.",
          );
          return;
        }
        setPrepared((result.prepared ?? 0) + pending);
        go("insert");
      }
    } catch (e) {
      if (job.current === id) {
        warn(String(e));
        setCard(undefined);
        confirm(false);
      }
    } finally {
      off?.();
      stopCloseListener?.();
      if (job.current === id) {
        job.current = "";
        report("");
      }
    }
  }
  if (!visible)
    return (
      <footer className="transferBar">
        <div className="transferIcon">
          <HardDrive />
        </div>
        <div className="transferMeter">
          <div>
            <b role="status">
              {stage ||
                (step ? "Finish on your 3DS" : "Preparation interrupted")}
            </b>
            <strong>{percent}%</strong>
          </div>
          <progress max={100} value={percent} />
          <small>
            {step
              ? "SD ready · Console confirmation pending"
              : error || "Keep the card connected"}
          </small>
        </div>
        <button onClick={reopen}>Details</button>
        {!stage && <button onClick={() => finish(false)}>Dismiss</button>}
      </footer>
    );
  const ready = card && "states" in card;
  const space =
    drive &&
    estimate(ready ? selected : games, drive, ready ? card.storage : undefined);
  const retrySpace =
    drive && ready
      ? estimate(retry, drive, card.storage, card.partialBytes)
      : undefined;
  return (
    <Modal
      title={step ? "Finish on your 3DS" : "Install on SD"}
      close={stage || step ? hide : () => finish(false)}
    >
      {step ? (
        <div className="quickGuide" aria-live="polite">
          <b>
            {step === "insert"
              ? "1 · Move the card"
              : step === "launch"
                ? "2 · Run once for the batch"
                : "3 · Check the result"}
          </b>
          <ConsoleGuide step={step} />
          {step === "insert" ? (
            <>
              <p>
                {prepared} prepared · Pending on your 3DS. Safely eject the SD
                on your computer. Insert it with the console off, then turn it
                on.
              </p>
              <button className="primary wide" onClick={() => go("launch")}>
                Show the console step
              </button>
            </>
          ) : step === "launch" ? (
            <>
              <p>
                Open Homebrew Launcher and run{" "}
                <strong>custom-install-finalize</strong> once. Wait for it to
                finish.
              </p>
              <LauncherHelp />
              <details>
                <summary>Can’t find the finalizer?</summary>Check the 3ds folder
                on the SD for custom-install-finalize.3dsx. If it is missing,
                keep the batch pending and check the installation files.
              </details>
              <button className="primary wide" onClick={() => go("confirm")}>
                Check HOME Menu
              </button>
            </>
          ) : (
            <>
              <p>
                Confirm that the games appear and open on your console. Pocket
                Shelf can’t check this from your computer.
              </p>
              <button
                className="primary wide"
                onClick={() => {
                  if (
                    (!retry.length || action === "retry") &&
                    localStorage.getItem(recoveryKey) ===
                      JSON.stringify(args.ids)
                  )
                    localStorage.removeItem(recoveryKey);
                  finish(true);
                }}
              >
                <CheckCircle2 />
                Games confirmed
              </button>
            </>
          )}
          <button
            className="link"
            onClick={
              step === "insert"
                ? hide
                : () => go(step === "launch" ? "insert" : "launch")
            }
          >
            {step === "insert" ? "Finish later" : "Back"}
          </button>
        </div>
      ) : stage ? (
        <>
          <p role="status">
            {stage} · {percent}%
          </p>
          <progress max={100} value={percent} />
          {blocked && (
            <p role="alert">
              Pocket Shelf stayed open to protect the SD. Wait until this
              operation finishes before closing the app.
            </p>
          )}
          <p>
            Keep Pocket Shelf open and the SD connected until preparation
            finishes. You can hide this guide.
          </p>
          <button onClick={hide}>Hide</button>
        </>
      ) : (
        <>
          <div className="sdSelector">{selector}</div>
          {drive && space && !checking && !ready && !error && (
            <SpaceMeter drive={drive} space={space} label="CIA estimate" />
          )}
          {checking && <p role="status">Checking console profile and games…</p>}
          {error && <p role="alert">{error}</p>}
          {notice && <p role="status">{notice}</p>}
          {!checking && ((!ready && !error) || guide) && (
            <SetupGuide
              key={path + refresh}
              files={checklist}
              path={path}
              initialFiles={!!error}
              art={<ConsoleGuide step="setup" />}
              setup={setup}
              back={ready ? () => setGuide(false) : undefined}
            />
          )}
          {error && path && (
            <>
              <button className="primary wide" onClick={() => inspect()}>
                Recheck SD
              </button>
              <button className="link" onClick={() => setGuide(true)}>
                Setup guide
              </button>
            </>
          )}
          {ready && !guide && (
            <>
              {checklist?.launcher === false && (
                <p role="status">
                  Missing boot.3dsx. Open the setup guide below to get Homebrew
                  Launcher before finishing on your 3DS.
                </p>
              )}
              {drive && space && (selected.length > 0 || !retry.length) && (
                <SpaceMeter
                  drive={drive}
                  space={space}
                  label={selected.length ? "after install" : undefined}
                />
              )}
              <p role="status">
                {retry.length
                  ? "Interrupted batch · " +
                    retry.length +
                    " to retry · " +
                    size(retrySpace?.required ?? bytes(retry)) +
                    " needed"
                  : "Profile matched · " +
                    selected.length +
                    " to prepare · " +
                    size(space?.required ?? bytes(selected)) +
                    " needed"}
              </p>
              <div className="quickGames">
                {games.map((g) => (
                  <div key={g.id}>
                    <strong>{g.name}</strong>
                    {states[g.id] === "installed" ? (
                      <label>
                        <input
                          className="single"
                          type="checkbox"
                          checked={reinstall.includes(g.id)}
                          onChange={(e) => {
                            choose(
                              e.target.checked
                                ? [...reinstall, g.id]
                                : reinstall.filter((id) => id !== g.id),
                            );
                            confirm(false);
                          }}
                        />{" "}
                        Reinstall
                      </label>
                    ) : (
                      <small>
                        {states[g.id] === "new"
                          ? "New"
                          : states[g.id] === "pending"
                            ? "Pending on 3DS"
                            : states[g.id] === "retry"
                              ? "Unfinished"
                              : "Review SD"}
                      </small>
                    )}
                  </div>
                ))}
              </div>
              {Object.values(states).includes("installed") && (
                <small>
                  Installed games are skipped unless you select Reinstall.
                </small>
              )}
              {Object.values(states).includes("review") && (
                <p>
                  Games marked Review SD have conflicting files, records or
                  saves. They’ll stay untouched. Back up the card and check your
                  last working backup before making changes.
                </p>
              )}
              {retry.length > 0 && (
                <div className="recovery">
                  <b>Resume this batch</b>
                  {drive && retrySpace && (
                    <SpaceMeter
                      drive={drive}
                      space={retrySpace}
                      label="after retry"
                    />
                  )}
                  <p>
                    Restart unfinished games only. Keep prepared games and
                    saves.
                  </p>
                  {card.partialFolders > 0 && (
                    <p>
                      We’ll back up {size(card.partialBytes)} of partial files
                      on this PC and verify them before clearing them from the
                      SD.
                    </p>
                  )}
                  <button
                    className="primary wide"
                    disabled={retrySpace?.blocked}
                    onClick={() => install("retry")}
                  >
                    Retry unfinished games
                  </button>
                  {card.partialFolders > 0 && (
                    <button
                      className="link"
                      onClick={() =>
                        cleaning ? install("clean") : setCleaning(true)
                      }
                    >
                      {cleaning
                        ? "Confirm cleanup without retry"
                        : "Clean temporary files only"}
                    </button>
                  )}
                  {cleaning && (
                    <button className="link" onClick={() => setCleaning(false)}>
                      Cancel cleanup
                    </button>
                  )}
                </div>
              )}
              {reinstall.length > 0 && (
                <p>
                  Reinstall needs room for the new files before replacing the
                  old ones. Keep the backup until you check your saves. Find it
                  under
                  <small className="path">
                    %LOCALAPPDATA%\app.pocketshelf.desktop\QuickInstall\backups
                  </small>
                </p>
              )}
              {selected.length > 0 && (
                <button
                  className="primary wide"
                  disabled={space?.blocked}
                  onClick={() =>
                    reinstall.length && !review
                      ? confirm(true)
                      : install("install")
                  }
                >
                  <HardDrive />
                  {reinstall.length
                    ? review
                      ? "Confirm reinstall"
                      : "Review reinstall"
                    : retry.length
                      ? "Install new games only"
                      : "Install on SD"}
                </button>
              )}
              {pending > 0 && (
                <button
                  className="link"
                  onClick={() => {
                    if (card.missingFinalizer) {
                      void install("finalizer");
                      return;
                    }
                    setPrepared(pending);
                    go("insert");
                  }}
                >
                  {card.missingFinalizer
                    ? "Restore finalizer and finish"
                    : "Finish pending games"}
                </button>
              )}
              <button className="link" onClick={() => setGuide(true)}>
                Setup guide
              </button>
              <button className="link" onClick={() => setup()}>
                Update profile
              </button>
            </>
          )}
          <button className="wide" disabled={checking} onClick={copy}>
            Copy for FBI
          </button>
        </>
      )}
    </Modal>
  );
}
