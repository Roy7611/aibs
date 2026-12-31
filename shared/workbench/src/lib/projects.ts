import type { Project } from '@/types'

export function sortProjects(projects: Project[]): Project[] {
  return [...projects].sort((a, b) => {
    if (!!a.archivedAt !== !!b.archivedAt) return a.archivedAt ? 1 : -1
    if (!!a.pinnedAt !== !!b.pinnedAt) return a.pinnedAt ? -1 : 1
    if (a.pinnedAt && b.pinnedAt) return b.pinnedAt.localeCompare(a.pinnedAt)
    return a.createdAt.localeCompare(b.createdAt)
  })
}
