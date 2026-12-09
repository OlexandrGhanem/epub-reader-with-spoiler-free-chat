import { contextBridge, ipcRenderer } from 'electron'

// helper: listen to an event from main; returns a function that stops listening
const on = (channel) => (callback) => {
  const handler = (_event, data) => callback(data)
  ipcRenderer.on(channel, handler)
  return () => ipcRenderer.removeListener(channel, handler)
}

contextBridge.exposeInMainWorld('api', {
  status: () => ipcRenderer.invoke('system:status'),
  importBook: () => ipcRenderer.invoke('library:import'),
  listBooks: () => ipcRenderer.invoke('library:list'),
  readBook: (id) => ipcRenderer.invoke('book:read', id),
  // args: { id, title?, author? }
  saveMeta: (args) => ipcRenderer.invoke('book:meta', args),
  // args: { id, total }
  saveTotalChars: (args) => ipcRenderer.invoke('book:totalChars', args),
  saveProgress: (args) => ipcRenderer.invoke('progress:save', args),
  getProgress: (id) => ipcRenderer.invoke('progress:get', id),
  submitIndex: (args) => ipcRenderer.invoke('index:submit', args),
  indexStatus: (id) => ipcRenderer.invoke('index:status', id),
  onIndexProgress: on('index:progress'),
  devSearch: (args) => ipcRenderer.invoke('dev:search', args),
  ask: (args) => ipcRenderer.invoke('chat:ask', args),
  cancelAsk: (requestId) => ipcRenderer.invoke('chat:cancel', requestId),
  onToken: on('chat:token'),
  onDone: on('chat:done'),
  onChatError: on('chat:error')
  // you will add one line here for every new channel
})
