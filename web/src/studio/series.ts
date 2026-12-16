// Only chart a complete, unambiguous two-column series. Quoted CSV, gaps
// and other shapes keep the source view so no values are silently discarded.
export function seriesFor(source: string) {
  const rows = source.trim().split("\n");
  if (rows.length < 3 || rows.length > 41 || source.includes('"')) return;
  const [head, ...values] = rows.map((line) => line.trim().split(","));
  if (head.length !== 2 || head.some((cell) => !cell || !isNaN(Number(cell)))) return;
  if (
    values.some((row) => row.length !== 2 || !row[0] || !/^\d+(?:\.\d+)?$/.test(row[1]) || !Number.isFinite(Number(row[1])))
  )
    return;
  return { head, values };
}
