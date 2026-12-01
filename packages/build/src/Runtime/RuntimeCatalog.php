<?php

declare(strict_types=1);

namespace PhpWails\Build\Runtime;

use RuntimeException;

final class RuntimeCatalog
{
    public function __construct(private readonly array $catalog, private readonly ?string $directory = null) {}

    public static function fromFile(string $path): self
    {
        if (!is_file($path)) throw new RuntimeException("Runtime catalog not found: {$path}");
        $data = json_decode((string) file_get_contents($path), true, 64, JSON_THROW_ON_ERROR);
        if (!is_array($data)) throw new RuntimeException('Invalid runtime catalog.');
        if (isset($data['artifacts']) && !is_array($data['artifacts'])) throw new RuntimeException('Invalid tool artifact catalog.');
        if (isset($data['runtimes']) && !is_array($data['runtimes'])) throw new RuntimeException('Invalid prebuilt runtime catalog.');
        return new self($data, dirname(realpath($path) ?: $path));
    }

    public function defaultProfile(): array
    {
        $profile = $this->catalog['runtime'] ?? null;
        if (!is_array($profile) || !is_string($profile['phpVersion'] ?? null) || !is_array($profile['extensions'] ?? null)) {
            throw new RuntimeException('Runtime catalog has no default build profile.');
        }
        return $profile;
    }

    public function artifact(string $platform, string $arch): array
    {
        $key = $platform . '-' . $arch;
        $entry = $this->catalog['artifacts'][$key] ?? null;
        if (!is_array($entry) || !isset($entry['sha256'], $entry['url'])) throw new RuntimeException("No pinned static-php-cli artifact for {$key}.");
        return $entry + ['key' => $key, 'channel' => $this->catalog['toolChannel'] ?? 'unknown', 'provider' => $this->catalog['provider'] ?? 'unknown'];
    }

    public function runtime(string $platform, string $arch): array
    {
        $key = $platform . '-' . $arch;
        $entry = $this->catalog['runtimes'][$key] ?? null;
        if ($entry === null) throw new RuntimeException("No prebuilt PHP Runtime is published for {$key}.");
        if (!is_array($entry) || !is_string($entry['sha256'] ?? null) || !preg_match('/\A[a-f0-9]{64}\z/', $entry['sha256'])) {
            throw new RuntimeException("Invalid prebuilt PHP Runtime digest for {$key}.");
        }
        $url = $entry['url'] ?? null;
        $localFile = $entry['localFile'] ?? null;
        if (($url === null && $localFile === null) ||
            ($url !== null && (!is_string($url) || !str_starts_with($url, 'https://'))) ||
            ($localFile !== null && (!is_string($localFile) || !preg_match('~\Aruntimes/[a-zA-Z0-9._-]+\.sfx\z~', $localFile)))) {
            throw new RuntimeException("Invalid prebuilt PHP Runtime location for {$key}.");
        }
        return $entry + ['key' => $key, 'provider' => $this->catalog['provider'] ?? 'unknown'];
    }

    public function localRuntimePath(array $entry): ?string
    {
        if (!isset($entry['localFile'])) return null;
        if ($this->directory === null) throw new RuntimeException('Local PHP Runtime needs a file-backed catalog.');
        return $this->directory . '/' . $entry['localFile'];
    }

    public function verifyRuntime(string $path, string $platform, string $arch): array
    {
        $entry = $this->runtime($platform, $arch);
        $actual = hash_file('sha256', $path);
        if ($actual === false || !hash_equals($entry['sha256'], $actual)) {
            throw new RuntimeException("Prebuilt PHP Runtime digest mismatch for {$platform}-{$arch}: expected {$entry['sha256']}, got {$actual}");
        }
        return ['provider' => $entry['provider'], 'sha256' => $actual, 'phpVersion' => $entry['phpVersion'] ?? null, 'extensions' => $entry['extensions'] ?? []]
            + array_intersect_key($entry, ['url' => true, 'localFile' => true]);
    }

    public function verifySpc(string $path, string $platform, string $arch): array
    {
        $entry = $this->artifact($platform, $arch);
        $actual = hash_file('sha256', $path);
        if (!hash_equals(strtolower((string) $entry['sha256']), strtolower($actual))) throw new RuntimeException("static-php-cli digest mismatch for {$platform}-{$arch}: expected {$entry['sha256']}, got {$actual}");
        return ['provider' => $entry['provider'], 'channel' => $entry['channel'], 'sha256' => $actual, 'url' => $entry['url']];
    }
}
