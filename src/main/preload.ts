import { contextBridge, ipcRenderer } from "electron";

contextBridge.exposeInMainWorld("hblPlayer", {
  sendCommand: (channel: string, ...args: unknown[]): Promise<void> =>
    ipcRenderer.invoke(channel, ...args),

  onState: (cb: (state: unknown) => void) => {
    ipcRenderer.on("player:state", (_event, state) => cb(state));
  },

  onPlaylist: (cb: (tracks: unknown[]) => void) => {
    ipcRenderer.on("player:playlist", (_event, tracks) => cb(tracks));
  },

  onSearchResults: (cb: (tracks: unknown[]) => void) => {
    ipcRenderer.on("player:searchResults", (_event, tracks) => cb(tracks));
  },

  onConnected: (cb: () => void) => {
    ipcRenderer.on("player:connected", () => cb());
  },
});
