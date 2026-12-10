// @vitest-environment jsdom
import { describe, it, expect, vi } from "vitest";
import { aCSV, descargarArchivo } from "./exportar.js";

const columnas = [
  { titulo: "Inquilino", valor: f => f.nombre },
  { titulo: "Total", valor: f => f.total },
];

describe("aCSV", () => {
  it("empieza con BOM, usa ; y \\r\\n, y termina con salto de línea", () => {
    const csv = aCSV([{ nombre: "Ana", total: 10 }], columnas);
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(csv.slice(1)).toBe("Inquilino;Total\r\nAna;10\r\n");
  });

  it("escribe los decimales con coma y sin separador de miles", () => {
    const csv = aCSV([{ nombre: "Ana", total: 1250.5 }, { nombre: "Beto", total: 0.333 }], columnas);
    expect(csv).toContain("Ana;1250,5\r\n");
    expect(csv).toContain("Beto;0,33\r\n");
  });

  it("encierra entre comillas y duplica comillas cuando hace falta", () => {
    const csv = aCSV([{ nombre: 'Dpto "A"; piso 2', total: 1 }, { nombre: "dos\nlíneas", total: 2 }], columnas);
    expect(csv).toContain('"Dpto ""A""; piso 2";1');
    expect(csv).toContain('"dos\nlíneas";2');
  });

  it("vacíos para null/undefined y texto con = no se vuelve fórmula", () => {
    const csv = aCSV([{ nombre: null, total: undefined }, { nombre: "=SUMA(A1)", total: -5 }], columnas);
    expect(csv).toContain("\r\n;\r\n");
    expect(csv).toContain("'=SUMA(A1);-5");
  });
});

describe("descargarArchivo", () => {
  it("crea un enlace de descarga con el nombre indicado", () => {
    URL.createObjectURL = vi.fn(() => "blob:x");
    URL.revokeObjectURL = vi.fn();
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    descargarArchivo("pagos.csv", "a;b\r\n");
    expect(URL.createObjectURL).toHaveBeenCalled();
    expect(click).toHaveBeenCalledTimes(1);
    expect(click.mock.instances[0].download).toBe("pagos.csv");
    click.mockRestore();
  });
});
