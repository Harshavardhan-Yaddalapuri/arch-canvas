export const CACHE_MAX_BYTES = 50_000_000;

const DB_NAME = "arch-canvas";
const DB_VERSION = 1;
const SNAPSHOTS = "snapshots";
const REFS = "refs";

export type CachedSnapshot = {
  owner: string;
  repo: string;
  sha: string;
  ref?: string;
  tree: { path: string; size: number }[];
  files: Record<string, string>;
  graph: unknown;
  trimmed?: { path: string; reason: string }[];
  bytes: number;
  accessedAt: number;
};

type SnapshotRow = CachedSnapshot & { key: string };
type RefRow = { key: string; sha: string };

export type RepoCache = {
  get(owner: string, repo: string, sha: string): Promise<CachedSnapshot | undefined>;
  put(snapshot: CachedSnapshot): Promise<void>;
  evict(): Promise<void>;
  clear(): Promise<void>;
  getRef(owner: string, repo: string, ref: string): Promise<string | undefined>;
  drop(owner: string, repo: string, sha: string): Promise<void>;
};

export function snapshotKey(owner: string, repo: string, sha: string): string {
  return `${owner}/${repo}@${sha}`;
}

export function refKey(owner: string, repo: string, ref: string): string {
  return `${owner}/${repo}@${ref}`;
}

export function createRepoCache(idb: IDBFactory, opts?: { maxBytes?: number }): RepoCache {
  const maxBytes = opts?.maxBytes ?? CACHE_MAX_BYTES;

  async function db(): Promise<IDBDatabase> {
    return openDb(idb);
  }

  return {
    async get(owner, repo, sha) {
      const row = await req<SnapshotRow | undefined>(
        (await db()).transaction(SNAPSHOTS, "readonly").objectStore(SNAPSHOTS).get(snapshotKey(owner, repo, sha)),
      );
      if (!row) return undefined;
      if (!isSnapshot(row)) {
        await this.drop(owner, repo, sha);
        return undefined;
      }
      row.accessedAt = Date.now();
      await req((await db()).transaction(SNAPSHOTS, "readwrite").objectStore(SNAPSHOTS).put(row));
      return stripKey(row);
    },
    async put(snapshot) {
      const graphBytes = snapshot.graph ? JSON.stringify(snapshot.graph).length : 0;
      const row: SnapshotRow = {
        ...snapshot,
        bytes: snapshot.bytes + graphBytes,
        key: snapshotKey(snapshot.owner, snapshot.repo, snapshot.sha),
      };
      const database = await db();
      const tx = database.transaction([SNAPSHOTS, REFS], "readwrite");
      tx.objectStore(SNAPSHOTS).put(row);
      if (snapshot.ref) {
        tx.objectStore(REFS).put({ key: refKey(snapshot.owner, snapshot.repo, snapshot.ref), sha: snapshot.sha });
      }
      tx.objectStore(REFS).put({
        key: refKey(snapshot.owner, snapshot.repo, snapshot.sha),
        sha: snapshot.sha,
      });
      await txDone(tx);
      await this.evict();
    },
    async evict() {
      const database = await db();
      const rows = await req<SnapshotRow[]>(database.transaction(SNAPSHOTS, "readonly").objectStore(SNAPSHOTS).getAll());
      let total = rows.reduce((sum, row) => sum + row.bytes, 0);
      if (total <= maxBytes) return;
      const ordered = [...rows].sort((a, b) => a.accessedAt - b.accessedAt || a.key.localeCompare(b.key));
      const refs = await req<RefRow[]>(database.transaction(REFS, "readonly").objectStore(REFS).getAll());
      const tx = database.transaction([SNAPSHOTS, REFS], "readwrite");
      const dropped = new Set<string>();
      for (const row of ordered) {
        if (total <= maxBytes) break;
        tx.objectStore(SNAPSHOTS).delete(row.key);
        dropped.add(row.sha);
        total -= row.bytes;
      }
      for (const ref of refs) {
        if (dropped.has(ref.sha)) tx.objectStore(REFS).delete(ref.key);
      }
      await txDone(tx);
    },
    async drop(owner, repo, sha) {
      const database = await db();
      const tx = database.transaction([SNAPSHOTS, REFS], "readwrite");
      tx.objectStore(SNAPSHOTS).delete(snapshotKey(owner, repo, sha));
      const refs = await req<RefRow[]>(tx.objectStore(REFS).getAll());
      for (const ref of refs) {
        if (ref.sha === sha && ref.key.startsWith(`${owner}/${repo}@`)) {
          tx.objectStore(REFS).delete(ref.key);
        }
      }
      await txDone(tx);
    },
    async clear() {
      const database = await db();
      const tx = database.transaction([SNAPSHOTS, REFS], "readwrite");
      tx.objectStore(SNAPSHOTS).clear();
      tx.objectStore(REFS).clear();
      await txDone(tx);
    },
    async getRef(owner, repo, ref) {
      const row = await req<RefRow | undefined>(
        (await db()).transaction(REFS, "readonly").objectStore(REFS).get(refKey(owner, repo, ref)),
      );
      return row?.sha;
    },
  };
}

function stripKey(row: SnapshotRow): CachedSnapshot {
  return {
    owner: row.owner,
    repo: row.repo,
    sha: row.sha,
    ref: row.ref,
    tree: row.tree,
    files: row.files,
    graph: row.graph,
    trimmed: row.trimmed,
    bytes: row.bytes,
    accessedAt: row.accessedAt,
  };
}

function isSnapshot(row: SnapshotRow): boolean {
  return (
    typeof row.owner === "string" &&
    typeof row.repo === "string" &&
    typeof row.sha === "string" &&
    row.files !== null &&
    typeof row.files === "object" &&
    typeof row.bytes === "number"
  );
}

function openDb(idb: IDBFactory): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = idb.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(SNAPSHOTS)) {
        database.createObjectStore(SNAPSHOTS, { keyPath: "key" });
      }
      if (!database.objectStoreNames.contains(REFS)) {
        database.createObjectStore(REFS, { keyPath: "key" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("indexeddb open failed"));
  });
}

function req<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("indexeddb request failed"));
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("indexeddb tx failed"));
    tx.onabort = () => reject(tx.error ?? new Error("indexeddb tx aborted"));
  });
}
