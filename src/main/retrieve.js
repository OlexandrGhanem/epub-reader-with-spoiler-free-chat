const toVec = (b) => new Float32Array(b.buffer, b.byteOffset, b.byteLength / 4)

export function vectorSearch(db, bookId, qVec, boundary, k = 8) {
  const rows = db
    .prepare(
      `
    SELECT id, spine_index, start_pos, end_pos, text, embedding
    FROM chunks
    WHERE book_id = ? AND end_pos <= ? AND embedding IS NOT NULL`
    )
    .all(bookId, boundary)

  const scored = rows.map((r) => {
    const v = toVec(r.embedding)
    let dot = 0
    for (let i = 0; i < v.length; i++) dot += v[i] * qVec[i]
    return {
      id: r.id,
      spine_index: r.spine_index,
      start_pos: r.start_pos,
      end_pos: r.end_pos,
      text: r.text,
      score: dot
    }
  })
  scored.sort((a, b) => b.score - a.score)
  const top = scored.slice(0, k)

  // Safety net: if this ever fires, there is a bug. Never send future text.
  for (const c of top) {
    if (c.end_pos > boundary) throw new Error('Spoiler leak in chunk ' + c.id)
  }
  return top
}
