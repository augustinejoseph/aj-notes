export function swipeSection(
  start: { x: number; y: number },
  end: { x: number; y: number },
  expenses: boolean,
): string | null {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  if (Math.abs(dx) < 70 || Math.abs(dx) < Math.abs(dy) * 2) return null;
  if (!expenses && dx < 0) return "/expenses";
  if (expenses && dx > 0) return "/notes";
  return null;
}
