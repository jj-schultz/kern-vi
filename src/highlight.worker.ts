import { createHighlighterCore } from "@shikijs/core";
import { createJavaScriptRegexEngine } from "@shikijs/engine-javascript";
import light from "@shikijs/themes/github-light";
import dark from "@shikijs/themes/github-dark";
const core = createHighlighterCore({
  engine: createJavaScriptRegexEngine({ forgiving: true }),
  themes: [light, dark],
  langs: [],
});
self.onmessage = async ({ data: { id, code, lang, grammar } }) => {
  try {
    const highlighter = await core;
    if (!highlighter.getLoadedLanguages().includes(lang))
      await highlighter.loadLanguage(grammar);
    const { tokens } = highlighter.codeToTokens(code, {
      lang,
      themes: { light: "github-light", dark: "github-dark" },
    });
    const lines = tokens.map((row) =>
      row
        .map((t) => {
          const text = t.content
            .replaceAll("&", "&amp;")
            .replaceAll("<", "&lt;")
            .replaceAll(">", "&gt;");
          return (
            '<span style="--day:' +
            (t.color || t.htmlStyle?.color) +
            ";--night:" +
            t.htmlStyle?.["--shiki-dark"] +
            '">' +
            text +
            "</span>"
          );
        })
        .join(""),
    );
    postMessage({ id, lines });
  } catch {
    postMessage({ id });
  }
};
