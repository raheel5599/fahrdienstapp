import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';

const resolvePackage = createRequire(import.meta.url).resolve;
const invoiceEngine = 'virtual:company-invoice-engine';

function companyInvoiceEngine() {
  return {
    name: 'company-invoice-engine',
    resolveId(id) {
      if (id === invoiceEngine) return '\0' + id;
    },
    async load(id) {
      if (id !== '\0' + invoiceEngine) return;
      const script = await readFile(resolvePackage('@e-invoice-eu/core/dist/e-invoice-eu.min.js'), 'utf8');
      // The pinned UMD build passes require into its Web Crypto helper, even in browsers.
      return [
        'const module = { exports: {} }; const exports = module.exports; const require = undefined;',
        script.replace(/\n?\/\/# sourceMappingURL=.*$/m, ''),
        'export const InvoiceService = module.exports.InvoiceService;'
      ].join('\n');
    }
  };
}

// Große Bibliotheken in eigene Dateien: Sie ändern sich selten und bleiben
// deshalb bei App-Updates im Browser-Cache.
const vendorChunks = {
  'vendor-react': ['react', 'react-dom', 'scheduler'],
  'vendor-supabase': ['@supabase/'],
  'vendor-icons': ['lucide-react']
};

export default defineConfig({
  plugins: [react(), companyInvoiceEngine()],
  server: {
    host: '0.0.0.0'
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined;
          const path = id.split('node_modules/').pop();
          for (const [chunk, packages] of Object.entries(vendorChunks)) {
            if (packages.some(name => path === name || path.startsWith(name.endsWith('/') ? name : `${name}/`))) return chunk;
          }
          return undefined;
        }
      }
    }
  }
});
