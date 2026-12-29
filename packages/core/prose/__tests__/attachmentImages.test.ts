import { describe, expect, it } from 'vitest';
import { embedsAttachmentImage } from '../attachmentImages';

describe('embedsAttachmentImage', () => {
  it('sees an inline attachment image, with or without a query or title', () => {
    expect(embedsAttachmentImage('a ![pic](/attachments/12/preview) b')).toBe(true);
    expect(embedsAttachmentImage('![](/attachments/12/preview?w=2 "t")')).toBe(true);
  });

  it('sees a reference-style image, full, collapsed and shortcut', () => {
    const def = '\n\n[logo]: /attachments/7/preview';
    expect(embedsAttachmentImage('![x][Logo]' + def)).toBe(true);
    expect(embedsAttachmentImage('![logo][]' + def)).toBe(true);
    expect(embedsAttachmentImage('![logo]' + def)).toBe(true);
  });

  it('ignores a reference that no image uses, and one that is not an attachment', () => {
    expect(embedsAttachmentImage('[a link][logo]\n\n[logo]: /attachments/7/preview')).toBe(false);
    expect(embedsAttachmentImage('![x][r]\n\n[r]: https://example.com/a.png')).toBe(false);
  });

  it('ignores fenced code and inline code spans', () => {
    expect(embedsAttachmentImage('```\n![a](/attachments/1/preview)\n```')).toBe(false);
    expect(embedsAttachmentImage('~~~md\n![a](/attachments/1/preview)\n~~~\nplain')).toBe(false);
    expect(embedsAttachmentImage('use `![a](/attachments/1/preview)` here')).toBe(false);
    expect(embedsAttachmentImage('```\ncode\n```\n![a](/attachments/1/preview)')).toBe(true);
  });

  it('does not count remote images, plain links or other attachment routes', () => {
    expect(embedsAttachmentImage('![a](https://example.com/a.png)')).toBe(false);
    expect(embedsAttachmentImage('[a](/attachments/1/preview)')).toBe(false);
    expect(embedsAttachmentImage('![a](/attachments/1/download)')).toBe(false);
  });

  it('copes with brackets in the alt text', () => {
    expect(embedsAttachmentImage('![fig [1] of 2](/attachments/3/preview)')).toBe(true);
  });
});
