import { periodoDeKey, fmtNum } from "./format.js";

// Utilidades compartidas por los gráficos de períodos (tarifas, inicio).

/** "2026-12" → "Dic 26" */
export const mesCorto = k => {
  const { mes, anio } = periodoDeKey(k);
  return `${String(mes).slice(0, 3)} ${String(anio).slice(2)}`;
};

/** Variación porcentual; null si falta alguno de los dos valores. */
export const cambio = (actual, anterior) => (anterior > 0 && actual > 0 ? ((actual - anterior) / anterior) * 100 : null);

/** Etiqueta corta sobre una barra: sin decimales en montos grandes, para que quepa. */
export const corto = v => fmtNum(Math.abs(v) >= 100 ? Math.round(v) : Math.round(v * 10) / 10);

/** Claves "AAAA-MM" de las tarifas, ordenadas. */
export const clavesTarifas = tarifas => Object.keys(tarifas || {}).filter(k => /^\d{4}-\d{2}$/.test(k)).sort();

/** Total en Bs de un período de tarifas. */
export const totalTarifa = (tarifas, servicios, k) => servicios.reduce((sum, s) => sum + (Number(tarifas[k]?.[s.id]) || 0), 0);

/** Opciones del selector de meses a graficar. */
export const OPCIONES_MESES = [3, 4, 6, 12];
