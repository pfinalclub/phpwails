# Building a local macOS application

PhpWails is a framework. The build command creates an application bundle for the user project; it does not create a fixed PhpWails application.

## Current Alpha flow

From the framework repository:

```bash
cmake -S native -B /tmp/phpwails-native-build
cmake --build /tmp/phpwails-native-build
```

Create and package a showcase project:

```bash
php packages/cli/bin/phpwails init my-app --template=vanilla
php packages/cli/bin/phpwails build my-app --platform=darwin --arch=$(uname -m) --package-format=app
open my-app/build/Hello.app
```

### Use the local prebuilt Runtime

With the PHP 8.5.12 macOS x86_64 `micro.sfx` placed at
`packages/build/resources/runtimes/php-8.5.12-darwin-x86_64.micro.sfx`, run:

```bash
php packages/cli/bin/phpwails build my-app --self-contained --offline
```

No custom Catalog, PHP source build, or GitHub token is needed. PhpWails checks
this file against the pinned SHA-256 before combining it with the project PHAR.
It still uses the pinned `spc` as the combiner, so `--offline` needs `spc` in
the existing tool cache. Without `--offline`, PhpWails can fetch the combiner if
needed. The final `.app` needs neither `spc` nor system PHP to run.

The local Micro binary is Git-ignored and is not included in a fresh clone.
Its source is the static-php-cli [PHP 8.5.12 macOS x86_64 Micro archive](https://dl.static-php.dev/v3/php-bin/common/php-8.5.12-1-micro-macos-x86_64.tar.gz).
This entry is x86_64-only. Published Catalog entries can use HTTPS URLs and are
cached by digest; `--build-runtime` remains a separate maintainer/CI path.

### Verify a self-contained build locally

The build machine still needs PHP and a matching native launcher. Select the
architecture of the **PHP process**, not necessarily that of the physical Mac:

```bash
arch=$(php -r 'echo php_uname("m");')
cmake -S native -B /tmp/phpwails-native-"$arch" -DCMAKE_OSX_ARCHITECTURES="$arch"
cmake --build /tmp/phpwails-native-"$arch"
work=$(mktemp -d)
php packages/cli/bin/phpwails init "$work/demo" --template=vanilla
php packages/cli/bin/phpwails build "$work/demo" --arch="$arch" --self-contained --build-runtime
python3 -I tests/integration/macos-worker-smoke.py "$work/demo/build/Hello.app" "$arch" \
  8.5.9 json,phar,openssl,mbstring,curl,sqlite3,pdo_sqlite
```

The smoke test runs the extracted worker without an adjacent `app.phar`, checks
its linked libraries and validates real JSON-RPC responses. For a GUI check,
launch `Hello.app/Contents/MacOS/Hello` from outside the build directory with
`PHPWAILS_PHP=/nonexistent` and click **Greet**. This is separate from testing a
clean macOS machine. The maintainer source build can require network access;
`--offline` only controls the framework's catalog downloads, not `spc` itself.

### Verify and publish Runtime artifacts

Run **Verify or publish PhpWails Runtime** without `release_tag` first. The
workflow builds the pinned PHP profile for both macOS architectures, tests the
exact `micro.sfx` bytes through the normal `--self-contained --offline` path,
and uploads only verified stubs and observed metadata as workflow artifacts.
The pinned tool URL currently points to a mutable upstream nightly: if its
contents change, the build deliberately fails digest verification. Update the
pin from a trusted source rather than disabling verification.

When ready to publish, dispatch with a new tag matching the PHP patch version,
such as `runtime-v0.1.0-php8.5.9`. Only after both jobs pass does the release job
verify both asset hashes and create the GitHub Release. Merge the `runtimes`
entries from its `runtime-catalog-entries.json` into
`packages/build/resources/runtime-catalog.json`; keep the pinned combiner
entries. Then verify a token-free build with an empty cache, followed by an
`--offline` build with the warmed cache. Never replace assets under an existing
Runtime tag.

## Project-owned metadata

The application name, bundle identifier, version, window title, dimensions and future icon/menu declarations belong in the generated project's `phpwails.json`. The framework build pipeline maps them to the platform bundle. Framework source must not contain a specific application's name, menu or business action.

The planned resource boundaries are:

```text
app.icon                 application icon for Finder/Dock/bundle
menu                     project menu model and controlled action IDs
statusItem               optional platform status item/tray model
build.macos              macOS target, icon and signing overrides
```

Menu and status-item support are intentionally marked as roadmap in the Vanilla showcase until their native cross-platform contracts are implemented.

## Bundle layout

```text
<name>.app/Contents/
├── Info.plist
├── MacOS/<name>
└── Resources/
    ├── frontend/
    ├── app.phar                  # host-PHP mode
    ├── runtime/phpwails-worker   # self-contained mode
    ├── launch.json
    └── build-manifest.json
```

The build pipeline stages files before publishing the final `.app`, so a failed attempt does not replace a previous successful artifact. The manifest records the target and SHA-256 digests without embedding local source paths.

## Roadmap

The framework will add, in separate stages:

- project-provided icon conversion helpers (the current builder accepts `.icns`)
- native `NSMenu` customization and controlled menu events
- `NSStatusItem` and other platform tray adapters
- publishing and clean-machine verification of prebuilt Runtime artifacts
- DMG generation
- codesign and notarization hooks
- Windows WebView2 and Linux WebKitGTK packaging
