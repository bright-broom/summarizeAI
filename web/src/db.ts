import type { Meeting } from './types'

const open = () =>
  new Promise<IDBDatabase>((ok, ng) => {
    const r = indexedDB.open('summarizeai', 1)
    r.onupgradeneeded = () => r.result.createObjectStore('meetings', { keyPath: 'id' })
    r.onsuccess = () => ok(r.result)
    r.onerror = () => ng(r.error)
  })

async function run<T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open()
  try {
    return await new Promise<T>((ok, ng) => {
      const tx = db.transaction('meetings', mode)
      const req = f(tx.objectStore('meetings'))
      tx.oncomplete = () => ok(req.result)
      tx.onerror = tx.onabort = () => ng(tx.error)
    })
  } finally {
    db.close()
  }
}

export const allMeetings = async () =>
  (await run('readonly', (s) => s.getAll() as IDBRequest<Meeting[]>)).sort((a, b) => b.createdAt - a.createdAt)
export const saveMeeting = (m: Meeting) => run('readwrite', (s) => s.put(m))
export const deleteMeeting = (id: string) => run('readwrite', (s) => s.delete(id))
