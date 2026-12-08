import { Box, Text, useInput } from 'ink';
import React, { useMemo, useState } from 'react';
import { NUMBER_KINDS, type NumberKind } from '../../types/NumberFormat';
import type { DefaultPaddingSide, Settings } from '../../types/Settings';
import { COLOR_MAP, getColorDisplayName } from '../../utils/colors';
import { GRADIENT_PRESET_NAMES } from '../../utils/gradient';
import { getNextNumberStyle } from '../../utils/number-format';

export interface GlobalOverridesMenuProps {
  settings: Settings;
  onUpdate: (settings: Settings) => void;
  onBack: () => void;
}

export const GlobalOverridesMenu: React.FC<GlobalOverridesMenuProps> = ({
  settings,
  onUpdate,
  onBack,
}) => {
  const [cursor, setCursor] = useState(0);
  const [editing, setEditing] = useState<'padding' | 'separator' | null>(null);
  const [buffer, setBuffer] = useState('');
  const [numberFormatIdx, setNumberFormatIdx] = useState(0);

  const fgColors = useMemo(
    () => [
      'none',
      ...COLOR_MAP.filter((c) => !c.isBackground).map((c) => c.name),
      ...GRADIENT_PRESET_NAMES.map((g) => `gradient:${g}`),
    ],
    [],
  );
  const bgColors = useMemo(
    () => ['none', ...COLOR_MAP.filter((c) => c.isBackground).map((c) => c.name)],
    [],
  );
  const paddingSides: DefaultPaddingSide[] = ['both', 'left', 'right'];

  const rows = [
    { label: 'Default Padding', value: settings.defaultPadding ? `"${settings.defaultPadding}"` : '(none)' },
    { label: 'Padding Side', value: settings.defaultPaddingSide },
    { label: 'Default Separator', value: settings.defaultSeparator ? `"${settings.defaultSeparator}"` : '(none — uses manual separators)' },
    { label: 'Inherit Separator Colors', value: settings.inheritSeparatorColors ? 'ON' : 'OFF' },
    { label: 'Global Bold', value: settings.globalBold ? 'ON' : 'OFF' },
    { label: 'Minimalist Mode', value: settings.minimalistMode ? 'ON' : 'OFF' },
    { label: 'Override Foreground', value: getColorDisplayName(settings.overrideForegroundColor) },
    { label: 'Override Background', value: getColorDisplayName(settings.overrideBackgroundColor) },
    {
      label: `Global Number Format (${NUMBER_KINDS[numberFormatIdx]})`,
      value: settings.numberFormat?.[NUMBER_KINDS[numberFormatIdx]]?.style ?? 'default',
    },
  ];

  useInput((input, key) => {
    if (editing) {
      if (key.escape) {
        setEditing(null);
        return;
      }
      if (key.return) {
        if (editing === 'padding') {
          onUpdate({ ...settings, defaultPadding: buffer || undefined });
        } else {
          onUpdate({ ...settings, defaultSeparator: buffer || undefined });
        }
        setEditing(null);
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
    } else if (key.return && (cursor === 0 || cursor === 2)) {
      if (cursor === 0) {
        setBuffer(settings.defaultPadding ?? '');
        setEditing('padding');
      } else {
        setBuffer(settings.defaultSeparator ?? '');
        setEditing('separator');
      }
    } else if (key.leftArrow || key.rightArrow || input === ' ') {
      const dir = key.leftArrow ? -1 : 1;
      if (cursor === 1) {
        const idx = paddingSides.indexOf(settings.defaultPaddingSide);
        onUpdate({
          ...settings,
          defaultPaddingSide: paddingSides[(idx + dir + paddingSides.length) % paddingSides.length],
        });
      } else if (cursor === 3) {
        onUpdate({ ...settings, inheritSeparatorColors: !settings.inheritSeparatorColors });
      } else if (cursor === 4) {
        onUpdate({ ...settings, globalBold: !settings.globalBold });
      } else if (cursor === 5) {
        onUpdate({ ...settings, minimalistMode: !settings.minimalistMode });
      } else if (cursor === 6) {
        const cur = settings.overrideForegroundColor ?? 'none';
        const idx = Math.max(0, fgColors.indexOf(cur));
        const next = fgColors[(idx + dir + fgColors.length) % fgColors.length];
        onUpdate({ ...settings, overrideForegroundColor: next === 'none' ? undefined : next });
      } else if (cursor === 7) {
        const cur = settings.overrideBackgroundColor ?? 'none';
        const idx = Math.max(0, bgColors.indexOf(cur));
        const next = bgColors[(idx + dir + bgColors.length) % bgColors.length];
        onUpdate({ ...settings, overrideBackgroundColor: next === 'none' ? undefined : next });
      } else if (cursor === 8) {
        if (input === ' ') {
          const kind: NumberKind = NUMBER_KINDS[numberFormatIdx];
          const nextStyle = getNextNumberStyle(settings.numberFormat?.[kind]?.style);
          const nextGlobal = { ...(settings.numberFormat ?? {}) };
          if (nextStyle) nextGlobal[kind] = { ...(nextGlobal[kind] ?? {}), style: nextStyle };
          else delete nextGlobal[kind];
          onUpdate({
            ...settings,
            numberFormat: Object.keys(nextGlobal).length ? nextGlobal : undefined,
          });
        } else {
          setNumberFormatIdx((i) => (i + dir + NUMBER_KINDS.length) % NUMBER_KINDS.length);
        }
      }
    }
  });

  if (editing) {
    return (
      <Box flexDirection='column'>
        <Text bold>{editing === 'padding' ? 'Edit Default Padding' : 'Edit Default Separator'}</Text>
        <Box marginTop={1}>
          <Text color='cyan'>{`"${buffer}"▏`}</Text>
        </Box>
        <Box marginTop={1}>
          <Text dimColor>Enter save (empty clears), ESC cancel</Text>
        </Box>
      </Box>
    );
  }

  return (
    <Box flexDirection='column'>
      <Text bold>Global Overrides</Text>
      <Text dimColor>↑↓ select, ←→/Space toggle or cycle, Enter edit text, ESC back</Text>
      <Box flexDirection='column' marginTop={1}>
        {rows.map((r, i) => {
          const active = i === cursor;
          return (
            <Text key={r.label} color={active ? 'cyan' : undefined} bold={active}>
              {active ? '▶ ' : '  '}
              {`${r.label}: `}
              <Text color={active ? 'yellow' : 'white'}>{r.value}</Text>
            </Text>
          );
        })}
      </Box>
    </Box>
  );
};
