import { describe, expect, it, vi } from "vite-plus/test";

import { connectOsioPort } from "../port";
import { makeFakeLocalApp } from "./fakeLocalApp";

describe("osio port", () => {
  it("is absent without a version 1 osioLocalApp", () => {
    expect(connectOsioPort({})).toBeNull();
    expect(connectOsioPort({ osioLocalApp: null })).toBeNull();
    expect(connectOsioPort({ osioLocalApp: { ...makeFakeLocalApp().api, version: 2 } })).toBeNull();
    expect(connectOsioPort({ osioLocalApp: { version: 1, post: () => true } })).toBeNull();
  });

  it("stamps outgoing messages with the protocol", () => {
    const fake = makeFakeLocalApp();
    const port = connectOsioPort({ osioLocalApp: fake.api });
    expect(port?.send({ type: "hello", t3Version: "0.1.7" })).toBe(true);
    expect(fake.posted).toEqual([{ protocol: "osio-t3/1", type: "hello", t3Version: "0.1.7" }]);
  });

  it("reports a refused or throwing post as false", () => {
    const refusing = connectOsioPort({
      osioLocalApp: { ...makeFakeLocalApp().api, post: () => false },
    });
    const throwing = connectOsioPort({
      osioLocalApp: {
        ...makeFakeLocalApp().api,
        post: () => {
          throw new Error("cloned");
        },
      },
    });
    expect(refusing?.send({ type: "hello", t3Version: "x" })).toBe(false);
    expect(throwing?.send({ type: "hello", t3Version: "x" })).toBe(false);
  });

  it("delivers only well-formed module messages of this protocol", () => {
    const fake = makeFakeLocalApp();
    const listener = vi.fn();
    const unsubscribe = connectOsioPort({ osioLocalApp: fake.api })!.subscribe(listener);
    fake.deliver({ protocol: "osio-t3/1", type: "theme", scheme: "dark", extra: 1 });
    fake.deliver({ protocol: "osio-t3/1", type: "navigate", environmentId: "env", threadId: "t" });
    fake.deliver({ protocol: "osio-t3/2", type: "theme", scheme: "dark" });
    fake.deliver({ protocol: "osio-t3/1", type: "theme", scheme: "sepia" });
    fake.deliver({ protocol: "osio-t3/1", type: "command", id: "chat.new" });
    fake.deliver({ protocol: "osio-t3/1", type: "navigate", environmentId: "", threadId: "t" });
    fake.deliver("theme");
    expect(listener.mock.calls).toEqual([
      [{ protocol: "osio-t3/1", type: "theme", scheme: "dark" }],
      [{ protocol: "osio-t3/1", type: "navigate", environmentId: "env", threadId: "t" }],
    ]);
    unsubscribe();
    expect(fake.listenerCount()).toBe(0);
  });
});
