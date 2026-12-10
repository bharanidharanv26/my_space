# My Space

A full-screen desktop for Windows with your apps, a live clock, a calendar and a simple to-do list on one calm wallpaper.

![My Space desktop](docs/dashboard.png)

## What it does

- **Your desktop, in front of you.** My Space reads the app shortcuts and folders on your Windows desktop and shows them over your wallpaper. Click an app to open it; My Space steps aside so the app is ready to use.
- **The right side of your day.** The panel shows the time, weekday and date, a month calendar, and your to-do list. Add a task from the box, check it off, or delete it. Everything is saved immediately.
- **One wallpaper, everywhere.** Choose a JPG, PNG or WebP image. It becomes the dashboard background, the actual Windows desktop wallpaper, and My Space asks Windows to use it for the lock screen too. On Windows editions or sessions that block lock-screen changes, My Space tells you the manual path.
- **Quick access.** Press `Ctrl + Shift + Space` to show or hide My Space, or use the tray icon. The panel can minimize or exit the app.

This is an interactive desktop dashboard, not a replacement for Windows Explorer or the taskbar. The real desktop stays intact underneath.

## Install

Run the installer:

```text
dist\My-Space-Setup.exe
```

The NSIS installer supports a custom install folder, a desktop shortcut and a Start Menu shortcut. On this computer it is installed at:

```text
%LOCALAPPDATA%\Programs\My Space\My Space.exe
```

Uninstall through Windows Settings > Apps > Installed apps > My Space, or run `Uninstall My Space.exe` in the install folder. **Uninstalling keeps your personal data.**

SHA-256 of the tested installer:

```text
BC21E0655258E17C405BF4F28C860B2CEEDCC769B62103907EB938FC4AFAE1B0
```

The installer is unsigned, so Windows SmartScreen may ask for confirmation.

## Data

Personal data stays on this computer under Electron's `userData` folder:

```text
%APPDATA%\My Space\
  my-space.sqlite
  wallpapers\          copies of wallpapers you choose
  personalization\     images used by Windows
```

Tasks and preferences live in SQLite. Chosen wallpapers are copied into the app's data folder, so moving or deleting the original image does not break your background.

## Development

Requirements: Windows 10/11 x64, Node.js 22+ and npm.

```powershell
npm install
npm run dev              # Vite + Electron
npm run typecheck        # TypeScript checks
npm test                 # Vitest tests
npm run test:e2e         # 10 Playwright Electron tests
npm run test:packaged    # the same tests against the installed/unpacked app
npm run build            # renderer + Electron bundles
npm run package          # NSIS installer in dist\My-Space-Setup.exe
```

The desktop list can be pointed at a fixture folder for tests:

```powershell
$env:MY_SPACE_DESKTOP_DIRS = 'C:\path\to\desktop-fixtures'
```

Packaged tests use `MY_SPACE_EXE` to select the installed executable. Test profiles live under `.test-data\`; only the explicit installer lifecycle check uses the real `%APPDATA%\My Space`.

### Architecture

```text
electron/
  main.ts                 window, tray, hotkey, protocol, display handling
  preload.ts              frozen contextBridge API
  ipc/                    validated IPC handlers
  database/               SQLite storage and migrations
  services/
    desktop.ts            reads Windows desktop shortcuts and icons
    files.ts              image validation and wallpaper storage
    windows.ts            Windows wallpaper, lock screen and startup integration
    personalize.ps1       Windows personalization helper
shared/                   shared types and Zod validation
src/
  App.tsx                 background, wallpaper action, notices
  components/
    DesktopGrid.tsx       desktop app icons
    SidePanel.tsx         clock, calendar and to-dos
  store/                  Zustand store and instant saves
  styles/app.css          desktop/glass design
tests/                    unit, Electron E2E, installer lifecycle
```

Electron uses `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, a narrow preload API, validated IPC, a managed wallpaper protocol and a restrictive content security policy.

## Verified test results

Executed on this Windows machine (Windows 11 build 26320, x64, Node 24.13.0, Electron 45.7.0).

| Check | Result |
| --- | --- |
| TypeScript | Passed |
| Vitest: storage, migrations, validation, dates, display bounds, weather | **20/20 passed** |
| Playwright Electron, development build | **10/10 passed** |
| Playwright Electron, installed application build | **10/10 passed** |
| Desktop shortcut discovery, icons and refresh | Passed |
| Opening a desktop item and minimizing My Space | Passed |
| Adding, completing, deleting, persisting and restoring to-dos | Passed |
| Month navigation and today highlighting | Passed |
| Wallpaper applied inside the app and to the real Windows desktop; original Windows wallpaper restored after the test | Passed |
| Minimize, restore, global show/hide, full-screen lock | Passed |
| Installer uninstall and reinstall preserve tasks, settings and wallpapers | Passed |
| Invalid IPC, bad desktop IDs, empty tasks and network access rejected safely | Passed |
| Lock-screen automatic API | Rejected by this Windows session; clear manual fallback provided |

## Limitations

- **Not a shell replacement:** My Space is a full-screen dashboard over the real Windows desktop. Windows does not support safely replacing Explorer's desktop with an interactive app while keeping every native desktop behavior.
- **Desktop entries are read-only:** the app displays shortcuts and folders already on your desktop; it does not move, create or delete those shortcuts. Refresh from the panel after changing your desktop.
- **Lock screen:** automatic changes are blocked in some Windows editions, sessions and managed devices. This machine blocks them; the app explains the manual Settings path.
- **Unsigned installer:** no code-signing certificate was available, so SmartScreen may warn on another computer.
- **Windows x64 only:** the packaged target is Windows 10/11 x64.
- **Local data:** uninstalling intentionally keeps `%APPDATA%\My Space`. Remove that folder manually to erase everything.
