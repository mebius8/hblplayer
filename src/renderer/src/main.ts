import "./style.css";

// --- Types ---

interface PlayerState {
  playing: boolean;
  title: string;
  artist: string;
  coverUrl: string;
  currentTime: number;
  duration: number;
  volume: number;
}

interface Track {
  id: string;
  no?: string;
  title: string;
  artist: string;
  duration: string;
  coverUrl: string;
}

declare global {
  interface Window {
    hblPlayer?: {
      sendCommand: (channel: string, ...args: unknown[]) => Promise<void>;
      onState: (cb: (state: PlayerState) => void) => void;
      onPlaylist: (cb: (tracks: Track[]) => void) => void;
      onSearchResults: (cb: (tracks: Track[]) => void) => void;
      onConnected: (cb: () => void) => void;
    };
  }
}

// --- State ---

let currentPage = "now-playing";
let playerState: PlayerState = {
  playing: false,
  title: "哈菠萝播放器",
  artist: "准备播放",
  coverUrl: "",
  currentTime: 0,
  duration: 0,
  volume: 80,
};
let lastSearchResults: Track[] = [];

// --- Helpers ---

function fmt(seconds: number): string {
  if (!isFinite(seconds) || seconds < 0) return "0:00";
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${s.toString().padStart(2, "0")}`;
}

function $(sel: string) { return document.querySelector(sel); }
function $$(sel: string) { return document.querySelectorAll(sel); }

// --- Navigation ---

function navigate(page: string) {
  currentPage = page;
  $$(".nav-item").forEach((el) => {
    el.classList.toggle("active", el.getAttribute("data-page") === page);
  });
  $$(".page").forEach((el) => {
    el.classList.toggle("active", el.id === `page-${page}`);
  });
}

$$(".nav-item").forEach((el) => {
  el.addEventListener("click", () => {
    navigate(el.getAttribute("data-page")!);
  });
});

// --- Player Bar Updates ---

function updatePlayerBar() {
  const { playing, title, artist, coverUrl, currentTime, duration } = playerState;

  ($("#bar-title") as HTMLElement).textContent = title || "哈菠萝播放器";
  ($("#bar-artist") as HTMLElement).textContent = artist || "准备播放";
  ($("#bar-time-current") as HTMLElement).textContent = fmt(currentTime);
  ($("#bar-time-duration") as HTMLElement).textContent = fmt(duration);

  const cover = $("#bar-cover") as HTMLImageElement;
  if (coverUrl) cover.src = coverUrl;

  ($("#bar-icon-play") as HTMLElement).style.display = playing ? "none" : "";
  ($("#bar-icon-pause") as HTMLElement).style.display = playing ? "" : "none";

  const pct = duration > 0 ? (currentTime / duration) * 100 : 0;
  ($("#bar-progress-fill") as HTMLElement).style.width = `${pct}%`;
}

function updateNowPlayingPage() {
  const { playing, title, artist, coverUrl, currentTime, duration, volume } = playerState;

  ($("#np-title") as HTMLElement).textContent = title || "哈菠萝播放器";
  ($("#np-artist") as HTMLElement).textContent = artist || "准备播放";
  ($("#time-current") as HTMLElement).textContent = fmt(currentTime);
  ($("#time-duration") as HTMLElement).textContent = fmt(duration);
  ($("#volume-slider") as HTMLInputElement).value = String(volume);

  const cover = $("#cover-img") as HTMLImageElement;
  if (coverUrl) cover.src = coverUrl;

  ($("#icon-play") as HTMLElement).style.display = playing ? "none" : "";
  ($("#icon-pause") as HTMLElement).style.display = playing ? "" : "none";

  const pct = duration > 0 ? (currentTime / duration) * 100 : 0;
  ($("#progress-fill") as HTMLElement).style.width = `${pct}%`;
  ($("#progress-thumb") as HTMLElement).style.left = `${pct}%`;
}

function applyState(state: PlayerState) {
  playerState = state;
  updatePlayerBar();
  updateNowPlayingPage();
}

// --- Track List Rendering ---

function renderTrackList(
  containerId: string,
  tracks: Track[],
) {
  const container = $(`#${containerId}`);
  if (!container) return;

  if (tracks.length === 0) {
    container.innerHTML = '<div class="empty-state"><p>暂无内容</p></div>';
    return;
  }

  container.innerHTML = tracks
    .map((t) => {
      const playNo = t.no || t.id;
      return `
      <div class="track-item" data-id="${t.id}" data-no="${playNo}">
        ${t.coverUrl
          ? `<img class="track-item-cover" src="${t.coverUrl}" alt="" />`
          : `<div class="track-item-cover placeholder-cover">${t.title.charAt(0)}</div>`
        }
        <div class="track-item-info">
          <div class="track-item-title">${t.title}${t.artist ? ` — ${t.artist}` : ""}</div>
          <div class="track-item-artist">${t.duration || ""}</div>
        </div>
        <div class="track-item-actions">
          <button class="download-btn" data-no="${playNo}" title="下载">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
              <polyline points="7 10 12 15 17 10"/>
              <line x1="12" y1="15" x2="12" y2="3"/>
            </svg>
          </button>
        </div>
      </div>`;
    })
    .join("");

  // Click on track row to play
  container.querySelectorAll(".track-item").forEach((el) => {
    el.addEventListener("click", (e) => {
      if ((e.target as HTMLElement).closest(".download-btn")) return;
      const playNo = el.getAttribute("data-no");
      if (!playNo) return;
      send("player:playTrack", playNo);
    });
  });

  // Download button handlers
  container.querySelectorAll(".download-btn").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const dataNo = btn.getAttribute("data-no");
      if (!dataNo) return;
      send("player:downloadTrack", dataNo);
    });
  });
}

