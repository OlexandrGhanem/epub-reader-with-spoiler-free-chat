import { useEffect } from 'react'
import { useStore } from '../store'
 
export default function IndexBadge() {
  const index = useStore((s) => s.index)
  useEffect(() => window.api.onIndexProgress((p) => useStore.getState().set({ index: p })), [])
  if (!index) return null
  const pct = index.total ? Math.round((100 * index.done) / index.total) : 0
  return (
    <span style={{ fontSize: 12, marginLeft: 12 }}>
      {index.ready ? 'Ready up to your position ✓' : 'Indexing…'} ({pct}% of book)
    </span>
  )
}

