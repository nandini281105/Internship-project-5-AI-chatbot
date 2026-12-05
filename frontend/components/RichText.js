function inline(text, keyPrefix) {
  const nodes = [];
  const pattern = /(\*\*[^*]+\*\*|`[^`]+`)/g;
  let last = 0;
  let match;
  let index = 0;
  while ((match = pattern.exec(text))) {
    if (match.index > last) nodes.push(text.slice(last, match.index));
    const token = match[0];
    if (token.startsWith("**")) {
      nodes.push(<strong key={`${keyPrefix}-b-${index}`}>{token.slice(2, -2)}</strong>);
    } else {
      nodes.push(<code key={`${keyPrefix}-c-${index}`}>{token.slice(1, -1)}</code>);
    }
    last = match.index + token.length;
    index += 1;
  }
  if (last < text.length) nodes.push(text.slice(last));
  return nodes;
}

function renderProse(chunk, prefix) {
  const lines = chunk.split("\n");
  const blocks = [];
  let listItems = [];

  const flushList = (key) => {
    if (!listItems.length) return;
    blocks.push(
      <ul key={key} className="mb-2 list-disc space-y-1 pl-5">
        {listItems.map((item, idx) => (
          <li key={idx}>{inline(item, `${key}-${idx}`)}</li>
        ))}
      </ul>
    );
    listItems = [];
  };

  lines.forEach((line, idx) => {
    const trimmed = line.trim();
    const bullet = trimmed.match(/^(?:[-*]|\d+\.)\s+(.*)$/);
    if (bullet) {
      listItems.push(bullet[1]);
      return;
    }
    flushList(`${prefix}-ul-${idx}`);
    if (!trimmed) return;
    const heading = trimmed.match(/^#{1,3}\s+(.*)$/);
    if (heading) {
      blocks.push(
        <p key={`${prefix}-h-${idx}`} className="font-semibold">
          {inline(heading[1], `${prefix}-h-${idx}`)}
        </p>
      );
      return;
    }
    blocks.push(<p key={`${prefix}-p-${idx}`}>{inline(line, `${prefix}-p-${idx}`)}</p>);
  });

  flushList(`${prefix}-ul-end`);
  return blocks;
}

export default function RichText({ text }) {
  const chunks = String(text || "").split("```");
  return (
    <div className="rich">
      {chunks.map((chunk, index) => {
        if (index % 2 === 1) {
          const breakAt = chunk.indexOf("\n");
          const code = breakAt === -1 ? chunk : chunk.slice(breakAt + 1);
          return (
            <pre key={index}>
              <code>{code.replace(/\n$/, "")}</code>
            </pre>
          );
        }
        if (!chunk.trim()) return null;
        return <div key={index}>{renderProse(chunk, String(index))}</div>;
      })}
    </div>
  );
}
