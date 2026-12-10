import { describe, it, expect } from "vitest";
import { numeroWhatsApp, enlaceWhatsApp, textoCobroLiquidacion, textoRecibo, textoEstadoCuenta, textoInformeFinanciero, textoResumenPersonas, textoRecordatorioDeuda } from "./whatsapp.js";

const cfg = { orgNombre: "EGI", orgSubtitulo: "Alquileres" };
const agua = { id: "agua", label: "Agua", icon: "💧" };
const luz = { id: "luz", label: "Luz", icon: "⚡" };

describe("numeroWhatsApp", () => {
  it("agrega el código de país a números locales", () => {
    expect(numeroWhatsApp("700 111 22", "591")).toBe("59170011122");
    expect(numeroWhatsApp("070011122", "591")).toBe("59170011122"); // con prefijo nacional 0
  });
  it("respeta números internacionales", () => {
    expect(numeroWhatsApp("+591 70011122", "591")).toBe("59170011122");
    expect(numeroWhatsApp("0054 9 11 2345 6789", "591")).toBe("5491123456789");
  });
  it("sin teléfono devuelve vacío y el enlace abre WhatsApp para elegir contacto", () => {
    expect(numeroWhatsApp("", "591")).toBe("");
    expect(enlaceWhatsApp("hola mundo", "")).toBe("https://wa.me/?text=hola%20mundo");
  });
});

describe("mensajes", () => {
  // Las líneas de montos van en un bloque monoespaciado y miden lo mismo, para que se vean alineadas.
  const bloqueDe = t => t.match(/```([\s\S]*?)```/)[1].split("\n");

  it("cobro de liquidación: saludo, solo servicios con monto, alineados y con total", () => {
    const t = textoCobroLiquidacion({ cfg, periodo: "Octubre 2026", nombre: "Ana", detalles: { agua: 23.6, luz: 0 }, total: 23.6, servicios: [agua, luz], enlace: "https://app.ejemplo" });
    expect(t).toContain("Hola, *Ana*");
    expect(t).toContain("*Octubre 2026*");
    expect(bloqueDe(t)).toEqual([expect.stringMatching(/^Agua \.+ Bs\.- 23,6$/)]);
    expect(t).not.toContain("Luz");
    expect(t).toContain("*Total a pagar: Bs.- 23,6*");
    expect(t).toContain("https://app.ejemplo");
    expect(t).not.toMatch(/\n{3,}/);
  });

  it("los montos de un bloque miden lo mismo y las etiquetas largas se recortan", () => {
    const largo = { id: "x", label: "Servicio con un nombre larguísimo de verdad", icon: "📋" };
    const t = textoCobroLiquidacion({ cfg, periodo: "Oct 2026", nombre: "Ana", detalles: { agua: 5, x: 12345.6 }, total: 12350.6, servicios: [agua, largo] });
    const filas = bloqueDe(t);
    expect(new Set(filas.map(f => f.length)).size).toBe(1);
    expect(filas[1]).toContain("…");
    expect(filas.join("")).not.toMatch(/\p{Extended_Pictographic}/u); // sin emojis dentro del bloque
  });

  it("recibo: número corto, datos del pago, cambio y saldo de un pago parcial", () => {
    const t = textoRecibo({ cfg, servicios: [agua], pago: { id: 1796913708123, inquilino: "Ana", periodoMes: "Octubre", periodoAnio: 2026, fecha: "2026-10-05", metodo: "Efectivo", montos: { agua: 20 }, total: 20, montoRecibido: 50, cambio: 30, saldoRestante: 3.6 } });
    expect(t).toContain("N.º 708123");
    expect(t).toContain("Inquilino: *Ana*");
    expect(t).toContain("*Total pagado: Bs.- 20,0*");
    expect(t).toContain("Cambio: Bs.- 30,0");
    expect(t).toContain("saldo pendiente: *Bs.- 3,6*");
  });

  it("estado de cuenta suma solo saldos pendientes", () => {
    const periodos = [
      { label: "Sep 2026", detalles: { agua: 10 }, pagado: 10, saldo: 0 },
      { label: "Oct 2026", detalles: { agua: 12 }, pagado: 0, saldo: 12 },
    ];
    expect(textoEstadoCuenta({ cfg, nombre: "Ana", periodos, servicios: [agua] })).toContain("*Saldo pendiente total: Bs.- 12,0*");
    expect(textoEstadoCuenta({ cfg, nombre: "Ana", periodos, servicios: [agua], soloDeuda: true })).not.toContain("Sep 2026");
  });

  it("no deja arreglos anidados sin aplanar", () => {
    const t = textoInformeFinanciero({ cfg, total: 30, cantidad: 2, porServicio: [{ s: agua, monto: 30 }], porInquilino: [{ inquilino: "Ana", total: 20 }, { inquilino: "Beto", total: 10 }] });
    expect(t).toContain("• Ana: Bs.- 20,0\n• Beto: Bs.- 10,0");
  });
  it("resumen por persona lista deudas con sus meses y a quienes están al día", () => {
    const filas = [
      { nombre: "Ana", saldoTotal: 12, periodos: [{ label: "Sep 2026", saldo: 0 }, { label: "Oct 2026", saldo: 12 }] },
      { nombre: "Beto", saldoTotal: 0, periodos: [{ label: "Oct 2026", saldo: 0 }] },
    ];
    const t = textoResumenPersonas({ cfg, filas, soloDeuda: true });
    expect(t).toContain("solo deudas");
    expect(t).toContain("⏳ Ana: *Bs.- 12,0* (Oct 2026)");
    expect(t).toContain("✅ Beto: al día");
    expect(t).toContain("*Deuda total: Bs.- 12,0*");
    expect(t).toContain("1 con deuda de 2");
  });
});

describe("textoRecordatorioDeuda", () => {
  it("menciona a la persona, el período, el saldo con formato boliviano y firma", () => {
    const t = textoRecordatorioDeuda({ cfg, nombre: "Marina", mes: "Noviembre", anio: 2026, saldo: 1250.5 });
    expect(t).toContain("Hola, *Marina*");
    expect(t).toContain("*Bs.- 1.250,5*");
    expect(t).toContain("*Noviembre 2026*");
    expect(t).toContain("*EGI*");
    expect(t).toContain("_Alquileres_");
  });
});
