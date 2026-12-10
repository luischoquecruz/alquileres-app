// Ejecuta Code.gs contra un simulador en memoria de los servicios de Apps Script.
import { describe, it, expect, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { createHash, randomUUID } from "node:crypto";

const codigo = readFileSync(new URL("../Code.gs", import.meta.url), "utf8");

function crearEntorno({ mailFalla = false } = {}) {
  const hojas = {};
  const cache = new Map();
  const propiedades = new Map();
  const correos = [];

  const crearHoja = () => {
    let celdas = []; // filas de valores
    const ancho = () => Math.max(0, ...celdas.map(r => r.length));
    const sheet = {
      getLastRow: () => celdas.length,
      getLastColumn: () => ancho(),
      getDataRange: () => sheet.getRange(1, 1, Math.max(celdas.length, 1), Math.max(ancho(), 1)),
      clearContents: () => { celdas = []; },
      appendRow: fila => { celdas.push(fila.map(v => (typeof v === "string" && v.startsWith("'") ? v.slice(1) : v))); },
      deleteRow: r => { celdas.splice(r - 1, 1); },
      getRange: (row, col, nRows = 1, nCols = 1) => ({
        getValues: () => Array.from({ length: nRows }, (_, i) =>
          Array.from({ length: nCols }, (_, j) => celdas[row - 1 + i]?.[col - 1 + j] ?? "")),
        getValue: () => celdas[row - 1]?.[col - 1] ?? "",
        setValue: v => sheet.getRange(row, col).setValues([[v]]),
        setValues: vals => vals.forEach((fila, i) => fila.forEach((v, j) => {
          while (celdas.length < row + i) celdas.push([]);
          // Sheets guarda "'texto" como texto sin el apóstrofo
          celdas[row - 1 + i][col - 1 + j] = typeof v === "string" && v.startsWith("'") ? v.slice(1) : v;
        })),
      }),
      _celdas: () => celdas,
    };
    return sheet;
  };

  const globals = {
    SpreadsheetApp: {
      getActiveSpreadsheet: () => ({
        getSheetByName: n => hojas[n] || null,
        insertSheet: n => (hojas[n] = crearHoja()),
      }),
    },
    CacheService: {
      getScriptCache: () => ({
        get: k => (cache.has(k) ? cache.get(k) : null),
        put: (k, v) => cache.set(k, v),
        remove: k => cache.delete(k),
      }),
    },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: k => (propiedades.has(k) ? propiedades.get(k) : null),
        setProperty: (k, v) => propiedades.set(k, String(v)),
      }),
    },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock: () => {} }) },
    ContentService: {
      MimeType: { JSON: "json" },
      createTextOutput: txt => ({ setMimeType: () => JSON.parse(txt) }),
    },
    Session: { getScriptTimeZone: () => "America/La_Paz" },
    MailApp: { sendEmail: msg => { if (mailFalla) throw new Error("cuota de correo agotada"); correos.push(msg); } },
    Utilities: {
      getUuid: () => randomUUID(),
      DigestAlgorithm: { SHA_256: "sha256" },
      Charset: { UTF_8: "utf8" },
      computeDigest: (_alg, txt) => [...createHash("sha256").update(txt, "utf8").digest()].map(b => (b > 127 ? b - 256 : b)),
      formatDate: d => d.toISOString().slice(0, 10),
    },
  };

  const fn = new Function(...Object.keys(globals), `${codigo}; return { doPost, hojas: null };`);
  const { doPost } = fn(...Object.values(globals));
  const llamar = body => doPost({ postData: { contents: JSON.stringify(body) } });
  return { llamar, hojas, crearHoja, correos, cache, propiedades };
}

