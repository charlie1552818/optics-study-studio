import katex from 'katex';
import { Fragment, useMemo } from 'react';

function renderKatexHtml(tex: string, displayMode: boolean): string {
  try {
    return katex.renderToString(tex, {
      displayMode,
      throwOnError: false,
      strict: 'ignore',
    });
  } catch {
    return tex;
  }
}

interface InlinePart {
  kind: 'text' | 'math' | 'bold' | 'code';
  value: string;
}

function tokenizeInline(line: string): InlinePart[] {
  const parts: InlinePart[] = [];
  const re = /(\$[^$\n]+?\$|\*\*[^*\n]+?\*\*|`[^`\n]+?`)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(line)) !== null) {
    if (m.index > last) {
      parts.push({ kind: 'text', value: line.slice(last, m.index) });
    }
    const tok = m[0];
    if (tok.startsWith('$') && tok.endsWith('$')) {
      parts.push({ kind: 'math', value: tok.slice(1, -1) });
    } else if (tok.startsWith('**') && tok.endsWith('**')) {
      parts.push({ kind: 'bold', value: tok.slice(2, -2) });
    } else if (tok.startsWith('`') && tok.endsWith('`')) {
      parts.push({ kind: 'code', value: tok.slice(1, -1) });
    }
    last = m.index + tok.length;
  }
  if (last < line.length) {
    parts.push({ kind: 'text', value: line.slice(last) });
  }
  return parts;
}

function renderInlineNodes(text: string) {
  return tokenizeInline(text).map((part, idx) => {
    if (part.kind === 'math') {
      return (
        <span
          key={idx}
          className="math-inline"
          dangerouslySetInnerHTML={{ __html: renderKatexHtml(part.value, false) }}
        />
      );
    }
    if (part.kind === 'bold') {
      return <strong key={idx}>{renderInlineNodes(part.value)}</strong>;
    }
    if (part.kind === 'code') {
      return (
        <code key={idx} className="inline-code">
          {part.value}
        </code>
      );
    }
    return <Fragment key={idx}>{part.value}</Fragment>;
  });
}

type BlockNode =
  | { kind: 'display-math'; tex: string }
  | { kind: 'ol'; items: string[] }
  | { kind: 'ul'; items: string[] }
  | { kind: 'p'; text: string };

function parseBlocks(markdown: string): BlockNode[] {
  const blocks: BlockNode[] = [];
  const segments = markdown.split(/(\$\$[\s\S]*?\$\$)/g);

  for (const seg of segments) {
    if (!seg) continue;
    if (seg.startsWith('$$') && seg.endsWith('$$')) {
      blocks.push({ kind: 'display-math', tex: seg.slice(2, -2).trim() });
      continue;
    }

    const lines = seg.split(/\r?\n/);
    let i = 0;
    while (i < lines.length) {
      const raw = lines[i];
      const trimmed = raw.trim();
      if (!trimmed) {
        i++;
        continue;
      }

      if (/^\d+\.\s+/.test(trimmed)) {
        const items: string[] = [];
        while (i < lines.length) {
          const t = lines[i].trim();
          if (/^\d+\.\s+/.test(t)) {
            items.push(t.replace(/^\d+\.\s+/, ''));
            i++;
          } else if (t && !/^\s*[-*]\s+/.test(t) && items.length > 0 && /^\s{2,}/.test(lines[i])) {
            items[items.length - 1] += ' ' + t;
            i++;
          } else {
            break;
          }
        }
        blocks.push({ kind: 'ol', items });
        continue;
      }

      if (/^[-*]\s+/.test(trimmed)) {
        const items: string[] = [];
        while (i < lines.length) {
          const t = lines[i].trim();
          if (/^[-*]\s+/.test(t)) {
            items.push(t.replace(/^[-*]\s+/, ''));
            i++;
          } else {
            break;
          }
        }
        blocks.push({ kind: 'ul', items });
        continue;
      }

      const paraLines: string[] = [];
      while (i < lines.length) {
        const t = lines[i].trim();
        if (!t || /^\d+\.\s+/.test(t) || /^[-*]\s+/.test(t)) break;
        paraLines.push(t);
        i++;
      }
      if (paraLines.length > 0) {
        blocks.push({ kind: 'p', text: paraLines.join(' ') });
      }
    }
  }

  return blocks;
}

interface RichMathMarkdownProps {
  content: string;
  inline?: boolean;
  className?: string;
}

export function RichMathMarkdown({ content, inline = false, className = '' }: RichMathMarkdownProps) {
  const blocks = useMemo(() => (inline ? null : parseBlocks(content)), [content, inline]);

  if (inline) {
    return <span className={`rich-math-inline ${className}`}>{renderInlineNodes(content)}</span>;
  }

  return (
    <div className={`rich-math ${className}`}>
      {blocks?.map((b, idx) => {
        if (b.kind === 'display-math') {
          return (
            <div
              key={idx}
              className="math-display"
              dangerouslySetInnerHTML={{ __html: renderKatexHtml(b.tex, true) }}
            />
          );
        }
        if (b.kind === 'ol') {
          return (
            <ol key={idx} className="rich-math__ol">
              {b.items.map((item, j) => (
                <li key={j}>{renderInlineNodes(item)}</li>
              ))}
            </ol>
          );
        }
        if (b.kind === 'ul') {
          return (
            <ul key={idx} className="rich-math__ul">
              {b.items.map((item, j) => (
                <li key={j}>{renderInlineNodes(item)}</li>
              ))}
            </ul>
          );
        }
        return (
          <p key={idx} className="rich-math__p">
            {renderInlineNodes(b.text)}
          </p>
        );
      })}
    </div>
  );
}
