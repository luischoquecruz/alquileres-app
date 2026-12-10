import { today } from "./format.js";

// Por defecto se ven los últimos 3 meses (el actual y los 2 anteriores), para no abrir vacío a inicio de mes.
export const desdeHaceMeses = (n, hoy = new Date()) => {
  const d = new Date(hoy.getFullYear(), hoy.getMonth() - n, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`;
};

export const filtrosIniciales = () => ({ desde: desdeHaceMeses(2), hasta: today(), inquilino: "", metodo: "", estado: "" });

// Estado "" = todos menos los anulados; "Anulado" = solo los anulados.
export const aplicarFiltros = (pagos, f) => pagos.filter(s =>
  (!f.desde || String(s.fecha) >= f.desde) && (!f.hasta || String(s.fecha) <= f.hasta)
  && (!f.inquilino || String(s.inquilino || "").toLowerCase().includes(f.inquilino.toLowerCase()))
  && (!f.metodo || s.metodo === f.metodo)
  && (f.estado ? s.estado === f.estado : s.estado !== "Anulado"));
