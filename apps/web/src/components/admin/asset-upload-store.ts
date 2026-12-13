export interface StoredAssetUpload {
  localId: string;
  assetId?: string;
  uploadId?: string;
  version?: number;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  kind: string;
  name: string;
  licence: string;
  licenceType?: string;
  licenceUrl?: string | null;
  attribution?: string | null;
  source?: string | null;
  tags: string[];
  publicUse: boolean;
  partSizeBytes?: number;
  totalParts?: number;
  uploadedParts: number[];
  blob: Blob;
  createdAt: string;
}

const DB_NAME = "luma-asset-uploads";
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
        store.createIndex("assetId", "assetId", { unique: false });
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

export async function saveAssetUpload(record: StoredAssetUpload): Promise<void> {
  await transaction("readwrite", (store) => store.put(record));
}

export async function listAssetUploads(): Promise<StoredAssetUpload[]> {
  const records = await transaction<StoredAssetUpload[]>(
    "readonly",
    (store) => store.getAll() as IDBRequest<StoredAssetUpload[]>,
  );
  return records ?? [];
}

export async function removeAssetUpload(localId: string): Promise<void> {
  await transaction("readwrite", (store) => store.delete(localId));
}
