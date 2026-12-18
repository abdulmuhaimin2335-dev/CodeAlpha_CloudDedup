export function parseCsv(text) {
  if (text.length > 256000) throw new Error("CSV exceeds 256,000 characters.");
  text = text.replace(/^\uFEFF/, "");
  const rows = [];
  let row = [], cell = "", quoted = false, closed = false;
  for (let i = 0; i <= text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === undefined) throw new Error("Unclosed quoted field.");
      if (c !== '"') cell += c;
      else if (text[i+1] === '"') { cell += '"'; i++; }
      else { quoted = false; closed = true; }
    } else if (c === "," || c === "\r" || c === "\n" || c === undefined) {
      row.push(cell);
      cell = "";
      closed = false;
      if (c === ",") continue;
      if (c === "\r" && text[i+1] === "\n") i++;
      if (row.some(value => value.trim())) rows.push(row);
      row = [];
      if (rows.length > 51) throw new Error("Upload up to 50 records.");
    } else if (closed || (c === '"' && cell)) {
      throw new Error("Unexpected quote or text after a quoted field.");
    } else if (c === '"') quoted = true;
    else cell += c;
  }
  const headers = rows.shift()?.map(h => h.trim().toLowerCase()) ?? [];
  if (!headers.includes("name") || !headers.includes("email") || new Set(headers).size !== headers.length)
    throw new Error("Provide distinct headers including name and email.");
  if (!rows.length) throw new Error("CSV contains no records.");
  return rows.map((fields, i) => {
    if (fields.length !== headers.length) throw new Error("Wrong column count in data row " + (i+1));
    return { name: fields[headers.indexOf("name")], email: fields[headers.indexOf("email")] };
  });
}

function quote(value) {
  const text = String(value ?? "");
  const prefix = /^\s*[=+@\-\t\r\n]/u.test(text) ? "'" : "";
  return '"' + prefix + text.replaceAll('"', '""') + '"';
}

export function exportCsv(records) {
  return ["name,email", ...records.map(r => quote(r.name) + "," + quote(r.email))].join("\r\n");
}
