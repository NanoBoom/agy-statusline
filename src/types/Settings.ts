import { z } from 'zod';
import { ColorLevelSchema } from './ColorLevel';
import { GlobalNumberFormatSchema } from './NumberFormat';
import { PowerlineConfigSchema } from './PowerlineConfig';
import { WidgetItemSchema } from './Widget';

export const CURRENT_VERSION = 4;

export const DefaultPaddingSideSchema = z.enum(['both', 'left', 'right']);
export type DefaultPaddingSide = z.infer<typeof DefaultPaddingSideSchema>;

export const SettingsSchema = z.object({
  version: z.number().default(CURRENT_VERSION),
  lines: z
    .array(z.array(WidgetItemSchema))
    .min(1)
    .default([
      [
        { id: '1', type: 'agent-state' },
        { id: '2', type: 'separator' },
        { id: '3', type: 'model', color: 'cyan' },
        { id: '4', type: 'separator' },
        { id: '5', type: 'context-percentage', color: 'yellow' },
        { id: '6', type: 'separator' },
        { id: '7', type: 'git-branch', color: 'magenta' },
        { id: '8', type: 'separator' },
        { id: '9', type: 'git-changes', color: 'yellow' },
      ],
      [],
      [],
    ]),
  colorLevel: ColorLevelSchema.default(2),
  defaultSeparator: z.string().optional(),
  defaultPadding: z.string().optional(),
  defaultPaddingSide: DefaultPaddingSideSchema.default('both'),
  inheritSeparatorColors: z.boolean().default(false),
  overrideBackgroundColor: z.string().optional(),
  overrideForegroundColor: z.string().optional(),
  globalBold: z.boolean().default(false),
  numberFormat: GlobalNumberFormatSchema.optional(),
  gitCacheTtlSeconds: z.number().min(0).max(60).default(5),
  customCommandCacheTtlSeconds: z.number().min(0).max(60).default(0),
  minimalistMode: z.boolean().default(false),
  powerline: PowerlineConfigSchema.default({
    enabled: false,
    separators: ['\uE0B0'],
    separatorInvertBackground: [false],
    startCaps: [],
    endCaps: [],
    theme: undefined,
    autoAlign: false,
    continueThemeAcrossLines: false,
  }),
});

export type Settings = z.infer<typeof SettingsSchema>;

export const DEFAULT_SETTINGS: Settings = SettingsSchema.parse({});
