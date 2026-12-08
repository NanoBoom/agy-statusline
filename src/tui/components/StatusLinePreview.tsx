import { Box, Text } from 'ink';
import React, { useMemo } from 'react';
import type { Settings } from '../../types/Settings';
import type { WidgetItem } from '../../types/Widget';
import { truncateStyledText } from '../../utils/ansi';
import { renderAllLines } from '../../utils/renderer';

export interface StatusLinePreviewProps {
  lines: WidgetItem[][];
  terminalWidth: number;
  settings: Settings;
}

export const StatusLinePreview: React.FC<StatusLinePreviewProps> = ({
  lines,
  terminalWidth,
  settings,
}) => {
  const renderedLines = useMemo(() => {
    const previewSettings: Settings = { ...settings, lines };
    const available = Math.max(20, terminalWidth - 4);
    return renderAllLines(previewSettings, {
      terminalWidth: available,
      isPreview: true,
      minimalist: settings.minimalistMode,
      gitCacheTtlSeconds: settings.gitCacheTtlSeconds,
      customCommandCacheTtlSeconds: settings.customCommandCacheTtlSeconds,
    }).map((line) => truncateStyledText(line.replace(/\x1b\\/g, '\x07'), available, { ellipsis: true }));
  }, [lines, terminalWidth, settings]);

  return (
    <Box flexDirection='column' marginBottom={1}>
      <Box borderStyle='round' borderColor='gray' borderDimColor width='100%' paddingLeft={1}>
        <Text>
          &gt;
          <Text dimColor> Preview  (ctrl+s to save configuration at any time)</Text>
        </Text>
      </Box>
      {renderedLines.length > 0 ? (
        renderedLines.map((line, index) => (
          <Text key={index} wrap='truncate'>
            {'  '}
            {line}
            {'\x1b[0m'}
          </Text>
        ))
      ) : (
        <Text dimColor>{'  (empty status line)'}</Text>
      )}
    </Box>
  );
};
