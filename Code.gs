// ══════════════════════════════════════════════════════════════
//  Alquileres — Google Apps Script Backend
//  Hojas:
//    "Pagos"          — un pago por fila (columna Detalle = montos por servicio en JSON)
//    "Config"         — configuración general (JSON en A1)
//    "Personas"       — inquilinos (columna pin = PIN de consulta hasheado)
//    "Servicios"      — servicios dinámicos
//    "Tarifas"        — una fila por período: Clave | Datos (JSON)
//    "Liquidaciones"  — una fila por período: Clave | Datos (JSON)
//    "Usuarios"       — usuarios con contraseña hasheada (columna debeCambiar)
//    "Registro"       — quién hizo cada cambio: Fecha | Usuario | Accion | Detalle
//
//  Seguridad:
//    - Lecturas públicas devuelven solo los campos necesarios para la vista pública.
//      Con config.consultaConPin, los visitantes anónimos no reciben pagos: cada
//      inquilino consulta su deuda con su PIN (acción "consultarDeuda").
//    - Toda escritura exige un token de sesión de administrador (acción "login").
//      Mientras la sesión deba cambiar su contraseña, se rechaza con CAMBIAR_PASSWORD.
//    - Las contraseñas se guardan como sha256 con sal e iteraciones; las antiguas en
//      texto plano se migran en el primer login correcto y obligan a cambiarlas.
//    - Recuperación de contraseña con un código de 6 dígitos enviado por email
//      (MailApp). Requiere autorizar el permiso de envío de correo al desplegar.
//    - Los textos que empiezan con = + - @ se guardan como texto, no como fórmula.
//    - Los pagos nunca se borran: se anulan (estado "Anulado", quién, cuándo y motivo)
//      y se pueden restaurar. Anónimos e inquilinos no reciben pagos anulados.
//    - Cada escritura queda en la hoja "Registro" (sin contraseñas, PIN ni tokens).
//    - Cambiar o recuperar la contraseña cierra las demás sesiones del usuario
//      (versión de sesión por usuario en PropertiesService).
//    - El bootstrap anónimo se guarda 5 min en CacheService y se invalida en cada escritura.
// ══════════════════════════════════════════════════════════════

const HOJA_PAGOS         = "Pagos";
const HOJA_CONFIG        = "Config";
const HOJA_PERSONAS      = "Personas";
const HOJA_SERVICIOS     = "Servicios";
const HOJA_TARIFAS       = "Tarifas";
const HOJA_LIQUIDACIONES = "Liquidaciones";
const HOJA_USUARIOS      = "Usuarios";
const HOJA_REGISTRO      = "Registro";

const HEADERS_PAGOS     = ["ID","Fecha","CreadoEn","Inquilino","PersonaId","MontoRecibido","Cambio","PeriodoMes","PeriodoAnio","Alquiler","Agua","Luz","Gas","Internet","Otros","Total","Metodo","Estado","Notas","Detalle","AnuladoPor","AnuladoEn","MotivoAnulacion"];
const HEADERS_PERSONAS  = ["id","nombre","inmueble","telefono","email","notas","habitaciones","personas","activo","pin"];
const HEADERS_SERVICIOS = ["id","label","icon","unit","tipo","reparto","requerido","orden"];
const HEADERS_USUARIOS  = ["id","nombre","email","password","rol","personaId","debeCambiar"];
const HEADERS_MAPA      = ["Clave","Datos"];
const HEADERS_REGISTRO  = ["Fecha","Usuario","Accion","Detalle"];

const CAMPOS_PERSONA_PUBLICOS = ["id","nombre","inmueble","habitaciones","personas","activo"];
const CAMPOS_PAGO_PUBLICOS    = ["id","personaId","inquilino","periodoMes","periodoAnio","estado","total"];

const SESION_SEGUNDOS   = 6 * 60 * 60;   // máximo permitido por CacheService
const MAX_INTENTOS      = 5;
const BLOQUEO_SEGUNDOS  = 15 * 60;
const PASSWORD_DEFECTO  = "admin123";
// Cada iteración es una llamada a Utilities.computeDigest, lenta en Apps Script.
// Los hashes guardados llevan su propia cantidad de iteraciones, así que cambiarla no invalida los existentes:
// se rehashean con el valor actual en el próximo login correcto.
const HASH_ITERACIONES  = 200;

const DUPLICADO_MS          = 120 * 1000;   // mismo pago enviado dos veces (doble clic, reintento)
const CODIGO_SEGUNDOS       = 15 * 60;      // validez del código de recuperación
const CODIGO_MAX_INTENTOS   = 5;
const RECUPERACION_MAX_HORA = 3;            // solicitudes de código por usuario y hora
const ESTADO_ANULADO        = "Anulado";
const MOTIVO_MAX            = 200;
const REGISTRO_LIMITE       = 200;          // filas por defecto de getRegistro
const REGISTRO_MAX          = 1000;
const CACHE_PUBLICA         = "pub_bootstrap";
const CACHE_PUBLICA_SEG     = 300;
const CACHE_PUBLICA_MAX     = 90000;        // CacheService admite ~100 KB por valor
const MENSAJE_RECUPERACION  = "Si el usuario existe y tiene un email registrado, le enviamos un código de 6 dígitos. Revise su correo (también la carpeta de spam).";

// ── Entradas ────────────────────────────────────────────────

function doGet() {
  return jsonResponse({ ok: true, servicio: "alquileres", mensaje: "Use POST con { action }" });
}

