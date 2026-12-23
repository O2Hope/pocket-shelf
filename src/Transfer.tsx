import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

import {
  Wifi,
  QrCode,
  CheckCircle2,
  ArrowRight,
  HardDrive,
} from "lucide-react";
import { type Shelf, type Game, size } from "./library";
import { estimate, SpaceMeter, type Drive } from "./Storage";
import { QuickSD } from "./QuickSD";
import { Modal } from "./Modal";
export function Transfer({
  preferredDrive,
  chooseSD,
  title,
  visible,
  hide,
  reopen,
  games,
  shelf,
  finish,
}: {
  preferredDrive: string;
  chooseSD: (path: string) => void;
  title: string;
  visible: boolean;
  hide: () => void;
  reopen: () => void;
  games: Game[];
  shelf: Shelf;
  finish: (success: boolean) => void;
}) {
  const sd = title === "Install on SD";
  const [copy, setCopy] = useState(false);
  const [revision, bump] = useState(0);
  const [ip, setIP] = useState(shelf.lib.ip);
  const [qr, setQR] = useState(false);
  const [single, setSingle] = useState(false);
  const [drives, setDrives] = useState<Drive[]>([]);
  const [path, pick] = useState("");
  const [codes, images] = useState<string[]>([]);
  const [index, show] = useState(0);
  const [busy, start] = useState(false);
  const [message, info] = useState("");
  const [error, warn] = useState("");
  const [done, progress] = useState(0);
  const job = useRef("");
  const [stopping, setStopping] = useState(false);
  const listenersReady = useRef<Promise<unknown>>(Promise.resolve());
  const total = games.reduce((a, g) => a + g.size, 0);
  const drive = drives.find((d) => d.path === path);
  async function refresh() {
    warn("");
    const list = await invoke<Drive[]>("drives");
    setDrives(list);
    bump((n) => n + 1);
    const next = list.some((d) => d.path === preferredDrive)
      ? preferredDrive
      : list.length === 1
        ? list[0].path
        : "";
    pick(next);
    chooseSD(next);
  }
  useEffect(() => {
    if (sd) refresh().catch((e) => warn(String(e)));
    const listeners = [
      listen<{ job: string; done: number }>("progress", ({ payload: p }) => {
        if (p.job !== job.current) return;
        progress(p.done);
        if (!sd && p.done === total) {
          info("Files served. Check FBI on your 3DS to confirm installation.");
          start(false);
          job.current = "";
        }
      }),
      listen<string>("ended", ({ payload }) => {
        if (payload === job.current) {
          job.current = "";
          warn("The session ended. Check FBI and retry any unfinished games.");
          start(false);
        }
      }),
    ];
    listenersReady.current = Promise.all(listeners);
    return () => {
      job.current = "";
      listeners.forEach((l) => l.then((off) => off()));
    };
  }, []);
  async function transfer() {
    const id = crypto.randomUUID();
    job.current = id;
    progress(0);
    start(true);
    warn("");
    images([]);
    show(0);
    const args = { ids: games.map((g) => g.id), job: id };
    try {
      await listenersReady.current;
      if (job.current !== id) return;
      if (sd) {
        const folder = await invoke<string>("copy_sd", { ...args, path });
        if (job.current !== id) return;
        job.current = "";
        info(
          "Copied to " +
            folder +
            ". Safely eject the card, insert it into your 3DS and open this folder in FBI. Choose <current directory> → Install all CIAs.",
        );
        start(false);
      } else {
        const urls = await invoke<string[]>("send", {
          ...args,
          ip: qr ? "" : ip.trim(),
        });
        if (job.current !== id) return;
        if (!qr) await shelf.change("ip", "", ip.trim()).catch(shelf.fail);
        else {
          const QRCode = (await import("qrcode")).default;
          const batches: string[] = [];
          for (let i = 0; i < urls.length; i += single ? 1 : 3)
            batches.push(
              await QRCode.toDataURL(
                urls.slice(i, i + (single ? 1 : 3)).join("\n"),
                { width: 300, margin: 4 },
              ),
            );
          if (job.current === id) images(batches);
        }
      }
    } catch (e) {
      if (job.current !== id) return;
      job.current = "";
      await invoke("stop").catch(shelf.fail);
      warn(String(e));
      start(false);
    }
  }
  async function cancel() {
    const id = job.current;
    setStopping(true);
    try {
      await invoke("stop");
      if (job.current === id) {
        job.current = "";
        finish(false);
      }
    } catch (e) {
      warn(String(e));
    } finally {
      setStopping(false);
    }
  }
  const percent = Math.min(
    busy ? 99 : 100,
    Math.floor((done * 100) / (total || 1)),
  );
  const status = message
    ? sd
      ? "Copied to SD"
      : "Files served"
    : !busy
      ? "Transfer interrupted"
      : stopping
        ? "Canceling…"
        : sd
          ? "Copying to SD"
          : done
            ? "Sending to 3DS"
            : codes.length
              ? "Scan QR code"
              : "Waiting for FBI";
  const selector = (
    <>
      <label>
        SD card
        <select
          aria-label="SD card"
          value={path}
          onChange={(e) => {
            pick(e.target.value);
            chooseSD(e.target.value);
          }}
        >
          <option value="">Choose a removable drive</option>
          {drives.map((d) => (
            <option key={d.path} value={d.path}>
              {d.path} {d.name} · {d.format} · {size(d.free)} free
            </option>
          ))}
        </select>
      </label>
      <button
        className="link"
        onClick={() => refresh().catch((e) => warn(String(e)))}
      >
        Refresh drives
      </button>
    </>
  );
  if (sd && !copy)
    return (
      <QuickSD
        drive={drive}
        path={path}
        selector={
          <>
            {selector}
            {error && <p role="alert">{error}</p>}
          </>
        }
        refresh={revision}
        games={games}
        visible={visible}
        hide={hide}
        reopen={reopen}
        finish={finish}
        copy={() => setCopy(true)}
      />
    );
  if (!visible)
    return (
      <footer className="transferBar">
        <div className="transferIcon">
          {message ? (
            <CheckCircle2 />
          ) : sd ? (
            <HardDrive />
          ) : qr ? (
            <QrCode />
          ) : (
            <Wifi />
          )}
        </div>
        <div className="transferMeter">
          <div>
            <b role="status">{status}</b>
            <strong>{percent}%</strong>
          </div>
          <progress aria-label="Transfer progress" max={100} value={percent} />
          <small>
            {games.length === 1 ? games[0].name : games.length + " games"} ·{" "}
            {size(done)} of {size(total)}
          </small>
        </div>
        <button onClick={reopen}>
          {busy && codes.length ? "View QR code" : "Details"}
        </button>
        {!busy && (
          <button className="primary" onClick={() => finish(!!message)}>
            Dismiss
          </button>
        )}
      </footer>
    );
  if (message)
    return (
      <Modal title={copy ? "Copy to SD" : title} close={() => finish(true)}>
        <div className="success">
          <CheckCircle2 />
          <p>{message}</p>
          <button className="primary" onClick={() => finish(true)}>
            Done
          </button>
        </div>
      </Modal>
    );
  const tooBig = drive && drive.free < total;
  return (
    <Modal
      title={copy ? "Copy to SD" : title}
      close={() => (busy ? hide() : finish(false))}
    >
      <p>
        {games.length} selected · {size(total)}
      </p>
      {error && <p role="alert">{error}</p>}
      {!busy && (
        <>
          {sd ? (
            <>
              {selector}
              {drive && (
                <SpaceMeter
                  drive={drive}
                  space={estimate(games, drive)}
                  label="after copy"
                />
              )}
              <button className="link" onClick={() => setCopy(false)}>
                Back to quick install
              </button>
              {drive && (
                <p>
                  {tooBig
                    ? "Not enough free space."
                    : "FBI needs additional space to install games."}{" "}
                  {drive.format.toUpperCase() !== "FAT32" &&
                    "Check that the card is formatted as FAT32 for the 3DS."}
                </p>
              )}
              <p>A new folder will be created under /cias/ on this drive.</p>
            </>
          ) : (
            <>
              <div className="row">
                {["Saved console", "QR code"].map((s, i) => (
                  <button
                    key={s}
                    aria-pressed={qr === !!i}
                    onClick={() => setQR(!!i)}
                  >
                    {i ? <QrCode /> : <Wifi />}
                    {s}
                  </button>
                ))}
              </div>
              <p>
                Connect both devices to the same trusted network. In FBI, open
                Remote Install →{" "}
                {qr ? "Scan QR Code" : "Receive URLs over the network"}.
              </p>
              {qr && games.length > 1 && (
                <label>
                  <input
                    type="checkbox"
                    className="single"
                    checked={single}
                    onChange={(e) => setSingle(e.target.checked)}
                  />{" "}
                  One game per code for easier scanning
                </label>
              )}
              {!qr && (
                <label>
                  Console IP address
                  <input
                    placeholder="192.168.1.42"
                    value={ip}
                    onChange={(e) => setIP(e.target.value.trim())}
                  />
                </label>
              )}
              <small>
                Temporary links work on this network for up to two hours. Keep
                Pocket Shelf running.
              </small>
            </>
          )}
          <button
            className="primary wide"
            disabled={sd ? !drive || !!tooBig : !qr && !ip}
            onClick={transfer}
          >
            {sd ? <HardDrive /> : <ArrowRight />}
            {sd ? "Copy to SD" : qr ? "Show QR code" : "Send to 3DS"}
          </button>
        </>
      )}
      {busy && (
        <>
          {codes.length > 0 && (
            <div className="qr">
              <img alt="Scan with FBI" src={codes[index]} />
              {codes.length > 1 && (
                <div className="row">
                  <button disabled={!index} onClick={() => show(index - 1)}>
                    Back
                  </button>
                  {index + 1} / {codes.length}
                  <button
                    disabled={index === codes.length - 1}
                    onClick={() => show(index + 1)}
                  >
                    Next
                  </button>
                </div>
              )}
            </div>
          )}
          <p>
            {sd
              ? "Copying files…"
              : codes.length
                ? "Scan in FBI and confirm each batch."
                : done
                  ? "Sending files…"
                  : "Waiting for FBI. Confirm on your 3DS."}
          </p>
          <progress max={total || 1} value={done} />
          <small>
            {size(done)} of {size(total)}
          </small>
          <p>You can close this dialog and follow progress in the library.</p>
          <div className="row">
            <button disabled={stopping} onClick={cancel}>
              Cancel transfer
            </button>
            <button className="primary" onClick={hide}>
              Hide
            </button>
          </div>
        </>
      )}
    </Modal>
  );
}
