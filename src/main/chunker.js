// src/main/chunker.js
const TARGET = 1200 // characters per chunk (about 250 words)
const OVERLAP = 200 // characters repeated between neighbours, so no idea is cut in half

export function chunkChapter(ch) {
  const text = ch.text
  const chunks = []
  let start = 0
  while (start < text.length) {
    let end = Math.min(start + TARGET, text.length)
    if (end < text.length) {
      // prefer to cut at a line break, then at a sentence end, in the second half of the window
      const half = start + TARGET / 2
      const lineBreak = text.lastIndexOf('\n', end)
      const sentence = text.lastIndexOf('. ', end)
      if (lineBreak > half) end = lineBreak
      else if (sentence > half) end = sentence + 1
    }
    const raw = text.slice(start, end)
    if (raw.trim().length > 20) {
      chunks.push({
        spineIndex: ch.spineIndex,
        startPos: ch.startPos + start, // GLOBAL positions
        endPos: ch.startPos + end,
        text: raw // raw text: do not clean it here
      })
    }
    if (end >= text.length) break
    start = Math.max(end - OVERLAP, start + 1)
  }
  return chunks
}