function doPost(e) {
  try {
    const body = JSON.parse(e.postData.contents || "{}");
    const action = body.action;
    const sesion = leerSesion(body.token);

    switch (action) {
      case "bootstrap":             return sesion ? jsonResponse(bootstrap(sesion)) : bootstrapPublico();
      case "login":                 return jsonResponse(login(body.usuario, body.password));
      case "logout":                if (body.token) CacheService.getScriptCache().remove("ses_" + body.token);
                                    return jsonResponse({ ok: true });
      case "changePassword":        return jsonResponse(cambiarPassword(requerirSesion(sesion), body.token, body.actual, body.nueva));
      case "solicitarRecuperacion": return jsonResponse(solicitarRecuperacion(body.usuario));
      case "confirmarRecuperacion": return jsonResponse(confirmarRecuperacion(body.usuario, body.codigo, body.nueva));
      case "consultarDeuda":        return jsonResponse(consultarDeuda(body.personaId, body.pin));
    }

    const admin = requerirAdmin(sesion);
    if (action === "getRegistro") return jsonResponse(leerRegistro(body.limite));

    const resultado = conLock(() => {
      const antes = describirAntes(action, body);
      const r = ejecutarAccionAdmin(admin, action, body);
      if (r && r.ok) {
        registrar(admin.nombre, NOMBRES_ACCION[action] || action, describirAccion(action, body, r, antes));
        invalidarCachePublica();
      }
      return r;
    });
    return jsonResponse(resultado);
  } catch (err) {
    return jsonResponse({ ok: false, error: err.message || String(err), code: err.code || "ERROR" });
  }
}

function ejecutarAccionAdmin(admin, action, body) {
  switch (action) {
    case "saveConfig":      guardarJsonCelda(HOJA_CONFIG, body.config); return { ok: true };
    case "createPago":      return crearPago(body.pago);
    // Compatibilidad: "eliminar" un pago ahora lo anula (queda en la hoja y se puede restaurar)
    case "deletePago":      return anularPago(admin, body.id, body.motivo);
    case "anularPago":      return anularPago(admin, body.id, body.motivo);
    case "restaurarPago":   return restaurarPago(body.id);
    case "upsertPersona":   guardarPersona(validarConId(body.persona)); return { ok: true };
    case "deletePersona":   borrarFila(HOJA_PERSONAS, body.id); return { ok: true };
    case "setPin":          return asignarPin(body.personaId, body.pin);
    case "upsertServicio":  upsertFila(HOJA_SERVICIOS, HEADERS_SERVICIOS, validarConId(body.servicio)); return { ok: true };
    case "deleteServicio":  borrarFila(HOJA_SERVICIOS, body.id); return { ok: true };
    case "setTarifa":       setEntradaMapa(HOJA_TARIFAS, validarClave(body.clave), body.datos); return { ok: true };
    case "setLiquidacion":  setEntradaMapa(HOJA_LIQUIDACIONES, validarClave(body.clave), body.datos); return { ok: true };
    case "upsertUsuario":   return upsertUsuario(admin, body.usuario);
    case "deleteUsuario":   return borrarUsuario(admin, body.id);
    default:                return { ok: false, error: "Acción desconocida: " + action };
  }
}

// ── Lectura inicial ─────────────────────────────────────────

function bootstrap(sesion) {
  // Una sesión que debe cambiar su contraseña solo ve lo mismo que un visitante anónimo
  const rol = sesion && !sesion.debeCambiarPassword ? sesion.rol : null;
  const personas = leerTabla(HOJA_PERSONAS);
  const pagos = leerPagos();
  const vigentes = pagos.filter(p => p.estado !== ESTADO_ANULADO);
  const config = leerJsonCelda(HOJA_CONFIG);
  const conPin = !!(config && config.consultaConPin === true);

  const data = {
    config: config,
    servicios: leerTabla(HOJA_SERVICIOS).sort((a, b) => (Number(a.orden) || 0) - (Number(b.orden) || 0)),
    tarifas: leerMapa(HOJA_TARIFAS),
    liquidaciones: leerMapa(HOJA_LIQUIDACIONES),
  };

  if (rol === "admin") {
    data.personas = personas.map(personaParaAdmin);
    data.pagos = pagos;
    data.usuarios = leerTabla(HOJA_USUARIOS).map(sinPassword);
  } else {
    data.personas = personas.map(p => soloCampos(p, CAMPOS_PERSONA_PUBLICOS));
    data.pagos = conPin ? [] : vigentes.map(p => soloCampos(p, CAMPOS_PAGO_PUBLICOS));
    if (rol === "inquilino") {
      // El inquilino ve el detalle completo solo de sus propios pagos
      const propios = vigentes.filter(p => String(p.personaId) === String(sesion.personaId));
      const ids = propios.map(p => String(p.id));
      data.pagos = data.pagos.filter(p => ids.indexOf(String(p.id)) < 0).concat(propios);
    }
  }
  return { ok: true, data: data, sesion: sesion ? sesionPublica(sesion) : null };
}

// Bootstrap de visitantes anónimos: es igual para todos, así que se guarda unos minutos en caché.
function bootstrapPublico() {
  const cache = CacheService.getScriptCache();
  const guardado = cache.get(CACHE_PUBLICA);
  if (guardado) return ContentService.createTextOutput(guardado).setMimeType(ContentService.MimeType.JSON);
  const texto = JSON.stringify(bootstrap(null));
  if (texto.length < CACHE_PUBLICA_MAX) cache.put(CACHE_PUBLICA, texto, CACHE_PUBLICA_SEG);
  return ContentService.createTextOutput(texto).setMimeType(ContentService.MimeType.JSON);
}

function invalidarCachePublica() {
  CacheService.getScriptCache().remove(CACHE_PUBLICA);
}

function personaParaAdmin(p) {
  const r = Object.assign({}, p, { tienePin: !!p.pin });
  delete r.pin;
  return r;
}

// ── Autenticación ───────────────────────────────────────────

function buscarUsuario(usuarios, usuario) {
  return usuarios.find(x =>
    String(x.email || "").trim().toLowerCase() === usuario ||
    String(x.nombre || "").trim().toLowerCase() === usuario);
}

