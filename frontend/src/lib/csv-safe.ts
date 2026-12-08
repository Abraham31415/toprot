// Spreadsheet formula injection (OWASP "CSV injection"): a cell that starts with =, +, -, @, a tab or a carriage return can be run
// as a formula when the file is opened in Excel, LibreOffice or Google Sheets. Text like that is prefixed with an apostrophe so
// it is shown as text. Plain numbers ("-2.5", "+3", "1e-4") are left alone so they stay numbers.

const FORMULA_START = /^[=+\-@\t\r]/;
const PLAIN_NUMBER = /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/;

export function formulaSafe(s: string): string {
  return FORMULA_START.test(s) && !PLAIN_NUMBER.test(s) ? `'${s}` : s;
}

/** One quoted-when-needed CSV field, safe to open in a spreadsheet. */
export function safeCsvField(v: string): string {
  const s = formulaSafe(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
