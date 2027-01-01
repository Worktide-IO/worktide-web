import { createReactInlineContentSpec } from '@blocknote/react';

import { LinkCardRender } from './LinkCardRender';

// Renderer lives in LinkCardRender.tsx: this module exports the BlockNote spec
// (not a component), which would otherwise defeat React Fast Refresh.
export const LinkCard = createReactInlineContentSpec(
  {
    type: 'linkcard',
    propSchema: {
      url: { default: '' },
      fallback: { default: '' },
    },
    content: 'none',
  } as const,
  {
    render: (props) => (
      <LinkCardRender
        url={props.inlineContent.props.url}
        fallback={props.inlineContent.props.fallback}
      />
    ),
  },
);

/**
 * Quick paste-handler helper: returns the canonical reference token
 * if the pasted string looks like a Worktide link, else null.
 *
 * Accepted shapes:
 *   https://<host>/projects/<uuid>
 *   https://<host>/tasks/<uuid>
 *   https://<host>/documents/<uuid>
 *   https://<host>/customers/<uuid>
 *   /v1/(projects|tasks|documents|customers)/<uuid>
 *   WORK-123 / WIKI-2 (task identifier)
 */
export function detectWorktideLink(text: string): string | null {
  const trimmed = text.trim();
  if (trimmed === '') return null;
  // Same-origin only — we don't want to render external-looking URLs
  // pointing at someone else's host as Worktide cards.
  const ownOrigin = typeof window !== 'undefined' ? window.location.origin : '';
  if (
    /^https?:\/\/[^/]+\/(projects|tasks|documents|customers)\/[0-9a-f-]{36}/i.test(trimmed) &&
    (ownOrigin === '' || trimmed.startsWith(ownOrigin))
  ) {
    return trimmed;
  }
  if (/^\/v1\/(projects|tasks|documents|customers)\/[0-9a-f-]{36}$/i.test(trimmed)) {
    return trimmed;
  }
  if (/^[A-Z][A-Z0-9]{1,15}-[A-Z0-9]+$/.test(trimmed)) {
    return trimmed;
  }
  return null;
}
