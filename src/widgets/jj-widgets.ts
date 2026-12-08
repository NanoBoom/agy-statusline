import type { JjContextData, RenderContext } from '../types/RenderContext';
import type { Widget, WidgetEditorDisplay, WidgetItem } from '../types/Widget';
import { getJjData } from '../utils/jj';
import { PREVIEW_JJ } from './shared/preview-data';
import { PLACEHOLDER_VALUE, formatRawOrLabeledValue } from './shared/raw-or-labeled';

function resolveJj(context: RenderContext): JjContextData {
  if (context.isPreview) return PREVIEW_JJ;
  return getJjData(context);
}

function makeJjFieldWidget(
  displayName: string,
  description: string,
  defaultColor: string,
  label: string,
  select: (jj: JjContextData) => string | null | undefined,
): new () => Widget {
  return class implements Widget {
    getDefaultColor(): string { return defaultColor; }
    getDescription(): string { return description; }
    getDisplayName(): string { return displayName; }
    getCategory(): string { return 'Jujutsu'; }
    supportsRawValue(): boolean { return true; }
    supportsColors(): boolean { return true; }
    getLabelPrefix(): string { return label; }
    getEditorDisplay(): WidgetEditorDisplay { return { displayText: displayName }; }
    render(item: WidgetItem, context: RenderContext): string | null {
      const jj = resolveJj(context);
      if (!jj.isJjRepo) return null;
      const val = select(jj);
      if (!val) return null;
      return item.rawValue ? val : formatRawOrLabeledValue(item, label, val);
    }
  };
}

export const JjBookmarksWidget = makeJjFieldWidget('JJ Bookmarks', 'Jujutsu bookmarks on @', 'magenta', '', (j) => j.bookmarks);
export const JjWorkspaceWidget = makeJjFieldWidget('JJ Workspace', 'Current Jujutsu workspace name', 'cyan', 'ws:', (j) => j.workspace);
export const JjRootDirWidget = makeJjFieldWidget('JJ Root Dir', 'Jujutsu repository root folder name', 'blue', '', (j) => j.rootDir);
export const JjDescriptionWidget = makeJjFieldWidget('JJ Description', 'First line of current JJ change description', 'white', '', (j) => j.description);
export const JjRevisionWidget = makeJjFieldWidget('JJ Revision', 'Short JJ change ID for @', 'brightBlack', '', (j) => j.revision);

export class JjChangesWidget implements Widget {
  getDefaultColor(): string { return 'yellow'; }
  getDescription(): string { return 'Jujutsu working copy diff insertions and deletions'; }
  getDisplayName(): string { return 'JJ Changes'; }
  getCategory(): string { return 'Jujutsu'; }
  supportsRawValue(): boolean { return false; }
  supportsColors(): boolean { return true; }
  getEditorDisplay(): WidgetEditorDisplay { return { displayText: this.getDisplayName() }; }
  render(_item: WidgetItem, context: RenderContext): string | null {
    const jj = resolveJj(context);
    if (!jj.isJjRepo) return null;
    if (jj.insertions === undefined && jj.deletions === undefined) {
      return `+${PLACEHOLDER_VALUE} −${PLACEHOLDER_VALUE}`;
    }
    const ins = jj.insertions ?? 0;
    const del = jj.deletions ?? 0;
    if (ins === 0 && del === 0) return null;
    return `+${ins} −${del}`;
  }
}

export class JjInsertionsWidget implements Widget {
  getDefaultColor(): string { return 'green'; }
  getDescription(): string { return 'Jujutsu diff insertion line count'; }
  getDisplayName(): string { return 'JJ Insertions'; }
  getCategory(): string { return 'Jujutsu'; }
  supportsRawValue(): boolean { return true; }
  supportsColors(): boolean { return true; }
  getLabelPrefix(): string { return '+'; }
  getEditorDisplay(): WidgetEditorDisplay { return { displayText: this.getDisplayName() }; }
  render(item: WidgetItem, context: RenderContext): string | null {
    const jj = resolveJj(context);
    if (!jj.isJjRepo) return null;
    if (typeof jj.insertions !== 'number' || !Number.isFinite(jj.insertions)) {
      return formatRawOrLabeledValue(item, '+', PLACEHOLDER_VALUE);
    }
    if (jj.insertions === 0) return null;
    return formatRawOrLabeledValue(item, '+', String(jj.insertions));
  }
}

export class JjDeletionsWidget implements Widget {
  getDefaultColor(): string { return 'red'; }
  getDescription(): string { return 'Jujutsu diff deletion line count'; }
  getDisplayName(): string { return 'JJ Deletions'; }
  getCategory(): string { return 'Jujutsu'; }
  supportsRawValue(): boolean { return true; }
  supportsColors(): boolean { return true; }
  getLabelPrefix(): string { return '−'; }
  getEditorDisplay(): WidgetEditorDisplay { return { displayText: this.getDisplayName() }; }
  render(item: WidgetItem, context: RenderContext): string | null {
    const jj = resolveJj(context);
    if (!jj.isJjRepo) return null;
    if (typeof jj.deletions !== 'number' || !Number.isFinite(jj.deletions)) {
      return formatRawOrLabeledValue(item, '−', PLACEHOLDER_VALUE);
    }
    if (jj.deletions === 0) return null;
    return formatRawOrLabeledValue(item, '−', String(jj.deletions));
  }
}
