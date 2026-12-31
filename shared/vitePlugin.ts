import fs from 'node:fs'
import path from 'node:path'

interface SharedAlias {
  find: string
  replacement: string
}

/** Keep development and production on the same application-local dependencies. */
export function sharedDependencyAliases(projectRoot: string): SharedAlias[] {
  const manifest = JSON.parse(fs.readFileSync(path.join(projectRoot, 'package.json'), 'utf8')) as {
    dependencies?: Record<string, string>
  }
  return [
    { find: '@', replacement: path.resolve(projectRoot, '../shared/src') },
    ...Object.keys(manifest.dependencies || {}).map((dependency) => ({
      find: dependency,
      replacement: path.join(projectRoot, 'node_modules', dependency),
    })),
  ]
}