function login(usuario, password) {
  usuario = String(usuario || "").trim().toLowerCase();
  password = String(password || "");
  if (!usuario || !password) throw errorCodigo("Ingrese usuario y contraseña", "AUTH");

  const cache = CacheService.getScriptCache();
  const claveIntentos = "fail_" + usuario;
  const intentos = Number(cache.get(claveIntentos)) || 0;
  if (intentos >= MAX_INTENTOS) throw errorCodigo("Demasiados intentos. Espere 15 minutos o use \"¿Olvidó su contraseña?\".", "BLOQUEADO");

  // La verificación (hash costoso) se hace sin el lock global: solo lee la hoja.
  // El lock se toma únicamente para escribir (admin inicial, migración de contraseña).
  let usuarios = leerTabla(HOJA_USUARIOS);
  if (!usuarios.length) usuarios = conLock(() => { asegurarAdminInicial(); return leerTabla(HOJA_USUARIOS); });

  const u = buscarUsuario(usuarios, usuario);
  if (!u || !verificarPassword(password, String(u.password))) {
    cache.put(claveIntentos, String(intentos + 1), BLOQUEO_SEGUNDOS);
    throw errorCodigo("Credenciales incorrectas", "AUTH");
  }
  cache.remove(claveIntentos);

  const guardada = String(u.password);
  const eraTextoPlano = !esHash(guardada);
  const debeCambiar = password === PASSWORD_DEFECTO || esVerdadero(u.debeCambiar) || eraTextoPlano;

  // Migrar contraseña en texto plano (o hash con otra cantidad de iteraciones) al formato actual.
  // Una contraseña en texto plano (p. ej. una temporal escrita a mano en la hoja) queda marcada para cambiarse.
  // Si el servidor está ocupado se reintenta en el próximo login.
  if (necesitaRehash(guardada)) {
    const hash = hashPassword(password);
    const lock = LockService.getScriptLock();
    if (lock.tryLock(5000)) {
      try {
        const sheet = asegurarHoja(HOJA_USUARIOS);
        setCampoUsuario(sheet, u.id, "password", hash);
        if (eraTextoPlano) setCampoUsuario(sheet, u.id, "debeCambiar", true);
      } finally { lock.releaseLock(); }
    }
  }

  const sesion = {
    id: u.id, nombre: u.nombre, email: u.email, rol: u.rol === "admin" ? "admin" : "inquilino",
    personaId: u.personaId || null, debeCambiarPassword: debeCambiar, ver: versionSesion(u.id),
  };
  const token = Utilities.getUuid().replace(/-/g, "") + Utilities.getUuid().replace(/-/g, "");
  cache.put("ses_" + token, JSON.stringify(sesion), SESION_SEGUNDOS);
  return { ok: true, token: token, sesion: sesionPublica(sesion), debeCambiarPassword: debeCambiar };
}

function validarNuevaPassword(nueva) {
  if (nueva.length < 6) throw errorCodigo("La nueva contraseña debe tener al menos 6 caracteres", "VALIDACION");
  if (nueva === PASSWORD_DEFECTO) throw errorCodigo("Elija una contraseña distinta a la contraseña por defecto", "VALIDACION");
}

function cambiarPassword(sesion, token, actual, nueva) {
  nueva = String(nueva || "");
  validarNuevaPassword(nueva);
  const usuarios = leerTabla(HOJA_USUARIOS);
  const idx = usuarios.findIndex(u => String(u.id) === String(sesion.id));
  if (idx < 0) throw errorCodigo("Usuario no encontrado", "AUTH");
  if (!verificarPassword(String(actual || ""), String(usuarios[idx].password))) throw errorCodigo("La contraseña actual no es correcta", "AUTH");
  // Hash calculado fuera del lock; el lock solo cubre la escritura
  const hash = hashPassword(nueva);
  conLock(() => {
    const sheet = asegurarHoja(HOJA_USUARIOS);
    setCampoUsuario(sheet, sesion.id, "password", hash);
    setCampoUsuario(sheet, sesion.id, "debeCambiar", false);
  });
  // Las demás sesiones del usuario se cierran; la actual (mismo token) sigue habilitada
  const ver = subirVersionSesion(sesion.id);
  const nuevaSesion = Object.assign({}, sesion, { debeCambiarPassword: false, ver: ver });
  if (token) CacheService.getScriptCache().put("ses_" + token, JSON.stringify(nuevaSesion), SESION_SEGUNDOS);
  registrar(sesion.nombre, "Cambiar contraseña", "Cambió su propia contraseña; se cerraron sus otras sesiones");
  return { ok: true, sesion: sesionPublica(nuevaSesion) };
}

function setCampoUsuario(sheet, id, campo, valor) {
  const headers = asegurarHeaders(sheet, HEADERS_USUARIOS);
  const row = indiceFilaPorId(sheet, headers, id);
  if (row > 0) sheet.getRange(row, headers.indexOf(campo) + 1).setValue(valor);
}

function leerSesion(token) {
  if (!token) return null;
  const raw = CacheService.getScriptCache().get("ses_" + token);
  if (!raw) return null;
  const sesion = JSON.parse(raw);
  // Una sesión abierta antes de cambiar o recuperar la contraseña ya no vale
  if ((Number(sesion.ver) || 0) !== versionSesion(sesion.id)) return null;
  return sesion;
}

// Versión de sesión por usuario: al subirla, todas las sesiones anteriores quedan inválidas
function versionSesion(id) {
  return Number(PropertiesService.getScriptProperties().getProperty("sesver_" + id)) || 0;
}

function subirVersionSesion(id) {
  const v = versionSesion(id) + 1;
  PropertiesService.getScriptProperties().setProperty("sesver_" + id, String(v));
  return v;
}

function requerirSesion(sesion) {
  if (!sesion) throw errorCodigo("Sesión expirada. Inicie sesión nuevamente.", "SESION");
  return sesion;
}

