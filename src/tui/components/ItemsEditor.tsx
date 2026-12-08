import { Box, Text, useInput, useStdout } from 'ink';
import React, { useEffect, useMemo, useState } from 'react';
import type { Settings } from '../../types/Settings';
import type { WidgetItem } from '../../types/Widget';
import { generateGuid } from '../../utils/guid';
import { getNextNumberStyle, getNumberFormatModifierText } from '../../utils/number-format';
import {
  filterWidgetCatalog,
  getWidget,
  getWidgetCatalog,
  getWidgetCatalogCategories,
} from '../../widgets/registry';
import { ConfirmDialog } from './ConfirmDialog';
import { HideStatesEditor } from './HideStatesEditor';
import { LabelEditor } from './LabelEditor';

export interface ItemsEditorProps {
  widgets: WidgetItem[];
  lineNumber: number;
  settings: Settings;
  onUpdate: (widgets: WidgetItem[]) => void;
  onPreviewChange?: (widgets: WidgetItem[] | null) => void;
  onBack: () => void;
  initialSelectedIndex?: number;
  onSelectedIndexChange?: (index: number) => void;
}

type PromptKind =
  | { kind: 'maxWidth'; value: string }
  | { kind: 'customText'; value: string }
  | { kind: 'customSymbol'; value: string }
  | { kind: 'commandPath'; value: string }
  | { kind: 'commandTimeout'; value: string }
  | { kind: 'linkUrl'; value: string }
  | { kind: 'linkText'; value: string }
  | { kind: 'separatorChar'; value: string };

function createDefaultItem(type: string, settings: Settings): WidgetItem {
  const item: WidgetItem = { id: generateGuid(), type };
  if (type === 'custom-text') item.customText = 'Text';
  if (type === 'custom-symbol') item.customSymbol = '●';
  if (type === 'link') item.metadata = { url: 'https://antigravity.google', text: 'Docs' };
  return item;
}

