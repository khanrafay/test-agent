/** Serves the todo app to this computer only. Run with `npm start`. */
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';

const HOST = '127.0.0.1';
const DEFAULT_PORT = 3000;

/** The only paths served. File names never come from the request. */
const FILES = new Map([
  ['/', { name: 'index.html', type: 'text/html; charset=utf-8' }],
  ['/index.html', { name: 'index.html', type: 'text/html; charset=utf-8' }],
  ['/style.css', { name: 'style.css', type: 'text/css; charset=utf-8' }],
  ['/app.js', { name: 'app.js', type: 'text/javascript; charset=utf-8' }],
  ['/todo.js', { name: 'todo.js', type: 'text/javascript; charset=utf-8' }],
]);

export function createTodoServer() {
  return createServer(async (request, response) => {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      response.setHeader('Allow', 'GET, HEAD');
      return sendText(response, 405, 'Method not allowed');
    }
    const file = FILES.get(request.url.split('?')[0]);
    if (!file) return sendText(response, 404, 'Not found');

    try {
      const body = await readFile(new URL(file.name, import.meta.url));
      response.writeHead(200, {
        'Content-Type': file.type,
        'Content-Length': body.length,
        'Cache-Control': 'no-cache',
        'Content-Security-Policy': "default-src 'self'; img-src 'self' data:",
        'X-Content-Type-Options': 'nosniff',
      });
      response.end(body);
    } catch (error) {
      console.error(error);
      sendText(response, 500, 'Could not read the file');
    }
  });
}

function sendText(response, status, text) {
  response.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8' });
  response.end(text);
}

function start() {
  const port = Number(process.env.PORT || DEFAULT_PORT);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    console.error('PORT must be a whole number from 0 to 65535.');
    process.exitCode = 1;
    return;
  }
  const server = createTodoServer();
  server.on('error', (error) => {
    console.error(
      error.code === 'EADDRINUSE'
        ? `Port ${port} is already in use. Set PORT to use another one.`
        : `Could not start the server: ${error.message}`,
    );
    process.exitCode = 1;
  });
  server.listen(port, HOST, () => {
    console.log(`Todo app running at http://${HOST}:${server.address().port}`);
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) start();
