// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import Inicio from "../src/views/admin/Inicio.jsx";

afterEach(cleanup);

const servicios = [
  { id: "alquiler", label: "Alquiler", icon: "🏠" },
  { id: "agua", label: "Agua", icon: "💧", unit: "m³" },
];
const tarifas = {
  "2026-08": { alquiler: 3000, agua: 100 },
  "2026-09": { alquiler: 3000, agua: 120 },
  "2026-10": { alquiler: 3600, agua: 200 },
  "2026-11": { alquiler: 3600, agua: 180 },
  "2026-12": { alquiler: 3600, agua: 198 },
};
const datos = { personas: [], servicios, liquidaciones: {}, pagos: [], tarifas };

describe("Inicio · tarifas", () => {
  it("muestra el total de tarifas de los últimos 4 meses y deja elegir cuántos", async () => {
    const user = userEvent.setup();
    render(<Inicio datos={datos} ir={() => {}} />);
    expect(screen.getByRole("img", { name: "Total por período: Sep 26 Bs.- 3.120, Oct 26 Bs.- 3.800, Nov 26 Bs.- 3.780, Dic 26 Bs.- 3.798" })).toBeTruthy();
    expect(screen.getByText("▲ 10%")).toBeTruthy(); // agua 180 → 198
    await user.click(screen.getByRole("button", { name: "Últimos 3 meses" }));
    expect(screen.getByRole("img", { name: "Total por período: Oct 26 Bs.- 3.800, Nov 26 Bs.- 3.780, Dic 26 Bs.- 3.798" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Últimos 3 meses" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("el botón Tarifas lleva a la sección", async () => {
    const ir = vi.fn();
    render(<Inicio datos={datos} ir={ir} />);
    await userEvent.setup().click(screen.getByRole("button", { name: "Tarifas" }));
    expect(ir).toHaveBeenCalledWith("tarifas");
  });

  it("sin tarifas suficientes explica qué falta", () => {
    render(<Inicio datos={{ ...datos, tarifas: {} }} ir={() => {}} />);
    expect(screen.getByText(/al menos dos meses/)).toBeTruthy();
  });
});
