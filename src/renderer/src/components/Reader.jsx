// src/renderer/src/components/Reader.jsx
import { useEffect, useRef, useState } from 'react'
import { ReactReader, ReactReaderStyle } from 'react-reader'
import { extractChapters } from '../lib/extract'
import { resolveTocHref } from '../lib/toc'
import { useStore } from '../store'
import { globalOffsetFromLocation } from '../lib/position'
import IndexBadge from './IndexBadge'
import DevPanel from './DevPanel'

// Shows the debug tools (PosBadge and the Dev button). Set to false for release.
const DEBUG = true

const isCfi = (value) => typeof value === 'string' && value.startsWith('epubcfi(')

// Reading preferences apply to every book, so they live in localStorage
// rather than per-book progress.
const MIN_FONT = 50
const MAX_FONT = 250
const clampFont = (n) => Math.min(MAX_FONT, Math.max(MIN_FONT, n))

function loadPrefs() {
  try {
    const p = JSON.parse(localStorage.getItem('readerPrefs')) ?? {}
    return {
      fontSize: Number.isFinite(p.fontSize) ? clampFont(p.fontSize) : 100,
      theme: p.theme === 'dark' ? 'dark' : 'light'
    }
  } catch {
    return { fontSize: 100, theme: 'light' }
  }
}

// react-reader's own frame (page background, arrows, TOC) for dark mode;
// the book's iframe is styled separately through rendition.themes.
const darkReaderStyles = {
  ...ReactReaderStyle,
  readerArea: { ...ReactReaderStyle.readerArea, backgroundColor: '#1e1e1e' },
  arrow: { ...ReactReaderStyle.arrow, color: '#aaa' },
  arrowHover: { ...ReactReaderStyle.arrowHover, color: '#fff' },
  tocArea: { ...ReactReaderStyle.tocArea, background: '#2a2a2a', color: '#ddd' },
  tocButtonBar: { ...ReactReaderStyle.tocButtonBar, background: '#ddd' }
}
// Debounced progress saving. Each Reader gets its own saver, so switching books
// can't cancel another book's pending save or write its maxPos into the store.
function createProgressSaver() {
  let timer = null
  let pending = null // latest unsaved { bookId, cfi, pos }
  let active = true // false once the Reader unmounts

  function flush() {
    clearTimeout(timer)
    const args = pending
    pending = null
    if (!args) return
    window.api.saveProgress(args).then(
      ({ maxPos }) => {
        if (!active) return // book closed; its maxPos doesn't belong in the store
        // A page turn during the round trip may already have raised maxPos.
        const { maxPos: current, set } = useStore.getState()
        set({ maxPos: Math.max(maxPos, current) })
      },
      (err) => console.warn('Could not save reading progress:', err)
    )
  }

  return {
    schedule(args) {
      pending = args
      clearTimeout(timer)
      timer = setTimeout(flush, 1000) // only save after 1 s without page turns
    },
    start() {
      active = true
    },
    // save whatever is pending right away, then ignore late replies
    stop() {
      active = false
      flush()
    }
  }
}

// epub.js creates its view manager a few frames before attaching it to the page.
// Closing the book in between makes rendition.destroy() throw, which takes down
// the whole React app. Drop the queued work and the unattached manager first.
function makeDestroySafe(rendition) {
  const destroy = rendition.destroy
  rendition.destroy = () => {
    rendition.q.stop()
    // the manager only gets a stage once it is attached
    if (!rendition.manager?.stage) rendition.manager = undefined
    destroy.call(rendition)
  }
}

