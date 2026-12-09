import { Box, Text, useInput } from 'ink';
import React, { useEffect, useMemo, useState } from 'react';
import type { Settings, WidgetItem } from '../types/Settings';
import { truncateStyledText } from '../utils/ansi';
import { renderAllLines } from '../utils/renderer';

export interface ListEntry<T> {
  label: string;
  value: T;
  description?: string;
  disabled?: boolean;
  sublabel?: string;
}

export function List<T>({
  items, onSelect, onSelectionChange, initialSelection = 0, showBackButton = false, backLabel = '← Back', color = 'cyan', marginTop = 0,
}: {
  items: ListEntry<T>[];
  onSelect: (value: T | 'back') => void;
  onSelectionChange?: (value: T | 'back', index: number) => void;
  initialSelection?: number;
  showBackButton?: boolean;
  backLabel?: string;
  color?: string;
  marginTop?: number;
}) {
  const all: ListEntry<T | 'back'>[] = showBackButton ? [...items, { label: backLabel, value: 'back' as const }] : items;
  const [idx, setIdx] = useState(() => Math.max(0, Math.min(all.length - 1, initialSelection)));
  useEffect(() => { setIdx((p) => Math.max(0, Math.min(all.length - 1, p))); }, [all.length]);

  useInput((_, key) => {
    if (all.length === 0) return;
    if (key.upArrow || key.downArrow) {
      const next = (idx + (key.downArrow ? 1 : -1) + all.length) % all.length;
      setIdx(next);
      onSelectionChange?.(all[next].value, next);
    } else if (key.return && all[idx] && !all[idx].disabled) {
      onSelect(all[idx].value);
    }
  });

  const active = all[idx];
  return (
    <Box flexDirection='column' marginTop={marginTop}>
      {all.map((e, i) => {
        const sel = i === idx;
        return (
          <Box key={`${e.label}-${i}`}>
            <Text color={e.disabled ? 'gray' : sel ? color : undefined} bold={sel} dimColor={e.disabled}>
              {sel ? '▶ ' : '  '}{e.label}{e.sublabel ? ` ${e.sublabel}` : ''}
            </Text>
          </Box>
        );
      })}
      {active?.description && <Box marginTop={1}><Text dimColor>{active.description}</Text></Box>}
    </Box>
  );
}

export const TextPrompt: React.FC<{
  title: string;
  subtitle?: string;
  initialValue: string;
  prefix?: string;
  quote?: boolean;
  maxLength?: number;
  filter?: (ch: string) => boolean;
  transform?: (ch: string) => string;
  hint?: string;
  onSubmit: (value: string) => string | void;
  onCancel: () => void;
  onCtrlR?: () => string;
}> = ({ title, subtitle, initialValue, prefix = '', quote = false, maxLength, filter, transform, hint = 'Enter save, ESC cancel', onSubmit, onCancel, onCtrlR }) => {
  const [val, setVal] = useState(initialValue);
  const [err, setErr] = useState<string | null>(null);

  useInput((input, key) => {
    if (key.escape) { onCancel(); return; }
    if (key.return) {
      const msg = onSubmit(val);
      if (typeof msg === 'string') setErr(msg);
      return;
    }
    if (key.backspace || key.delete) { setVal((v) => [...v].slice(0, -1).join('')); setErr(null); return; }
    if (onCtrlR && key.ctrl && input === 'r') { setVal(onCtrlR()); setErr(null); return; }
    if (!key.ctrl && !key.meta && input && !/[\x00-\x1f\x7f]/.test(input)) {
      if (filter && !filter(input)) return;
      if (maxLength !== undefined && val.length >= maxLength) return;
      setVal((v) => v + (transform ? transform(input) : input));
      setErr(null);
    }
  });

  const shown = quote ? `"${val}"` : val;
  return (
    <Box flexDirection='column'>
      <Text bold>{title}</Text>
      {subtitle && <Text dimColor>{subtitle}</Text>}
      <Box marginTop={1}><Text color='cyan'>{`${prefix}${shown}▏`}</Text></Box>
      {err && <Box marginTop={1}><Text color='red'>{err}</Text></Box>}
      <Box marginTop={1}><Text dimColor>{hint}</Text></Box>
    </Box>
  );
};

