import { randomUUID } from 'node:crypto';
import { Box, Text, useInput, useStdout } from 'ink';
import React, { useEffect, useMemo, useState } from 'react';
import type { Settings, WidgetItem } from '../types/Settings';
import type { HideableState } from '../types/Widget';
import { getNextNumberStyle, getNumberFormatModifierText } from '../utils/number-format';
import { filterWidgetCatalog, getWidget, getWidgetCatalog, getWidgetCatalogCategories } from '../widgets/registry';
import { parseHideStates, toggleHideState } from '../widgets/shared/hideable';
import { ConfirmDialog, TextPrompt } from './primitives';

type PromptKind = 'maxWidth' | 'customText' | 'customSymbol' | 'commandPath' | 'commandTimeout' | 'linkUrl' | 'linkText' | 'separatorChar';

const PROMPT_LABELS: Record<PromptKind, string> = {
  maxWidth: 'Max width in columns (blank for unlimited):',
  customText: 'Custom text:',
  customSymbol: 'Custom symbol:',
  commandPath: 'Shell command (receives Antigravity JSON on stdin):',
  commandTimeout: 'Command timeout in ms (default 1000):',
  linkUrl: 'Hyperlink URL:',
  linkText: 'Hyperlink display text:',
  separatorChar: 'Separator character:',
};

const ACTION_TO_PROMPT: Record<string, PromptKind> = {
  'edit-text': 'customText', 'edit-symbol': 'customSymbol', 'edit-command': 'commandPath',
  'edit-timeout': 'commandTimeout', 'edit-url': 'linkUrl', 'edit-link-text': 'linkText',
};

function createDefaultItem(type: string): WidgetItem {
  const item: WidgetItem = { id: randomUUID(), type };
  if (type === 'custom-text') item.customText = 'Text';
  if (type === 'custom-symbol') item.customSymbol = '●';
  if (type === 'link') item.metadata = { url: 'https://antigravity.google', text: 'Docs' };
  return item;
}

const HideStatesEditor: React.FC<{ item: WidgetItem; states: HideableState[]; onSave: (u: WidgetItem) => void; onCancel: () => void }> = ({
  item, states, onSave, onCancel,
}) => {
  const [draft, setDraft] = useState(item);
  const [cur, setCur] = useState(0);
  const active = parseHideStates(draft, states);
  useInput((input, key) => {
    if (key.escape) onCancel();
    else if (key.return) onSave(draft);
    else if (key.upArrow) setCur((c) => Math.max(0, c - 1));
    else if (key.downArrow) setCur((c) => Math.min(states.length - 1, c + 1));
    else if (input === ' ' && states[cur]) setDraft((p) => toggleHideState(p, states[cur].key, states));
  });
  return (
    <Box flexDirection='column'>
      <Text bold>Configure Hide Conditions</Text>
      <Text dimColor>Space toggle, Enter save, ESC cancel</Text>
      <Box flexDirection='column' marginTop={1}>
        {states.map((st, i) => (
          <Text key={st.key} color={i === cur ? 'cyan' : undefined} bold={i === cur}>
            {i === cur ? '▶ ' : '  '}{active.has(st.key) ? '[✓] ' : '[ ] '}{st.label}<Text dimColor>{` (${st.key})`}</Text>
          </Text>
        ))}
      </Box>
    </Box>
  );
};

