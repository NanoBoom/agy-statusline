import { Box, Text, useInput } from 'ink';
import React, { useState } from 'react';
import type { WidgetItem } from '../../types/Widget';

export interface LabelEditorProps {
  item: WidgetItem;
  defaultLabel: string;
  onSave: (updated: WidgetItem) => void;
  onCancel: () => void;
}

export const LabelEditor: React.FC<LabelEditorProps> = ({
  item,
  defaultLabel,
  onSave,
  onCancel,
}) => {
  const [value, setValue] = useState(item.metadata?.label ?? defaultLabel);

  useInput((input, key) => {
    if (key.escape) {
      onCancel();
    } else if (key.return) {
      const meta = { ...(item.metadata ?? {}) };
      if (value === defaultLabel) {
        delete meta.label;
      } else {
        meta.label = value;
      }
      onSave({ ...item, metadata: meta });
    } else if (key.backspace || key.delete) {
      setValue((v) => [...v].slice(0, -1).join(''));
    } else if (input === 'r' && key.ctrl) {
      setValue(defaultLabel);
    } else if (!key.ctrl && !key.meta && input && !/[\x00-\x1f\x7f]/.test(input)) {
      setValue((v) => v + input);
    }
  });

  return (
    <Box flexDirection='column'>
      <Text bold>Edit Widget Label Prefix</Text>
      <Text dimColor>{`Default: "${defaultLabel}"`}</Text>
      <Box marginTop={1}>
        <Text color='cyan'>{`Label: "${value}"▏`}</Text>
      </Box>
      <Box marginTop={1}>
        <Text dimColor>Enter save, Ctrl+R reset to default, ESC cancel</Text>
      </Box>
    </Box>
  );
};
