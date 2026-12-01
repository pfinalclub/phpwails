const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const frontend = path.join(__dirname, '../../templates/vanilla/frontend');
const bridgeSource = readFileSync(path.join(frontend, 'bridge.js'), 'utf8');

function createBridge({native = true, failPost = false} = {}) {
  const events = new EventTarget();
  const timers = new Map();
  const requests = [];
  let sequence = 0;
  const webkit = native ? {messageHandlers: {phpwails: {postMessage(data) {
    if (failPost) throw new Error('native transport failed');
    requests.push(JSON.parse(data));
  }}}} : undefined;
  const context = vm.createContext({
    webkit,
    CustomEvent,
    addEventListener: events.addEventListener.bind(events),
    dispatchEvent: events.dispatchEvent.bind(events),
    setTimeout(callback, milliseconds) {
      assert.equal(milliseconds, 5000);
      timers.set(++sequence, callback);
      return sequence;
    },
    clearTimeout(id) { timers.delete(id); }
  });
  vm.runInContext(bridgeSource, context, {filename: 'bridge.js'});
  const receive = data => events.dispatchEvent(new MessageEvent('phpwails', {data}));
  return {context, bridge: context.phpwails, events, receive, requests, timers};
}

test('matches out-of-order replies and ignores malformed or unassociated messages', async () => {
  const {bridge, receive, requests, timers} = createBridge();
  const greet = bridge.invoke('App.greet', {name: 'World'});
  const validate = bridge.invoke('App.validateName', {name: ''});
  const rejected = assert.rejects(validate, {message: 'Test RPC failure'});
  assert.deepEqual(requests[0], {jsonrpc: '2.0', id: 'invoke-1', method: 'App.greet', params: {name: 'World'}});
  receive('{invalid');
  receive({jsonrpc: '2.0', id: null, error: {message: 'unassociated error'}});
  assert.equal(timers.size, 2);
  receive({jsonrpc: '2.0', id: requests[1].id, error: {message: 'Test RPC failure'}});
  receive(JSON.stringify({jsonrpc: '2.0', id: requests[0].id, result: 'Hello, World!'}));
  assert.equal(await greet, 'Hello, World!');
  await rejected;
  assert.equal(timers.size, 0);
});

test('times out and removes timers when native send throws', async () => {
  const {bridge, timers} = createBridge();
  const timeout = assert.rejects(bridge.invoke('App.greet'), /超时/);
  [...timers.values()][0]();
  await timeout;
  assert.equal(timers.size, 0);

  const failing = createBridge({failPost: true});
  await assert.rejects(failing.bridge.invoke('App.greet'), /native transport failed/);
  assert.equal(failing.timers.size, 0);
  const preview = createBridge({native: false});
  assert.equal(preview.bridge.isAvailable(), false);
  await assert.rejects(preview.bridge.invoke('App.greet'), /原生窗口/);
});

test('stops pending calls, reports recovery, and stays idle until a new request', async () => {
  const {bridge, events, receive, requests, timers} = createBridge();
  const lifecycle = [];
  for (const state of ['stopped', 'restarted', 'failed']) {
    events.addEventListener(`phpwails-runtime-${state}`, ({detail}) => lifecycle.push([state, detail.message]));
  }
  const stopped = assert.rejects(bridge.invoke('App.greet'), /Worker stopped/);
  receive({event: 'runtime.stopped', error: {message: 'Worker stopped'}});
  await stopped;
  await assert.rejects(bridge.invoke('App.greet'), /Worker stopped/);
  assert.equal(timers.size, 0);
  assert.equal(requests.length, 1);
  receive({event: 'runtime.restarted', message: 'Worker restarted'});
  assert.equal(requests.length, 1, 'bridge must not replay the abandoned request');
  const next = bridge.invoke('App.frameworkInfo');
  receive({jsonrpc: '2.0', id: requests[1].id, result: {php: '8.5.12'}});
  assert.equal((await next).php, '8.5.12');
  receive({event: 'runtime.failed', error: {message: 'Restart failed'}});
  await assert.rejects(bridge.invoke('App.greet'), /Restart failed/);
  assert.deepEqual(lifecycle, [['stopped', 'Worker stopped'], ['restarted', 'Worker restarted'], ['failed', 'Restart failed']]);
});

test('keeps the cancellation contract with the native launcher', async () => {
  const {bridge, requests, timers} = createBridge();
  const cancelled = assert.rejects(bridge.invoke('App.greet'), /cancelled/);
  bridge.cancelAll('cancelled');
  await cancelled;
  assert.deepEqual(requests[1], {jsonrpc: '2.0', method: '$/cancel', params: {ids: [requests[0].id]}});
  assert.equal(timers.size, 0);
});