export const ItemsEditor: React.FC<ItemsEditorProps> = ({
  widgets,
  lineNumber,
  settings,
  onUpdate,
  onPreviewChange,
  onBack,
  initialSelectedIndex = 0,
  onSelectedIndexChange,
}) => {
  const { stdout } = useStdout();
  const [selectedIndex, setSelectedIndex] = useState(() =>
    Math.max(0, Math.min(widgets.length - 1, initialSelectedIndex)),
  );
  const [moveMode, setMoveMode] = useState(false);
  const [showClearConfirm, setShowClearConfirm] = useState(false);
  const [labelEditOpen, setLabelEditOpen] = useState(false);
  const [hideEditOpen, setHideEditOpen] = useState(false);
  const [prompt, setPrompt] = useState<PromptKind | null>(null);

  // Picker state
  const [pickerMode, setPickerMode] = useState<'add' | 'insert' | null>(null);
  const [pickerQuery, setPickerQuery] = useState('');
  const [pickerCategoryIdx, setPickerCategoryIdx] = useState(0);
  const [pickerCursor, setPickerCursor] = useState(0);

  const catalog = useMemo(() => getWidgetCatalog(settings), [settings]);
  const categories = useMemo(() => getWidgetCatalogCategories(catalog), [catalog]);
  const activeCategory = categories[pickerCategoryIdx] ?? 'All';
  const filteredCatalog = useMemo(
    () => filterWidgetCatalog(catalog, activeCategory, pickerQuery),
    [catalog, activeCategory, pickerQuery],
  );

  const setCursor = (idx: number) => {
    const clamped = Math.max(0, Math.min(Math.max(0, widgets.length - 1), idx));
    setSelectedIndex(clamped);
    onSelectedIndexChange?.(clamped);
  };

  // Live preview while picker is open
  useEffect(() => {
    if (!onPreviewChange) return;
    if (!pickerMode || filteredCatalog.length === 0) {
      onPreviewChange(null);
      return;
    }
    const entry = filteredCatalog[pickerCursor];
    if (!entry) {
      onPreviewChange(null);
      return;
    }
    const insertAt =
      widgets.length === 0
        ? 0
        : pickerMode === 'add'
          ? Math.min(widgets.length, selectedIndex + 1)
          : selectedIndex;
    const previewList = [...widgets];
    previewList.splice(insertAt, 0, createDefaultItem(entry.type, settings));
    onPreviewChange(previewList);
  }, [pickerMode, pickerCursor, filteredCatalog, widgets, selectedIndex, settings, onPreviewChange]);

  useEffect(() => () => onPreviewChange?.(null), [onPreviewChange]);

  const selectedItem = widgets[selectedIndex];
  const selectedImpl = selectedItem ? getWidget(selectedItem.type) : null;

  const updateSelected = (nextItem: WidgetItem) => {
    const next = widgets.map((w, i) => (i === selectedIndex ? nextItem : w));
    onUpdate(next);
  };

  useInput((input, key) => {
    if (showClearConfirm || labelEditOpen || hideEditOpen) return;

    if (prompt) {
      if (key.escape) {
        setPrompt(null);
        return;
      }
      if (key.return && selectedItem) {
        const val = prompt.value;
        if (prompt.kind === 'maxWidth') {
          const parsed = Number.parseInt(val, 10);
          if (Number.isInteger(parsed) && parsed > 0) {
            updateSelected({ ...selectedItem, maxWidth: parsed });
          } else {
            const { maxWidth: _drop, ...rest } = selectedItem;
            updateSelected(rest);
          }
        } else if (prompt.kind === 'customText') {
          updateSelected({ ...selectedItem, customText: val });
        } else if (prompt.kind === 'customSymbol') {
          updateSelected({ ...selectedItem, customSymbol: val });
        } else if (prompt.kind === 'commandPath') {
          updateSelected({ ...selectedItem, commandPath: val });
        } else if (prompt.kind === 'commandTimeout') {
          const parsed = Number.parseInt(val, 10);
          if (Number.isInteger(parsed) && parsed > 0) {
            updateSelected({ ...selectedItem, timeout: parsed });
          }
        } else if (prompt.kind === 'linkUrl') {
          updateSelected({
            ...selectedItem,
            metadata: { ...(selectedItem.metadata ?? {}), url: val },
          });
        } else if (prompt.kind === 'linkText') {
          updateSelected({
            ...selectedItem,
            metadata: { ...(selectedItem.metadata ?? {}), text: val },
          });
        } else if (prompt.kind === 'separatorChar') {
          const defaultSep = settings.defaultSeparator || '|';
          if (val === '' || val === defaultSep) {
            const { character: _drop, ...rest } = selectedItem;
            updateSelected(rest);
          } else {
            updateSelected({ ...selectedItem, character: val });
          }
        }
        setPrompt(null);
        return;
      }
      if (key.backspace || key.delete) {
        setPrompt({ ...prompt, value: [...prompt.value].slice(0, -1).join('') });
        return;
      }
      if (!key.ctrl && !key.meta && input && !/[\x00-\x1f\x7f]/.test(input)) {
        if (
          (prompt.kind === 'maxWidth' || prompt.kind === 'commandTimeout') &&
          !/^\d+$/.test(input)
        ) {
          return;
        }
        setPrompt({ ...prompt, value: prompt.value + input });
      }
      return;
    }

    if (pickerMode) {
      if (key.escape) {
        setPickerMode(null);
        setPickerQuery('');
        onPreviewChange?.(null);
        return;
      }
      if (key.tab) {
        const delta = key.shift ? -1 : 1;
        setPickerCategoryIdx((i) => (i + delta + categories.length) % categories.length);
        setPickerCursor(0);
        return;
      }
      if ((key.leftArrow || key.rightArrow) && !pickerQuery) {
        const delta = key.leftArrow ? -1 : 1;
        setPickerCategoryIdx((i) => (i + delta + categories.length) % categories.length);
        setPickerCursor(0);
        return;
      }
      if (key.upArrow && filteredCatalog.length > 0) {
        setPickerCursor((c) => (c - 1 + filteredCatalog.length) % filteredCatalog.length);
        return;
      }
      if (key.downArrow && filteredCatalog.length > 0) {
        setPickerCursor((c) => (c + 1) % filteredCatalog.length);
        return;
      }
      if (key.pageUp && filteredCatalog.length > 0) {
        setPickerCursor((c) => Math.max(0, c - 10));
        return;
      }
      if (key.pageDown && filteredCatalog.length > 0) {
        setPickerCursor((c) => Math.min(filteredCatalog.length - 1, c + 10));
        return;
      }
      if (key.return) {
        const entry = filteredCatalog[pickerCursor];
        if (entry) {
          const insertAt =
            widgets.length === 0
              ? 0
              : pickerMode === 'add'
                ? Math.min(widgets.length, selectedIndex + 1)
                : selectedIndex;
          const next = [...widgets];
          next.splice(insertAt, 0, createDefaultItem(entry.type, settings));
          onUpdate(next);
          setCursor(insertAt);
        }
        setPickerMode(null);
        setPickerQuery('');
        onPreviewChange?.(null);
        return;
      }
      if (key.backspace || key.delete) {
        setPickerQuery((q) => [...q].slice(0, -1).join(''));
        setPickerCursor(0);
        return;
      }
      if (!key.ctrl && !key.meta && input && !/[\x00-\x1f\x7f]/.test(input)) {
        setPickerQuery((q) => q + input);
        setPickerCursor(0);
      }
      return;
    }

    if (moveMode) {
      if (key.escape || key.return || input === 'm') {
        setMoveMode(false);
        return;
      }
      if ((key.upArrow || input === '[') && selectedIndex > 0) {
        const next = [...widgets];
        [next[selectedIndex - 1], next[selectedIndex]] = [next[selectedIndex], next[selectedIndex - 1]];
        onUpdate(next);
        setCursor(selectedIndex - 1);
      } else if ((key.downArrow || input === ']') && selectedIndex < widgets.length - 1) {
        const next = [...widgets];
        [next[selectedIndex + 1], next[selectedIndex]] = [next[selectedIndex], next[selectedIndex + 1]];
        onUpdate(next);
        setCursor(selectedIndex + 1);
      }
      return;
    }

    if (key.escape) {
      onBack();
    } else if (key.upArrow) {
      setCursor(selectedIndex - 1);
    } else if (key.downArrow) {
      setCursor(selectedIndex + 1);
    } else if (input === 'a') {
      setPickerQuery('');
      setPickerCursor(0);
      setPickerMode('add');
    } else if (input === 'i') {
      setPickerQuery('');
      setPickerCursor(0);
      setPickerMode('insert');
    } else if (input === 'd' && selectedItem) {
      const next = widgets.filter((_, i) => i !== selectedIndex);
      onUpdate(next);
      setCursor(Math.min(selectedIndex, next.length - 1));
    } else if (input === 'm' && widgets.length > 1) {
      setMoveMode(true);
    } else if (input === '[' && selectedIndex > 0) {
      const next = [...widgets];
      [next[selectedIndex - 1], next[selectedIndex]] = [next[selectedIndex], next[selectedIndex - 1]];
      onUpdate(next);
      setCursor(selectedIndex - 1);
    } else if (input === ']' && selectedIndex < widgets.length - 1) {
      const next = [...widgets];
      [next[selectedIndex + 1], next[selectedIndex]] = [next[selectedIndex], next[selectedIndex + 1]];
      onUpdate(next);
      setCursor(selectedIndex + 1);
    } else if (input === 'c' && widgets.length > 0) {
      setShowClearConfirm(true);
    } else if (input === 'r' && selectedItem && selectedImpl?.supportsRawValue()) {
      updateSelected({ ...selectedItem, rawValue: !selectedItem.rawValue });
    } else if (input === 'M' && selectedItem) {
      const nextMerge =
        selectedItem.merge === undefined
          ? true
          : selectedItem.merge === true
            ? 'no-padding'
            : undefined;
      updateSelected({ ...selectedItem, merge: nextMerge });
    } else if (input === 'x' && selectedItem && settings.powerline.enabled && settings.powerline.autoAlign) {
      updateSelected({
        ...selectedItem,
        excludeFromAutoAlign: !selectedItem.excludeFromAutoAlign,
      });
    } else if (input === 'w' && selectedItem) {
      setPrompt({ kind: 'maxWidth', value: selectedItem.maxWidth?.toString() ?? '' });
    } else if (input === 'l' && selectedItem && selectedImpl?.getLabelPrefix?.(selectedItem) !== undefined) {
      setLabelEditOpen(true);
    } else if (input === 'h' && selectedItem && selectedImpl?.getHideableStates?.().length) {
      setHideEditOpen(true);
    } else if (input === 'n' && selectedItem && selectedImpl?.supportsNumberFormat?.()) {
      const nextStyle = getNextNumberStyle(selectedItem.numberFormat?.style);
      const nextNf = { ...(selectedItem.numberFormat ?? {}) };
      if (nextStyle) nextNf.style = nextStyle;
      else delete nextNf.style;
      updateSelected({
        ...selectedItem,
        numberFormat: Object.keys(nextNf).length ? nextNf : undefined,
      });
    } else if (selectedItem && selectedImpl?.getCustomKeybinds) {
      const match = selectedImpl.getCustomKeybinds(selectedItem).find((k) => k.key === input);
      if (match) {
        if (match.action === 'edit-text') {
          setPrompt({ kind: 'customText', value: selectedItem.customText ?? '' });
        } else if (match.action === 'edit-symbol') {
          setPrompt({ kind: 'customSymbol', value: selectedItem.customSymbol ?? '' });
        } else if (match.action === 'edit-command') {
          setPrompt({ kind: 'commandPath', value: selectedItem.commandPath ?? '' });
        } else if (match.action === 'edit-timeout') {
          setPrompt({ kind: 'commandTimeout', value: String(selectedItem.timeout ?? 1000) });
        } else if (match.action === 'edit-url') {
          setPrompt({ kind: 'linkUrl', value: selectedItem.metadata?.url ?? '' });
        } else if (match.action === 'edit-link-text') {
          setPrompt({ kind: 'linkText', value: selectedItem.metadata?.text ?? '' });
        } else {
          const updated = selectedImpl.handleEditorAction?.(match.action, selectedItem);
          if (updated) updateSelected(updated);
        }
      }
    } else if (input === 'e' && selectedItem?.type === 'separator') {
      setPrompt({
        kind: 'separatorChar',
        value: selectedItem.character ?? settings.defaultSeparator ?? '|',
      });
    }
  });

  if (showClearConfirm) {
    return (
      <ConfirmDialog
        message={`Clear all ${widgets.length} widgets from Line ${lineNumber}?`}
        onConfirm={() => {
          onUpdate([]);
          setSelectedIndex(0);
          setShowClearConfirm(false);
        }}
        onCancel={() => setShowClearConfirm(false)}
      />
    );
  }

  if (labelEditOpen && selectedItem && selectedImpl) {
    const def = selectedImpl.getLabelPrefix?.(selectedItem) ?? '';
    return (
      <LabelEditor
        item={selectedItem}
        defaultLabel={def}
        onSave={(updated) => {
          updateSelected(updated);
          setLabelEditOpen(false);
        }}
        onCancel={() => setLabelEditOpen(false)}
      />
    );
  }

  if (hideEditOpen && selectedItem && selectedImpl?.getHideableStates) {
    return (
      <HideStatesEditor
        item={selectedItem}
        states={selectedImpl.getHideableStates()}
        onSave={(updated) => {
          updateSelected(updated);
          setHideEditOpen(false);
        }}
        onCancel={() => setHideEditOpen(false)}
      />
    );
  }

  if (prompt) {
    const labels: Record<PromptKind['kind'], string> = {
      maxWidth: 'Max width in columns (blank for unlimited):',
      customText: 'Custom text:',
      customSymbol: 'Custom symbol:',
      commandPath: 'Shell command (receives Antigravity JSON on stdin):',
      commandTimeout: 'Command timeout in ms (default 1000):',
      linkUrl: 'Hyperlink URL:',
      linkText: 'Hyperlink display text:',
      separatorChar: 'Separator character:',
    };
    return (
      <Box flexDirection='column'>
        <Text bold>{labels[prompt.kind]}</Text>
        <Box marginTop={1}>
          <Text color='cyan'>{`${prompt.value}▏`}</Text>
        </Box>
        <Box marginTop={1}>
          <Text dimColor>Enter save, ESC cancel</Text>
        </Box>
      </Box>
    );
  }

  if (pickerMode) {
    const previewRows = Math.max(1, settings.lines.filter((l) => l.length > 0).length);
    const reservedRows = 15 + previewRows;
    const maxVisible = Math.max(5, (stdout?.rows ?? 24) - reservedRows);
    const clampedCursor = Math.max(0, Math.min(pickerCursor, Math.max(0, filteredCatalog.length - 1)));
    const start = Math.max(
      0,
      Math.min(
        clampedCursor - Math.floor(maxVisible / 2),
        Math.max(0, filteredCatalog.length - maxVisible),
      ),
    );
    const end = Math.min(filteredCatalog.length, start + maxVisible);
    const visible = filteredCatalog.slice(start, end);
    const hiddenAbove = start;
    const hiddenBelow = Math.max(0, filteredCatalog.length - end);
    const activeEntry = filteredCatalog[clampedCursor];

    return (
      <Box flexDirection='column'>
        <Text bold>
          {pickerMode === 'add' ? 'Add Widget (after selection)' : 'Insert Widget (before selection)'}
          <Text dimColor>{`  (${filteredCatalog.length > 0 ? clampedCursor + 1 : 0}/${filteredCatalog.length})`}</Text>
        </Text>
        <Box gap={2}>
          <Text>
            Search: <Text color='cyan'>{pickerQuery || '(type to filter)'}</Text>
          </Text>
          <Text>
            Category: <Text color='yellow'>{activeCategory}</Text>
          </Text>
        </Box>
        <Box flexWrap='wrap'>
          {categories.map((cat, idx) => (
            <Text
              key={cat}
              color={idx === pickerCategoryIdx ? 'black' : 'gray'}
              backgroundColor={idx === pickerCategoryIdx ? 'yellow' : undefined}
              bold={idx === pickerCategoryIdx}
            >
              {` ${cat} `}
            </Text>
          ))}
        </Box>
        <Box flexDirection='column' marginTop={1}>
          {hiddenAbove > 0 && (
            <Text dimColor>{`  ↑ ${hiddenAbove} more`}</Text>
          )}
          {visible.length === 0 ? (
            <Text dimColor>  No matching widgets</Text>
          ) : (
            visible.map((entry, idx) => {
              const realIdx = start + idx;
              const active = realIdx === clampedCursor;
              return (
                <Text key={entry.type} color={active ? 'cyan' : undefined} bold={active}>
                  {active ? '▶ ' : '  '}
                  {entry.displayName}
                  <Text dimColor>{`  [${entry.category}]`}</Text>
                </Text>
              );
            })
          )}
          {hiddenBelow > 0 && (
            <Text dimColor>{`  ↓ ${hiddenBelow} more`}</Text>
          )}
        </Box>
        {activeEntry && (
          <Box marginTop={1}>
            <Text dimColor>{`  ${activeEntry.description} (${activeEntry.type})`}</Text>
          </Box>
        )}
        <Box marginTop={1}>
          <Text dimColor>↑↓/PgUp/PgDn navigate, Tab/Shift+Tab/←→ category, Enter confirm, ESC cancel</Text>
        </Box>
      </Box>
    );
  }

  const customBinds = selectedItem ? selectedImpl?.getCustomKeybinds?.(selectedItem) ?? [] : [];

  return (
    <Box flexDirection='column'>
      <Text bold>
        {`Line ${lineNumber} Widgets`}
        {moveMode ? <Text color='yellow'>  [MOVE MODE]</Text> : null}
      </Text>
      <Text dimColor>
        {moveMode
          ? '↑↓ or [/] move widget, Enter/m/ESC finish move'
          : '↑↓ select, (a)dd, (i)nsert, (d)elete, (m)ove or [/], (c)lear, ESC back'}
      </Text>
      {!moveMode && selectedItem && (
        <Text dimColor>
          {[
            selectedImpl?.supportsRawValue() ? '(r)aw' : '',
            '(M)erge',
            '(w)idth',
            selectedImpl?.getLabelPrefix?.(selectedItem) !== undefined ? '(l)abel' : '',
            selectedImpl?.getHideableStates?.().length ? '(h)ide' : '',
            selectedImpl?.supportsNumberFormat?.() ? '(n)umber fmt' : '',
            settings.powerline.enabled && settings.powerline.autoAlign ? '(x)clude align' : '',
            selectedItem.type === 'separator' ? '(e)dit char' : '',
            ...customBinds.map((b) => b.label),
          ]
            .filter(Boolean)
            .join(' · ')}
        </Text>
      )}
      <Box flexDirection='column' marginTop={1}>
        {widgets.length === 0 ? (
          <Text dimColor>  (empty line — press a to add a widget)</Text>
        ) : (
          widgets.map((w, idx) => {
            const active = idx === selectedIndex;
            const impl = getWidget(w.type);
            const defaultSep = settings.defaultSeparator || '|';
            const disp = impl?.getEditorDisplay(w) ?? {
              displayText: w.type === 'separator' ? 'Separator' : w.type === 'flex-separator' ? 'Flex Separator' : w.type,
              modifierText: w.character && w.character !== defaultSep ? `"${w.character}"` : undefined,
            };
            const flags: string[] = [];
            if (disp.modifierText) flags.push(disp.modifierText);
            if (w.rawValue) flags.push('raw');
            if (w.merge === true) flags.push('merge');
            if (w.merge === 'no-padding') flags.push('merge:no-pad');
            if (w.maxWidth) flags.push(`max:${w.maxWidth}`);
            if (w.excludeFromAutoAlign) flags.push('no-align');
            const nf = getNumberFormatModifierText(w);
            if (nf) flags.push(nf);

            return (
              <Text key={w.id || idx} color={active ? (moveMode ? 'yellow' : 'cyan') : undefined} bold={active}>
                {active ? (moveMode ? '↕ ' : '▶ ') : '  '}
                {`${idx + 1}. ${disp.displayText}`}
                {flags.length > 0 && <Text dimColor={!active}>{` ${flags.join(' ')}`}</Text>}
              </Text>
            );
          })
        )}
      </Box>
    </Box>
  );
};
