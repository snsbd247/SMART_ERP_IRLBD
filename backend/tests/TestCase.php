<?php

namespace Tests;

use App\Services\LicenseService;
use Illuminate\Foundation\Testing\TestCase as BaseTestCase;

abstract class TestCase extends BaseTestCase
{
    use CreatesApplication;

    protected function setUp(): void
    {
        // Hard stop BEFORE the app boots: parent::setUp() already runs
        // RefreshDatabase, which wipes whatever database is configured. A cached
        // config (bootstrap/cache/config.php) or a stale environment can point
        // that at the real database, so refuse to go further unless it is sqlite.
        $envDriver = env('DB_CONNECTION');
        if ($envDriver !== 'sqlite') {
            $this->fail(
                "Tests must run on sqlite, but DB_CONNECTION is '{$envDriver}'. "
                .'Run the suite with vendor/bin/phpunit; `php artisan test` does not apply phpunit.xml env.'
            );
        }

        parent::setUp();

        $driver = config('database.default');
        if ($driver !== 'sqlite') {
            $this->fail(
                "Tests must run on sqlite, but the default connection is '{$driver}'. "
                .'Run `php artisan config:clear` and try again.'
            );
        }

        // The test database has no activated license, and the real service
        // would call the central license server. Treat the install as
        // licensed so LicenseGuard / AccountingService don't block every
        // request; a test that exercises licensing can rebind the service.
        $this->app->instance(LicenseService::class, new class($this->app['request']) extends LicenseService {
            public function getEffectiveStatus(): array
            {
                return [
                    'blocked' => false,
                    'status' => 'activated',
                    'message' => null,
                    'expires_at' => null,
                    'activated_at' => null,
                    'last_checked_at' => null,
                ];
            }
        });
    }
}
