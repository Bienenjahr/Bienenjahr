// Kleiner Speicher auf dem Gerät (IndexedDB). Ist er gesperrt, etwa im privaten Modus, hält er die Daten nur bis zum Schließen.
const memory = new Map<string, unknown>()
let opening: Promise<IDBDatabase | null> | null = null

function open() {
  opening ??= new Promise((resolve) => {
    try {
      const req = indexedDB.open('imkerverein', 1)
      req.onupgradeneeded = () => req.result.createObjectStore('kv')
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => resolve(null)
    } catch {
      resolve(null)
    }
  })
  return opening
}
async function run<T>(mode: IDBTransactionMode, action: (s: IDBObjectStore) => IDBRequest, fallback: () => T): Promise<T> {
  const db = await open()
  if (!db) return fallback()
  return new Promise((resolve, reject) => {
    const tx = db.transaction('kv', mode)
    const req = action(tx.objectStore('kv'))
    tx.oncomplete = () => resolve(req.result as T)
    tx.onerror = tx.onabort = () => reject(tx.error)
  })
}
const inMemory = (prefix: string) => [...memory.keys()].filter((k) => k.startsWith(prefix))
const range = (prefix: string) => IDBKeyRange.bound(prefix, `${prefix}\uffef`)

export const kvGet = <T>(key: string) => run<T | undefined>('readonly', (s) => s.get(key), () => memory.get(key) as T | undefined)
export const kvSet = (key: string, value: unknown) => run<unknown>('readwrite', (s) => s.put(value, key), () => memory.set(key, value))
export const kvDelete = (key: string) => run<unknown>('readwrite', (s) => s.delete(key), () => memory.delete(key))
export const kvAll = <T>(prefix: string) => run<T[]>('readonly', (s) => s.getAll(range(prefix)), () => inMemory(prefix).sort().map((k) => memory.get(k) as T))
export const kvDeleteAll = (prefix: string) => run<unknown>('readwrite', (s) => s.delete(range(prefix)), () => inMemory(prefix).forEach((k) => memory.delete(k)))
