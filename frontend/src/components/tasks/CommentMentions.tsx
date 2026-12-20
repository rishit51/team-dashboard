import { useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { membersApi } from '../../api/endpoints';
import { queryKeys } from '../../api/queryKeys';
import type { MembershipRead } from '../../types/api';
import { Textarea, type TextareaProps } from '../ui/FormControls';

// Store identity in the body while showing only the readable label in the editor.
const mentionPattern = () => /@\[([^\]\r\n]+)\]\(user:([1-9][0-9]*)\)/g;
interface Mention { start: number; end: number; token: string }
function decode(body: string) {
  let text = '';
  let previous = 0;
  const mentions: Mention[] = [];
  for (const match of body.matchAll(mentionPattern())) {
    text += body.slice(previous, match.index);
    const start = text.length;
    text += `@${match[1]}`;
    mentions.push({ start, end: text.length, token: match[0] });
    previous = match.index + match[0].length;
  }
  return { text: text + body.slice(previous), mentions };
}
function encode(text: string, mentions: Mention[]) {
  let body = text;
  for (const mention of [...mentions].reverse()) {
    body = body.slice(0, mention.start) + mention.token + body.slice(mention.end);
  }
  return body;
}

export function CommentBody({ body }: { body: string }) {
  const parts: ReactNode[] = [];
  let previous = 0;
  for (const match of body.matchAll(mentionPattern())) {
    parts.push(body.slice(previous, match.index));
    parts.push(<span className="comment-mention" key={match.index} data-user-id={match[2]}>@{match[1]}</span>);
    previous = match.index + match[0].length;
  }
  parts.push(body.slice(previous));
  return <>{parts}</>;
}

export function MentionTextarea({ projectId, value, onValueChange, ...props }: Omit<TextareaProps, 'value' | 'onChange'> & {
  projectId: number;
  value: string;
  onValueChange: (value: string) => void;
}) {
  const input = useRef<HTMLTextAreaElement>(null);
  const listId = useId();
  const pendingSelection = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (pendingSelection.current !== null) {
      input.current?.focus();
      input.current?.setSelectionRange(pendingSelection.current, pendingSelection.current);
      pendingSelection.current = null;
    }
  }, [value]);
  const [cursor, setCursor] = useState<number | null>(null);
  const [active, setActive] = useState(0);
  const decoded = decode(value);
  const trigger = cursor === null ? null : /(?:^|\s)@([^@\n]*)$/.exec(decoded.text.slice(0, cursor));
  const start = trigger && cursor !== null ? cursor - trigger[1]!.length - 1 : -1;
  const open = !!trigger && !props.disabled && !decoded.mentions.some((m) => start >= m.start && start < m.end);
  const members = useQuery({
    queryKey: queryKeys.members.list(projectId),
    queryFn: () => membersApi.list(projectId),
    enabled: open,
  });
  const query = trigger?.[1]?.toLocaleLowerCase() ?? '';
  const matches = (members.data ?? []).filter((member) =>
    `${member.name} ${member.email}`.toLocaleLowerCase().includes(query));
  const selected = Math.min(active, Math.max(0, matches.length - 1));

  const choose = (member: MembershipRead) => {
    if (cursor === null) return;
    const label = member.name.replace(/[\]\r\n]/g, ' ').trim() || member.email;
    const display = `@${label}`;
    const replacement = `${display} `;
    const delta = replacement.length - (cursor - start);
    const mentions = decoded.mentions.filter((m) => m.end <= start || m.start >= cursor)
      .map((m) => m.start >= cursor ? { ...m, start: m.start + delta, end: m.end + delta } : m);
    mentions.push({ start, end: start + display.length, token: `@[${label}](user:${member.user_id})` });
    mentions.sort((a, b) => a.start - b.start);
    pendingSelection.current = start + replacement.length;
    onValueChange(encode(decoded.text.slice(0, start) + replacement + decoded.text.slice(cursor), mentions));
    setCursor(null);
  };

  return <div className="mention-editor">
    <Textarea {...props} ref={input} value={decoded.text}
      aria-autocomplete="list" aria-controls={open ? listId : undefined}
      aria-activedescendant={open && matches.length ? `${listId}-${selected}` : undefined}
      onBlur={() => setCursor(null)}
      onSelect={(e) => { setCursor(e.currentTarget.selectionStart); setActive(0); }}
      onChange={(e) => {
        const next = e.target.value;
        let left = 0;
        while (left < decoded.text.length && left < next.length && decoded.text[left] === next[left]) left++;
        let oldEnd = decoded.text.length;
        let newEnd = next.length;
        while (oldEnd > left && newEnd > left && decoded.text[oldEnd - 1] === next[newEnd - 1]) { oldEnd--; newEnd--; }
        const delta = newEnd - oldEnd;
        const mentions = decoded.mentions.filter((m) => m.end <= left || m.start >= oldEnd)
          .map((m) => m.start >= oldEnd ? { ...m, start: m.start + delta, end: m.end + delta } : m);
        onValueChange(encode(next, mentions));
        setCursor(e.target.selectionStart);
        setActive(0);
      }}
      onKeyDown={(e) => {
        if (!open || e.nativeEvent.isComposing) return;
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setCursor(null); }
        if (matches.length && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
          e.preventDefault();
          setActive((selected + (e.key === 'ArrowDown' ? 1 : -1) + matches.length) % matches.length);
        }
        if (matches.length && e.key === 'Enter') { e.preventDefault(); choose(matches[selected]!); }
      }} />
    <small className="mention-hint">Type @ to mention a project member.</small>
    {open ? <div className="mention-menu">
      {members.isLoading ? <div role="status">Loading members…</div> : members.isError ?
        <div role="status">Unable to load members. <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => members.refetch()}>Retry</button></div> :
        matches.length === 0 ? <div role="status">No matching project members.</div> : null}
      <div id={listId} role="listbox" aria-label="Project members">
        {matches.map((member, index) => <button type="button" role="option" aria-selected={index === selected}
          id={`${listId}-${index}`} key={member.user_id} onMouseDown={(e) => e.preventDefault()}
          onClick={() => choose(member)}>
          <span>{member.name}</span><small>{member.email}</small>
        </button>)}
      </div>
    </div> : null}
  </div>;
}
