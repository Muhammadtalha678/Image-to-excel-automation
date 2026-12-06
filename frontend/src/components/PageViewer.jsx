import React, { useRef, useState } from 'react';
import { API_BASE } from '../api';

// Selected words ko parhne ki tarteeb (upar se neeche, left se right) mein jorta hai
function wordsToText(words) {
  const rows = [];
  [...words]
    .sort((a, b) => a.y + a.h / 2 - (b.y + b.h / 2))
    .forEach((word) => {
      const center = word.y + word.h / 2;
      const last = rows[rows.length - 1];
      if (last && Math.abs(center - last.center) < Math.max(word.h, last.h) * 0.6) last.words.push(word);
      else rows.push({ center, h: word.h, words: [word] });
    });
  return rows
    .map((r) => r.words.sort((a, b) => a.x - b.x).map((w) => w.text).join(' '))
    .join(' ');
}

const toBox = (a, b) => ({
  x: Math.min(a.x, b.x),
  y: Math.min(a.y, b.y),
  w: Math.abs(a.x - b.x),
  h: Math.abs(a.y - b.y),
});

const isInside = (word, box) => {
  const cx = word.x + word.w / 2;
  const cy = word.y + word.h / 2;
  return cx >= box.x && cx <= box.x + box.w && cy >= box.y && cy <= box.y + box.h;
};

export default function PageViewer({ page, zoom, showWords, onPick }) {
  const surface = useRef(null);
  const [start, setStart] = useState(null);
  const [box, setBox] = useState(null);
  const words = page.words || [];

  const point = (e) => {
    const r = surface.current.getBoundingClientRect();
    const clamp = (v) => Math.min(Math.max(v, 0), 1);
    return { x: clamp((e.clientX - r.left) / r.width), y: clamp((e.clientY - r.top) / r.height) };
  };

  const down = (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    const p = point(e);
    setStart(p);
    setBox(toBox(p, p));
  };

  const move = (e) => {
    if (start) setBox(toBox(start, point(e)));
  };

  const up = (e) => {
    if (!start) return;
    const end = point(e);
    const area = toBox(start, end);
    setStart(null);
    setBox(null);

    const img = surface.current.querySelector('img');
    const size = { width: img.naturalWidth, height: img.naturalHeight };
    const isClick = area.w * img.clientWidth < 5 && area.h * img.clientHeight < 5;

    if (isClick) {
      const word = words.find(
        (w) => end.x >= w.x && end.x <= w.x + w.w && end.y >= w.y && end.y <= w.y + w.h
      );
      if (word) onPick(word.text, word, size);
      return;
    }

    const picked = words.filter((w) => isInside(w, area));
    onPick(wordsToText(picked), area, size);
  };

  return (
    <div className="page-scroll">
      <div
        ref={surface}
        className="page-surface"
        style={{ width: `${zoom}%` }}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={() => { setStart(null); setBox(null); }}
      >
        <img src={`${API_BASE}${page.image_path}`} alt={`Page ${page.page_number}`} draggable={false} />
        {words.map((w, i) => (
          <span
            key={i}
            title={w.text}
            className={[
              'word',
              showWords ? 'visible' : '',
              w.conf < 60 ? 'weak' : '',
              box && isInside(w, box) ? 'selected' : '',
            ].join(' ')}
            style={{ left: `${w.x * 100}%`, top: `${w.y * 100}%`, width: `${w.w * 100}%`, height: `${w.h * 100}%` }}
          />
        ))}
        {box && (
          <div
            className="drag-box"
            style={{ left: `${box.x * 100}%`, top: `${box.y * 100}%`, width: `${box.w * 100}%`, height: `${box.h * 100}%` }}
          />
        )}
      </div>
    </div>
  );
}
