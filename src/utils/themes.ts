export interface PowerlineThemeLevel {
  fg: string[];
  bg: string[];
}

export interface PowerlineTheme {
  name: string;
  description: string;
  1?: PowerlineThemeLevel;
  2?: PowerlineThemeLevel;
  3?: PowerlineThemeLevel;
}

const a = (s: string) => s.split(' ').map((n) => `ansi256:${n}`);
const h = (s: string) => s.split(' ').map((x) => `hex:${x}`);
const t = (
  name: string,
  description: string,
  fg1: string,
  bg1: string,
  fg2: string,
  bg2: string,
  fg3: string,
  bg3: string,
): PowerlineTheme => ({
  name,
  description,
  1: { fg: fg1.split(' '), bg: bg1.split(' ') },
  2: { fg: a(fg2), bg: a(bg2) },
  3: { fg: h(fg3), bg: h(bg3) },
});

// Built-in Powerline themes from ccstatusline v2.2.34 (MIT) plus agy-statusline native palettes
export const POWERLINE_THEMES: Record<string, PowerlineTheme> = {
  custom: { name: 'Custom', description: 'Uses individual widget colors' },
  nord: t('Nord', 'Arctic, north-bluish color palette',
    'black brightWhite brightWhite black black', 'bgBrightCyan bgBrightBlack bgBlue bgBrightYellow bgBrightGreen',
    '16 254 231 231 16', '73 239 25 96 152',
    '2E3440 D8DEE9 FDF6E3 2E3440 2E3440', '88C0D0 4C566A 5E81AC B48EAD A3BE8C'),
  'nord-aurora': t('Nord Aurora', 'Vibrant northern lights inspired palette',
    'brightWhite black black black black', 'bgRed bgBrightYellow bgBrightBlue bgGreen bgBrightMagenta',
    '231 16 231 16 16', '131 220 68 108 176',
    'ECEFF4 2E3440 FDF6E3 2E3440 2E3440', 'BF616A EBCB8B 5E81AC A3BE8C B48EAD'),
  monokai: t('Monokai', 'Vibrant dark editor theme',
    'black brightWhite black white black', 'bgBrightGreen bgBrightBlack bgBrightYellow bgMagenta bgBrightCyan',
    '235 255 235 16 235', '148 238 186 141 81',
    '272822 F8F8F2 272822 272822 272822', 'A6E22E 49483E E6DB74 AE81FF 66D9EF'),
  solarized: t('Solarized', 'Precision colors for machines and people',
    'brightWhite black brightWhite black black', 'bgBlue bgBrightYellow bgBrightBlack bgCyan bgBrightWhite',
    '231 234 254 16 234', '33 136 240 37 254',
    '073642 073642 FDF6E3 073642 073642', '268BD2 B58900 586E75 2AA198 EEE8D5'),
  minimal: t('Minimal', 'Clean grayscale contrast',
    'brightWhite black white black black', 'bgBrightBlack bgBrightWhite bgBlack bgWhite bgBrightWhite',
    '255 232 255 232 252', '240 251 233 248 236',
    'FFFFFF 1C1C1C FFFFFF 1C1C1C E4E4E4', '585858 D0D0D0 1A1A1A A8A8A8 303030'),
  dracula: t('Dracula', 'Dark vampire theme with purple and pink accents',
    'brightWhite black brightWhite black white', 'bgMagenta bgBrightWhite bgRed bgBrightCyan bgBrightBlack',
    '235 235 235 235 231', '141 253 204 117 236',
    '282A36 282A36 282A36 282A36 F8F8F2', 'BD93F9 F8F8F2 FF5555 8BE9FD 44475A'),
  catppuccin: t('Catppuccin', 'Soothing pastel theme',
    'black brightWhite black brightWhite black', 'bgBrightMagenta bgBrightBlack bgBrightGreen bgBlue bgBrightYellow',
    '235 255 235 235 235', '176 238 150 210 111',
    '1E1E2E CDD6F4 1E1E2E 1E1E2E CDD6F4', 'CBA6F7 45475A A6E3A1 F38BA8 585B70'),
  gruvbox: t('Gruvbox', 'Retro groove warm colors',
    'brightWhite black black brightWhite black', 'bgRed bgBrightYellow bgBrightWhite bgBlue bgBrightGreen',
    '16 235 235 16 235', '167 214 246 109 142',
    'EBDBB2 282828 282828 FDF6E3 282828', 'CC241D FABD2F A89984 458588 98971A'),
  onedark: t('One Dark', 'Atom One Dark inspired palette',
    'black brightWhite black brightWhite black', 'bgBrightBlue bgBrightBlack bgBrightGreen bgRed bgBrightYellow',
    '235 251 235 16 235', '75 237 114 204 180',
    '282C34 ABB2BF 282C34 282C34 282C34', '61AFEF 3E4452 98C379 E06C75 E5C07B'),
  tokyonight: t('Tokyo Night', 'Dark blue-purple night palette',
    'brightWhite black brightWhite black black', 'bgBlue bgBrightWhite bgMagenta bgBrightYellow bgBrightCyan',
    '16 234 16 234 234', '111 248 176 221 80',
    '1A1B26 1A1B26 1A1B26 1A1B26 1A1B26', '7AA2F7 D5D6DB BB9AF7 E0AF68 7DCFFF'),
  ocean: t('Ocean', 'Deep ocean blue-slate gradient',
    'brightWhite brightWhite brightWhite brightWhite', 'bgBlue bgCyan bgBrightBlue bgBrightBlack',
    '231 231 231 231', '24 30 25 60',
    'F8FAFC F8FAFC F8FAFC F8FAFC', '234963 285969 305575 434E75'),
  forest: t('Forest', 'Deep forest emerald-pine tones',
    'brightWhite brightWhite brightWhite brightWhite', 'bgGreen bgBrightBlack bgCyan bgBlue',
    '231 231 231 231', '23 29 65 24',
    'F8FAFC F8FAFC F8FAFC F8FAFC', '294A40 36563E 405A35 345254'),
  dusk: t('Dusk', 'Twilight plum and slate hues',
    'brightWhite brightWhite brightWhite brightWhite', 'bgMagenta bgRed bgBlue bgBrightBlack',
    '231 231 231 231', '53 95 60 24',
    'F8FAFC F8FAFC F8FAFC F8FAFC', '503752 634154 514666 384D65'),
};
