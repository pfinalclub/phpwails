<?php

declare(strict_types=1);

use PhpWails\Build\Runtime\RuntimeCatalog;
use PhpWails\Build\Runtime\RuntimeDownloader;
use PhpWails\Build\Runtime\StaticPhpBuilder;

require_once __DIR__ . '/../src/Runtime/RuntimeCatalog.php';
require_once __DIR__ . '/../src/Runtime/RuntimeDownloader.php';
require_once __DIR__ . '/../src/Runtime/StaticPhpBuilder.php';

if ($argc !== 2 || PHP_OS_FAMILY !== 'Darwin') {
    fwrite(STDERR, "Usage on macOS: php build-micro.php <new-work-directory>\n");
    exit(2);
}

try {
    $catalog = RuntimeCatalog::fromFile(__DIR__ . '/../resources/runtime-catalog.json');
    $profile = $catalog->defaultProfile();
    $work = $argv[1];
    if (!mkdir($work, 0700, true) || ($work = realpath($work)) === false) {
        throw new RuntimeException('Use a new directory for the Micro source build.');
    }
    $tool = (new RuntimeDownloader($catalog))->resolve('darwin', php_uname('m'), getenv('PHPWAILS_SPC') ?: null);
    $path = (new StaticPhpBuilder())->buildMicro($tool['path'], $work, $profile['extensions'], $profile['phpVersion']);
    echo $path, PHP_EOL;
} catch (Throwable $error) {
    fwrite(STDERR, "Runtime build failed: {$error->getMessage()}\n");
    exit(3);
}
