import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import './index.css'

/* Collect runtime errors so the studio can show them instead of failing silently. */
interface ErrorLog {
  message: string
  at: number
}
declare global {
  interface Window {
    __studioErrors?: ErrorLog[]
  }
}
window.__studioErrors = []
window.addEventListener('error', (event) => {
  window.__studioErrors?.push({ message: String(event.message || event.error), at: Date.now() })
})
window.addEventListener('unhandledrejection', (event) => {
  window.__studioErrors?.push({ message: String(event.reason), at: Date.now() })
})

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
)
