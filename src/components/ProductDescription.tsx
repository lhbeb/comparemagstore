import React from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { toGmcPlainText } from '@/lib/gmc-description';

export function ProductDescription({ content, className = '' }: { content: string; className?: string }) {
  const normalizedContent = /<\/?[a-z][^>]*>/i.test(content) ? toGmcPlainText(content) : content;

  return <div className={`product-description text-[#5B6785] ${className}`}>
    <ReactMarkdown
      remarkPlugins={[remarkGfm]}
      components={{
        h1: ({ children }) => <h3 className="mb-3 mt-7 first:mt-0 text-xl font-semibold text-[#262626]">{children}</h3>,
        h2: ({ children }) => <h3 className="mb-3 mt-7 first:mt-0 text-lg font-semibold text-[#262626]">{children}</h3>,
        h3: ({ children }) => <h4 className="mb-2 mt-5 text-base font-semibold text-[#262626]">{children}</h4>,
        h4: ({ children }) => <h5 className="mb-2 mt-4 font-semibold text-[#262626]">{children}</h5>,
        p: ({ children }) => <p className="my-4 leading-7 first:mt-0 last:mb-0">{children}</p>,
        ul: ({ children }) => <ul className="my-4 list-disc space-y-2 pl-6">{children}</ul>,
        ol: ({ children }) => <ol className="my-4 list-decimal space-y-2 pl-6">{children}</ol>,
        li: ({ children }) => <li className="pl-1 leading-7">{children}</li>,
        strong: ({ children }) => <strong className="font-semibold text-[#262626]">{children}</strong>,
        a: ({ href, children }) => <a href={href} className="font-medium text-[#163780] underline underline-offset-2" target={href?.startsWith('http') ? '_blank' : undefined} rel={href?.startsWith('http') ? 'noreferrer' : undefined}>{children}</a>,
        table: ({ children }) => <div className="my-5 overflow-x-auto rounded-lg border border-[#E2E6EF]"><table className="w-full min-w-[480px] border-collapse text-left text-sm">{children}</table></div>,
        thead: ({ children }) => <thead className="bg-[#F5F7FB] text-[#262626]">{children}</thead>,
        th: ({ children }) => <th className="border-b border-[#E2E6EF] px-4 py-3 font-semibold">{children}</th>,
        td: ({ children }) => <td className="border-b border-[#E9ECF2] px-4 py-3 last:border-0">{children}</td>,
        tr: ({ children }) => <tr className="even:bg-[#FAFBFD]">{children}</tr>,
        blockquote: ({ children }) => <blockquote className="my-4 border-l-2 border-[#163780]/30 pl-4 italic">{children}</blockquote>,
        code: ({ children }) => <code className="rounded bg-[#F3F5F9] px-1.5 py-0.5 text-[0.9em]">{children}</code>,
        hr: () => <hr className="my-6 border-[#E2E6EF]" />,
      }}
    >{normalizedContent}</ReactMarkdown>
  </div>;
}

export function ProductDescriptionEditor({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const [mode, setMode] = React.useState<'edit' | 'preview'>('edit');
  const textareaRef = React.useRef<HTMLTextAreaElement>(null);

  const insertTable = () => {
    const textarea = textareaRef.current;
    if (!textarea) return;

    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const table = '\n\n| Specification | Details |\n| --- | --- |\n| Name | Value |\n\n';
    const next = `${value.slice(0, start)}${table}${value.slice(end)}`;
    const nameStart = start + table.indexOf('Name');

    onChange(next);
    requestAnimationFrame(() => {
      textarea.focus();
      textarea.setSelectionRange(nameStart, nameStart + 'Name'.length);
    });
  };

  const insert = (before: string, after = '', placeholder: string) => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const selected = value.slice(start, end) || placeholder;
    const next = `${value.slice(0, start)}${before}${selected}${after}${value.slice(end)}`;
    onChange(next);
    requestAnimationFrame(() => {
      textarea.focus();
      textarea.setSelectionRange(start + before.length, start + before.length + selected.length);
    });
  };

  return <div className="overflow-hidden rounded-xl border border-gray-300 focus-within:border-[#163780] focus-within:ring-2 focus-within:ring-[#163780]/20">
    <div className="flex items-center justify-between border-b border-gray-200 bg-gray-50 px-3 py-2">
      <div className="flex flex-wrap items-center gap-1">
        <button type="button" onClick={() => insert('## ', '', 'Section heading')} className="rounded px-2 py-1 text-xs font-semibold text-gray-700 hover:bg-gray-200" title="Insert section heading">H2</button>
        <button type="button" onClick={() => insert('**', '**', 'bold text')} className="rounded px-2 py-1 text-sm font-bold text-gray-700 hover:bg-gray-200" title="Bold">B</button>
        <button type="button" onClick={() => insert('*', '*', 'italic text')} className="rounded px-2 py-1 text-sm italic text-gray-700 hover:bg-gray-200" title="Italic">I</button>
        <button type="button" onClick={() => insert('\n* ', '', 'List item')} className="rounded px-2 py-1 text-xs text-gray-700 hover:bg-gray-200" title="Bullet list">List</button>
        <button type="button" onClick={insertTable} className="rounded px-2 py-1 text-xs text-gray-700 hover:bg-gray-200" title="Insert specification table">Table</button>
      </div>
      <div className="flex rounded-md border border-gray-200 bg-white p-0.5">
        {(['edit', 'preview'] as const).map((item) => <button key={item} type="button" onClick={() => setMode(item)} className={`rounded px-2.5 py-1 text-xs font-medium capitalize ${mode === item ? 'bg-[#163780] text-white' : 'text-gray-600 hover:bg-gray-100'}`}>{item}</button>)}
      </div>
    </div>
    {mode === 'edit' ? <textarea ref={textareaRef} value={value} onChange={(event) => onChange(event.target.value)} placeholder="Write a product description. Use headings, lists, and tables to organize details." rows={12} className="block w-full resize-y border-0 px-4 py-3 font-mono text-sm leading-6 text-gray-800 outline-none focus:ring-0" /> : <div className="max-h-[520px] min-h-48 overflow-auto px-5 py-4"><ProductDescription content={value || 'Your formatted description preview will appear here.'} /></div>}
    <div className="border-t border-gray-200 bg-gray-50 px-4 py-2 text-xs text-gray-500">Supports headings, bold, italic, bullets, links, and specification tables.</div>
  </div>;
}
