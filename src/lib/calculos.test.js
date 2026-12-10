import { describe, it, expect } from "vitest";
import {
  SEReparto, montoServicio, detalleServicio, totalesPorPersona, estadoCuenta,
  serviciosDePersona, vincularPagos, totalFactorServicio,
  saldoPeriodo, repartirPago, ultimoPeriodoLiquidado, montoPagado,
} from "./calculos.js";
import { esc, periodoKey, fmtMoney } from "./format.js";
import { desdeHaceMeses, aplicarFiltros } from "./filtros.js";

const luz = { id: "luz", label: "Luz", reparto: SEReparto.HABITACIONES };
const agua = { id: "agua", label: "Agua", reparto: SEReparto.PERSONAS };
const alquiler = { id: "alquiler", label: "Alquiler", reparto: SEReparto.UNIDAD };
const servicios = [alquiler, agua, luz];

const ana = { id: 1, nombre: "Ana", habitaciones: 2, personas: 1 };
const beto = { id: 2, nombre: "Beto", habitaciones: 1, personas: 3 };
const caro = { id: 3, nombre: "Caro", habitaciones: 1, personas: 1 };
const personas = [ana, beto, caro];

const liqBase = (extra = {}) => ({
  servicios: {
    alquiler: { totalFactura: 500, reparto: SEReparto.UNIDAD },
    agua: { totalFactura: 100, reparto: SEReparto.PERSONAS },
    luz: { totalFactura: 200, reparto: SEReparto.HABITACIONES },
  },
  inquilinos: {},
  factores: {
    1: { habitaciones: 2, personas: 1 },
    2: { habitaciones: 1, personas: 3 },
    3: { habitaciones: 1, personas: 1 },
  },
  ...extra,
});

