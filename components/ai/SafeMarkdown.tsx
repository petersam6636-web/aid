"use client";

import { Fragment, memo, type ReactNode } from "react";

type TableAlign = "left" | "center" | "right";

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

function splitTableRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, "").replace(/\|$/, "");
  return trimmed.split("|").map((cell) => cell.trim());
}

function isTableSeparatorLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes("-") || !trimmed.includes("|")) {
    return /^:?-{2,}:?$/.test(trimmed);
  }
  const cells = splitTableRow(trimmed);
  return (
    cells.length >= 2 &&
    cells.every((cell) => /^:?-{2,}:?$/.test(cell))
  );
}

function isTableHeaderStart(lines: string[], index: number): boolean {
  if (index + 1 >= lines.length) return false;
  const headerLine = lines[index].trim();
  const sepLine = lines[index + 1].trim();
  if (!headerLine.includes("|") || !isTableSeparatorLine(sepLine)) return false;
  const headerCells = splitTableRow(headerLine);
  const sepCells = splitTableRow(sepLine);
  return headerCells.length >= 2 && sepCells.length >= 2;
}

function parseAlignments(sepLine: string, columnCount: number): TableAlign[] {
  const sepCells = splitTableRow(sepLine);
  return Array.from({ length: columnCount }, (_, idx) => {
    const raw = (sepCells[idx] ?? "").trim();
    const left = raw.startsWith(":");
    const right = raw.endsWith(":");
    if (left && right) return "center";
    if (right) return "right";
    return "left";
  });
}

function alignClass(align: TableAlign): string {
  if (align === "right") return "text-right tabular-nums";
  if (align === "center") return "text-center";
  return "text-left";
}

function SafeMarkdownInner({ content }: { content: string }) {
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

    // Markdown table (Header | Header / --- | ---: / rows)
    if (isTableHeaderStart(lines, index)) {
      const startIndex = index;
      const headerCells = splitTableRow(lines[index]);
      const alignments = parseAlignments(lines[index + 1], headerCells.length);
      index += 2;

      const bodyRows: string[][] = [];
      while (index < lines.length) {
        const candidate = lines[index].trim();
        if (!candidate || !candidate.includes("|")) break;
        if (/^(#{1,3})\s+/.test(candidate)) break;
        const cells = splitTableRow(candidate);
        if (cells.length === 1 && !cells[0]) break;
        bodyRows.push(
          Array.from({ length: headerCells.length }, (_, col) => cells[col] ?? ""),
        );
        index += 1;
      }

      blocks.push(
        <div
          key={`tbl-${startIndex}`}
          className="my-2.5 overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-[#253247] dark:bg-[#111C2E]"
        >
          <table className="w-full min-w-[260px] border-collapse text-xs sm:text-[13px]">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-100/80 dark:border-[#253247] dark:bg-[#0B1220]/80">
                {headerCells.map((cell, colIdx) => (
                  <th
                    key={`th-${startIndex}-${colIdx}`}
                    className={`whitespace-nowrap px-3 py-2 font-semibold text-slate-700 dark:text-slate-200 ${alignClass(alignments[colIdx] ?? "left")}`}
                  >
                    {renderInline(cell, `th-${startIndex}-${colIdx}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-[#253247]/80">
              {bodyRows.map((row, rowIdx) => (
                <tr
                  key={`tr-${startIndex}-${rowIdx}`}
                  className="transition-colors hover:bg-blue-50/50 dark:hover:bg-[#172A46]/60"
                >
                  {row.map((cell, colIdx) => (
                    <td
                      key={`td-${startIndex}-${rowIdx}-${colIdx}`}
                      className={`px-3 py-2 align-top text-slate-700 dark:text-slate-200 ${alignClass(alignments[colIdx] ?? "left")}`}
                    >
                      {renderInline(cell, `td-${startIndex}-${rowIdx}-${colIdx}`)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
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

    // Blockquote / Note callout
    if (line.startsWith(">")) {
      const quoteLines: string[] = [];
      const startIndex = index;
      while (index < lines.length && lines[index].trim().startsWith(">")) {
        quoteLines.push(lines[index].trim().replace(/^>\s?/, ""));
        index += 1;
      }
      blocks.push(
        <blockquote
          key={`bq-${startIndex}`}
          className="my-2 rounded-r-xl border-l-3 border-blue-500 bg-blue-50/60 px-3 py-2 text-xs leading-relaxed text-slate-700 dark:border-blue-400 dark:bg-blue-500/10 dark:text-slate-200 sm:text-[13px]"
        >
          {quoteLines.map((qLine, qIdx) => (
            <Fragment key={`bql-${startIndex}-${qIdx}`}>
              {qIdx > 0 && <br />}
              {renderInline(qLine, `bql-${startIndex}-${qIdx}`)}
            </Fragment>
          ))}
        </blockquote>,
      );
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
      !isTableHeaderStart(lines, index) &&
      !/^(#{1,3})\s+/.test(lines[index].trim()) &&
      !lines[index].trim().startsWith(">") &&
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

const SafeMarkdown = memo(SafeMarkdownInner);
export default SafeMarkdown;
