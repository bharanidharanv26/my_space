export type Rectangle = { x: number; y: number; width: number; height: number };
export function clampBounds(bounds: Rectangle, area: Rectangle): Rectangle {
  const width = Math.min(Math.max(760, bounds.width), area.width);
  const height = Math.min(Math.max(620, bounds.height), area.height);
  return { x: Math.max(area.x, Math.min(bounds.x, area.x + area.width - width)), y: Math.max(area.y, Math.min(bounds.y, area.y + area.height - height)), width, height };
}
