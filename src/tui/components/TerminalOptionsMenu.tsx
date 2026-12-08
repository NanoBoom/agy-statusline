import { Box, Text, useInput } from 'ink';
import React, { useState } from 'react';
import type { ColorLevel } from '../../types/ColorLevel';
import type { Settings } from '../../types/Settings';
import {
  getAgyStatusLineConfig,
  isAgyInstalled,
  updateAgyStatusLineOptions,
} from '../../utils/agy-settings';

export interface TerminalOptionsMenuProps {
  settings: Settings;
  onUpdate: (settings: Settings) => void;
  onBack: () => void;
}

const COLOR_LEVELS: { value: ColorLevel; label: string }[] = [
  { value: 0, label: 'None (no ANSI colors)' },
  { value: 1, label: 'ANSI 16-color' },
  { value: 2, label: 'ANSI 256-color' },
  { value: 3, label: 'TrueColor (24-bit RGB)' },
];

export const TerminalOptionsMenu: React.FC<TerminalOptionsMenuProps> = ({
  settings,
  onUpdate,
  onBack,
}) => {
  const [cursor, setCursor] = useState(0);
  const [agyCfg, setAgyCfg] = useState(() => getAgyStatusLineConfig());
  const installed = isAgyInstalled();

  const rows = [
    {
      label: 'Color Level',
      value: COLOR_LEVELS.find((c) => c.value === settings.colorLevel)?.label ?? String(settings.colorLevel),
    },
    {
      label: 'Git Cache TTL (seconds)',
      value: String(settings.gitCacheTtlSeconds),
    },
    {
      label: 'Custom Command Cache TTL (seconds)',
      value: String(settings.customCommandCacheTtlSeconds),
    },
    ...(installed
      ? [
          {
            label: 'Antigravity statusLine.enabled',
            value: agyCfg?.enabled !== false ? 'true' : 'false',
          },
          {
            label: 'Antigravity statusLine.padding (blank lines above)',
            value: String(agyCfg?.padding ?? 0),
          },
          {
            label: 'Antigravity statusLine.stack_with_default',
            value: agyCfg?.stack_with_default ? 'true' : 'false',
          },
        ]
      : []),
  ];

  useInput((input, key) => {
    if (key.escape) {
      onBack();
    } else if (key.upArrow) {
      setCursor((c) => (c - 1 + rows.length) % rows.length);
    } else if (key.downArrow) {
      setCursor((c) => (c + 1) % rows.length);
    } else if (key.leftArrow || key.rightArrow || input === ' ') {
      const dir = key.leftArrow ? -1 : 1;
      if (cursor === 0) {
        const nextLevel = ((settings.colorLevel + dir + 4) % 4) as ColorLevel;
        onUpdate({ ...settings, colorLevel: nextLevel });
      } else if (cursor === 1) {
        const next = Math.max(0, Math.min(60, settings.gitCacheTtlSeconds + dir));
        onUpdate({ ...settings, gitCacheTtlSeconds: next });
      } else if (cursor === 2) {
        const next = Math.max(0, Math.min(60, settings.customCommandCacheTtlSeconds + dir));
        onUpdate({ ...settings, customCommandCacheTtlSeconds: next });
      } else if (installed && cursor === 3) {
        const next = !(agyCfg?.enabled !== false);
        updateAgyStatusLineOptions({ enabled: next });
        setAgyCfg(getAgyStatusLineConfig());
      } else if (installed && cursor === 4) {
        const next = Math.max(0, Math.min(10, (agyCfg?.padding ?? 0) + dir));
        updateAgyStatusLineOptions({ padding: next });
        setAgyCfg(getAgyStatusLineConfig());
      } else if (installed && cursor === 5) {
        const next = !Boolean(agyCfg?.stack_with_default);
        updateAgyStatusLineOptions({ stack_with_default: next });
        setAgyCfg(getAgyStatusLineConfig());
      }
    }
  });

  return (
    <Box flexDirection='column'>
      <Text bold>Terminal & Antigravity CLI Options</Text>
      <Text dimColor>↑↓ select, ←→ adjust, ESC back</Text>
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
      {!installed && (
        <Box marginTop={1}>
          <Text dimColor>Install to Antigravity CLI from the main menu to edit statusLine.padding / stack_with_default.</Text>
        </Box>
      )}
    </Box>
  );
};
