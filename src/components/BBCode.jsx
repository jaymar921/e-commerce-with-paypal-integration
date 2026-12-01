import { Fragment } from "react";

/**
 * A BBCode renderer, the forum style markup many sellers already write their
 * changelogs in.
 *
 * The text is parsed into a tree and drawn as React elements; nothing is set
 * as HTML. Links and images only go to http(s) addresses and colours only
 * take a name or a hex code. A tag it does not know is shown as typed, so a
 * typo is visible instead of swallowed.
 *
 * Covered: b, i, u, s, size, color, url, email, img, code, icode, quote,
 * spoiler, list with [*], center, left, right, heading, hr.
 */

const KNOWN = new Set(["b", "i", "u", "s", "size", "color", "url", "email", "img", "code", "icode", "quote", "spoiler", "list", "*", "center", "left", "right", "heading", "hr"]);
const RAW = new Set(["code", "icode", "img"]);
const TAG = /\[(\/?)([a-z*]+)(?:=([^\]\n]{0,200}))?\]/gi;

function parse(source) {
  const root = { tag: "root", children: [] };
  const stack = [root];
  const top = () => stack[stack.length - 1];
  const pushText = (text) => text && top().children.push({ text });

  let cursor = 0;
  TAG.lastIndex = 0;
  let match;
  while ((match = TAG.exec(source)) !== null) {
    const [whole, closing, rawName, value] = match;
    const name = rawName.toLowerCase();
    pushText(source.slice(cursor, match.index));
    cursor = match.index + whole.length;

    if (!KNOWN.has(name)) {
      pushText(whole);
      continue;
    }
    if (closing) {
      const index = stack.findLastIndex((node) => node.tag === name);
      if (index <= 0) {
        pushText(whole);
        continue;
      }
      stack.length = index;
      continue;
    }
    if (name === "hr") {
      top().children.push({ tag: "hr", children: [] });
      continue;
    }
    if (name === "*") {
      // A list item closes the previous one.
      const itemIndex = stack.findLastIndex((node) => node.tag === "*");
      const listIndex = stack.findLastIndex((node) => node.tag === "list");
      if (itemIndex > listIndex && itemIndex > 0) stack.length = itemIndex;
    }
    const node = { tag: name, value: value?.trim() ?? "", children: [] };
    top().children.push(node);
    if (RAW.has(name)) {
      const end = source.toLowerCase().indexOf(`[/${name}]`, cursor);
      const inner = end < 0 ? source.slice(cursor) : source.slice(cursor, end);
      node.children.push({ text: inner });
      cursor = end < 0 ? source.length : end + name.length + 3;
      TAG.lastIndex = cursor;
      continue;
    }
    stack.push(node);
  }
  pushText(source.slice(cursor));
  return root;
}

const httpUrl = (value) => {
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : null;
  } catch {
    return null;
  }
};
const COLOR = /^(#[0-9a-f]{3}|#[0-9a-f]{6}|[a-z]{3,20})$/i;
const EMAIL = /^[^\s@<>]+@[^\s@<>]+\.[a-z]{2,}$/i;

function textOf(node) {
  return node.text ?? node.children.map(textOf).join("");
}

function withBreaks(text, key) {
  const parts = text.split("\n");
  return parts.map((part, index) => (
    <Fragment key={`${key}-${index}`}>
      {part}
      {index < parts.length - 1 && <br />}
    </Fragment>
  ));
}

function render(node, key) {
  if (node.text !== undefined) return withBreaks(node.text, key);
  const kids = node.children.map((child, index) => render(child, `${key}.${index}`));
  switch (node.tag) {
    case "root":
      return <Fragment key={key}>{kids}</Fragment>;
    case "b":
      return <strong key={key}>{kids}</strong>;
    case "i":
      return <em key={key}>{kids}</em>;
    case "u":
      return <u key={key}>{kids}</u>;
    case "s":
      return <s key={key}>{kids}</s>;
    case "size": {
      const size = Math.min(7, Math.max(1, Number.parseInt(node.value, 10) || 3));
      return <span key={key} style={{ fontSize: `${0.7 + size * 0.15}em` }}>{kids}</span>;
    }
    case "color":
      return COLOR.test(node.value) ? <span key={key} style={{ color: node.value }}>{kids}</span> : <Fragment key={key}>{kids}</Fragment>;
    case "url": {
      const href = httpUrl(node.value || textOf(node));
      return href ? (
        <a key={key} href={href} target="_blank" rel="noopener noreferrer nofollow ugc">{kids}</a>
      ) : (
        <Fragment key={key}>{kids}</Fragment>
      );
    }
    case "email": {
      const address = (node.value || textOf(node)).trim();
      return EMAIL.test(address) ? <a key={key} href={`mailto:${address}`}>{kids}</a> : <Fragment key={key}>{kids}</Fragment>;
    }
    case "img": {
      const src = httpUrl(textOf(node).trim());
      return src ? <img key={key} src={src} alt="" loading="lazy" referrerPolicy="no-referrer" /> : null;
    }
    case "code":
      return <pre key={key}><code>{textOf(node).replace(/^\n/, "")}</code></pre>;
    case "icode":
      return <code key={key}>{textOf(node)}</code>;
    case "quote":
      return <blockquote key={key}>{node.value && <strong>{node.value} said:<br /></strong>}{kids}</blockquote>;
    case "spoiler":
      return <details key={key}><summary>{node.value || "Spoiler"}</summary>{kids}</details>;
    case "list": {
      const items = node.children.filter((child) => child.tag === "*");
      const Tag = node.value === "1" ? "ol" : "ul";
      return <Tag key={key}>{items.map((item, index) => <li key={index}>{item.children.map((c, i) => render(c, `${key}.${index}.${i}`))}</li>)}</Tag>;
    }
    case "*":
      return <Fragment key={key}>{kids}</Fragment>;
    case "center":
    case "left":
    case "right":
      return <div key={key} style={{ textAlign: node.tag }}>{kids}</div>;
    case "heading":
      return <h3 key={key}>{kids}</h3>;
    case "hr":
      return <hr key={key} />;
    default:
      return <Fragment key={key}>{kids}</Fragment>;
  }
}

export default function BBCode({ source }) {
  return render(parse(String(source ?? "")), "bb");
}
