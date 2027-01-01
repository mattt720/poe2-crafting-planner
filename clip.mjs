// What he copied, read by the planner itself for the one click that asked, where Edge doesn't let its window read it. Nothing here runs by itself or looks twice.
import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { cached } from './prices.mjs';

const WITHIN = 5_000; // ms it gets
const PATIENT = 60_000; // and in the check, which can be on a PC that's busy with everything else
const LONGEST = 100_000; // letters. Anything that long is no item
/** It comes back as numbers, because a console turns an item's dashes into question marks. `Get-Clipboard` is the only thing in it that isn't plain PowerShell, so it runs where a PC only lets scripts do a little. */
const READS = `$ErrorActionPreference = 'Stop'; $text = Get-Clipboard -Raw; if ($text) { if ($text.Length -gt ${LONGEST}) { $text = $text.Substring(0, ${LONGEST}) }; ([int[]][char[]]$text) -join ' ' }`;

/** The text he copied, or nothing where it's a picture. `before` is what the check has PowerShell do first, so that it never reads the real one. A try has its own in a file (try.mjs). */
export const copied = (before = '') => (process.env.POE2_CRAFTER_NET && !before ? readFile(cached('copied.txt'), 'utf8') : new Promise((resolve, reject) => {
  execFile('powershell', ['-NoProfile', '-NonInteractive', '-Command', `${before}${READS}`], { timeout: before ? PATIENT : WITHIN, windowsHide: true, maxBuffer: 8 * LONGEST }, (e, out, wrong) => {
    if (e) { reject(new Error(e.killed ? `Windows took over ${WITHIN / 1000} s.` : wrong.trim().split(/\r?\n/)[0] || e.message.split('\n')[0])); return; }
    resolve((out.match(/\d+/g) ?? []).map((n) => String.fromCharCode(n)).join(''));
  });
}));
