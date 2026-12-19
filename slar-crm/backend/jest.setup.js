// Runs before every test file, so that a test can never reach real data or a real outside service.
const fs = require('fs');
const path = require('path');
const dotenv = require('dotenv');

// Every name in .env gets a dummy value. The app's own loading of .env does not replace a value that is already set.
let names = [];
try {
  names = Object.keys(dotenv.parse(fs.readFileSync(path.join(__dirname, '.env'))));
} catch {
  // No .env: nothing to protect from
}
for (const name of names) process.env[name] = 'test';

process.env.JWT_SECRET = 'test-jwt-secret';
process.env.JWT_REFRESH_SECRET = 'test-jwt-refresh-secret';
process.env.FRONTEND_URL = 'http://localhost:5173';
process.env.BACKEND_URL = 'http://localhost:4000';
process.env.DISABLE_REDIS = 'true';
process.env.REDIS_URL = 'redis://127.0.0.1:1';
process.env.PORT = '0';

// Tests that need a database run only against one named for it, on this computer. They delete what they find.
const testDatabase = process.env.TEST_DATABASE_URL;
if (testDatabase) {
  const { hostname, pathname } = new URL(testDatabase);
  if (!['localhost', '127.0.0.1', '[::1]'].includes(hostname) || !/test/i.test(pathname)) {
    throw new Error('TEST_DATABASE_URL must be a database on this computer with "test" in its name');
  }
}
process.env.DATABASE_URL = testDatabase || 'postgresql://nobody@127.0.0.1:1/no_test_database';
