import { useState } from "react";
import { useMobile } from "../../hooks/useMobile.js";
import { BotonWhatsApp, Field, PageHeader, Vacio } from "../../ui.jsx";
import { compartirWhatsApp } from "../../lib/whatsapp.js";
import { IcoCandado, IcoCasa, IcoCerrar, IcoCorreo, IcoEditar, IcoGuardar, IcoMas, IcoOk, IcoPausa, IcoPersonas, IcoTelefono } from "../../iconos.jsx";

// El PIN se gestiona aparte (setPin); su hash nunca se reenvía al guardar los datos de la persona
const sinPin = ({ pin: _pin, ...resto }) => resto;

const personaVacia = () => ({ nombre: "", inmueble: "", telefono: "", email: "", notas: "", habitaciones: "1", personas: "1", activo: true });

const pinAleatorio = () => {
  const n = new Uint32Array(1);
  crypto.getRandomValues(n);
  return String(n[0] % 10000).padStart(4, "0");
};

// PIN con el que la persona consulta su deuda en la vista pública (si la configuración lo exige).
// El servidor solo guarda un hash: el PIN se muestra una única vez, al asignarlo.
function PinPersona({ persona, acciones, cfg, notificar }) {
  const [abierto, setAbierto] = useState(false);
  const [pin, setPin] = useState("");
  const [asignado, setAsignado] = useState("");
  const [enviando, setEnviando] = useState(false);
  const valido = /^\d{4,8}$/.test(pin);

  const guardar = async e => {
    e.preventDefault();
    if (!valido || enviando) return;
    setEnviando(true);
    const r = await acciones.asignarPin(persona.id, pin);
    setEnviando(false);
    if (!r) return;
    setAsignado(pin);
    setPin("");
    setAbierto(false);
  };

  const quitar = async () => {
    if (!confirm(`¿Quitar el PIN de ${persona.nombre}? No podrá consultar su deuda hasta que se le asigne uno nuevo.`)) return;
    if (await acciones.asignarPin(persona.id, "")) setAsignado("");
  };

  const texto = codigo => `Hola ${persona.nombre}, su PIN para consultar su deuda en ${cfg?.appTitulo || "la app de alquileres"} es: *${codigo}*`;

  return (
    <div className="stack-sm u-mt-8">
      <div className="row">
        <span className={`badge ${persona.tienePin ? "badge-ok" : ""}`}>{persona.tienePin ? <><IcoCandado size={14} />PIN asignado</> : "Sin PIN"}</span>
        {!abierto && (
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => { setAbierto(true); setPin(pinAleatorio()); }}>
            {persona.tienePin ? "Cambiar PIN" : "Asignar PIN"}
          </button>
        )}
        {persona.tienePin && !abierto && <button type="button" className="btn btn-ghost btn-sm text-danger" onClick={quitar}>Quitar PIN</button>}
      </div>
      {abierto && (
        <form className="row u-fx-nowrap" onSubmit={guardar}>
          <input className="input input-num input-mono u-mw-140" inputMode="numeric" maxLength={8} value={pin}
            onChange={e => setPin(e.target.value.replace(/\D/g, ""))} aria-label={`PIN de ${persona.nombre} (4 a 8 dígitos)`} />
          <button type="submit" className="btn btn-primary btn-sm" disabled={!valido || enviando}>{enviando ? "Guardando…" : "Guardar PIN"}</button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAbierto(false)}>Cancelar</button>
        </form>
      )}
      {asignado && (
        <div role="status" className="alert alert-ok row-between">
          <span>PIN de {persona.nombre}: <b className="input-mono">{asignado}</b> — compártalo ahora, no se volverá a mostrar.</span>
          <BotonWhatsApp className="btn-sm" notificar={notificar}
            onCompartir={() => compartirWhatsApp({ texto: texto(asignado), telefono: persona.telefono, codigoPais: cfg?.codigoPais })}>Enviar</BotonWhatsApp>
        </div>
      )}
    </div>
  );
}

