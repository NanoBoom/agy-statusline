import { Box, Text, useInput } from 'ink';
import React, { useMemo, useState } from 'react';
import { NUMBER_KINDS, type ColorLevel, type DefaultPaddingSide, type Settings, type WidgetItem } from '../types/Settings';
import {
  buildStatusLineCommand, getAgySettingsPath, getAgyStatusLineConfig,
  installAgyStatusLine, isAgyInstalled, uninstallAgyStatusLine, updateAgyStatusLineOptions,
} from '../utils/agy-settings';
import { applyLineGradient } from '../utils/ansi';
import { COLOR_MAP, applyColors, getColorDisplayName, getPowerlineThemeNames } from '../utils/colors';
import { exportConfig, validateImportFile, type ImportResult } from '../utils/config';
import { GRADIENT_PRESET_NAMES, parseGradientSpec } from '../utils/gradient';
import { getNextNumberStyle } from '../utils/number-format';
import { checkPowerlineFonts } from '../utils/powerline';
import { POWERLINE_THEMES } from '../utils/themes';
import { getWidget } from '../widgets/registry';
import { List, OptionRows, TextPrompt, type ListEntry, type OptionRow } from './primitives';

export type MainMenuOption =
  | 'lines' | 'colors' | 'powerline' | 'terminalConfig' | 'globalOverrides'
  | 'install' | 'exportConfig' | 'importConfig' | 'save' | 'exit';

const BANNER = [
  '  __ _  __ _ _   _        ___| |_ __ _| |_ _   _ ___| (_)_ __   ___ ',
  " / _` |/ _` | | | |_____ / __| __/ _` | __| | | / __| | | '_ \\ / _ \\",
  '| (_| | (_| | |_| |_____|\\__ \\ || (_| | |_| |_| \\__ \\ | | | | |  __/',
  ' \\__,_|\\__, |\\__, |      |___/\\__\\__,_|\\__|\\__,_|___/_|_|_| |_|\\___|',
  '       |___/ |___/                                                   ',
];

const cycle = <T,>(arr: readonly T[], cur: T, dir: -1 | 1): T => {
  const i = Math.max(0, arr.indexOf(cur));
  return arr[(i + dir + arr.length) % arr.length];
};

export const MainMenu: React.FC<{
  version: string; hasChanges: boolean; isInstalled: boolean; settings: Settings;
  initialSelection?: number; onSelect: (o: MainMenuOption) => void; onSelectionChange?: (i: number) => void;
}> = ({ version, hasChanges, isInstalled, settings, initialSelection = 0, onSelect, onSelectionChange }) => {
  const stops = parseGradientSpec('gradient:vice');
  const lvl = settings.colorLevel === 3 ? 'truecolor' : 'ansi256';
  const banner = BANNER.map((l) => (stops && settings.colorLevel >= 2 ? applyLineGradient(l, stops, lvl) : l));

  const items: ListEntry<MainMenuOption>[] = [
    { label: 'Edit Lines', value: 'lines', description: 'Add, remove, reorder, and customize Antigravity widgets across lines' },
    { label: 'Edit Colors', value: 'colors', description: 'Configure foreground, background, gradients, bold, and dim per widget' },
    { label: 'Powerline Setup', value: 'powerline', sublabel: settings.powerline.enabled ? `(ON · ${settings.powerline.theme ?? 'custom'})` : '(OFF)', description: 'Configure Powerline arrows, caps, auto-align, and 14 built-in themes' },
    { label: 'Terminal & Antigravity Options', value: 'terminalConfig', description: 'Color level (16/256/TrueColor), cache TTLs, and Antigravity statusLine flags' },
    { label: 'Global Overrides', value: 'globalOverrides', description: 'Default separator, padding, global bold, minimalist mode, and color overrides' },
    { label: isInstalled ? 'Manage Antigravity CLI Install' : 'Install to Antigravity CLI', value: 'install', sublabel: isInstalled ? '(installed)' : '(not installed)', description: 'Configure ~/.gemini/antigravity-cli/settings.json statusLine hook' },
    { label: 'Export Config', value: 'exportConfig', description: 'Save a portable backup copy of your statusline configuration' },
    { label: 'Import Config', value: 'importConfig', description: 'Import from ccstatusline settings.json or another agy-statusline config' },
    { label: hasChanges ? 'Save & Exit *' : 'Save & Exit', value: 'save', description: 'Write configuration to disk and exit' },
    { label: hasChanges ? 'Exit without saving' : 'Exit', value: 'exit', description: 'Close editor without writing unsaved changes' },
  ];

  return (
    <Box flexDirection='column'>
      {banner.map((l, i) => <Text key={i}>{l}</Text>)}
      <Box marginBottom={1}><Text dimColor>{`  Antigravity CLI Status Line Configurator · v${version}`}</Text></Box>
      <List items={items} initialSelection={initialSelection} onSelect={(v) => { if (v !== 'back') onSelect(v); }} onSelectionChange={(_, i) => onSelectionChange?.(i)} color='cyan' />
    </Box>
  );
};

