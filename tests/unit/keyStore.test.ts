import { describe, expect, it } from "vitest";
import { createKeyStore } from "../../src/keyStore.ts";

function memoryStorage(): {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
  dump(): Record<string, string>;
} {
  const data = new Map<string, string>();
  return {
    getItem(key) {
      return data.has(key) ? (data.get(key) as string) : null;
    },
    setItem(key, value) {
      data.set(key, value);
    },
    removeItem(key) {
      data.delete(key);
    },
    dump() {
      return Object.fromEntries(data);
    },
  };
}

describe("createKeyStore", () => {
  it("stores the key in session storage by default", () => {
    const session = memoryStorage();
    const local = memoryStorage();
    const store = createKeyStore({ session, local });
    store.set("fixture-session");
    expect(store.get()).toBe("fixture-session");
    expect(session.dump()["arch-canvas:apiKey"]).toBe("fixture-session");
    expect(local.dump()["arch-canvas:apiKey"]).toBeUndefined();
  });

  it("writes local storage when remember is on", () => {
    const session = memoryStorage();
    const local = memoryStorage();
    const store = createKeyStore({ session, local });
    store.set("fixture-local");
    store.remember(true);
    expect(local.dump()["arch-canvas:apiKey"]).toBe("fixture-local");
    expect(store.get()).toBe("fixture-local");
  });

  it("forget clears session and local storage", () => {
    const session = memoryStorage();
    const local = memoryStorage();
    const store = createKeyStore({ session, local });
    store.set("fixture-forget");
    store.remember(true);
    store.forget();
    expect(store.get()).toBe("");
    expect(session.dump()["arch-canvas:apiKey"]).toBeUndefined();
    expect(local.dump()["arch-canvas:apiKey"]).toBeUndefined();
  });
});
