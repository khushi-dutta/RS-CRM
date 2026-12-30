'use strict';

const env = process.env;
const configured = value => Boolean(value && !/^REPLACE(?:_|$)/.test(value));
const migration = process.argv[2] === 'migrate';
const role = migration ? 'rscrm_migrate' : 'rscrm_runtime';

function matchesConnection(value, protocol, host, user, pathname) {
  try {
    const url = new URL(value);
    return url.protocol === protocol && url.hostname === host && url.username === user
      && url.pathname === pathname && configured(decodeURIComponent(url.password));
  } catch {
    return false;
  }
}

function exactHttpsOrigin(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.origin === value;
  } catch {
    return false;
  }
}

const errors = [];
if (!matchesConnection(env.DATABASE_URL, 'postgresql:', 'postgres', role, '/rscrm_staging')) errors.push('DATABASE_URL');

if (!migration) {
  if (!matchesConnection(env.REDIS_URL, 'redis:', 'redis', 'rscrm_stage', '')) errors.push('REDIS_URL');
  if (!exactHttpsOrigin(env.FRONTEND_URL) || env.FRONTEND_URL !== env.BACKEND_URL) errors.push('FRONTEND_URL/BACKEND_URL');
  if (!configured(env.JWT_SECRET) || env.JWT_SECRET.length < 32) errors.push('JWT_SECRET');
  if (!configured(env.JWT_REFRESH_SECRET) || env.JWT_REFRESH_SECRET.length < 32 || env.JWT_SECRET === env.JWT_REFRESH_SECRET)
    errors.push('JWT_REFRESH_SECRET');
}

if (errors.length) {
  console.error('Staging startup refused. Check these settings:', errors.join(', '));
  process.exitCode = 1;
}
