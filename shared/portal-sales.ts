export const salesStages = {
  network: 'Réseau',
  new: 'Nouveau',
  qualified: 'Qualifié',
  proposal: 'Proposition',
  negotiation: 'Négociation',
  won: 'Gagné',
  lost: 'Perdu'
} as const

export type SalesStage = keyof typeof salesStages

/** Dates are calendar days in Europe/Paris; an absent next action date is ''. */
export interface SalesQuote {
  id: string
  source: 'portal' | 'crm'
  versionId?: string
  reference: string
  title: string
  company: string
  amountCents: number
  issuedOn: string
  signedOn: string | null
  projectId: string | null
  opportunityId: string | null
}

export interface SalesOpportunity {
  id: string
  title: string
  company: string
  contact: string
  source: string
  stage: SalesStage
  amountCents: number
  nextAction: string
  nextActionDate: string
  createdOn: string
}

export interface SalesSnapshot {
  today: string
  quotes: SalesQuote[]
  // One entry per public submission, including repeat requests from the same contact.
  contacts: { id: string; createdOn: string }[]
  opportunities: SalesOpportunity[]
}
