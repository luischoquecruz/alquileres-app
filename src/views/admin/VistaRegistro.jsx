import { useState, useEffect, useCallback, useMemo } from "react";
import { Mensaje, PageHeader, Vacio } from "../../ui.jsx";
import { IcoBuscar, IcoEspera, IcoPersona, IcoRecargar, IcoRegistro } from "../../iconos.jsx";

const fmtFechaHora = iso => {
  const d = new Date(iso);
  return isNaN(d) ? String(iso || "") : d.toLocaleString("es-BO", { dateStyle: "short", timeStyle: "short" });
};

// Nombre legible de cada acción del servidor
const ACCIONES = {
  createPago: "Pago registrado", anularPago: "Pago anulado", deletePago: "Pago anulado", restaurarPago: "Pago restaurado",
  saveConfig: "Configuración guardada", upsertPersona: "Persona guardada", deletePersona: "Persona eliminada",
  upsertServicio: "Servicio guardado", deleteServicio: "Servicio eliminado", setTarifa: "Tarifas guardadas",
  setLiquidacion: "Liquidación guardada", upsertUsuario: "Usuario guardado", deleteUsuario: "Usuario eliminado",
  setPin: "PIN actualizado", changePassword: "Contraseña cambiada", confirmarRecuperacion: "Contraseña recuperada",
};
const nombreAccion = a => ACCIONES[a] || a || "—";

// Registro de cambios: quién hizo cada escritura y cuándo (solo lectura).
export default function VistaRegistro({ cargarRegistro }) {
  const [registro, setRegistro] = useState([]);
  const [estado, setEstado] = useState("cargando"); // cargando | listo | error
  const [error, setError] = useState("");
  const [busqueda, setBusqueda] = useState("");

  const pedir = useCallback(
    () => (cargarRegistro ? cargarRegistro(500) : Promise.resolve({ ok: false, error: "No disponible" })),
    [cargarRegistro],
  );
  const aplicar = r => {
    if (r?.ok) {
      setRegistro(r.registro || []);
      setEstado("listo");
    } else {
      setError(r?.error || "No se pudo cargar el registro");
      setEstado("error");
    }
  };

  // Carga inicial (el estado se actualiza al llegar la respuesta)
  useEffect(() => {
    let vigente = true;
    pedir().then(r => { if (vigente) aplicar(r); });
    return () => { vigente = false; };
  }, [pedir]);

  const cargar = async () => {
    setEstado("cargando");
    aplicar(await pedir());
  };

  const visibles = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    if (!q) return registro;
    return registro.filter(r => [r.usuario, r.accion, nombreAccion(r.accion), r.detalle].some(v => String(v || "").toLowerCase().includes(q)));
  }, [registro, busqueda]);

  return (
    <div className="stack u-gap-16">
      <PageHeader title="Registro de cambios" sub="Quién registró, anuló o modificó datos, y cuándo.">
        <button className="btn btn-secondary" onClick={cargar} disabled={estado === "cargando"}><IcoRecargar />Actualizar</button>
      </PageHeader>

      <input className="input" type="search" value={busqueda} onChange={e => setBusqueda(e.target.value)}
        placeholder="Buscar por usuario, acción o detalle…" aria-label="Buscar en el registro" />

      {estado === "error" && <Mensaje tipo="error">{error}</Mensaje>}
      {estado === "cargando" && registro.length === 0 ? <Vacio icon={<IcoEspera size={28} />}>Cargando…</Vacio>
        : estado === "listo" && registro.length === 0 ? <Vacio icon={<IcoRegistro size={28} />}>Todavía no hay cambios registrados</Vacio>
        : visibles.length === 0 && registro.length > 0 ? <Vacio icon={<IcoBuscar size={28} />}>Sin resultados para “{busqueda}”</Vacio>
        : visibles.length > 0 && (
          <div className="card">
            <div className="card-header small muted">{visibles.length} cambio(s){busqueda ? " encontrados" : ""}</div>
            <ul className="registro-lista" aria-label="Registro de cambios">
              {visibles.map((r, i) => (
                <li key={`${r.fecha}-${i}`} className="registro-fila">
                  <div className="row-between u-gap-8">
                    <span className="strong">{nombreAccion(r.accion)}</span>
                    <span className="xsmall muted num">{fmtFechaHora(r.fecha)}</span>
                  </div>
                  <div className="small">{r.detalle}</div>
                  <div className="xsmall muted con-icono"><IcoPersona size={12} />{r.usuario || "—"}</div>
                </li>
              ))}
            </ul>
          </div>
        )}
    </div>
  );
}
