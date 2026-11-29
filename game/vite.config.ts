import { defineConfig, type Connect } from 'vite';
import fs from 'node:fs';
import path from 'node:path';

// POST /__save?name=foo.png[&append=1] writes the request body to captures/ (tests, frame packs, audio renders).
const save: Connect.NextHandleFunction = (req, res) => {
  const url = new URL(req.url ?? '', 'http://x');
  const name = (url.searchParams.get('name') ?? 'capture.bin').replace(/[^\w.\-]/g, '_');
  const dir = path.resolve(__dirname, 'captures');
  fs.mkdirSync(dir, { recursive: true });
  const stream = fs.createWriteStream(path.join(dir, name), { flags: url.searchParams.get('append') === '1' ? 'a' : 'w' });
  req.pipe(stream);
  stream.on('finish', () => { res.statusCode = 200; res.end('ok'); });
  stream.on('error', (e) => { res.statusCode = 500; res.end(String(e)); });
};

export default defineConfig({
  server: { host: '127.0.0.1', port: 5193, strictPort: false },
  preview: { host: '127.0.0.1', port: 5194, strictPort: false },
  plugins: [
    {
      name: 'snap-save',
      configureServer(server) { server.middlewares.use('/__save', save); },
      configurePreviewServer(server) { server.middlewares.use('/__save', save); },
    },
  ],
  build: { target: 'es2022', chunkSizeWarningLimit: 3000, rollupOptions: { input: { main: 'index.html' } } },
});
