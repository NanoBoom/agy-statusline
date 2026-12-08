export function makeEmptyUsageProgressBar(width = 16): string {
  return '░'.repeat(Math.max(0, width));
}

export function makeEmptySliderBar(width = 10): string {
  return '─'.repeat(Math.max(0, width));
}

export function makeEmptyLineProgressBar(width = 10): string {
  return '─'.repeat(Math.max(0, width));
}

export function makeEmptyFineProgressBar(width = 15): string {
  return '·'.repeat(Math.max(0, width));
}

export function makeUsageProgressBar(percentage: number, width = 16): string {
  const clamped = Math.min(100, Math.max(0, percentage));
  const filled = Math.round((clamped / 100) * width);
  return '█'.repeat(filled) + '░'.repeat(Math.max(0, width - filled));
}

export function makeSliderBar(percentage: number, width = 10): string {
  const clamped = Math.min(100, Math.max(0, percentage));
  const pos = Math.min(width - 1, Math.round((clamped / 100) * (width - 1)));
  return '━'.repeat(pos) + '●' + '─'.repeat(Math.max(0, width - 1 - pos));
}

export function makeLineProgressBar(percentage: number, width = 10): string {
  const clamped = Math.min(100, Math.max(0, percentage));
  const filled = Math.round((clamped / 100) * width);
  if (filled >= width) return '━'.repeat(width);
  if (filled <= 0) return '─'.repeat(width);
  return '━'.repeat(filled - 1) + '╸' + '─'.repeat(width - filled);
}

export function makeFineProgressBar(percentage: number, width = 15): string {
  const clamped = Math.min(100, Math.max(0, percentage));
  const scaled = (clamped * width) / 100;
  const full = Math.floor(scaled);
  const rem = (scaled - full) * 100;
  let out = '';
  for (let i = 0; i < width; i++) {
    if (i < full) {
      out += '█';
    } else if (i === full) {
      if (rem >= 75) out += '▓';
      else if (rem >= 50) out += '▒';
      else if (rem >= 25) out += '░';
      else out += '·';
    } else {
      out += '·';
    }
  }
  return out;
}
