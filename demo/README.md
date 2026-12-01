# Hello · PhpWails Vanilla

用一页原生 HTML、CSS、JavaScript 演示真实的 PHP 桌面调用，不需要 Node.js、npm、CDN 或本地 HTTP 服务。

打开应用后，把名字改成自己的，按 Enter 发送问候；把名字清空再试一次，可以看到 **PHP 校验失败** 和 **连接失败** 是两回事。右侧运行时区域显示 Worker 实际报告的 PHP 版本、平台和扩展。

## 在 macOS 上启动

以下命令从 **PhpWails 框架仓库根目录**执行。需要 PHP 8.2+、CMake 和 Xcode 命令行工具。原生 Launcher 的架构须与执行 CLI 的 PHP 进程一致；Apple Silicon 上运行 x86_64 PHP 时，不能用 `uname -m` 代替。

```bash
arch=$(php -r 'echo php_uname("m");')
cmake -S native -B "/tmp/phpwails-native-$arch" -DCMAKE_OSX_ARCHITECTURES="$arch"
cmake --build "/tmp/phpwails-native-$arch"

# 已有项目时跳过 init；把 my-app 替换成你的目录
php packages/cli/bin/phpwails init my-app --template=vanilla
php packages/cli/bin/phpwails dev my-app
```

`dev` 和 `build` 都会生成 `frontend/phpwails/` 下的 JavaScript、TypeScript 声明和方法清单。不必提前运行 `bindings`。只想检查项目配置和生成绑定时，可以运行 `php packages/cli/bin/phpwails dev my-app --no-window`；它不验证窗口是否能打开。

## 改成自己的项目

| 文件 | 从这里改 |
| --- | --- |
| `App.php` | PHP 业务逻辑；带 `#[Export]` 的公开方法供前端调用。 |
| `frontend/index.html` / `styles.css` | 页面布局、颜色和文案。 |
| `frontend/main.js` | 连接界面与生成的 `App.*` 绑定，例如先调用 `App.validateName` 再调用 `App.greet`。 |
| `phpwails.json` / `assets/AppIcon.icns` | 打包应用的名称、标识符、窗口配置和图标。 |

生成的绑定不要手改。直接在普通浏览器打开 HTML 可以预览页面，但没有原生 Bridge，不会执行 PHP。不要从页面显示的 PHP 版本推断应用是否打包了 Runtime，以实际构建模式为准。

## 打包成 macOS `.app`

```bash
# 普通 .app：包内有 app.phar，运行时仍需要宿主机 PHP
php packages/cli/bin/phpwails build my-app

# 离线自包含 .app：需要匹配的预构建 Micro 和已缓存的 spc
php packages/cli/bin/phpwails build my-app --self-contained --offline
```

两个命令默认生成 `my-app/build/Hello.app`；后一次成功构建会替换前一次产物。用 `open my-app/build/Hello.app` 打开。

- **普通 `.app`**：Launcher 启动机器上的 PHP，执行 `Contents/Resources/app.phar`。
- **自包含 `.app`**：PHP Micro 和应用 PHAR 合为 `Contents/Resources/runtime/phpwails-worker`；运行应用不需要系统 PHP 或 `spc`。构建阶段仍需 PHP、原生 Launcher 和打包工具。在准备了本地 PHP 8.5.12 Micro 的工作区里，该 Runtime 仅适用于 x86_64，并不会随模板或 Git 克隆自动安装。Runtime 准备方式见框架的 `docs/building.md`。

本模板演示 macOS 的基本窗口、默认菜单、项目图标和前后端通信。项目自定义菜单、托盘、开发者签名与公证、Windows/Linux 打包不属于这个演示已验证的能力。
