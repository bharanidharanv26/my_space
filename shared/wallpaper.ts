export type WallpaperTask = { title: string; due_date: string | null };
export type WallpaperData = {
  now: string;
  width: number;
  height: number;
  wallpaperUrl: string;
  accent: string;
  clock24: boolean;
  tasks: WallpaperTask[];
};
