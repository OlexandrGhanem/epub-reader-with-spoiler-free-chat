// src/main/prompt.js
export const SYSTEM = `You are a reading companion for someone partway through a book.
You can ONLY use the EXCERPTS below. They come from the part of the book the reader has already read.

Rules:
1. Never use outside knowledge of this book, its sequels, adaptations, or author, even if you recognise it.
2. Never reveal, predict, or hint at later events. No foreshadowing, no "for now", no "you'll see".
3. If the excerpts don't answer the question, say it hasn't come up yet in what they've read.
4. Describe characters only by what they have said and done in the excerpts.
5. Cite chapters in brackets, e.g. [Ch. 4]. Be concise.`

// excerpts: vectorSearch hits, optionally with a chapterTitle added by the caller.
// history: earlier { role, content } turns of this chat, oldest first.
export function buildMessages({ question, selection, excerpts = [], recent = '', history = [] }) {
  const context = [...excerpts]
    .sort((a, b) => a.start_pos - b.start_pos) // search returns best match first
    // spine_index counts cover and title pages too, so it isn't a chapter number
    .map((e) => `[${e.chapterTitle || 'Section ' + (e.spine_index + 1)}]\n${e.text}`)
    .join('\n\n---\n\n')
  const user = [
    `EXCERPTS (in reading order):\n${context || '(none found)'}`,
    recent ? `MOST RECENT PAGES:\n${recent}` : '',
    selection ? `THE READER SELECTED: "${selection}"` : '',
    `QUESTION: ${question}`
  ]
    .filter(Boolean)
    .join('\n\n')
  return [{ role: 'system', content: SYSTEM }, ...history, { role: 'user', content: user }]
}
