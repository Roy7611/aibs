import { BriefcaseBusiness, FileText, FlaskConical, GraduationCap, Lightbulb, PackageSearch, Presentation } from 'lucide-react'
import type { ProjectTemplateIcon as ProjectTemplateIconName } from '@/types'

const ICONS = {
  briefcase: BriefcaseBusiness,
  graduation: GraduationCap,
  flask: FlaskConical,
  product: PackageSearch,
  presentation: Presentation,
  lightbulb: Lightbulb,
  file: FileText,
}

export function ProjectTemplateIcon({ name, size = 18 }: { name: ProjectTemplateIconName; size?: number }) {
  const Icon = ICONS[name] || FileText
  return <Icon size={size} aria-hidden="true" />
}