function requerirAdmin(sesion) {
  requerirSesion(sesion);
  if (sesion.rol !== "admin") throw errorCodigo("Permiso denegado", "PERMISO");
  if (sesion.debeCambiarPassword) throw errorCodigo("Debe cambiar su contraseña antes de continuar", "CAMBIAR_PASSWORD");
  return sesion;
}

function sesionPublica(s) {
  return { id: s.id, nombre: s.nombre, email: s.email, rol: s.rol, personaId: s.personaId, debeCambiarPassword: !!s.debeCambiarPassword };
}

function asegurarAdminInicial() {
  if (leerTabla(HOJA_USUARIOS).length > 0) return;
  upsertFila(HOJA_USUARIOS, HEADERS_USUARIOS, {
    id: 1, nombre: "Administrador", email: "admin", password: hashPassword(PASSWORD_DEFECTO), rol: "admin", personaId: "", debeCambiar: true,
  });
}

// ── Recuperación de contraseña ──────────────────────────────

function esEmail(s) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(s || "").trim()); }

// 6 dígitos a partir de un UUID aleatorio (Apps Script no expone otro generador seguro)
function generarCodigo() {
  const n = parseInt(Utilities.getUuid().replace(/-/g, "").slice(0, 12), 16) % 1000000;
  return String(n).padStart(6, "0");
}

function solicitarRecuperacion(usuario) {
  usuario = String(usuario || "").trim().toLowerCase();
  const respuesta = { ok: true, mensaje: MENSAJE_RECUPERACION };
  if (!usuario) return respuesta;

  // Límite de solicitudes por usuario y hora. La respuesta es siempre la misma para no revelar si el usuario existe.
  const cache = CacheService.getScriptCache();
  const claveSolicitudes = "recreq_" + usuario;
  const solicitudes = Number(cache.get(claveSolicitudes)) || 0;
  if (solicitudes >= RECUPERACION_MAX_HORA) return respuesta;
  cache.put(claveSolicitudes, String(solicitudes + 1), 60 * 60);

  const u = buscarUsuario(leerTabla(HOJA_USUARIOS), usuario);
  if (!u || !esEmail(u.email)) return respuesta;

  const codigo = generarCodigo();
  const datos = { hash: hashPassword(codigo), intentos: 0, vence: Date.now() + CODIGO_SEGUNDOS * 1000 };
  cache.put("rec_" + u.id, JSON.stringify(datos), CODIGO_SEGUNDOS);
  try {
    MailApp.sendEmail({
      to: String(u.email).trim(),
      subject: "Código para recuperar su contraseña",
      body: "Hola " + u.nombre + ",\n\nSu código para crear una nueva contraseña es: " + codigo +
        "\n\nVence en 15 minutos. Si usted no lo pidió, ignore este mensaje: su contraseña actual sigue funcionando.",
    });
  } catch (err) {
    // No se revela el error al visitante; queda en el registro de ejecuciones de Apps Script
    console.error("No se pudo enviar el código de recuperación: " + (err && err.message));
  }
  return respuesta;
}

function confirmarRecuperacion(usuario, codigo, nueva) {
  usuario = String(usuario || "").trim().toLowerCase();
  codigo = String(codigo || "").trim();
  nueva = String(nueva || "");
  validarNuevaPassword(nueva);
  const invalido = () => errorCodigo("Código inválido o expirado", "CODIGO");

  const u = usuario ? buscarUsuario(leerTabla(HOJA_USUARIOS), usuario) : null;
  if (!u) throw invalido();
  const cache = CacheService.getScriptCache();
  const clave = "rec_" + u.id;
  const raw = cache.get(clave);
  const datos = raw ? JSON.parse(raw) : null;
  if (!datos || Date.now() > datos.vence || datos.intentos >= CODIGO_MAX_INTENTOS) {
    cache.remove(clave);
    throw invalido();
  }
  if (!/^\d{6}$/.test(codigo) || !verificarPassword(codigo, datos.hash)) {
    datos.intentos += 1;
    if (datos.intentos >= CODIGO_MAX_INTENTOS) cache.remove(clave);
    else cache.put(clave, JSON.stringify(datos), Math.max(1, Math.ceil((datos.vence - Date.now()) / 1000)));
    throw invalido();
  }

  const hash = hashPassword(nueva);
  conLock(() => {
    const sheet = asegurarHoja(HOJA_USUARIOS);
    setCampoUsuario(sheet, u.id, "password", hash);
    setCampoUsuario(sheet, u.id, "debeCambiar", false);
  });
  cache.remove(clave);
  // El dueño real recupera el acceso aunque alguien haya bloqueado su usuario con intentos fallidos
  cache.remove("fail_" + String(u.email || "").trim().toLowerCase());
  cache.remove("fail_" + String(u.nombre || "").trim().toLowerCase());
  cache.remove("fail_" + usuario);
  subirVersionSesion(u.id);
  registrar(u.nombre, "Recuperar contraseña", "Contraseña restablecida con código por email; se cerraron sus sesiones");
  return { ok: true };
}

// ── Contraseñas ─────────────────────────────────────────────

function esHash(s) { return s.indexOf("sha256$") === 0; }
function necesitaRehash(s) { return !esHash(s) || Number(s.split("$")[1]) !== HASH_ITERACIONES; }
function esVerdadero(v) { return v === true || String(v).trim().toUpperCase() === "TRUE"; }

function hashPassword(password, salt, iteraciones) {
  salt = salt || Utilities.getUuid().replace(/-/g, "");
  iteraciones = iteraciones || HASH_ITERACIONES;
  let h = salt + ":" + password;
  for (let i = 0; i < iteraciones; i++) {
    h = bytesAHex(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, h + password, Utilities.Charset.UTF_8));
  }
  return ["sha256", iteraciones, salt, h].join("$");
}

