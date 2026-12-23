/** The original's own tests (vitest), run against the core and the page as they are used here. */
import { defineConfig } from 'vitest/config'

export default defineConfig({ test: { include: ['tests/**/*.spec.ts?(x)'], environment: 'node', setupFiles: ['tests/setup.ts'] } })