export const ItemsEditor: React.FC<{
  widgets: WidgetItem[]; lineNumber: number; settings: Settings;
  onUpdate: (w: WidgetItem[]) => void; onPreviewChange?: (w: WidgetItem[] | null) => void; onBack: () => void;
}> = ({ widgets, lineNumber, settings, onUpdate, onPreviewChange, onBack }) => {
  const { stdout } = useStdout();
  const [sel, setSel] = useState(0);
  const [moveMode, setMoveMode] = useState(false);
  const [modal, setModal] = useState<null | 'clear' | 'label' | 'hide' | { prompt: PromptKind; initial: string }>(null);
  const [picker, setPicker] = useState<'add' | 'insert' | null>(null);
  const [query, setQuery] = useState('');
  const [catIdx, setCatIdx] = useState(0);
  const [pCur, setPCur] = useState(0);

  const catalog = useMemo(() => getWidgetCatalog(settings), [settings]);
  const categories = useMemo(() => getWidgetCatalogCategories(catalog), [catalog]);
  const activeCat = categories[catIdx] ?? 'All';
  const filtered = useMemo(() => filterWidgetCatalog(catalog, activeCat, query), [catalog, activeCat, query]);

  const setCursor = (i: number) => setSel(Math.max(0, Math.min(Math.max(0, widgets.length - 1), i)));
  const item = widgets[sel];
  const impl = item ? getWidget(item.type) : null;
  const updateSel = (next: WidgetItem) => onUpdate(widgets.map((w, i) => (i === sel ? next : w)));
  const swap = (a: number, b: number) => {
    const n = [...widgets];
    [n[a], n[b]] = [n[b], n[a]];
    onUpdate(n);
    setCursor(b);
  };

  useEffect(() => {
    if (!onPreviewChange) return;
    if (!picker || !filtered[pCur]) { onPreviewChange(null); return; }
    const at = widgets.length === 0 ? 0 : picker === 'add' ? Math.min(widgets.length, sel + 1) : sel;
    const next = [...widgets];
    next.splice(at, 0, createDefaultItem(filtered[pCur].type));
    onPreviewChange(next);
  }, [picker, pCur, filtered, widgets, sel, onPreviewChange]);
  useEffect(() => () => onPreviewChange?.(null), [onPreviewChange]);

  useInput((input, key) => {
    if (modal) return;
    if (picker) {
      if (key.escape) { setPicker(null); setQuery(''); onPreviewChange?.(null); return; }
      if (key.tab || ((key.leftArrow || key.rightArrow) && !query)) {
        const d = key.shift || key.leftArrow ? -1 : 1;
        setCatIdx((i) => (i + d + categories.length) % categories.length);
        setPCur(0);
      } else if (key.upArrow && filtered.length) setPCur((c) => (c - 1 + filtered.length) % filtered.length);
      else if (key.downArrow && filtered.length) setPCur((c) => (c + 1) % filtered.length);
      else if (key.pageUp && filtered.length) setPCur((c) => Math.max(0, c - 10));
      else if (key.pageDown && filtered.length) setPCur((c) => Math.min(filtered.length - 1, c + 10));
      else if (key.return) {
        const entry = filtered[pCur];
        if (entry) {
          const at = widgets.length === 0 ? 0 : picker === 'add' ? Math.min(widgets.length, sel + 1) : sel;
          const next = [...widgets];
          next.splice(at, 0, createDefaultItem(entry.type));
          onUpdate(next);
          setCursor(at);
        }
        setPicker(null); setQuery(''); onPreviewChange?.(null);
      } else if (key.backspace || key.delete) { setQuery((q) => [...q].slice(0, -1).join('')); setPCur(0); }
      else if (!key.ctrl && !key.meta && input && !/[\x00-\x1f\x7f]/.test(input)) { setQuery((q) => q + input); setPCur(0); }
      return;
    }

    if (moveMode) {
      if (key.escape || key.return || input === 'm') setMoveMode(false);
      else if ((key.upArrow || input === '[') && sel > 0) swap(sel, sel - 1);
      else if ((key.downArrow || input === ']') && sel < widgets.length - 1) swap(sel, sel + 1);
      return;
    }

    if (key.escape) onBack();
    else if (key.upArrow) setCursor(sel - 1);
    else if (key.downArrow) setCursor(sel + 1);
    else if (input === 'a' || input === 'i') { setQuery(''); setPCur(0); setPicker(input === 'a' ? 'add' : 'insert'); }
    else if (input === 'd' && item) { const n = widgets.filter((_, i) => i !== sel); onUpdate(n); setCursor(Math.min(sel, n.length - 1)); }
    else if (input === 'm' && widgets.length > 1) setMoveMode(true);
    else if (input === '[' && sel > 0) swap(sel, sel - 1);
    else if (input === ']' && sel < widgets.length - 1) swap(sel, sel + 1);
    else if (input === 'c' && widgets.length > 0) setModal('clear');
    else if (input === 'r' && item && impl?.supportsRawValue()) updateSel({ ...item, rawValue: !item.rawValue });
    else if (input === 'M' && item) updateSel({ ...item, merge: item.merge === undefined ? true : item.merge === true ? 'no-padding' : undefined });
    else if (input === 'x' && item && settings.powerline.enabled && settings.powerline.autoAlign) updateSel({ ...item, excludeFromAutoAlign: !item.excludeFromAutoAlign });
    else if (input === 'w' && item) setModal({ prompt: 'maxWidth', initial: item.maxWidth?.toString() ?? '' });
    else if (input === 'l' && item && impl?.getLabelPrefix?.(item) !== undefined) setModal('label');
    else if (input === 'h' && item && impl?.getHideableStates?.().length) setModal('hide');
    else if (input === 'n' && item && impl?.supportsNumberFormat?.()) {
      const nextStyle = getNextNumberStyle(item.numberFormat?.style);
      const nf = { ...(item.numberFormat ?? {}) };
      if (nextStyle) nf.style = nextStyle; else delete nf.style;
      updateSel({ ...item, numberFormat: Object.keys(nf).length ? nf : undefined });
    } else if (input === 'e' && item?.type === 'separator') {
      setModal({ prompt: 'separatorChar', initial: item.character ?? settings.defaultSeparator ?? '|' });
    } else if (item && impl?.getCustomKeybinds) {
      const match = impl.getCustomKeybinds(item).find((k) => k.key === input);
      if (!match) return;
      const pk = ACTION_TO_PROMPT[match.action];
      if (pk) {
        const init = pk === 'customText' ? item.customText ?? '' : pk === 'customSymbol' ? item.customSymbol ?? '' :
          pk === 'commandPath' ? item.commandPath ?? '' : pk === 'commandTimeout' ? String(item.timeout ?? 1000) :
          pk === 'linkUrl' ? item.metadata?.url ?? '' : item.metadata?.text ?? '';
        setModal({ prompt: pk, initial: init });
      } else {
        const upd = impl.handleEditorAction?.(match.action, item);
        if (upd) updateSel(upd);
      }
    }
  });

  if (modal === 'clear') {
    return <ConfirmDialog message={`Clear all ${widgets.length} widgets from Line ${lineNumber}?`} onConfirm={() => { onUpdate([]); setSel(0); setModal(null); }} onCancel={() => setModal(null)} />;
  }
  if (modal === 'label' && item && impl) {
    const def = impl.getLabelPrefix?.(item) ?? '';
    return (
      <TextPrompt
        title='Edit Widget Label Prefix' subtitle={`Default: "${def}"`} prefix='Label: ' quote
        initialValue={item.metadata?.label ?? def} hint='Enter save, Ctrl+R reset to default, ESC cancel'
        onCtrlR={() => def} onCancel={() => setModal(null)}
        onSubmit={(v) => {
          const meta = { ...(item.metadata ?? {}) };
          if (v === def) delete meta.label; else meta.label = v;
          updateSel({ ...item, metadata: meta });
          setModal(null);
        }}
      />
    );
  }
  if (modal === 'hide' && item && impl?.getHideableStates) {
    return <HideStatesEditor item={item} states={impl.getHideableStates()} onSave={(u) => { updateSel(u); setModal(null); }} onCancel={() => setModal(null)} />;
  }
  if (modal && typeof modal === 'object' && item) {
    const k = modal.prompt;
    const numeric = k === 'maxWidth' || k === 'commandTimeout';
    return (
      <TextPrompt
        title={PROMPT_LABELS[k]} initialValue={modal.initial}
        filter={numeric ? (c) => /^\d+$/.test(c) : undefined} onCancel={() => setModal(null)}
        onSubmit={(val) => {
          if (k === 'maxWidth') { const n = Number.parseInt(val, 10); const { maxWidth: _d, ...rest } = item; updateSel(Number.isInteger(n) && n > 0 ? { ...item, maxWidth: n } : rest); }
          else if (k === 'customText') updateSel({ ...item, customText: val });
          else if (k === 'customSymbol') updateSel({ ...item, customSymbol: val });
          else if (k === 'commandPath') updateSel({ ...item, commandPath: val });
          else if (k === 'commandTimeout') { const n = Number.parseInt(val, 10); if (Number.isInteger(n) && n > 0) updateSel({ ...item, timeout: n }); }
          else if (k === 'linkUrl') updateSel({ ...item, metadata: { ...(item.metadata ?? {}), url: val } });
          else if (k === 'linkText') updateSel({ ...item, metadata: { ...(item.metadata ?? {}), text: val } });
          else if (k === 'separatorChar') { const def = settings.defaultSeparator || '|'; const { character: _d, ...rest } = item; updateSel(!val || val === def ? rest : { ...item, character: val }); }
          setModal(null);
        }}
      />
    );
  }

  if (picker) {
    const maxVis = Math.max(5, (stdout?.rows ?? 24) - (15 + Math.max(1, settings.lines.filter((l) => l.length > 0).length)));
    const cur = Math.max(0, Math.min(pCur, Math.max(0, filtered.length - 1)));
    const start = Math.max(0, Math.min(cur - Math.floor(maxVis / 2), Math.max(0, filtered.length - maxVis)));
    const vis = filtered.slice(start, start + maxVis);
    const active = filtered[cur];
    return (
      <Box flexDirection='column'>
        <Text bold>{picker === 'add' ? 'Add Widget (after selection)' : 'Insert Widget (before selection)'}<Text dimColor>{`  (${filtered.length ? cur + 1 : 0}/${filtered.length})`}</Text></Text>
        <Box gap={2}><Text>Search: <Text color='cyan'>{query || '(type to filter)'}</Text></Text><Text>Category: <Text color='yellow'>{activeCat}</Text></Text></Box>
        <Box flexWrap='wrap'>{categories.map((c, i) => <Text key={c} color={i === catIdx ? 'black' : 'gray'} backgroundColor={i === catIdx ? 'yellow' : undefined} bold={i === catIdx}>{` ${c} `}</Text>)}</Box>
        <Box flexDirection='column' marginTop={1}>
          {start > 0 && <Text dimColor>{`  ↑ ${start} more`}</Text>}
          {vis.length === 0 ? <Text dimColor>  No matching widgets</Text> : vis.map((e, i) => {
            const on = start + i === cur;
            return <Text key={e.type} color={on ? 'cyan' : undefined} bold={on}>{on ? '▶ ' : '  '}{e.displayName}<Text dimColor>{`  [${e.category}]`}</Text></Text>;
          })}
          {start + maxVis < filtered.length && <Text dimColor>{`  ↓ ${filtered.length - start - maxVis} more`}</Text>}
        </Box>
        {active && <Box marginTop={1}><Text dimColor>{`  ${active.description} (${active.type})`}</Text></Box>}
        <Box marginTop={1}><Text dimColor>↑↓/PgUp/PgDn navigate, Tab/Shift+Tab/←→ category, Enter confirm, ESC cancel</Text></Box>
      </Box>
    );
  }

  const customBinds = item ? impl?.getCustomKeybinds?.(item) ?? [] : [];
  return (
    <Box flexDirection='column'>
      <Text bold>{`Line ${lineNumber} Widgets`}{moveMode ? <Text color='yellow'>  [MOVE MODE]</Text> : null}</Text>
      <Text dimColor>{moveMode ? '↑↓ or [/] move widget, Enter/m/ESC finish move' : '↑↓ select, (a)dd, (i)nsert, (d)elete, (m)ove or [/], (c)lear, ESC back'}</Text>
      {!moveMode && item && (
        <Text dimColor>{[
          impl?.supportsRawValue() ? '(r)aw' : '', '(M)erge', '(w)idth',
          impl?.getLabelPrefix?.(item) !== undefined ? '(l)abel' : '',
          impl?.getHideableStates?.().length ? '(h)ide' : '',
          impl?.supportsNumberFormat?.() ? '(n)umber fmt' : '',
          settings.powerline.enabled && settings.powerline.autoAlign ? '(x)clude align' : '',
          item.type === 'separator' ? '(e)dit char' : '',
          ...customBinds.map((b) => b.label),
        ].filter(Boolean).join(' · ')}</Text>
      )}
      <Box flexDirection='column' marginTop={1}>
        {widgets.length === 0 ? <Text dimColor>  (empty line — press a to add a widget)</Text> : widgets.map((w, i) => {
          const on = i === sel;
          const wi = getWidget(w.type);
          const defSep = settings.defaultSeparator || '|';
          const disp = wi?.getEditorDisplay(w) ?? { displayText: w.type === 'separator' ? 'Separator' : w.type === 'flex-separator' ? 'Flex Separator' : w.type, modifierText: w.character && w.character !== defSep ? `"${w.character}"` : undefined };
          const flags = [disp.modifierText, w.rawValue && 'raw', w.merge === true && 'merge', w.merge === 'no-padding' && 'merge:no-pad', w.maxWidth && `max:${w.maxWidth}`, w.excludeFromAutoAlign && 'no-align', getNumberFormatModifierText(w)].filter(Boolean);
          return (
            <Text key={w.id || i} color={on ? (moveMode ? 'yellow' : 'cyan') : undefined} bold={on}>
              {on ? (moveMode ? '↕ ' : '▶ ') : '  '}{`${i + 1}. ${disp.displayText}`}
              {flags.length > 0 && <Text dimColor={!on}>{` ${flags.join(' ')}`}</Text>}
            </Text>
          );
        })}
      </Box>
    </Box>
  );
};
