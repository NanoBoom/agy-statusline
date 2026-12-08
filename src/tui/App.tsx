import { Box, Text, useApp, useInput } from 'ink';
import React, { useCallback, useEffect, useState } from 'react';
import type { Settings } from '../types/Settings';
import type { WidgetItem } from '../types/Widget';
import { isAgyInstalled } from '../utils/agy-settings';
import {
  applyImport,
  cloneSettings,
  getConfigLoadError,
  getConfigPath,
  loadSettings,
  saveSettings,
  type ImportResult,
} from '../utils/config';
import { ColorMenu } from './components/ColorMenu';
import { ConfirmDialog } from './components/ConfirmDialog';
import { ExportConfigDialog } from './components/ExportConfigDialog';
import { GlobalOverridesMenu } from './components/GlobalOverridesMenu';
import { ImportConfigDialog } from './components/ImportConfigDialog';
import { ImportPreviewDialog } from './components/ImportPreviewDialog';
import { InstallMenu } from './components/InstallMenu';
import { ItemsEditor } from './components/ItemsEditor';
import { LineSelector } from './components/LineSelector';
import { MainMenu, type MainMenuOption } from './components/MainMenu';
import { PowerlineSetup } from './components/PowerlineSetup';
import { StatusLinePreview } from './components/StatusLinePreview';
import { TerminalOptionsMenu } from './components/TerminalOptionsMenu';

type Screen =
  | 'main'
  | 'lines'
  | 'items'
  | 'colorLines'
  | 'colors'
  | 'powerline'
  | 'terminalConfig'
  | 'globalOverrides'
  | 'install'
  | 'exportConfig'
  | 'importConfig'
  | 'importPreview'
  | 'confirmExit';

export interface AppProps {
  version: string;
  binPath?: string;
  initialImport?: ImportResult;
}

