export type MapMode = "normal" | "visual" | "insert";
export interface ViConfig {
  tabstop: number;
  shiftwidth: number;
  expandtab: boolean;
  ignorecase: boolean;
  smartcase: boolean;
  maps: Record<MapMode, Map<string, string[]>>;
  skipped: number[];
  applied: number;
}

const named = new Map([
  ["esc", "Escape"],
  ["cr", "Enter"],
  ["return", "Enter"],
  ["space", " "],
  ["tab", "Tab"],
  ["bs", "Backspace"],
  ["lt", "<"],
  ["leader", "\\"],
  ["left", "ArrowLeft"],
  ["right", "ArrowRight"],
  ["up", "ArrowUp"],
  ["down", "ArrowDown"],
]);

function keys(value: string) {
  const out: string[] = [];
  for (const part of value.match(/<[^>]*>|./gu) ?? []) {
    const key = part.startsWith("<")
      ? named.get(part.slice(1, -1).toLowerCase())
      : part;
    if (!key) return;
    out.push(key);
  }
  return out;
}

function setting(config: ViConfig, option: string) {
  const toggle = /^(no)?(ic|ignorecase|scs|smartcase|et|expandtab)$/.exec(
    option,
  );
  if (toggle) {
    const name = toggle[2];
    if (name === "ic" || name === "ignorecase") config.ignorecase = !toggle[1];
    else if (name === "scs" || name === "smartcase")
      config.smartcase = !toggle[1];
    else config.expandtab = !toggle[1];
    return true;
  }
  const width = /^(ts|tabstop|sw|shiftwidth)=(\d+)$/.exec(option);
  if (!width || Number(width[2]) > 32) return false;
  if (width[1] === "ts" || width[1] === "tabstop") {
    if (!Number(width[2])) return false;
    config.tabstop = Number(width[2]);
  } else config.shiftwidth = Number(width[2]);
  return true;
}

function mapping(config: ViConfig, line: string) {
  const match = /^([nivx])noremap\s+(?:<silent>\s+)?(\S+)\s+(.+)$/i.exec(line);
  if (!match || !match[2] || !match[3] || match[3].includes(":")) return false;
  const lhs = keys(match[2]);
  const rhs = keys(match[3]);
  if (
    !lhs?.length ||
    lhs.length > 12 ||
    lhs.some((k) => k.length !== 1) ||
    !rhs?.length ||
    rhs.length > 128
  )
    return false;
  const mode = match[1]?.toLowerCase();
  const table =
    mode === "i"
      ? config.maps.insert
      : mode === "n"
        ? config.maps.normal
        : config.maps.visual;
  table.set(lhs.join(""), rhs);
  return true;
}

// Accept a small declarative subset. Never source a file or evaluate expressions.
export function parseVimrc(source = ""): ViConfig {
  const config: ViConfig = {
    tabstop: 2,
    shiftwidth: 0,
    expandtab: true,
    ignorecase: true,
    smartcase: false,
    maps: { normal: new Map(), insert: new Map(), visual: new Map() },
    skipped: [],
    applied: 0,
  };
  let depth = 0;
  for (const [i, raw] of source.split(/\r?\n/).entries()) {
    const line = raw.trim().replace(/^:\s*/, "");
    if (!line || line.startsWith('"')) continue;
    if (
      /^(if|for|while|try|fu(?:nction)?!?|def!?)\s/.test(line) ||
      line === "try"
    )
      depth++;
    if (depth || line.includes("|") || line.length > 512) {
      if (depth && /^end(if|for|while|try|f(?:unction)?|def)\b/.test(line))
        depth--;
      config.skipped.push(i + 1);
      continue;
    }
    if (/^set\s+/.test(line)) {
      const options = line
        .replace(/\s+".*$/, "")
        .split(/\s+/)
        .slice(1);
      const applied = options.filter((opt) => setting(config, opt)).length;
      config.applied += applied;
      if (!applied || applied !== options.length) config.skipped.push(i + 1);
    } else if (mapping(config, line)) config.applied++;
    else config.skipped.push(i + 1);
  }
  return config;
}