class TestElement extends EventTarget {
  constructor() {
    super();
    this.dataset = {};
    this.attributes = new Map();
    this.children = [];
  }
  setAttribute(name, value) { this.attributes.set(name, value); }
  removeAttribute(name) { this.attributes.delete(name); }
  get childElementCount() { return this.children.length; }
  get lastElementChild() { return this.children.at(-1); }
  prepend(element) {
    this.children.unshift(element);
    element.remove = () => this.children.splice(this.children.indexOf(element), 1);
  }
}

function createShowcase(options) {
  const fixture = createBridge(options);
  const html = readFileSync(path.join(frontend, 'index.html'), 'utf8');
  const elements = new Map([...html.matchAll(/\bid="([^"]+)"/g)].map(([, id]) => [id, new TestElement()]));
  const get = id => elements.get(id);
  get('greeting-name').value = 'World';
  Object.assign(fixture.context, {
    document: {getElementById: get, createElement: () => new TestElement()},
    performance,
    App: {
      frameworkInfo: () => fixture.bridge.invoke('App.frameworkInfo'),
      validateName: name => fixture.bridge.invoke('App.validateName', {name}),
      greet: name => fixture.bridge.invoke('App.greet', {name})
    }
  });
  vm.runInContext(readFileSync(path.join(frontend, 'main.js'), 'utf8'), fixture.context, {filename: 'main.js'});
  const respond = (request, result) => fixture.receive({jsonrpc: '2.0', id: request.id, result});
  return {...fixture, get, respond};
}

const tick = () => new Promise(resolve => setImmediate(resolve));
const workerInfo = {php: '8.5.12', platform: 'Darwin', protocol: 'JSON-RPC', extensions: ['sqlite3', 'json']};

test('browser preview neither presents a connected worker nor starts a PHP call', () => {
  const {get, requests} = createShowcase({native: false});
  assert.equal(get('runtime-status').textContent, '浏览器预览');
  assert.equal(get('runtime-php').textContent, '—');
  assert.equal(get('greeting-submit').disabled, true);
  assert.equal(requests.length, 0);
});

test('showcase distinguishes validation failure from a greeting and displays user text literally', async () => {
  const {get, requests, respond} = createShowcase();
  assert.equal(get('greeting-submit').disabled, true);
  respond(requests[0], workerInfo);
  await tick();
  assert.equal(get('runtime-status').textContent, '已连接');
  assert.equal(get('runtime-php').textContent, '8.5.12');
  assert.equal(get('runtime-extensions').textContent, 'json、sqlite3');
  const submit = () => get('greeting-form').dispatchEvent(new Event('submit', {cancelable: true}));
  get('greeting-name').value = '   ';
  submit();
  assert.equal(get('greeting-submit').disabled, true);
  assert.equal(requests.at(-1).params.name, '   ');
  respond(requests.at(-1), {valid: false, message: 'Name is required.'});
  await tick();
  assert.equal(get('greeting-name').attributes.get('aria-invalid'), 'true');
  assert.equal(get('greeting-result').dataset.tone, 'warning');
  assert.deepEqual(requests.map(x => x.method), ['App.frameworkInfo', 'App.validateName']);

  get('greeting-name').value = '<strong>Ada</strong>';
  get('greeting-name').dispatchEvent(new Event('input'));
  submit();
  respond(requests.at(-1), {valid: true});
  await tick();
  assert.equal(requests.at(-1).method, 'App.greet');
  respond(requests.at(-1), 'Hello, <strong>Ada</strong>!');
  await tick();
  assert.equal(get('result-text').textContent, 'Hello, <strong>Ada</strong>!');
  assert.ok(get('activity-log').children.every(row => !row.textContent.includes('Ada')));
});

test('a restart shows connected only after a fresh Worker response', async () => {
  const {get, receive, requests, respond} = createShowcase();
  const oldProbe = requests[0];
  receive({event: 'runtime.stopped', error: {message: 'stopped'}});
  assert.equal(get('runtime-status').textContent, 'Worker 已停止');
  receive({event: 'runtime.restarted', message: 'restarted'});
  assert.equal(get('runtime-status').textContent, '正在检测');
  respond(oldProbe, {...workerInfo, php: 'outdated response'});
  await tick();
  assert.equal(get('runtime-php').textContent, '—');
  respond(requests[1], workerInfo);
  await tick();
  assert.equal(get('runtime-status').textContent, '已连接');
  assert.equal(get('runtime-php').textContent, '8.5.12');
  assert.equal(get('greeting-submit').disabled, false);
});
