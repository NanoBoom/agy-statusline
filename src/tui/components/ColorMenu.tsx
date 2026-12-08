import { Box, Text, useInput } from 'ink';
import React, { useMemo, useState } from 'react';
import type { Settings } from '../../types/Settings';
import type { WidgetItem } from '../../types/Widget';
import { COLOR_MAP, applyColors, getColorDisplayName } from '../../utils/colors';
import { GRADIENT_PRESET_NAMES } from '../../utils/gradient';
import { getWidget } from '../../widgets/registry';

export interface ColorMenuProps {
  widgets: WidgetItem[];
  lineNumber: number;
  settings: Settings;
  onUpdate: (widgets: WidgetItem[]) => void;
  onBack: () => void;
}

export const ColorMenu: React.FC<ColorMenuProps> = ({
  widgets,
  lineNumber,
  settings,
  onUpdate,
  onBack,
}) => {
  const [showSeparators, setShowSeparators] = useState(false);
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [editingBg, setEditingBg] = useState(false);
  const [inputMode, setInputMode] = useState<'hex' | 'ansi256' | 'gradient' | null>(null);
  const [buffer, setBuffer] = useState('');
  const [gradientIdx, setGradientIdx] = useState(0);

  const visibleItems = useMemo(
    () =>
      widgets
        .map((item, idx) => ({ item, idx }))
        .filter(({ item }) => {
          if (item.type === 'flex-separator') return false;
          if (item.type === 'separator') return showSeparators;
          const impl = getWidget(item.type);
          return impl ? impl.supportsColors(item) : true;
        }),
    [widgets, showSeparators],
  );

  const fgList = useMemo(
    () => ['none', ...COLOR_MAP.filter((c) => !c.isBackground).map((c) => c.name)],
    [],
  );
  const bgList = useMemo(
    () => ['none', ...COLOR_MAP.filter((c) => c.isBackground).map((c) => c.name)],
    [],
  );

  const activeEntry = visibleItems[Math.min(selectedIdx, Math.max(0, visibleItems.length - 1))];

  const updateActive = (patch: Partial<WidgetItem>) => {
    if (!activeEntry) return;
    onUpdate(
      widgets.map((w, i) => (i === activeEntry.idx ? { ...w, ...patch } : w)),
    );
  };

  useInput((input, key) => {
    if (inputMode === 'hex' || inputMode === 'ansi256') {
      if (key.escape) {
        setInputMode(null);
        setBuffer('');
        return;
      }
      if (key.return) {
        if (inputMode === 'hex' && /^[0-9a-fA-F]{6}$/.test(buffer)) {
          const val = `hex:${buffer.toUpperCase()}`;
          updateActive(editingBg ? { backgroundColor: val } : { color: val });
        } else if (inputMode === 'ansi256') {
          const n = Number.parseInt(buffer, 10);
          if (Number.isInteger(n) && n >= 0 && n <= 255) {
            const val = `ansi256:${n}`;
            updateActive(editingBg ? { backgroundColor: val } : { color: val });
          }
        }
        setInputMode(null);
        setBuffer('');
        return;
      }
      if (key.backspace || key.delete) {
        setBuffer((b) => b.slice(0, -1));
        return;
      }
      if (inputMode === 'hex' && /^[0-9a-fA-F]$/.test(input) && buffer.length < 6) {
        setBuffer((b) => b + input.toUpperCase());
      } else if (inputMode === 'ansi256' && /^\d$/.test(input) && buffer.length < 3) {
        setBuffer((b) => b + input);
      }
      return;
    }

    if (inputMode === 'gradient') {
      if (key.escape) {
        setInputMode(null);
        return;
      }
      if (key.upArrow) {
        setGradientIdx((i) => (i - 1 + GRADIENT_PRESET_NAMES.length) % GRADIENT_PRESET_NAMES.length);
      } else if (key.downArrow) {
        setGradientIdx((i) => (i + 1) % GRADIENT_PRESET_NAMES.length);
      } else if (key.return) {
        updateActive({ color: `gradient:${GRADIENT_PRESET_NAMES[gradientIdx]}` });
        setInputMode(null);
      }
      return;
    }

    if (key.escape) {
      onBack();
    } else if (key.upArrow && visibleItems.length > 0) {
      setSelectedIdx((i) => Math.max(0, i - 1));
    } else if (key.downArrow && visibleItems.length > 0) {
      setSelectedIdx((i) => Math.min(visibleItems.length - 1, i + 1));
    } else if ((key.leftArrow || key.rightArrow) && activeEntry) {
      const list = editingBg ? bgList : fgList;
      const cur = (editingBg ? activeEntry.item.backgroundColor : activeEntry.item.color) ?? 'none';
      const idx = list.indexOf(cur);
      const delta = key.rightArrow ? 1 : -1;
      const next = list[(Math.max(0, idx) + delta + list.length) % list.length];
      const val = next === 'none' ? undefined : next;
      updateActive(editingBg ? { backgroundColor: val } : { color: val });
    } else if (input === 'f') {
      setEditingBg((b) => !b);
    } else if (input === 'b' && activeEntry) {
      updateActive({ bold: !activeEntry.item.bold });
    } else if (input === 'd' && activeEntry) {
      const cur = activeEntry.item.dim;
      const next = cur === undefined || cur === false ? true : cur === true ? 'parens' : undefined;
      updateActive({ dim: next });
    } else if (input === 'r' && activeEntry) {
      updateActive({ color: undefined, backgroundColor: undefined, bold: undefined, dim: undefined });
    } else if (input === 'c') {
      onUpdate(
        widgets.map((w) => {
          const { color: _c, backgroundColor: _b, bold: _bo, dim: _d, ...rest } = w;
          return rest;
        }),
      );
    } else if (input === 's') {
      setShowSeparators((s) => !s);
    } else if (input === '#' && activeEntry && settings.colorLevel >= 2) {
      setBuffer('');
      setInputMode('hex');
    } else if (input === 'a' && activeEntry && settings.colorLevel >= 2) {
      setBuffer('');
      setInputMode('ansi256');
    } else if (input === 'g' && activeEntry && !editingBg && settings.colorLevel >= 2) {
      setInputMode('gradient');
    }
  });

  if (inputMode === 'hex' || inputMode === 'ansi256') {
    return (
      <Box flexDirection='column'>
        <Text bold>
          {inputMode === 'hex' ? 'Enter 6-digit Hex Color (RRGGBB)' : 'Enter ANSI-256 Color Code (0-255)'}
        </Text>
        <Box marginTop={1}>
          <Text color='cyan'>{`${inputMode === 'hex' ? '#' : 'ansi256:'}${buffer}▏`}</Text>
        </Box>
        <Box marginTop={1}>
          <Text dimColor>Enter apply, ESC cancel</Text>
        </Box>
      </Box>
    );
  }

  if (inputMode === 'gradient') {
    return (
      <Box flexDirection='column'>
        <Text bold>Select Foreground Gradient Preset</Text>
        <Text dimColor>↑↓ select, Enter apply, ESC cancel</Text>
        <Box flexDirection='column' marginTop={1}>
          {GRADIENT_PRESET_NAMES.map((name, i) => {
            const active = i === gradientIdx;
            const sample = applyColors(name, `gradient:${name}`, undefined, false, settings.colorLevel === 3 ? 'truecolor' : 'ansi256');
            return (
              <Text key={name}>
                {active ? '▶ ' : '  '}
                {sample}
              </Text>
            );
          })}
        </Box>
      </Box>
    );
  }

  return (
    <Box flexDirection='column'>
      <Text bold>{`Edit Colors — Line ${lineNumber} (${editingBg ? 'Background' : 'Foreground'})`}</Text>
      <Text dimColor>
        ↑↓ widget, ←→ cycle color, (f) fg/bg, (b)old, (d)im, (a)nsi256, (#)hex, (g)radient, (r)eset, (c)lear all, (s)eparators, ESC back
      </Text>
      <Box flexDirection='column' marginTop={1}>
        {visibleItems.length === 0 ? (
          <Text dimColor>  (no colorable widgets on this line)</Text>
        ) : (
          visibleItems.map(({ item, idx }, i) => {
            const focused = i === Math.min(selectedIdx, visibleItems.length - 1);
            const name = getWidget(item.type)?.getDisplayName() ?? item.type;
            const fgLabel = getColorDisplayName(item.color ?? getWidget(item.type)?.getDefaultColor());
            const bgLabel = item.backgroundColor ? ` / bg:${getColorDisplayName(item.backgroundColor)}` : '';
            const mods = [
              item.bold ? 'bold' : '',
              item.dim === true ? 'dim' : item.dim === 'parens' ? 'dim:parens' : '',
            ]
              .filter(Boolean)
              .join(' ');
            return (
              <Text key={item.id || idx} color={focused ? 'cyan' : undefined} bold={focused}>
                {focused ? '▶ ' : '  '}
                {name}
                <Text dimColor={!focused}>{`  [fg:${fgLabel}${bgLabel}${mods ? ` ${mods}` : ''}]`}</Text>
              </Text>
            );
          })
        )}
      </Box>
    </Box>
  );
};
