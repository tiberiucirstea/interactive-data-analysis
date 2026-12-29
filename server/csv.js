// Turns rows (arrays of values) into CSV text. A field with a comma, a quote or a line break is
// put in quotes. Text that starts with = + - @, a tab or a carriage return gets a ' in front, so a
// spreadsheet does not run it as a formula.
function field(value) {
  let text = String(value);
  if (typeof value === "string" && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

export const toCsv = (rows) => rows.map((row) => `${row.map(field).join(",")}\r\n`).join("");
