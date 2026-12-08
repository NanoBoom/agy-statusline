import { Box, Text, useInput } from 'ink';
import React, { useState } from 'react';
import type { WidgetItem } from '../../types/Widget';
import { getWidget } from '../../widgets/registry';

export interface LineSelectorProps {
  lines: WidgetItem[][];
  onSelectLine: (lineIndex: number) => void;
  onUpdateLines: (lines: WidgetItem[][]) => void;
  onBack: () => void;
  initialSelection?: number;
  onSelectionChange?: (index: number) => void;
}

export const LineSelector: React.FC<LineSelectorProps> = ({
  lines,
  onSelectLine,
  onUpdateLines,
  onBack,
  initialSelection = 0,
  onSelectionChange,
}) => {
  const [selected, setSelected] = useState(() =>
    Math.max(0, Math.min(lines.length - 1, initialSelection)),
  );

  const moveSelection = (next: number) => {
    const clamped = Math.max(0, Math.min(lines.length - 1, next));
    setSelected(clamped);
    onSelectionChange?.(clamped);
  };

  useInput((input, key) => {
    if (key.escape) {
      onBack();
    } else if (key.upArrow) {
      moveSelection(selected - 1);
    } else if (key.downArrow) {
      moveSelection(selected + 1);
    } else if (key.return) {
      onSelectLine(selected);
    } else if (input === 'a') {
      const next = [...lines];
      next.splice(selected + 1, 0, []);
      onUpdateLines(next);
      moveSelection(selected + 1);
    } else if (input === 'd' && lines.length > 1) {
      const next = lines.filter((_, i) => i !== selected);
      onUpdateLines(next);
      moveSelection(Math.min(selected, next.length - 1));
    } else if (input === 'c') {
      const next = lines.map((l, i) => (i === selected ? [] : l));
      onUpdateLines(next);
    } else if (input === '[' && selected > 0) {
      const next = [...lines];
      [next[selected - 1], next[selected]] = [next[selected], next[selected - 1]];
      onUpdateLines(next);
      moveSelection(selected - 1);
    } else if (input === ']' && selected < lines.length - 1) {
      const next = [...lines];
      [next[selected + 1], next[selected]] = [next[selected], next[selected + 1]];
      onUpdateLines(next);
      moveSelection(selected + 1);
    }
  });

  return (
    <Box flexDirection='column'>
      <Text bold>Select a Line to Edit</Text>
      <Text dimColor>
        ↑↓ navigate, Enter edit, (a)dd line, (d)elete line, (c)lear line, [/] reorder, ESC back
      </Text>
      <Box flexDirection='column' marginTop={1}>
        {lines.map((line, i) => {
          const active = i === selected;
          const summary =
            line.length === 0
              ? '(empty)'
              : line
                  .map((w) => getWidget(w.type)?.getDisplayName() ?? w.type)
                  .join(' · ');
          return (
            <Box key={i}>
              <Text color={active ? 'cyan' : undefined} bold={active}>
                {active ? '▶ ' : '  '}
                {`Line ${i + 1} (${line.length}): `}
                <Text dimColor={!active}>{summary}</Text>
              </Text>
            </Box>
          );
        })}
      </Box>
    </Box>
  );
};