// Render as <Reader key={bookId} … /> so switching books starts from fresh state.
// eslint-disable-next-line react/prop-types
export default function Reader({ bookId, onBack }) {
  const [data, setData] = useState(null) // the EPUB bytes
  const [error, setError] = useState(null)
  const renditionRef = useRef(null)
  const currentCfiRef = useRef(null) // where the reader is now (for saving progress later)
  const [saver] = useState(createProgressSaver)

  useEffect(() => {
    saver.start() // StrictMode remounts after a stop(), so re-arm here
    return () => saver.stop()
  }, [saver])

  const [location, setLocation] = useState(0) // initial position only, never updated later

  const [prefs] = useState(loadPrefs)
  const [fontSize, setFontSize] = useState(prefs.fontSize)
  const [theme, setTheme] = useState(prefs.theme)
  const [dev, setDev] = useState(false) // whether the DevPanel is open

  useEffect(() => {
    renditionRef.current?.themes.fontSize(fontSize + '%')
  }, [fontSize])

  useEffect(() => {
    renditionRef.current?.themes.select(theme)
  }, [theme])

  useEffect(() => {
    localStorage.setItem('readerPrefs', JSON.stringify({ fontSize, theme }))
  }, [fontSize, theme])

  useEffect(() => {
    let active = true // ignore a late reply if bookId changed or we unmounted
    Promise.all([window.api.readBook(bookId), window.api.getProgress(bookId)]).then(
      ([u8, saved]) => {
        if (!active) return
        // reset here, not in the extraction effect, so the saved maxPos survives
        useStore.getState().set({
          chapters: [],
          pos: saved?.pos ?? 0,
          maxPos: saved?.maxPos ?? 0,
          selection: null
        })
        if (saved?.cfi) setLocation(saved.cfi)
        // epub.js wants a plain ArrayBuffer, not a Uint8Array
        setData(u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength))
      },
      (err) => active && setError(String(err?.message ?? err))
    )
    return () => {
      active = false
    }
  }, [bookId])

  useEffect(() => {
    if (!data) return
    let active = true // drop the result if the book changed or we unmounted
    extractChapters(data).then(
      (chapters) => {
        if (!active) return
        useStore.getState().set({ chapters })
        // Chunk the text into the database for search. This also stores the
        // book's total length, which the Library's "% read" divides max_pos by.
        window.api.submitIndex({ bookId, chapters }).then(
          ({ chunkCount }) => DEBUG && console.log('Chunks in database:', chunkCount),
          (err) => console.warn('Could not index book:', err)
        )
      },
      (err) => active && console.warn('Could not extract book text:', err)
    )
    return () => {
      active = false
    }
  }, [data, bookId])

  // react-reader calls this for two different things:
  //  - a CFI, reporting where the reader moved to (page turns, swipes)
  //  - a raw TOC href, when the user clicks a table-of-contents entry
  // Page turns are only recorded. Feeding them back as the `location` prop would
  // race the reader: a stale CFI arriving after a newer page turn jumps it back.
  // TOC jumps are resolved and sent to the rendition directly.
  function handleLocationChanged(value) {
    if (isCfi(value)) {
      currentCfiRef.current = value
      return
    }
    const rendition = renditionRef.current
    const target = resolveTocHref(rendition?.book, value)
    if (!target) {
      console.warn('TOC entry is not in the book spine, ignoring:', value)
      return
    }
    rendition.display(target).catch((err) => console.warn('Could not open TOC entry:', err))
  }

  const backButton = (
    <div
      style={{
        padding: 8,
        display: 'flex',
        gap: 8,
        alignItems: 'center',
        background: theme === 'dark' ? '#2a2a2a' : undefined,
        color: theme === 'dark' ? '#ddd' : undefined
      }}
    >
      <button onClick={onBack}>← Library</button>
      {!error && <IndexBadge bookId={bookId} />}
      <span style={{ flex: 1 }} />
      {DEBUG && <button onClick={() => setDev((d) => !d)}>Dev</button>}
      <button
        onClick={() => setFontSize((s) => clampFont(s - 10))}
        disabled={fontSize <= MIN_FONT}
        title="Smaller text"
      >
        A−
      </button>
      <span style={{ fontSize: 12, minWidth: 40, textAlign: 'center' }}>{fontSize}%</span>
      <button
        onClick={() => setFontSize((s) => clampFont(s + 10))}
        disabled={fontSize >= MAX_FONT}
        title="Larger text"
      >
        A+
      </button>
      <button onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}>
        {theme === 'dark' ? 'Light mode' : 'Dark mode'}
      </button>
    </div>
  )

  if (error)
    return (
      <div>
        {backButton}
        <div style={{ padding: 24 }}>
          <h2>Could not open this book</h2>
          <pre>{error}</pre>
        </div>
      </div>
    )

  if (!data) return <p style={{ padding: 24 }}>Loading book…</p>

  return (
    <div style={{ height: '100vh', display: 'flex', flexDirection: 'column' }}>
      {backButton}
      <div style={{ flex: 1, minHeight: 0, position: 'relative' }}>
        <ReactReader
          url={data}
          // Starting point only, never changed afterwards: the saved CFI, or spine
          // index 0 (the book's real first page) for a new book. Without a
          // location react-reader opens the first TOC href, which has the same
          // unresolved-path problem.
          location={location}
          locationChanged={handleLocationChanged}
          readerStyles={theme === 'dark' ? darkReaderStyles : ReactReaderStyle}
          errorView={<p style={{ padding: 24 }}>This EPUB could not be opened.</p>}
          getRendition={(rendition) => {
            renditionRef.current = rendition
            makeDestroySafe(rendition)
            // Import already stores the OPF title/author; this corrects any
            // book whose metadata the simple import-time parser misread.
            rendition.book.loaded.metadata
              .then((m) => window.api.saveMeta({ id: bookId, title: m.title, author: m.creator }))
              .catch((err) => console.warn('Could not save book metadata:', err))
            rendition.on('relocated', (loc) => {
              const { chapters, maxPos, set } = useStore.getState()
              if (!chapters.length) return
              const pos = globalOffsetFromLocation(rendition, loc, chapters)
              set({ pos, maxPos: Math.max(pos, maxPos) })
              saver.schedule({ bookId, cfi: loc.start.cfi, pos })
            })
            rendition.on('selected', (cfiRange) => {
              const text = rendition.getRange(cfiRange)?.toString().trim()
              if (text) useStore.getState().set({ selection: text.slice(0, 500) })
            })
            // Scope each theme to the class themes.select() puts on <body>.
            // epub.js keeps every theme's <style> in the page once it has been
            // used, so plain `body` rules from both would compete and the
            // stylesheet that was inserted last would win forever.
            // !important beats books that set their own body colours.
            rendition.themes.register('dark', {
              'body.dark': { background: '#1e1e1e !important', color: '#ddd !important' }
            })
            rendition.themes.register('light', {
              'body.light': { background: '#fff !important', color: '#111 !important' }
            })
            // apply the current prefs; the effects above handle later changes
            rendition.themes.select(theme)
            rendition.themes.fontSize(fontSize + '%')
          }}
        />
        {DEBUG && <PosBadge />}
        {dev && <DevPanel bookId={bookId} />}
        <AskButton />
      </div>
    </div>
  )
}