describe("reparto", () => {
  it("sin asignaciones reparte entre todos (no devuelve 0)", () => {
    const liq = liqBase();
    expect(montoServicio(luz, liq, ana, personas)).toBe(100); // 200 * 2/4
    expect(montoServicio(luz, liq, beto, personas)).toBe(50);
    expect(montoServicio(agua, liq, beto, personas)).toBe(60); // 100 * 3/5
  });

  it("la suma de las partes es igual a la factura", () => {
    const liq = liqBase();
    const tot = totalesPorPersona(liq, [luz], personas);
    expect(Object.values(tot).reduce((s, t) => s + t.detalles.luz, 0)).toBe(200);
  });

  it("con asignación explícita solo pagan los marcados", () => {
    const liq = liqBase({ inquilinos: { 1: { servicios: ["luz"] }, 2: { servicios: ["luz"] }, 3: { servicios: ["agua"] } } });
    expect(montoServicio(luz, liq, caro, personas)).toBe(0);
    expect(montoServicio(luz, liq, ana, personas)).toBe(133.3); // 200 * 2/3
    expect(montoServicio(agua, liq, caro, personas)).toBe(100);
  });

  it("asignación mixta: quien no tiene marcas participa del divisor", () => {
    const liq = liqBase({ inquilinos: { 1: { servicios: ["luz"] } } });
    const tot = totalesPorPersona(liq, [luz], personas);
    expect(Object.values(tot).reduce((s, t) => s + t.detalles.luz, 0)).toBe(200);
  });

  it("servicio por unidad cobra el total a cada uno", () => {
    expect(montoServicio(alquiler, liqBase(), beto, personas)).toBe(500);
  });

  it("usa los factores congelados en la liquidación", () => {
    const anaHoy = { ...ana, habitaciones: 10 };
    expect(montoServicio(luz, liqBase(), anaHoy, [anaHoy, beto, caro])).toBe(100);
  });

  it("formato antiguo (servicios en la raíz, sin factores)", () => {
    const liq = { luz: { totalFactura: 300 } };
    expect(montoServicio(luz, liq, ana, personas)).toBe(150);
  });

  it("detalle expone precio por factor", () => {
    const d = detalleServicio(luz, liqBase(), ana, personas);
    expect(d).toEqual({ monto: 100, factor: 2, totalFactor: 4, precio: 50 });
    expect(totalFactorServicio(luz, liqBase(), personas)).toBe(4);
    expect(totalFactorServicio(alquiler, liqBase(), personas)).toBeNull();
  });

  it("con divisiones inexactas las partes redondeadas suman exactamente la factura", () => {
    // 111.4 entre 8+1+2+7+1+1 = 20 personas: el redondeo independiente sumaba 111.5
    const gente = [8, 1, 2, 7, 1, 1].map((n, i) => ({ id: i + 1, nombre: `P${i}`, habitaciones: 1, personas: n }));
    const liq = {
      servicios: { agua: { totalFactura: 111.4, reparto: SEReparto.PERSONAS } },
      factores: Object.fromEntries(gente.map(p => [p.id, { habitaciones: 1, personas: p.personas }])),
    };
    const tot = totalesPorPersona(liq, [agua], gente);
    const suma = Object.values(tot).reduce((s, t) => s + t.detalles.agua, 0);
    expect(Math.round(suma * 10) / 10).toBe(111.4);
    expect(detalleServicio(agua, liq, gente[0], gente).precio).toBe(5.57);
  });

  it("el reparto no depende del orden de la lista de personas", () => {
    const liq = { servicios: { luz: { totalFactura: 100, reparto: SEReparto.HABITACIONES } }, factores: { 1: { habitaciones: 1 }, 2: { habitaciones: 1 }, 3: { habitaciones: 1 } } };
    const a = [ana, beto, caro].map(p => montoServicio(luz, liq, p, [ana, beto, caro]));
    const b = [ana, beto, caro].map(p => montoServicio(luz, liq, p, [caro, beto, ana]));
    expect(a).toEqual(b);
    expect(a.reduce((s, x) => s + x, 0)).toBeCloseTo(100, 5);
  });

  it("un inquilino que no estaba en la liquidación no recibe cargos de ese período", () => {
    const nuevo = { id: 9, nombre: "Nuevo", habitaciones: 1, personas: 1 };
    const base = [...personas, nuevo];
    expect(montoServicio(luz, liqBase(), nuevo, base)).toBe(0);
    expect(montoServicio(alquiler, liqBase(), nuevo, base)).toBe(0);
    expect(estadoCuenta(nuevo, { "2026-01": liqBase() }, servicios, base, []).totalDebe).toBe(0);
    // los demás no cambian por su llegada
    expect(montoServicio(luz, liqBase(), ana, base)).toBe(100);
  });

  it("servicios visibles de una persona siguen la misma regla", () => {
    const liq = liqBase({ inquilinos: { 1: { servicios: ["luz"] }, 2: { servicios: [] } } });
    expect(serviciosDePersona(servicios, liq, ana).map(s => s.id)).toEqual(["luz"]);
    expect(serviciosDePersona(servicios, liq, beto)).toHaveLength(3);
  });
});

describe("estado de cuenta", () => {
  const liquidaciones = { [periodoKey("Enero", 2026)]: liqBase(), [periodoKey("Febrero", 2026)]: liqBase() };
  const pagos = [
    { id: 1, personaId: "1", periodoMes: "Enero", periodoAnio: 2026, estado: "Pagado", total: 620 },
    { id: 2, inquilino: " beto ", periodoMes: "Enero", periodoAnio: "2026", estado: "Pagado", total: 100 },
  ];

  it("calcula debe, pagado y saldo por período", () => {
    const ec = estadoCuenta(ana, liquidaciones, servicios, personas, pagos);
    expect(ec.periodos.map(p => p.saldo)).toEqual([0, 620]); // ana debe 500 + 20 + 100 = 620
    expect(ec.saldoTotal).toBe(620);
  });

  it("vincula pagos antiguos por nombre", () => {
    const vinculados = vincularPagos(pagos, personas);
    expect(vinculados[1].personaId).toBe("2");
    const ec = estadoCuenta(beto, liquidaciones, servicios, personas, vinculados);
    expect(ec.periodos[0].pagado).toBe(100);
  });
});

describe("esc", () => {
  it("escapa HTML", () => {
    expect(esc('<img src=x onerror="a">')).toBe("&lt;img src=x onerror=&quot;a&quot;&gt;");
    expect(esc(null)).toBe("");
  });
});

