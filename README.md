# My Space

A live Windows wallpaper with the time, date, month calendar and your to-do list on the right side of your own photo, plus a compact panel for editing it.

![My Space Windows wallpaper](docs/wallpaper.jpg)

Your real desktop stays intact. Windows draws its normal icons and taskbar over the wallpaper, and My Space runs a small editor in the notification area when you need to change something.

![My Space compact editor](docs/editor.png)

## What it does

- **A real Windows wallpaper.** My Space renders the clock, calendar and active to-dos into a wallpaper image and applies it through Windows. It is not a full-screen app or an overlay.
- **Your own photo.** Choose a JPG, PNG or WebP image. My Space keeps a copy, uses it as the generated wallpaper background, and asks Windows to use it for the lock screen too.
- **Current without lifting a finger.** The wallpaper is rebuilt at the start of each new minute and immediately after you add, complete or delete a task or change a preference.
- **Quick edits.** Press `Ctrl + Shift + Space` or click the tray icon to show or hide the compact editor. It contains the live clock, month calendar, to-do list, wallpaper picker and an **Apply wallpaper now** button; **Hide My Space** sends it back to the tray.
- **Starts with Windows.** On the first normal launch of the installed app, My Space enables itself at sign-in and starts hidden so the wallpaper is ready. You can turn this off from the tray menu at any time.
- **Normal desktop behavior.** Native desktop icons, shortcuts, the taskbar and File Explorer are untouched. Wallpaper to-dos are deliberately read-only; edit them from the compact panel.

## Install

Run the installer:

```text
dist\My-Space-Setup.exe
```

The NSIS installer supports a custom install folder, a desktop shortcut and a Start Menu shortcut. On this computer it is installed at:

```text
%LOCALAPPDATA%\Programs\My Space\My Space.exe
```

Launch My Space once after installing to apply the wallpaper and enable launch at sign-in. Uninstall through Windows Settings > Apps > Installed apps > My Space, or run `Uninstall My Space.exe` in the install folder. The uninstaller removes the startup entry and shortcuts, but **keeps your personal data**.

SHA-256 of the tested installer:

```text
2FAEDD1E1CEF1CFE5796FE90DE8931CC7F1FADB62D3E8B0BC1FAB59E54305A5F
```

The installer is unsigned, so Windows SmartScreen may ask for confirmation.

## How it works

A hidden Electron window loads the wallpaper renderer at the primary display's physical resolution. Once the image and fonts are ready, My Space captures a JPEG and applies it with Windows `SystemParametersInfo`. The renderer creates a new image every minute while the app is running. Generated files alternate between two names so Windows reliably notices the update.

Windows does not allow an app to place interactive controls inside the desktop wallpaper itself. That is why the wallpaper shows the to-dos read-only and the compact editor handles edits. This keeps every native desktop behavior intact.

The generated wallpaper is made for the primary display. The app uses the Windows picture position **Fill**; changing wallpaper style in Windows Settings may affect how the generated image is shown.

## Data

Personal data stays on this computer under Electron's `userData` folder:

```text
%APPDATA%\My Space\
  my-space.sqlite
  wallpapers\          copies of wallpapers you choose
  personalization\     generated desktop-1.jpg / desktop-2.jpg and lockscreen.jpg
```

Tasks and preferences live in SQLite. Chosen wallpapers are copied into the app's data folder, so moving or deleting the original image does not break the wallpaper.

## Development

Requirements: Windows 10/11 x64, Node.js 22+ and npm.

```powershell
npm install
npm run dev              # Vite + Electron, using the real app data
npm run typecheck        # TypeScript checks
npm test                 # Vitest tests
npm run test:e2e         # Playwright Electron tests against the development build
npm run test:packaged     # Playwright tests against dist\win-unpacked or MY_SPACE_EXE
npm run build            # renderer + Electron bundles
npm run package          # NSIS installer in dist\My-Space-Setup.exe
```

Development and E2E launches can be isolated:

```powershell
$env:MY_SPACE_DATA_DIR = 'D:\my space\.test-data\manual'
$env:MY_SPACE_DISABLE_WALLPAPER = '1'   # do not change the real Windows wallpaper
```

