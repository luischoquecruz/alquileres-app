// @vitest-environment jsdom
// Recorrido completo de la app en modo local (sin Google Sheets).
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, within, cleanup, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { webcrypto } from "node:crypto";

if (!globalThis.crypto?.subtle) Object.defineProperty(globalThis, "crypto", { value: webcrypto });

let App;
beforeEach(async () => {
  localStorage.clear();
  sessionStorage.clear();
  vi.stubEnv("VITE_GAS_URL", "");
  vi.resetModules();
  window.confirm = () => true;
  window.open = vi.fn(() => null); // ventana de impresión bloqueada
  window.scrollTo = () => {}; // jsdom no lo implementa
  App = (await import("../src/App.jsx")).default;
});
afterEach(() => { cleanup(); window.location.hash = ""; });

const login = async (user, usuario, password) => {
  const dialog = await screen.findByRole("dialog");
  await user.type(within(dialog).getByRole("textbox"), usuario);
  await user.type(within(dialog).getByPlaceholderText("••••••"), password);
  await user.click(within(dialog).getByRole("button", { name: "Ingresar" }));
};

const elegirPersona = async (user, nombre) => {
  await user.click(screen.getByRole("button", { expanded: false }));
  await user.click(screen.getByRole("option", { name: new RegExp(nombre) }));
};

