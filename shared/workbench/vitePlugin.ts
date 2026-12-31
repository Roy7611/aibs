import fs from 'node:fs'
import path from 'node:path'

interface DependencyAlias {
  find: string
  replacement: string
}

/** Keep development and production on the same application-local dependencies. */
export function dependencyAliases(projectRoot: string): DependencyAlias[] {
  const manifest = JSON.parse(fs.readFileSync(path.join(projectRoot, 'package.json'), 'utf8')) as {
    dependencies?: Record<string, string>
  }
  return Object.keys(manifest.dependencies || {}).map((dependency) => ({
    find: dependency,
    replacement: path.join(projectRoot, 'node_modules', dependency),
  }))
}
