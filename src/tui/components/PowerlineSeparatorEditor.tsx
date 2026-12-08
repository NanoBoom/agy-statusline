import { Box, Text, useInput } from 'ink';
import React, { useState } from 'react';
import type { Settings } from '../../types/Settings';

export interface PowerlineSeparatorEditorProps {
  settings: Settings;
  onUpdate: (settings: Settings) => void;
  onBack: () => void;
}

const SEPARATOR_PRESETS = ['\uE0B0', '\uE0B4', '\uE0B8', '\uE0BC', '|', '›'];
const START_CAP_PRESETS = ['', '\uE0B6', '\uE0BA', '\uE0BE', ''];
const END_CAP_PRESETS = ['', '\uE0B4', '\uE0B8', '\uE0BC', '\uE0B0'];

export const PowerlineSeparatorEditor: React.FC<PowerlineSeparatorEditorProps> = ({
  settings,
  onUpdate,
  onBack,
}) => {
  const pl = settings.powerline;
  const [cursor, setCursor] = useState(0);
  const [editingCustom, setEditingCustom] = useState(false);
  const [buffer, setBuffer] = useState(pl.separators[0] ?? '\uE0B0');

  const rows = [
    {
      label: 'Separator Glyph',
      value: pl.separators.join(', ') || '\uE0B0',
      hint: '←→ cycle preset, Enter custom glyph',
    },
    {
      label: 'Invert Separator Background',
      value: pl.separatorInvertBackground[0] ? 'ON' : 'OFF',
      hint: '←→ or Space toggle',
    },
    {
      label: 'Start Cap',
      value: pl.startCaps[0] || '(none)',
      hint: '←→ cycle cap preset',
    },
    {
      label: 'End Cap',
      value: pl.endCaps[0] || '(default separator)',
      hint: '←→ cycle cap preset',
    },
  ];

  useInput((input, key) => {
    if (editingCustom) {
      if (key.escape) {
        setEditingCustom(false);
        return;
      }
      if (key.return) {
        onUpdate({
          ...settings,
          powerline: { ...pl, separators: [buffer || '\uE0B0'] },
        });
        setEditingCustom(false);
        return;
      }
      if (key.backspace || key.delete) {
        setBuffer((b) => [...b].slice(0, -1).join(''));
        return;
      }
      if (!key.ctrl && !key.meta && input && !/[\x00-\x1f\x7f]/.test(input)) {
        setBuffer((b) => b + input);
      }
      return;
    }

    if (key.escape) {
      onBack();
    } else if (key.upArrow) {
      setCursor((c) => (c - 1 + rows.length) % rows.length);
    } else if (key.downArrow) {
      setCursor((c) => (c + 1) % rows.length);
    } else if (key.return && cursor === 0) {
      setBuffer(pl.separators[0] ?? '\uE0B0');
      setEditingCustom(true);
    } else if (key.leftArrow || key.rightArrow || input === ' ') {
      const dir = key.leftArrow ? -1 : 1;
      if (cursor === 0) {
        const cur = pl.separators[0] ?? '\uE0B0';
        const idx = Math.max(0, SEPARATOR_PRESETS.indexOf(cur));
        const next = SEPARATOR_PRESETS[(idx + dir + SEPARATOR_PRESETS.length) % SEPARATOR_PRESETS.length];
        onUpdate({ ...settings, powerline: { ...pl, separators: [next] } });
      } else if (cursor === 1) {
        onUpdate({
          ...settings,
          powerline: {
            ...pl,
            separatorInvertBackground: [!pl.separatorInvertBackground[0]],
          },
        });
      } else if (cursor === 2) {
        const cur = pl.startCaps[0] ?? '';
        const idx = Math.max(0, START_CAP_PRESETS.indexOf(cur));
        const next = START_CAP_PRESETS[(idx + dir + START_CAP_PRESETS.length) % START_CAP_PRESETS.length];
        onUpdate({
          ...settings,
          powerline: { ...pl, startCaps: next ? [next] : [] },
        });
      } else if (cursor === 3) {
        const cur = pl.endCaps[0] ?? '';
        const idx = Math.max(0, END_CAP_PRESETS.indexOf(cur));
        const next = END_CAP_PRESETS[(idx + dir + END_CAP_PRESETS.length) % END_CAP_PRESETS.length];
        onUpdate({
          ...settings,
          powerline: { ...pl, endCaps: next ? [next] : [] },
        });
      }
    }
  });

  if (editingCustom) {
    return (
      <Box flexDirection='column'>
        <Text bold>Enter Custom Powerline Separator Glyph</Text>
        <Box marginTop={1}>
          <Text color='cyan'>{`${buffer}▏`}</Text>
        </Box>
        <Box marginTop={1}>
          <Text dimColor>Enter save, ESC cancel</Text>
        </Box>
      </Box>
    );
  }

  return (
    <Box flexDirection='column'>
      <Text bold>Powerline Separators & Caps</Text>
      <Text dimColor>↑↓ select, ←→ cycle, Enter edit, ESC back</Text>
      <Box flexDirection='column' marginTop={1}>
        {rows.map((r, i) => {
          const active = i === cursor;
          return (
            <Text key={r.label} color={active ? 'cyan' : undefined} bold={active}>
              {active ? '▶ ' : '  '}
              {`${r.label}: ${r.value}`}
              {active ? <Text dimColor>{`  (${r.hint})`}</Text> : null}
            </Text>
          );
        })}
      </Box>
    </Box>
  );
};
