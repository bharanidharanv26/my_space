import { z } from 'zod';
export const idSchema = z.string().min(1).max(100).regex(/^[\w-]+$/);
export const desktopItemIdSchema = z.string().regex(/^[0-9a-f]{32}$/);
const title = z.string().trim().min(1, 'A title is required').max(250);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(value => !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value, 'Invalid date');
const dateTime = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/).refine(value => date.safeParse(value.slice(0, 10)).success && Number(value.slice(11, 13)) < 24 && Number(value.slice(14, 16)) < 60 && !Number.isNaN(Date.parse(value)), 'Invalid date and time');
export const taskSchema = z.object({ id: idSchema.optional(), title, description: z.string().max(20000), due_date: date.nullable(), priority: z.enum(['Low', 'Medium', 'High']), completed: z.boolean(), reminder_at: dateTime.nullable().default(null) }).strict();
export const eventSchema = z.object({ id: idSchema.optional(), title, description: z.string().max(20000), start_date: dateTime, end_date: dateTime, reminder_at: dateTime.nullable().default(null) }).strict().refine(v => v.end_date >= v.start_date, 'End must be after start');
export const noteSchema = z.object({ id: idSchema.optional(), title: z.string().max(250), content: z.string().max(200000), date: date.nullable().default(null) }).strict();
const color = z.string().regex(/^#[0-9a-fA-F]{6}$/);
const font = z.enum(['Segoe UI', 'Georgia', 'Arial', 'Consolas', 'Trebuchet MS', 'JetBrains Mono', 'IBM Plex Mono', 'Fira Code']);
const widgetId = z.enum(['clock', 'calendar', 'tasks', 'notes', 'weather','reminders']);
const style = z.object({ opacity: z.number().min(5).max(95), blur: z.number().min(0).max(40), color, fontSize: z.number().min(11).max(24), radius: z.number().min(0).max(40) }).strict();
const gridItem = z.object({ i: widgetId, x: z.number().int().min(0).max(12), y: z.number().int().min(0).max(500), w: z.number().int().min(1).max(12), h: z.number().int().min(2).max(50), minW: z.number().int().min(1).max(12).optional(), minH: z.number().int().min(1).max(50).optional() }).strict();
export const layoutsSchema = z.record(z.enum(['lg', 'md', 'sm']), z.array(gridItem).max(6).refine(items => new Set(items.map(i => i.i)).size === items.length, 'Duplicate widgets'));
export const settingsSchema = z.object({
  theme: z.string().max(80), appearance: z.enum(['dark', 'light']), accent: color, text: color,
  opacity: z.number().min(5).max(95), blur: z.number().min(0).max(40), radius: z.number().min(0).max(40), fontFamily: font, fontSize: z.number().min(11).max(24),
  wallpaperId: idSchema, dim: z.number().min(0).max(70), rotation: z.boolean(), rotationMinutes: z.number().min(1).max(1440),
  clock24: z.boolean(), clockSize: z.number().min(32).max(150), clockFont: font, clockColor: color, clockAlign: z.enum(['left', 'center', 'right']),
  visible: z.record(widgetId, z.boolean()), widgetStyles: z.partialRecord(widgetId, style), layouts: layoutsSchema,
  startup: z.boolean(), notifications: z.boolean(), fullScreen: z.boolean(),
  themeMode: z.enum(['classic', 'manual', 'automatic']).default('classic'), clockSeconds: z.boolean().default(true), weekStart: z.enum(['monday','sunday']).default('monday'), defaultPriority: z.enum(['Low','Medium','High']).default('Medium'),
  widgetOrder: z.array(widgetId).max(6).refine(v => new Set(v).size === v.length).default(['clock','calendar','tasks','notes','reminders']),
  sidebarVisible: z.boolean().default(true), monitorId: z.number().int().nullable().default(null), sidebarWidth: z.number().min(18).max(45).default(22), sidebarHeight: z.number().min(35).max(100).default(97), offsetX: z.number().int().min(0).max(12000).default(10), offsetY: z.number().int().min(0).max(12000).default(10),
  weather: z.object({ enabled: z.boolean(), provider: z.enum(['', 'open-meteo']), latitude: z.number().min(-90).max(90), longitude: z.number().min(-180).max(180), location: z.string().max(100) }).strict(),
}).strict();
