<?php

declare(strict_types=1);

use PhpWails\Runtime\Attribute\Export;

final class App
{
    #[Export]
    public function greet(string $name = 'World'): string
    {
        return 'Hello, ' . self::normalizeName($name) . '!';
    }

    #[Export]
    public function frameworkInfo(): array
    {
        return [
            'name' => 'PhpWails',
            'php' => PHP_VERSION,
            'extensions' => get_loaded_extensions(),
            'protocol' => 'JSON-RPC 2.0 over native WebView messaging',
            'platform' => PHP_OS_FAMILY,
        ];
    }

    #[Export]
    public function validateName(string $name): array
    {
        $name = self::normalizeName($name);
        return ['valid' => $name !== '', 'message' => $name === '' ? 'Name is required.' : "Input accepted: {$name}"];
    }

    private static function normalizeName(string $name): string
    {
        $name = trim($name);
        return preg_replace('/\A[\s\p{Z}]+|[\s\p{Z}]+\z/u', '', $name) ?? $name;
    }
}
