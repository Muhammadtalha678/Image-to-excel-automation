import React, { useEffect, useState } from 'react';
import { API_BASE } from '../api';

const nextLabel = (label) =>
  label.replace(/\d+$/, (n) => String(Number(n) + 1).padStart(n.length, '0'));

export default function MobileCapture() {
  const [studentLabel, setStudentLabel] = useState('Student_01');
  const [pages, setPages] = useState([]); // { file, url }
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState(null); // { type, text }

  // Pehle se save students ke baad wala number khud lagayein
  useEffect(() => {
    fetch(`${API_BASE}/students`)
      .then((res) => res.json())
      .then((data) => {
        const used = new Set((data.students || []).map((s) => s.student_id));
        setStudentLabel((label) => {
          let free = label;
          while (used.has(free) && /\d+$/.test(free)) free = nextLabel(free);
          return free;
        });
      })
      .catch(() => setStatus({ type: 'error', text: 'Server se connection nahi ho saka.' }));
  }, []);

  const handleCapture = (e) => {
    const added = Array.from(e.target.files).map((file) => ({ file, url: URL.createObjectURL(file) }));
    e.target.value = ''; // same photo dobara select ho sake
    setPages((prev) => [...prev, ...added]);
    setStatus(null);
  };

  const removePage = (index) => {
    URL.revokeObjectURL(pages[index].url);
    setPages(pages.filter((_, i) => i !== index));
  };

  const upload = async (overwrite = false) => {
    if (!studentLabel.trim() || pages.length === 0) return;
    setLoading(true);
    setStatus({ type: 'info', text: 'Upload aur OCR ho raha hai...' });

    const formData = new FormData();
    formData.append('student_label', studentLabel);
    formData.append('overwrite', overwrite);
    pages.forEach((p) => formData.append('files', p.file));

    try {
      const response = await fetch(`${API_BASE}/upload-student`, { method: 'POST', body: formData });
      const result = await response.json();

      if (response.status === 409) {
        if (window.confirm(`${result.detail}\nPurana data replace karna hai?`)) {
          await upload(true);
        } else {
          setStatus({ type: 'info', text: 'Upload cancel. Student ID badal kar dobara save karein.' });
        }
        return;
      }
      if (!response.ok) throw new Error(result.detail || 'Upload mein masla aaya.');

      pages.forEach((p) => URL.revokeObjectURL(p.url));
      setPages([]);
      setStudentLabel(nextLabel(studentLabel));
      setStatus({ type: 'success', text: result.message });
    } catch (error) {
      setStatus({
        type: 'error',
        text: error instanceof TypeError ? 'Server se connection nahi ho saka.' : error.message,
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="mobile">
      <div className="card">
        <h2>Student Form Scanner</h2>
        <p className="muted">Har page ki seedhi aur roshan photo lein.</p>

        <label className="field-label">Student Folder / ID</label>
        <input className="input" value={studentLabel} onChange={(e) => setStudentLabel(e.target.value)} />

        <div className="capture-buttons">
          <label className="btn btn-primary">
            📷 Camera
            <input type="file" accept="image/*" capture="environment" onChange={handleCapture} hidden />
          </label>
          <label className="btn btn-light">
            🖼️ Gallery
            <input type="file" accept="image/*" multiple onChange={handleCapture} hidden />
          </label>
        </div>

        {pages.length === 0 ? (
          <div className="empty">Abhi koi page add nahi hua</div>
        ) : (
          <div className="thumbs">
            {pages.map((p, idx) => (
              <div className="thumb" key={p.url}>
                <img src={p.url} alt={`Page ${idx + 1}`} />
                <span>Page {idx + 1}</span>
                <button onClick={() => removePage(idx)} disabled={loading} aria-label="Hatayein">×</button>
              </div>
            ))}
          </div>
        )}

        <button
          className="btn btn-success btn-block"
          onClick={() => upload(false)}
          disabled={loading || pages.length === 0 || !studentLabel.trim()}
        >
          {loading ? 'Processing...' : `Save Student (${pages.length} pages)`}
        </button>

        {status && <div className={`alert alert-${status.type}`}>{status.text}</div>}
      </div>
    </div>
  );
}
