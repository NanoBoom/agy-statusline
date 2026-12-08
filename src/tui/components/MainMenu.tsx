import { Box, Text } from 'ink';
import React from 'react';
import type { Settings } from '../../types/Settings';
import { applyLineGradient } from '../../utils/ansi';
import { parseGradientSpec } from '../../utils/gradient';
import { List, type ListEntry } from './List';

export type MainMenuOption =
  | 'lines'
  | 'colors'
  | 'powerline'
  | 'terminalConfig'
  | 'globalOverrides'
  | 'install'
  | 'exportConfig'
  | 'importConfig'
  | 'save'
  | 'exit';

export interface MainMenuProps {
  version: string;
  hasChanges: boolean;
  isInstalled: boolean;
  settings: Settings;
  initialSelection?: number;
  onSelect: (option: MainMenuOption) => void;
  onSelectionChange?: (index: number) => void;
}

const BANNER_LINES = [
  '  __ _  __ _ _   _        ___| |_ __ _| |_ _   _ ___| (_)_ __   ___ ',
  " / _` |/ _` | | | |_____ / __| __/ _` | __| | | / __| | | '_ \\ / _ \\",
  '| (_| | (_| | |_| |_____|\\__ \\ || (_| | |_| |_| \\__ \\ | | | | |  __/',
  ' \\__,_|\\__, |\\__, |      |___/\\__\\__,_|\\__|\\__,_|___/_|_|_| |_|\\___|',
  '       |___/ |___/                                                   ',
];

export const MainMenu: React.FC<MainMenuProps> = ({
  version,
  hasChanges,
  isInstalled,
  settings,
  initialSelection = 0,
  onSelect,
  onSelectionChange,
}) => {
  const stops = parseGradientSpec('gradient:vice');
  const banner = BANNER_LINES.map((l) =>
    stops && settings.colorLevel >= 2 ? applyLineGradient(l, stops, settings.colorLevel === 3 ? 'truecolor' : 'ansi256') : l,
  );

  const items: ListEntry<MainMenuOption>[] = [
    {
      label: 'Edit Lines',
      value: 'lines',
      description: 'Add, remove, reorder, and customize Antigravity widgets across lines',
    },
    {
      label: 'Edit Colors',
      value: 'colors',
      description: 'Configure foreground, background, gradients, bold, and dim per widget',
    },
    {
      label: 'Powerline Setup',
      value: 'powerline',
      sublabel: settings.powerline.enabled ? `(ON · ${settings.powerline.theme ?? 'custom'})` : '(OFF)',
      description: 'Configure Powerline arrows, caps, auto-align, and 14 built-in themes',
    },
    {
      label: 'Terminal & Antigravity Options',
      value: 'terminalConfig',
      description: 'Color level (16/256/TrueColor), cache TTLs, and Antigravity statusLine flags',
    },
    {
      label: 'Global Overrides',
      value: 'globalOverrides',
      description: 'Default separator, padding, global bold, minimalist mode, and color overrides',
    },
    {
      label: isInstalled ? 'Manage Antigravity CLI Install' : 'Install to Antigravity CLI',
      value: 'install',
      sublabel: isInstalled ? '(installed)' : '(not installed)',
      description: 'Configure ~/.gemini/antigravity-cli/settings.json statusLine hook',
    },
    {
      label: 'Export Config',
      value: 'exportConfig',
      description: 'Save a portable backup copy of your statusline configuration',
    },
    {
      label: 'Import Config',
      value: 'importConfig',
      description: 'Import from ccstatusline settings.json or another agy-statusline config',
    },
    {
      label: hasChanges ? 'Save & Exit *' : 'Save & Exit',
      value: 'save',
      description: 'Write configuration to disk and exit',
    },
    {
      label: hasChanges ? 'Exit without saving' : 'Exit',
      value: 'exit',
      description: 'Close editor without writing unsaved changes',
    },
  ];

  return (
    <Box flexDirection='column'>
      {banner.map((line, i) => (
        <Text key={i}>{line}</Text>
      ))}
      <Box marginBottom={1}>
        <Text dimColor>{`  Antigravity CLI Status Line Configurator · v${version}`}</Text>
      </Box>
      <List
        items={items}
        initialSelection={initialSelection}
        onSelect={(v) => {
          if (v !== 'back') onSelect(v);
        }}
        onSelectionChange={(_, idx) => onSelectionChange?.(idx)}
        color='cyan'
      />
    </Box>
  );
};