// Comparación en tiempo constante: no corta en el primer carácter distinto
function igualesSeguro(a, b) {
  a = String(a); b = String(b);
  let diff = a.length ^ b.length;
  const n = Math.max(a.length, b.length);
  for (let i = 0; i < n; i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}

function verificarPassword(password, guardada) {
  if (!guardada) return false;
  if (!esHash(guardada)) return igualesSeguro(password, guardada); // formato antiguo
  const partes = guardada.split("$");
  return igualesSeguro(hashPassword(password, partes[2], Number(partes[1])), guardada);
}

function bytesAHex(bytes) {
  return bytes.map(b => ((b < 0 ? b + 256 : b).toString(16)).padStart(2, "0")).join("");
}

// ── Pagos ───────────────────────────────────────────────────

function leerPagos() {
  return leerTabla(HOJA_PAGOS).map(p => {
    let montos = {};
    if (p.detalle) {
      try { montos = JSON.parse(p.detalle); } catch (e) { montos = {}; }
    } else {
      ["alquiler","agua","luz","gas","internet","otros"].forEach(k => { if (Number(p[k])) montos[k] = Number(p[k]); });
    }
    delete p.detalle;
    return Object.assign({}, montos, p, { montos: montos });
  });
}

function crearPago(pago) {
  if (!pago || !pago.personaId || !pago.periodoMes || !pago.periodoAnio) throw errorCodigo("Pago incompleto", "VALIDACION");
  if (!(Number(pago.total) > 0)) throw errorCodigo("El total debe ser mayor a cero", "VALIDACION");

  // Se permiten pagos parciales y complementarios del mismo período; solo se rechaza
  // el mismo pago enviado dos veces en poco tiempo (doble clic, reintento de red).
  const ahora = Date.now();
  const existentes = leerPagos();
  const duplicado = existentes.some(p =>
    p.estado !== ESTADO_ANULADO &&
    String(p.personaId) === String(pago.personaId) &&
    String(p.periodoMes) === String(pago.periodoMes) &&
    String(p.periodoAnio) === String(pago.periodoAnio) &&
    Number(p.total) === Number(pago.total) &&
    ahora - new Date(p.creadoEn).getTime() < DUPLICADO_MS);
  if (duplicado) throw errorCodigo("Ese pago ya se registró hace un momento", "DUPLICADO");

  // El id lo genera el servidor: un id enviado por el cliente podría sobrescribir otro pago
  const ids = existentes.map(p => String(p.id));
  let id = ahora;
  while (ids.indexOf(String(id)) >= 0) id++;

  const montos = pago.montos || {};
  const fila = Object.assign({}, montos, pago, {
    id: id,
    creadoEn: new Date(ahora).toISOString(),
    estado: pago.estado || "Pagado",
    detalle: JSON.stringify(montos),
  });
  delete fila.montos;
  upsertFila(HOJA_PAGOS, HEADERS_PAGOS, fila);
  return { ok: true, id: fila.id, creadoEn: fila.creadoEn };
}

// Los pagos no se borran: se anulan y quedan en la hoja con quién, cuándo y por qué.
function filaDePago(id) {
  if (id === undefined || id === null || id === "") throw errorCodigo("Registro sin id", "VALIDACION");
  const sheet = asegurarHoja(HOJA_PAGOS);
  const headers = asegurarHeaders(sheet, HEADERS_PAGOS);
  const row = indiceFilaPorId(sheet, headers, id);
  if (row < 0) throw errorCodigo("Pago no encontrado", "VALIDACION");
  const col = campo => headers.findIndex(h => claveDeHeader(h) === campo) + 1;
  const estado = String(sheet.getRange(row, col("estado")).getValue());
  const set = (campo, valor) => sheet.getRange(row, col(campo)).setValue(valorParaCelda(valor));
  return { estado: estado, set: set };
}

function anularPago(admin, id, motivo) {
  const fila = filaDePago(id);
  if (fila.estado === ESTADO_ANULADO) throw errorCodigo("El pago ya está anulado", "VALIDACION");
  const pago = {
    id: id, estado: ESTADO_ANULADO, anuladoPor: String(admin.nombre || ""),
    anuladoEn: new Date().toISOString(), motivoAnulacion: String(motivo || "").trim().slice(0, MOTIVO_MAX),
  };
  fila.set("estado", pago.estado);
  fila.set("anuladoPor", pago.anuladoPor);
  fila.set("anuladoEn", pago.anuladoEn);
  fila.set("motivoAnulacion", pago.motivoAnulacion);
  return { ok: true, pago: pago };
}

function restaurarPago(id) {
  const fila = filaDePago(id);
  if (fila.estado !== ESTADO_ANULADO) throw errorCodigo("El pago no está anulado", "VALIDACION");
  const pago = { id: id, estado: "Pagado", anuladoPor: "", anuladoEn: "", motivoAnulacion: "" };
  fila.set("estado", pago.estado);
  fila.set("anuladoPor", "");
  fila.set("anuladoEn", "");
  fila.set("motivoAnulacion", "");
  return { ok: true, pago: pago };
}

// ── Personas y PIN de consulta ──────────────────────────────

// El PIN no viaja con la persona: se conserva el guardado al editar los demás datos
function guardarPersona(p) {
  const existente = leerTabla(HOJA_PERSONAS).find(x => String(x.id) === String(p.id));
  const fila = Object.assign({}, p, { pin: existente ? existente.pin : "" });
  delete fila.tienePin;
  upsertFila(HOJA_PERSONAS, HEADERS_PERSONAS, fila);
}

function asignarPin(personaId, pin) {
  pin = pin === null || pin === undefined ? "" : String(pin).trim();
  if (pin && !/^\d{4,8}$/.test(pin)) throw errorCodigo("El PIN debe tener entre 4 y 8 dígitos", "VALIDACION");
  const sheet = asegurarHoja(HOJA_PERSONAS);
  const headers = asegurarHeaders(sheet, HEADERS_PERSONAS);
  const row = indiceFilaPorId(sheet, headers, personaId);
  if (row < 0) throw errorCodigo("Persona no encontrada", "VALIDACION");
  sheet.getRange(row, headers.indexOf("pin") + 1).setValue(pin ? hashPassword(pin) : "");
  return { ok: true, tienePin: !!pin };
}

function consultarDeuda(personaId, pin) {
  personaId = String(personaId || "");
  const config = leerJsonCelda(HOJA_CONFIG) || {};
  const persona = leerTabla(HOJA_PERSONAS).find(p => String(p.id) === personaId);

  if (config.consultaConPin === true) {
    const cache = CacheService.getScriptCache();
    const claveIntentos = "failpin_" + personaId;
    const intentos = Number(cache.get(claveIntentos)) || 0;
    if (intentos >= MAX_INTENTOS) throw errorCodigo("Demasiados intentos. Espere 15 minutos.", "BLOQUEADO");
    if (!persona || !persona.pin || !verificarPassword(String(pin || "").trim(), String(persona.pin))) {
      cache.put(claveIntentos, String(intentos + 1), BLOQUEO_SEGUNDOS);
      throw errorCodigo("PIN incorrecto o no asignado. Si no tiene PIN, pídalo al administrador.", "PIN");
    }
    cache.remove(claveIntentos);
  } else if (!persona) {
    throw errorCodigo("Persona no encontrada", "VALIDACION");
  }

  const nombre = String(persona.nombre || "").trim().toLowerCase();
  const pagos = leerPagos()
    .filter(p => p.estado !== ESTADO_ANULADO)
    .filter(p => String(p.personaId) === personaId ||
      (!p.personaId && nombre && String(p.inquilino || "").trim().toLowerCase() === nombre))
    .map(p => soloCampos(p, CAMPOS_PAGO_PUBLICOS));
  return { ok: true, pagos: pagos };
}

// ── Usuarios ────────────────────────────────────────────────

function upsertUsuario(admin, u) {
  validarConId(u);
  if (!String(u.nombre || "").trim() || !String(u.email || "").trim()) throw errorCodigo("Nombre y usuario son obligatorios", "VALIDACION");
  const usuarios = leerTabla(HOJA_USUARIOS);
  const email = String(u.email).trim().toLowerCase();
  if (usuarios.some(x => String(x.id) !== String(u.id) && String(x.email || "").trim().toLowerCase() === email)) {
    throw errorCodigo("Ya existe un usuario con ese email/usuario", "VALIDACION");
  }
  const existente = usuarios.find(x => String(x.id) === String(u.id));
  const esPropio = String(u.id) === String(admin.id);
  let password;
  let debeCambiar;
  if (u.password) {
    validarNuevaPassword(String(u.password));
    password = hashPassword(String(u.password));
    // Una contraseña puesta por el admin a otro usuario es temporal: se pide cambiarla al entrar
    debeCambiar = !esPropio;
  } else if (existente) {
    password = existente.password;
    debeCambiar = esVerdadero(existente.debeCambiar);
  } else {
    throw errorCodigo("La contraseña es obligatoria", "VALIDACION");
  }
  if (existente && existente.rol === "admin" && u.rol !== "admin" && contarAdmins(usuarios) <= 1) {
    throw errorCodigo("Debe quedar al menos un administrador", "VALIDACION");
  }
  upsertFila(HOJA_USUARIOS, HEADERS_USUARIOS, {
    id: u.id, nombre: String(u.nombre).trim(), email: String(u.email).trim(), password: password,
    rol: u.rol === "admin" ? "admin" : "inquilino", personaId: u.personaId || "", debeCambiar: debeCambiar,
  });
  // Contraseña temporal puesta a otro usuario: sus sesiones abiertas se cierran
  if (u.password && !esPropio && existente) subirVersionSesion(u.id);
  return { ok: true };
}

function borrarUsuario(admin, id) {
  const usuarios = leerTabla(HOJA_USUARIOS);
  const u = usuarios.find(x => String(x.id) === String(id));
  if (!u) return { ok: true };
  if (String(u.id) === String(admin.id)) throw errorCodigo("No puede eliminar su propio usuario", "VALIDACION");
  if (u.rol === "admin" && contarAdmins(usuarios) <= 1) throw errorCodigo("Debe quedar al menos un administrador", "VALIDACION");
  borrarFila(HOJA_USUARIOS, id);
  subirVersionSesion(u.id);
  return { ok: true };
}

function contarAdmins(usuarios) { return usuarios.filter(u => u.rol === "admin").length; }
function sinPassword(u) { const r = Object.assign({}, u); delete r.password; return r; }

// ── Registro de cambios ─────────────────────────────────────

const NOMBRES_ACCION = {
  saveConfig: "Guardar configuración", createPago: "Registrar pago", deletePago: "Anular pago",
  anularPago: "Anular pago", restaurarPago: "Restaurar pago", upsertPersona: "Guardar persona",
  deletePersona: "Eliminar persona", setPin: "PIN de consulta", upsertServicio: "Guardar servicio",
  deleteServicio: "Eliminar servicio", setTarifa: "Guardar tarifas", setLiquidacion: "Guardar liquidación",
  upsertUsuario: "Guardar usuario", deleteUsuario: "Eliminar usuario",
};

function textoPago(p) {
  if (!p) return "";
  return (p.inquilino || "inquilino " + p.personaId) + ", " + p.periodoMes + " " + p.periodoAnio + ", Bs " + p.total;
}

// Lo que hay que leer ANTES de ejecutar (p. ej. el nombre de lo que se elimina)
function describirAntes(action, body) {
  const buscar = (hoja, id) => leerTabla(hoja).find(x => String(x.id) === String(id)) || null;
  switch (action) {
    case "deletePago": case "anularPago": case "restaurarPago":
      return leerPagos().find(p => String(p.id) === String(body.id)) || null;
    case "deletePersona": return buscar(HOJA_PERSONAS, body.id);
    case "setPin":        return buscar(HOJA_PERSONAS, body.personaId);
    case "deleteServicio": return buscar(HOJA_SERVICIOS, body.id);
    case "deleteUsuario": return buscar(HOJA_USUARIOS, body.id);
    default:              return null;
  }
}

// Texto legible para la hoja Registro. Nunca incluye contraseñas, PIN, hashes ni tokens.
function describirAccion(action, body, r, antes) {
  const nombre = x => (x && (x.nombre || x.label)) || "id " + ((x && x.id) || body.id);
  switch (action) {
    case "saveConfig": return "Configuración actualizada" + (body.config && body.config.consultaConPin === true ? " (consulta con PIN activa)" : "");
    case "createPago": {
      const p = body.pago || {};
      return "Pago " + r.id + " de " + textoPago(p) + (p.metodo ? ", " + p.metodo : "");
    }
    case "deletePago": case "anularPago":
      return "Pago " + body.id + (antes ? " de " + textoPago(antes) : "") + (r.pago.motivoAnulacion ? ". Motivo: " + r.pago.motivoAnulacion : "");
    case "restaurarPago": return "Pago " + body.id + (antes ? " de " + textoPago(antes) : "");
    case "upsertPersona": {
      const p = body.persona || {};
      return (p.nombre || "id " + p.id) + " (" + (p.habitaciones || 1) + " hab, " + (p.personas || 1) + " pers" + (p.activo === false ? ", inactiva" : "") + ")";
    }
    case "deletePersona": return nombre(antes || { id: body.id });
    case "setPin": return "PIN " + (r.tienePin ? "asignado a " : "quitado a ") + nombre(antes || { id: body.personaId });
    case "upsertServicio": return (body.servicio && (body.servicio.label || body.servicio.id)) || "";
    case "deleteServicio": return nombre(antes || { id: body.id });
    case "setTarifa": return "Período " + body.clave + (body.datos === null || body.datos === undefined ? " (eliminadas)" : "");
    case "setLiquidacion": return "Período " + body.clave + (body.datos === null || body.datos === undefined ? " (eliminada)" : "");
    case "upsertUsuario": {
      const u = body.usuario || {};
      return (u.nombre || "") + " (" + (u.email || "") + ", " + (u.rol === "admin" ? "admin" : "inquilino") + ")" + (u.password ? ", con contraseña nueva" : "");
    }
    case "deleteUsuario": return nombre(antes || { id: body.id });
    default: return "";
  }
}

function registrar(usuario, accion, detalle) {
  try {
    const sheet = asegurarHoja(HOJA_REGISTRO);
    asegurarHeaders(sheet, HEADERS_REGISTRO);
    sheet.appendRow([new Date().toISOString(), String(usuario || ""), String(accion || ""), String(detalle || "")].map(valorParaCelda));
  } catch (err) {
    // El registro nunca debe impedir la operación principal
    console.error("No se pudo escribir el registro: " + (err && err.message));
  }
}

// Últimas filas del registro, de la más nueva a la más vieja (lee solo las filas necesarias)
function leerRegistro(limite) {
  limite = Math.min(Math.max(parseInt(limite, 10) || REGISTRO_LIMITE, 1), REGISTRO_MAX);
  const sheet = asegurarHoja(HOJA_REGISTRO);
  const headers = asegurarHeaders(sheet, HEADERS_REGISTRO);
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return { ok: true, registro: [] };
  const n = Math.min(limite, lastRow - 1);
  const filas = sheet.getRange(lastRow - n + 1, 1, n, headers.length).getValues();
  const col = h => headers.indexOf(h);
  const texto = v => (v instanceof Date ? v.toISOString() : String(v === undefined || v === null ? "" : v));
  const registro = filas
    .filter(f => f.some(c => c !== ""))
    .map(f => ({ fecha: texto(f[col("Fecha")]), usuario: texto(f[col("Usuario")]), accion: texto(f[col("Accion")]), detalle: texto(f[col("Detalle")]) }))
    .reverse();
  return { ok: true, registro: registro };
}

// ══════════════════════════════════════════════════════════════
//  HELPERS
// ══════════════════════════════════════════════════════════════

function jsonResponse(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function errorCodigo(mensaje, code) {
  const e = new Error(mensaje);
  e.code = code;
  return e;
}

function conLock(fn) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) throw errorCodigo("Servidor ocupado, intente de nuevo", "OCUPADO");
  try { return fn(); } finally { lock.releaseLock(); }
}

