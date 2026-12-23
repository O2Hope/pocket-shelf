import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { HardDrive } from "lucide-react";
import { native, size, type Game } from "./library";
import type { Checklist } from "./SetupGuide";

export type Drive = {
  path: string;
  name: string;
  format: string;
  free: number;
  capacity: number;
  setup: Checklist;
};

export type StoragePlan = {
  free: number;
  reserve: number;
  sizes: Record<string, number>;
  replaced: Record<string, number>;
};

export function estimate(
  games: Game[],
  drive: Drive,
  plan?: StoragePlan,
  cleanup = 0,
) {
  const bytes = games.reduce(
    (sum, g) => sum + (plan?.sizes[g.id] ?? g.size),
    0,
  );
  const replaced = games.reduce(
    (sum, g) => sum + (plan?.replaced[g.id] ?? 0),
    0,
  );
  const available = plan?.free ?? drive.free;
  const reserve = games.length ? (plan?.reserve ?? 0) : 0;
  const required = bytes + reserve;
  const short = required - available - cleanup;
  const verified =
    plan !== undefined && games.every((g) => plan.sizes[g.id] !== undefined);
  return {
    available,
    required,
    short,
    remaining: Math.min(
      drive.capacity,
      available + cleanup + replaced - required,
    ),
    blocked: verified && short > 0,
  };
}

function amount(n: number) {
  return n > 0 && n < 1024 * 1024 ? "<1 MB" : size(n);
}

export function SpaceMeter({
  drive,
  space,
  label,
}: {
  drive: Drive;
  space: ReturnType<typeof estimate>;
  label?: string;
}) {
  const { available, remaining, short } = space;
  const percent = (free: number) =>
    Math.min(100, Math.max(0, 100 * (1 - free / (drive.capacity || 1))));
  return (
    <div
      className={"spaceMeter" + (short > 0 ? " lowSpace" : "")}
      role="status"
    >
      <div className="spaceLabels">
        <span>
          <b>{amount(available)}</b> free of {amount(drive.capacity)}
        </span>
        {label && (
          <strong>
            {short > 0
              ? amount(short) + " short" + (space.blocked ? "" : " · " + label)
              : "≈ " + amount(remaining) + " left · " + label}
          </strong>
        )}
      </div>
      <div className="spaceTrack" aria-hidden="true">
        <div style={{ width: percent(short > 0 ? 0 : remaining) + "%" }} />
        <div style={{ width: percent(available) + "%" }} />
      </div>
    </div>
  );
}

export function LibraryStorage({
  games,
  path,
  pick,
  refresh,
}: {
  games: Game[];
  path: string;
  pick: (path: string) => void;
  refresh: number;
}) {
  const [drives, setDrives] = useState<Drive[]>([]);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!native) return;
    let live = true,
      reading = false;
    async function scan() {
      if (reading || document.hidden) return;
      reading = true;
      try {
        const list = await invoke<Drive[]>("drives");
        if (!live) return;
        setDrives(list);
        setFailed(false);
        if (!list.some((d) => d.path === path))
          pick(list.length === 1 ? list[0].path : "");
      } catch {
        if (live) {
          setFailed(true);
          setDrives([]);
        }
      } finally {
        reading = false;
      }
    }
    void scan();
    const timer = setInterval(scan, 6000);
    window.addEventListener("focus", scan);
    document.addEventListener("visibilitychange", scan);
    return () => {
      live = false;
      clearInterval(timer);
      window.removeEventListener("focus", scan);
      document.removeEventListener("visibilitychange", scan);
    };
  }, [refresh, path, pick]);
  const drive = drives.find((d) => d.path === path);
  if (!native) return null;
  return (
    <div className="libraryStorage">
      <HardDrive />
      {drives.length > 1 ? (
        <select
          aria-label="Storage preview drive"
          value={path}
          onChange={(e) => pick(e.target.value)}
        >
          <option value="">Choose SD</option>
          {drives.map((d) => (
            <option key={d.path} value={d.path}>
              {d.path} {d.name}
            </option>
          ))}
        </select>
      ) : drive ? (
        <b title={drive.name}>SD {drive.path}</b>
      ) : (
        <span>{failed ? "SD space unavailable" : "No SD detected"}</span>
      )}
      {drive && (
        <SpaceMeter
          drive={drive}
          space={estimate(games, drive)}
          label={games.length ? "CIA estimate" : undefined}
        />
      )}
    </div>
  );
}
