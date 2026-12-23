// Must run before any lazily loaded PDF chunk.
import './polyfills'
import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import BootIntro from './BootIntro'
import ErrorBoundary from './ErrorBoundary'
import './styles.css'
import './workspace.css'
import './investigation.css'
import './notebook.css'
import './desk.css'
import './app.css'
import './instrument.css'
import './observation.css'
import './redesign.css'
import './studio.css'
import './motion.css'
import './agent.css'
import './polish.css'
import './tokens.css'
import './deck.css'
import './flat.css'
import './soft.css'
import './light.css'

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ErrorBoundary>
      <BootIntro />
      <App />
    </ErrorBoundary>
  </React.StrictMode>,
)


import './refine.css'
import './review-lab.css'
