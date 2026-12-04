import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.jsx'
import InstalarApp from './components/InstalarApp.jsx'
import './index.css'

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
    <InstalarApp />
  </React.StrictMode>,
)

// Service worker só na versão publicada (em desenvolvimento atrapalharia).
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => { navigator.serviceWorker.register('/sw.js').catch(() => {}) })
}