export const ConfirmDialog: React.FC<{
  message: string;
  onConfirm: () => void;
  onCancel: () => void;
  inline?: boolean;
}> = ({ message, onConfirm, onCancel, inline = false }) => {
  const [yes, setYes] = useState(false);
  useInput((input, key) => {
    if (key.leftArrow || key.rightArrow || key.upArrow || key.downArrow) setYes((v) => !v);
    else if (input === 'y' || input === 'Y') onConfirm();
    else if (input === 'n' || input === 'N' || key.escape) onCancel();
    else if (key.return) (yes ? onConfirm : onCancel)();
  });
  return (
    <Box flexDirection='column' marginTop={inline ? 0 : 1}>
      <Text color='yellow'>{message}</Text>
      <Box marginTop={1} gap={3}>
        <Text color={yes ? 'green' : undefined} bold={yes}>{yes ? '▶ [Yes (y)]' : '  [Yes (y)]'}</Text>
        <Text color={!yes ? 'red' : undefined} bold={!yes}>{!yes ? '▶ [No (n)]' : '  [No (n)]'}</Text>
      </Box>
    </Box>
  );
};

export interface OptionRow {
  label: string;
  value: string;
  hint?: string;
  onAdjust?: (dir: -1 | 1, isSpace: boolean) => void;
  onEnter?: () => void;
}

export const OptionRows: React.FC<{
  title: string;
  hint: string;
  rows: OptionRow[];
  footer?: string;
  onBack: () => void;
}> = ({ title, hint, rows, footer, onBack }) => {
  const [cursor, setCursor] = useState(0);
  useInput((input, key) => {
    if (key.escape) onBack();
    else if (key.upArrow) setCursor((c) => (c - 1 + rows.length) % rows.length);
    else if (key.downArrow) setCursor((c) => (c + 1) % rows.length);
    else if (key.return) rows[cursor]?.onEnter?.();
    else if (key.leftArrow || key.rightArrow || input === ' ') {
      rows[cursor]?.onAdjust?.(key.leftArrow ? -1 : 1, input === ' ');
    }
  });
  return (
    <Box flexDirection='column'>
      <Text bold>{title}</Text>
      <Text dimColor>{hint}</Text>
      <Box flexDirection='column' marginTop={1}>
        {rows.map((r, i) => {
          const active = i === cursor;
          return (
            <Text key={r.label} color={active ? 'cyan' : undefined} bold={active}>
              {active ? '▶ ' : '  '}{`${r.label}: `}
              <Text color={active ? 'yellow' : 'white'}>{r.value}</Text>
              {active && r.hint ? <Text dimColor>{`  (${r.hint})`}</Text> : null}
            </Text>
          );
        })}
      </Box>
      {footer && <Box marginTop={1}><Text dimColor>{footer}</Text></Box>}
    </Box>
  );
};

export const StatusLinePreview: React.FC<{ lines: WidgetItem[][]; terminalWidth: number; settings: Settings }> = ({
  lines, terminalWidth, settings,
}) => {
  const rendered = useMemo(() => {
    const avail = Math.max(20, terminalWidth - 4);
    return renderAllLines({ ...settings, lines }, {
      terminalWidth: avail, isPreview: true, minimalist: settings.minimalistMode,
      gitCacheTtlSeconds: settings.gitCacheTtlSeconds, customCommandCacheTtlSeconds: settings.customCommandCacheTtlSeconds,
    }).map((l) => truncateStyledText(l.replace(/\x1b\\/g, '\x07'), avail, { ellipsis: true }));
  }, [lines, terminalWidth, settings]);

  return (
    <Box flexDirection='column' marginBottom={1}>
      <Box borderStyle='round' borderColor='gray' borderDimColor width='100%' paddingLeft={1}>
        <Text>&gt;<Text dimColor> Preview  (ctrl+s to save configuration at any time)</Text></Text>
      </Box>
      {rendered.length > 0 ? rendered.map((l, i) => (
        <Text key={i} wrap='truncate'>{'  '}{l}{'\x1b[0m'}</Text>
      )) : <Text dimColor>{'  (empty status line)'}</Text>}
    </Box>
  );
};
