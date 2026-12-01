import Markdown, { defaultUrlTransform } from "react-markdown";
import remarkGfm from "remark-gfm";
import BBCode from "./BBCode.jsx";

/**
 * Product descriptions, changelogs, the notice and the refund policy, in
 * Markdown or BBCode, whichever the admin picked for that text.
 *
 * Neither path ever sets HTML. react-markdown builds React elements and is
 * told to drop any raw HTML in the source (skipHtml), and its URL check
 * strips javascript:, vbscript: and data: links. BBCode goes through its own
 * parser with the same rules. So even text pasted from somewhere else, or
 * typed by an admin whose session was stolen, cannot put script on the page.
 */

function safeUrl(url) {
  const cleaned = defaultUrlTransform(url);
  return cleaned && /^(https?:|mailto:|\/(?!\/)|#)/i.test(cleaned) ? cleaned : "";
}

const components = {
  a({ href, children }) {
    const external = /^https?:/i.test(href ?? "");
    return (
      <a href={href} {...(external ? { target: "_blank", rel: "noopener noreferrer nofollow ugc" } : {})}>
        {children}
      </a>
    );
  },
  img({ src, alt }) {
    return src ? <img src={src} alt={alt ?? ""} loading="lazy" referrerPolicy="no-referrer" /> : null;
  },
};

export default function RichText({ text, format = "markdown", className = "" }) {
  if (!text) return null;
  return (
    <div className={`rich ${className}`}>
      {format === "bbcode" ? (
        <BBCode source={text} />
      ) : (
        <Markdown remarkPlugins={[remarkGfm]} skipHtml urlTransform={safeUrl} components={components}>
          {text}
        </Markdown>
      )}
    </div>
  );
}
