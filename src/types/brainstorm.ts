export type ParticipantKind = 'human' | 'ai'

export interface Participant {
  id: string
  name: string
  role: string
  kind: ParticipantKind
}

export interface BrainstormMessage {
  id: string
  senderId: string
  senderName: string
  kind: ParticipantKind | 'system'
  text: string
  createdAt: string
}

export interface Conclusion {
  options: string[]
  tensions: string[]
  actions: string[]
}

export interface BrainstormRoom {
  id: string
  topic: string
  context: string
  hostId: string
  hostName: string
  createdAt: string
  participants: Participant[]
  messages: BrainstormMessage[]
  round: number
  decisionStatus: 'pending' | 'decided'
  conclusion: Conclusion | null
}
