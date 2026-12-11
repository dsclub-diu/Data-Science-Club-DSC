import { Marked, type Tokens } from "marked";

/**
 * Markdown → HTML for announcements and bulk email. Isomorphic (the composer
 * previews with the same function). Safe by construction: raw HTML in the
 * source is escaped, and links/images must be http(s) (links may be mailto).
 */
const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
const safeUrl = (href: string, allowMail: boolean) => {
  const h = href.trim();
  return /^https?:\/\//i.test(h) || (allowMail && /^mailto:/i.test(h)) ? h : null;
};

const md = new Marked({
  gfm: true,
  breaks: true,
  renderer: {
    html({ text }: Tokens.HTML | Tokens.Tag) {
      return escapeHtml(text);
    },
    link({ href, title, tokens }: Tokens.Link) {
      const inner = this.parser.parseInline(tokens);
      const url = safeUrl(href, true);
      if (!url) return inner;
      return `<a href="${escapeHtml(url)}"${title ? ` title="${escapeHtml(title)}"` : ""} target="_blank" rel="noopener noreferrer nofollow">${inner}</a>`;
    },
    image({ href, text }: Tokens.Image) {
      const url = safeUrl(href, false);
      return url ? `<img src="${escapeHtml(url)}" alt="${escapeHtml(text)}" loading="lazy">` : escapeHtml(text);
    },
  },
});

export function renderMarkdown(src: string): string {
  return md.parse(src, { async: false }) as string;
}

/** Plain-text version for email text parts and excerpts. */
export function markdownToText(src: string): string {
  return src
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, "$1 ($2)")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/(\*\*|__|\*|_|`|~~)/g, "")
    .replace(/^\s*>\s?/gm, "")
    .trim();
}

export function excerpt(src: string, max = 180): string {
  const t = markdownToText(src).replace(/\s+/g, " ");
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
}
