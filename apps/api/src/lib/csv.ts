/**
 * Formats one spreadsheet row. Customers choose some of this text, and a cell
 * that starts with = + - or @ would run as a formula in Excel, so those get a
 * leading apostrophe.
 */
export function csvRow(cells: (string | number | null)[]): string {
  const format = (cell: string | number | null) => {
    if (typeof cell !== 'string') return cell === null ? '' : String(cell);
    const safe = /^[=+\-@\t\r]/.test(cell) ? `'${cell}` : cell;
    return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
  };
  return `${cells.map(format).join(',')}\r\n`;
}
