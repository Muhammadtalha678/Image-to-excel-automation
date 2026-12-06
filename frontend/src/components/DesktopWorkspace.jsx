import React, { useCallback, useEffect, useState } from 'react';
import { API_BASE } from '../api';
import PageViewer from './PageViewer';
import SheetSetup from './SheetSetup';

const STORAGE_KEY = 'form2excel-sheet';

const loadSheet = () => {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY));
  } catch {
    return null;
  }
};

export default function DesktopWorkspace() {
  // sheet = { heading, subHeading, columns: [{id, name}], values: { rowKey: { colId: text } } }
    const [copied, setCopied] = useState(false);

  const copyImage = async () => {
    if (!page) return;
    try {
      const response = await fetch(`${API_BASE}${page.image_path}`);
      const blob = await response.blob();
      // Browser clipboard aksar PNG format ko behtar support karta hai
      const imgBitmap = await createImageBitmap(blob);
      const canvas = document.createElement('canvas');
      canvas.width = imgBitmap.width;
      canvas.height = imgBitmap.height;
      canvas.getContext('2d').drawImage(imgBitmap, 0, 0);
      
      canvas.toBlob(async (pngBlob) => {
        await navigator.clipboard.write([
          new ClipboardItem({ 'image/png': pngBlob })
        ]);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      }, 'image/png');
    } catch (err) {
      alert('Image copy nahi ho saki: ' + err.message);
    }
  };

  const [sheet, setSheet] = useState(loadSheet);
  const [editingSetup, setEditingSetup] = useState(false);
  const [students, setStudents] = useState([]);
  const [error, setError] = useState('');
  const [studentIdx, setStudentIdx] = useState(0);
  const [colIdx, setColIdx] = useState(0);
  const [pageIdx, setPageIdx] = useState(0);
  const [view, setView] = useState('image'); // 'image' | 'text'
  const [zoom, setZoom] = useState(100);
  const [showWords, setShowWords] = useState(true);
  const [append, setAppend] = useState(false);
  const [autoNext, setAutoNext] = useState(true);
  const [lastPick, setLastPick] = useState(null);
  const [busy, setBusy] = useState(false);
  const [showSheet, setShowSheet] = useState(true); // neeche wali sheet dikhayein / chhupayein

  // Backend se tamam students load karein
  const loadStudents = useCallback(() => {
    fetch(`${API_BASE}/students`)
      .then((res) => {
        if (!res.ok) throw new Error();
        return res.json();
      })
      .then((data) => {
        setStudents(data.students || []);
        setError('');
      })
      .catch(() => setError('Server se connection nahi ho saka. FastAPI server chala hua hona chahiye.'));
  }, []);

  useEffect(loadStudents, [loadStudents]);

  // Entry kiya hua data browser mein mehfooz rakhein (refresh par zaya na ho)
  useEffect(() => {
    try {
      if (sheet) localStorage.setItem(STORAGE_KEY, JSON.stringify(sheet));
      else localStorage.removeItem(STORAGE_KEY);
    } catch {
      /* storage band ho to bhi app chalti rahe */
    }
  }, [sheet]);

  if (!sheet || editingSetup) {
    return (
      <SheetSetup
        sheet={sheet}
        onCancel={sheet ? () => setEditingSetup(false) : null}
        onSave={(setup) => {
          setSheet({ values: {}, ...sheet, ...setup });
          setColIdx(0);
          setEditingSetup(false);
        }}
      />
    );
  }

  const { columns, values } = sheet;
  const student = students[Math.min(studentIdx, students.length - 1)];
  const page = student?.pages[Math.min(pageIdx, student.pages.length - 1)];
  const column = columns[Math.min(colIdx, columns.length - 1)];
  const getValue = (id, colId) => values[id]?.[colId] || '';
  const filledCount = (id) => columns.filter((c) => getValue(id, c.id).trim()).length;

  const setValue = (id, colId, text) =>
    setSheet((prev) => ({
      ...prev,
      values: { ...prev.values, [id]: { ...prev.values[id], [colId]: text } },
    }));

  const selectStudent = (idx, col = 0) => {
    if (idx !== studentIdx) {
      setPageIdx(0);
      setLastPick(null);
    }
    setStudentIdx(idx);
    setColIdx(col);
  };

  const goNext = () => {
    if (colIdx + 1 < columns.length) setColIdx(colIdx + 1);
    else if (studentIdx + 1 < students.length) selectStudent(studentIdx + 1);
  };

  // Tasveer ya text se selection active box mein daalein
  const handlePick = (text, area, size) => {
    if (!student) return;
    const id = student.student_id;
    setLastPick(area ? { id, colId: column.id, area, size, src: page.image_path } : null);

    if (!text) {
      // Handwriting jo OCR na parh saka: neeche tasveer ka tukra dekh kar type karein
      setTimeout(() => document.getElementById('crop-input')?.focus(), 0);
      return;
    }
    const old = getValue(id, column.id);
    setValue(id, column.id, append && old ? `${old} ${text}` : text);
    if (autoNext && !append) goNext();
  };

  const handleTextSelection = () => {
    const selection = window.getSelection();
    const text = selection?.toString().replace(/\s+/g, ' ').trim();
    if (!text) return;
    handlePick(text);
    selection.removeAllRanges();
  };

  const reocr = async () => {
    setBusy(true);
    try {
      const res = await fetch(`${API_BASE}/students/${encodeURIComponent(student.student_id)}/reocr`, { method: 'POST' });
      if (!res.ok) throw new Error();
      const data = await res.json();
      setStudents((prev) => prev.map((s) => (s.student_id === data.student.student_id ? data.student : s)));
      setLastPick(null);
    } catch {
      alert('OCR dobara nahi chal saka.');
    } finally {
      setBusy(false);
    }
  };

  const download = async () => {
    try {
      const response = await fetch(`${API_BASE}/export-excel`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          heading: sheet.heading,
          sub_heading: sheet.subHeading,
          columns: columns.map((c) => c.name),
          rows: students.map((s) => columns.map((c) => getValue(s.student_id, c.id))),
        }),
      });
      if (!response.ok) throw new Error('Server se Excel file nahi ban saki');

      const url = URL.createObjectURL(await response.blob());
      const a = document.createElement('a');
      a.href = url;
      a.download = `${sheet.heading.trim() || 'Student_Records'}.xlsx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      alert('Excel download karne mein masla aaya: ' + err.message);
    }
  };

  const newSheet = () => {
    if (window.confirm('Entry kiya hua sara data mit jayega. Nayi sheet banayein?')) {
      setSheet(null);
      setLastPick(null);
      setColIdx(0);
    }
  };

  // Aakhri selection ka tukra (entry panel ki width ke andar fit hota hai)
  const crop = () => {
    const { area, size, src } = lastPick;
    const pad = 0.006;
    const x = Math.max(area.x - pad, 0);
    const y = Math.max(area.y - pad, 0);
    const w = Math.min(area.w + pad * 2, 1 - x);
    const h = Math.min(area.h + pad * 2, 1 - y);
    const scale = Math.min(300 / (w * size.width), 200 / (h * size.height));
    return {
      width: w * size.width * scale,
      height: h * size.height * scale,
      backgroundImage: `url("${API_BASE}${src}")`,
      backgroundSize: `${size.width * scale}px ${size.height * scale}px`,
      backgroundPosition: `${-x * size.width * scale}px ${-y * size.height * scale}px`,
    };
  };

  const pickColumn = lastPick && columns.find((c) => c.id === lastPick.colId);
  const done = students.filter((s) => filledCount(s.student_id) === columns.length).length;

  return (
    <div className="workspace">
      <div className="toolbar">
        <div>
          <strong>{sheet.heading || 'Student Records'}</strong>
          <span className="muted"> {sheet.subHeading}</span>
        </div>
        <div className="toolbar-actions">
          <span className="badge">{done} / {students.length} complete</span>
          <button className="btn btn-light" onClick={loadStudents}>↻ Refresh</button>
          <button className="btn btn-light" onClick={() => setShowSheet((s) => !s)}>
            {showSheet ? '▾ Hide Sheet' : '▴ Show Sheet'}
          </button>
          <button className="btn btn-light" onClick={() => setEditingSetup(true)}>✎ Columns</button>
          <button className="btn btn-light" onClick={newSheet}>New Sheet</button>
          <button className="btn btn-success" onClick={download} disabled={!students.length}>⬇ Download Excel</button>
        </div>
      </div>

      {error && <div className="alert alert-error">{error}</div>}

      <div className={`panels ${showSheet ? '' : 'no-sheet'}`}>
        {/* LEFT: STUDENTS */}
        <aside className="panel students">
          <h4>Students ({students.length})</h4>
          {students.map((s, idx) => {
            const count = filledCount(s.student_id);
            return (
              <button
                key={s.student_id}
                className={`student ${idx === studentIdx ? 'active' : ''}`}
                onClick={() => selectStudent(idx)}
              >
                <span>
                  {s.student_id}
                  <small>{s.pages.length} pages</small>
                </span>
                <em className={count === columns.length ? 'full' : ''}>
                  {count === columns.length ? '✓' : `${count}/${columns.length}`}
                </em>
              </button>
            );
          })}
        </aside>

        {/* CENTER: PAGES */}
        <section className="panel viewer">
          {page ? (
            <>
              <div className="viewer-bar">
                <div className="tabs">
                  {student.pages.map((p, i) => (
                    <button key={p.page_number} className={p === page ? 'active' : ''} onClick={() => setPageIdx(i)}>
                      Page {p.page_number}
                    </button>
                  ))}
                </div>
                <div className="tabs">
                  <button className={view === 'image' ? 'active' : ''} onClick={() => setView('image')}>Picture</button>
                  <button className={view === 'text' ? 'active' : ''} onClick={() => setView('text')}>Text</button>
                </div>
              </div>

              <div className="viewer-tools">
                {view === 'image' && (
                  <>
                    <label>
                      Zoom
                      <input type="range" min="50" max="400" step="10" value={zoom} onChange={(e) => setZoom(Number(e.target.value))} />
                      {zoom}%
                    </label>
                    <label><input type="checkbox" checked={showWords} onChange={(e) => setShowWords(e.target.checked)} /> Words highlight</label>
                  </>
                )}
                <button className="link" onClick={reocr} disabled={busy}>{busy ? 'OCR Run again...' : 'Run OCR Again'}</button>

                <button className="link" onClick={reocr} disabled={busy}>
  {busy ? 'OCR Run again...' : 'Run OCR Again'}
</button>

{/* Naya Copy Image Button */}
<button className="btn btn-light" style={{ padding: '3px 10px', fontSize: '12px' }} onClick={copyImage}>
  {copied ? '✓ Copied!' : '📋 Copy Image'}
</button>

              </div>

              <div className="hint">
                {view === 'image'
                  ? 'TasvDraw a box on the image using your mouse (or click on a word). The text will go into the active box.'
                  : 'Highlight the text with your mouse. The text will go into the active box.'}
              </div>

              {!page.words && <div className="alert alert-info">Ye purana upload hai. Tasveer se select karne ke liye "OCR dobara chalayein" dabayein.</div>}
              {page.ocr_error && <div className="alert alert-error">OCR error: {page.ocr_error}</div>}

              {view === 'image' ? (
                <PageViewer key={page.image_path} page={page} zoom={zoom} showWords={showWords} onPick={handlePick} />
              ) : (
                <div className="page-scroll">
                  <pre className="ocr-text" onMouseUp={handleTextSelection}>
                    {page.ocr_text || 'Is page se koi text extract nahi ho saka.'}
                  </pre>
                </div>
              )}
            </>
          ) : (
            <div className="empty">Abhi koi student nahi. Mobile se pages upload karke Refresh dabayein.</div>
          )}
        </section>

        {/* RIGHT: ENTRY FORM */}
        <aside className="panel entry">
          {student ? (
            <>
              <h4>{student.student_id} ki entry</h4>

              <div className="options">
                <label><input type="checkbox" checked={autoNext} onChange={(e) => setAutoNext(e.target.checked)} /> Auto next box</label>
                <label><input type="checkbox" checked={append} onChange={(e) => setAppend(e.target.checked)} /> Text jorein (aik box mein kai selections)</label>
              </div>

              {pickColumn && lastPick.id === student.student_id && (
                <div className="crop-card">
                  <div className="muted">Aakhri selection: <strong>{pickColumn.name}</strong></div>
                  <div className="crop" style={crop()} />
                  <input
                    id="crop-input"
                    className="input"
                    placeholder="Tasveer dekh kar sahi text likhein"
                    value={getValue(lastPick.id, lastPick.colId)}
                    onChange={(e) => setValue(lastPick.id, lastPick.colId, e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key !== 'Enter') return;
                      const at = columns.findIndex((c) => c.id === lastPick.colId);
                      if (at + 1 < columns.length) setColIdx(at + 1);
                      setLastPick(null);
                    }}
                  />
                </div>
              )}

              {columns.map((c, i) => (
                <div key={c.id} className={`entry-field ${c.id === column.id ? 'active' : ''}`}>
                  <label htmlFor={c.id}>{c.name}</label>
                  <input
                    id={c.id}
                    className="input"
                    value={getValue(student.student_id, c.id)}
                    onFocus={() => setColIdx(i)}
                    onChange={(e) => setValue(student.student_id, c.id, e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        const next = columns[i + 1];
                        if (next) document.getElementById(next.id).focus();
                        else {
                          e.currentTarget.blur();
                          goNext();
                        }
                      }
                    }}
                  />
                </div>
              ))}

              <div className="actions">
                <button className="btn btn-light" disabled={studentIdx === 0} onClick={() => selectStudent(studentIdx - 1)}>← Pichla</button>
                <button className="btn btn-primary" disabled={studentIdx >= students.length - 1} onClick={() => selectStudent(studentIdx + 1)}>Agla Student →</button>
              </div>
            </>
          ) : (
            <div className="empty">Koi student select nahi hai.</div>
          )}
        </aside>

        {/* BOTTOM: LIVE SHEET */}
        {showSheet && (
          <section className="panel sheet">
            <table>
              <thead>
                <tr>
                  <th>#</th>
                  <th>Student</th>
                  {columns.map((c) => <th key={c.id}>{c.name}</th>)}
                </tr>
              </thead>
              <tbody>
                {students.map((s, r) => (
                  <tr key={s.student_id} className={r === studentIdx ? 'current' : ''}>
                    <td>{r + 1}</td>
                    <td>{s.student_id}</td>
                    {columns.map((c, i) => (
                      <td key={c.id} className={r === studentIdx && c.id === column.id ? 'active' : ''}>
                        <input
                          value={getValue(s.student_id, c.id)}
                          onFocus={() => selectStudent(r, i)}
                          onChange={(e) => setValue(s.student_id, c.id, e.target.value)}
                        />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}
      </div>
    </div>
  );
}