`MY_SPACE_EXE` selects an installed executable for packaged tests. Test profiles live under `.test-data\`; only the explicit installer lifecycle check uses the real `%APPDATA%\My Space`. The E2E suite captures the current Windows wallpaper path, style and tile setting before launch and restores them afterward.

### Architecture

```text
electron/
  main.ts                 compact editor, tray, silent startup, hotkey, IPC wiring
  preload.ts              frozen contextBridge API
  ipc/                    validated IPC handlers and wallpaper refresh scheduling
  database/               SQLite storage and migrations
  services/
    wallpaper.ts          offscreen renderer, JPEG capture and refresh scheduler
    windows.ts            Windows wallpaper, lock screen and startup integration
    personalize.ps1       SystemParametersInfo helper
    files.ts              image validation and wallpaper storage
shared/                   shared types and Zod validation
src/
  App.tsx                 compact editor shell and notices
  components/SidePanel.tsx clock, calendar, to-dos and actions
  wallpaper.tsx           read-only renderer baked into the desktop wallpaper
  styles/                 editor and wallpaper designs
wallpaper.html            hidden renderer entry
build/installer.nsh       removes the startup entry during uninstall
tests/                    unit tests, Electron E2E, installer lifecycle
```

Electron uses `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, a narrow preload API, validated IPC, a managed wallpaper protocol and a restrictive content security policy. The hidden wallpaper window has no preload or app API access.

## Verified test results

Executed on this Windows machine (Windows 11 build 26320, x64, Node 24.13.0, Electron 45.7.0, 1920x1080 physical display at 125% scaling).

| Check | Result |
| --- | --- |
| TypeScript | Passed |
| Vitest: storage, migrations, validation, dates, display bounds, weather | **20/20 passed** |
| Playwright Electron, development build | **9/9 passed** |
| Playwright Electron, packaged unpacked build | **9/9 passed** |
| Playwright Electron, installed application | **9/9 passed** |
| Actual Windows wallpaper path applied, then restored | Passed |
| Compact editor layout at 435x784 and security isolation | Passed |
| Hidden wallpaper renderer contains clock, calendar and active to-dos | Passed |
| Wallpaper refresh after adding, completing and deleting to-dos | Passed |
| Wallpaper picker, real desktop application and lock-screen fallback | Passed |
| Tasks, wallpaper and settings persistence after restart | Passed |
| Month navigation and today highlighting | Passed |
| Hide to tray and `Ctrl + Shift + Space` restore | Passed |
| Startup with `--hidden` still renders and applies the wallpaper | Passed |
| Launch at sign-in registration on first normal installed launch | Passed |
| Invalid IPC, bad task data and network access rejected safely | Passed |
| Installer uninstall and reinstall preserve tasks, notes, settings and wallpapers | Passed |
| Uninstaller removes the app, shortcuts and startup entry while retaining the database | Passed |
| Automatic lock-screen change | Rejected by this Windows session; clear manual fallback provided |

## Limitations

- **Read-only wallpaper to-dos.** Windows does not support interactive UI inside the desktop wallpaper. Use the compact editor to change tasks.
- **Primary display only.** The generated image is sized from the primary display. Multi-monitor layouts and other scaling factors have not been physically tested.
- **Must be running to refresh.** Exiting My Space leaves the last generated wallpaper in place but stops the minute-by-minute clock updates until it starts again. Launch at sign-in is enabled by default.
- **Lock screen:** automatic changes are blocked in some Windows editions, sessions and managed devices. This machine blocks them; the app explains the manual Settings path.
- **Startup entry:** My Space enables launch at sign-in on its first normal installed launch. Turn it off from the tray menu if you do not want it; the uninstaller removes it automatically.
- **Unsigned installer:** no code-signing certificate was available, so SmartScreen may warn on another computer.
- **Windows x64 only:** the packaged target is Windows 10/11 x64.
- **Local data:** uninstalling intentionally keeps `%APPDATA%\My Space`. Remove that folder manually to erase everything.
