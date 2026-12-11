import { execFileSync } from 'node:child_process';
import { mkdirSync,existsSync,statSync,renameSync,rmSync } from 'node:fs';
import path from 'node:path';
mkdirSync('dist-electron', { recursive: true });
if(!existsSync('dist-electron/DesktopHost.exe') || statSync('native/DesktopHost.cs').mtimeMs > statSync('dist-electron/DesktopHost.exe').mtimeMs) {
  const temporary=path.resolve(`dist-electron/DesktopHost-${Date.now()}.exe`);
  execFileSync(`${process.env.SystemRoot || 'C:\\Windows'}\\Microsoft.NET\\Framework64\\v4.0.30319\\csc.exe`, ['/nologo', '/target:exe', '/platform:x64', '/optimize+', '/r:System.Web.Extensions.dll', `/out:${temporary}`, path.resolve('native/DesktopHost.cs')], { stdio: 'inherit' });
  rmSync('dist-electron/DesktopHost.exe',{force:true});renameSync(temporary,'dist-electron/DesktopHost.exe');
}
