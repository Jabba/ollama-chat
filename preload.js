const { contextBridge } = require('electron');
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
});
