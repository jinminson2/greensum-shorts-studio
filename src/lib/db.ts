/**
 * Tiny IndexedDB wrapper — the whole persistence layer.
 * No Supabase, no server: projects and media blobs live in the browser.
 */
const DB_NAME = 'greensum-shorts-studio'
const DB_VERSION = 1

const STORE_PROJECTS = 'projects'
const STORE_MEDIA = 'media'
const STORE_META = 'meta'

let dbPromise: Promise<IDBDatabase> | null = null

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains(STORE_PROJECTS)) db.createObjectStore(STORE_PROJECTS, { keyPath: 'id' })
      if (!db.objectStoreNames.contains(STORE_MEDIA)) db.createObjectStore(STORE_MEDIA)
      if (!db.objectStoreNames.contains(STORE_META)) db.createObjectStore(STORE_META)
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error ?? new Error('IndexedDB open failed'))
  })
  return dbPromise
}

function tx<T>(store: string, mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return openDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const t = db.transaction(store, mode)
        const r = run(t.objectStore(store))
        r.onsuccess = () => resolve(r.result)
        r.onerror = () => reject(r.error ?? new Error('IndexedDB request failed'))
      }),
  )
}

export const idb = {
  async putProject(project: unknown): Promise<void> {
    await tx(STORE_PROJECTS, 'readwrite', (s) => s.put(project) as IDBRequest<IDBValidKey>)
  },
  async getProject<T>(id: string): Promise<T | undefined> {
    return tx<T | undefined>(STORE_PROJECTS, 'readonly', (s) => s.get(id) as IDBRequest<T | undefined>)
  },
  async deleteProject(id: string): Promise<void> {
    await tx(STORE_PROJECTS, 'readwrite', (s) => s.delete(id) as IDBRequest<undefined>)
  },
  async putMedia(id: string, blob: Blob): Promise<void> {
    await tx(STORE_MEDIA, 'readwrite', (s) => s.put(blob, id) as IDBRequest<IDBValidKey>)
  },
  async getMedia(id: string): Promise<Blob | undefined> {
    return tx<Blob | undefined>(STORE_MEDIA, 'readonly', (s) => s.get(id) as IDBRequest<Blob | undefined>)
  },
  async deleteMedia(id: string): Promise<void> {
    await tx(STORE_MEDIA, 'readwrite', (s) => s.delete(id) as IDBRequest<undefined>)
  },
  async setMeta(key: string, value: unknown): Promise<void> {
    await tx(STORE_META, 'readwrite', (s) => s.put(value, key) as IDBRequest<IDBValidKey>)
  },
  async getMeta<T>(key: string): Promise<T | undefined> {
    return tx<T | undefined>(STORE_META, 'readonly', (s) => s.get(key) as IDBRequest<T | undefined>)
  },
}

export const LAST_PROJECT_KEY = 'lastProjectId'
