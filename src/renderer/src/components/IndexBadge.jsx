import { useEffect } from 'react'
import { useStore } from '../store'

// How much of the open book has been embedded for search.
// eslint-disable-next-line react/prop-types
export default function IndexBadge({ bookId }) {
  const index = useStore((s) => s.index)

  useEffect(() => {
    let active = true
    // The indexer may be working on another book, so ignore its events.
    const update = (p) => {
      if (active && p.bookId === bookId) useStore.getState().set({ index: p })
    }
    const stopListening = window.api.onIndexProgress(update)
    // A fully indexed book sends no events, so ask for the current state too.
    window.api
      .indexStatus(bookId)
      .then(update, (err) => console.warn('Could not get index status:', err))
    return () => {
      active = false
      stopListening()
      useStore.getState().set({ index: null }) // don't show it for the next book
    }
  }, [bookId])

  if (!index) return null
  // floor, so it only says 100% when every chunk is done
  const pct = index.total ? Math.floor((100 * index.done) / index.total) : 0
  return (
    <span style={{ fontSize: 12 }}>
      {index.ready ? 'Ready up to your position ✓' : 'Indexing…'} ({pct}% of book)
    </span>
  )
}