function validarConId(obj) {
  if (!obj || obj.id === undefined || obj.id === null || obj.id === "") throw errorCodigo("Registro sin id", "VALIDACION");
  return obj;
}

function validarClave(clave) {
  if (!/^\d{4}-\d{2}$/.test(String(clave))) throw errorCodigo("Clave de período inválida", "VALIDACION");
  return String(clave);
}

function soloCampos(obj, campos) {
  const r = {};
  campos.forEach(c => { if (obj[c] !== undefined) r[c] = obj[c]; });
  return r;
}

function asegurarHoja(nombre) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  return ss.getSheetByName(nombre) || ss.insertSheet(nombre);
}

// "ID" -> "id", "PeriodoMes" -> "periodoMes", "personaId" -> "personaId"
function claveDeHeader(h) {
  h = String(h);
  if (h === h.toUpperCase()) return h.toLowerCase();
  return h.charAt(0).toLowerCase() + h.slice(1);
}

function valorDeCelda(header, v) {
  if (v instanceof Date) {
    const tz = Session.getScriptTimeZone();
    return header === "Fecha" ? Utilities.formatDate(v, tz, "yyyy-MM-dd") : v.toISOString();
  }
  return v;
}

// Un texto que empieza con = + - @ Sheets lo interpretaría como fórmula (o "+591…" como número):
// el apóstrofo inicial lo guarda como texto tal cual.
function valorParaCelda(v) {
  if (v === undefined || v === null) return "";
  if (typeof v === "object") return JSON.stringify(v);
  if (typeof v === "string" && /^[=+\-@]/.test(v)) return "'" + v;
  return v;
}

