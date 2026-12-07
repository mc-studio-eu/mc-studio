export type PortalProposal = { id: string; title: string; url: string; revision: number; createdAt?: string; updatedAt: string }

/** Accept Figma document links only, and always build the iframe on Figma's embed origin. */
export function proposalFigmaUrls(value: unknown): { url: string; embedUrl: string } | null {
 if (typeof value !== 'string' || value.trim().length > 2000) return null
 try {
  const source = new URL(value.trim())
  if (source.protocol !== 'https:' || !['figma.com', 'www.figma.com'].includes(source.hostname) || source.port || source.username || source.password) return null
  const match = source.pathname.match(/^\/(design|file|proto|board|slides|deck)\/([a-zA-Z0-9]+)(?:\/[^/]*)?\/?$/)
  if (!match) return null
  source.hostname = 'www.figma.com'
  const embed = new URL(source)
  embed.hostname = 'embed.figma.com'
  if (match[1] === 'file') embed.pathname = embed.pathname.replace(/^\/file\//, '/design/')
  embed.searchParams.set('embed-host', 'mc-studio')
  return { url: source.href, embedUrl: embed.href }
 } catch { return null }
}
