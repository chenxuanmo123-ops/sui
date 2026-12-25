// Must run before any lazily loaded PDF chunk.
import './polyfills'
import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import BootIntro from './BootIntro'
import ErrorBoundary from './ErrorBoundary'

// Global cascade order is explicit and fixed below; do not import global CSS
// from inside lazy components or after render() (that shifts source order and
// makes overrides depend on chunk load timing).
// 1. Core workspace primitives (moved here from App.tsx, keeps bundle position 0)
import './core.css'
// 2. Base & feature styles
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
// 3. Shell, shape and canonical light theme (semantic color tokens live in light.css)
import './deck.css'
import './flat.css'
import './soft.css'
import './light.css'
// 4. Final surface refinements (previously imported after render())
import './refine.css'
import './review-lab.css'

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ErrorBoundary>
      <BootIntro />
      <App />
    </ErrorBoundary>
  </React.StrictMode>,
)
