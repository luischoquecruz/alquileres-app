// Compartir reportes por WhatsApp: mensajes de texto con formato de WhatsApp y, en el celular,
// el PDF adjunto mediante el menú de compartir del sistema (Web Share API).
import { fmtMoney, fmtDate } from "./format.js";

const bs = n => `Bs.- ${fmtMoney(n)}`;
// Une líneas ignorando null/false y colapsa los blancos repetidos (WhatsApp no los recorta).
const lineas = (...ls) => ls.flat(Infinity).filter(l => l !== null && l !== undefined && l !== false)
  .join("\n").replace(/\n{3,}/g, "\n\n").trim();

// Formato de WhatsApp: *negrita*, _cursiva_ y ```monoespaciado``` (este último alinea los montos).
// Dentro del bloque monoespaciado no van emojis: ocupan doble ancho y desalinean las columnas.
const ANCHO = 30; // caracteres que caben en una línea del celular sin cortarse
const filaMonto = (etiqueta, monto) => {
  const m = bs(monto);
  let e = String(etiqueta ?? "").trim();
  const max = ANCHO - m.length - 3; // deja al menos un punto entre etiqueta y monto
  if (e.length > max) e = e.slice(0, max - 1) + "…";
  return `${e} ${".".repeat(Math.max(1, ANCHO - e.length - m.length - 2))} ${m}`;
};
const bloque = filas => (filas.length ? "```" + filas.join("\n") + "```" : null);
const separador = "━━━━━━━━━━━━━━━━";
const montosServicios = (servicios, detalles) => servicios
  .filter(s => Number(detalles?.[s.id]) > 0)
  .map(s => filaMonto(s.label, detalles[s.id]));
const firma = cfg => lineas("Atentamente,", `*${cfg.orgNombre}*`, cfg.orgSubtitulo ? `_${cfg.orgSubtitulo}_` : null);
const consulta = enlace => (enlace ? `🔎 Consulte su detalle en línea: ${enlace}` : null);
const rango = (desde, hasta) => (desde || hasta ? `${fmtDate(desde) || "…"} al ${fmtDate(hasta) || "…"}` : null);
const nroRecibo = id => (id ? String(id).replace(/\D/g, "").slice(-6) : null);

// Número en formato internacional sin "+" (lo que espera wa.me). Un número local de hasta
// 8 dígitos recibe el código de país configurado.
export const numeroWhatsApp = (telefono, codigoPais = "591") => {
  let d = String(telefono || "").replace(/\D/g, "");
  if (!d) return "";
  if (d.startsWith("00")) return d.slice(2);
  if (d.startsWith("0")) d = d.slice(1); // prefijo nacional
  if (d.length <= 8) d = String(codigoPais || "").replace(/\D/g, "") + d;
  return d;
};

export const enlaceWhatsApp = (texto, telefono, codigoPais) =>
  `https://wa.me/${numeroWhatsApp(telefono, codigoPais)}?text=${encodeURIComponent(texto)}`;

export const puedeCompartirArchivos = () => {
  try {
    return typeof navigator !== "undefined" && !!navigator.canShare
      && navigator.canShare({ files: [new File([""], "x.pdf", { type: "application/pdf" })] });
  } catch {
    return false;
  }
};

// Con `telefono` abre el chat de esa persona. Sin teléfono y con `archivo` (si el dispositivo lo
// permite) abre el menú de compartir del sistema con el PDF adjunto, donde se elige WhatsApp.
// Devuelve "compartido" | "cancelado" | "abierto" | "bloqueado".
export async function compartirWhatsApp({ texto, telefono, codigoPais, archivo }) {
  if (archivo && !telefono && puedeCompartirArchivos()) {
    try {
      await navigator.share({ files: [archivo], text: texto });
      return "compartido";
    } catch (e) {
      if (e?.name === "AbortError") return "cancelado";
      // otro error: se sigue con el enlace de texto
    }
  }
  const w = window.open(enlaceWhatsApp(texto, telefono, codigoPais), "_blank");
  if (!w) return "bloqueado";
  try { w.opener = null; } catch { /* ignorado */ }
  return "abierto";
}

// ── Mensajes ───────────────────────────────────────────────
// Escritos para el inquilino: saludo con su nombre, lo esencial primero y montos alineados.

export const textoCobroLiquidacion = ({ cfg, periodo, nombre, detalles, total, servicios, pagado, enlace }) => lineas(
  `Hola, *${nombre}* 👋`,
  `Le compartimos el detalle de alquiler y servicios de *${periodo}*:`,
  "",
  bloque(montosServicios(servicios, detalles)),
  "",
  `💰 *Total a pagar: ${bs(total)}*`,
  pagado ? "✅ Este período ya figura como *pagado*. ¡Muchas gracias!" : "Le agradecemos realizar el pago a la brevedad. Si tiene alguna consulta, responda a este mensaje.",
  consulta(enlace),
  "",
  firma(cfg),
);

// Recordatorio amable de un saldo pendiente (Cobro rápido).
export const textoRecordatorioDeuda = ({ cfg, nombre, mes, anio, saldo, enlace }) => lineas(
  `Hola, *${nombre}* 👋`,
  "Le escribimos para recordarle amablemente que tiene un saldo pendiente:",
  "",
  `📅 Período: *${mes} ${anio}*`,
  `💰 Saldo: *${bs(saldo)}*`,
  "",
  "Si ya realizó el pago, por favor envíenos el comprobante y disculpe la molestia. 🙏",
  consulta(enlace),
  "",
  firma(cfg),
);

