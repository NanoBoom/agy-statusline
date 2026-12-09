import { Box, Text, useApp, useInput } from 'ink';
import React, { useCallback, useEffect, useState } from 'react';
import type { Settings, WidgetItem } from '../types/Settings';
import { isAgyInstalled } from '../utils/agy-settings';
import { applyImport, cloneSettings, getConfigLoadError, getConfigPath, loadSettings, saveSettings, type ImportResult } from '../utils/config';
import { ItemsEditor } from './ItemsEditor';
import {
  ColorMenu, ExportConfigDialog, GlobalOverridesMenu, ImportConfigDialog, ImportPreviewDialog,
  InstallMenu, LineSelector, MainMenu, PowerlineSetup, TerminalOptionsMenu, type MainMenuOption,
} from './menus';
import { ConfirmDialog, StatusLinePreview } from './primitives';

type Screen =
  | 'main' | 'lines' | 'items' | 'colorLines' | 'colors' | 'powerline'
  | 'terminalConfig' | 'globalOverrides' | 'install' | 'exportConfig'
  | 'importConfig' | 'importPreview' | 'confirmExit';

export const App: React.FC<{ version: string; binPath?: string; initialImport?: ImportResult }> = ({
  version, binPath, initialImport,
}) => {
  const { exit } = useApp();
  const [settings, setSettings] = useState<Settings>(() => loadSettings());
  const [hasChanges, setHasChanges] = useState(false);
  const [screen, setScreen] = useState<Screen>(initialImport ? 'importPreview' : 'main');
  const [selectedLine, setSelectedLine] = useState(0);
  const [mainSel, setMainSel] = useState(0);
  const [previewWidgets, setPreviewWidgets] = useState<WidgetItem[] | null>(null);
  const [installed, setInstalled] = useState(() => isAgyInstalled());
  const [width, setWidth] = useState(() => process.stdout.columns || 80);
  const [pendingImport, setPendingImport] = useState<ImportResult | null>(initialImport ?? null);
  const [flash, setFlash] = useState<{ text: string; color: 'green' | 'red' | 'yellow' } | null>(() => {
    const err = getConfigLoadError();
    return err ? { text: `Config load error (${err}) — showing defaults`, color: 'yellow' } : null;
  });

  useEffect(() => {
    const onResize = () => setWidth(process.stdout.columns || 80);
    process.stdout.on('resize', onResize);
    return () => { process.stdout.off('resize', onResize); };
  }, []);

  const showFlash = useCallback((text: string, color: 'green' | 'red' | 'yellow' = 'green') => setFlash({ text, color }), []);
  const update = useCallback((next: Settings) => { setSettings(next); setHasChanges(true); setFlash(null); }, []);
  const save = useCallback((): boolean => {
    try { saveSettings(settings); setHasChanges(false); showFlash(`Saved to ${getConfigPath()}`, 'green'); return true; }
    catch (err) { showFlash(err instanceof Error ? err.message : String(err), 'red'); return false; }
  }, [settings, showFlash]);

  useInput((input, key) => { if (key.ctrl && input === 's') save(); });

  const previewLines =
    screen === 'importPreview' && pendingImport ? pendingImport.settings.lines :
    screen === 'items' && previewWidgets ? settings.lines.map((l, i) => (i === selectedLine ? previewWidgets : l)) :
    settings.lines;
  const previewSettings = screen === 'importPreview' && pendingImport ? pendingImport.settings : settings;
  const updateLine = (line: WidgetItem[]) => update({ ...settings, lines: settings.lines.map((l, i) => (i === selectedLine ? line : l)) });

  const onMainSelect = (opt: MainMenuOption) => {
    setFlash(null);
    if (opt === 'save') { if (save()) exit(); }
    else if (opt === 'exit') { if (hasChanges) setScreen('confirmExit'); else exit(); }
    else setScreen(opt === 'colors' ? 'colorLines' : opt);
  };

  return (
    <Box flexDirection='column' paddingX={1}>
      <StatusLinePreview lines={previewLines} terminalWidth={width} settings={previewSettings} />
      {flash && <Box marginBottom={1}><Text color={flash.color}>{flash.text}</Text></Box>}
      {screen === 'main' && <MainMenu version={version} hasChanges={hasChanges} isInstalled={installed} settings={settings} initialSelection={mainSel} onSelectionChange={setMainSel} onSelect={onMainSelect} />}
      {(screen === 'lines' || screen === 'colorLines') && (
        <LineSelector
          lines={settings.lines} initialSelection={selectedLine} onSelectionChange={setSelectedLine}
          onSelectLine={(i) => { setSelectedLine(i); setScreen(screen === 'lines' ? 'items' : 'colors'); }}
          onUpdateLines={(lines) => update({ ...settings, lines })} onBack={() => setScreen('main')}
        />
      )}
      {screen === 'items' && (
        <ItemsEditor
          widgets={settings.lines[selectedLine] ?? []} lineNumber={selectedLine + 1} settings={settings}
          onUpdate={updateLine} onPreviewChange={setPreviewWidgets}
          onBack={() => { setPreviewWidgets(null); setScreen('lines'); }}
        />
      )}
      {screen === 'colors' && <ColorMenu widgets={settings.lines[selectedLine] ?? []} lineNumber={selectedLine + 1} settings={settings} onUpdate={updateLine} onBack={() => setScreen('colorLines')} />}
      {screen === 'powerline' && <PowerlineSetup settings={settings} onUpdate={update} onBack={() => setScreen('main')} />}
      {screen === 'terminalConfig' && <TerminalOptionsMenu settings={settings} onUpdate={update} onBack={() => setScreen('main')} />}
      {screen === 'globalOverrides' && <GlobalOverridesMenu settings={settings} onUpdate={update} onBack={() => setScreen('main')} />}
      {screen === 'install' && <InstallMenu binPath={binPath} onFlash={showFlash} onStatusChanged={() => setInstalled(isAgyInstalled())} onBack={() => setScreen('main')} />}
      {screen === 'exportConfig' && <ExportConfigDialog settings={settings} onSuccess={(p) => { showFlash(`Exported config to ${p}`, 'green'); setScreen('main'); }} onCancel={() => setScreen('main')} />}
      {screen === 'importConfig' && <ImportConfigDialog onLoaded={(r) => { setPendingImport(r); setScreen('importPreview'); }} onCancel={() => setScreen('main')} />}
      {screen === 'importPreview' && pendingImport && (
        <ImportPreviewDialog
          result={pendingImport}
          onApply={(mode) => {
            update(applyImport(cloneSettings(settings), pendingImport.settings, mode, pendingImport.presentKeys));
            setPendingImport(null); setScreen('main');
            showFlash(`Imported config (${mode}) — press Ctrl+S or Save & Exit to write`, 'green');
          }}
          onCancel={() => { setPendingImport(null); setScreen('main'); }}
        />
      )}
      {screen === 'confirmExit' && <ConfirmDialog message='You have unsaved changes. Exit without saving?' onConfirm={() => exit()} onCancel={() => setScreen('main')} />}
    </Box>
  );
};
