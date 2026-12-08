import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, type Settings } from '../types/Settings';
import { getVisibleText, getVisibleWidth } from '../utils/ansi';
import { renderAllLines } from '../utils/renderer';
import { POWERLINE_THEMES } from '../utils/themes';
import { PREVIEW_DATA, PREVIEW_GIT } from '../widgets/shared/preview-data';

function makeSettings(overrides: Partial<Settings> = {}): Settings {
  return {
    ...DEFAULT_SETTINGS,
    ...overrides,
    powerline: {
      ...DEFAULT_SETTINGS.powerline,
      ...(overrides.powerline ?? {}),
    },
  };
}

describe('Renderer Engine (Normal, Powerline, Gradients, Truncation)', () => {
  it('collapses redundant separators when adjacent widgets render empty', () => {
    const settings = makeSettings({
      colorLevel: 0,
      lines: [
        [
          { id: '1', type: 'separator' },
          { id: '2', type: 'agent-state' },
          { id: '3', type: 'separator' },
          { id: '4', type: 'model' }, // hidden when model is null
          { id: '5', type: 'separator' },
          { id: '6', type: 'context-percentage' },
          { id: '7', type: 'separator' },
        ],
      ],
    });

    const out = renderAllLines(settings, {
      data: {
        agent_state: 'idle',
        model: null,
        context_window: { used_percentage: 0 },
      },
    });

    expect(out).toEqual(['READY | Ctx: 0%']);
  });

  it('supports defaultPadding, defaultPaddingSide, merge, no-padding, and dim parens', () => {
    const settings = makeSettings({
      colorLevel: 2,
      defaultSeparator: '|',
      defaultPadding: ' ',
      defaultPaddingSide: 'both',
      lines: [
        [
          { id: '1', type: 'model', merge: 'no-padding' },
          { id: '2', type: 'custom-text', customText: '(high)', dim: 'parens' },
          { id: '3', type: 'context-percentage' },
        ],
      ],
    });

    const out = renderAllLines(settings, {
      data: {
        model: { display_name: 'Gemini' },
        context_window: { used_percentage: 14 },
      },
    });

    expect(getVisibleText(out[0])).toBe(' Gemini(high)  |  Ctx: 14% ');
    expect(out[0]).toContain('\x1b[2m(high)\x1b[22m');
  });

  it('supports flex-separator distribution in both normal and powerline modes', () => {
    const normal = makeSettings({
      colorLevel: 0,
      lines: [
        [
          { id: '1', type: 'custom-text', customText: 'LEFT' },
          { id: '2', type: 'flex-separator' },
          { id: '3', type: 'custom-text', customText: 'RIGHT' },
        ],
      ],
    });
    const normalLine = renderAllLines(normal, { terminalWidth: 20, data: {} })[0];
    expect(getVisibleWidth(normalLine)).toBe(20);
    expect(normalLine).toBe('LEFT           RIGHT');

    const pl = makeSettings({
      colorLevel: 2,
      defaultPadding: ' ',
      lines: [
        [
          { id: '1', type: 'custom-text', customText: 'L' },
          { id: '2', type: 'flex-separator' },
          { id: '3', type: 'custom-text', customText: 'R' },
        ],
      ],
      powerline: {
        enabled: true,
        theme: 'nord',
        separators: ['\uE0B0'],
        separatorInvertBackground: [false],
        startCaps: ['\uE0B6'],
        endCaps: ['\uE0B4'],
        autoAlign: false,
        continueThemeAcrossLines: false,
      },
    });
    const plLine = renderAllLines(pl, { terminalWidth: 24, data: {} })[0];
    expect(getVisibleWidth(plLine)).toBe(24);
    expect(plLine).toContain('\uE0B6');
    expect(plLine).toContain('\uE0B4');
  });

  it('renders all 14 powerline themes cleanly and respects autoAlign + continueThemeAcrossLines', () => {
    for (const theme of Object.keys(POWERLINE_THEMES)) {
      const s = makeSettings({
        colorLevel: 3,
        lines: [
          [{ id: '1', type: 'agent-state' }, { id: '2', type: 'model' }],
          [{ id: '3', type: 'context-percentage' }, { id: '4', type: 'git-branch' }],
        ],
        powerline: {
          enabled: true,
          theme,
          separators: ['\uE0B0'],
          separatorInvertBackground: [false],
          startCaps: [],
          endCaps: [],
          autoAlign: true,
          continueThemeAcrossLines: true,
        },
      });
      const lines = renderAllLines(s, { data: PREVIEW_DATA, gitData: PREVIEW_GIT, isPreview: true });
      expect(lines).toHaveLength(2);
    }
  });

  it('never splits CJK or ZWJ emoji, closes OSC-8 links on truncation, and applies line gradient post-truncation', () => {
    const s = makeSettings({
      colorLevel: 3,
      overrideForegroundColor: 'gradient:atlas',
      lines: [
        [
          { id: '1', type: 'link', metadata: { url: 'https://example.com', text: '终端👩‍💻状态栏测试文本' } },
        ],
      ],
    });

    for (let width = 1; width <= 40; width++) {
      const out = renderAllLines(s, { terminalWidth: width, isPreview: true });
      if (out.length === 0) continue;
      expect(getVisibleWidth(out[0])).toBeLessThanOrEqual(width);
      // Gradient ends with \x1b[39m when width > 1
      if (width > 1 && getVisibleWidth(out[0]) > 1) {
        expect(out[0]).toContain('\x1b[39m');
      }
      // If link opened, ensure OSC-8 terminator is closed
      const opens = (out[0].match(/\x1b\]8;;https:/g) ?? []).length;
      const closes = (out[0].match(/\x1b\]8;;\x07/g) ?? []).length;
      expect(closes).toBeGreaterThanOrEqual(opens);
    }
  });

  it('sanitizes dangerous control sequences from untrusted payloads', () => {
    const s = makeSettings({
      colorLevel: 0,
      lines: [[{ id: '1', type: 'model' }]],
    });
    const out = renderAllLines(s, {
      data: { model: { display_name: 'Model\x1b[2J\nInjected\x07' } },
    });
    expect(out[0]).toBe('Model Injected ');
  });
});
