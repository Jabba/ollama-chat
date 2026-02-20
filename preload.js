const { contextBridge, ipcRenderer } = require('electron');
const { marked } = require('marked');

contextBridge.exposeInMainWorld('electronAPI', {
  platform: process.platform,
  parseMarkdown: (text) => {
    try {
      return marked.parse(text, { breaks: true, gfm: true });
    } catch {
      return text;
    }
  },
  chats: {
    loadAll: ()       => ipcRenderer.invoke('chats:load-all'),
    save:    (chat)   => ipcRenderer.invoke('chats:save', chat),
    delete:  (id)     => ipcRenderer.invoke('chats:delete', id),
  },
});
