import { useState, useEffect, useRef, useId } from "react";

// Selector de persona con búsqueda. Patrón combobox de WAI-ARIA: el campo de búsqueda tiene el foco
// y las flechas mueven la opción activa (aria-activedescendant); Enter elige y Escape cierra.
export default function BuscadorPersonas({ personas, value, onChange, placeholder }) {
  const [abierto, setAbierto] = useState(false);
  const [busqueda, setBusqueda] = useState("");
  const [activa, setActiva] = useState(0);
  const ref = useRef(null);
  const triggerRef = useRef(null);
  const listaRef = useRef(null);
  const base = useId();
  const idLista = `${base}-lista`;
  const idOpcion = id => `${base}-op-${String(id).replace(/[^\w-]/g, "_")}`;

  useEffect(() => {
    const handler = e => { if (ref.current && !ref.current.contains(e.target)) setAbierto(false); };
    document.addEventListener("mousedown", handler);
    document.addEventListener("touchstart", handler, { passive: true });
    return () => {
      document.removeEventListener("mousedown", handler);
      document.removeEventListener("touchstart", handler);
    };
  }, []);

  const q = busqueda.toLowerCase();
  const filtradas = personas.filter(p =>
    String(p.nombre || "").toLowerCase().includes(q) || String(p.inmueble || "").toLowerCase().includes(q));
  const perSel = personas.find(p => String(p.id) === String(value));
  const indiceActivo = Math.min(activa, Math.max(filtradas.length - 1, 0));
  const opcionActiva = filtradas[indiceActivo];

  // Mantiene visible la opción activa al moverse con el teclado
  useEffect(() => {
    if (!abierto || !opcionActiva) return;
    document.getElementById(idOpcion(opcionActiva.id))?.scrollIntoView?.({ block: "nearest" });
  });

  const abrir = () => {
    const i = filtradas.findIndex(p => String(p.id) === String(value));
    setActiva(i >= 0 ? i : 0);
    setAbierto(true);
  };
  const cerrar = (devolverFoco = false) => {
    setAbierto(false);
    setBusqueda("");
    if (devolverFoco) triggerRef.current?.focus();
  };
  const elegir = p => { onChange(p); cerrar(true); };

  const teclas = e => {
    if (e.key === "ArrowDown") { e.preventDefault(); setActiva(i => Math.min(Math.min(i, filtradas.length - 1) + 1, filtradas.length - 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActiva(i => Math.max(Math.min(i, filtradas.length - 1) - 1, 0)); }
    else if (e.key === "Home") { e.preventDefault(); setActiva(0); }
    else if (e.key === "End") { e.preventDefault(); setActiva(Math.max(filtradas.length - 1, 0)); }
    else if (e.key === "Enter") { e.preventDefault(); if (opcionActiva) elegir(opcionActiva); }
    else if (e.key === "Escape") { e.preventDefault(); cerrar(true); }
    else if (e.key === "Tab") cerrar();
  };

  return (
    <div ref={ref} className="combo">
      <button ref={triggerRef} type="button" className="input combo-trigger" onClick={() => (abierto ? cerrar() : abrir())}
        onKeyDown={e => { if ((e.key === "ArrowDown" || e.key === "ArrowUp") && !abierto) { e.preventDefault(); abrir(); } }}
        aria-expanded={abierto} aria-haspopup="listbox">
        <span className="truncate" style={{ color: perSel ? "var(--text-main)" : "var(--text-muted)" }}>
          {perSel ? `${perSel.nombre}${perSel.inmueble ? ` — ${perSel.inmueble}` : ""}` : placeholder || "Seleccione un inquilino"}
        </span>
        <span className="chevron" aria-hidden="true">▼</span>
      </button>
      {abierto && (
        <div className="combo-panel">
          <div className="combo-search">
            <input className="input" autoFocus role="combobox" aria-expanded="true" aria-controls={idLista} aria-autocomplete="list"
              aria-activedescendant={opcionActiva ? idOpcion(opcionActiva.id) : undefined}
              value={busqueda} onChange={e => { setBusqueda(e.target.value); setActiva(0); }} onKeyDown={teclas}
              placeholder="Buscar persona o inmueble…" aria-label="Buscar persona" />
          </div>
          <div ref={listaRef} id={idLista} role="listbox" aria-label="Personas" className="combo-list">
            {filtradas.length === 0 ? (
              <div className="muted small" style={{ padding: 16, textAlign: "center" }}>Sin resultados</div>
            ) : filtradas.map((p, i) => (
              <div key={p.id} id={idOpcion(p.id)} role="option"
                className={`combo-option ${i === indiceActivo ? "activa" : ""}`}
                aria-selected={String(p.id) === String(value)}
                onMouseDown={e => e.preventDefault()} onMouseEnter={() => setActiva(i)} onClick={() => elegir(p)}>
                <div className="strong">{p.nombre}</div>
                {p.inmueble && <div className="xsmall secondary">{p.inmueble}</div>}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
