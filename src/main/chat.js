import { randomUUID } from 'crypto'
import { getDb } from './db'
import { embedQuery, chatStream } from './llm'
import { vectorSearch, recentContext } from './retrieve'
import { buildMessages } from './prompt'
import { appendFileSync } from 'fs'
import { join } from 'path'
import { app } from 'electron'

// requestId -> { cancelled, stream }. The stream only exists once the search is
// done, so a cancel before that sets the flag and run() stops at its next step.
const active = new Map()

export function ask(sender, { bookId, question, selection }) {
  const requestId = randomUUID()
  run(sender, requestId, bookId, question, selection) // not awaited: answer streams later
  return { requestId }
}

export function cancel(requestId) {
  const req = active.get(requestId)
  if (!req) return
  req.cancelled = true
  req.stream?.abort()
}

// Dev builds only: append every prompt sent to the model, and the answer it gave,
// to <userData>/prompts.log, so you can check exactly which book text it saw.
// Debug aid only, so a failed write is reported but never stops the answer.
function devLog(text) {
  if (app.isPackaged) return
  try {
    appendFileSync(join(app.getPath('userData'), 'prompts.log'), text)
  } catch (err) {
    console.warn('Could not write prompts.log:', err.message)
  }
}

// The first 8 characters of the requestId tie each answer to its prompt,
// since two questions can be answered at the same time.
function logPrompt(requestId, messages, boundary) {
  const body = messages.map((m) => `--- ${m.role}\n${m.content}`).join('\n\n')
  devLog(
    `\n\n===== ${new Date().toISOString()} request ${requestId.slice(0, 8)} boundary=${boundary}\n${body}\n`
  )
}

function logAnswer(requestId, status, answer) {
  devLog(`\n--- answer (${status}, request ${requestId.slice(0, 8)})\n${answer || '(nothing)'}\n`)
}

class Cancelled extends Error {
  name = 'AbortError'
}

async function run(sender, requestId, bookId, question, selection) {
  const req = { cancelled: false, stream: null }
  active.set(requestId, req)
  const checkCancelled = () => {
    if (req.cancelled) throw new Cancelled()
  }
  // the window may close mid-answer; sending to it then would throw
  const send = (channel, data) => {
    if (!sender.isDestroyed()) sender.send(channel, data)
  }
  const db = getDb()
  let answer = '' // outside the try, so a cancelled answer can still be logged
  try {
    // 1. The boundary comes from the database, never from the renderer
    const boundary =
      db.prepare('SELECT max_pos FROM progress WHERE book_id = ?').get(bookId)?.max_pos ?? 0

    // 2-4. Search
    const qVec = await embedQuery(selection ? `${question} ${selection}` : question)
    checkCancelled()
    const hits = vectorSearch(db, bookId, qVec, boundary, 8)
    const recent = recentContext(db, bookId, boundary)

    // 5. Put excerpts in story order, with chapter names
    const titles = new Map(
      db
        .prepare('SELECT spine_index, title FROM chapters WHERE book_id = ?')
        .all(bookId)
        .map((r) => [r.spine_index, r.title])
    )
    const excerpts = hits
      .sort((a, b) => a.start_pos - b.start_pos)
      .map((h) => ({
        ...h,
        chapterTitle: titles.get(h.spine_index),
        text: h.text.replace(/\s+/g, ' ').trim()
      }))

    // the last 2 question/answer pairs, oldest first
    const history = db
      .prepare('SELECT role, content FROM messages WHERE book_id = ? ORDER BY id DESC LIMIT 4')
      .all(bookId)
      .reverse()
    const messages = buildMessages({ question, selection, excerpts, recent, history })
    logPrompt(requestId, messages, boundary)

    // 6. Stream the answer token by token
    req.stream = await chatStream(messages)
    if (req.cancelled) {
      // cancelled while the model was loading: close the stream too, or Ollama
      // keeps writing the whole answer for nobody
      req.stream.abort()
      throw new Cancelled()
    }
    for await (const part of req.stream) {
      if (sender.isDestroyed()) req.stream.abort() // nobody left to show it to
      const token = part.message?.content ?? ''
      answer += token
      send('chat:token', { requestId, token })
    }

    // 7. Save and finish. Question and answer are saved together, so a cancelled
    // or failed request never leaves a question without its answer in the history.
    const saveMsg = db.prepare(
      'INSERT INTO messages (book_id, role, content, pos_at_ask, created_at) VALUES (?, ?, ?, ?, ?)'
    )
    const now = Date.now()
    db.transaction(() => {
      saveMsg.run(bookId, 'user', question, boundary, now)
      saveMsg.run(bookId, 'assistant', answer, boundary, now)
    })()
    // one entry per chapter, even when several excerpts came from it
    const sources = [...new Map(excerpts.map((x) => [x.spine_index, x])).values()].map((x) => ({
      spineIndex: x.spine_index,
      title: x.chapterTitle || 'Section ' + (x.spine_index + 1)
    }))
    logAnswer(requestId, 'done', answer)
    send('chat:done', { requestId, sources })
  } catch (err) {
    logAnswer(requestId, err.name === 'AbortError' ? 'cancelled' : 'error: ' + err.message, answer)
    if (err.name === 'AbortError') send('chat:done', { requestId, sources: [], cancelled: true })
    else send('chat:error', { requestId, message: err.message || String(err) })
  } finally {
    active.delete(requestId)
  }
}
