import { app, BrowserWindow, ipcMain } from "electron";
import path from "path";
import { START_URL } from "./app-config.js";

// --- Hidden Window ---

let hiddenWindow: BrowserWindow | null = null;
let hiddenReady = false;
let pendingDownloadFilename: string | null = null;

export function createHiddenWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1024,
    height: 768,
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      offscreen: false,
    },
  });

  win.webContents.on("did-finish-load", () => {
    win.webContents.executeJavaScript(INJECTION_SCRIPT).then(() => {
      hiddenReady = true;
      startPlaylistPolling();
      if (mainWindowCb && !mainWindowCb.isDestroyed()) {
        mainWindowCb.webContents.send("player:connected");
      }
    }).catch(() => undefined);
  });

  win.webContents.on("did-fail-load", () => {
    hiddenReady = false;
    // Retry after delay
    setTimeout(() => {
      if (win && !win.isDestroyed()) {
        win.loadURL(START_URL).catch(() => undefined);
      }
    }, 3000);
  });

  win.on("closed", () => {
    hiddenWindow = null;
    hiddenReady = false;
  });

  // Intercept downloads to set custom filename
  win.webContents.session.on("will-download", (_event, item) => {
    if (pendingDownloadFilename) {
      const downloadsPath = app.getPath("downloads");
      item.setSavePath(path.join(downloadsPath, pendingDownloadFilename));
      pendingDownloadFilename = null;
    }
  });

  // Forward console messages for debugging
  win.webContents.on("console-message", (_event, level, message) => {
    const prefix = "[engine]";
    switch (level) {
      case 1: console.warn(prefix, message); break;  // warning
      case 2: console.error(prefix, message); break; // error
      default: console.log(prefix, message); break;  // log, verbose, debug
    }
  });

  win.loadURL(START_URL).catch(() => {
    setTimeout(() => {
      if (win && !win.isDestroyed()) {
        win.loadURL(START_URL).catch(() => undefined);
      }
    }, 3000);
  });

  hiddenWindow = win;
  return win;
}

// --- Injection Script ---

