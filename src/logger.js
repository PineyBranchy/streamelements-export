const JWT_RE = /eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g;

export function maskJwt(s) {
  if (typeof s !== "string") return s;
  return s.replace(JWT_RE, (m) => `eyJ…${m.slice(-4)}`);
}

function fmt(level, msg) {
  const ts = new Date().toISOString();
  return `[${ts}] ${level} ${maskJwt(msg)}`;
}

export const log = {
  info: (msg) => process.stderr.write(fmt("INFO ", msg) + "\n"),
  warn: (msg) => process.stderr.write(fmt("WARN ", msg) + "\n"),
  error: (msg) => process.stderr.write(fmt("ERROR", msg) + "\n"),
  debug: (msg) => {
    if (process.env.SE_EXPORT_VERBOSE) process.stderr.write(fmt("DEBUG", msg) + "\n");
  },
};
