import { BrowserWindow } from 'electron'
import { getDb } from './db'
import { embedTexts, toBlob } from './llm'

let running = false
let activeBookId = null
export const setActiveBook = (id) => {
  activeBookId = id
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

export function startIndexer() {
  if (running) return // only ever one loop
  running = true
  loop().catch((err) => {
    running = false // let the next startIndexer() try again
    console.error('Indexer stopped:', err)
  })
}

async function loop() {
  const db = getDb()
  while (true) {
    // pick a book that still has un-embedded chunks (the open book first)
    const book = db
      .prepare(
        `
      SELECT c.book_id AS id, COALESCE(p.max_pos, 0) AS maxPos
      FROM chunks c LEFT JOIN progress p ON p.book_id = c.book_id
      WHERE c.embedding IS NULL
      ORDER BY (c.book_id = ?) DESC LIMIT 1`
      )
      .get(activeBookId)
    if (!book) {
      running = false
      return
    } // nothing left: stop

    // 32 chunks at a time: what the reader has already read comes first
    const batch = db
      .prepare(
        `
      SELECT id, text FROM chunks
      WHERE book_id = ? AND embedding IS NULL
      ORDER BY (end_pos <= ?) DESC, end_pos ASC LIMIT 32`
      )
      .all(book.id, book.maxPos)

    try {
      const vecs = await embedTexts(
        batch.map((b) => 'search_document: ' + b.text.replace(/\s+/g, ' ').trim())
      )
      const update = db.prepare('UPDATE chunks SET embedding = ? WHERE id = ?')
      db.transaction(() => batch.forEach((b, i) => update.run(toBlob(vecs[i]), b.id)))()
      sendProgress(book.id)
    } catch (err) {
      console.error('Embedding failed, retrying in 5 s:', err.message)
      await sleep(5000)
    }
  }
}

export function indexStatus(bookId) {
  const db = getDb()
  const maxPos =
    db.prepare('SELECT max_pos FROM progress WHERE book_id = ?').get(bookId)?.max_pos ?? 0
  const row = db
    .prepare(
      `
    SELECT COUNT(*) AS total,
           SUM(embedding IS NOT NULL) AS done,
           SUM(embedding IS NULL AND end_pos <= ?) AS missingBeforeYou
    FROM chunks WHERE book_id = ?`
    )
    .get(maxPos, bookId)
  return {
    bookId,
    total: row.total,
    done: row.done ?? 0,
    ready: row.total > 0 && (row.missingBeforeYou ?? 0) === 0
  }
}

function sendProgress(bookId) {
  const win = BrowserWindow.getAllWindows()[0]
  win?.webContents.send('index:progress', indexStatus(bookId))
}