const INJECTION_SCRIPT = `
(function () {
  if (window.__hbl_bridge_injected) return;
  window.__hbl_bridge_injected = true;
  console.log('[hbl] bridge injected');

  // --- MKOnlineMusicPlayer selectors ---

  function findAudio() {
    var a = document.querySelector('audio, video');
    if (!a) {
      // Create audio if it doesn't exist yet
      a = document.querySelector('audio');
    }
    return a;
  }

  // --- State extraction ---

  function getState() {
    var audio = findAudio();
    var title = '';
    var artist = '';
    var coverUrl = '';

    // Parse document.title: when playing, it's "Artist - Title"
    // When not playing, it's "GD音乐台 - GD Studio's Online Music Platform"
    var dt = document.title || '';
    if (dt && dt.indexOf('GD音乐台') === -1 && dt.indexOf(' - ') > 0) {
      var parts = dt.split(' - ');
      artist = parts[0].trim();
      title = parts.slice(1).join(' - ').trim();
    }

    // Fallback: use musicList + rem.playid
    if (!title && typeof rem !== 'undefined' && typeof musicList !== 'undefined') {
      var list = musicList[1];
      if (list && list.item && rem.playid !== undefined) {
        var track = list.item[rem.playid];
        if (track) {
          title = track.name || track.title || '';
          artist = track.artist || track.artistname || '';
        }
      }
    }

    // Cover
    var coverEl = document.querySelector('#music-cover');
    if (coverEl && coverEl.src && coverEl.src.indexOf('player_cover.png') === -1) {
      coverUrl = coverEl.src;
    }

    return {
      playing: audio ? !audio.paused : false,
      title: title || '未知歌曲',
      artist: artist || '未知艺术家',
      coverUrl: coverUrl,
      currentTime: audio ? audio.currentTime : 0,
      duration: audio ? (isFinite(audio.duration) ? audio.duration : 0) : 0,
      volume: audio ? Math.round(audio.volume * 100) : 80,
    };
  }

  // --- Controls ---

  function doPlay() {
    var audio = findAudio();
    if (audio) { audio.play().catch(function(){}); return; }
    var btn = document.querySelector('.player-btn.btn-play');
    if (btn) btn.click();
  }

  function doPause() {
    var audio = findAudio();
    if (audio) { audio.pause(); return; }
    var btn = document.querySelector('.player-btn.btn-play');
    if (btn) btn.click();
  }

  function doTogglePlay() {
    var audio = findAudio();
    if (audio) {
      audio.paused ? audio.play().catch(function(){}) : audio.pause();
      return;
    }
    var btn = document.querySelector('.player-btn.btn-play');
    if (btn) btn.click();
  }

  function doNext() {
    var btn = document.querySelector('.player-btn.btn-next');
    if (btn) btn.click();
  }

  function doPrev() {
    var btn = document.querySelector('.player-btn.btn-prev');
    if (btn) btn.click();
  }

  function doVolume(v) {
    var audio = findAudio();
    if (audio) { audio.volume = v / 100; }
  }

  function doSeek(seconds) {
    var audio = findAudio();
    if (audio) { audio.currentTime = seconds; }
  }

  // --- Search ---

  function doSearch(q) {
    console.log('[hbl] search:', q);

    // Set required state before opening dialog
    if (typeof rem !== 'undefined') {
      rem.source = rem.source || 'netease';
      rem.type = rem.type || 'track';
    }

    // Click search tab
    var searchTab = document.querySelector('.btn[data-action="search"]');
    if (searchTab) searchTab.click();

    // Open search dialog, fill, and submit
    setTimeout(function() {
      if (typeof searchBox === 'function') {
        searchBox();
      }

      setTimeout(function() {
        var input = document.querySelector('#search-wd');
        if (input) {
          var setter = Object.getOwnPropertyDescriptor(
            window.HTMLInputElement.prototype, 'value'
          ).set;
          setter.call(input, q);
          input.dispatchEvent(new Event('input', { bubbles: true }));
          console.log('[hbl] filled search-wd:', q);
        }

        // Bypass copyright dialog if it exists
        if (typeof copyrightBox === 'function') {
          var orig = copyrightBox;
          copyrightBox = function() {
            copyrightBox = orig;
            if (typeof searchSubmitCallback === 'function') {
              searchSubmitCallback();
            }
          };
        }

        setTimeout(function() {
          if (typeof searchSubmit === 'function') {
            searchSubmit();
            console.log('[hbl] searchSubmit called');
          }
        }, 200);
      }, 600);
    }, 300);
  }

  function doPlayTrack(index) {
    var item = document.querySelector('#main-list .list-item[data-no="' + index + '"]');
    if (!item) return;
    var nameEl = item.querySelector('.music-name, .music-name-cult');
    if (!nameEl) return;
    nameEl.click();
    nameEl.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, detail: 2 }));
  }

  // --- Playlist management (uses musicList[1] = sheet) ---

  function getPlaylist() {
    var items = [];
    if (typeof musicList !== 'undefined' && musicList[1] && musicList[1].item) {
      var list = musicList[1].item;
      for (var i = 0; i < list.length; i++) {
        var t = list[i];
        items.push({
          id: String(t.id || i),
          no: String(i + 1),
          title: t.name || t.title || '',
          artist: t.artist || t.artistname || '',
          duration: '',
          coverUrl: '',
        });
      }
    }
    console.log('[hbl] playlist:', items.length);
    return items;
  }

  function doAddToPlaylist(dataNo) {
    var no = parseInt(dataNo, 10);
    if (isNaN(no)) return;
    if (typeof musicList === 'undefined' || !musicList[0] || !musicList[0].item) return;
    var track = musicList[0].item[no - 1];
    if (!track) return;
    if (!musicList[1]) musicList[1] = {};
    if (!musicList[1].item) musicList[1].item = [];
    // Check duplicate
    for (var i = 0; i < musicList[1].item.length; i++) {
      if (musicList[1].item[i].id === track.id) {
        console.log('[hbl] already in playlist');
        return;
      }
    }
    musicList[1].item.push(track);
    console.log('[hbl] added to playlist:', track.name || track.title);
    // Try to refresh sheet DOM
    if (typeof loadSheet === 'function') loadSheet();
    else if (typeof sheetList === 'function') sheetList();
  }

  function doRemoveFromPlaylist(index) {
    var no = parseInt(index, 10);
    if (isNaN(no)) return;
    if (typeof musicList === 'undefined' || !musicList[1] || !musicList[1].item) return;
    if (no < 1 || no > musicList[1].item.length) return;
    var removed = musicList[1].item.splice(no - 1, 1)[0];
    console.log('[hbl] removed from playlist:', removed ? (removed.name || removed.title) : no);
    if (typeof loadSheet === 'function') loadSheet();
    else if (typeof sheetList === 'function') sheetList();
  }

  function doPlaySheetTrack(index) {
    var item = document.querySelector('#sheet .list-item[data-no="' + index + '"]');
    if (!item) return;
    var nameEl = item.querySelector('.music-name, .music-name-cult');
    if (!nameEl) return;
    nameEl.click();
    nameEl.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, detail: 2 }));
  }

  // --- Data extraction ---

  function extractTracks(containerSelector) {
    var items = [];
    var container = document.querySelector(containerSelector);
    if (!container) return items;

    var els = container.querySelectorAll('.list-item');
    els.forEach(function(el) {
      var numEl = el.querySelector('.list-num');
      if (!numEl) return;
      var num = parseInt(numEl.textContent, 10);
      if (isNaN(num)) return;

      var nameEl = el.querySelector('.music-name-cult') || el.querySelector('.music-name');
      var artistEl = el.querySelector('.auth-name-click') || el.querySelector('.auth-name') || el.querySelector('.singer');
      var albumEl = el.querySelector('.music-album-click') || el.querySelector('.music-album');
      var no = el.getAttribute('data-no') || '';

      if (nameEl) {
        var artistText = artistEl ? (artistEl.textContent || '').trim() : '';
        // Resolve the real platform track ID from musicList
        var platformId = no;
        var dataNoNum = parseInt(no, 10);
        if (!isNaN(dataNoNum) && typeof musicList !== 'undefined') {
          for (var mi = 0; mi < musicList.length; mi++) {
            if (musicList[mi] && musicList[mi].item && musicList[mi].item.length >= dataNoNum) {
              var t = musicList[mi].item[dataNoNum - 1];
              if (t && t.id) { platformId = String(t.id); break; }
            }
          }
        }
        items.push({
          id: platformId,
          no: no,
          title: (nameEl.textContent || '').trim(),
          artist: artistText,
          duration: albumEl ? (albumEl.textContent || '').trim() : '',
          coverUrl: '',
        });
      }
    });
    return items;
  }

  function getSearchResults() {
    var items = extractTracks('#main-list');
    console.log('[hbl] search results:', items.length);
    return items;
  }

  function isInPlaylist(dataNo) {
    var no = parseInt(dataNo, 10);
    if (isNaN(no)) return false;
    if (typeof musicList === 'undefined' || !musicList[0] || !musicList[0].item) return false;
    var track = musicList[0].item[no - 1];
    if (!track) return false;
    if (!musicList[1] || !musicList[1].item) return false;
    for (var i = 0; i < musicList[1].item.length; i++) {
      if (musicList[1].item[i].id === track.id) return true;
    }
    return false;
  }

  function getPlayingDebug() {
    // Dump all possible sources of track info
    console.log('[hbl] --- playing debug ---');

    // 1. Check document.title
    console.log('[hbl] document.title:', document.title);

    // 2. Check audio element
    var audio = findAudio();
    if (audio) {
      console.log('[hbl] audio src:', audio.src.substring(0, 100));
      console.log('[hbl] audio dataset:', JSON.stringify(audio.dataset));
    }

    // 3. Check rem global
    if (typeof rem !== 'undefined') {
      try { console.log('[hbl] rem keys:', Object.keys(rem)); } catch(e) {}
      try { console.log('[hbl] rem.nowplay:', JSON.stringify(rem.nowplay)); } catch(e) {}
      try { console.log('[hbl] rem.music:', JSON.stringify(rem.music)); } catch(e) {}
    }

    // 4. Check musicList global
    if (typeof musicList !== 'undefined') {
      try {
        for (var k = 0; k < musicList.length; k++) {
          if (musicList[k] && musicList[k].item) {
            console.log('[hbl] musicList[' + k + '].item.length:', musicList[k].item.length);
          }
        }
      } catch(e) {}
    }

    // 5. Check for any element with title/artist info
    var allText = document.body.innerText.substring(0, 500);
    console.log('[hbl] body text start:', allText.substring(0, 200));
  }

  // --- MediaSession ---

  function setupMediaSession() {
    if (!navigator.mediaSession) return;
    navigator.mediaSession.setActionHandler('play', doPlay);
    navigator.mediaSession.setActionHandler('pause', doPause);
    navigator.mediaSession.setActionHandler('stop', doPause);
    navigator.mediaSession.setActionHandler('nexttrack', doNext);
    navigator.mediaSession.setActionHandler('previoustrack', doPrev);
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: document.title || '哈菠萝播放器',
        artist: '',
        album: '',
      });
    } catch(e) {}
  }
  setupMediaSession();

  new MutationObserver(function() {
    var audio = findAudio();
    if (audio && !audio.dataset.hblWired) {
      audio.dataset.hblWired = '1';
      setupMediaSession();
    }
  }).observe(document.body || document.documentElement, { childList: true, subtree: true });

  // --- Expose API ---

  window.__hbl_ctrl = {
    play: doPlay,
    pause: doPause,
    togglePlay: doTogglePlay,
    next: doNext,
    prev: doPrev,
    volume: doVolume,
    seek: doSeek,
    search: doSearch,
    playTrack: doPlayTrack,
    playSheetTrack: doPlaySheetTrack,
    getState: getState,
    getPlaylist: getPlaylist,
    getSearchResults: getSearchResults,
    addToPlaylist: doAddToPlaylist,
    removeFromPlaylist: doRemoveFromPlaylist,
    isInPlaylist: isInPlaylist,
  };
  console.log('[hbl] ctrl ready');
})();
`;

