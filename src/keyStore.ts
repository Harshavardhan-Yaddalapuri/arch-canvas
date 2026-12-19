export type StorageLike = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
};

export type KeyStore = {
  get(): string;
  set(value: string): void;
  forget(): void;
  remember(on: boolean): void;
  remembered(): boolean;
};

const KEY = "arch-canvas:apiKey";
const REMEMBER = "arch-canvas:remember";

export function createKeyStore(storage: { session: StorageLike; local: StorageLike }): KeyStore {
  return {
    get() {
      if (storage.local.getItem(REMEMBER) === "1") {
        return storage.local.getItem(KEY) ?? storage.session.getItem(KEY) ?? "";
      }
      return storage.session.getItem(KEY) ?? "";
    },
    set(value: string) {
      storage.session.setItem(KEY, value);
      if (storage.local.getItem(REMEMBER) === "1") {
        storage.local.setItem(KEY, value);
      } else {
        storage.local.removeItem(KEY);
      }
    },
    forget() {
      storage.session.removeItem(KEY);
      storage.local.removeItem(KEY);
      storage.session.removeItem(REMEMBER);
      storage.local.removeItem(REMEMBER);
    },
    remember(on: boolean) {
      if (on) {
        const value = storage.session.getItem(KEY) ?? storage.local.getItem(KEY) ?? "";
        storage.local.setItem(REMEMBER, "1");
        storage.session.setItem(REMEMBER, "1");
        if (value !== "") storage.local.setItem(KEY, value);
      } else {
        storage.local.removeItem(REMEMBER);
        storage.session.removeItem(REMEMBER);
        storage.local.removeItem(KEY);
      }
    },
    remembered() {
      return storage.local.getItem(REMEMBER) === "1";
    },
  };
}

export function browserKeyStore(): KeyStore {
  return createKeyStore({ session: sessionStorage, local: localStorage });
}
