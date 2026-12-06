import React, { useState } from 'react';
import MobileCapture from './components/MobileCapture';
import DesktopWorkspace from './components/DesktopWorkspace';
import './App.css';

export default function App() {
  // 768px se choti screen = Mobile
  const [mode, setMode] = useState(window.innerWidth <= 768 ? 'mobile' : 'desktop');

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <span className="brand-icon">📄</span> Form2Excel
        </div>
        <nav className="tabs tabs-dark">
          <button className={mode === 'mobile' ? 'active' : ''} onClick={() => setMode('mobile')}>
            📱 Scanner
          </button>
          <button className={mode === 'desktop' ? 'active' : ''} onClick={() => setMode('desktop')}>
            💻 Excel
          </button>
        </nav>
      </header>
      <main className="app-main">{mode === 'mobile' ? <MobileCapture /> : <DesktopWorkspace />}</main>
    </div>
  );
}
