import { describe, expect, it } from 'vitest';
import { previewKind, taskAttachmentProjection } from '../task-attachment-adapter';

describe('taskAttachmentProjection', () => {
  it('keeps an unread store distinct from a completed empty read', () => {
    expect(taskAttachmentProjection(null)).toEqual({ state: 'loading', items: null });
    expect(taskAttachmentProjection([])).toEqual({ state: 'ready', items: [] });
  });

  // The kind is drawn from the MIME type since this phone learned to open a
  // file: it picks the glyph, and the shared row refuses to offer Open for a
  // null one. Deleting and the upload date are still not this client's.
  it('maps local rows without inventing browser-only delete or date capabilities', () => {
    const result = taskAttachmentProjection([{ id: 4, name: 'brief.pdf', mimeType: 'application/pdf', sizeBytes: 1200, size: '1.2 kB', createdAt: '2026-09-20T09:00:00Z' }]);
    expect(result.state).toBe('ready');
    expect(result.items?.[0]).toMatchObject({ original_name: 'brief.pdf', size_label: '1.2 kB', preview_kind: 'pdf', viewer_can_delete: false, when_label: '' });
  });

  it.each([
    ['image/png', 'image'],
    ['audio/mpeg', 'audio'],
    ['video/quicktime', 'video'],
    ['text/csv', 'text'],
    ['application/pdf', 'pdf'],
    ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'doc'],
    ['application/vnd.ms-excel', 'sheet'],
    ['application/zip', 'archive'],
    ['application/x-piju-nonsense', 'file'],
    [null, 'file'],
  ])('reads %s as %s', (mime, kind) => {
    expect(previewKind(mime)).toBe(kind);
  });

  // A kind is what the shared list gates Open on, so an unknown type answering
  // null would be a file the phone silently refuses to open.
  it('never answers null, whatever the server said the type was', () => {
    for (const mime of [null, '', 'application/octet-stream', 'APPLICATION/PDF']) {
      expect(previewKind(mime)).not.toBeNull();
    }

    expect(previewKind('APPLICATION/PDF')).toBe('pdf');
  });
});
