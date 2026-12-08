import { Box, Text, useInput } from 'ink';
import React, { useEffect, useState } from 'react';

export interface ListEntry<T> {
  label: string;
  value: T;
  description?: string;
  disabled?: boolean;
  sublabel?: string;
}

export interface ListProps<T> {
  items: ListEntry<T>[];
  onSelect: (value: T | 'back') => void;
  onSelectionChange?: (value: T | 'back', index: number) => void;
  initialSelection?: number;
  showBackButton?: boolean;
  backLabel?: string;
  color?: string;
  marginTop?: number;
}

export function List<T>({
  items,
  onSelect,
  onSelectionChange,
  initialSelection = 0,
  showBackButton = false,
  backLabel = '← Back',
  color = 'cyan',
  marginTop = 0,
}: ListProps<T>) {
  const allItems: ListEntry<T | 'back'>[] = showBackButton
    ? [...items, { label: backLabel, value: 'back' as const }]
    : items;

  const [selectedIndex, setSelectedIndex] = useState(() =>
    Math.max(0, Math.min(allItems.length - 1, initialSelection)),
  );

  useEffect(() => {
    setSelectedIndex((prev) => Math.max(0, Math.min(allItems.length - 1, prev)));
  }, [allItems.length]);

  useInput((_, key) => {
    if (allItems.length === 0) return;
    if (key.upArrow) {
      const next = (selectedIndex - 1 + allItems.length) % allItems.length;
      setSelectedIndex(next);
      onSelectionChange?.(allItems[next].value, next);
    } else if (key.downArrow) {
      const next = (selectedIndex + 1) % allItems.length;
      setSelectedIndex(next);
      onSelectionChange?.(allItems[next].value, next);
    } else if (key.return) {
      const entry = allItems[selectedIndex];
      if (entry && !entry.disabled) {
        onSelect(entry.value);
      }
    }
  });

  const activeEntry = allItems[selectedIndex];

  return (
    <Box flexDirection='column' marginTop={marginTop}>
      {allItems.map((entry, idx) => {
        const isSelected = idx === selectedIndex;
        const textColor = entry.disabled ? 'gray' : isSelected ? color : undefined;
        return (
          <Box key={`${entry.label}-${idx}`}>
            <Text color={textColor} bold={isSelected} dimColor={entry.disabled}>
              {isSelected ? '▶ ' : '  '}
              {entry.label}
              {entry.sublabel ? ` ${entry.sublabel}` : ''}
            </Text>
          </Box>
        );
      })}
      {activeEntry?.description && (
        <Box marginTop={1}>
          <Text dimColor>{activeEntry.description}</Text>
        </Box>
      )}
    </Box>
  );
}