// floating button that appears when the reader has highlighted some text
function AskButton() {
  const selection = useStore((s) => s.selection)
  if (!selection) return null
  return (
    <button
      style={{ position: 'absolute', left: 16, bottom: 16, zIndex: 10 }}
      onClick={() => useStore.getState().set({ chatOpen: true })}
    >
      Ask about “{selection.length > 30 ? selection.slice(0, 30) + '…' : selection}”
    </button>
  )
}

// Debug overlay: shows the global position and the text just before it,
// so you can check the offset matches the top of the current page.
function PosBadge() {
  const pos = useStore((s) => s.pos)
  const chapters = useStore((s) => s.chapters)
  const ch = chapters.find((c) => pos >= c.startPos && pos <= c.startPos + c.length)
  const snippet = ch ? ch.text.slice(Math.max(0, pos - ch.startPos - 40), pos - ch.startPos) : ''
  return (
    <div
      style={{
        position: 'absolute',
        right: 8,
        bottom: 8,
        fontSize: 12,
        background: '#ffd',
        color: '#111', // stay readable in dark mode
        padding: 4,
        maxWidth: 320,
        zIndex: 20,
        pointerEvents: 'none' // don't block clicks on the page underneath
      }}
    >
      pos {pos} · section {ch?.spineIndex}
      <br />…{snippet.replace(/\s+/g, ' ')}
    </div>
  )
}
