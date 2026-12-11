import type { Settings, Layouts } from './types';
export const defaultLayouts: Layouts = {
  lg: [
    { i: 'clock', x: 0, y: 0, w: 7, h: 4, minW: 3, minH: 3 },
    { i: 'calendar', x: 7, y: 0, w: 5, h: 11, minW: 3, minH: 6 },
    { i: 'tasks', x: 0, y: 4, w: 4, h: 7, minW: 3, minH: 4 },
    { i: 'notes', x: 4, y: 4, w: 3, h: 7, minW: 3, minH: 4 },
    { i: 'weather', x: 7, y: 11, w: 5, h: 3, minW: 3, minH: 3 },
  ],
  md: [
    { i: 'clock', x: 0, y: 0, w: 6, h: 4, minW: 3, minH: 3 },
    { i: 'calendar', x: 6, y: 0, w: 6, h: 8, minW: 3, minH: 6 },
    { i: 'tasks', x: 0, y: 4, w: 6, h: 7, minW: 3, minH: 4 },
    { i: 'notes', x: 6, y: 8, w: 6, h: 5, minW: 3, minH: 4 },
    { i: 'weather', x: 0, y: 11, w: 6, h: 3, minW: 3, minH: 3 },
  ],
  sm: [
    { i: 'clock', x: 0, y: 0, w: 4, h: 4, minW: 2, minH: 3 },
    { i: 'tasks', x: 0, y: 4, w: 4, h: 7, minW: 2, minH: 4 },
    { i: 'calendar', x: 0, y: 11, w: 4, h: 8, minW: 2, minH: 6 },
    { i: 'notes', x: 0, y: 19, w: 4, h: 6, minW: 2, minH: 4 },
    { i: 'weather', x: 0, y: 25, w: 4, h: 3, minW: 2, minH: 3 },
  ],
};
export const defaultSettings: Settings = {
  theme: 'Classic Hacker', appearance: 'dark', accent: '#39FF88', text: '#E0F2E5', opacity: 88, blur: 16, radius: 8,
  fontFamily: 'Consolas', fontSize: 12, wallpaperId: 'bundled-alpine', dim: 24,
  rotation: false, rotationMinutes: 30, clock24: false, clockSize: 34, clockFont: 'Consolas', clockColor: '#E0F2E5', clockAlign: 'left',
  visible: { clock: true, calendar: true, tasks: true, notes: true, weather: false, reminders:true }, widgetStyles: {}, layouts: defaultLayouts,
  startup: false, notifications: true, fullScreen: false,
  themeMode: 'classic', clockSeconds: true, weekStart: 'monday', defaultPriority: 'Medium', widgetOrder: ['clock', 'calendar', 'tasks', 'notes','reminders'],
  sidebarVisible: true, monitorId: null, sidebarWidth: 22, sidebarHeight: 97, offsetX: 10, offsetY: 10,
  weather: { enabled: false, provider: '', latitude: 51.5072, longitude: -0.1276, location: 'London' },
};
export const bundledWallpapers = [
  { id: 'bundled-alpine', name: 'Alpine stillness', file: 'alpine.jpg', category: 'Mountains' },
  { id: 'bundled-forest', name: 'The quiet forest', file: 'forest.jpg', category: 'Nature' },
  { id: 'bundled-cosmos', name: 'After midnight', file: 'cosmos.jpg', category: 'Space' },
  { id: 'bundled-flow', name: 'Soft currents', file: 'flow.jpg', category: 'Abstract' },
  { id: 'bundled-dunes', name: 'A little less', file: 'dunes.jpg', category: 'Minimal' },
  { id: 'bundled-lake', name: 'First light', file: 'lake.jpg', category: 'Nature' },
];