// --- State Polling ---

let statePollTimer: ReturnType<typeof setInterval> | null = null;
let lastState = "";
let mainWindowCb: BrowserWindow | null = null;

export function startStatePolling(mainWindow: BrowserWindow) {
  mainWindowCb = mainWindow;
  if (statePollTimer) clearInterval(statePollTimer);

  statePollTimer = setInterval(async () => {
    if (!hiddenWindow || hiddenWindow.isDestroyed() || !hiddenReady) return;
    if (mainWindow.isDestroyed()) return;

    try {
      const state = await hiddenWindow.webContents.executeJavaScript(
        "window.__hbl_ctrl && window.__hbl_ctrl.getState()"
      );
      if (!state) return;

      const json = JSON.stringify(state);
      if (json !== lastState) {
        lastState = json;
        mainWindow.webContents.send("player:state", state);
      }
    } catch {
      // page may not be ready
    }
  }, 500);
}

// --- Playlist Polling ---

let playlistPollTimer: ReturnType<typeof setInterval> | null = null;
let lastPlaylistJSON = "";

function startPlaylistPolling() {
  if (playlistPollTimer) clearInterval(playlistPollTimer);
  playlistPollTimer = setInterval(async () => {
    if (!hiddenWindow || hiddenWindow.isDestroyed() || !hiddenReady) return;
    if (!mainWindowCb || mainWindowCb.isDestroyed()) return;
    try {
      const playlist = await hiddenWindow.webContents.executeJavaScript(
        "window.__hbl_ctrl && window.__hbl_ctrl.getPlaylist()"
      );
      if (!playlist) return;
      const json = JSON.stringify(playlist);
      if (json !== lastPlaylistJSON) {
        lastPlaylistJSON = json;
        mainWindowCb.webContents.send("player:playlist", playlist);
      }
    } catch {
      // page may not be ready
    }
  }, 2000);
}

