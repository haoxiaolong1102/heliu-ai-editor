import { expect, test } from 'bun:test';
import { isEditorAssetAction, isTrustedEditorMessage, readDroppedEditFiles, readDroppedEditPlacement } from '@/lib/edit-import-message';

test('only the current editor origin, window and edit can request asset operations', () => {
    const frame = {} as Window;
    const launch = { studioUrl: 'http://127.0.0.1:43210', editId: 'edit-current' };
    const event = { origin: launch.studioUrl, source: frame, data: { editId: launch.editId } };
    expect(isTrustedEditorMessage(event, launch, frame)).toBe(true);
    for (const bad of [
        { ...event, origin: 'https://example.com' },
        { ...event, origin: 'http://127.0.0.1:43211' },
        { ...event, source: {} as Window },
        { ...event, data: { editId: 'edit-other' } },
        { ...event, data: null },
    ]) expect(isTrustedEditorMessage(bad, launch, frame)).toBe(false);
    expect(isTrustedEditorMessage(event, null, frame)).toBe(false);
    expect(isTrustedEditorMessage(event, launch, null)).toBe(false);
});

test('embedded editing can request the picker but cannot transfer disk-backed files', () => {
    for (const action of ['import-file', 'asset-library', 'export-results']) expect(isEditorAssetAction(action)).toBe(true);
    for (const action of ['import-files', null, {}, '/Users/test/private.mp4', ['import-file']]) {
        expect(isEditorAssetAction(action)).toBe(false);
    }
});

test('a trusted drop can choose library or timeline and only supplies actual nonempty files', () => {
    expect(readDroppedEditPlacement('library')).toBe('library');
    expect(readDroppedEditPlacement('timeline')).toBe('timeline');
    for (const value of [undefined, null, 'canvas', { placement: 'timeline' }]) {
        expect(readDroppedEditPlacement(value)).toBeUndefined();
    }
    const file = new File(['media bytes'], 'clip.mp4', { type: 'video/mp4' });
    expect(readDroppedEditFiles([file, { name: 'fake.mp4' }, new File([], 'empty.mp4')])).toEqual([file]);
    expect(readDroppedEditFiles('/Users/test/private.mp4')).toEqual([]);
});
