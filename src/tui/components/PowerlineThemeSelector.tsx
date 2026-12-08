import { Box, Text, useInput } from 'ink';
import React, { useState } from 'react';
import type { Settings } from '../../types/Settings';
import { getPowerlineThemeNames } from '../../utils/colors';
import { POWERLINE_THEMES } from '../../utils/themes';

export interface PowerlineThemeSelectorProps {
  settings: Settings;
  onUpdate: (settings: Settings) => void;
  onBack: () => void;
}

export const PowerlineThemeSelector: React.FC<PowerlineThemeSelectorProps> = ({
  settings,
  onUpdate,
  onBack,
}) => {
  const names = getPowerlineThemeNames();
  const [cursor, setCursor] = useState(() =>
    Math.max(0, names.indexOf(settings.powerline.theme ?? 'nord-aurora')),
  );

  useInput((_, key) => {
    if (key.escape) {
      onBack();
    } else if (key.upArrow) {
      const next = (cursor - 1 + names.length) % names.length;
      setCursor(next);
      onUpdate({ ...settings, powerline: { ...settings.powerline, theme: names[next] } });
    } else if (key.downArrow) {
      const next = (cursor + 1) % names.length;
      setCursor(next);
      onUpdate({ ...settings, powerline: { ...settings.powerline, theme: names[next] } });
    } else if (key.return) {
      onUpdate({ ...settings, powerline: { ...settings.powerline, theme: names[cursor] } });
      onBack();
    }
  });

  return (
    <Box flexDirection='column'>
      <Text bold>Select Powerline Theme (live preview above)</Text>
      <Text dimColor>↑↓ preview theme, Enter confirm, ESC back</Text>
      <Box flexDirection='column' marginTop={1}>
        {names.map((id, i) => {
          const theme = POWERLINE_THEMES[id];
          const active = i === cursor;
          return (
            <Text key={id} color={active ? 'cyan' : undefined} bold={active}>
              {active ? '▶ ' : '  '}
              {theme.name}
              <Text dimColor={!active}>{` — ${theme.description}`}</Text>
            </Text>
          );
        })}
      </Box>
    </Box>
  );
};
