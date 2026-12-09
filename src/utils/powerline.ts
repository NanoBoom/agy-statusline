import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

export interface PowerlineFontStatus {
  installed: boolean;
  checkedSymbol: string;
}

const FONT_RE = /powerline|nerd|meslo|fira.*code|jetbrains.*mono|cascadia|hack|source.*code.*pro/i;

export function checkPowerlineFonts(): PowerlineFontStatus {
  const checkedSymbol = '\uE0B0';
  const home = os.homedir();
  const p = os.platform();
  const dirs =
    p === 'darwin' ? [path.join(home, 'Library/Fonts'), '/Library/Fonts'] :
    p === 'linux' ? [path.join(home, '.local/share/fonts'), path.join(home, '.fonts'), '/usr/share/fonts', '/usr/local/share/fonts'] :
    p === 'win32' ? [path.join(home, 'AppData/Local/Microsoft/Windows/Fonts'), 'C:\\Windows\\Fonts'] :
    [];

  for (const dir of dirs) {
    try {
      if (fs.readdirSync(dir).some((f) => FONT_RE.test(f))) return { installed: true, checkedSymbol };
    } catch { /* unreadable/missing */ }
  }
  return { installed: false, checkedSymbol };
}
