import { Box, Text, useInput } from 'ink';
import React, { useMemo, useState } from 'react';
import type { Settings } from '../../types/Settings';
import { checkPowerlineFonts } from '../../utils/powerline';
import { List, type ListEntry } from './List';
import { PowerlineSeparatorEditor } from './PowerlineSeparatorEditor';
import { PowerlineThemeSelector } from './PowerlineThemeSelector';

export interface PowerlineSetupProps {
  settings: Settings;
  onUpdate: (settings: Settings) => void;
  onBack: () => void;
}

export const PowerlineSetup: React.FC<PowerlineSetupProps> = ({
  settings,
  onUpdate,
  onBack,
}) => {
  const [subscreen, setSubscreen] = useState<'menu' | 'themes' | 'separators'>('menu');
  const fontStatus = useMemo(() => checkPowerlineFonts(), []);
  const pl = settings.powerline;

  useInput((input, key) => {
    if (subscreen !== 'menu') return;
    if (key.escape) {
      onBack();
    } else if (input === 't') {
      const enabled = !pl.enabled;
      onUpdate({
        ...settings,
        powerline: {
          ...pl,
          enabled,
          theme: pl.theme ?? (enabled ? 'nord-aurora' : undefined),
        },
      });
    } else if (input === 'a' && pl.enabled) {
      onUpdate({
        ...settings,
        powerline: { ...pl, autoAlign: !pl.autoAlign },
      });
    } else if (input === 'c' && pl.enabled) {
      onUpdate({
        ...settings,
        powerline: { ...pl, continueThemeAcrossLines: !pl.continueThemeAcrossLines },
      });
    }
  });

  if (subscreen === 'themes') {
    return (
      <PowerlineThemeSelector
        settings={settings}
        onUpdate={onUpdate}
        onBack={() => setSubscreen('menu')}
      />
    );
  }

  if (subscreen === 'separators') {
    return (
      <PowerlineSeparatorEditor
        settings={settings}
        onUpdate={onUpdate}
        onBack={() => setSubscreen('menu')}
      />
    );
  }

  const menuItems: ListEntry<'themes' | 'separators'>[] = [
    {
      label: 'Select Powerline Theme',
      value: 'themes',
      sublabel: `(${pl.theme ?? 'custom'})`,
      description: 'Choose from 14 built-in themes (Nord, Catppuccin, Dracula, Tokyo Night, Ocean, ...)',
    },
    {
      label: 'Configure Separators & Caps',
      value: 'separators',
      description: 'Set Powerline separator glyphs, background inversion, startCaps, and endCaps',
    },
  ];

  return (
    <Box flexDirection='column'>
      <Text bold>Powerline Setup</Text>
      <Box marginTop={1} flexDirection='column'>
        <Text>
          {'  Font Status: '}
          {fontStatus.installed ? (
            <Text color='green'>✓ Powerline / Nerd Font detected</Text>
          ) : (
            <Text color='yellow'>✗ No Powerline font detected (install a Nerd Font for arrows)</Text>
          )}
        </Text>
        <Text>
          {'  Powerline Mode: '}
          <Text color={pl.enabled ? 'green' : 'red'}>{pl.enabled ? '✓ Enabled' : '✗ Disabled'}</Text>
          <Text dimColor>  (t to toggle)</Text>
        </Text>
        {pl.enabled && (
          <>
            <Text>
              {'  Auto Align Columns: '}
              <Text color={pl.autoAlign ? 'green' : 'red'}>{pl.autoAlign ? '✓ Enabled' : '✗ Disabled'}</Text>
              <Text dimColor>  (a to toggle)</Text>
            </Text>
            <Text>
              {'  Continue Theme Across Lines: '}
              <Text color={pl.continueThemeAcrossLines ? 'green' : 'red'}>
                {pl.continueThemeAcrossLines ? '✓ Enabled' : '✗ Disabled'}
              </Text>
              <Text dimColor>  (c to toggle)</Text>
            </Text>
          </>
        )}
      </Box>

      <List
        marginTop={1}
        items={menuItems}
        showBackButton={true}
        onSelect={(v) => {
          if (v === 'back') onBack();
          else setSubscreen(v);
        }}
        color='cyan'
      />
    </Box>
  );
};
