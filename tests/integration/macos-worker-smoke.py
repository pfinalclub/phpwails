"""Verify a self-contained demo bundle using only the embedded worker."""

import hashlib
import json
import os
from pathlib import Path
import plistlib
import shutil
import subprocess
import sys
import tempfile


def require(condition, message):
    if not condition:
        raise RuntimeError(message)


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def smoke(bundle, arch, php_version, extensions):
    contents = bundle / 'Contents'
    resources = contents / 'Resources'
    manifest = json.loads((resources / 'build-manifest.json').read_text())
    with (contents / 'Info.plist').open('rb') as handle:
        launcher = contents / 'MacOS' / plistlib.load(handle)['CFBundleExecutable']
    worker = resources / 'runtime' / 'phpwails-worker'
    require(manifest['target']['arch'] == arch, 'Wrong manifest architecture')
    require(manifest['runtime']['type'] == 'static-php-micro', 'Manifest does not describe a Micro worker')
    require(manifest['runtime']['digest'] == digest(worker), 'Worker digest does not match manifest')
    require(not (resources / 'app.phar').exists(), 'Unexpected separate app.phar')

    for binary in (launcher, worker):
        subprocess.run(['/usr/bin/lipo', '-verify_arch', arch, str(binary)], check=True)
        dependencies = subprocess.check_output(['/usr/bin/otool', '-L', str(binary)], text=True)
        for line in dependencies.splitlines()[1:]:
            dependency = line.strip().split(' (', 1)[0]
            require(dependency.startswith(('/usr/lib/', '/System/Library/')), f'Unexpected dependency: {dependency}')

    calls = [
        {'jsonrpc': '2.0', 'id': 'greet', 'method': 'App.greet', 'params': {'name': 'World'}},
        {'jsonrpc': '2.0', 'id': 'info', 'method': 'App.frameworkInfo', 'params': {}},
    ]
    with tempfile.TemporaryDirectory(prefix='phpwails-worker-smoke-') as directory:
        standalone = Path(directory) / 'worker'
        shutil.copy2(worker, standalone)
        result = subprocess.run(
            [str(standalone)], cwd=directory,
            env={'PATH': '/usr/bin:/bin', 'HOME': directory, 'PHPWAILS_PHP': '/nonexistent'},
            input=''.join(json.dumps(call) + '\n' for call in calls),
            capture_output=True, text=True, timeout=20,
        )
    require(result.returncode == 0, f'Worker exit {result.returncode}: {result.stderr}')
    require(not result.stderr.strip(), f'Unexpected worker stderr: {result.stderr}')
    replies = [json.loads(line) for line in result.stdout.splitlines()]
    require([reply.get('id') for reply in replies] == ['greet', 'info'], f'Unexpected replies: {replies}')
    require(replies[0].get('result') == 'Hello, World!', 'Greeting call failed')
    info = replies[1]['result']
    require(info['php'] == php_version, f'Unexpected embedded PHP version: {info["php"]}')
    actual_extensions = {extension.lower() for extension in info['extensions']}
    require(set(extensions) <= actual_extensions, f'Missing extensions: {set(extensions) - actual_extensions}')
    return {'phpVersion': info['php'], 'extensions': sorted(actual_extensions)}


if __name__ == '__main__':
    print(json.dumps(smoke(Path(sys.argv[1]), sys.argv[2], sys.argv[3], sys.argv[4].split(','))))