// --- IPC ---

function send(channel: string, ...args: unknown[]) {
  window.hblPlayer?.sendCommand(channel, ...args);
}

// --- Controls ---

function setupControls() {
  // Play/Pause
  $("#btn-play")?.addEventListener("click", () => send("player:togglePlay"));
  $("#bar-btn-play")?.addEventListener("click", () => send("player:togglePlay"));

  // Next/Prev
  $("#btn-next")?.addEventListener("click", () => send("player:next"));
  $("#btn-prev")?.addEventListener("click", () => send("player:prev"));
  $("#bar-btn-next")?.addEventListener("click", () => send("player:next"));
  $("#bar-btn-prev")?.addEventListener("click", () => send("player:prev"));

  // Volume
  $("#volume-slider")?.addEventListener("input", (e) => {
    const v = Number((e.target as HTMLInputElement).value);
    playerState.volume = v;
    send("player:setVolume", v);
  });

  // Download current track (now playing page + player bar)
  $("#btn-download-np")?.addEventListener("click", () => send("player:downloadCurrent"));
  $("#bar-btn-download")?.addEventListener("click", () => send("player:downloadCurrent"));

  // Progress bar click (now playing page)
  $("#progress-bar")?.addEventListener("click", (e) => {
    const bar = e.currentTarget as HTMLElement;
    const rect = bar.getBoundingClientRect();
    const pct = (e.clientX - rect.left) / rect.width;
    const seekTo = playerState.duration * pct;
    send("player:seek", seekTo);
  });

  // Progress bar click (player bar)
  $("#bar-progress-track")?.addEventListener("click", (e) => {
    const bar = e.currentTarget as HTMLElement;
    const rect = bar.getBoundingClientRect();
    const pct = (e.clientX - rect.left) / rect.width;
    const seekTo = playerState.duration * pct;
    send("player:seek", seekTo);
  });

  // Search (Enter only)
  const searchInput = $("#search-input") as HTMLInputElement;
  if (searchInput) {
    searchInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        const q = searchInput.value.trim();
        if (q) {
          ($("#search-results") as HTMLElement).innerHTML =
            '<div class="empty-state"><div class="spinner"></div><p>搜索中...</p></div>';
          send("player:search", q);
        }
      }
    });
  }

  // Keyboard shortcuts
  document.addEventListener("keydown", (e) => {
    if (e.target instanceof HTMLInputElement) return;
    if (e.code === "Space") { e.preventDefault(); send("player:togglePlay"); }
    if (e.metaKey || e.ctrlKey) {
      if (e.key === "1") { e.preventDefault(); navigate("now-playing"); }
      if (e.key === "2") { e.preventDefault(); navigate("search"); }
    }
  });
}

// --- Init ---

function init() {
  setupControls();

  window.hblPlayer?.onState((state) => applyState(state));

  window.hblPlayer?.onSearchResults((tracks) => {
    lastSearchResults = tracks;
    renderTrackList("search-results", tracks);
  });

  window.hblPlayer?.onConnected(() => {
    ($("#connection-status") as HTMLElement).textContent = "● 已连接";
    ($("#connection-status") as HTMLElement).classList.remove("disconnected");
  });
}

init();
