# My Space

An interactive, native-desktop sidebar for Windows: a live clock, month calendar, tasks, notes and reminders live in a panel docked to the right edge of your desktop, with a wallpaper gallery that drives the real Windows wallpaper.

My Space is not an always-on-top window and not a generated wallpaper. Its Electron window is reparented into the Windows desktop host (`Progman`/`WorkerW`) as a real child window, so desktop icons, the taskbar, File Explorer and other applications keep their normal behavior. Other windows open in front of the sidebar, and the taskbar stays usable.

## Features

- **Desktop-hosted, interactive UI.** Custom Win32 helper (`DesktopHost.exe`) attaches the Electron window to the desktop, positions it, and reports hit-testing and visibility status.
- **Live clock and month calendar.** 12/24-hour time, optional seconds, configurable typography/alignment; per-day calendar notes and events.
- **Tasks and reminders.** Pending/completed views, search, overdue and priority filters, restore, clear-completed confirmation, due dates and reminder times. Reminders are recorded in a delivery ledger so a notification is shown once, even across restarts.
- **Notes.** Quick notes plus dated calendar notes.
- **Wallpaper gallery with real Windows wallpaper.** Import JPEG, PNG or WebP, preview, favorite, categorize, delete, rotate on a timer, and apply through Windows `SystemParametersInfo`. Theme accents can be extracted from the current image (with contrast lifting for readability).
- **Layout editing.** Reorder widgets, toggle widgets, tune sidebar width/height and insets, and save named layouts.
- **Themes.** Classic hacker green, eight manual accents, custom accent, or automatic wallpaper-matched accent.
- **Tray, shortcuts and startup.** Show/hide and navigate from the tray; `Ctrl+Shift+Space` toggles, `Ctrl+Shift+T/C/S` open tasks/calendar/settings. Startup registration is controlled in Settings and by the installer.
- **Recovery.** If Windows Explorer is restarted, a watchdog inside `DesktopHost.exe` relaunches the app after the new desktop exists and reattaches it.
- **Backup and restore.** Portable `.myspace` archives include SQLite data, settings and imported images.
- **Local and private.** No network calls; the renderer has no Node access; IPC is validated; files are confined to the app data folder and bundled wallpapers.

## Install

Run:

```text
dist\My-Space-Setup.exe
```

The installer supports a custom folder, Start Menu/desktop shortcuts and an interactive preferences page (desktop shortcut and launch-at-sign-in). Default install location:

```text
%LOCALAPPDATA%\Programs\My Space\My Space.exe
```

Uninstall through Windows Settings > Apps, or run `Uninstall My Space.exe /currentuser`. The uninstaller removes the app, shortcuts and its startup entry, but intentionally keeps `%APPDATA%\My Space`.

SHA-256 of the tested installer:

```text
D8447826BC84C786BF3EFDFE671BC4B7C33509F5ACCD2DBD51E6F0F4F4FADC9C
```

The installer is unsigned, so SmartScreen may warn. The build targets Windows 10/11 x64.

## How it works

```text
Electron BrowserWindow (frameless, transparent)
        │ SetParent + WS_CHILD
        ▼
Progman / WorkerW desktop host
        │
        └─ DesktopHost.exe (C# Win32 helper)
             attach / position / hit / visible / blur / detach
             watchdog: relaunch app after Explorer restart
```

- `native/DesktopHost.cs` is compiled by `scripts/build-native.mjs` with the in-box .NET Framework `csc.exe` (no SDK required). It speaks newline-delimited JSON over stdio and has no network surface.
- The app uses a `space://` protocol for bundled/imported images, a narrow frozen preload API, `contextIsolation`, `sandbox`, strict navigation blocking and a request allowlist.
- SQLite stores tasks, events, notes, wallpapers, settings, layouts and the reminder delivery ledger. Migrations are versioned with `PRAGMA user_version`.
- Applying a wallpaper runs `personalize.ps1`, which uses Windows wallpaper APIs and resolves a readable accent from the image. Changes made elsewhere while a wallpaper applies are no longer overwritten.
- Reminder delivery is deduplicated by a stable ledger key; overdue reminders are labeled.

## Data

