const storefrontHosts = new Set(['mc-studio.eu', 'www.mc-studio.eu'])

export function portalOrigin(url: URL) {
  return storefrontHosts.has(url.hostname) ? 'https://app.mc-studio.eu' : url.origin
}
