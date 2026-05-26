# 哈菠萝播放器 (HBL Player)

哈菠萝播放器是一个基于 Electron 的桌面音乐播放器，将 [GD Music](https://music.gdstudio.org/)（基于 MKOnlineMusicPlayer 二次开发）作为后台音频引擎，使用自研深色 UI 提供桌面端音乐体验。

## 架构

```
┌──────────────────────────────┐     ┌─────────────────────────┐
│  Main Window (自研 UI)        │     │  Hidden Window (引擎)    │
│  ┌────────┬────────────────┐ │     │  music.gdstudio.org     │
│  │ 导航    │                │ │     │                         │
│  │        │  内容区         │ │◄───►│  - 音频播放              │
│  │ 正在播放│  (2 个页面)    │ │ IPC │  - DOM 数据提取          │
│  │ 搜索    │                │ │     │  - 播放控制              │
│  └────────┴────────────────┘ │     └─────────────────────────┘
│  ┌──────────────────────────┐│
│  │ 底部播放控制栏             ││
│  └──────────────────────────┘│
└──────────────────────────────┘
```

- **Main Window**：自研渲染进程 UI，侧边栏导航 + 内容区 + 底部播放栏
- **Hidden Window**：不可见的 BrowserWindow，加载音乐网站，注入脚本提取数据和控制播放
- **IPC Bridge**：Main 进程在两个窗口之间转发消息

### 数据流

```
隐藏窗口 (music.gdstudio.org)
  │
  │ injection script (window.__hbl_ctrl)
  │ executeJavaScript() 轮询 (500ms 状态 / 2000ms 播放列表)
  ▼
Main 进程 (bridge.ts)
  │
  │ ipcMain.handle / webContents.send
  ▼
渲染进程 (preload.ts → main.ts)
  │
  │ contextBridge (window.hblPlayer)
  ▼
UI 更新 (正在播放页 / 播放栏 / 搜索结果)
```

## 目录结构

```
hblplayer/
├── build/                  # 构建资源
│   ├── icon.svg            # SVG 应用图标
│   ├── icon.png            # PNG 图标（打包用）
│   └── logo.svg            # Logo 素材
├── src/
│   ├── main/               # Electron 主进程
│   │   ├── main.ts         # 入口：窗口管理、托盘、菜单、生命周期
│   │   ├── app-config.ts   # 常量：APP_NAME、START_URL
│   │   ├── bridge.ts       # 隐藏窗口 + 注入脚本 + IPC 桥接
│   │   └── preload.ts      # contextBridge 暴露 API 给渲染进程
│   └── renderer/           # 渲染进程 UI
│       ├── index.html      # App Shell（侧边栏 + 内容 + 底部栏）
│       └── src/
│           ├── main.ts     # 路由、播放控制、搜索、渲染逻辑
│           └── style.css   # 深色主题样式
├── package.json            # 项目配置 + electron-builder 打包配置
├── tsconfig.json           # 渲染进程 TypeScript 配置
├── tsconfig.main.json      # 主进程 TypeScript 配置
├── tsconfig.preload.json   # Preload 脚本 TypeScript 配置
└── vite.config.ts          # Vite 构建配置
```

## 开发

```bash
# 安装依赖
npm install

# 开发运行
npm run dev

# 仅构建（不启动）
npm run build
```

开发时 Electron 会启动两个窗口：
- 可见 UI 窗口 — 本地 HTML/CSS/JS
- 隐藏引擎窗口 — 加载 `https://music.gdstudio.org/`（可在 `src/main/app-config.ts` 中修改 `START_URL`）

## 注入脚本 API

隐藏窗口中的注入脚本暴露 `window.__hbl_ctrl` 对象，供主进程通过 `webContents.executeJavaScript()` 调用：

```javascript
window.__hbl_ctrl = {
  play(), pause(), togglePlay(),       // 播放控制
  next(), prev(),                      // 上下首
  volume(v), seek(seconds),            // 音量和跳转
  search(keyword),                     // 搜索
  playTrack(dataNo),                   // 播放搜索结果中的歌曲
  getState(),                          // 返回当前播放状态
  getPlaylist(),                       // 返回播放列表
  getSearchResults(),                  // 返回搜索结果
}
```

状态提取方式：
- `document.title` 解析：当播放时标题为 `艺术家 - 歌曲名`，未播放时为 `GD音乐台 - ...`
- `musicList[1]` + `rem.playid` 回退获取歌名和艺术家
- `#music-cover` 元素获取封面图
- `<audio>` 元素获取播放进度、音量、播放/暂停状态

播放控制方式：
- 优先直接操作 `<audio>` 元素（`play()` / `pause()`）
- 回退到点击 `.player-btn.btn-play` DOM 按钮

## IPC 通道

### Main → Hidden（命令）
| 通道 | 参数 | 说明 |
|------|------|------|
| `player:togglePlay` | — | 播放/暂停 |
| `player:next` | — | 下一首 |
| `player:prev` | — | 上一首 |
| `player:setVolume` | `number` | 设置音量 (0-100) |
| `player:seek` | `number` | 跳转进度（秒） |
| `player:search` | `string` | 搜索关键词 |
| `player:playTrack` | `string` | 播放指定歌曲 (dataNo) |
| `player:downloadTrack` | `string` | 下载搜索结果中的歌曲 |
| `player:downloadCurrent` | — | 下载当前播放歌曲 |

### Hidden → Renderer（事件）
| 事件 | 数据 | 说明 |
|------|------|------|
| `player:state` | `PlayerState` | 播放状态（500ms 轮询） |
| `player:searchResults` | `Track[]` | 搜索结果 |
| `player:playlist` | `Track[]` | 播放列表（2000ms 轮询） |
| `player:connected` | — | 引擎就绪 |

## 已知注意事项

1. **搜索有去重机制**：通过 `sawClear` 模式检测播放器是否清空了搜索结果 DOM，避免返回旧数据
2. **播放方式**：`listClick()` 是 GD Studio 内部函数，并非全局可用。播放歌曲通过 `click()` + `dblclick()` DOM 事件触发
3. **下载原理**：触发播放 → 轮询 `<audio>.src` → 获取音频 URL → `webContents.downloadURL()` → `will-download` 事件拦截设置文件名
4. **Desktop CSS 差异**：GD Studio 桌面版使用 `.auth-name-click` 而非移动端的 `.auth-name` 类名
5. **未签名**：当前版本未配置代码签名，macOS 上可能需要右键打开
6. **ARM64 架构**：当前打包配置仅构建 ARM64，如需 x64 需修改 `package.json` 的 `build` 配置

## 打包

```bash
# macOS DMG
npm run dist:mac

# Windows NSIS 安装包
npm run dist:win
```

输出在 `release/` 目录。

## 技术栈

- **运行时**: Electron 31
- **语言**: TypeScript 5.5
- **构建**: Vite 5（渲染进程）+ tsc（主进程/preload）
- **打包**: electron-builder 24
- **UI**: 纯 TypeScript + CSS（无框架），深色主题
