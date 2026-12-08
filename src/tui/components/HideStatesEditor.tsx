import { Box, Text, useInput } from 'ink';
import React, { useState } from 'react';
import type { HideableState, WidgetItem } from '../../types/Widget';
import { parseHideStates, toggleHideState } from '../../widgets/shared/hideable';

export interface HideStatesEditorProps {
  item: WidgetItem;
  states: HideableState[];
  onSave: (updated: WidgetItem) => void;
  onCancel: () => void;
}

export const HideStatesEditor: React.FC<HideStatesEditorProps> = ({
  item,
  states,
  onSave,
  onCancel,
}) => {
  const [draft, setDraft] = useState<WidgetItem>(item);
  const [cursor, setCursor] = useState(0);
  const active = parseHideStates(draft, states);

  useInput((input, key) => {
    if (key.escape) {
      onCancel();
    } else if (key.return) {
      onSave(draft);
    } else if (key.upArrow) {
      setCursor((c) => Math.max(0, c - 1));
    } else if (key.downArrow) {
      setCursor((c) => Math.min(states.length - 1, c + 1));
    } else if (input === ' ') {
      const st = states[cursor];
      if (st) setDraft((prev) => toggleHideState(prev, st.key, states));
    }
  });

  return (
    <Box flexDirection='column'>
      <Text bold>Configure Hide Conditions</Text>
      <Text dimColor>Space toggle, Enter save, ESC cancel</Text>
      <Box flexDirection='column' marginTop={1}>
        {states.map((st, idx) => {
          const checked = active.has(st.key);
          const focused = idx === cursor;
          return (
            <Text key={st.key} color={focused ? 'cyan' : undefined} bold={focused}>
              {focused ? '▶ ' : '  '}
              {checked ? '[✓] ' : '[ ] '}
              {st.label}
              <Text dimColor>{` (${st.key})`}</Text>
            </Text>
          );
        })}
      </Box>
    </Box>
  );
};