// ── Tablas (una fila por registro) ──────────────────────────

function leerTabla(nombre) {
  const sheet = asegurarHoja(nombre);
  const data = sheet.getDataRange().getValues();
  if (data.length < 2) return [];
  const headers = data.shift();
  return data
    .filter(row => row.some(c => c !== ""))
    .map(row => {
      const obj = {};
      headers.forEach((h, i) => { if (h !== "") obj[claveDeHeader(h)] = valorDeCelda(h, row[i]); });
      return obj;
    });
}

// Garantiza que existan todas las columnas esperadas sin reordenar ni borrar datos existentes.
function asegurarHeaders(sheet, esperados) {
  const lastCol = sheet.getLastColumn();
  let headers = lastCol > 0 ? sheet.getRange(1, 1, 1, lastCol).getValues()[0] : [];
  if (headers.every(h => h === "")) headers = [];
  const faltantes = esperados.filter(h => headers.indexOf(h) < 0);
  if (faltantes.length) {
    sheet.getRange(1, headers.length + 1, 1, faltantes.length).setValues([faltantes]);
    headers = headers.concat(faltantes);
  }
  return headers;
}

function indiceFilaPorId(sheet, headers, id) {
  const col = headers.findIndex(h => claveDeHeader(h) === "id");
  const lastRow = sheet.getLastRow();
  if (col < 0 || lastRow < 2) return -1;
  const ids = sheet.getRange(2, col + 1, lastRow - 1, 1).getValues();
  for (let i = 0; i < ids.length; i++) if (String(ids[i][0]) === String(id)) return i + 2;
  return -1;
}

