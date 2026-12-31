import { openDB } from 'idb'
import type { DiscussionEvent, DiscussionEventDraft, Project, ProjectTemplate, Topic } from '@/types'
import { createRoundEventDrafts } from '@/lib/discussion'
import { sortProjects } from '@/lib/projects'

const database = openDB('aibs-workspace', 5, {
  async upgrade(db, _oldVersion, _newVersion, transaction) {
    if (!db.objectStoreNames.contains('topics')) db.createObjectStore('topics', { keyPath: 'id' })
    if (!db.objectStoreNames.contains('projects')) db.createObjectStore('projects', { keyPath: 'id' })
    if (!db.objectStoreNames.contains('templates')) db.createObjectStore('templates', { keyPath: 'id' })
    if (!db.objectStoreNames.contains('events')) {
      const events = db.createObjectStore('events', { keyPath: 'id' })
      events.createIndex('by-topic', 'topicId')
      events.createIndex('by-round', 'roundId')
    }
    const events = transaction.objectStore('events')
    let cursor = await events.openCursor()
    while (cursor) {
      if (cursor.value.actorType === 'user' && cursor.value.seatCode !== 'I') {
        cursor.value.seatCode = 'I'
        await cursor.update(cursor.value)
      }
      cursor = await cursor.continue()
    }
  },
})

export async function listTopics(): Promise<Topic[]> {
  const topics = await (await database).getAll('topics') as Topic[]
  return topics.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
}

export async function putTopic(topic: Topic): Promise<void> {
  await (await database).put('topics', topic)
}

export async function removeTopic(id: string): Promise<void> {
  const db = await database
  const tx = db.transaction(['topics', 'events'], 'readwrite')
  const eventIds = await tx.objectStore('events').index('by-topic').getAllKeys(id)
  await Promise.all(eventIds.map((eventId) => tx.objectStore('events').delete(eventId)))
  await tx.objectStore('topics').delete(id)
  await tx.done
}

export async function removeRoundEvents(roundId: string): Promise<void> {
  const db = await database
  const tx = db.transaction('events', 'readwrite')
  const eventIds = await tx.objectStore('events').index('by-round').getAllKeys(roundId)
  await Promise.all(eventIds.map((eventId) => tx.objectStore('events').delete(eventId)))
  await tx.done
}

export async function removeDiscussionEvent(eventId: string): Promise<void> {
  await (await database).delete('events', eventId)
}

export async function clearTopics(): Promise<void> {
  const db = await database
  const tx = db.transaction(['topics', 'events'], 'readwrite')
  await tx.objectStore('topics').clear()
  await tx.objectStore('events').clear()
  await tx.done
}

export async function listProjects(): Promise<Project[]> {
  const projects = await (await database).getAll('projects') as Project[]
  return sortProjects(projects)
}

export async function putProject(project: Project): Promise<void> {
  await (await database).put('projects', project)
}

export async function removeProject(id: string): Promise<void> {
  const db = await database
  const tx = db.transaction(['projects', 'topics', 'events'], 'readwrite')
  const topics = await tx.objectStore('topics').getAll() as Topic[]
  const topicIds = topics.filter((topic) => topic.projectId === id).map((topic) => topic.id)
  for (const topicId of topicIds) {
    const eventIds = await tx.objectStore('events').index('by-topic').getAllKeys(topicId)
    await Promise.all(eventIds.map((eventId) => tx.objectStore('events').delete(eventId)))
    await tx.objectStore('topics').delete(topicId)
  }
  await tx.objectStore('projects').delete(id)
  await tx.done
}

export async function clearProjects(): Promise<void> {
  await (await database).clear('projects')
}

export async function listCustomTemplates(): Promise<ProjectTemplate[]> {
  const templates = await (await database).getAll('templates') as ProjectTemplate[]
  return templates.sort((a, b) => a.createdAt.localeCompare(b.createdAt))
}

export async function putCustomTemplate(template: ProjectTemplate): Promise<void> {
  await (await database).put('templates', { ...template, builtIn: false })
}

export async function removeCustomTemplate(id: string): Promise<void> {
  await (await database).delete('templates', id)
}

export async function listDiscussionEvents(topicId: string): Promise<DiscussionEvent[]> {
  const events = await (await database).getAllFromIndex('events', 'by-topic', topicId) as DiscussionEvent[]
  return events.sort((a, b) => a.seq - b.seq)
}

export async function listAllDiscussionEvents(): Promise<DiscussionEvent[]> {
  const events = await (await database).getAll('events') as DiscussionEvent[]
  return events.sort((a, b) => a.topicId.localeCompare(b.topicId) || a.seq - b.seq)
}

export async function appendDiscussionEvents(topicId: string, drafts: DiscussionEventDraft[]): Promise<DiscussionEvent[]> {
  if (!drafts.length) return listDiscussionEvents(topicId)
  const db = await database
  const tx = db.transaction('events', 'readwrite')
  const store = tx.objectStore('events')
  const existing = await store.index('by-topic').getAll(topicId) as DiscussionEvent[]
  const existingById = new Map(existing.map((event) => [event.id, event]))
  let seq = existing.reduce((max, event) => Math.max(max, event.seq), 0)
  for (const draft of drafts) {
    const current = existingById.get(draft.id)
    if (current) {
      const updated = { ...current, ...draft, topicId, seq: current.seq } satisfies DiscussionEvent
      await store.put(updated)
      existingById.set(draft.id, updated)
      continue
    }
    seq += 1
    const appended = { ...draft, topicId, seq } satisfies DiscussionEvent
    await store.put(appended)
    existingById.set(draft.id, appended)
  }
  await tx.done
  return listDiscussionEvents(topicId)
}

export async function syncRoundEvents(topic: Topic, contextVersion = 0): Promise<DiscussionEvent[]> {
  const drafts = topic.rounds.flatMap((round) => createRoundEventDrafts(topic, round, contextVersion))
  return appendDiscussionEvents(topic.id, drafts)
}
