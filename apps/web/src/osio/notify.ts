import type { EnvironmentId, ThreadId } from "@t3tools/contracts";

import type { SidebarThreadStatus } from "../components/Sidebar.logic";
import type { ThreadNotificationKind } from "../components/ThreadNotificationCoordinator.logic";
import { getClientSettings } from "../hooks/useSettings";
import { hasDesktopNotifications } from "../threadNotifications";
import type { OsioPort } from "./port";
import type { OsioNotifyKind } from "./protocol";

export interface OsioNotificationInput {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly title: string;
  readonly body: string;
  readonly kind: ThreadNotificationKind;
  readonly status: SidebarThreadStatus;
}

let notifyPort: OsioPort | null = null;

export function installOsioNotify(port: OsioPort): () => void {
  notifyPort = port;
  return () => {
    if (notifyPort === port) notifyPort = null;
  };
}

export function osioNotifyKind(kind: ThreadNotificationKind, status: SidebarThreadStatus) {
  if (kind === "completion") return "completion" satisfies OsioNotifyKind;
  if (status === "approval" || status === "failed" || status === "limited") return status;
  return "input" satisfies OsioNotifyKind;
}

/**
 * Called by ThreadNotificationCoordinator in place of an OS notification. True means the
 * OSIO host owns the notice and the OS branch is skipped; false (no port) leaves T3 unchanged.
 */
export function presentOsioNotification(input: OsioNotificationInput): boolean {
  const port = notifyPort;
  if (port === null) return false;
  // Same conditions under which T3 would have tried an OS notification.
  if (!hasDesktopNotifications(getClientSettings().notificationMode)) return true;
  if (document.visibilityState === "visible" && document.hasFocus()) return true;
  port.send({
    type: "notify",
    environmentId: input.environmentId,
    threadId: input.threadId,
    title: input.title,
    body: input.body,
    kind: osioNotifyKind(input.kind, input.status),
  });
  return true;
}
