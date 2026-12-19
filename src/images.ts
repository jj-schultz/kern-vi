import { invoke } from "@tauri-apps/api/core";
import { native } from "./workspace";

// Resolve relative paths against the current file. Rust also enforces the folder boundary.
export function loadImages(block: HTMLElement, root: string, file: string) {
  let alive = true;
  const urls: string[] = [];
  for (const img of block.querySelectorAll<HTMLImageElement>(
    "img[data-local]",
  )) {
    const local = img.dataset.local!;
    img.loading = "lazy";
    if (!native) {
      if (local === "kern-ridges.svg") img.src = "/kern-ridges.svg";
      continue;
    }
    const parts = file.split("/").slice(0, -1);
    let invalid = false;
    for (const component of local.split("/")) {
      if (component === "..") {
        if (!parts.pop()) invalid = true;
      } else if (component !== ".") {
        try {
          parts.push(decodeURIComponent(component));
        } catch {
          invalid = true;
        }
      }
    }
    if (invalid) continue;
    const mime = local.toLowerCase().split(".").at(-1)!;
    const type =
      "image/" + (mime === "svg" ? "svg+xml" : mime === "jpg" ? "jpeg" : mime);
    void invoke<ArrayBuffer>("image", { root, name: parts.join("/") })
      .then((data) => {
        if (!alive) return;
        const url = URL.createObjectURL(new Blob([data], { type }));
        urls.push(url);
        img.src = url;
      })
      .catch(() => {
        img.title = "Image unavailable";
      });
  }
  return () => {
    alive = false;
    urls.forEach((url) => URL.revokeObjectURL(url));
  };
}