// Primer ingreso: admin / admin123 obliga a cambiar la contraseña antes de mostrar el panel.
const primerIngreso = async user => {
  await user.click(screen.getByRole("button", { name: "🔐 Iniciar sesión" }));
  await login(user, "admin", "admin123");
  expect(await screen.findByText(/contraseña por defecto/)).toBeTruthy();
  expect(screen.queryByText("Panel Administrador")).toBeNull(); // nada del panel hasta cambiarla
  const dialog = screen.getByRole("dialog");
  await user.type(within(dialog).getByLabelText(/Contraseña actual/), "admin123");
  await user.type(within(dialog).getByLabelText(/^Nueva contraseña/), "nueva123");
  await user.type(within(dialog).getByLabelText("Repetir nueva contraseña"), "nueva123");
  await user.click(within(dialog).getByRole("button", { name: "Guardar" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect((await screen.findAllByText("Panel Administrador")).length).toBeGreaterThan(0);
};

// Personas Ana (2 hab, 1 pers) y Beto (1 hab, 3 pers), tarifas y liquidación del mes actual.
const prepararDatos = async user => {
  await user.click(screen.getByRole("button", { name: /Personas \(0\)/ }));
  const agregarPersona = async (nombre, hab, pers) => {
    await user.type(screen.getByPlaceholderText("Nombre completo"), nombre);
    const [h, p] = screen.getAllByRole("spinbutton");
    await user.clear(h); await user.type(h, String(hab));
    await user.clear(p); await user.type(p, String(pers));
    await user.click(screen.getByRole("button", { name: "➕ Agregar" }));
  };
  await agregarPersona("Ana", 2, 1);
  await agregarPersona("Beto", 1, 3);
  expect(await screen.findByText("2 persona(s) registradas")).toBeTruthy();

  await user.click(screen.getByRole("button", { name: /^💰 Tarifas$/ }));
  await user.type(screen.getByLabelText("Monto Alquiler"), "500");
  await user.type(screen.getByLabelText("Monto Agua Potable"), "100");
  await user.type(screen.getByLabelText("Monto Electricidad"), "200");
  await user.click(screen.getByRole("button", { name: /Guardar tarifas/ }));
  expect(await screen.findByText(/Tarifas guardadas/)).toBeTruthy();

  await user.click(screen.getByRole("button", { name: /^📄 Liquidaciones$/ }));
  await user.click(screen.getByRole("button", { name: /Guardar liquidación/ }));
  expect(await screen.findByText(/Liquidación guardada/)).toBeTruthy();
};

const cobrar = async (user, { metodo = "Efectivo", aPagar, recibido }) => {
  await user.selectOptions(screen.getByDisplayValue("-- Seleccione --"), metodo);
  if (aPagar !== undefined) {
    const campo = screen.getByLabelText(/Monto a pagar/);
    await user.clear(campo);
    await user.type(campo, String(aPagar));
  }
  await user.type(screen.getByPlaceholderText("0"), String(recibido));
};

describe("App (modo local)", () => {
  it("#admin en la URL ya no da acceso: abre el login", async () => {
    window.location.hash = "#admin";
    render(<App />);
    expect(await screen.findByRole("dialog")).toBeTruthy();
    expect(screen.queryByText("Panel Administrador")).toBeNull();
  });

  it("flujo completo: login, personas, tarifas, liquidación, pago y deuda pública", async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByRole("button", { name: "🔐 Iniciar sesión" }));
    await login(user, "admin", "mal");
    expect(await screen.findByText("Credenciales incorrectas")).toBeTruthy();
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Cancelar" }));
    await primerIngreso(user);
    await prepararDatos(user);

    // Pago de Ana: 500 + 100·1/4 + 200·2/3 = 658.3
    await user.click(screen.getByRole("button", { name: /Registrar Pago/ }));
    await elegirPersona(user, "Ana");
    expect(await screen.findByText("Bs.- 658,3")).toBeTruthy();
    await cobrar(user, { recibido: 700 });
    expect(screen.getByText("Bs.- 41,7")).toBeTruthy(); // cambio
    await user.click(screen.getByRole("button", { name: /Registrar pago/ }));
    expect(await screen.findByText(/Total: Bs.- 658,3/)).toBeTruthy();
    expect(await screen.findByText(/bloqueó la ventana/)).toBeTruthy();

    // Período ya pagado: no permite otro cobro
    await elegirPersona(user, "Ana");
    expect((await screen.findAllByText(/ya está pagado/)).length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: /Registrar pago/ }).disabled).toBe(true);

    // Historial (últimos meses por defecto) y resumen
    await user.click(screen.getByRole("button", { name: /Historial \(1\)/ }));
    expect(screen.getByText("Ana")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: /Resumen Financiero/ }));
    expect(screen.getAllByText(/658,3/).length).toBeGreaterThan(0);

    // Cerrar sesión → vista pública: Ana sin deuda, Beto debe 500 + 75 + 66.7 = 641.7
    await user.click(screen.getByRole("button", { name: "Salir" }));
    expect(await screen.findByText("Cobro de Alquileres y Servicios Básicos")).toBeTruthy();
    await elegirPersona(user, "Ana");
    expect(screen.queryByText(/Deuda acumulada/)).toBeNull();
    await elegirPersona(user, "Beto");
    expect(await screen.findByText(/Deuda acumulada — Bs.- 641,7/)).toBeTruthy();

    // La sesión nueva usa la contraseña cambiada
    await user.click(screen.getByRole("button", { name: "🔐 Iniciar sesión" }));
    await login(user, "admin", "admin123");
    expect(await screen.findByText("Credenciales incorrectas")).toBeTruthy();
  });

  it("pago parcial y pago complementario del mismo período", async () => {
    const user = userEvent.setup();
    render(<App />);
    await primerIngreso(user);
    await prepararDatos(user);

    await user.click(screen.getByRole("button", { name: /Registrar Pago/ }));
    await elegirPersona(user, "Ana");
    expect(await screen.findByText("Bs.- 658,3")).toBeTruthy();

    // No se puede cobrar más que el saldo
    await cobrar(user, { aPagar: 700, recibido: 700 });
    await user.click(screen.getByRole("button", { name: /Registrar pago/ }));
    expect(await screen.findByText(/supera el saldo pendiente/)).toBeTruthy();

    // Parcial: 300 de 658.3
    const campo = screen.getByLabelText(/Monto a pagar/);
    await user.clear(campo);
    await user.type(campo, "300");
    const recibido = screen.getByPlaceholderText("0");
    await user.clear(recibido);
    await user.type(recibido, "300");
    await user.click(screen.getByRole("button", { name: /Registrar pago/ }));
    expect(await screen.findByText(/Total: Bs.- 300,0/)).toBeTruthy();
    expect(screen.getByText(/queda un saldo de Bs.- 358,3/)).toBeTruthy();

    // Complementario: el saldo pendiente es el monto por defecto
    await elegirPersona(user, "Ana");
    expect(await screen.findByText("Saldo pendiente")).toBeTruthy();
    expect(screen.getByLabelText(/Monto a pagar/).value).toBe("358.3");
    await cobrar(user, { recibido: 400 });
    expect(screen.getByText("Bs.- 41,7")).toBeTruthy(); // cambio
    await user.click(screen.getByRole("button", { name: /Registrar pago/ }));
    expect(await screen.findByText(/Total: Bs.- 358,3/)).toBeTruthy();

    await elegirPersona(user, "Ana");
    expect((await screen.findAllByText(/ya está pagado/)).length).toBeGreaterThan(0);

    await user.click(screen.getByRole("button", { name: /Historial \(2\)/ }));
    await user.click(screen.getByRole("button", { name: "Salir" }));
    await elegirPersona(user, "Ana");
    expect(screen.queryByText(/Deuda acumulada/)).toBeNull();
  });

  it("recupera la contraseña con un código (modo local)", async () => {
    const user = userEvent.setup();
    render(<App />);
    await primerIngreso(user);
    await user.click(screen.getByRole("button", { name: "Salir" }));

    await user.click(await screen.findByRole("button", { name: "🔐 Iniciar sesión" }));
    let dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "¿Olvidó su contraseña?" }));
    dialog = screen.getByRole("dialog");
    await user.type(within(dialog).getByRole("textbox"), "admin");
    await user.click(within(dialog).getByRole("button", { name: "Enviar código" }));
    const aviso = await screen.findByText(/su código es \d{6}/);
    const codigo = aviso.textContent.match(/\d{6}/)[0];

    dialog = screen.getByRole("dialog");
    await user.type(within(dialog).getByLabelText(/Código de 6 dígitos/), "000000" === codigo ? "111111" : "000000");
    await user.type(within(dialog).getByLabelText(/^Nueva contraseña/), "otra1234");
    await user.type(within(dialog).getByLabelText("Repetir nueva contraseña"), "otra1234");
    await user.click(within(dialog).getByRole("button", { name: "Cambiar contraseña" }));
    expect(await screen.findByText("Código inválido o expirado")).toBeTruthy();

    const campoCodigo = within(dialog).getByLabelText(/Código de 6 dígitos/);
    await user.clear(campoCodigo);
    await user.type(campoCodigo, codigo);
    await user.click(within(dialog).getByRole("button", { name: "Cambiar contraseña" }));
    expect(await screen.findByText(/Ya puede ingresar con la nueva contraseña/)).toBeTruthy();

    dialog = screen.getByRole("dialog");
    await user.type(within(dialog).getByPlaceholderText("••••••"), "otra1234");
    await user.click(within(dialog).getByRole("button", { name: "Ingresar" }));
    // Tras recuperarla no se vuelve a pedir el cambio: entra directo al panel
    expect((await screen.findAllByText("Panel Administrador")).length).toBeGreaterThan(0);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("con PIN obligatorio, la deuda solo se ve con el PIN correcto", async () => {
    const user = userEvent.setup();
    render(<App />);
    await primerIngreso(user);
    await prepararDatos(user);

    // PIN para Beto
    await user.click(screen.getByRole("button", { name: /Personas \(2\)/ }));
    const beto = screen.getByText("Beto").closest("article");
    await user.click(within(beto).getByRole("button", { name: "Asignar PIN" }));
    const campoPin = within(beto).getByLabelText(/PIN de Beto/);
    await user.clear(campoPin);
    await user.type(campoPin, "4321");
    await user.click(within(beto).getByRole("button", { name: "Guardar PIN" }));
    expect(await within(beto).findByText("4321")).toBeTruthy();
    expect(within(beto).getByText(/PIN asignado/)).toBeTruthy();

    // Exigir PIN en la configuración
    await user.click(screen.getByRole("button", { name: "Configuración" }));
    await user.click(screen.getByRole("tab", { name: /Formulario/ }));
    await user.click(screen.getByLabelText(/Exigir PIN/));
    await user.click(screen.getByRole("button", { name: /Guardar y cerrar/ }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    await user.click(screen.getByRole("button", { name: "Salir" }));
    expect(await screen.findByText("Cobro de Alquileres y Servicios Básicos")).toBeTruthy();
    await elegirPersona(user, "Beto");
    expect(screen.queryByText(/Deuda acumulada/)).toBeNull();
    const pin = await screen.findByLabelText(/PIN para ver su deuda/);

    await user.type(pin, "0000");
    await user.click(screen.getByRole("button", { name: "Ver mi deuda" }));
    expect(await screen.findByText(/PIN incorrecto/)).toBeTruthy();
    expect(screen.queryByText(/Deuda acumulada/)).toBeNull();

    await user.clear(pin);
    await user.type(pin, "4321");
    await user.click(screen.getByRole("button", { name: "Ver mi deuda" }));
    expect(await screen.findByText(/Deuda acumulada — Bs.- 641,7/)).toBeTruthy();
  });
});
