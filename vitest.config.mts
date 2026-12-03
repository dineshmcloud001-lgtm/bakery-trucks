import { defineConfig } from 'vitest/config';

// Windows quirk: VS Code terminals often start in "d:\…" (lower-case drive letter)
// while Vite normalises paths to "D:/…". With the default worker pool Vitest then
// loads its runner twice and every test file fails with
// "Cannot read properties of undefined (reading 'config')".
// The vmThreads pool doesn't have this problem, so use it only in that case.
const lowerCaseDrive = /^[a-z]:/.test(process.cwd());

export default defineConfig({
  test: {
    include: ['lib/**/*.test.ts', 'app/**/*.test.ts', 'supabase/tests/**/*.test.ts'],
    ...(lowerCaseDrive ? { pool: 'vmThreads' as const } : {}),
  },
});
