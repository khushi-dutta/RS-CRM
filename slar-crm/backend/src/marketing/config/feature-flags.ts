import { failure } from '../utils/errors';

export function marketingFlags(env: NodeJS.ProcessEnv = process.env) {
  const enabled = env.MARKETING_ENABLED === 'true';
  const switches = [env.MARKETING_EMAIL_ENABLED, env.MARKETING_SOCIAL_ENABLED, env.MARKETING_AI_ENABLED];
  const valid = switches.every(value => value === undefined || value === 'true' || value === 'false');
  return {
    enabled,
    dryRun: !enabled || !valid || env.MARKETING_DRY_RUN !== 'false',
    requested: {
      email: enabled && switches[0] === 'true',
      social: enabled && switches[1] === 'true',
      ai: enabled && switches[2] === 'true',
    },
    // Configuration does not imply implementation or authorization.
    available: { email: false, social: false, ai: false },
  };
}

export function requireEnabled() {
  if (!marketingFlags().enabled) throw failure('MARKETING_DISABLED');
}
