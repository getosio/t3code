import * as Option from "effect/Option";

import {
  decodeOsioModuleMessage,
  OSIO_PROTOCOL,
  type OsioModuleMessage,
  type OsioPageMessage,
} from "./protocol";

/** The page API the OSIO desktop preload exposes (contract section 2). */
export interface OsioLocalApp {
  readonly version: number;
  readonly post: (data: unknown) => boolean;
  readonly onMessage: (listener: (data: unknown) => void) => () => void;
}

declare global {
  interface Window {
    osioLocalApp?: OsioLocalApp;
  }
}

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
export type OsioOutgoing = DistributiveOmit<OsioPageMessage, "protocol">;

export interface OsioPort {
  readonly send: (message: OsioOutgoing) => boolean;
  readonly subscribe: (listener: (message: OsioModuleMessage) => void) => () => void;
}

/** Null unless the page runs inside an OSIO local-app view that speaks port version 1. */
export function connectOsioPort(host: { readonly osioLocalApp?: unknown }): OsioPort | null {
  const api = host.osioLocalApp as Partial<OsioLocalApp> | null | undefined;
  if (
    typeof api !== "object" ||
    api === null ||
    api.version !== 1 ||
    typeof api.post !== "function" ||
    typeof api.onMessage !== "function"
  ) {
    return null;
  }
  const { post, onMessage } = api;
  return {
    send: (message) => {
      try {
        return post({ protocol: OSIO_PROTOCOL, ...message });
      } catch {
        return false;
      }
    },
    subscribe: (listener) =>
      onMessage((data) => {
        const message = decodeOsioModuleMessage(data);
        if (Option.isSome(message)) listener(message.value);
      }),
  };
}
