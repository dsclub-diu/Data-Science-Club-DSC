import "server-only";
import sanitizeHtml from "sanitize-html";

/**
 * Uploaded email HTML → safe HTML. An allow-list parser (sanitize-html) drops
 * scripts, forms, embedded frames and event handlers; inline styles and style
 * blocks stay. Only http(s), mailto, tel and #anchor links survive, so a
 * {{placeholder}} can never supply a link's scheme.
 */
const TAGS = [
  "html", "head", "body", "title", "meta", "style",
  "a", "abbr", "address", "article", "aside", "b", "big", "blockquote", "br", "caption", "center", "cite", "code", "col", "colgroup",
  "dd", "del", "div", "dl", "dt", "em", "figcaption", "figure", "font", "footer", "h1", "h2", "h3", "h4", "h5", "h6", "header", "hr",
  "i", "img", "ins", "li", "main", "mark", "nav", "ol", "p", "picture", "pre", "q", "s", "section", "small", "span", "strike", "strong", "sub", "sup",
  "table", "tbody", "td", "tfoot", "th", "thead", "time", "tr", "tt", "u", "ul", "wbr",
];
const DROP_WITH_CONTENT = ["script", "noscript", "iframe", "frame", "frameset", "noframes", "object", "embed", "applet", "svg", "math", "textarea", "select", "option", "template", "xmp", "noembed"];
const REPORTED: [string, RegExp][] = [
  ["scripts", /<script\b/i],
  ["forms or form fields", /<(form|input|button|select|textarea)\b/i],
  ["embedded frames or objects", /<(iframe|frame|object|embed|applet)\b/i],
  ["event handlers", /<[^>]+\son[a-z]+\s*=/i],
  ["external stylesheets", /<link\b|@import/i],
  ["SVG drawings", /<svg\b/i],
  ["Outlook-only comments", /<!--\[if/i],
];

const isWebImage = (u: string) => /^(https?:\/\/|cid:)/i.test(u);
const shorten = (s: string) => (s.length > 60 ? `${s.slice(0, 57)}…` : s);

export type CleanEmail = { html: string; text: string; bytes: number; warnings: string[] };

export function cleanEmailHtml(source: string): CleanEmail {
  const badImages = new Set<string>();
  const cleanCss = (css: string) => css
    .replace(/@import[^;]*;?/gi, "")
    .replace(/expression\s*\(|javascript\s*:|vbscript\s*:|behaviou?r\s*:|-moz-binding\s*:/gi, "blocked:")
    .replace(/url\(\s*(['"]?)([^)]*?)\1\s*\)/gi, (whole, _q: string, u: string) => {
      if (isWebImage(u.trim())) return whole;
      badImages.add(u.trim());
      return "none";
    });

  let html = sanitizeHtml(source, {
    allowedTags: TAGS,
    nonTextTags: DROP_WITH_CONTENT,
    allowVulnerableTags: true, // <style>: its content is cleaned below
    parseStyleAttributes: false, // style attributes are cleaned in transformTags
    allowedAttributes: {
      "*": ["style", "class", "id", "align", "valign", "width", "height", "bgcolor", "background", "border", "color", "dir", "lang", "title", "role", "aria-*"],
      a: ["href", "name", "target", "rel"],
      img: ["src", "alt"],
      font: ["face", "size", "color"],
      table: ["cellpadding", "cellspacing"],
      td: ["colspan", "rowspan", "nowrap"],
      th: ["colspan", "rowspan", "nowrap", "scope"],
      col: ["span"],
      colgroup: ["span"],
      ol: ["start", "type"],
      style: ["type", "media"],
      meta: ["charset", "name", "content"], // no http-equiv
    },
    allowedSchemes: ["http", "https", "mailto", "tel"],
    allowedSchemesByTag: { img: ["http", "https", "cid"] },
    allowedSchemesAppliedToAttributes: ["href", "src", "background"],
    allowProtocolRelative: false,
    transformTags: {
      "*": (tagName, input) => {
        const attribs = { ...input };
        if (attribs.style) attribs.style = cleanCss(attribs.style);
        for (const key of ["src", "background"]) {
          const u = attribs[key]?.trim();
          if (u !== undefined && !isWebImage(u)) { if (u) badImages.add(u); delete attribs[key]; }
        }
        if (attribs.href !== undefined && !/^(https?:\/\/|mailto:|tel:|#)/i.test(attribs.href.trim())) delete attribs.href;
        return { tagName, attribs };
      },
    },
  });
  html = html.replace(/(<style[^>]*>)([\s\S]*?)(<\/style>)/gi, (_, open: string, css: string, close: string) => open + cleanCss(css) + close);
  const text = htmlToText(html);
  if (!/<html[\s>]/i.test(html)) html = `<html><head><meta charset="utf-8"></head><body>${html}</body></html>`;
  html = `<!doctype html>\n${html.trim()}`;

  const warnings: string[] = [];
  const removed = REPORTED.filter(([, re]) => re.test(source)).map(([label]) => label);
  if (removed.length) warnings.push(`Removed because email apps don't allow them or they aren't safe: ${removed.join(", ")}.`);
  if (badImages.size) {
    const list = [...badImages];
    warnings.push(`${list.length} image${list.length === 1 ? " uses" : "s use"} a local or embedded file and won't show in the email: ${list.slice(0, 5).map(shorten).join(", ")}${list.length > 5 ? ", …" : ""}. Upload them to the web and use their https:// address.`);
  }
  return { html, text, bytes: Buffer.byteLength(html, "utf8"), warnings };
}

const ENTITIES: Record<string, string> = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'", "&nbsp;": " " };

/** Plain-text version: one line per block, links as "text (address)". */
function htmlToText(html: string): string {
  const spaced = html
    .replace(/<(style|title)[^>]*>[\s\S]*?<\/\1>/gi, "")
    .replace(/\s+/g, " ")
    .replace(/<a\b[^>]*\shref="([^"#][^"]*)"[^>]*>([\s\S]*?)<\/a>/gi, (_, url: string, inner: string) => {
      const label = inner.replace(/<[^>]+>/g, "").trim();
      const address = url.replace(/^mailto:/i, "");
      return !label || label === address ? address : `${label} (${address})`;
    })
    .replace(/<img\b[^>]*\salt="([^"]+)"[^>]*>/gi, "$1")
    .replace(/<li\b[^>]*>/gi, "\n- ")
    .replace(/<br\b[^>]*>|<\/(div|tr|li|table|section|header|footer|blockquote)>/gi, "\n")
    .replace(/<\/(p|h[1-6]|ul|ol)>/gi, "\n\n");
  return sanitizeHtml(spaced, { allowedTags: [], allowedAttributes: {} })
    .replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (e) => ENTITIES[e]!)
    .replace(/\u00a0/g, " ")
    .split("\n").map((l) => l.replace(/[ \t]+/g, " ").trim()).join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