export function stopStatePolling() {
  if (statePollTimer) {
    clearInterval(statePollTimer);
    statePollTimer = null;
  }
  if (playlistPollTimer) {
    clearInterval(playlistPollTimer);
    playlistPollTimer = null;
  }
  mainWindowCb = null;
}

// --- Execute in Hidden Window ---

function execHidden(code: string): boolean {
  if (!hiddenWindow || hiddenWindow.isDestroyed() || !hiddenReady) return false;
  hiddenWindow.webContents.executeJavaScript(code).catch(() => undefined);
  return true;
}

async function queryHidden(code: string): Promise<unknown | null> {
  if (!hiddenWindow || hiddenWindow.isDestroyed() || !hiddenReady) return null;
  try {
    return await hiddenWindow.webContents.executeJavaScript(code);
  } catch {
    return null;
  }
}

// --- IPC Bridge ---

export function registerIpcBridge(mainWindow: BrowserWindow) {
  ipcMain.handle("player:play", () => { execHidden("window.__hbl_ctrl && window.__hbl_ctrl.play()"); });
  ipcMain.handle("player:pause", () => { execHidden("window.__hbl_ctrl && window.__hbl_ctrl.pause()"); });
  ipcMain.handle("player:togglePlay", () => { execHidden("window.__hbl_ctrl && window.__hbl_ctrl.togglePlay()"); });
  ipcMain.handle("player:next", () => { execHidden("window.__hbl_ctrl && window.__hbl_ctrl.next()"); });
  ipcMain.handle("player:prev", () => { execHidden("window.__hbl_ctrl && window.__hbl_ctrl.prev()"); });
  ipcMain.handle("player:setVolume", (_e, v: number) => {
    execHidden(`window.__hbl_ctrl && window.__hbl_ctrl.volume(${v})`);
  });
  ipcMain.handle("player:seek", (_e, seconds: number) => {
    execHidden(`window.__hbl_ctrl && window.__hbl_ctrl.seek(${seconds})`);
  });

  // Search with dedup: only deliver results for the latest query
  let searchId = 0;
  ipcMain.handle("player:search", (_e, q: string) => {
    console.log('[bridge] search received:', q);
    if (!execHidden(`window.__hbl_ctrl && window.__hbl_ctrl.search(${JSON.stringify(q)})`)) {
      console.log('[bridge] search failed - hidden window not ready');
      return;
    }

    const thisId = ++searchId;
    [1500, 3000, 5000, 8000].forEach((delay) => {
      setTimeout(async () => {
        if (thisId !== searchId) return; // stale
        if (!mainWindowCb || mainWindowCb.isDestroyed()) return;
        const results = await queryHidden("window.__hbl_ctrl && window.__hbl_ctrl.getSearchResults()");
        if (thisId !== searchId) return; // check again after async
        if (results && Array.isArray(results) && (results as unknown[]).length > 0) {
          mainWindowCb.webContents.send("player:searchResults", results);
        }
      }, delay);
    });
  });

  ipcMain.handle("player:getPlaylist", async () => {
    const playlist = await queryHidden("window.__hbl_ctrl && window.__hbl_ctrl.getPlaylist()");
    if (playlist && mainWindowCb && !mainWindowCb.isDestroyed()) {
      mainWindowCb.webContents.send("player:playlist", playlist);
    }
  });

  ipcMain.handle("player:addToPlaylist", (_e, dataNo: string) => {
    execHidden(`window.__hbl_ctrl && window.__hbl_ctrl.addToPlaylist(${JSON.stringify(dataNo)})`);
    // Refresh playlist after a short delay
    setTimeout(async () => {
      const playlist = await queryHidden("window.__hbl_ctrl && window.__hbl_ctrl.getPlaylist()");
      if (playlist && mainWindowCb && !mainWindowCb.isDestroyed()) {
        mainWindowCb.webContents.send("player:playlist", playlist);
      }
    }, 500);
  });

  ipcMain.handle("player:removeFromPlaylist", (_e, index: string) => {
    execHidden(`window.__hbl_ctrl && window.__hbl_ctrl.removeFromPlaylist(${JSON.stringify(index)})`);
    // Refresh playlist after a short delay
    setTimeout(async () => {
      const playlist = await queryHidden("window.__hbl_ctrl && window.__hbl_ctrl.getPlaylist()");
      if (playlist && mainWindowCb && !mainWindowCb.isDestroyed()) {
        mainWindowCb.webContents.send("player:playlist", playlist);
      }
    }, 500);
  });

  ipcMain.handle("player:playTrack", (_e, id: string) => {
    execHidden(`window.__hbl_ctrl && window.__hbl_ctrl.playTrack(${JSON.stringify(id)})`);
  });

  ipcMain.handle("player:playSheetTrack", (_e, id: string) => {
    execHidden(`window.__hbl_ctrl && window.__hbl_ctrl.playSheetTrack(${JSON.stringify(id)})`);
  });

  // Download: play the track to load its URL, then download via Electron
  ipcMain.handle("player:downloadTrack", async (_e, dataNo: string) => {
    if (!hiddenWindow || hiddenWindow.isDestroyed() || !hiddenReady) return;
    // Trigger playback to load the audio URL
    execHidden(`window.__hbl_ctrl && window.__hbl_ctrl.playTrack(${JSON.stringify(dataNo)})`);

    // Poll for the audio src to become available
    let url: string | null = null;
    for (let i = 0; i < 30; i++) {
      await new Promise(r => setTimeout(r, 500));
      url = await queryHidden(
        "var a = document.querySelector('audio'); a && a.src && a.src.startsWith('http') ? a.src : null"
      ) as string | null;
      if (url) break;
    }

    if (!url) return;

    // Get track info for the filename
    const state = await queryHidden("window.__hbl_ctrl && window.__hbl_ctrl.getState()") as Record<string, unknown> | null;
    const artist = String(state?.artist || "未知艺术家").replace(/[\\/:*?"<>|]/g, "_");
    const title = String(state?.title || "未知歌曲").replace(/[\\/:*?"<>|]/g, "_");
    const filename = `${title} - ${artist}.mp3`;

    console.log("[bridge] downloading:", filename);
    pendingDownloadFilename = filename;
    hiddenWindow.webContents.downloadURL(url);
  });

  // Download current playing track (no need to trigger playback)
  ipcMain.handle("player:downloadCurrent", async () => {
    if (!hiddenWindow || hiddenWindow.isDestroyed() || !hiddenReady) return;

    const url = await queryHidden(
      "var a = document.querySelector('audio'); a && a.src && a.src.startsWith('http') ? a.src : null"
    ) as string | null;

    if (!url) return;

    const state = await queryHidden("window.__hbl_ctrl && window.__hbl_ctrl.getState()") as Record<string, unknown> | null;
    const artist = String(state?.artist || "未知艺术家").replace(/[\\/:*?"<>|]/g, "_");
    const title = String(state?.title || "未知歌曲").replace(/[\\/:*?"<>|]/g, "_");
    const filename = `${title} - ${artist}.mp3`;

    console.log("[bridge] downloading:", filename);
    pendingDownloadFilename = filename;
    hiddenWindow.webContents.downloadURL(url);
  });
}
