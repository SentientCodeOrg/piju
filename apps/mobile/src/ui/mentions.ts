import type { Block, Inline } from '@piju/core/prose';

export function resolveMentions(blocks: Block[], people: ReadonlyMap<number, string>): Block[] {
  const inline = (nodes: Inline[]): Inline[] => nodes.map((node) => {
    if (node.kind === 'mention' && node.userId !== undefined) {
      return { ...node, text: `@${people.get(node.userId) || 'person'}` };
    }
    return 'children' in node ? { ...node, children: inline(node.children) } : node;
  });
  return blocks.map((block) => {
    if (block.kind === 'paragraph' || block.kind === 'heading') return { ...block, children: inline(block.children) };
    if (block.kind === 'quote') return { ...block, children: resolveMentions(block.children, people) };
    if (block.kind === 'list') return { ...block, items: block.items.map((item) => ({ ...item, children: resolveMentions(item.children, people) })) };
    if (block.kind === 'table') return { ...block, head: block.head.map(inline), rows: block.rows.map((row) => row.map(inline)) };
    return block;
  });
}
