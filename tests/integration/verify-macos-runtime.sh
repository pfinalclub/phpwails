#!/usr/bin/env bash
# Run from a disposable checkout: the build temporarily seeds its Runtime Catalog.
set -euo pipefail
arch=${1:?missing architecture}
assets=${2:?missing output directory}
test "$(uname -m)" = "$arch"
test "$(php -r 'echo php_uname("m");')" = "$arch"
mkdir -p "$assets"
assets=$(cd "$assets" && pwd)
work=$(mktemp -d "${TMPDIR:-/tmp}/phpwails-runtime.XXXXXX")
catalog=packages/build/resources/runtime-catalog.json
cp "$catalog" "$work/catalog.json"
trap 'cp "$work/catalog.json" "$catalog"; rm -rf "$work"' EXIT
original_home=$HOME
export HOME="$work/home"
mkdir -p "$HOME"
version=$(php -r 'echo json_decode(file_get_contents($argv[1]), true)["runtime"]["phpVersion"];' "$catalog")
extensions=$(php -r 'echo implode(",", json_decode(file_get_contents($argv[1]), true)["runtime"]["extensions"]);' "$catalog")
micro=$(php packages/build/bin/build-micro.php "$work/source-build")
unset GITHUB_TOKEN
/usr/bin/lipo -verify_arch "$arch" "$micro"
artifact="phpwails-micro-darwin-$arch.sfx"
cp "$micro" "$assets/$artifact"
digest=$(shasum -a 256 "$assets/$artifact" | cut -d ' ' -f 1)
cache="$HOME/.cache/phpwails/runtimes/$digest"
mkdir -p "$cache"
cp "$assets/$artifact" "$cache/micro.sfx"
php -r '
    [$path, $arch, $sha] = array_slice($argv, 1);
    $catalog = json_decode(file_get_contents($path), true, 512, JSON_THROW_ON_ERROR);
    $catalog["runtimes"]["darwin-$arch"] = $catalog["runtime"] + [
        "url" => "https://offline-test.invalid/micro.sfx", "sha256" => $sha,
    ];
    file_put_contents($path, json_encode($catalog, JSON_THROW_ON_ERROR | JSON_PRETTY_PRINT));
' "$catalog" "$arch" "$digest"

HOME="$original_home" cmake -S native -B "$work/native" -DCMAKE_OSX_ARCHITECTURES="$arch"
HOME="$original_home" cmake --build "$work/native" --parallel
cli=packages/cli/bin/phpwails
php "$cli" init "$work/demo" --template=vanilla
php "$cli" build "$work/demo" --arch="$arch" --self-contained --offline
bundle="$work/demo/build/Hello.app"
/usr/bin/plutil -lint "$bundle/Contents/Info.plist"
observed=$(python3 -I tests/integration/macos-worker-smoke.py "$bundle" "$arch" "$version" "$extensions")

# A broken self-contained bundle must not silently fall back to PHP.
worker="$bundle/Contents/Resources/runtime/phpwails-worker"
mv "$worker" "$work/saved-worker"
code=0
PHPWAILS_PHP="$(command -v php)" "$bundle/Contents/MacOS/Hello" > "$work/launcher.log" 2>&1 || code=$?
test "$code" -eq 3
grep -q 'Missing or non-executable bundled PHP worker' "$work/launcher.log"
mv "$work/saved-worker" "$worker"

printf 'corrupt' >> "$cache/micro.sfx"
if php "$cli" build "$work/demo" --arch="$arch" --self-contained --offline > "$work/corrupt.log" 2>&1; then
  echo 'Corrupt cached runtime was accepted' >&2
  exit 1
fi
grep -q 'Prebuilt PHP Runtime digest mismatch' "$work/corrupt.log"
test -x "$worker"
php "$cli" init "$work/host-demo" --template=vanilla
php "$cli" build "$work/host-demo" --arch="$arch"
test -r "$work/host-demo/build/Hello.app/Contents/Resources/app.phar"

php -r '
    [$observed, $arch, $name, $sha] = array_slice($argv, 1);
    $data = json_decode($observed, true, 512, JSON_THROW_ON_ERROR);
    echo json_encode($data + ["schemaVersion" => 1, "platform" => "darwin", "arch" => $arch, "sapi" => "micro", "artifact" => ["name" => $name, "sha256" => $sha]], JSON_THROW_ON_ERROR | JSON_PRETTY_PRINT), PHP_EOL;
' "$observed" "$arch" "$artifact" "$digest" > "$assets/runtime-darwin-$arch.json"
