import { ipcMain, BrowserWindow } from 'electron'
import { checkStatus } from './llm'
import { importBook, listBooks, readBook, updateMeta, setTotalChars } from './library'
import { saveProgress, getProgress } from './progress'
import { submitBook } from './ingest'
import { indexStatus, setActiveBook, startIndexer } from './indexer'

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
  // every new channel you build later goes in this function
}
