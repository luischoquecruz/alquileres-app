// Exportación a CSV pensada para Excel en español: BOM UTF-8, separador ";", fin de línea \r\n
// y números con coma decimal (sin separador de miles, para que Excel los lea como números).

const BOM = "﻿";

const celda = v => {
  if (v === null || v === undefined) return "";
  let t;
  if (typeof v === "number") t = Number.isFinite(v) ? String(Math.round(v * 100) / 100).replace(".", ",") : "";
  else if (typeof v === "boolean") t = v ? "Sí" : "No";
  else t = String(v);
  // Evita que Excel interprete el texto como fórmula (=, +, -, @) salvo números negativos
  if (typeof v !== "number" && /^[=+\-@]/.test(t)) t = "'" + t;
  return /[";\r\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
};

/**
 * Convierte filas en texto CSV.
 * @param {object[]} filas
 * @param {{titulo: string, valor: (fila: object) => any}[]} columnas
 * @returns {string}
 */
export const aCSV = (filas, columnas) => BOM + [
  columnas.map(c => celda(c.titulo)).join(";"),
  ...filas.map(f => columnas.map(c => celda(c.valor(f))).join(";")),
].join("\r\n") + "\r\n";

/**
 * Descarga un texto como archivo desde el navegador.
 * @param {string} nombre nombre del archivo
 * @param {string} contenido
 * @param {string} [tipo]
 */
export const descargarArchivo = (nombre, contenido, tipo = "text/csv;charset=utf-8") => {
  const url = URL.createObjectURL(new Blob([contenido], { type: tipo }));
  const a = document.createElement("a");
  a.href = url;
  a.download = nombre;
  a.style.display = "none";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};
