import { useEffect, useRef } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { enqueueFileTransferPaths, refreshFileTransferDevices } from "../../features/file-transfer/api";
import type { IslandMode, IslandPage } from "./types";

type DropOptions = {
  page: IslandPage;
  mode: IslandMode;
  expandOnDrop: boolean;
  openPage: (page: IslandPage) => void;
  setPage: (page: IslandPage) => void;
  collapse: () => void;
};

/**
 * Explorer files enter the island: expand the transfer page while dragging, enqueue on drop,
 * and restore the previous view when the drag leaves without dropping.
 */
export function useFileTransferDrop({ page, mode, expandOnDrop, openPage, setPage, collapse }: DropOptions) {
  const saved = useRef<{ page: IslandPage; mode: IslandMode } | null>(null);
  const latest = useRef({ page, mode, expandOnDrop, openPage, setPage, collapse });
  latest.current = { page, mode, expandOnDrop, openPage, setPage, collapse };

  useEffect(() => {
    if (!isTauri()) return;
    let disposed = false;
    let unlisten: (() => void) | undefined;
    void getCurrentWebview().onDragDropEvent(({ payload }) => {
      const options = latest.current;
      if (payload.type === "enter" || payload.type === "over") {
        if (!options.expandOnDrop || saved.current) return;
        saved.current = { page: options.page, mode: options.mode };
        options.openPage("shelf");
        return;
      }
      if (payload.type === "drop") {
        saved.current = null;
        options.openPage("shelf");
        if (payload.paths.length > 0) {
          void enqueueFileTransferPaths(payload.paths).catch((error: unknown) => console.error("Failed to enqueue dropped files", error));
          void refreshFileTransferDevices().catch(() => undefined);
        }
        return;
      }
      const previous = saved.current;
      saved.current = null;
      if (!previous) return;
      options.setPage(previous.page);
      if (previous.mode === "collapsed") options.collapse();
    }).then((stop) => {
      if (disposed) stop(); else unlisten = stop;
    }).catch((error: unknown) => console.error("Failed to listen for file drops", error));
    return () => { disposed = true; unlisten?.(); };
  }, []);
}
