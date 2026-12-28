import assert from 'node:assert/strict';
import { once } from 'node:events';
import { request } from 'node:http';
import { after, before, test } from 'node:test';
import { createTodoServer } from './server.js';

const server = createTodoServer();

before(async () => {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
});

after(() => server.close());

/** Uses http.request because fetch tidies up "../" before sending it. */
async function send(path, method = 'GET') {
  const { port } = server.address();
  const outgoing = request({ host: '127.0.0.1', port, path, method, agent: false });
  outgoing.end();
  const [response] = await once(outgoing, 'response');
  let body = '';
  for await (const chunk of response) body += chunk;
  return { status: response.statusCode, type: response.headers['content-type'], body };
}

test('serves the browser files with the right types', async () => {
  const expected = {
    '/': 'text/html',
    '/index.html?x=1': 'text/html',
    '/style.css': 'text/css',
    '/app.js': 'text/javascript',
    '/todo.js': 'text/javascript',
  };
  for (const [path, type] of Object.entries(expected)) {
    const response = await send(path);
    assert.equal(response.status, 200, path);
    assert.ok(response.type.startsWith(type), path);
    assert.notEqual(response.body, '', path);
  }
});

test('refuses every other path', async () => {
  const paths = [
    '/server.js',
    '/todo.test.js',
    '/missing',
    '/../package.json',
    '/%2e%2e/package.json',
    '/..%2fpackage.json',
    '/..\\package.json',
    '/..%5cpackage.json',
    '//package.json',
    '/%',
    '/index.html%00',
    '/C:/Windows/win.ini',
  ];
  for (const path of paths) {
    const response = await send(path);
    assert.equal(response.status, 404, path);
    assert.equal(response.body, 'Not found', path);
  }
});

test('only allows reading', async () => {
  assert.equal((await send('/', 'POST')).status, 405);
  const head = await send('/', 'HEAD');
  assert.equal(head.status, 200);
  assert.equal(head.body, '');
});
