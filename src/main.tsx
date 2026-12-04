import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/instrument-sans/wght.css'
// Mono comes as static 400 and 500, as Google Fonts served it: its semibold badges are 500 drawn bold, and a variable font would change them.
import '@fontsource/jetbrains-mono/400.css'
import '@fontsource/jetbrains-mono/500.css'
import '@fontsource/space-grotesk/700.css'
import './index.css'
import App from './App.tsx'

if (import.meta.env.DEV) void import('./app/devtools')

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
