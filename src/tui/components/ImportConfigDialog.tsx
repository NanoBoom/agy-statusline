import { Box, Text, useInput } from 'ink';
import React, { useState } from 'react';
import { validateImportFile, type ImportResult } from '../../utils/config';

export interface ImportConfigDialogProps {
  onLoaded: (result: ImportResult) => void;
  onCancel: () => void;
}

export const ImportConfigDialog: React.FC<ImportConfigDialogProps> = ({
  onLoaded,
  onCancel,
}) => {
  const [filePath, setFilePath] = useState('~/.config/ccstatusline/settings.json');
  const [error, setError] = useState<string | null>(null);

  useInput((input, key) => {
    if (key.escape) {
      onCancel();
    } else if (key.return) {
      try {
        const res = validateImportFile(filePath.trim());
        onLoaded(res);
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
      <Text bold>Import ccstatusline / agy-statusline Configuration</Text>
      <Text dimColor>Enter source settings.json path:</Text>
      <Box marginTop={1}>
        <Text color='cyan'>{`${filePath}▏`}</Text>
      </Box>
      {error && (
        <Box marginTop={1}>
          <Text color='red'>{error}</Text>
        </Box>
      )}
      <Box marginTop={1}>
        <Text dimColor>Enter preview import, ESC cancel</Text>
      </Box>
    </Box>
  );
};