function upsertFila(nombre, esperados, obj) {
  const sheet = asegurarHoja(nombre);
  const headers = asegurarHeaders(sheet, esperados);
  const fila = headers.map(h => valorParaCelda(obj[claveDeHeader(h)]));
  const row = indiceFilaPorId(sheet, headers, obj.id);
  if (row > 0) sheet.getRange(row, 1, 1, headers.length).setValues([fila]);
  else sheet.appendRow(fila);
}

function borrarFila(nombre, id) {
  if (id === undefined || id === null || id === "") throw errorCodigo("Registro sin id", "VALIDACION");
  const sheet = asegurarHoja(nombre);
  const lastCol = sheet.getLastColumn();
  if (lastCol === 0) return;
  const headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
  const row = indiceFilaPorId(sheet, headers, id);
  if (row > 0) sheet.deleteRow(row);
}

// ── JSON en una celda (Config) ──────────────────────────────

function guardarJsonCelda(nombre, data) {
  if (!data || typeof data !== "object") throw errorCodigo("Datos inválidos", "VALIDACION");
  const sheet = asegurarHoja(nombre);
  sheet.clearContents();
  sheet.getRange(1, 1).setValue(JSON.stringify(data));
}

function leerJsonCelda(nombre) {
  const val = asegurarHoja(nombre).getRange(1, 1).getValue();
  if (!val) return null;
  try { return JSON.parse(val); } catch (e) { return null; }
}

// ── Mapas por período (Tarifas, Liquidaciones) ──────────────
// Formato nuevo: fila 1 = "Clave | Datos", luego una fila por período.
// Formato antiguo: todo el objeto como JSON en A1 (se migra en la primera escritura).

function esMapaAntiguo(sheet) {
  if (sheet.getLastRow() === 0) return false;
  const a1 = String(sheet.getRange(1, 1).getValue());
  return a1 !== HEADERS_MAPA[0] && a1.charAt(0) === "{";
}

function leerMapa(nombre) {
  const sheet = asegurarHoja(nombre);
  if (esMapaAntiguo(sheet)) return leerJsonCelda(nombre) || {};
  const r = {};
  leerTabla(nombre).forEach(fila => {
    try { r[String(fila.clave)] = JSON.parse(fila.datos); } catch (e) { /* fila corrupta: se ignora */ }
  });
  return r;
}

function setEntradaMapa(nombre, clave, datos) {
  const sheet = asegurarHoja(nombre);
  if (esMapaAntiguo(sheet)) {
    const antiguo = leerJsonCelda(nombre) || {};
    sheet.clearContents();
    const filas = [HEADERS_MAPA].concat(Object.keys(antiguo).map(k => ["'" + k, JSON.stringify(antiguo[k])]));
    sheet.getRange(1, 1, filas.length, 2).setValues(filas);
  }
  if (sheet.getLastRow() === 0) sheet.getRange(1, 1, 1, 2).setValues([HEADERS_MAPA]);

  const lastRow = sheet.getLastRow();
  const claves = lastRow > 1 ? sheet.getRange(2, 1, lastRow - 1, 1).getValues() : [];
  let row = -1;
  for (let i = 0; i < claves.length; i++) if (String(claves[i][0]) === clave) { row = i + 2; break; }

  if (datos === null || datos === undefined) {
    if (row > 0) sheet.deleteRow(row);
    return;
  }
  // Fuerza texto para que Sheets no convierta "2026-03" en fecha
  const valores = [["'" + clave, JSON.stringify(datos)]];
  if (row > 0) sheet.getRange(row, 1, 1, 2).setValues(valores);
  else sheet.getRange(lastRow + 1, 1, 1, 2).setValues(valores);
}
