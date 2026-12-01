<?php

declare(strict_types=1);

namespace PhpWails\Build\Runtime;

use RuntimeException;

final class StaticPhpBuilder
{
    public function build(string $spc, string $phar, string $output, string $workdir, array $extensions, string $phpVersion): array
    {
        $micro = $this->buildMicro($spc, $workdir, $extensions, $phpVersion);
        return $this->combine($spc, $micro, $phar, $output, $workdir, [
            'phpVersion' => $phpVersion,
            'extensions' => array_values(array_unique([...$extensions, 'json', 'phar'])),
        ]);
    }

    public function buildMicro(string $spc, string $workdir, array $extensions, string $phpVersion): string
    {
        $this->prepare($spc, $workdir);
        if (!preg_match('/\A\d+\.\d+\.\d+\z/', $phpVersion)) {
            throw new RuntimeException('A PHP patch version is required to build the runtime (e.g. 8.5.9).');
        }
        $extensions = array_values(array_unique([...$extensions, 'json', 'phar']));
        $this->run([$spc, 'build:php', implode(',', $extensions), '--build-micro', '--with-micro-fake-cli', '--dl-with-php=' . $phpVersion], $workdir);
        $micro = $workdir . '/buildroot/bin/micro.sfx';
        if (!is_file($micro) || !is_executable($micro)) throw new RuntimeException("static-php-cli did not produce an executable micro.sfx: {$micro}");
        return $micro;
    }

    public function combine(string $spc, string $micro, string $phar, string $output, string $workdir, array $runtimeMetadata = []): array
    {
        $this->prepare($spc, $workdir);
        if (!is_file($micro) || !is_readable($micro)) throw new RuntimeException('micro.sfx Runtime is missing or not readable.');
        if (!is_file($phar)) throw new RuntimeException("PHAR not found: {$phar}");
        $this->run([$spc, 'micro:combine', $phar, '--output=' . $output, '--with-micro=' . $micro], $workdir);
        if (!is_file($output) || !is_executable($output)) throw new RuntimeException("static runtime was not produced: {$output}");
        return ['type' => 'static-php-micro', 'phpVersion' => $runtimeMetadata['phpVersion'] ?? null, 'extensions' => $runtimeMetadata['extensions'] ?? [], 'digest' => hash_file('sha256', $output), 'runtimeDigest' => hash_file('sha256', $micro)];
    }

    private function prepare(string $spc, string $workdir): void
    {
        if (!is_file($spc) || !is_executable($spc)) throw new RuntimeException('static-php-cli executable is missing or not executable.');
        if (!is_dir($workdir) && !mkdir($workdir, 0700, true) && !is_dir($workdir)) throw new RuntimeException("Unable to create runtime work directory: {$workdir}");
    }

    private function run(array $command, string $cwd): void
    {
        $log = tmpfile();
        if ($log === false) throw new RuntimeException('Unable to open a temporary static-php-cli build log.');
        try {
            // Drain neither stream through a pipe: a compiler can fill stderr while stdout is still open.
            $process = proc_open($command, [0 => ['file', '/dev/null', 'r'], 1 => $log, 2 => ['redirect', 1]], $pipes, $cwd);
            if (!is_resource($process)) throw new RuntimeException('Unable to start static-php-cli.');
            $exit = proc_close($process);
            if ($exit !== 0) {
                $size = fstat($log)['size'] ?? 0;
                fseek($log, max(0, $size - 16384));
                $message = trim((string) stream_get_contents($log));
                if (str_contains($message, 'api.github.com') || str_contains($message, '403')) {
                    $message .= "\nCheck GitHub API access or configure a trusted static-php-cli mirror for dependency downloads.";
                }
                throw new RuntimeException("static-php-cli {$command[1]} failed (exit {$exit}).\n{$message}");
            }
        } finally {
            fclose($log);
        }
    }
}
