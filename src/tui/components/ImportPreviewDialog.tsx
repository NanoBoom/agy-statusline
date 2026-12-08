import { Box, Text, useInput } from 'ink';
import React, { useState } from 'react';
import type { ImportResult } from '../../utils/config';

export interface ImportPreviewDialogProps {
  result: ImportResult;
  onApply: (mode: 'replace' | 'merge') => void;
  onCancel: () => void;
}

export const ImportPreviewDialog: React.FC<ImportPreviewDialogProps> = ({
  result,
  onApply,
  onCancel,
}) => {
  const [mode, setMode] = useState<'replace' | 'merge'>('replace');

  useInput((input, key) => {
    if (key.escape) {
      onCancel();
    } else if (key.leftArrow || key.rightArrow || key.tab) {
      setMode((m) => (m === 'replace' ? 'merge' : 'replace'));
    } else if (input === 'r') {
      onApply('replace');
    } else if (input === 'm') {
      onApply('merge');
    } else if (key.return) {
      onApply(mode);
    }
  });

  return (
    <Box flexDirection='column'>
      <Text bold>
        {`Import Preview — Kept ${result.kept.length} items, ${result.warnings.length} warnings`}
      </Text>
      {result.warnings.length > 0 && (
        <Box flexDirection='column' marginTop={1}>
          {result.warnings.slice(0, 8).map((w, i) => (
            <Text key={i} color='yellow'>{`  ⚠ ${w}`}</Text>
          ))}
          {result.warnings.length > 8 && (
            <Text dimColor>{`  ... and ${result.warnings.length - 8} more warnings`}</Text>
          )}
        </Box>
      )}
      <Box marginTop={1} gap={3}>
        <Text color={mode === 'replace' ? 'cyan' : undefined} bold={mode === 'replace'}>
          {mode === 'replace' ? '▶ [Replace config (r)]' : '  [Replace config (r)]'}
        </Text>
        <Text color={mode === 'merge' ? 'cyan' : undefined} bold={mode === 'merge'}>
          {mode === 'merge' ? '▶ [Merge lines (m)]' : '  [Merge lines (m)]'}
        </Text>
      </Box>
      <Box marginTop={1}>
        <Text dimColor>←→/Tab choose mode, Enter apply to draft (then Ctrl+S / Save & Exit), ESC cancel</Text>
      </Box>
    </Box>
  );
};