describe("pagos parciales", () => {
  const liq = liqBase();
  const pago = (total, montos, extra = {}) => ({ id: Math.random(), personaId: 1, periodoMes: "Marzo", periodoAnio: 2026, estado: "Pagado", total, montos, ...extra });

  it("saldoPeriodo suma pagos parciales y calcula lo pendiente por servicio", () => {
    const base = saldoPeriodo(ana, liq, servicios, personas, [], "Marzo", 2026);
    expect(base.pagado).toBe(0);
    expect(base.saldo).toBe(base.debe);
    const pagos = [pago(500, { alquiler: 500 })];
    const s = saldoPeriodo(ana, liq, servicios, personas, pagos, "Marzo", 2026);
    expect(s.pagado).toBe(500);
    expect(s.saldo).toBe(Math.round((base.debe - 500) * 10) / 10);
    expect(s.pendientes.alquiler).toBeUndefined();
    expect(s.pendientes.luz).toBe(base.detalles.luz);
  });

  it("saldoPeriodo devuelve saldo negativo (a favor) si se pagó de más", () => {
    const base = saldoPeriodo(ana, liq, servicios, personas, [], "Marzo", 2026);
    const s = saldoPeriodo(ana, liq, servicios, personas, [pago(base.debe + 20, {})], "Marzo", 2026);
    expect(s.saldo).toBe(-20);
  });

  it("saldoPeriodo ignora pagos de otro período o no pagados", () => {
    const pagos = [pago(100, {}, { periodoMes: "Abril" }), pago(100, {}, { estado: "Pendiente" })];
    expect(saldoPeriodo(ana, liq, servicios, personas, pagos, "Marzo", 2026).pagado).toBe(0);
  });

  it("repartirPago reparte en proporción y suma exactamente el monto", () => {
    const pendientes = { alquiler: 500, agua: 20, luz: 133.3 };
    for (const monto of [0.1, 33.3, 100, 250.7, 653.3]) {
      const r = repartirPago(monto, pendientes);
      const suma = Math.round(Object.values(r).reduce((a, b) => a + b, 0) * 10) / 10;
      expect(suma).toBe(monto);
    }
    expect(repartirPago(100, {})).toEqual({});
    expect(repartirPago(0, pendientes)).toEqual({});
  });

  it("ultimoPeriodoLiquidado devuelve el período más reciente", () => {
    expect(ultimoPeriodoLiquidado({})).toBeNull();
    expect(ultimoPeriodoLiquidado({ "2026-03": {}, "2025-12": {}, "2026-11": {} })).toEqual({ mes: "Noviembre", anio: 2026 });
  });
});

describe("formato y filtros", () => {
  it("fmtMoney usa separador de miles boliviano", () => {
    expect(fmtMoney(1500)).toBe("1.500,0");
    expect(fmtMoney(12500.5)).toBe("12.500,5");
  });
  it("filtrosIniciales abarca 3 meses", () => {
    expect(desdeHaceMeses(2, new Date(2026, 0, 15))).toBe("2025-11-01");
    expect(desdeHaceMeses(2, new Date(2026, 11, 10))).toBe("2026-10-01");
  });
});

describe("aplicarFiltros y pagos anulados", () => {
  const pagos = [
    { id: 1, fecha: "2026-11-02", estado: "Pagado", total: 10 },
    { id: 2, fecha: "2026-11-03", estado: "Anulado", total: 20 },
    { id: 3, fecha: "2026-11-04", estado: "Pendiente", total: 30 },
  ];
  const base = { desde: "", hasta: "", inquilino: "", metodo: "" };
  it("sin estado muestra todo menos lo anulado; 'Anulado' muestra solo anulados", () => {
    expect(aplicarFiltros(pagos, { ...base, estado: "" }).map(p => p.id)).toEqual([1, 3]);
    expect(aplicarFiltros(pagos, { ...base, estado: "Anulado" }).map(p => p.id)).toEqual([2]);
    expect(aplicarFiltros(pagos, { ...base, estado: "Pagado" }).map(p => p.id)).toEqual([1]);
  });
  it("montoPagado no suma pagos anulados", () => {
    const persona = { id: 9, nombre: "Ana" };
    const ps = [
      { personaId: 9, periodoMes: "Noviembre", periodoAnio: 2026, estado: "Pagado", total: 10 },
      { personaId: 9, periodoMes: "Noviembre", periodoAnio: 2026, estado: "Anulado", total: 99 },
    ];
    expect(montoPagado(ps, persona, "Noviembre", 2026)).toBe(10);
  });
});
