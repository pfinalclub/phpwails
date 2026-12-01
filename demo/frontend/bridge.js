(() => {
  const pending = new Map();
  let sequence = 0;
  let runtimeError = null;

  const nativeHandler = () => globalThis.webkit?.messageHandlers?.phpwails;
  const isAvailable = () => typeof nativeHandler()?.postMessage === 'function';

  function send(message) {
    const handler = nativeHandler();
    if (typeof handler?.postMessage !== 'function') throw new Error('请在 PhpWails 原生窗口中运行此示例。');
    handler.postMessage(JSON.stringify(message));
  }

  function take(id) {
    const item = pending.get(id);
    if (item) {
      pending.delete(id);
      clearTimeout(item.timer);
    }
    return item;
  }

  function rejectPending(error) {
    for (const id of pending.keys()) take(id).reject(error);
  }

  globalThis.phpwails = {
    isAvailable,
    invoke(method, params = {}) {
      if (runtimeError) return Promise.reject(runtimeError);
      const id = `invoke-${++sequence}`;
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => take(id)?.reject(new Error(`PHP 调用超时：${method}`)), 5000);
        pending.set(id, {resolve, reject, timer});
        try { send({jsonrpc: '2.0', id, method, params}); }
        catch (error) { take(id)?.reject(error); }
      });
    },
    cancelAll(reason = 'PHP 调用已取消') {
      const ids = [...pending.keys()];
      if (ids.length) {
        try { send({jsonrpc: '2.0', method: '$/cancel', params: {ids}}); }
        catch (_) { /* Still cancel the local promises if Native is unavailable. */ }
      }
      rejectPending(new Error(reason));
    }
  };

  globalThis.addEventListener('phpwails', ({data}) => {
    let message;
    try { message = typeof data === 'string' ? JSON.parse(data) : data; }
    catch (_) { return; }

    const event = message?.event;
    if (event === 'runtime.stopped' || event === 'runtime.failed' || event === 'runtime.restarted') {
      const detail = message.error ?? {message: message.message};
      if (event === 'runtime.restarted') {
        runtimeError = null;
      } else {
        runtimeError = new Error(detail.message || 'PHP Worker 已停止。');
        rejectPending(runtimeError);
      }
      globalThis.dispatchEvent(new CustomEvent(`phpwails-${event.replace('.', '-')}`, {detail}));
      return;
    }

    if (message?.jsonrpc !== '2.0' || !pending.has(message.id)) return;
    const item = take(message.id);
    if (message.error) item.reject(message.error);
    else item.resolve(message.result);
  });
})();
