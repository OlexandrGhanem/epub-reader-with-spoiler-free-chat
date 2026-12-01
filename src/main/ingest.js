import { getDb } from './db'
import { chunkChapter } from './chunker'
import { EMBED_MODEL } from './llm'

export function submitBook({ bookId, chapters }) {
  const db = getDb()
  const existing = db.prepare('SELECT COUNT(*) AS n FROM chunks WHERE book_id = ?').get(bookId).n
  if (existing > 0) return { chunkCount: existing } // already done earlier

  const total = chapters.reduce((s, c) => s + c.length, 0)
  const insChapter = db.prepare(
    'INSERT OR REPLACE INTO chapters (book_id, spine_index, href, title, start_pos, length) VALUES (?, ?, ?, ?, ?, ?)'
  )
  const insChunk = db.prepare(
    'INSERT INTO chunks (book_id, spine_index, start_pos, end_pos, text) VALUES (?, ?, ?, ?, ?)'
  )
  // chunks_fts is filled by the chunks_ai trigger in db.js; inserting into it
  // here as well would index every chunk twice.

  let count = 0
  db.transaction(() => {
    // all-or-nothing, and much faster
    db.prepare('UPDATE books SET total_chars = ?, embed_model = ? WHERE id = ?').run(
      total,
      EMBED_MODEL,
      bookId
    )
    for (const ch of chapters) {
      insChapter.run(bookId, ch.spineIndex, ch.href, ch.title ?? null, ch.startPos, ch.length)
      for (const c of chunkChapter(ch)) {
        insChunk.run(bookId, c.spineIndex, c.startPos, c.endPos, c.text)
        count++
      }
    }
  })()
  return { chunkCount: count }
}
