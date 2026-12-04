export interface StoredUpload {
  localId: string;
  projectId: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  partSizeBytes: number;
  totalParts: number;
  uploadId?: string;
  photoId?: string;
  uploadedParts: number[];
  blob: Blob;
  createdAt: string;
}

const DB_NAME = "luma-uploads";
const STORE = "files";
const VERSION = 1;

let opening: Promise<IDBDatabase> | null = null;

function openDatabase(): Promise<IDBDatabase> {
  if (typeof indexedDB === "undefined") {
    return Promise.reject(new Error("This browser cannot save uploads for resume."));
  }
  if (opening) return opening;
  opening = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(STORE)) {
        const store = database.createObjectStore(STORE, { keyPath: "localId" });
        store.createIndex("projectId", "projectId", { unique: false });
        store.createIndex("uploadId", "uploadId", { unique: false });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Could not open upload storage."));
  });
  return opening;
}

function transaction<T>(
  mode: IDBTransactionMode,
  operation: (store: IDBObjectStore) => IDBRequest<T> | void,
): Promise<T | undefined> {
  return openDatabase().then(
    (database) =>
      new Promise<T | undefined>((resolve, reject) => {
        const tx = database.transaction(STORE, mode);
        const store = tx.objectStore(STORE);
        let request: IDBRequest<T> | void;
        try {
          request = operation(store);
        } catch (error) {
          reject(error);
          return;
        }
        tx.oncomplete = () => resolve(request ? request.result : undefined);
        tx.onerror = () => reject(tx.error ?? new Error("Upload storage failed."));
        tx.onabort = () => reject(tx.error ?? new Error("Upload storage was interrupted."));
      }),
  );
}

export async function saveUpload(record: StoredUpload): Promise<void> {
  await transaction("readwrite", (store) => store.put(record));
}

export async function getUploads(projectId: string): Promise<StoredUpload[]> {
  const records = await transaction<StoredUpload[]>("readonly", (store) => {
    const index = store.index("projectId");
    return index.getAll(projectId) as IDBRequest<StoredUpload[]>;
  });
  return records ?? [];
}

export async function removeUpload(localId: string): Promise<void> {
  await transaction("readwrite", (store) => store.delete(localId));
}

export async function findUploadByUploadId(uploadId: string): Promise<StoredUpload | null> {
  const record = await transaction<StoredUpload | undefined>("readonly", (store) => {
    const index = store.index("uploadId");
    return index.get(uploadId) as IDBRequest<StoredUpload | undefined>;
  });
  return record ?? null;
}
