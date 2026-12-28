import { describe, expect, it } from 'vitest';
import { buildImportNotes } from './import-notes';

describe('buildImportNotes', () => {
  it('writes the summary, the details line and "Added from link", like the apps', () => {
    expect(
      buildImportNotes({
        summary: 'Builds dashboards.',
        workMode: 'hybrid',
        employmentType: 'full-time',
        location: 'Rotterdam, NL',
      }),
    ).toBe(
      'Builds dashboards.\nHybrid · Full-time · Rotterdam, NL\nAdded from link',
    );
  });

  it('leaves out what the page did not say', () => {
    expect(
      buildImportNotes({
        summary: null,
        workMode: null,
        employmentType: null,
        location: null,
      }),
    ).toBe('Added from link');
  });

  it('shortens a long summary at a word so the notes fit', () => {
    const notes = buildImportNotes({
      summary: 'word '.repeat(200),
      workMode: 'remote',
      employmentType: null,
      location: null,
    });
    expect(notes.length).toBeLessThanOrEqual(500);
    expect(notes).toMatch(/word…\nRemote\nAdded from link$/);
  });
});
