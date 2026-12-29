"use client";

import { Fragment, type ReactNode } from "react";

function renderInline(text: string, keyPrefix: string): ReactNode[] {
  const tokens = text.split(/(\*\*[^*]+\*\*|`[^`]+`|\*[^*\n]+\*)/g);
  return tokens.map((token, index) => {
    const key = `${keyPrefix}-${index}`;
    if (token.startsWith("**") && token.endsWith("**") && token.length > 4) {
      return (
        <strong key={key} className="font-semibold text-slate-950 dark:text-white">
          {token.slice(2, -2)}
        </strong>
      );
    }
    if (token.startsWith("`") && token.endsWith("`") && token.length > 2) {
      return (
        <code
          key={key}
          className="rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-[12px] text-blue-700 dark:bg-[#0B1220] dark:text-blue-300"
        >
          {token.slice(1, -1)}
        </code>
      );
    }
    if (token.startsWith("*") && token.endsWith("*") && token.length > 2) {
      return (
        <em key={key} className="italic">
          {token.slice(1, -1)}
        </em>
      );
    }
    return <Fragment key={key}>{token}</Fragment>;
  });
}

export default function SafeMarkdown({ content }: { content: string }) {
  const lines = content.replace(/\r\n/g, "\n").split("\n");
  const blocks: ReactNode[] = [];
  let index = 0;

  while (index < lines.length) {
    const rawLine = lines[index];
    const line = rawLine.trim();

    if (!line) {
      index += 1;
      continue;
    }

    // Headings
    const headingMatch = line.match(/^(#{1,3})\s+(.+)$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const text = headingMatch[2];
      const headingClass =
        level === 1
          ? "mt-3 mb-1.5 text-base font-bold text-slate-950 dark:text-white"
          : level === 2
            ? "mt-3 mb-1 text-sm font-bold text-slate-950 dark:text-white"
            : "mt-2.5 mb-1 text-xs font-bold uppercase tracking-wide text-slate-600 dark:text-slate-300";
      blocks.push(
        <p key={`h-${index}`} className={headingClass}>
          {renderInline(text, `h-${index}`)}
        </p>,
      );
      index += 1;
      continue;
    }

    // Bullet list
    if (/^[-*•]\s+/.test(line)) {
      const items: string[] = [];
      const startIndex = index;
      while (index < lines.length && /^[-*•]\s+/.test(lines[index].trim())) {
        items.push(lines[index].trim().replace(/^[-*•]\s+/, ""));
        index += 1;
      }
      blocks.push(
        <ul
          key={`ul-${startIndex}`}
          className="my-2 list-disc space-y-1 pl-5 text-sm leading-relaxed text-slate-700 marker:text-blue-500 dark:text-slate-200"
        >
          {items.map((item, itemIndex) => (
            <li key={`li-${startIndex}-${itemIndex}`}>
              {renderInline(item, `li-${startIndex}-${itemIndex}`)}
            </li>
          ))}
        </ul>,
      );
      continue;
    }

    // Numbered list
    if (/^\d+\.\s+/.test(line)) {
      const items: string[] = [];
      const startIndex = index;
      while (index < lines.length && /^\d+\.\s+/.test(lines[index].trim())) {
        items.push(lines[index].trim().replace(/^\d+\.\s+/, ""));
        index += 1;
      }
      blocks.push(
        <ol
          key={`ol-${startIndex}`}
          className="my-2 list-decimal space-y-1 pl-5 text-sm leading-relaxed text-slate-700 marker:font-semibold marker:text-blue-600 dark:text-slate-200 dark:marker:text-blue-400"
        >
          {items.map((item, itemIndex) => (
            <li key={`oli-${startIndex}-${itemIndex}`}>
              {renderInline(item, `oli-${startIndex}-${itemIndex}`)}
            </li>
          ))}
        </ol>,
      );
      continue;
    }

    // Horizontal rule
    if (/^---+$/.test(line)) {
      blocks.push(
        <hr
          key={`hr-${index}`}
          className="my-3 border-slate-200 dark:border-[#253247]"
        />,
      );
      index += 1;
      continue;
    }

    // Paragraph (combine adjacent plain text lines)
    const paragraphLines: string[] = [];
    const startIndex = index;
    while (
      index < lines.length &&
      lines[index].trim() &&
      !/^(#{1,3})\s+/.test(lines[index].trim()) &&
      !/^[-*•]\s+/.test(lines[index].trim()) &&
      !/^\d+\.\s+/.test(lines[index].trim()) &&
      !/^---+$/.test(lines[index].trim())
    ) {
      paragraphLines.push(lines[index].trim());
      index += 1;
    }
    blocks.push(
      <p
        key={`p-${startIndex}`}
        className="my-1.5 text-sm leading-relaxed text-slate-700 dark:text-slate-200"
      >
        {paragraphLines.map((pLine, pIdx) => (
          <Fragment key={`pl-${startIndex}-${pIdx}`}>
            {pIdx > 0 && <br />}
            {renderInline(pLine, `pl-${startIndex}-${pIdx}`)}
          </Fragment>
        ))}
      </p>,
    );
  }

  return <div className="space-y-0.5 break-words">{blocks}</div>;
}
