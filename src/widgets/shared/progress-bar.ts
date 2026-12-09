const clamp = (p: number) => (p < 0 ? 0 : p > 100 ? 100 : p);

export const makeEmptyUsageProgressBar = (width = 16): string => '░'.repeat(Math.max(0, width));
export const makeEmptySliderBar = (width = 10): string => '─'.repeat(Math.max(0, width));
export const makeEmptyLineProgressBar = (width = 10): string => '─'.repeat(Math.max(0, width));
export const makeEmptyFineProgressBar = (width = 15): string => '·'.repeat(Math.max(0, width));

export function makeUsageProgressBar(percentage: number, width = 16): string {
  const filled = Math.round((clamp(percentage) / 100) * width);
  return '█'.repeat(filled) + '░'.repeat(Math.max(0, width - filled));
}

export function makeSliderBar(percentage: number, width = 10): string {
  const pos = Math.min(width - 1, Math.round((clamp(percentage) / 100) * (width - 1)));
  return '━'.repeat(pos) + '●' + '─'.repeat(Math.max(0, width - 1 - pos));
}

export function makeLineProgressBar(percentage: number, width = 10): string {
  const filled = Math.round((clamp(percentage) / 100) * width);
  if (filled >= width) return '━'.repeat(width);
  if (filled <= 0) return '─'.repeat(width);
  return '━'.repeat(filled - 1) + '╸' + '─'.repeat(width - filled);
}

export function makeFineProgressBar(percentage: number, width = 15): string {
  const scaled = (clamp(percentage) * width) / 100;
  const full = Math.floor(scaled);
  const rem = (scaled - full) * 100;
  let out = '█'.repeat(Math.min(full, width));
  if (full < width) {
    out += rem >= 75 ? '▓' : rem >= 50 ? '▒' : rem >= 25 ? '░' : '·';
    if (full + 1 < width) out += '·'.repeat(width - full - 1);
  }
  return out;
}
