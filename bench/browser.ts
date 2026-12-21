// Test-only documents; the application does not ship starter content.
export const article =
  "# Article\n\nA document for checking syntax highlighting and publishing.\n\n" +
  "## Code\n\n```typescript clamp.ts\nexport function clamp(value: number): number {\n  return Math.min(100, Math.max(0, value));\n}\n```\n\n" +
  "## Changes\n\n```diff clamp.ts\n@@ -1 +1 @@\n-const limit = 50;\n+const limit = 100;\n```\n";

export const plan =
  "# Plan\n\n## Baseline\n\n- [x] Record the initial result.\n- [ ] Compare another run.\n\n" +
  "Measure the input path and keep a record of every observation. ".repeat(12) +
  "\n\n## Implementation\n\n- [ ] Apply the change.\n- [ ] Check the result.\n\n" +
  "Keep each change small enough to review independently. ".repeat(12) +
  "\n\n## Verification\n\n- [ ] Repeat the measurement.\n";
