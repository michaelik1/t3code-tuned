import { useEffect } from "react";

import { appAtomRegistry } from "../rpc/atomRegistry";
import { startAntigravityCacheKeepaliveWatcher } from "../state/antigravityCacheKeepalive";

/** Keeps Antigravity parent threads warm in the background when auto-ping is enabled. */
export function AntigravityCacheKeepaliveCoordinator() {
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- subscribes the global cache keepalive watcher to store atoms and timers while mounted
  useEffect(() => startAntigravityCacheKeepaliveWatcher(appAtomRegistry), []);
  return null;
}