export const App: React.FC<AppProps> = ({ version, binPath, initialImport }) => {
  const { exit } = useApp();
  const [settings, setSettings] = useState<Settings>(() => loadSettings());
  const [hasChanges, setHasChanges] = useState(false);
  const [screen, setScreen] = useState<Screen>(initialImport ? 'importPreview' : 'main');
  const [selectedLine, setSelectedLine] = useState(0);
  const [mainMenuSelection, setMainMenuSelection] = useState(0);
  const [previewWidgets, setPreviewWidgets] = useState<WidgetItem[] | null>(null);
  const [installed, setInstalled] = useState(() => isAgyInstalled());
  const [terminalWidth, setTerminalWidth] = useState(() => process.stdout.columns || 80);
  const [pendingImport, setPendingImport] = useState<ImportResult | null>(initialImport ?? null);
  const [flash, setFlash] = useState<{ text: string; color: 'green' | 'red' | 'yellow' } | null>(
    () => {
      const err = getConfigLoadError();
      return err
        ? { text: `Config load error (${err}) — showing defaults`, color: 'yellow' }
        : null;
    },
  );

  useEffect(() => {
    const onResize = () => setTerminalWidth(process.stdout.columns || 80);
    process.stdout.on('resize', onResize);
    return () => {
      process.stdout.off('resize', onResize);
    };
  }, []);

  const showFlash = useCallback((text: string, color: 'green' | 'red' | 'yellow' = 'green') => {
    setFlash({ text, color });
  }, []);

  const updateSettings = useCallback((next: Settings) => {
    setSettings(next);
    setHasChanges(true);
    setFlash(null);
  }, []);

  const handleSave = useCallback((): boolean => {
    try {
      saveSettings(settings);
      setHasChanges(false);
      showFlash(`Saved to ${getConfigPath()}`, 'green');
      return true;
    } catch (err) {
      showFlash(err instanceof Error ? err.message : String(err), 'red');
      return false;
    }
  }, [settings, showFlash]);

  useInput((input, key) => {
    if (key.ctrl && input === 's') {
      handleSave();
    }
  });

  const previewLines = (() => {
    if (screen === 'importPreview' && pendingImport) {
      return pendingImport.settings.lines;
    }
    if (screen === 'items' && previewWidgets) {
      return settings.lines.map((l, idx) => (idx === selectedLine ? previewWidgets : l));
    }
    return settings.lines;
  })();

  const previewSettings =
    screen === 'importPreview' && pendingImport ? pendingImport.settings : settings;

  const handleMainSelect = (opt: MainMenuOption) => {
    setFlash(null);
    if (opt === 'save') {
      if (handleSave()) exit();
    } else if (opt === 'exit') {
      if (hasChanges) setScreen('confirmExit');
      else exit();
    } else if (opt === 'colors') {
      setScreen('colorLines');
    } else {
      setScreen(opt);
    }
  };

  return (
    <Box flexDirection='column' paddingX={1}>
      <StatusLinePreview
        lines={previewLines}
        terminalWidth={terminalWidth}
        settings={previewSettings}
      />

      {flash && (
        <Box marginBottom={1}>
          <Text color={flash.color}>{flash.text}</Text>
        </Box>
      )}

      {screen === 'main' && (
        <MainMenu
          version={version}
          hasChanges={hasChanges}
          isInstalled={installed}
          settings={settings}
          initialSelection={mainMenuSelection}
          onSelectionChange={setMainMenuSelection}
          onSelect={handleMainSelect}
        />
      )}

      {screen === 'lines' && (
        <LineSelector
          lines={settings.lines}
          initialSelection={selectedLine}
          onSelectionChange={setSelectedLine}
          onSelectLine={(idx) => {
            setSelectedLine(idx);
            setScreen('items');
          }}
          onUpdateLines={(lines) => updateSettings({ ...settings, lines })}
          onBack={() => setScreen('main')}
        />
      )}

      {screen === 'items' && (
        <ItemsEditor
          widgets={settings.lines[selectedLine] ?? []}
          lineNumber={selectedLine + 1}
          settings={settings}
          onUpdate={(line) => {
            const nextLines = settings.lines.map((l, i) => (i === selectedLine ? line : l));
            updateSettings({ ...settings, lines: nextLines });
          }}
          onPreviewChange={setPreviewWidgets}
          onBack={() => {
            setPreviewWidgets(null);
            setScreen('lines');
          }}
        />
      )}

      {screen === 'colorLines' && (
        <LineSelector
          lines={settings.lines}
          initialSelection={selectedLine}
          onSelectionChange={setSelectedLine}
          onSelectLine={(idx) => {
            setSelectedLine(idx);
            setScreen('colors');
          }}
          onUpdateLines={(lines) => updateSettings({ ...settings, lines })}
          onBack={() => setScreen('main')}
        />
      )}

      {screen === 'colors' && (
        <ColorMenu
          widgets={settings.lines[selectedLine] ?? []}
          lineNumber={selectedLine + 1}
          settings={settings}
          onUpdate={(line) => {
            const nextLines = settings.lines.map((l, i) => (i === selectedLine ? line : l));
            updateSettings({ ...settings, lines: nextLines });
          }}
          onBack={() => setScreen('colorLines')}
        />
      )}

      {screen === 'powerline' && (
        <PowerlineSetup
          settings={settings}
          onUpdate={updateSettings}
          onBack={() => setScreen('main')}
        />
      )}

      {screen === 'terminalConfig' && (
        <TerminalOptionsMenu
          settings={settings}
          onUpdate={updateSettings}
          onBack={() => setScreen('main')}
        />
      )}

      {screen === 'globalOverrides' && (
        <GlobalOverridesMenu
          settings={settings}
          onUpdate={updateSettings}
          onBack={() => setScreen('main')}
        />
      )}

      {screen === 'install' && (
        <InstallMenu
          binPath={binPath}
          onFlash={showFlash}
          onStatusChanged={() => setInstalled(isAgyInstalled())}
          onBack={() => setScreen('main')}
        />
      )}

      {screen === 'exportConfig' && (
        <ExportConfigDialog
          settings={settings}
          onSuccess={(savedPath) => {
            showFlash(`Exported config to ${savedPath}`, 'green');
            setScreen('main');
          }}
          onCancel={() => setScreen('main')}
        />
      )}

      {screen === 'importConfig' && (
        <ImportConfigDialog
          onLoaded={(res) => {
            setPendingImport(res);
            setScreen('importPreview');
          }}
          onCancel={() => setScreen('main')}
        />
      )}

      {screen === 'importPreview' && pendingImport && (
        <ImportPreviewDialog
          result={pendingImport}
          onApply={(mode) => {
            const next = applyImport(
              cloneSettings(settings),
              pendingImport.settings,
              mode,
              pendingImport.presentKeys,
            );
            updateSettings(next);
            setPendingImport(null);
            setScreen('main');
            showFlash(`Imported config (${mode}) — press Ctrl+S or Save & Exit to write`, 'green');
          }}
          onCancel={() => {
            setPendingImport(null);
            setScreen('main');
          }}
        />
      )}

      {screen === 'confirmExit' && (
        <ConfirmDialog
          message='You have unsaved changes. Exit without saving?'
          onConfirm={() => exit()}
          onCancel={() => setScreen('main')}
        />
      )}
    </Box>
  );
};
