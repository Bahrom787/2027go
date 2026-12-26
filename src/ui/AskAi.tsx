import type { Key } from '../i18n';
import { useStore, type AiDraft } from '../state/store';
import { Icon } from './Icon';

/**
 * A button that opens the assistant with a question about what is on the screen. It is not drawn at all
 * while the assistant is switched off, and pressing it sends nothing: it only fills the assistant's form.
 */
export function AskAi({ label, draft, after }: { label: Key; draft: () => AiDraft; after?: () => void }) {
  const { data, askAi, i18n } = useStore();
  if (!data.ai.enabled) return null;
  return (
    <button type="button" className="button small ask-ai" onClick={() => { askAi(draft()); after?.(); }}>
      <Icon name="ai" size={16} />
      <span>{i18n.t(label)}</span>
    </button>
  );
}
