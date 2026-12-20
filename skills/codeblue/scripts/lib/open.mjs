// Open a file in the default app on Windows, macOS and Linux, without going through a shell.
import { spawn } from 'node:child_process';

export function openCommand(platform, file) {
  if (platform === 'win32') return { cmd: 'rundll32', args: ['url.dll,FileProtocolHandler', file] };
  if (platform === 'darwin') return { cmd: 'open', args: [file] };
  return { cmd: 'xdg-open', args: [file] };
}

// Resolves true when the launcher started, false when it is missing (headless Linux, containers, ssh).
export function openFile(file, { platform = process.platform, spawnFn = spawn } = {}) {
  const { cmd, args } = openCommand(platform, file);
  return new Promise(resolve => {
    let child;
    try { child = spawnFn(cmd, args, { stdio: 'ignore', detached: true }); } catch { return resolve(false); }
    child.once('error', () => resolve(false));
    child.once('spawn', () => { child.unref(); resolve(true); });
  });
}
