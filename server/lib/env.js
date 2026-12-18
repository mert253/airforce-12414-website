// Server configuration from the env object the caller passes in: the Node adapter passes the
// process environment, an edge runtime its bindings. It never reads the environment itself.
import { HttpError } from './http.js';

const REQUIRED = {
  supabaseUrl: 'SUPABASE_URL',
  publishableKey: 'SUPABASE_PUBLISHABLE_KEY',
  secretKey: 'SUPABASE_SECRET_KEY',
  publicSiteUrl: 'PUBLIC_SITE_URL',
};

const value = (env, name) => {
  const raw = env && typeof env === 'object' ? env[name] : undefined;
  return typeof raw === 'string' && raw.trim() ? raw.trim() : null;
};

export function serverEnv(env) {
  const config = {};
  for (const [key, name] of Object.entries(REQUIRED)) {
    const found = value(env, name);
    // The message names nothing and shows no value: it reaches the client as-is.
    if (!found) throw new HttpError(500, 'server_misconfigured', 'Sunucu yapılandırması eksik.');
    config[key] = found;
  }
  return {
    supabaseUrl: config.supabaseUrl,
    publishableKey: config.publishableKey,
    secretKey: config.secretKey,
    deployHookUrl: value(env, 'DEPLOY_HOOK_URL'),
    publicSiteUrl: config.publicSiteUrl.replace(/\/+$/, ''),
  };
}
