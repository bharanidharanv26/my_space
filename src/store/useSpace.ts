import { create } from 'zustand';
import { defaultSettings } from '../../shared/defaults';
import type { Settings, Task, Wallpaper, WallpaperChange } from '../../shared/types';

type Store = {
  tasks: Task[];
  wallpapers: Wallpaper[];
  settings: Settings;
  loaded: boolean;
  message: string;
  error: string;
  busy: boolean;
  reload(): Promise<void>;
  addTask(title: string): Promise<void>;
  toggleTask(task: Task): Promise<void>;
  removeTask(id: string): Promise<void>;
  changeWallpaper(): Promise<WallpaperChange | null>;
  report(message: string): void;
  fail(error: unknown): void;
  dismiss(): void;
};

export const useSpace = create<Store>((set, get) => ({
  tasks: [],
  wallpapers: [],
  settings: structuredClone(defaultSettings),
  loaded: false,
  message: '',
  error: '',
  busy: false,
  reload: async () => {
    try {
      const snapshot = await window.space.load();
      set({ tasks: snapshot.tasks, wallpapers: snapshot.wallpapers, settings: snapshot.settings, loaded: true, error: '' });
    } catch (error) {
      get().fail(error);
    }
  },
  addTask: async title => {
    const value = title.trim();
    if (!value) return;
    set({ busy: true });
    try {
      const task = await window.space.saveTask({ title: value, description: '', due_date: null, priority: 'Medium', completed: false });
      set(state => ({ tasks: [task, ...state.tasks], message: '', error: '' }));
    } finally {
      set({ busy: false });
    }
  },
  toggleTask: async task => {
    const next = await window.space.saveTask({ id: task.id, title: task.title, description: task.description, due_date: task.due_date, priority: task.priority, completed: !task.completed });
    set(state => ({ tasks: state.tasks.map(item => item.id === next.id ? next : item) }));
  },
  removeTask: async id => {
    await window.space.deleteTask(id);
    set(state => ({ tasks: state.tasks.filter(item => item.id !== id) }));
  },
  changeWallpaper: async () => {
    set({ busy: true, error: '' });
    try {
      const result = await window.space.chooseWallpaper();
      if (!result) return null;
      set(state => ({
        wallpapers: [...state.wallpapers.filter(item => item.id !== result.wallpaper.id), result.wallpaper],
        settings: { ...state.settings, wallpaperId: result.wallpaper.id },
      }));
      return result;
    } finally {
      set({ busy: false });
    }
  },
  report: message => set({ message, error: '' }),
  fail: error => set({ error: error instanceof Error ? error.message : String(error), message: '' }),
  dismiss: () => set({ message: '', error: '' }),
}));

export function run(action: () => Promise<unknown>) {
  void action().catch(useSpace.getState().fail);
}
