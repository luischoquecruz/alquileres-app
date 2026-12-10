// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from "vitest";
import { crearBackendLocal } from "./local.js";

describe("backend local: seguridad, pagos parciales, PIN y recuperación", () => {
  let api;
  beforeEach(() => { localStorage.clear(); sessionStorage.clear(); api = crearBackendLocal(); });

  const entrar = async (usuario = "admin", password = "admin123") => api.handle({ action: "login", usuario, password });

  it("con admin123 la sesión debe cambiar la contraseña y no puede escribir", async () => {
    const l = await entrar();
    expect(l.debeCambiarPassword).toBe(true);
    expect(l.sesion.debeCambiarPassword).toBe(true);
    const r = await api.handle({ action: "saveConfig", config: {}, token: l.token });
    expect(r.code).toBe("CAMBIAR_PASSWORD");
    const b = await api.handle({ action: "bootstrap", token: l.token });
    expect(b.data.usuarios).toBeUndefined();
    const c = await api.handle({ action: "changePassword", actual: "admin123", nueva: "segura123", token: l.token });
    expect(c.ok).toBe(true);
    expect(c.sesion.debeCambiarPassword).toBe(false);
    expect((await api.handle({ action: "saveConfig", config: {}, token: l.token })).ok).toBe(true);
  });

  const adminListo = async () => {
    const l = await entrar();
    await api.handle({ action: "changePassword", actual: "admin123", nueva: "segura123", token: l.token });
    return l.token;
  };

  it("createPago genera el id, acepta pagos parciales y frena el doble envío", async () => {
    const token = await adminListo();
    const base = { personaId: 1, periodoMes: "Marzo", periodoAnio: 2026, total: 50, montos: { agua: 50 } };
    const a = await api.handle({ action: "createPago", pago: { ...base, id: 123 }, token });
    expect(a.ok).toBe(true);
    expect(a.id).not.toBe(123);
    const dup = await api.handle({ action: "createPago", pago: base, token });
    expect(dup.code).toBe("DUPLICADO");
    const segundo = await api.handle({ action: "createPago", pago: { ...base, total: 30 }, token });
    expect(segundo.ok).toBe(true);
  });

  it("con consultaConPin el anónimo no recibe pagos y consulta con PIN", async () => {
    const token = await adminListo();
    await api.handle({ action: "upsertPersona", persona: { id: 7, nombre: "Ana" }, token });
    await api.handle({ action: "createPago", pago: { personaId: 7, periodoMes: "Marzo", periodoAnio: 2026, total: 10 }, token });
    await api.handle({ action: "saveConfig", config: { consultaConPin: true }, token });
    expect((await api.handle({ action: "setPin", personaId: 7, pin: "12a" , token })).code).toBe("VALIDACION");
    await api.handle({ action: "setPin", personaId: 7, pin: "4321", token });
    const adminB = await api.handle({ action: "bootstrap", token });
    expect(adminB.data.personas[0].tienePin).toBe(true);
    expect(adminB.data.personas[0].pin).toBeUndefined();
    const anon = await api.handle({ action: "bootstrap" });
    expect(anon.data.pagos).toEqual([]);
    expect((await api.handle({ action: "consultarDeuda", personaId: 7, pin: "0000" })).code).toBe("PIN");
    const ok = await api.handle({ action: "consultarDeuda", personaId: 7, pin: "4321" });
    expect(ok.pagos).toHaveLength(1);
  });

  it("recuperación: código válido cambia la contraseña y desbloquea el login", async () => {
    await adminListo();
    for (let i = 0; i < 5; i++) await entrar("admin", "mala");
    expect((await entrar("admin", "segura123")).code).toBe("BLOQUEADO");
    const s = await api.handle({ action: "solicitarRecuperacion", usuario: "admin" });
    expect(s.ok).toBe(true);
    expect(s.codigoLocal).toMatch(/^\d{6}$/);
    const generico = await api.handle({ action: "solicitarRecuperacion", usuario: "noexiste" });
    expect(generico.ok).toBe(true);
    expect(generico.mensaje).toBe(s.mensaje);
    expect((await api.handle({ action: "confirmarRecuperacion", usuario: "admin", codigo: "000000", nueva: "otra1234" })).code).toBe("CODIGO");
    expect((await api.handle({ action: "confirmarRecuperacion", usuario: "admin", codigo: s.codigoLocal, nueva: "otra1234" })).ok).toBe(true);
    const l = await entrar("admin", "otra1234");
    expect(l.ok).toBe(true);
    expect(l.debeCambiarPassword).toBe(false);
  });

  it("contraseña temporal puesta por el admin obliga a cambiarla", async () => {
    const token = await adminListo();
    await api.handle({ action: "upsertUsuario", usuario: { id: 2, nombre: "Beto", email: "beto", password: "temporal1", rol: "inquilino" }, token });
    expect((await entrar("beto", "temporal1")).debeCambiarPassword).toBe(true);
  });
});