```text
%APPDATA%\My Space\
  my-space.sqlite          tasks, events, notes, settings, layouts, wallpaper index
  my-space.sqlite-wal      SQLite WAL (automatic)
  wallpapers\              copies of imported images
  backups\                 automatic safety backup before a restore
  desktop-host.log         native helper and recovery log
```

Backups created from Settings use the `.myspace` extension (JSON archive with an embedded portable SQLite database and base64 images).

## Development

Requirements: Windows 10/11 x64, Node.js 22+, npm. The native helper uses the .NET Framework compiler included with Windows.

```powershell
npm install
npm run dev              # Vite + Electron using the real app data
npm run typecheck        # TypeScript checks
npm test                 # Vitest unit tests
npm run test:e2e         # Playwright against the development build
npm run test:packaged    # Playwright against dist\win-unpacked (or MY_SPACE_EXE)
npm run build            # native helper + renderer + Electron bundles
npm run package          # NSIS installer at dist\My-Space-Setup.exe
```

Isolate test runs:

```powershell
$env:MY_SPACE_DATA_DIR = 'D:\my space\.test-data\manual'
$env:MY_SPACE_DISABLE_WALLPAPER = '1'   # do not touch the real Windows wallpaper
```

`MY_SPACE_EXE` selects an installed executable for packaged tests. Test profiles live under `.test-data\`. Only the explicit installer lifecycle check uses the real `%APPDATA%\My Space`; it removes its QA records and restores the captured settings afterward. The E2E suite captures the current Windows wallpaper path/style/tile before launch and restores it afterward.

### Tests

- `tests/unit/data.test.ts`, `tests/unit/sidebar.test.ts`: storage, migrations, validation, date/display helpers, contrast, reminder dedup.
- `tests/e2e/dashboard.spec.ts`: desktop parenting, Win32 hit tests (sidebar vs icons vs taskbar), foreground occlusion, clock, tasks, calendar/notes/events, real wallpaper import/apply, themes/layout persistence, hidden reminder dedup across restart, backup/restore, real Explorer restart recovery, IPC/network rejection.
- `tests/integration/install-lifecycle.mjs`: silent install, shortcut checks, uninstall data retention, reinstall and bundled-path migration.
- `tests/integration/input-test.cs`: opt-in physical mouse/keyboard injection test (`MY_SPACE_REAL_INPUT=1`). This automated environment cannot inject OS input, so it is skipped here; Win32 hit-testing still verifies that `Chrome_RenderWidgetHostHWND` is the window under the cursor at the sidebar's coordinates.

### Verified on this machine

Windows 11 build 26320 x64, Node 24.13.0, Electron 45.7.0, single 1536x864 display at 125% scaling.

| Check | Result |
| --- | --- |
| TypeScript / build | Passed |
| Unit tests | **29/29 passed** |
| Development Playwright suite | **10 passed, 1 skipped** (OS input injection) |
| Packaged Playwright suite | **10 passed, 1 skipped** (OS input injection) |
| Desktop parent is `Progman`; sidebar hit target is the Electron renderer | Passed |
| Desktop icons and taskbar remain the hit targets outside the sidebar | Passed |
| Real Windows wallpaper applied and restored | Passed |
| Hidden reminder delivered once and survives restart | Passed |
| Backup/restore preserves tasks, notes, layouts, images and ledger | Passed |
| Explorer restart recovery (watchdog relaunch + reattach) | Passed |
| Silent install / uninstall / reinstall with data retention | Passed |

## Limitations

- **Single display tested.** Layout is clamped to the selected display, but multi-monitor arrangements and other DPI scale factors have not been physically verified.
- **Physical input automation unavailable.** This test session cannot use `SendInput` to click/type into any window (a normal Electron window fails the same test). Interaction is covered by Playwright plus native hit-testing; manual click/keyboard verification on an interactive desktop is recommended.
- **Unsigned installer.** SmartScreen may warn on other computers.
- **Explorer restart.** The desktop briefly rebuilds and the sidebar reappears via the watchdog. Any in-progress edit in the app can be lost during the crash.
- **Notifications** follow Windows Focus Assist/notification settings.
- **Startup options in silent installs.** The interactive installer page sets desktop-shortcut/startup preferences; a silent install uses the installer defaults and the app's saved settings.
- **Windows x64 only.**
