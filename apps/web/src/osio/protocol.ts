import { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts";
import * as Schema from "effect/Schema";

/** The app protocol carried inside the OSIO local-app port (contract section 5). */
export const OSIO_PROTOCOL = "osio-t3/1";

const Protocol = Schema.Literal(OSIO_PROTOCOL);

export const OsioNotifyKind = Schema.Literals([
  "completion",
  "failed",
  "approval",
  "input",
  "limited",
]);
export type OsioNotifyKind = typeof OsioNotifyKind.Type;

export const OsioThreadEventName = Schema.Literals([
  "thread.started",
  "thread.finished",
  "thread.approvalNeeded",
  "thread.failed",
]);
export type OsioThreadEventName = typeof OsioThreadEventName.Type;

export const OsioHello = Schema.Struct({
  protocol: Protocol,
  type: Schema.Literal("hello"),
  t3Version: Schema.String,
});

export const OsioNotify = Schema.Struct({
  protocol: Protocol,
  type: Schema.Literal("notify"),
  environmentId: EnvironmentId,
  threadId: ThreadId,
  title: Schema.String,
  body: Schema.String,
  kind: OsioNotifyKind,
});

export const OsioThreadEvent = Schema.Struct({
  protocol: Protocol,
  type: Schema.Literal("event"),
  name: OsioThreadEventName,
  environmentId: EnvironmentId,
  threadId: ThreadId,
  projectId: ProjectId,
  title: Schema.String,
});

/** page → module */
export const OsioPageMessage = Schema.Union([OsioHello, OsioNotify, OsioThreadEvent]);
export type OsioPageMessage = typeof OsioPageMessage.Type;

export const OsioTheme = Schema.Struct({
  protocol: Protocol,
  type: Schema.Literal("theme"),
  scheme: Schema.Literals(["light", "dark"]),
  themeId: Schema.optional(Schema.String),
});
export type OsioTheme = typeof OsioTheme.Type;

export const OsioNavigate = Schema.Struct({
  protocol: Protocol,
  type: Schema.Literal("navigate"),
  environmentId: EnvironmentId,
  threadId: ThreadId,
});
export type OsioNavigate = typeof OsioNavigate.Type;

/** module → page */
export const OsioModuleMessage = Schema.Union([OsioTheme, OsioNavigate]);
export type OsioModuleMessage = typeof OsioModuleMessage.Type;

/** Unknown types, other protocols and malformed messages decode to none and are ignored. */
export const decodeOsioModuleMessage = Schema.decodeUnknownOption(OsioModuleMessage);
