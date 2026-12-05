// Detecta si hay un juego o una aplicación a pantalla completa (o una presentación). Windows lo informa con
// SHQueryUserNotificationState, la misma señal que usa para silenciar sus notificaciones. Se consulta desde UN proceso de
// PowerShell que queda en espera (no se lanza uno nuevo cada vez) y escribe el estado cada 3 s; casi no gasta CPU.
import { spawn, type ChildProcess } from 'node:child_process';
import os from 'node:os';

// 2 = app a pantalla completa · 3 = juego Direct3D en exclusiva · 4 = modo presentación
const FULL = new Set([2, 3, 4]);
const SCRIPT = `
$ErrorActionPreference = 'SilentlyContinue'
Add-Type -TypeDefinition 'using System;using System.Runtime.InteropServices;public static class QN{[DllImport("shell32.dll")]public static extern int SHQueryUserNotificationState(out int s);}'
while ($true) { $s = 0; [void][QN]::SHQueryUserNotificationState([ref]$s); [Console]::Out.WriteLine($s); [Console]::Out.Flush(); Start-Sleep -Seconds 3 }
`;

export class FullscreenWatch {
  private proc?: ChildProcess;
  /** estado actual: true si hay algo a pantalla completa */
  active = false;
  /** true si es un juego Direct3D en exclusiva (lo que más compite por la GPU) */
  game = false;

  constructor(private onChange: (active: boolean, game: boolean) => void) {}

  start() {
    if (this.proc || process.platform !== 'win32') return;
    this.proc = spawn('powershell', ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', SCRIPT], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    this.proc.on('error', () => { this.proc = undefined; }); // sin PowerShell: simplemente no se detecta
    try { if (this.proc.pid) os.setPriority(this.proc.pid, os.constants.priority.PRIORITY_LOW); } catch { /* sin permisos */ }
    let buf = '';
    this.proc.stdout?.on('data', (d: Buffer) => {
      buf += d.toString();
      const lines = buf.split(/\r?\n/);
      buf = lines.pop() ?? '';
      const last = lines.filter(Boolean).pop();
      if (!last) return;
      const s = Number(last);
      const active = FULL.has(s), game = s === 3;
      if (active !== this.active || game !== this.game) { this.active = active; this.game = game; this.onChange(active, game); }
    });
    this.proc.on('exit', () => { this.proc = undefined; });
  }

  stop() { this.proc?.kill(); this.proc = undefined; if (this.active) { this.active = this.game = false; this.onChange(false, false); } }
}