export default function VistaPersonas({ personas, acciones, cfg, notificar }) {
  const isMobile = useMobile();
  const [editando, setEditando] = useState(null);
  const [form, setForm] = useState(personaVacia());
  const [busqueda, setBusqueda] = useState("");
  const [formAbierto, setFormAbierto] = useState(false);
  const setF = (k, v) => setForm(p => ({ ...p, [k]: v }));

  const q = busqueda.toLowerCase();
  const filtradas = personas.filter(p =>
    String(p.nombre || "").toLowerCase().includes(q) || String(p.inmueble || "").toLowerCase().includes(q) || String(p.telefono || "").includes(busqueda));
  const activas = personas.filter(p => p.activo !== false).length;

  // En el celular el formulario se pliega para que la lista quede a la vista
  const mostrarForm = !isMobile || personas.length === 0 || formAbierto || editando !== null;

  const cancelar = () => { setEditando(null); setForm(personaVacia()); setFormAbierto(false); };

  const guardar = e => {
    e.preventDefault();
    if (!form.nombre.trim()) return;
    const habitaciones = Math.max(1, parseInt(form.habitaciones, 10) || 1);
    const cantPersonas = Math.max(1, parseInt(form.personas, 10) || 1);
    const previa = personas.find(p => p.id === editando);
    // tienePin solo es informativo en pantalla (el servidor no lo guarda); se conserva para que el indicador no parpadee
    acciones.guardarPersona({ ...form, nombre: form.nombre.trim(), habitaciones, personas: cantPersonas, id: editando ?? Date.now(), ...(previa?.tienePin ? { tienePin: true } : {}) });
    cancelar();
  };

  const editar = p => {
    setEditando(p.id);
    setForm({ nombre: p.nombre, inmueble: p.inmueble || "", telefono: p.telefono || "", email: p.email || "", notas: p.notas || "", habitaciones: String(p.habitaciones || 1), personas: String(p.personas || 1), activo: p.activo !== false });
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const eliminar = p => {
    if (!confirm(`¿Eliminar a ${p.nombre}? Si tiene pagos o liquidaciones, considere marcarla como inactiva en su lugar.`)) return;
    acciones.eliminarPersona(p.id);
    if (editando === p.id) cancelar();
  };

  return (
    <div className="stack u-gap-20">
      <PageHeader title="Personas" sub={`${personas.length} persona(s) registradas`}>
        {!mostrarForm && <button className="btn btn-primary" onClick={() => setFormAbierto(true)}><IcoMas />Nueva persona</button>}
      </PageHeader>

      {mostrarForm && (
        <form className="card" onSubmit={guardar}>
          <div className="card-header card-title">{editando ? <><IcoEditar />Editar persona</> : <><IcoMas />Agregar persona</>}</div>
          <div className="card-body form-grid">
            <Field label="Nombre *"><input className="input" value={form.nombre} onChange={e => setF("nombre", e.target.value)} placeholder="Nombre completo" autoComplete="off" /></Field>
            <Field label="Teléfono"><input className="input" type="tel" inputMode="tel" value={form.telefono} onChange={e => setF("telefono", e.target.value)} /></Field>
            <Field label="Inmueble"><input className="input" value={form.inmueble} onChange={e => setF("inmueble", e.target.value)} placeholder="Dirección / identificación" /></Field>
            <Field label="Email"><input className="input" type="email" value={form.email} onChange={e => setF("email", e.target.value)} placeholder="correo@ejemplo.com" /></Field>
            <div className="form-grid-2">
              <Field label="Habitaciones"><input className="input" type="number" inputMode="numeric" value={form.habitaciones} onChange={e => setF("habitaciones", e.target.value)} min="1" step="1" /></Field>
              <Field label="Personas"><input className="input" type="number" inputMode="numeric" value={form.personas} onChange={e => setF("personas", e.target.value)} min="1" step="1" /></Field>
            </div>
            <Field label="Notas"><input className="input" value={form.notas} onChange={e => setF("notas", e.target.value)} placeholder="Observaciones (opcional)" /></Field>
          </div>
          <div className="card-footer row">
            <button type="submit" className="btn btn-primary" disabled={!form.nombre.trim()}>{editando ? <><IcoGuardar />Guardar cambios</> : <><IcoMas />Agregar</>}</button>
            {(editando || (isMobile && personas.length > 0)) && <button type="button" className="btn btn-ghost" onClick={cancelar}>Cancelar</button>}
          </div>
        </form>
      )}

      <div className="stack-sm">
        <div className="row-between">
          <h2 className="section-title u-m-0">Listado <span className="muted xsmall u-fw-500">· {activas} activa(s)</span></h2>
        </div>
        <input className="input" type="search" value={busqueda} onChange={e => setBusqueda(e.target.value)} placeholder="Buscar por nombre, inmueble o teléfono…" aria-label="Buscar personas" />
        {filtradas.length === 0 ? (
          <Vacio icon={<IcoPersonas size={28} />}>{personas.length === 0 ? "No hay personas registradas. Agregue la primera arriba." : "Sin resultados de búsqueda"}</Vacio>
        ) : (
          <div className="list">
            {filtradas.map(p => {
              const activo = p.activo !== false;
              return (
                <article key={p.id} className={`card list-item ${activo ? "" : "es-inactivo"}`}>
                  <div className="avatar" aria-hidden="true">{String(p.nombre || "?").charAt(0).toUpperCase()}</div>
                  <div className="grow">
                    <div className="item-title">{p.nombre}</div>
                    <div className="badges u-mt-6">
                      <button className={`badge ${activo ? "badge-ok" : "badge-warn"}`} onClick={() => acciones.guardarPersona({ ...sinPin(p), activo: !activo })} title="Cambiar estado">
                        {activo ? <><IcoOk size={14} />Activo</> : <><IcoPausa size={14} />Inactivo</>}
                      </button>
                      {p.inmueble && <span className="badge badge-pink"><IcoCasa size={14} />{p.inmueble}</span>}
                      <span className="badge">{p.habitaciones || 1} hab · {p.personas || 1} pers</span>
                      {p.telefono && <a className="badge" href={`tel:${p.telefono}`}><IcoTelefono size={14} />{p.telefono}</a>}
                      {p.email && <span className="badge badge-info"><IcoCorreo size={14} />{p.email}</span>}
                    </div>
                    {p.notas && <div className="xsmall u-c-text-comment u-fst-italic u-mt-6">{p.notas}</div>}
                    <PinPersona persona={p} acciones={acciones} cfg={cfg} notificar={notificar} />
                  </div>
                  <div className="actions">
                    <button className="btn btn-secondary btn-icon btn-sm" onClick={() => editar(p)} aria-label={`Editar a ${p.nombre}`} title="Editar"><IcoEditar /></button>
                    <button className="btn btn-danger btn-icon btn-sm" onClick={() => eliminar(p)} aria-label={`Eliminar a ${p.nombre}`} title="Eliminar"><IcoCerrar /></button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