export const LineSelector: React.FC<{
  lines: WidgetItem[][]; onSelectLine: (i: number) => void; onUpdateLines: (l: WidgetItem[][]) => void;
  onBack: () => void; initialSelection?: number; onSelectionChange?: (i: number) => void;
}> = ({ lines, onSelectLine, onUpdateLines, onBack, initialSelection = 0, onSelectionChange }) => {
  const [sel, setSel] = useState(() => Math.max(0, Math.min(lines.length - 1, initialSelection)));
  const move = (n: number) => { const c = Math.max(0, Math.min(lines.length - 1, n)); setSel(c); onSelectionChange?.(c); };

  useInput((input, key) => {
    if (key.escape) onBack();
    else if (key.upArrow) move(sel - 1);
    else if (key.downArrow) move(sel + 1);
    else if (key.return) onSelectLine(sel);
    else if (input === 'a') { const n = [...lines]; n.splice(sel + 1, 0, []); onUpdateLines(n); move(sel + 1); }
    else if (input === 'd' && lines.length > 1) { const n = lines.filter((_, i) => i !== sel); onUpdateLines(n); move(Math.min(sel, n.length - 1)); }
    else if (input === 'c') onUpdateLines(lines.map((l, i) => (i === sel ? [] : l)));
    else if (input === '[' && sel > 0) { const n = [...lines]; [n[sel - 1], n[sel]] = [n[sel], n[sel - 1]]; onUpdateLines(n); move(sel - 1); }
    else if (input === ']' && sel < lines.length - 1) { const n = [...lines]; [n[sel + 1], n[sel]] = [n[sel], n[sel + 1]]; onUpdateLines(n); move(sel + 1); }
  });

  return (
    <Box flexDirection='column'>
      <Text bold>Select a Line to Edit</Text>
      <Text dimColor>↑↓ navigate, Enter edit, (a)dd line, (d)elete line, (c)lear line, [/] reorder, ESC back</Text>
      <Box flexDirection='column' marginTop={1}>
        {lines.map((line, i) => {
          const active = i === sel;
          const summary = line.length === 0 ? '(empty)' : line.map((w) => getWidget(w.type)?.getDisplayName() ?? w.type).join(' · ');
          return (
            <Box key={i}>
              <Text color={active ? 'cyan' : undefined} bold={active}>
                {active ? '▶ ' : '  '}{`Line ${i + 1} (${line.length}): `}<Text dimColor={!active}>{summary}</Text>
              </Text>
            </Box>
          );
        })}
      </Box>
    </Box>
  );
};