describe("Code.gs", () => {
  let env;
  beforeEach(() => { env = crearEntorno(); });

  const loginAdmin = () => env.llamar({ action: "login", usuario: "admin", password: "admin123" });
  // Admin listo para escribir: cambia la contraseña por defecto (el servidor lo exige)
  const adminListo = () => {
    const r = loginAdmin();
    env.llamar({ action: "changePassword", token: r.token, actual: "admin123", nueva: "segura123" });
    return r;
  };
  const codigoDelCorreo = () => env.correos.at(-1).body.match(/\b(\d{6})\b/)[1];

  it("crea el admin inicial con hash y pide cambiar la contraseña", () => {
    const r = loginAdmin();
    expect(r.ok).toBe(true);
    expect(r.debeCambiarPassword).toBe(true);
    expect(r.sesion.rol).toBe("admin");
    const pass = env.hojas.Usuarios._celdas()[1][3];
    expect(pass).toMatch(/^sha256\$/);
  });

  it("rechaza escrituras sin token o con token de inquilino", () => {
    expect(env.llamar({ action: "deletePago", id: 1 }).code).toBe("SESION");
    const { token } = adminListo();
    env.llamar({ action: "upsertUsuario", token, usuario: { id: 2, nombre: "Ana", email: "ana", password: "secreta1", rol: "inquilino", personaId: 1 } });
    const inq = env.llamar({ action: "login", usuario: "ana", password: "secreta1" });
    expect(inq.ok).toBe(true);
    expect(env.llamar({ action: "deletePago", token: inq.token, id: 1 }).code).toBe("PERMISO");
  });

  it("nunca devuelve contraseñas y limita datos públicos", () => {
    const { token } = adminListo();
    env.llamar({ action: "upsertPersona", token, persona: { id: 1, nombre: "Ana", telefono: "777", email: "a@x", habitaciones: 2, personas: 1, activo: true } });
    const admin = env.llamar({ action: "bootstrap", token });
    expect(admin.data.usuarios[0].password).toBeUndefined();
    expect(admin.data.personas[0].telefono).toBe("777");
    const pub = env.llamar({ action: "bootstrap" });
    expect(pub.data.usuarios).toBeUndefined();
    expect(pub.data.personas[0]).toEqual({ id: 1, nombre: "Ana", inmueble: "", habitaciones: 2, personas: 1, activo: true });
  });

  it("migra contraseñas en texto plano al primer login", () => {
    const sheet = env.crearHoja();
    env.hojas.Usuarios = sheet;
    sheet.appendRow(["id", "nombre", "email", "password", "rol", "personaId"]);
    sheet.appendRow([1, "Administrador", "admin", "vieja123", "admin", ""]);
    expect(env.llamar({ action: "login", usuario: "admin", password: "mal" }).ok).toBe(false);
    const r = env.llamar({ action: "login", usuario: "ADMIN", password: "vieja123" });
    expect(r.ok).toBe(true);
    expect(r.debeCambiarPassword).toBe(true); // texto plano = contraseña temporal
    expect(sheet._celdas()[1][3]).toMatch(/^sha256\$/);
    expect(env.llamar({ action: "login", usuario: "admin", password: "vieja123" }).ok).toBe(true);
  });

  it("acepta hashes antiguos de 500 iteraciones (formato anterior) y los migra al formato actual", () => {
    let h = "sal:clave123";
    for (let i = 0; i < 500; i++) h = createHash("sha256").update(h + "clave123", "utf8").digest("hex");
    const sheet = env.crearHoja();
    env.hojas.Usuarios = sheet;
    sheet.appendRow(["id", "nombre", "email", "password", "rol", "personaId"]);
    sheet.appendRow([1, "Administrador", "admin", `sha256$500$sal$${h}`, "admin", ""]);
    expect(env.llamar({ action: "login", usuario: "admin", password: "clave123" }).ok).toBe(true);
    expect(sheet._celdas()[1][3]).toMatch(/^sha256\$200\$/);
    expect(env.llamar({ action: "login", usuario: "admin", password: "clave123" }).ok).toBe(true);
    expect(env.llamar({ action: "login", usuario: "admin", password: "otra" }).ok).toBe(false);
  });

  it("bloquea tras 5 intentos fallidos", () => {
    loginAdmin();
    for (let i = 0; i < 5; i++) env.llamar({ action: "login", usuario: "admin", password: "x" });
    expect(loginAdmin().code).toBe("BLOQUEADO");
  });

  it("pagos: id del servidor, montos dinámicos, anti doble envío y anulación por id", () => {
    const { token } = adminListo();
    const pago = { id: 10, personaId: "1", inquilino: "Ana", periodoMes: "Enero", periodoAnio: 2026, total: 150, metodo: "Efectivo", fecha: "2026-01-05", montos: { agua: 50, cable_1: 100 } };
    const r = env.llamar({ action: "createPago", token, pago });
    expect(r.ok).toBe(true);
    expect(r.id).not.toBe(10); // el id del cliente se ignora
    expect(env.llamar({ action: "createPago", token, pago: { ...pago, id: 11 } }).code).toBe("DUPLICADO");
    const pagos = env.llamar({ action: "bootstrap", token }).data.pagos;
    expect(pagos).toHaveLength(1);
    expect(pagos[0].id).toBe(r.id);
    expect(pagos[0].cable_1).toBe(100);
    expect(pagos[0].agua).toBe(50);
    const pub = env.llamar({ action: "bootstrap" }).data.pagos[0];
    expect(pub.metodo).toBeUndefined();
    expect(pub.total).toBe(150);
    // deletePago ya no borra la fila: es un alias de anularPago (el pago queda en la hoja, anulado)
    expect(env.llamar({ action: "deletePago", token, id: r.id }).ok).toBe(true);
    const tras = env.llamar({ action: "bootstrap", token }).data.pagos;
    expect(tras).toHaveLength(1);
    expect(tras[0].estado).toBe("Anulado");
    expect(env.llamar({ action: "bootstrap" }).data.pagos).toHaveLength(0); // el público no lo ve
  });

  it("pagos: un id enviado por el cliente no sobrescribe un pago existente", () => {
    const { token } = adminListo();
    const base = { personaId: "1", periodoMes: "Enero", periodoAnio: 2026, montos: {} };
    const a = env.llamar({ action: "createPago", token, pago: { ...base, total: 100 } });
    env.llamar({ action: "createPago", token, pago: { ...base, personaId: "2", total: 80, id: a.id } });
    const pagos = env.llamar({ action: "bootstrap", token }).data.pagos;
    expect(pagos).toHaveLength(2);
    expect(pagos.find(p => p.id === a.id).total).toBe(100);
  });

  it("pagos: acepta un pago parcial y luego el complementario del mismo período", () => {
    const { token } = adminListo();
    const base = { personaId: "1", periodoMes: "Enero", periodoAnio: 2026, montos: {} };
    expect(env.llamar({ action: "createPago", token, pago: { ...base, total: 60 } }).ok).toBe(true);
    expect(env.llamar({ action: "createPago", token, pago: { ...base, total: 40 } }).ok).toBe(true);
    expect(env.llamar({ action: "bootstrap", token }).data.pagos).toHaveLength(2);
  });

  it("pagos: el mismo monto ya no es duplicado pasados 120 s", () => {
    const { token } = adminListo();
    const pago = { personaId: "1", periodoMes: "Enero", periodoAnio: 2026, total: 50, montos: {} };
    env.llamar({ action: "createPago", token, pago });
    const celdas = env.hojas.Pagos._celdas();
    celdas[1][celdas[0].indexOf("CreadoEn")] = new Date(Date.now() - 121000).toISOString();
    expect(env.llamar({ action: "createPago", token, pago }).ok).toBe(true);
  });

  it("migra liquidaciones del formato antiguo (JSON en A1) a una fila por período", () => {
    const sheet = env.crearHoja();
    env.hojas.Liquidaciones = sheet;
    sheet.appendRow([JSON.stringify({ "2025-12": { servicios: { luz: { totalFactura: 10 } } } })]);
    expect(env.llamar({ action: "bootstrap" }).data.liquidaciones["2025-12"].servicios.luz.totalFactura).toBe(10);
    const { token } = adminListo();
    env.llamar({ action: "setLiquidacion", token, clave: "2026-01", datos: { servicios: {} } });
    const liq = env.llamar({ action: "bootstrap" }).data.liquidaciones;
    expect(Object.keys(liq).sort()).toEqual(["2025-12", "2026-01"]);
    expect(sheet._celdas()[0]).toEqual(["Clave", "Datos"]);
    expect(env.llamar({ action: "setLiquidacion", token, clave: "mal", datos: {} }).code).toBe("VALIDACION");
  });

  it("no permite quedarse sin administradores", () => {
    const { token, sesion } = adminListo();
    expect(env.llamar({ action: "deleteUsuario", token, id: sesion.id }).code).toBe("VALIDACION");
    expect(env.llamar({ action: "upsertUsuario", token, usuario: { id: 1, nombre: "A", email: "admin", rol: "inquilino" } }).code).toBe("VALIDACION");
  });

  it("cambia la contraseña verificando la actual", () => {
    const { token } = loginAdmin();
    expect(env.llamar({ action: "changePassword", token, actual: "mal", nueva: "nueva123" }).ok).toBe(false);
    expect(env.llamar({ action: "changePassword", token, actual: "admin123", nueva: "admin123" }).code).toBe("VALIDACION");
    expect(env.llamar({ action: "changePassword", token, actual: "admin123", nueva: "nueva123" }).ok).toBe(true);
    expect(env.llamar({ action: "login", usuario: "admin", password: "nueva123" }).debeCambiarPassword).toBe(false);
  });

  it("migra la hoja Pagos antigua sin perder datos (agrega columna Detalle)", () => {
    const sheet = env.crearHoja();
    env.hojas.Pagos = sheet;
    const viejos = ["ID", "Fecha", "CreadoEn", "Inquilino", "PersonaId", "MontoRecibido", "Cambio", "PeriodoMes", "PeriodoAnio", "Alquiler", "Agua", "Luz", "Gas", "Internet", "Otros", "Total", "Metodo", "Estado", "Notas"];
    sheet.appendRow(viejos);
    sheet.appendRow([5, "2025-11-02", "", "Beto", "2", 100, 0, "Noviembre", 2025, 0, 40, 60, 0, 0, 0, 100, "Efectivo", "Pagado", ""]);
    const { token } = adminListo();
    env.llamar({ action: "createPago", token, pago: { id: 6, personaId: "1", periodoMes: "Enero", periodoAnio: 2026, total: 10, montos: { luz: 10 } } });
    const pagos = env.llamar({ action: "bootstrap", token }).data.pagos;
    expect(pagos.find(p => p.id === 5)).toMatchObject({ agua: 40, luz: 60, inquilino: "Beto" });
    // Detalle se agrega tras las columnas viejas; luego van las columnas de anulación
    const encabezados = sheet._celdas()[0];
    expect(encabezados.slice(viejos.length)).toEqual(["Detalle", "AnuladoPor", "AnuladoEn", "MotivoAnulacion"]);
  });
  it("M3: con la contraseña por defecto no permite acciones de admin hasta cambiarla", () => {
    const { token, sesion } = loginAdmin();
    expect(sesion.debeCambiarPassword).toBe(true);
    expect(env.llamar({ action: "upsertPersona", token, persona: { id: 1, nombre: "Ana" } }).code).toBe("CAMBIAR_PASSWORD");
    const boot = env.llamar({ action: "bootstrap", token });
    expect(boot.data.usuarios).toBeUndefined(); // ve lo mismo que un anónimo
    expect(boot.sesion.debeCambiarPassword).toBe(true);
    const c = env.llamar({ action: "changePassword", token, actual: "admin123", nueva: "segura123" });
    expect(c.ok).toBe(true);
    expect(c.sesion.debeCambiarPassword).toBe(false);
    // el mismo token queda habilitado
    expect(env.llamar({ action: "upsertPersona", token, persona: { id: 1, nombre: "Ana" } }).ok).toBe(true);
    expect(env.llamar({ action: "bootstrap", token }).data.usuarios).toHaveLength(1);
  });

  it("contraseña asignada por el admin a otro usuario es temporal; la propia no", () => {
    const { token, sesion } = adminListo();
    env.llamar({ action: "upsertUsuario", token, usuario: { id: 2, nombre: "Ana", email: "ana", password: "temporal1", rol: "admin" } });
    const ana = env.llamar({ action: "login", usuario: "ana", password: "temporal1" });
    expect(ana.debeCambiarPassword).toBe(true);
    expect(env.llamar({ action: "deletePago", token: ana.token, id: 1 }).code).toBe("CAMBIAR_PASSWORD");
    env.llamar({ action: "upsertUsuario", token, usuario: { id: sesion.id, nombre: "Administrador", email: "admin", password: "propia123", rol: "admin" } });
    expect(env.llamar({ action: "login", usuario: "admin", password: "propia123" }).debeCambiarPassword).toBe(false);
    // editar sin password conserva la marca
    env.llamar({ action: "upsertUsuario", token, usuario: { id: 2, nombre: "Ana B", email: "ana", rol: "admin" } });
    expect(env.llamar({ action: "login", usuario: "ana", password: "temporal1" }).debeCambiarPassword).toBe(true);
  });

  it("M5: textos que empiezan con = + - @ se guardan como texto", () => {
    const { token } = adminListo();
    env.llamar({ action: "upsertPersona", token, persona: { id: 1, nombre: "=IMPORTXML(\"http://x\")", telefono: "+59171234567", notas: "@nota" } });
    const fila = env.hojas.Personas._celdas()[1];
    expect(fila).toContain('=IMPORTXML("http://x")'); // el simulador quita el apóstrofo como Sheets
    const p = env.llamar({ action: "bootstrap", token }).data.personas[0];
    expect(p.telefono).toBe("+59171234567");
    expect(p.notas).toBe("@nota");
  });

  it("PIN: el admin lo asigna hasheado, ve tienePin y editar la persona no lo borra", () => {
    const { token } = adminListo();
    env.llamar({ action: "upsertPersona", token, persona: { id: 1, nombre: "Ana" } });
    expect(env.llamar({ action: "setPin", token, personaId: 1, pin: "12a4" }).code).toBe("VALIDACION");
    expect(env.llamar({ action: "setPin", token, personaId: 1, pin: "123" }).code).toBe("VALIDACION");
    expect(env.llamar({ action: "setPin", token, personaId: 99, pin: "1234" }).code).toBe("VALIDACION");
    expect(env.llamar({ action: "setPin", token, personaId: 1, pin: "1234" }).ok).toBe(true);
    const hoja = env.hojas.Personas._celdas();
    expect(hoja[1][hoja[0].indexOf("pin")]).toMatch(/^sha256\$/);
    let admin = env.llamar({ action: "bootstrap", token }).data.personas[0];
    expect(admin.pin).toBeUndefined();
    expect(admin.tienePin).toBe(true);
    env.llamar({ action: "upsertPersona", token, persona: { ...admin, nombre: "Ana María" } });
    admin = env.llamar({ action: "bootstrap", token }).data.personas[0];
    expect(admin.tienePin).toBe(true);
    expect(env.llamar({ action: "bootstrap" }).data.personas[0].pin).toBeUndefined();
    env.llamar({ action: "setPin", token, personaId: 1, pin: "" });
    expect(env.llamar({ action: "bootstrap", token }).data.personas[0].tienePin).toBe(false);
  });

  it("consultaConPin: el anónimo no recibe pagos y consulta su deuda con PIN", () => {
    const { token } = adminListo();
    env.llamar({ action: "upsertPersona", token, persona: { id: 1, nombre: "Ana" } });
    env.llamar({ action: "upsertPersona", token, persona: { id: 2, nombre: "Beto" } });
    env.llamar({ action: "createPago", token, pago: { personaId: "1", inquilino: "Ana", periodoMes: "Enero", periodoAnio: 2026, total: 100, metodo: "Efectivo", montos: {} } });
    env.llamar({ action: "createPago", token, pago: { personaId: "2", inquilino: "Beto", periodoMes: "Enero", periodoAnio: 2026, total: 70, montos: {} } });

    // Sin el ajuste: comportamiento anterior, sin PIN
    expect(env.llamar({ action: "bootstrap" }).data.pagos).toHaveLength(2);
    expect(env.llamar({ action: "consultarDeuda", personaId: 1 }).pagos).toHaveLength(1);

    env.llamar({ action: "saveConfig", token, config: { consultaConPin: true } });
    env.llamar({ action: "setPin", token, personaId: 1, pin: "4321" });
    expect(env.llamar({ action: "bootstrap" }).data.pagos).toEqual([]);
    expect(env.llamar({ action: "consultarDeuda", personaId: 2, pin: "4321" }).code).toBe("PIN"); // sin PIN asignado
    expect(env.llamar({ action: "consultarDeuda", personaId: 1, pin: "0000" }).code).toBe("PIN");
    const r = env.llamar({ action: "consultarDeuda", personaId: 1, pin: "4321" });
    expect(r.ok).toBe(true);
    expect(r.pagos).toHaveLength(1);
    expect(r.pagos[0]).toMatchObject({ personaId: "1", total: 100 });
    expect(r.pagos[0].metodo).toBeUndefined();
  });

  it("consultaConPin: bloquea la persona tras 5 PIN incorrectos", () => {
    const { token } = adminListo();
    env.llamar({ action: "upsertPersona", token, persona: { id: 1, nombre: "Ana" } });
    env.llamar({ action: "saveConfig", token, config: { consultaConPin: true } });
    env.llamar({ action: "setPin", token, personaId: 1, pin: "4321" });
    for (let i = 0; i < 5; i++) expect(env.llamar({ action: "consultarDeuda", personaId: 1, pin: "1111" }).code).toBe("PIN");
    expect(env.llamar({ action: "consultarDeuda", personaId: 1, pin: "4321" }).code).toBe("BLOQUEADO");
  });

  it("consultaConPin: el inquilino logueado sigue viendo sus propios pagos", () => {
    const { token } = adminListo();
    env.llamar({ action: "upsertUsuario", token, usuario: { id: 2, nombre: "Ana", email: "ana", password: "secreta1", rol: "inquilino", personaId: "1" } });
    env.llamar({ action: "createPago", token, pago: { personaId: "1", periodoMes: "Enero", periodoAnio: 2026, total: 100, metodo: "Efectivo", montos: {} } });
    env.llamar({ action: "createPago", token, pago: { personaId: "2", periodoMes: "Enero", periodoAnio: 2026, total: 70, montos: {} } });
    env.llamar({ action: "saveConfig", token, config: { consultaConPin: true } });
    const ana = env.llamar({ action: "login", usuario: "ana", password: "secreta1" });
    env.llamar({ action: "changePassword", token: ana.token, actual: "secreta1", nueva: "propia123" });
    const pagos = env.llamar({ action: "bootstrap", token: ana.token }).data.pagos;
    expect(pagos).toHaveLength(1);
    expect(pagos[0].metodo).toBe("Efectivo");
  });

  it("recuperación: envía un código por email y permite crear una contraseña nueva", () => {
    const { token } = adminListo();
    env.llamar({ action: "upsertUsuario", token, usuario: { id: 2, nombre: "Ana", email: "ana@correo.com", password: "temporal1", rol: "inquilino" } });
    const r = env.llamar({ action: "solicitarRecuperacion", usuario: "ANA@correo.com" });
    expect(r.ok).toBe(true);
    expect(env.correos).toHaveLength(1);
    expect(env.correos[0].to).toBe("ana@correo.com");
    const codigo = codigoDelCorreo();
    // el código no queda en claro en la caché
    expect([...env.cache.values()].join(" ")).not.toContain(codigo);
    expect(env.llamar({ action: "confirmarRecuperacion", usuario: "ana@correo.com", codigo, nueva: "corta" }).code).toBe("VALIDACION");
    const ok = env.llamar({ action: "confirmarRecuperacion", usuario: "ana@correo.com", codigo, nueva: "nuevaClave1" });
    expect(ok.ok).toBe(true);
    const login = env.llamar({ action: "login", usuario: "ana@correo.com", password: "nuevaClave1" });
    expect(login.ok).toBe(true);
    expect(login.debeCambiarPassword).toBe(false);
    // el código es de un solo uso
    expect(env.llamar({ action: "confirmarRecuperacion", usuario: "ana@correo.com", codigo, nueva: "otraClave1" }).code).toBe("CODIGO");
  });

  it("recuperación: respuesta idéntica exista o no el usuario, y sin email no se envía nada", () => {
    const { token } = adminListo();
    const a = env.llamar({ action: "solicitarRecuperacion", usuario: "noexiste@x.com" });
    const b = env.llamar({ action: "solicitarRecuperacion", usuario: "admin" }); // usuario sin email válido
    expect(a).toEqual(b);
    expect(env.correos).toHaveLength(0);
    expect(token).toBeTruthy();
  });

  it("recuperación: máximo 3 solicitudes por hora y 5 intentos por código", () => {
    const { token } = adminListo();
    env.llamar({ action: "upsertUsuario", token, usuario: { id: 2, nombre: "Ana", email: "ana@correo.com", password: "temporal1", rol: "inquilino" } });
    for (let i = 0; i < 5; i++) env.llamar({ action: "solicitarRecuperacion", usuario: "ana@correo.com" });
    expect(env.correos).toHaveLength(3);
    const codigo = codigoDelCorreo();
    const malo = codigo === "000000" ? "111111" : "000000";
    for (let i = 0; i < 5; i++) expect(env.llamar({ action: "confirmarRecuperacion", usuario: "ana@correo.com", codigo: malo, nueva: "nuevaClave1" }).code).toBe("CODIGO");
    // agotados los intentos, ni el código correcto sirve
    expect(env.llamar({ action: "confirmarRecuperacion", usuario: "ana@correo.com", codigo, nueva: "nuevaClave1" }).code).toBe("CODIGO");
  });

  it("recuperación: desbloquea al usuario bloqueado por intentos fallidos (M2)", () => {
    const { token, sesion } = adminListo();
    env.llamar({ action: "upsertUsuario", token, usuario: { id: sesion.id, nombre: "Administrador", email: "dueno@correo.com", password: "segura123", rol: "admin" } });
    for (let i = 0; i < 5; i++) env.llamar({ action: "login", usuario: "dueno@correo.com", password: "x" });
    expect(env.llamar({ action: "login", usuario: "dueno@correo.com", password: "segura123" }).code).toBe("BLOQUEADO");
    env.llamar({ action: "solicitarRecuperacion", usuario: "dueno@correo.com" });
    expect(env.llamar({ action: "confirmarRecuperacion", usuario: "dueno@correo.com", codigo: codigoDelCorreo(), nueva: "recuperada1" }).ok).toBe(true);
    expect(env.llamar({ action: "login", usuario: "dueno@correo.com", password: "recuperada1" }).ok).toBe(true);
  });

  it("recuperación: un fallo de MailApp no se revela al visitante", () => {
    env = crearEntorno({ mailFalla: true });
    const { token } = adminListo();
    env.llamar({ action: "upsertUsuario", token, usuario: { id: 2, nombre: "Ana", email: "ana@correo.com", password: "temporal1", rol: "inquilino" } });
    const original = console.error;
    const errores = [];
    console.error = m => errores.push(m);
    try {
      const conUsuario = env.llamar({ action: "solicitarRecuperacion", usuario: "ana@correo.com" });
      const sinUsuario = env.llamar({ action: "solicitarRecuperacion", usuario: "nadie@correo.com" });
      expect(conUsuario).toEqual(sinUsuario);
      expect(errores.join(" ")).toContain("cuota de correo agotada");
    } finally { console.error = original; }
  });

  // ── Pagos anulados, registro de cambios, versión de sesión y caché pública ──

  const crearPagoAna = (token, extra = {}) => env.llamar({ action: "createPago", token, pago: {
    personaId: "1", inquilino: "Ana", periodoMes: "Noviembre", periodoAnio: 2026, total: 650, metodo: "Efectivo", montos: { alquiler: 650 }, ...extra,
  } });

  it("anula un pago con quién, cuándo y motivo, y lo restaura", () => {
    const { token } = adminListo();
    const { id } = crearPagoAna(token);
    const a = env.llamar({ action: "anularPago", token, id, motivo: "  Cobrado dos veces  " });
    expect(a.ok).toBe(true);
    expect(a.pago).toMatchObject({ id, estado: "Anulado", anuladoPor: "Administrador", motivoAnulacion: "Cobrado dos veces" });
    expect(new Date(a.pago.anuladoEn).getTime()).toBeGreaterThan(0);
    const enHoja = env.llamar({ action: "bootstrap", token }).data.pagos.find(p => p.id === id);
    expect(enHoja).toMatchObject({ estado: "Anulado", anuladoPor: "Administrador", motivoAnulacion: "Cobrado dos veces" });

    const r = env.llamar({ action: "restaurarPago", token, id });
    expect(r.ok).toBe(true);
    expect(r.pago).toEqual({ id, estado: "Pagado", anuladoPor: "", anuladoEn: "", motivoAnulacion: "" });
    expect(env.llamar({ action: "bootstrap", token }).data.pagos.find(p => p.id === id).estado).toBe("Pagado");
  });

  it("no anula dos veces, no restaura un pago vigente y rechaza ids inexistentes", () => {
    const { token } = adminListo();
    const { id } = crearPagoAna(token);
    expect(env.llamar({ action: "restaurarPago", token, id }).code).toBe("VALIDACION");
    expect(env.llamar({ action: "anularPago", token, id }).ok).toBe(true);
    expect(env.llamar({ action: "anularPago", token, id }).code).toBe("VALIDACION");
    expect(env.llamar({ action: "anularPago", token, id: 999 }).code).toBe("VALIDACION");
    expect(env.llamar({ action: "anularPago", token }).code).toBe("VALIDACION");
    // el motivo se recorta a 200 caracteres
    const { id: id2 } = crearPagoAna(token, { total: 10 });
    expect(env.llamar({ action: "anularPago", token, id: id2, motivo: "x".repeat(500) }).pago.motivoAnulacion).toHaveLength(200);
  });

  it("anónimos, inquilinos y consultarDeuda no reciben pagos anulados; un anulado no cuenta como duplicado", () => {
    const { token } = adminListo();
    env.llamar({ action: "upsertPersona", token, persona: { id: 1, nombre: "Ana", activo: true } });
    env.llamar({ action: "upsertUsuario", token, usuario: { id: 2, nombre: "Ana", email: "ana", password: "secreta1", rol: "inquilino", personaId: 1 } });
    const { id } = crearPagoAna(token);
    env.llamar({ action: "anularPago", token, id });
    expect(env.llamar({ action: "bootstrap" }).data.pagos).toHaveLength(0);
    expect(env.llamar({ action: "consultarDeuda", personaId: 1 }).pagos).toHaveLength(0);
    const inq = env.llamar({ action: "login", usuario: "ana", password: "secreta1" });
    env.llamar({ action: "changePassword", token: inq.token, actual: "secreta1", nueva: "propia123" });
    expect(env.llamar({ action: "bootstrap", token: inq.token }).data.pagos).toHaveLength(0);
    // volver a registrar el mismo monto enseguida no es "doble envío" si el anterior fue anulado
    expect(crearPagoAna(token).ok).toBe(true);
  });

  it("registra cada escritura con usuario y detalle legible, sin contraseñas ni PIN", () => {
    const { token } = adminListo();
    env.llamar({ action: "upsertPersona", token, persona: { id: 1, nombre: "Ana", habitaciones: 2, personas: 3, activo: true } });
    env.llamar({ action: "setPin", token, personaId: 1, pin: "4821" });
    env.llamar({ action: "upsertUsuario", token, usuario: { id: 2, nombre: "Beto", email: "beto", password: "clave-secreta-9", rol: "inquilino" } });
    const { id } = crearPagoAna(token);
    env.llamar({ action: "anularPago", token, id, motivo: "error de carga" });
    env.llamar({ action: "setLiquidacion", token, clave: "2026-11", datos: { servicios: {} } });
    env.llamar({ action: "upsertPersona", token, persona: { id: 1, nombre: "Ana", habitaciones: 2, personas: 4, activo: true } });
    expect(env.llamar({ action: "anularPago", token, id }).ok).toBe(false); // un error no se registra

    const r = env.llamar({ action: "getRegistro", token });
    expect(r.ok).toBe(true);
    const acciones = r.registro.map(x => x.accion);
    expect(acciones.slice(0, 5)).toEqual(["Guardar persona", "Guardar liquidación", "Anular pago", "Registrar pago", "Guardar usuario"]);
    expect(acciones).toContain("PIN de consulta");
    expect(acciones).toContain("Cambiar contraseña"); // el cambio de admin123 de adminListo()
    expect(acciones.filter(a => a === "Anular pago")).toHaveLength(1);
    expect(r.registro.every(x => x.usuario === "Administrador")).toBe(true);
    const anul = r.registro.find(x => x.accion === "Anular pago");
    expect(anul.detalle).toBe(`Pago ${id} de Ana, Noviembre 2026, Bs 650. Motivo: error de carga`);
    expect(r.registro.find(x => x.accion === "PIN de consulta").detalle).toBe("PIN asignado a Ana");

    const todo = JSON.stringify(env.hojas.Registro._celdas());
    for (const secreto of ["4821", "clave-secreta-9", "segura123", "admin123", "sha256$", token]) expect(todo).not.toContain(secreto);
    expect(env.llamar({ action: "getRegistro", token, limite: 2 }).registro).toHaveLength(2);
  });

  it("getRegistro exige sesión de admin", () => {
    expect(env.llamar({ action: "getRegistro" }).code).toBe("SESION");
    const { token } = adminListo();
    env.llamar({ action: "upsertUsuario", token, usuario: { id: 2, nombre: "Ana", email: "ana", password: "secreta1", rol: "inquilino" } });
    const inq = env.llamar({ action: "login", usuario: "ana", password: "secreta1" });
    expect(env.llamar({ action: "getRegistro", token: inq.token }).code).toBe("PERMISO");
  });

  it("cambiar la contraseña cierra las otras sesiones; la que la cambió sigue válida", () => {
    const { token: t1 } = adminListo(); // t1 cambió admin123 -> segura123
    const t2 = env.llamar({ action: "login", usuario: "admin", password: "segura123" }).token;
    expect(env.llamar({ action: "bootstrap", token: t2 }).sesion).not.toBeNull();
    expect(env.llamar({ action: "changePassword", token: t1, actual: "segura123", nueva: "otra-clave1" }).ok).toBe(true);
    expect(env.llamar({ action: "bootstrap", token: t1 }).sesion.rol).toBe("admin");
    expect(env.llamar({ action: "upsertPersona", token: t1, persona: { id: 1, nombre: "Ana" } }).ok).toBe(true);
    expect(env.llamar({ action: "bootstrap", token: t2 }).sesion).toBeNull();
    expect(env.llamar({ action: "upsertPersona", token: t2, persona: { id: 1, nombre: "Ana" } }).code).toBe("SESION");
  });

  it("recuperar la contraseña cierra todas las sesiones de ese usuario", () => {
    const { token } = adminListo();
    env.llamar({ action: "upsertUsuario", token, usuario: { id: 2, nombre: "Ana", email: "ana@x.com", password: "secreta1", rol: "inquilino" } });
    const inq = env.llamar({ action: "login", usuario: "ana@x.com", password: "secreta1" });
    expect(env.llamar({ action: "bootstrap", token: inq.token }).sesion).not.toBeNull();
    env.llamar({ action: "solicitarRecuperacion", usuario: "ana@x.com" });
    expect(env.llamar({ action: "confirmarRecuperacion", usuario: "ana@x.com", codigo: codigoDelCorreo(), nueva: "nueva-ana1" }).ok).toBe(true);
    expect(env.llamar({ action: "bootstrap", token: inq.token }).sesion).toBeNull();
    expect(env.llamar({ action: "bootstrap", token }).sesion.rol).toBe("admin"); // otros usuarios no se ven afectados
    expect(env.llamar({ action: "getRegistro", token }).registro[0]).toMatchObject({ usuario: "Ana", accion: "Recuperar contraseña" });
  });

  it("una contraseña temporal puesta por el admin o eliminar el usuario cierra sus sesiones", () => {
    const { token } = adminListo();
    env.llamar({ action: "upsertUsuario", token, usuario: { id: 2, nombre: "Ana", email: "ana", password: "secreta1", rol: "inquilino" } });
    const a1 = env.llamar({ action: "login", usuario: "ana", password: "secreta1" }).token;
    env.llamar({ action: "upsertUsuario", token, usuario: { id: 2, nombre: "Ana", email: "ana", password: "temporal1", rol: "inquilino" } });
    expect(env.llamar({ action: "bootstrap", token: a1 }).sesion).toBeNull();
    const a2 = env.llamar({ action: "login", usuario: "ana", password: "temporal1" }).token;
    env.llamar({ action: "upsertUsuario", token, usuario: { id: 2, nombre: "Ana María", email: "ana", rol: "inquilino" } }); // sin contraseña: no cierra
    expect(env.llamar({ action: "bootstrap", token: a2 }).sesion).not.toBeNull();
    env.llamar({ action: "deleteUsuario", token, id: 2 });
    expect(env.llamar({ action: "bootstrap", token: a2 }).sesion).toBeNull();
    expect(env.llamar({ action: "bootstrap", token }).sesion.rol).toBe("admin");
  });

  it("caché del bootstrap anónimo: se sirve desde la caché y se invalida al escribir", () => {
    const { token } = adminListo();
    env.llamar({ action: "upsertPersona", token, persona: { id: 1, nombre: "Ana", activo: true } });
    const p1 = env.llamar({ action: "bootstrap" });
    expect(env.cache.has("pub_bootstrap")).toBe(true);
    // un cambio hecho a mano en la hoja no se ve mientras dure la caché (prueba que se sirve desde ella)
    env.hojas.Personas._celdas()[1][1] = "Cambiado a mano";
    expect(env.llamar({ action: "bootstrap" })).toEqual(p1);
    // la sesión de admin nunca usa la caché
    expect(env.llamar({ action: "bootstrap", token }).data.personas[0].nombre).toBe("Cambiado a mano");
    // cualquier escritura de admin la invalida
    crearPagoAna(token);
    expect(env.cache.has("pub_bootstrap")).toBe(false);
    const p2 = env.llamar({ action: "bootstrap" });
    expect(p2.data.personas[0].nombre).toBe("Cambiado a mano");
    expect(p2.data.pagos).toHaveLength(1);
    // una escritura fallida no la invalida
    expect(env.cache.has("pub_bootstrap")).toBe(true);
    env.llamar({ action: "anularPago", token, id: 999 });
    expect(env.cache.has("pub_bootstrap")).toBe(true);
  });

  it("no guarda en caché un bootstrap anónimo demasiado grande", () => {
    const { token } = adminListo();
    for (let i = 1; i <= 40; i++) env.llamar({ action: "upsertPersona", token, persona: { id: i, nombre: "Persona " + "x".repeat(2500) + i, activo: true } });
    const r = env.llamar({ action: "bootstrap" });
    expect(r.data.personas).toHaveLength(40);
    expect(env.cache.has("pub_bootstrap")).toBe(false);
  });
});
