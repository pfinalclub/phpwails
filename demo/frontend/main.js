(() => {
  const get = id => document.getElementById(id);
  const form = get('greeting-form');
  const nameInput = get('greeting-name');
  const submit = get('greeting-submit');
  const refresh = get('runtime-refresh');
  const activity = get('activity-log');
  const runtimeStatus = get('runtime-status');
  let ready = false;
  let submitting = false;
  let probing = false;
  let probeId = 0;

  const bindingsAvailable = () => ['greet', 'validateName', 'frameworkInfo'].every(method => typeof globalThis.App?.[method] === 'function');
  const bridgeAvailable = () => globalThis.phpwails?.isAvailable?.() === true;

  function updateControls() {
    submit.disabled = !ready || submitting;
    submit.textContent = submitting ? '正在调用…' : '发送问候';
    refresh.disabled = probing || !bridgeAvailable() || !bindingsAvailable();
  }

  function setResult(tone, label, text) {
    get('greeting-result').dataset.tone = tone;
    get('result-label').textContent = label;
    get('result-text').textContent = text;
  }

  function setStatus(tone, label, text) {
    runtimeStatus.dataset.tone = tone;
    runtimeStatus.textContent = label;
    get('runtime-note').textContent = text;
  }

  function showRuntime(info) {
    get('runtime-php').textContent = info?.php ?? '—';
    get('runtime-platform').textContent = info?.platform ?? '—';
    get('runtime-protocol').textContent = info?.protocol ?? '—';
    const names = Array.isArray(info?.extensions) ? [...info.extensions].sort() : null;
    get('extension-count').textContent = names ? `（${names.length}）` : '';
    get('runtime-extensions').textContent = names ? names.join('、') || '没有报告扩展。' : '尚未读取扩展。';
  }

  function addActivity(method, outcome, started) {
    const row = document.createElement('li');
    const time = new Date().toLocaleTimeString('zh-CN', {hour12: false});
    const duration = Math.round(performance.now() - started);
    row.textContent = `${time} · ${method} · ${outcome} · ${duration} ms`;
    get('activity-empty').hidden = true;
    activity.hidden = false;
    activity.prepend(row);
    if (activity.childElementCount > 8) activity.lastElementChild.remove();
  }

  function errorText(error) {
    const message = typeof error?.message === 'string' ? error.message : '未收到可用的 PHP 响应。';
    return message.length > 220 ? `${message.slice(0, 220)}…` : message;
  }

  async function probeRuntime() {
    const id = ++probeId;
    ready = false;
    if (!bridgeAvailable() || !bindingsAvailable()) {
      probing = false;
      showRuntime(null);
      if (!bridgeAvailable()) {
        setStatus('neutral', '浏览器预览', '当前没有原生 Bridge；请用 phpwails dev 或打开打包后的 .app 体验真实调用。');
      } else {
        setStatus('warning', '缺少绑定', '请重新通过 phpwails dev 启动应用，或重新打包以生成 JS 绑定。');
      }
      updateControls();
      return;
    }
    probing = true;
    setStatus('neutral', '正在检测', '向 PHP Worker 请求运行时信息。');
    updateControls();
    const started = performance.now();
    try {
      const info = await globalThis.App.frameworkInfo();
      if (id !== probeId) return;
      if (typeof info?.php !== 'string') throw new Error('PHP Worker 未返回有效的版本信息。');
      showRuntime(info);
      addActivity('App.frameworkInfo', '成功', started);
      ready = true;
      setStatus('success', '已连接', 'PHP Worker 已通过原生 Bridge 返回响应。');
    } catch (error) {
      if (id !== probeId) return;
      showRuntime(null);
      addActivity('App.frameworkInfo', '失败', started);
      setStatus('error', '连接失败', errorText(error));
    } finally {
      if (id === probeId) {
        probing = false;
        updateControls();
      }
    }
  }

  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (!ready || submitting) return;
    submitting = true;
    updateControls();
    nameInput.removeAttribute('aria-invalid');
    setResult('neutral', '等待 PHP', '正在校验输入并等待响应…');
    const name = nameInput.value;
    let method = 'App.validateName';
    let started = performance.now();
    try {
      const validation = await globalThis.App.validateName(name);
      if (validation?.valid !== true) {
        addActivity(method, '未通过校验', started);
        if (nameInput.value === name) nameInput.setAttribute('aria-invalid', 'true');
        setResult('warning', 'PHP 校验未通过', validation?.message === 'Name is required.' ? '请输入名字再发送问候。' : errorText(validation));
        return;
      }
      addActivity(method, '成功', started);
      method = 'App.greet';
      started = performance.now();
      const greeting = await globalThis.App.greet(name);
      addActivity(method, '成功', started);
      setResult('success', 'PHP 响应', greeting);
    } catch (error) {
      addActivity(method, '失败', started);
      setResult('error', '调用失败', errorText(error));
    } finally {
      submitting = false;
      updateControls();
    }
  });

  nameInput.addEventListener('input', () => nameInput.removeAttribute('aria-invalid'));
  refresh.addEventListener('click', probeRuntime);
  for (const [event, tone, label] of [
    ['phpwails-runtime-stopped', 'warning', 'Worker 已停止'],
    ['phpwails-runtime-failed', 'error', 'Worker 恢复失败']
  ]) {
    globalThis.addEventListener(event, ({detail}) => {
      ++probeId;
      ready = false;
      probing = false;
      showRuntime(null);
      setStatus(tone, label, detail?.message || label);
      updateControls();
    });
  }
  globalThis.addEventListener('phpwails-runtime-restarted', probeRuntime);
  probeRuntime();
})();
