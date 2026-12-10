// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, within, cleanup } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import HistorialTarifas from "../src/views/admin/HistorialTarifas.jsx";

afterEach(cleanup);

const servicios = [
  { id: "alquiler", label: "Alquiler", icon: "🏠" },
  { id: "agua", label: "Agua", icon: "💧", unit: "m³" },
];
const tarifas = {
  "2026-10": { alquiler: 3600, agua: 200, agua_consumo: 40 },
  "2026-11": { alquiler: 3600, agua: 180, agua_consumo: 36 },
  "2026-12": { alquiler: 3600, agua: 198, agua_consumo: 41 },
};

describe("HistorialTarifas", () => {
  it("muestra cuánto subió o bajó cada servicio y el total por período", () => {
    render(<HistorialTarifas tarifas={tarifas} servicios={servicios} actual="2026-12" onEditar={() => {}} />);
    const cambios = screen.getByText("Cambios respecto al período anterior").parentElement;
    expect(within(cambios).getByText("▲ 10%")).toBeTruthy(); // agua 180 → 198
    expect(within(cambios).getByText("= 0%")).toBeTruthy(); // alquiler igual
    expect(screen.getByText("Bs.- 3.798,0")).toBeTruthy(); // total de diciembre
  });

  it("dibuja un histograma por servicio, el total apilado y cambia a consumo", async () => {
    const user = userEvent.setup();
    const { container } = render(<HistorialTarifas tarifas={tarifas} servicios={servicios} actual="2026-12" onEditar={() => {}} />);
    expect(container.querySelectorAll(".graf-mini-item")).toHaveLength(2);
    expect(screen.getByRole("img", { name: /Agua: Oct 26 Bs.- 200, Nov 26 Bs.- 180, Dic 26 Bs.- 198/ })).toBeTruthy();
    expect(screen.getByRole("img", { name: /Total por período: Oct 26 Bs.- 3.800, Nov 26 Bs.- 3.780, Dic 26 Bs.- 3.798/ })).toBeTruthy();
    // una barra por mes y servicio en el total (3 × 2) más una por mes en cada servicio (3 × 2)
    expect(container.querySelectorAll(".graf-barra")).toHaveLength(12);
    await user.click(screen.getByRole("button", { name: "Consumo" }));
    expect(container.querySelectorAll(".graf-mini-item")).toHaveLength(1); // solo agua registra consumo
    expect(screen.queryByRole("img", { name: /Total por período/ })).toBeNull(); // unidades distintas: sin total
    expect(screen.getByRole("img", { name: /Agua: .*Dic 26 41 m³/ })).toBeTruthy();
  });

  it("grafica solo los últimos 4 meses", () => {
    const muchas = { ...tarifas, "2026-07": { alquiler: 3000 }, "2026-08": { alquiler: 3100 }, "2026-09": { alquiler: 3200 } };
    render(<HistorialTarifas tarifas={muchas} servicios={servicios} actual="2026-12" onEditar={() => {}} />);
    const grafico = screen.getByRole("img", { name: /^Alquiler:/ });
    expect(grafico.getAttribute("aria-label")).toBe("Alquiler: Sep 26 Bs.- 3.200, Oct 26 Bs.- 3.600, Nov 26 Bs.- 3.600, Dic 26 Bs.- 3.600");
    expect(screen.getByText("últimos 4 meses")).toBeTruthy();
  });

  it("el botón Editar carga ese período", async () => {
    const onEditar = vi.fn();
    render(<HistorialTarifas tarifas={tarifas} servicios={servicios} actual="2026-12" onEditar={onEditar} />);
    await userEvent.setup().click(screen.getByRole("button", { name: "Editar tarifas de Noviembre 2026" }));
    expect(onEditar).toHaveBeenCalledWith("2026-11");
  });
});
