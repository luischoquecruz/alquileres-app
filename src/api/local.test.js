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

describe("backend local: anulación, registro de cambios y cierre de sesiones", () => {
  let api;
  beforeEach(() => { localStorage.clear(); sessionStorage.clear(); api = crearBackendLocal(); });

  const adminListo = async () => {
    const l = await api.handle({ action: "login", usuario: "admin", password: "admin123" });
    await api.handle({ action: "changePassword", actual: "admin123", nueva: "segura123", token: l.token });
    return l.token;
  };
  const crearPago = (token, extra = {}) => api.handle({
    action: "createPago", token,
    pago: { personaId: 1, inquilino: "Ana", periodoMes: "Marzo", periodoAnio: 2026, total: 50, montos: { agua: 50 }, ...extra },
  });

  it("anula y restaura pagos sin borrarlos; deletePago también anula", async () => {
    const token = await adminListo();
    const { id } = await crearPago(token);
    const a = await api.handle({ action: "anularPago", id, motivo: "  cobrado por error  ", token });
    expect(a.ok).toBe(true);
    expect(a.pago).toMatchObject({ id, estado: "Anulado", anuladoPor: "Administrador", motivoAnulacion: "cobrado por error" });
    expect(a.pago.anuladoEn).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect((await api.handle({ action: "anularPago", id, token })).code).toBe("VALIDACION"); // ya anulado

    let b = await api.handle({ action: "bootstrap", token });
    expect(b.data.pagos).toHaveLength(1); // el admin lo sigue viendo
    expect(b.data.pagos[0].estado).toBe("Anulado");
    const anon = await api.handle({ action: "bootstrap" });
    expect(anon.data.pagos).toHaveLength(0); // los visitantes no ven anulados
    expect((await api.handle({ action: "consultarDeuda", personaId: 1 })).code).toBe("VALIDACION"); // persona inexistente

    const r = await api.handle({ action: "restaurarPago", id, token });
    expect(r.pago).toMatchObject({ estado: "Pagado", anuladoPor: "", anuladoEn: "", motivoAnulacion: "" });
    expect((await api.handle({ action: "restaurarPago", id, token })).code).toBe("VALIDACION"); // no está anulado

    const d = await api.handle({ action: "deletePago", id, token });
    expect(d.pago.estado).toBe("Anulado");
    b = await api.handle({ action: "bootstrap", token });
    expect(b.data.pagos).toHaveLength(1);
  });

  it("los inquilinos no reciben sus pagos anulados", async () => {
    const token = await adminListo();
    await api.handle({ action: "upsertPersona", persona: { id: 1, nombre: "Ana" }, token });
    await api.handle({ action: "upsertUsuario", usuario: { id: 7, nombre: "Ana", email: "ana", password: "ana12345", rol: "inquilino", personaId: 1 }, token });
    const { id } = await crearPago(token);
    await crearPago(token, { total: 20 });
    await api.handle({ action: "anularPago", id, token });
    const ana = await api.handle({ action: "login", usuario: "ana", password: "ana12345" });
    const b = await api.handle({ action: "bootstrap", token: ana.token });
    expect(b.data.pagos.map(p => p.total)).toEqual([20]);
    const c = await api.handle({ action: "consultarDeuda", personaId: 1 });
    expect(c.pagos.map(p => p.total)).toEqual([20]);
  });

  it("registra los cambios sin contraseñas ni PIN, del más nuevo al más viejo", async () => {
    const token = await adminListo();
    await api.handle({ action: "upsertPersona", persona: { id: 1, nombre: "Ana" }, token });
    await api.handle({ action: "setPin", personaId: 1, pin: "4321", token });
    await api.handle({ action: "upsertUsuario", usuario: { id: 7, nombre: "Ana", email: "ana", password: "secreta99", rol: "inquilino", personaId: 1 }, token });
    const { id } = await crearPago(token);
    await api.handle({ action: "anularPago", id, motivo: "error", token });

    const r = await api.handle({ action: "getRegistro", token });
    expect(r.ok).toBe(true);
    expect(r.registro.map(x => x.accion)).toEqual(["anularPago", "createPago", "upsertUsuario", "setPin", "upsertPersona", "changePassword"]);
    expect(r.registro[0]).toMatchObject({ usuario: "Administrador" });
    expect(r.registro[0].detalle).toContain("Ana, Marzo 2026, Bs 50,0. Motivo: error");
    const texto = JSON.stringify(r.registro);
    expect(texto).not.toMatch(/segura123|secreta99|4321|sha256\$/);

    expect((await api.handle({ action: "getRegistro", limite: 2, token })).registro).toHaveLength(2);
    expect((await api.handle({ action: "getRegistro" })).code).toBe("SESION");
  });

  it("cambiar o recuperar la contraseña cierra las otras sesiones; la que cambió sigue válida", async () => {
    const t1 = await adminListo();
    const t2 = (await api.handle({ action: "login", usuario: "admin", password: "segura123" })).token;
    const c = await api.handle({ action: "changePassword", actual: "segura123", nueva: "otra12345", token: t1 });
    expect(c.ok).toBe(true);
    expect((await api.handle({ action: "saveConfig", config: {}, token: t1 })).ok).toBe(true);
    expect((await api.handle({ action: "saveConfig", config: {}, token: t2 })).code).toBe("SESION");
    expect((await api.handle({ action: "bootstrap", token: t2 })).sesion).toBeNull();

    const rec = await api.handle({ action: "solicitarRecuperacion", usuario: "admin" });
    const ok = await api.handle({ action: "confirmarRecuperacion", usuario: "admin", codigo: rec.codigoLocal, nueva: "nueva12345" });
    expect(ok.ok).toBe(true);
    expect((await api.handle({ action: "saveConfig", config: {}, token: t1 })).code).toBe("SESION");
  });

  it("una contraseña puesta por el admin o borrar el usuario cierra las sesiones de esa persona", async () => {
    const token = await adminListo();
    await api.handle({ action: "upsertUsuario", usuario: { id: 7, nombre: "Ana", email: "ana", password: "ana12345", rol: "inquilino" }, token });
    const ana = (await api.handle({ action: "login", usuario: "ana", password: "ana12345" })).token;
    expect((await api.handle({ action: "bootstrap", token: ana })).sesion).not.toBeNull();
    await api.handle({ action: "upsertUsuario", usuario: { id: 7, nombre: "Ana", email: "ana", password: "temporal1", rol: "inquilino" }, token });
    expect((await api.handle({ action: "bootstrap", token: ana })).sesion).toBeNull();

    const ana2 = (await api.handle({ action: "login", usuario: "ana", password: "temporal1" })).token;
    expect((await api.handle({ action: "bootstrap", token: ana2 })).sesion).not.toBeNull();
    await api.handle({ action: "deleteUsuario", id: 7, token });
    expect((await api.handle({ action: "bootstrap", token: ana2 })).sesion).toBeNull();
    expect((await api.handle({ action: "bootstrap", token })).sesion).not.toBeNull(); // el admin sigue
  });
});
