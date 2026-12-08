import { Box, Text, useInput } from 'ink';
import React from 'react';
import {
  buildStatusLineCommand,
  getAgySettingsPath,
  getAgyStatusLineConfig,
  installAgyStatusLine,
  isAgyInstalled,
  uninstallAgyStatusLine,
  updateAgyStatusLineOptions,
} from '../../utils/agy-settings';
import { List, type ListEntry } from './List';

export interface InstallMenuProps {
  binPath?: string;
  onFlash: (text: string, color?: 'green' | 'red' | 'yellow') => void;
  onStatusChanged: () => void;
  onBack: () => void;
}

export const InstallMenu: React.FC<InstallMenuProps> = ({
  binPath,
  onFlash,
  onStatusChanged,
  onBack,
}) => {
  const installed = isAgyInstalled();
  const existing = getAgyStatusLineConfig();
  const globalCmd = buildStatusLineCommand();
  const directCmd = buildStatusLineCommand(binPath);

  useInput((_, key) => {
    if (key.escape) onBack();
  });

  const items: ListEntry<string>[] = installed
    ? [
        {
          label: `Toggle enabled (currently ${existing?.enabled !== false ? 'ON' : 'OFF'})`,
          value: 'toggle-enabled',
        },
        {
          label: `Toggle stack_with_default (currently ${existing?.stack_with_default ? 'ON' : 'OFF'})`,
          value: 'toggle-stack',
        },
        {
          label: 'Reinstall with current binary path',
          value: 'install-direct',
          description: directCmd,
        },
        {
          label: 'Uninstall from Antigravity CLI',
          value: 'uninstall',
          description: `Removes statusLine from ${getAgySettingsPath()}`,
        },
      ]
    : [
        {
          label: 'Install using global command (agy-statusline render)',
          value: 'install-global',
          description: 'Recommended when installed globally via npm install -g',
        },
        {
          label: 'Install using current Node + script path',
          value: 'install-direct',
          description: directCmd,
        },
      ];

  return (
    <Box flexDirection='column'>
      <Text bold>Antigravity CLI Integration</Text>
      <Text dimColor>{`Target file: ${getAgySettingsPath()}`}</Text>
      {existing?.command && (
        <Box marginTop={1}>
          <Text color='yellow'>{`Current command: ${existing.command}`}</Text>
        </Box>
      )}
      <List
        marginTop={1}
        items={items}
        showBackButton={true}
        onSelect={(val) => {
          try {
            if (val === 'back') {
              onBack();
            } else if (val === 'install-global') {
              const p = installAgyStatusLine(globalCmd);
              onStatusChanged();
              onFlash(`Installed to ${p}`, 'green');
              onBack();
            } else if (val === 'install-direct') {
              const p = installAgyStatusLine(directCmd);
              onStatusChanged();
              onFlash(`Installed to ${p}`, 'green');
              onBack();
            } else if (val === 'toggle-enabled') {
              updateAgyStatusLineOptions({ enabled: !(existing?.enabled !== false) });
              onStatusChanged();
              onFlash('Updated statusLine.enabled', 'green');
            } else if (val === 'toggle-stack') {
              updateAgyStatusLineOptions({ stack_with_default: !Boolean(existing?.stack_with_default) });
              onStatusChanged();
              onFlash('Updated statusLine.stack_with_default', 'green');
            } else if (val === 'uninstall') {
              const p = uninstallAgyStatusLine();
              onStatusChanged();
              onFlash(`Removed statusLine from ${p}`, 'yellow');
              onBack();
            }
          } catch (err) {
            onFlash(err instanceof Error ? err.message : String(err), 'red');
          }
        }}
        color='cyan'
      />
    </Box>
  );
};
