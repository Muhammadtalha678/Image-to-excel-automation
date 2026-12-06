import React, { useState } from 'react';

const SUGGESTIONS = ['Name', 'Father Name', 'CNIC / B-Form', 'Date of Birth', 'Phone', 'Address', 'Class'];

export const newId = () => Math.random().toString(36).slice(2, 9);

export default function SheetSetup({ sheet, onSave, onCancel }) {
  const [heading, setHeading] = useState(sheet?.heading || '');
  const [subHeading, setSubHeading] = useState(sheet?.subHeading || '');
  const [columns, setColumns] = useState(sheet?.columns || [{ id: newId(), name: '' }]);

  const addColumn = (name = '') =>
    setColumns((prev) => {
      const blank = prev.findIndex((c) => !c.name.trim());
      if (name && blank >= 0) return prev.map((c, i) => (i === blank ? { ...c, name } : c));
      return [...prev, { id: newId(), name }];
    });

  const save = (e) => {
    e.preventDefault();
    const valid = columns.map((c) => ({ ...c, name: c.name.trim() })).filter((c) => c.name);
    if (valid.length === 0) {
      alert('Kam az kam aik column ka naam likhein!');
      return;
    }
    onSave({ heading, subHeading, columns: valid });
  };

  const used = new Set(columns.map((c) => c.name.trim().toLowerCase()));

  return (
    <div className="center-screen">
      <form className="card setup" onSubmit={save}>
        <h2>Excel Sheet Setup</h2>

        <label className="field-label">Main Heading</label>
        <input className="input" placeholder="e.g. Admission Record 2026" value={heading} onChange={(e) => setHeading(e.target.value)} />

        <label className="field-label">Sub-Heading</label>
        <input className="input" placeholder="e.g. Fall Semester Batch" value={subHeading} onChange={(e) => setSubHeading(e.target.value)} />

        <label className="field-label">Columns</label>
        <div className="chips">
          {SUGGESTIONS.filter((s) => !used.has(s.toLowerCase())).map((s) => (
            <button type="button" className="chip" key={s} onClick={() => addColumn(s)}>+ {s}</button>
          ))}
        </div>

        {columns.map((col, idx) => (
          <div className="column-row" key={col.id}>
            <span className="number">{idx + 1}</span>
            <input
              className="input"
              placeholder="Column ka naam"
              value={col.name}
              onChange={(e) => setColumns(columns.map((c) => (c.id === col.id ? { ...c, name: e.target.value } : c)))}
            />
            <button
              type="button"
              className="btn btn-icon"
              disabled={columns.length === 1}
              onClick={() => setColumns(columns.filter((c) => c.id !== col.id))}
              aria-label="Column hatayein"
            >
              ×
            </button>
          </div>
        ))}

        <button type="button" className="btn btn-light btn-block" onClick={() => addColumn()}>+ Add Column</button>

        <div className="actions">
          {onCancel && <button type="button" className="btn btn-light" onClick={onCancel}>Wapas</button>}
          <button type="submit" className="btn btn-primary">{sheet ? 'Save Changes' : 'Create Excel Sheet'}</button>
        </div>
      </form>
    </div>
  );
}
