import { render } from 'ink';
import React from 'react';
import type { ImportResult } from '../utils/config';
import { App } from './App';

export async function runTUI(options: {
  version: string;
  binPath?: string;
  initialImport?: ImportResult;
}): Promise<void> {
  process.stdout.write('\x1b[?1049h\x1b[H');
  const instance = render(
    React.createElement(App, {
      version: options.version,
      binPath: options.binPath,
      initialImport: options.initialImport,
    }),
  );
  try {
    await instance.waitUntilExit();
  } finally {
    process.stdout.write('\x1b[?1049l');
  }
}
