// One CSV value: in quotes when it has commas, quotes or line breaks. A text that a spreadsheet program
// would run as a formula gets a ' in front.
function field(value) {
  const text = typeof value === "string" && /^[=+\-@\t\r]/.test(value) ? `'${value}` : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

// The mark at the beginning lets spreadsheet programs read the Romanian letters correctly.
export const toCsv = (rows) => `\uFEFF${rows.map((row) => `${row.map(field).join(",")}\r\n`).join("")}`;

// Saves a text as a file, through a link that is clicked from the code.
export function downloadFile(name, type, text) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([text], { type }));
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
