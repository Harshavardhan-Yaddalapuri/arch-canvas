export function moduleId(dir: string): string {
  return `module:${dir}`;
}

export function routeId(method: string, path: string): string {
  return `route:${method.toUpperCase()} ${path}`;
}

export function storeId(name: string): string {
  return `store:${name}`;
}

export function externalId(host: string): string {
  return `external:${host}`;
}

export function queueId(name: string): string {
  return `queue:${name}`;
}

export function packageId(name: string): string {
  return `package:${name}`;
}

export function edgeId(kind: string, from: string, to: string): string {
  return `edge:${kind}:${from}->${to}`;
}

export function moduleDir(path: string): string {
  const norm = path.replaceAll("\\", "/");
  const idx = norm.lastIndexOf("/");
  if (idx === -1) return ".";
  return norm.slice(0, idx);
}
