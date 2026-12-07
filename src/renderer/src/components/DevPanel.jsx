import { useState } from 'react'
import { useStore } from '../store'

// Debug tool: shows what retrieval finds for a query at a given reading position.
// eslint-disable-next-line react/prop-types
export default function DevPanel({ bookId }) {
  const maxPos = useStore((s) => s.maxPos)
  const [query, setQuery] = useState('')
  const [boundary, setBoundary] = useState(maxPos)
  const [result, setResult] = useState(null)
  const [error, setError] = useState(null)

  const run = async () => {
    const limit = Number(boundary)
    try {
      const found = await window.api.devSearch({ bookId, query, boundary: limit })
      // keep the limit that was searched: the input may be edited afterwards
      setResult({ ...found, limit })
      setError(null)
    } catch (err) {
      setResult(null)
      setError(String(err?.message ?? err))
    }
  }

  return (
    <div
      // react-reader turns pages on arrow keys, even while typing in here
      onKeyUp={(e) => e.stopPropagation()}
      style={{
        position: 'absolute',
        top: 40,
        right: 8,
        width: 420,
        maxHeight: '80vh',
        overflow: 'auto',
        background: '#fff',
        border: '1px solid #999',
        padding: 8,
        zIndex: 30,
        fontSize: 12
      }}
    >
      <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="query" />
      <input value={boundary} onChange={(e) => setBoundary(e.target.value)} style={{ width: 90 }} />
      <button onClick={run}>Search</button>
      {error && <p style={{ color: 'crimson' }}>{error}</p>}
      {result?.hits.length === 0 && <p>No results before this position.</p>}
      {result?.hits.map((h) => (
        <p key={h.id}>
          <b>{h.score.toFixed(3)}</b> sec {h.spine_index} · end {h.end_pos}{' '}
          {h.end_pos <= result.limit ? '✓' : '❌ LEAK'}
          <br />
          {h.text.slice(0, 160)}…
        </p>
      ))}
      {result && (
        <p>
          <b>Recent:</b> …{result.recent}
        </p>
      )}
    </div>
  )
}
