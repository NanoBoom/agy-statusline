import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

export interface PowerlineFontStatus {
  installed: boolean;
  checkedSymbol: string;
}

const FONT_PATTERNS = [
  /powerline/i,
  /nerd/i,
  /meslo/i,
  /fira.*code/i,
  /jetbrains.*mono/i,
  /cascadia/i,
  /hack/i,
  /source.*code.*pro/i,
];

export function checkPowerlineFonts(): PowerlineFontStatus {
  const checkedSymbol = '\uE0B0';
  try {
    const platform = os.platform();
    let fontDirs: string[] = [];
    if (platform === 'darwin') {
      fontDirs = [
        path.join(os.homedir(), 'Library', 'Fonts'),
        '/Library/Fonts',
      ];
    } else if (platform === 'linux') {
      fontDirs = [
        path.join(os.homedir(), '.local', 'share', 'fonts'),
        path.join(os.homedir(), '.fonts'),
        '/usr/share/fonts',
        '/usr/local/share/fonts',
      ];
    } else if (platform === 'win32') {
      fontDirs = [
        path.join(os.homedir(), 'AppData', 'Local', 'Microsoft', 'Windows', 'Fonts'),
        'C:\\Windows\\Fonts',
      ];
    }

    for (const dir of fontDirs) {
      if (!fs.existsSync(dir)) continue;
      try {
        const files = fs.readdirSync(dir);
        for (const file of files) {
          if (FONT_PATTERNS.some((re) => re.test(file))) {
            return { installed: true, checkedSymbol };
          }
        }
      } catch {
        // ignore unreadable directories
      }
    }
  } catch {
    // ignore
  }
  return { installed: false, checkedSymbol };
}
