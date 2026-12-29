const { contextBridge, ipcRenderer } = require('electron')
contextBridge.exposeInMainWorld('picker', {
  invoke: async (op, body) => {
    const reply = await ipcRenderer.invoke('picker', op, body)
    if (!reply.ok) throw new Error(reply.error)
    return reply.value
  },
  onChange: (fn) => {
    const listen = (_event, view) => fn(view)
    ipcRenderer.on('picker:change', listen)
    return () => ipcRenderer.removeListener('picker:change', listen)
  },
})