export const ColorMenu: React.FC<{
  widgets: WidgetItem[]; lineNumber: number; settings: Settings; onUpdate: (w: WidgetItem[]) => void; onBack: () => void;
}> = ({ widgets, lineNumber, settings, onUpdate, onBack }) => {
  const [showSep, setShowSep] = useState(false);
  const [sel, setSel] = useState(0);
  const [editBg, setEditBg] = useState(false);
  const [mode, setMode] = useState<'hex' | 'ansi256' | 'gradient' | null>(null);
  const [gradIdx, setGradIdx] = useState(0);

  const visible = useMemo(() =>
    widgets.map((item, idx) => ({ item, idx })).filter(({ item }) =>
      item.type === 'flex-separator' ? false : item.type === 'separator' ? showSep : (getWidget(item.type)?.supportsColors(item) ?? true),
    ), [widgets, showSep]);
  const fgList = useMemo(() => ['none', ...COLOR_MAP.filter((c) => !c.isBackground).map((c) => c.name)], []);
  const bgList = useMemo(() => ['none', ...COLOR_MAP.filter((c) => c.isBackground).map((c) => c.name)], []);
  const active = visible[Math.min(sel, Math.max(0, visible.length - 1))];
  const patch = (p: Partial<WidgetItem>) => active && onUpdate(widgets.map((w, i) => (i === active.idx ? { ...w, ...p } : w)));

  useInput((input, key) => {
    if (mode === 'hex' || mode === 'ansi256') return;
    if (mode === 'gradient') {
      if (key.escape) setMode(null);
      else if (key.upArrow) setGradIdx((i) => (i - 1 + GRADIENT_PRESET_NAMES.length) % GRADIENT_PRESET_NAMES.length);
      else if (key.downArrow) setGradIdx((i) => (i + 1) % GRADIENT_PRESET_NAMES.length);
      else if (key.return) { patch({ color: `gradient:${GRADIENT_PRESET_NAMES[gradIdx]}` }); setMode(null); }
      return;
    }
    if (key.escape) onBack();
    else if (key.upArrow && visible.length) setSel((i) => Math.max(0, i - 1));
    else if (key.downArrow && visible.length) setSel((i) => Math.min(visible.length - 1, i + 1));
    else if ((key.leftArrow || key.rightArrow) && active) {
      const next = cycle(editBg ? bgList : fgList, (editBg ? active.item.backgroundColor : active.item.color) ?? 'none', key.rightArrow ? 1 : -1);
      const val = next === 'none' ? undefined : next;
      patch(editBg ? { backgroundColor: val } : { color: val });
    } else if (input === 'f') setEditBg((b) => !b);
    else if (input === 'b' && active) patch({ bold: !active.item.bold });
    else if (input === 'd' && active) { const c = active.item.dim; patch({ dim: !c ? true : c === true ? 'parens' : undefined }); }
    else if (input === 'r' && active) patch({ color: undefined, backgroundColor: undefined, bold: undefined, dim: undefined });
    else if (input === 'c') onUpdate(widgets.map(({ color: _c, backgroundColor: _b, bold: _bo, dim: _d, ...rest }) => rest));
    else if (input === 's') setShowSep((s) => !s);
    else if (input === '#' && active && settings.colorLevel >= 2) setMode('hex');
    else if (input === 'a' && active && settings.colorLevel >= 2) setMode('ansi256');
    else if (input === 'g' && active && !editBg && settings.colorLevel >= 2) setMode('gradient');
  });

  if (mode === 'hex' || mode === 'ansi256') {
    const isHex = mode === 'hex';
    return (
      <TextPrompt
        title={isHex ? 'Enter 6-digit Hex Color (RRGGBB)' : 'Enter ANSI-256 Color Code (0-255)'}
        initialValue='' prefix={isHex ? '#' : 'ansi256:'} maxLength={isHex ? 6 : 3}
        filter={(ch) => (isHex ? /^[0-9a-fA-F]$/.test(ch) : /^\d$/.test(ch))}
        transform={(ch) => (isHex ? ch.toUpperCase() : ch)}
        hint='Enter apply, ESC cancel'
        onCancel={() => setMode(null)}
        onSubmit={(buf) => {
          if (isHex && /^[0-9A-F]{6}$/.test(buf)) patch(editBg ? { backgroundColor: `hex:${buf}` } : { color: `hex:${buf}` });
          else if (!isHex) { const n = Number.parseInt(buf, 10); if (Number.isInteger(n) && n >= 0 && n <= 255) patch(editBg ? { backgroundColor: `ansi256:${n}` } : { color: `ansi256:${n}` }); }
          setMode(null);
        }}
      />
    );
  }

  if (mode === 'gradient') {
    const lvl = settings.colorLevel === 3 ? 'truecolor' : 'ansi256';
    return (
      <Box flexDirection='column'>
        <Text bold>Select Foreground Gradient Preset</Text>
        <Text dimColor>↑↓ select, Enter apply, ESC cancel</Text>
        <Box flexDirection='column' marginTop={1}>
          {GRADIENT_PRESET_NAMES.map((n, i) => (
            <Text key={n}>{i === gradIdx ? '▶ ' : '  '}{applyColors(n, `gradient:${n}`, undefined, false, lvl)}</Text>
          ))}
        </Box>
      </Box>
    );
  }

  return (
    <Box flexDirection='column'>
      <Text bold>{`Edit Colors — Line ${lineNumber} (${editBg ? 'Background' : 'Foreground'})`}</Text>
      <Text dimColor>↑↓ widget, ←→ cycle color, (f) fg/bg, (b)old, (d)im, (a)nsi256, (#)hex, (g)radient, (r)eset, (c)lear all, (s)eparators, ESC back</Text>
      <Box flexDirection='column' marginTop={1}>
        {visible.length === 0 ? <Text dimColor>  (no colorable widgets on this line)</Text> : visible.map(({ item, idx }, i) => {
          const focused = i === Math.min(sel, visible.length - 1);
          const w = getWidget(item.type);
          const fg = getColorDisplayName(item.color ?? w?.getDefaultColor());
          const bg = item.backgroundColor ? ` / bg:${getColorDisplayName(item.backgroundColor)}` : '';
          const mods = [item.bold ? 'bold' : '', item.dim === true ? 'dim' : item.dim === 'parens' ? 'dim:parens' : ''].filter(Boolean).join(' ');
          return (
            <Text key={item.id || idx} color={focused ? 'cyan' : undefined} bold={focused}>
              {focused ? '▶ ' : '  '}{w?.getDisplayName() ?? item.type}
              <Text dimColor={!focused}>{`  [fg:${fg}${bg}${mods ? ` ${mods}` : ''}]`}</Text>
            </Text>
          );
        })}
      </Box>
    </Box>
  );
};

const SEP_PRESETS = ['\uE0B0', '\uE0B4', '\uE0B8', '\uE0BC', '|', '›'];
const START_CAPS = ['', '\uE0B6', '\uE0BA', '\uE0BE'];
const END_CAPS = ['', '\uE0B4', '\uE0B8', '\uE0BC', '\uE0B0'];

export const PowerlineSetup: React.FC<{ settings: Settings; onUpdate: (s: Settings) => void; onBack: () => void }> = ({
  settings, onUpdate, onBack,
}) => {
  const [sub, setSub] = useState<'menu' | 'themes' | 'seps' | 'customSep'>('menu');
  const pl = settings.powerline;
  const fontOk = useMemo(() => checkPowerlineFonts().installed, []);
  const themeNames = useMemo(() => getPowerlineThemeNames(), []);
  const [themeIdx, setThemeIdx] = useState(() => Math.max(0, themeNames.indexOf(pl.theme ?? 'nord-aurora')));
  const setPl = (patch: Partial<Settings['powerline']>) => onUpdate({ ...settings, powerline: { ...pl, ...patch } });

  useInput((input, key) => {
    if (sub === 'themes') {
      if (key.escape) setSub('menu');
      else if (key.upArrow || key.downArrow) {
        const next = (themeIdx + (key.downArrow ? 1 : -1) + themeNames.length) % themeNames.length;
        setThemeIdx(next);
        setPl({ theme: themeNames[next] });
      } else if (key.return) { setPl({ theme: themeNames[themeIdx] }); setSub('menu'); }
      return;
    }
    if (sub !== 'menu') return;
    if (key.escape) onBack();
    else if (input === 't') setPl({ enabled: !pl.enabled, theme: pl.theme ?? (!pl.enabled ? 'nord-aurora' : undefined) });
    else if (input === 'a' && pl.enabled) setPl({ autoAlign: !pl.autoAlign });
    else if (input === 'c' && pl.enabled) setPl({ continueThemeAcrossLines: !pl.continueThemeAcrossLines });
  });

  if (sub === 'themes') {
    return (
      <Box flexDirection='column'>
        <Text bold>Select Powerline Theme (live preview above)</Text>
        <Text dimColor>↑↓ preview theme, Enter confirm, ESC back</Text>
        <Box flexDirection='column' marginTop={1}>
          {themeNames.map((id, i) => {
            const active = i === themeIdx;
            return (
              <Text key={id} color={active ? 'cyan' : undefined} bold={active}>
                {active ? '▶ ' : '  '}{POWERLINE_THEMES[id].name}<Text dimColor={!active}>{` — ${POWERLINE_THEMES[id].description}`}</Text>
              </Text>
            );
          })}
        </Box>
      </Box>
    );
  }

  if (sub === 'customSep') {
    return (
      <TextPrompt
        title='Enter Custom Powerline Separator Glyph' initialValue={pl.separators[0] ?? '\uE0B0'}
        onCancel={() => setSub('seps')} onSubmit={(v) => { setPl({ separators: [v || '\uE0B0'] }); setSub('seps'); }}
      />
    );
  }

  if (sub === 'seps') {
    const rows: OptionRow[] = [
      { label: 'Separator Glyph', value: pl.separators.join(', ') || '\uE0B0', hint: '←→ cycle preset, Enter custom glyph', onAdjust: (d) => setPl({ separators: [cycle(SEP_PRESETS, pl.separators[0] ?? '\uE0B0', d)] }), onEnter: () => setSub('customSep') },
      { label: 'Invert Separator Background', value: pl.separatorInvertBackground[0] ? 'ON' : 'OFF', hint: '←→ or Space toggle', onAdjust: () => setPl({ separatorInvertBackground: [!pl.separatorInvertBackground[0]] }) },
      { label: 'Start Cap', value: pl.startCaps[0] || '(none)', hint: '←→ cycle cap preset', onAdjust: (d) => { const n = cycle(START_CAPS, pl.startCaps[0] ?? '', d); setPl({ startCaps: n ? [n] : [] }); } },
      { label: 'End Cap', value: pl.endCaps[0] || '(default separator)', hint: '←→ cycle cap preset', onAdjust: (d) => { const n = cycle(END_CAPS, pl.endCaps[0] ?? '', d); setPl({ endCaps: n ? [n] : [] }); } },
    ];
    return <OptionRows title='Powerline Separators & Caps' hint='↑↓ select, ←→ cycle, Enter edit, ESC back' rows={rows} onBack={() => setSub('menu')} />;
  }

  const yn = (b: boolean) => <Text color={b ? 'green' : 'red'}>{b ? '✓ Enabled' : '✗ Disabled'}</Text>;
  return (
    <Box flexDirection='column'>
      <Text bold>Powerline Setup</Text>
      <Box marginTop={1} flexDirection='column'>
        <Text>{'  Font Status: '}{fontOk ? <Text color='green'>✓ Powerline / Nerd Font detected</Text> : <Text color='yellow'>✗ No Powerline font detected (install a Nerd Font for arrows)</Text>}</Text>
        <Text>{'  Powerline Mode: '}{yn(pl.enabled)}<Text dimColor>  (t to toggle)</Text></Text>
        {pl.enabled && <>
          <Text>{'  Auto Align Columns: '}{yn(pl.autoAlign)}<Text dimColor>  (a to toggle)</Text></Text>
          <Text>{'  Continue Theme Across Lines: '}{yn(pl.continueThemeAcrossLines)}<Text dimColor>  (c to toggle)</Text></Text>
        </>}
      </Box>
      <List
        marginTop={1} showBackButton color='cyan'
        items={[
          { label: 'Select Powerline Theme', value: 'themes' as const, sublabel: `(${pl.theme ?? 'custom'})`, description: 'Choose from 14 built-in themes (Nord, Catppuccin, Dracula, Tokyo Night, Ocean, ...)' },
          { label: 'Configure Separators & Caps', value: 'seps' as const, description: 'Set Powerline separator glyphs, background inversion, startCaps, and endCaps' },
        ]}
        onSelect={(v) => (v === 'back' ? onBack() : setSub(v))}
      />
    </Box>
  );
};

const COLOR_LABELS = ['None (no ANSI colors)', 'ANSI 16-color', 'ANSI 256-color', 'TrueColor (24-bit RGB)'];

export const TerminalOptionsMenu: React.FC<{ settings: Settings; onUpdate: (s: Settings) => void; onBack: () => void }> = ({
  settings, onUpdate, onBack,
}) => {
  const [agyCfg, setAgyCfg] = useState(() => getAgyStatusLineConfig());
  const installed = isAgyInstalled();
  const updAgy = (opts: Parameters<typeof updateAgyStatusLineOptions>[0]) => { updateAgyStatusLineOptions(opts); setAgyCfg(getAgyStatusLineConfig()); };

  const rows: OptionRow[] = [
    { label: 'Color Level', value: COLOR_LABELS[settings.colorLevel] ?? String(settings.colorLevel), onAdjust: (d) => onUpdate({ ...settings, colorLevel: ((settings.colorLevel + d + 4) % 4) as ColorLevel }) },
    { label: 'Git Cache TTL (seconds)', value: String(settings.gitCacheTtlSeconds), onAdjust: (d) => onUpdate({ ...settings, gitCacheTtlSeconds: Math.max(0, Math.min(60, settings.gitCacheTtlSeconds + d)) }) },
    { label: 'Custom Command Cache TTL (seconds)', value: String(settings.customCommandCacheTtlSeconds), onAdjust: (d) => onUpdate({ ...settings, customCommandCacheTtlSeconds: Math.max(0, Math.min(60, settings.customCommandCacheTtlSeconds + d)) }) },
    ...(installed ? [
      { label: 'Antigravity statusLine.enabled', value: agyCfg?.enabled !== false ? 'true' : 'false', onAdjust: () => updAgy({ enabled: !(agyCfg?.enabled !== false) }) },
      { label: 'Antigravity statusLine.padding (blank lines above)', value: String(agyCfg?.padding ?? 0), onAdjust: (d: -1 | 1) => updAgy({ padding: Math.max(0, Math.min(10, (agyCfg?.padding ?? 0) + d)) }) },
      { label: 'Antigravity statusLine.stack_with_default', value: agyCfg?.stack_with_default ? 'true' : 'false', onAdjust: () => updAgy({ stack_with_default: !agyCfg?.stack_with_default }) },
    ] : []),
  ];

  return (
    <OptionRows
      title='Terminal & Antigravity CLI Options' hint='↑↓ select, ←→ adjust, ESC back' rows={rows}
      footer={!installed ? 'Install to Antigravity CLI from the main menu to edit statusLine.padding / stack_with_default.' : undefined}
      onBack={onBack}
    />
  );
};

export const GlobalOverridesMenu: React.FC<{ settings: Settings; onUpdate: (s: Settings) => void; onBack: () => void }> = ({
  settings, onUpdate, onBack,
}) => {
  const [editing, setEditing] = useState<'padding' | 'separator' | null>(null);
  const [nfIdx, setNfIdx] = useState(0);
  const fgColors = useMemo(() => ['none', ...COLOR_MAP.filter((c) => !c.isBackground).map((c) => c.name), ...GRADIENT_PRESET_NAMES.map((g) => `gradient:${g}`)], []);
  const bgColors = useMemo(() => ['none', ...COLOR_MAP.filter((c) => c.isBackground).map((c) => c.name)], []);
  const sides: DefaultPaddingSide[] = ['both', 'left', 'right'];

  if (editing) {
    return (
      <TextPrompt
        title={editing === 'padding' ? 'Edit Default Padding' : 'Edit Default Separator'} quote
        initialValue={(editing === 'padding' ? settings.defaultPadding : settings.defaultSeparator) ?? ''}
        hint='Enter save (empty clears), ESC cancel' onCancel={() => setEditing(null)}
        onSubmit={(v) => { onUpdate(editing === 'padding' ? { ...settings, defaultPadding: v || undefined } : { ...settings, defaultSeparator: v || undefined }); setEditing(null); }}
      />
    );
  }

  const kind = NUMBER_KINDS[nfIdx];
  const rows: OptionRow[] = [
    { label: 'Default Padding', value: settings.defaultPadding ? `"${settings.defaultPadding}"` : '(none)', onEnter: () => setEditing('padding') },
    { label: 'Padding Side', value: settings.defaultPaddingSide, onAdjust: (d) => onUpdate({ ...settings, defaultPaddingSide: cycle(sides, settings.defaultPaddingSide, d) }) },
    { label: 'Default Separator', value: settings.defaultSeparator ? `"${settings.defaultSeparator}"` : '(none — uses manual separators)', onEnter: () => setEditing('separator') },
    { label: 'Inherit Separator Colors', value: settings.inheritSeparatorColors ? 'ON' : 'OFF', onAdjust: () => onUpdate({ ...settings, inheritSeparatorColors: !settings.inheritSeparatorColors }) },
    { label: 'Global Bold', value: settings.globalBold ? 'ON' : 'OFF', onAdjust: () => onUpdate({ ...settings, globalBold: !settings.globalBold }) },
    { label: 'Minimalist Mode', value: settings.minimalistMode ? 'ON' : 'OFF', onAdjust: () => onUpdate({ ...settings, minimalistMode: !settings.minimalistMode }) },
    { label: 'Override Foreground', value: getColorDisplayName(settings.overrideForegroundColor), onAdjust: (d) => { const n = cycle(fgColors, settings.overrideForegroundColor ?? 'none', d); onUpdate({ ...settings, overrideForegroundColor: n === 'none' ? undefined : n }); } },
    { label: 'Override Background', value: getColorDisplayName(settings.overrideBackgroundColor), onAdjust: (d) => { const n = cycle(bgColors, settings.overrideBackgroundColor ?? 'none', d); onUpdate({ ...settings, overrideBackgroundColor: n === 'none' ? undefined : n }); } },
    {
      label: `Global Number Format (${kind})`, value: settings.numberFormat?.[kind]?.style ?? 'default',
      onAdjust: (d, isSpace) => {
        if (!isSpace) { setNfIdx((i) => (i + d + NUMBER_KINDS.length) % NUMBER_KINDS.length); return; }
        const nextStyle = getNextNumberStyle(settings.numberFormat?.[kind]?.style);
        const nextGlobal = { ...(settings.numberFormat ?? {}) };
        if (nextStyle) nextGlobal[kind] = { ...(nextGlobal[kind] ?? {}), style: nextStyle };
        else delete nextGlobal[kind];
        onUpdate({ ...settings, numberFormat: Object.keys(nextGlobal).length ? nextGlobal : undefined });
      },
    },
  ];
  return <OptionRows title='Global Overrides' hint='↑↓ select, ←→/Space toggle or cycle, Enter edit text, ESC back' rows={rows} onBack={onBack} />;
};

export const InstallMenu: React.FC<{
  binPath?: string; onFlash: (t: string, c?: 'green' | 'red' | 'yellow') => void; onStatusChanged: () => void; onBack: () => void;
}> = ({ binPath, onFlash, onStatusChanged, onBack }) => {
  const installed = isAgyInstalled();
  const existing = getAgyStatusLineConfig();
  const globalCmd = buildStatusLineCommand();
  const directCmd = buildStatusLineCommand(binPath);
  useInput((_, key) => { if (key.escape) onBack(); });

  const items: ListEntry<string>[] = installed ? [
    { label: `Toggle enabled (currently ${existing?.enabled !== false ? 'ON' : 'OFF'})`, value: 'toggle-enabled' },
    { label: `Toggle stack_with_default (currently ${existing?.stack_with_default ? 'ON' : 'OFF'})`, value: 'toggle-stack' },
    { label: 'Reinstall with current binary path', value: 'install-direct', description: directCmd },
    { label: 'Uninstall from Antigravity CLI', value: 'uninstall', description: `Removes statusLine from ${getAgySettingsPath()}` },
  ] : [
    { label: 'Install using global command (agy-statusline render)', value: 'install-global', description: 'Recommended when installed globally via npm install -g' },
    { label: 'Install using current Node + script path', value: 'install-direct', description: directCmd },
  ];

  return (
    <Box flexDirection='column'>
      <Text bold>Antigravity CLI Integration</Text>
      <Text dimColor>{`Target file: ${getAgySettingsPath()}`}</Text>
      {existing?.command && <Box marginTop={1}><Text color='yellow'>{`Current command: ${existing.command}`}</Text></Box>}
      <List
        marginTop={1} items={items} showBackButton color='cyan'
        onSelect={(val) => {
          try {
            if (val === 'back') return onBack();
            if (val === 'install-global' || val === 'install-direct') {
              const p = installAgyStatusLine(val === 'install-global' ? globalCmd : directCmd);
              onStatusChanged(); onFlash(`Installed to ${p}`, 'green'); onBack();
            } else if (val === 'toggle-enabled') {
              updateAgyStatusLineOptions({ enabled: !(existing?.enabled !== false) });
              onStatusChanged(); onFlash('Updated statusLine.enabled', 'green');
            } else if (val === 'toggle-stack') {
              updateAgyStatusLineOptions({ stack_with_default: !existing?.stack_with_default });
              onStatusChanged(); onFlash('Updated statusLine.stack_with_default', 'green');
            } else if (val === 'uninstall') {
              const p = uninstallAgyStatusLine();
              onStatusChanged(); onFlash(`Removed statusLine from ${p}`, 'yellow'); onBack();
            }
          } catch (err) { onFlash(err instanceof Error ? err.message : String(err), 'red'); }
        }}
      />
    </Box>
  );
};

export const ExportConfigDialog: React.FC<{ settings: Settings; onSuccess: (p: string) => void; onCancel: () => void }> = ({
  settings, onSuccess, onCancel,
}) => (
  <TextPrompt
    title='Export Configuration' subtitle='Enter destination JSON file path:'
    initialValue='~/agy-statusline-backup.json' hint='Enter export, ESC cancel' onCancel={onCancel}
    onSubmit={(p) => { try { onSuccess(exportConfig(p.trim(), settings)); } catch (e) { return e instanceof Error ? e.message : String(e); } }}
  />
);

export const ImportConfigDialog: React.FC<{ onLoaded: (r: ImportResult) => void; onCancel: () => void }> = ({
  onLoaded, onCancel,
}) => (
  <TextPrompt
    title='Import ccstatusline / agy-statusline Configuration' subtitle='Enter source settings.json path:'
    initialValue='~/.config/ccstatusline/settings.json' hint='Enter preview import, ESC cancel' onCancel={onCancel}
    onSubmit={(p) => { try { onLoaded(validateImportFile(p.trim())); } catch (e) { return e instanceof Error ? e.message : String(e); } }}
  />
);

export const ImportPreviewDialog: React.FC<{ result: ImportResult; onApply: (m: 'replace' | 'merge') => void; onCancel: () => void }> = ({
  result, onApply, onCancel,
}) => {
  const [mode, setMode] = useState<'replace' | 'merge'>('replace');
  useInput((input, key) => {
    if (key.escape) onCancel();
    else if (key.leftArrow || key.rightArrow || key.tab) setMode((m) => (m === 'replace' ? 'merge' : 'replace'));
    else if (input === 'r') onApply('replace');
    else if (input === 'm') onApply('merge');
    else if (key.return) onApply(mode);
  });
  return (
    <Box flexDirection='column'>
      <Text bold>{`Import Preview — Kept ${result.kept.length} items, ${result.warnings.length} warnings`}</Text>
      {result.warnings.length > 0 && (
        <Box flexDirection='column' marginTop={1}>
          {result.warnings.slice(0, 8).map((w, i) => <Text key={i} color='yellow'>{`  ⚠ ${w}`}</Text>)}
          {result.warnings.length > 8 && <Text dimColor>{`  ... and ${result.warnings.length - 8} more warnings`}</Text>}
        </Box>
      )}
      <Box marginTop={1} gap={3}>
        <Text color={mode === 'replace' ? 'cyan' : undefined} bold={mode === 'replace'}>{mode === 'replace' ? '▶ [Replace config (r)]' : '  [Replace config (r)]'}</Text>
        <Text color={mode === 'merge' ? 'cyan' : undefined} bold={mode === 'merge'}>{mode === 'merge' ? '▶ [Merge lines (m)]' : '  [Merge lines (m)]'}</Text>
      </Box>
      <Box marginTop={1}><Text dimColor>←→/Tab choose mode, Enter apply to draft (then Ctrl+S / Save & Exit), ESC cancel</Text></Box>
    </Box>
  );
};
