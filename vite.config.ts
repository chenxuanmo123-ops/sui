import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  optimizeDeps: { include: ["sql.js"] },
  server: {
    host: '127.0.0.1',
    fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/.local/**', '**/artifacts/**'] },
    watch: { ignored: ['**/docs/**', '**/backups/**', '**/artifacts/**', '**/output/**', '**/*.tmp'] },
    port: 5173,
  },
})
