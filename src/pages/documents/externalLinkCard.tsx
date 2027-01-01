import { createReactInlineContentSpec } from '@blocknote/react';
import { detectWorktideLink } from './linkCard';

import { ExternalLinkCardRender } from './ExternalLinkCardRender';

// Renderer lives in ExternalLinkCardRender.tsx: this module exports the BlockNote spec
// (not a component), which would otherwise defeat React Fast Refresh.
export const ExternalLinkCard = createReactInlineContentSpec(
  {
    type: 'externallinkcard',
    propSchema: {
      url: { default: '' },
      fallback: { default: '' },
    },
    content: 'none',
  } as const,
  {
    render: (props) => (
      <ExternalLinkCardRender
        url={props.inlineContent.props.url}
        fallback={props.inlineContent.props.fallback}
      />
    ),
  },
);

/**
 * Returns the URL if the pasted text is an external http(s) link worth
 * rendering as a rich card — i.e. an absolute http(s) URL that is NOT a
 * same-origin Worktide entity link (those are handled by
 * {@link detectWorktideLink} → the internal LinkCard).
 */
export function detectExternalLink(text: string): string | null {
  const trimmed = text.trim();
  // Single-token absolute http(s) URL with a host — no whitespace.
  if (trimmed === '' || /\s/.test(trimmed)) return null;
  if (!/^https?:\/\/[^/\s]+(\/|$)/i.test(trimmed)) return null;
  // Internal Worktide references take precedence (rendered by LinkCard).
  if (detectWorktideLink(trimmed)) return null;
  return trimmed;
}
