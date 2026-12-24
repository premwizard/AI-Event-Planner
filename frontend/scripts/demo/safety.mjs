/** Keeps the demo on this machine. */

const LOOPBACK = ["localhost", "127.0.0.1", "[::1]"];

export function isLoopback(address) {
  return URL.canParse(address) && LOOPBACK.includes(new URL(address).hostname);
}

export function readPort(env, name, fallback) {
  const port = Number(env[name] ?? fallback);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) {
    throw new Error(`${name} must be a port between 1024 and 65535`);
  }
  return port;
}
