import { Box, Text, useInput } from 'ink';
import React, { useState } from 'react';
import type { Settings } from '../../types/Settings';
import { exportConfig } from '../../utils/config';

export interface ExportConfigDialogProps {
  settings: Settings;
  onSuccess: (savedPath: string) => void;
  onCancel: () => void;
}

export const ExportConfigDialog: React.FC<ExportConfigDialogProps> = ({
  settings,
  onSuccess,
  onCancel,
}) => {
  const [filePath, setFilePath] = useState('~/agy-statusline-backup.json');
  const [error, setError] = useState<string | null>(null);

  useInput((input, key) => {
    if (key.escape) {
      onCancel();
    } else if (key.return) {
      try {
        const saved = exportConfig(filePath.trim(), settings);
        onSuccess(saved);
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      }
    } else if (key.backspace || key.delete) {
      setFilePath((p) => [...p].slice(0, -1).join(''));
      setError(null);
    } else if (!key.ctrl && !key.meta && input && !/[\x00-\x1f\x7f]/.test(input)) {
      setFilePath((p) => p + input);
      setError(null);
    }
  });

  return (
    <Box flexDirection='column'>
      <Text bold>Export Configuration</Text>
      <Text dimColor>Enter destination JSON file path:</Text>
      <Box marginTop={1}>
        <Text color='cyan'>{`${filePath}▏`}</Text>
      </Box>
      {error && (
        <Box marginTop={1}>
          <Text color='red'>{error}</Text>
        </Box>
      )}
      <Box marginTop={1}>
        <Text dimColor>Enter export, ESC cancel</Text>
      </Box>
    </Box>
  );
};
