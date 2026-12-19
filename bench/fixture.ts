export function fixture(id: number) {
  const prose =
    "A request moves through the queue while the worker checks the remaining time and keeps a record of the previous response. ";
  const sections = [];
  for (let i = 0; i < 25; i++) {
    sections.push(
      "## Observation " +
        i +
        "\n\n" +
        (prose.repeat(5).trim() + "\n\n").repeat(3) +
        "```typescript cache.ts\nfunction value" +
        i +
        "(key: number) {\n  return Math.min(key, " +
        id +
        ")\n}\n```",
    );
    if (i < 10)
      sections.push(
        "```diff cache.ts\n@@ -1,2 +1,2 @@\n-const id = " +
          i +
          "\n+const id = " +
          (i + 1) +
          "\n```",
      );
  }
  let text = "# Notebook " + id + "\n\n" + sections.join("\n\n");
  const remaining = 10000 - text.split(/\s+/).length;
  if (remaining < 0) throw Error("fixture too long");
  text += "\n\n" + prose.repeat(1000).split(" ").slice(0, remaining).join(" ");
  return text + "\n";
}
