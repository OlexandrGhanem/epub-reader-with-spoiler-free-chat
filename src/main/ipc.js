import { ipcMain, BrowserWindow } from 'electron'
import { getDb } from './db'
import { checkStatus, embedQuery } from './llm'
import { importBook, listBooks, readBook, updateMeta, setTotalChars } from './library'
import { saveProgress, getProgress } from './progress'
import { submitBook } from './ingest'
import { indexStatus, setActiveBook, startIndexer } from './indexer'
import { vectorSearch, recentContext } from './retrieve'
import { ask, cancel } from './chat'

export function registerIpc() {
  ipcMain.handle('system:status', () => checkStatus())
  ipcMain.handle('library:import', (e) => importBook(BrowserWindow.fromWebContents(e.sender)))
  ipcMain.handle('library:list', () => listBooks())
  ipcMain.handle('book:read', (_e, id) => readBook(id))
  ipcMain.handle('book:meta', (_e, { id, title, author } = {}) => updateMeta(id, title, author))
  ipcMain.handle('book:totalChars', (_e, { id, total }) => setTotalChars(id, total))
  ipcMain.handle('progress:save', (_e, args) => saveProgress(args))
  ipcMain.handle('progress:get', (_e, id) => getProgress(id))
  // the Reader calls this each time a book is opened
  ipcMain.handle('index:submit', (_e, args) => {
    const result = submitBook(args)
    setActiveBook(args.bookId) // embed the open book first
    startIndexer()
    return result
  })
  ipcMain.handle('index:status', (_e, id) => indexStatus(id))
  ipcMain.handle('dev:search', async (_e, { bookId, query, boundary }) => {
    const db = getDb()
    const qVec = await embedQuery(query)
    const hits = vectorSearch(db, bookId, qVec, boundary)
    return { hits, recent: recentContext(db, bookId, boundary).slice(-300) }
  })
  ipcMain.handle('chat:ask', (e, args) => ask(e.sender, args))
  ipcMain.handle('chat:cancel', (_e, requestId) => cancel(requestId))
  // every new channel you build later goes in this function
}
