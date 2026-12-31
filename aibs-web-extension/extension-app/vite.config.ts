import path from 'node:path'
import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"
import { inspectAttr } from 'kimi-plugin-inspect-react'
import { sharedDependencyAliases } from '../shared/vitePlugin'

// https://vite.dev/config/
export default defineConfig({
  base: './',
  plugins: [inspectAttr(), react()],
  server: {
    port: 3000,
  },
  resolve: {
    alias: [
      { find: '@', replacement: path.resolve(__dirname, 'src') },
      ...sharedDependencyAliases(__dirname).filter((alias) => alias.find !== '@'),
    ],
  },
});
