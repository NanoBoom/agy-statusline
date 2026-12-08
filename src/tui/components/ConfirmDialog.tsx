import { Box, Text, useInput } from 'ink';
import React, { useState } from 'react';

export interface ConfirmDialogProps {
  message: string;
  onConfirm: () => void;
  onCancel: () => void;
  inline?: boolean;
}

export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  message,
  onConfirm,
  onCancel,
  inline = false,
}) => {
  const [choice, setChoice] = useState<'yes' | 'no'>('no');

  useInput((input, key) => {
    if (key.leftArrow || key.rightArrow || key.upArrow || key.downArrow) {
      setChoice((c) => (c === 'yes' ? 'no' : 'yes'));
    } else if (input === 'y' || input === 'Y') {
      onConfirm();
    } else if (input === 'n' || input === 'N' || key.escape) {
      onCancel();
    } else if (key.return) {
      if (choice === 'yes') onConfirm();
      else onCancel();
    }
  });

  return (
    <Box flexDirection='column' marginTop={inline ? 0 : 1}>
      <Text color='yellow'>{message}</Text>
      <Box marginTop={1} gap={3}>
        <Text color={choice === 'yes' ? 'green' : undefined} bold={choice === 'yes'}>
          {choice === 'yes' ? '▶ [Yes (y)]' : '  [Yes (y)]'}
        </Text>
        <Text color={choice === 'no' ? 'red' : undefined} bold={choice === 'no'}>
          {choice === 'no' ? '▶ [No (n)]' : '  [No (n)]'}
        </Text>
      </Box>
    </Box>
  );
};
