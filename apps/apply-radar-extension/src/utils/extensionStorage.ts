// src/utils/extensionStorage.ts
// Cross-browser extension storage utility.
//
// chrome.storage.local is callback-based.
// browser.storage.local (WebExtensions) is Promise-based.

type MaybePromise<T> = T | Promise<T>;

type StorageArea = {
  get: (
    keys: string[] | string,
    callback?: (items: Record<string, unknown>) => void,
  ) => MaybePromise<Record<string, unknown>>;
  set: (
    items: Record<string, unknown>,
    callback?: () => void,
  ) => MaybePromise<void>;
  remove: (
    keys: string[] | string,
    callback?: () => void,
  ) => MaybePromise<void>;
};

/** The globals this file looks for (either may be missing, e.g. in tests). */
type ExtensionGlobals = {
  browser?: { storage?: { local?: StorageArea } };
  chrome?: { storage?: { local?: StorageArea }; runtime?: { lastError?: unknown } };
};
const extensionGlobals = globalThis as unknown as ExtensionGlobals;

function isPromise<T = unknown>(value: unknown): value is Promise<T> {
  return (
    !!value &&
    typeof value === "object" &&
    typeof (value as { then?: unknown }).then === "function"
  );
}

function getChromeLastError(): unknown {
  return extensionGlobals.chrome?.runtime?.lastError;
}

function toError(err: unknown): Error {
  if (err instanceof Error) return err;
  if (typeof err === "string") return new Error(err);
  try {
    return new Error(JSON.stringify(err));
  } catch {
    return new Error(String(err));
  }
}

const extensionStorage: StorageArea | null = (() => {
  const browserStorage = extensionGlobals.browser?.storage?.local;
  if (browserStorage) return browserStorage;

  const chromeStorage = extensionGlobals.chrome?.storage?.local;
  if (chromeStorage) return chromeStorage;

  return null;
})();

export function setExtensionStorage(key: string, value: unknown): Promise<void> {
  if (!extensionStorage) {
    return Promise.reject(new Error("No extension storage available"));
  }

  const data: Record<string, unknown> = { [key]: value };

  try {
    return new Promise<void>((resolve, reject) => {
      let completedSync = false;

      const onDone = () => {
        const lastError = getChromeLastError();
        if (lastError) reject(toError(lastError));
        else resolve();
      };

      const maybe = extensionStorage.set(data, () => {
        // Callback-based implementations (chrome.storage) will invoke this.
        // Promise-based implementations (browser.storage) generally ignore it.
        completedSync = true;
        onDone();
      });

      // Promise path (browser.storage)
      if (isPromise<void>(maybe)) {
        maybe.then(resolve, (err) => reject(toError(err)));
        return;
      }

      // Callback path (chrome.storage): if the callback was not invoked
      // synchronously, it will resolve/reject later.
      if (completedSync) return;
    });
  } catch (e) {
    return Promise.reject(toError(e));
  }
}

export function getExtensionStorage<T = unknown>(key: string): Promise<T | null> {
  if (!extensionStorage) {
    return Promise.reject(new Error("No extension storage available"));
  }

  try {
    const maybe = extensionStorage.get([key]);
    if (isPromise<Record<string, T>>(maybe)) {
      return maybe.then((result) => result?.[key] ?? null);
    }

    return new Promise<T | null>((resolve, reject) => {
      extensionStorage.get([key], (result: Record<string, unknown>) => {
        const lastError = getChromeLastError();
        if (lastError) reject(toError(lastError));
        // Stored values are whatever was saved under this key: trusted as T.
        else resolve((result?.[key] as T | undefined) ?? null);
      });
    });
  } catch (e) {
    return Promise.reject(toError(e));
  }
}

export function removeExtensionStorage(key: string): Promise<void> {
  if (!extensionStorage) {
    return Promise.reject(new Error("No extension storage available"));
  }

  try {
    const maybe = extensionStorage.remove(key);
    if (isPromise<void>(maybe)) {
      return maybe;
    }

    return new Promise<void>((resolve, reject) => {
      extensionStorage.remove(key, () => {
        const lastError = getChromeLastError();
        if (lastError) reject(toError(lastError));
        else resolve();
      });
    });
  } catch (e) {
    return Promise.reject(toError(e));
  }
}
