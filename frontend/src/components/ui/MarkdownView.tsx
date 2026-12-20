import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

/**
 * Renders plain Markdown strings safely without raw HTML injection.
 * react-markdown ignores raw HTML tags unless rehype-raw is added.
 */
export function MarkdownView({ content }: { content: string }) {
  return (
    <div className="markdown-body">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          a: ({ href, children }) => {
            const safeHref =
              href && (href.startsWith('http://') || href.startsWith('https://') || href.startsWith('mailto:'))
                ? href
                : undefined;
            return safeHref ? (
              <a href={safeHref} target="_blank" rel="noopener noreferrer">
                {children}
              </a>
            ) : (
              <span>{children}</span>
            );
          },
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}