export const textoResumenLiquidacion = ({ cfg, d }) => lineas(
  `📄 *Liquidación ${d.label}*`,
  separador,
  "*Facturas del período*",
  bloque(d.tarifasLineas.map(t => filaMonto(t.s.label, t.total))),
  "",
  "*Por inquilino*",
  d.filas.map(f => `${f.pagado ? "✅" : "⏳"} ${f.nombre}: *${bs(f.total)}*`),
  "",
  `💰 *Total: ${bs(d.total)}*`,
  `✅ ${d.pagados} pagado(s) · ⏳ ${d.pendientes} pendiente(s)`,
  "",
  firma(cfg),
);

export const textoRecibo = ({ cfg, pago, servicios }) => lineas(
  `🧾 *RECIBO DE PAGO*${nroRecibo(pago.id) ? ` · N.º ${nroRecibo(pago.id)}` : ""}`,
  `*${cfg.orgNombre}*`,
  separador,
  `👤 Inquilino: *${pago.inquilino}*`,
  `📅 Período: ${pago.periodoMes} ${pago.periodoAnio}`,
  `🗓️ Fecha de pago: ${fmtDate(pago.fecha)}`,
  pago.metodo ? `💳 Método: ${pago.metodo}` : null,
  "",
  bloque(montosServicios(servicios, pago.montos || pago)),
  "",
  `✅ *Total pagado: ${bs(pago.total)}*`,
  Number(pago.montoRecibido) > 0 && Number(pago.cambio) > 0 ? `Recibido: ${bs(pago.montoRecibido)} · Cambio: ${bs(pago.cambio)}` : null,
  Number(pago.saldoRestante) > 0 ? `⏳ Pago parcial — saldo pendiente: *${bs(pago.saldoRestante)}*` : null,
  pago.notas ? `📝 ${pago.notas}` : null,
  "",
  "¡Gracias por su pago! 🙌",
  "",
  firma(cfg),
);

// Estado de cuenta: `periodos` como los devuelve estadoCuenta (con debe, pagado, saldo y detalles).
export const textoEstadoCuenta = ({ cfg, nombre, periodos, servicios, soloDeuda = false, enlace }) => {
  const lista = soloDeuda ? periodos.filter(p => p.saldo > 0) : periodos;
  const saldo = lista.reduce((s, p) => s + Math.max(0, p.saldo), 0);
  return lineas(
    `Hola, *${nombre}* 👋`,
    saldo > 0 ? "Le compartimos su estado de cuenta con los saldos pendientes:" : "Le compartimos su estado de cuenta:",
    "",
    lista.map(p => [
      `📅 *${p.label}*`,
      bloque([
        ...montosServicios(servicios, p.detalles),
        p.pagado > 0 ? filaMonto("Pagado", p.pagado) : null,
        filaMonto(p.saldo > 0 ? "Saldo" : "Saldo (al día)", Math.max(0, p.saldo)),
      ].filter(Boolean)),
      "",
    ]),
    saldo > 0 ? `💰 *Saldo pendiente total: ${bs(saldo)}*` : "✅ No tiene saldo pendiente. ¡Muchas gracias!",
    consulta(enlace),
    "",
    firma(cfg),
  );
};

export const textoPagos = ({ cfg, pagos, total, desde, hasta }) => lineas(
  "📋 *Pagos registrados*",
  rango(desde, hasta) ? `_${rango(desde, hasta)}_` : null,
  separador,
  pagos.slice(0, 40).map(p => `• ${fmtDate(p.fecha)} · ${p.inquilino} (${p.periodoMes} ${p.periodoAnio}): *${bs(p.total)}*`),
  pagos.length > 40 ? `… y ${pagos.length - 40} más` : null,
  "",
  `💰 *Total: ${bs(total)}* en ${pagos.length} pago(s)`,
  "",
  firma(cfg),
);

export const textoInformeFinanciero = ({ cfg, filtros, total, cantidad, porServicio, porInquilino }) => lineas(
  "📊 *Resumen financiero*",
  rango(filtros?.desde, filtros?.hasta) ? `_${rango(filtros.desde, filtros.hasta)}_` : null,
  separador,
  `💰 *Total cobrado: ${bs(total)}* en ${cantidad} pago(s)`,
  "",
  "*Por servicio*",
  bloque(porServicio.map(({ s, monto }) => filaMonto(s.label, monto))),
  porInquilino.length ? ["", "*Por inquilino*", porInquilino.map(g => `• ${g.inquilino}: ${bs(g.total)}`)] : null,
  "",
  firma(cfg),
);

// Resumen por persona: `filas` como las arma ResumenPersona (nombre, periodos, saldoTotal…).
export const textoResumenPersonas = ({ cfg, filas, soloDeuda = false }) => {
  const deuda = filas.reduce((s, f) => s + Math.max(0, f.saldoTotal), 0);
  return lineas(
    `👥 *Resumen por persona${soloDeuda ? " — solo deudas" : ""}*`,
    separador,
    filas.map(f => {
      const pendientes = f.periodos.filter(p => p.saldo > 0);
      return f.saldoTotal > 0
        ? `⏳ ${f.nombre}: *${bs(f.saldoTotal)}*${pendientes.length ? ` (${pendientes.map(p => p.label).join(", ")})` : ""}`
        : `✅ ${f.nombre}: al día`;
    }),
    "",
    `💰 *Deuda total: ${bs(deuda)}*`,
    `${filas.filter(f => f.saldoTotal > 0).length} con deuda de ${filas.length}`,
    "",
    firma(cfg),
  );
};
